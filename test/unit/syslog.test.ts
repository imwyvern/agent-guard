import * as dgram from 'node:dgram';
import * as net from 'node:net';
import * as tls from 'node:tls';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { formatSyslog, syslogSink, syslogAdapter, type Severity } from '../../src/index.js';
import { runCLI } from '../../src/cli/commands.js';
import * as web from '../../src/web/index.js';
import { event } from '../helpers.js';
import { replayToken, webConfig } from '../helpers/web.js';
import { certificate, privateKey } from './smtp-tls-fixture.js';

const host = '127.0.0.1', signal = new AbortController().signal;
const alert = { event: event({ env: '測試' }), summary: { deduped: 0, rate_limited: 0 } };

it('SYS-1 encodes a sanitized RFC 5424 record in fixed field order', () => {
    const e = event({ ts: 'invalid', project: 'a b\r\nè', event_id: replayToken, score: 0,
        req: { method: 'GET', path: '/a]\r\n"\\=b', client_key: 'c]"\\', ua: 'private-ua' } });
    Object.assign(e.req, { headers: { authorization: 'private-header', cookie: 'private-cookie' }, body: 'private-body' });
    const before = structuredClone(e);
    const expected = '<83>1 - ab agent-guard - decoy_hit [agent_guard@32473 env="test" event_id="[redacted\\]"' +
        ' severity="high" method="GET" path="/a\\]\\"\\\\=b" client_key="c\\]\\"\\\\" decoy_id="D1" score="0"] agent-guard decoy_hit GET /a]"\\=b';
    expect(formatSyslog(e)).toBe(expected);
    expect(e).toEqual(before);
    const write = vi.fn();
    syslogSink(write)(e);
    expect(write).toHaveBeenCalledExactlyOnceWith(expected);
    for (const [severity, code] of Object.entries({ critical: 2, high: 3, medium: 4, info: 6, debug: 7 }))
        expect(web.formatSyslog({ ...e, severity: severity as Severity }, { facility: 0 })).toMatch('<' + code + '>1 ');
    const header = formatSyslog(event({ ts: '2000-01-01' }), { hostname: 'x'.repeat(256), appName: 'a'.repeat(49), procId: 'p'.repeat(129), sdId: 'example@1' });
    expect(header.split(' ').slice(1, 7)).toEqual(['2000-01-01T00:00:00.000Z', 'x'.repeat(255), 'a'.repeat(48), 'p'.repeat(128), 'decoy_hit', '[example@1']);
    for (const facility of [NaN, -1, 24, 0.5]) expect(() => formatSyslog(e, { facility })).toThrow(RangeError);
    for (const sdId of ['', '@1', 'a@', 'a@b', 'a@@1', 'a"@1', 'a=@1', 'a]@1', 'a b@1', 'a@12345678901', 'a'.repeat(31) + '@1'])
        expect(() => formatSyslog(e, { sdId })).toThrow();
});

it('SYS-1 reports only records in the selected window', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ag-syslog-')), file = join(dir, 'events.jsonl');
    const write = vi.fn(), recent = event(), old = event({ ts: '2000-01-01' });
    try {
        writeFileSync(file, [recent, old].map(e => JSON.stringify(e)).join('\n'));
        const args = ['report', '--since', '1d', '--format', 'syslog', file];
        expect(runCLI(args, write)).toBe(0);
        expect(write).toHaveBeenCalledExactlyOnceWith(formatSyslog(recent));
        write.mockClear();
        writeFileSync(file, JSON.stringify(old));
        expect(runCLI(args, write)).toBe(0);
        expect(write).not.toHaveBeenCalled();
        expect(runCLI(['report', file, '--format'], write)).toBe(2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

async function listen(server: net.Server) {
    server.listen(0, host);
    await once(server, 'listening');
    return (server.address() as net.AddressInfo).port;
}

it.each(['tls', 'tcp'] as const)('SYS-2 receives an octet-counted %s frame', async transport => {
    const chunks: Buffer[] = [];
    let received!: () => void;
    const finished = new Promise<void>(resolve => { received = resolve; });
    const receive = (socket: net.Socket) => { socket.on('data', chunk => chunks.push(Buffer.from(chunk))); socket.once('end', received); };
    const server = transport === 'tls' ? tls.createServer({ cert: certificate, key: privateKey }, receive) : net.createServer(receive);
    const port = await listen(server);
    try {
        const adapter = syslogAdapter({ host, port, transport, ca: certificate });
        expect(adapter.name).toBe('syslog-' + transport);
        expect(await adapter.send(alert, signal)).toEqual({ ok: true });
        await finished;
        const frame = Buffer.concat(chunks), space = frame.indexOf(32);
        expect(Number(frame.subarray(0, space).toString())).toBe(frame.length - space - 1);
        expect(frame.subarray(space + 1).toString()).toBe(formatSyslog(alert.event));
        if (transport === 'tls') expect(await syslogAdapter({ host, port }).send(alert, signal)).toEqual({ ok: false });
    } finally { server.close(); }
});

it('SYS-2 bounds UDP on a UTF-8 boundary', async () => {
    const socket = dgram.createSocket('udp4');
    socket.bind(0, host);
    await once(socket, 'listening');
    try {
        const e = event({ env: '界'.repeat(512) }), message = formatSyslog(e);
        const maxBytes = Buffer.from(message).indexOf(Buffer.from('界'), 480) + 1;
        const adapter = syslogAdapter({ host, port: socket.address().port, transport: 'udp', maxBytes });
        const received = once(socket, 'message');
        expect(await adapter.send({ ...alert, event: e }, signal)).toEqual({ ok: true });
        const [packet] = await received;
        expect(packet.length).toBe(maxBytes - 1);
        expect(message.startsWith(new TextDecoder('utf-8', { fatal: true }).decode(packet))).toBe(true);
    } finally { socket.close(); }
});

it('SYS-2 validates options before opening sockets and rejects Node transports on Web', () => {
    for (const options of [{ port: 0 }, { host: 'host:123' }, { host: '[abc]' }, { host: 'a/b' }, { host: 'a\nb' },
        { timeoutMs: 30001 }, { maxBytes: 479 }, { maxBytes: 65508 }, { facility: 24 }, { sdId: 'invalid' }])
        expect(() => syslogAdapter({ host, port: 514, ...options })).toThrow();
    for (const transport of ['udp', 'tcp'] as const) {
        expect(() => syslogAdapter({ host: 'collector.invalid', port: 514, transport })).toThrow();
        expect(syslogAdapter({ host: 'collector.invalid', port: 514, transport, allowInsecureLocal: true }).name).toBe('syslog-' + transport);
    }
    for (const transport of ['tls', 'tcp', 'udp'] as const)
        expect(() => web.createWebGuard(webConfig({ alerts: { adapters: [syslogAdapter({ host: '[::1]', port: 514, transport })] } }))).toThrow('SMTP/TCP');
});

it.each(['timeout', 'abort', 'disconnect'])('SYS-2 handles %s during TLS negotiation', async failure => {
    const server = net.createServer();
    const port = await listen(server), abort = new AbortController();
    const connection = once(server, 'connection');
    const result = syslogAdapter({ host, port, timeoutMs: failure === 'timeout' ? 100 : 3000 }).send(alert, abort.signal);
    const [socket] = await connection;
    try {
        if (failure === 'abort') abort.abort();
        if (failure === 'disconnect') socket.destroy();
        expect(await result).toEqual({ ok: false });
    } finally { socket.destroy(); server.close(); }
});
