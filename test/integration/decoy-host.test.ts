import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo } from 'node:net';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config, decoyPaths, receiver } from '../helpers.js';
import { createDecoyHost, lintSample, webhookAdapter, type AgentGuardEvent, type DecoyHostOptions } from '../../src/index.js';
import { layerPaths } from '../../src/decoys/layers.js';
import { loadHoneyfiles } from '../../src/watch/files.js';
import { createLogParser } from '../../src/watch/parser.js';

beforeEach(() => {
    // DH-1 tests both root refusals. Exercise listeners under a non-root identity in root-owned CI.
    if (process.getuid?.() === 0) vi.spyOn(process, 'getuid').mockReturnValue(65532);
    if (process.geteuid?.() === 0) vi.spyOn(process, 'geteuid').mockReturnValue(65532);
});
const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => { while (cleanup.length) await cleanup.pop()!(); });
async function start(options: Partial<DecoyHostOptions> = {}) {
    const host = await createDecoyHost({ config: config(), listen: '127.0.0.1:0', allowLocalDev: true, ...options });
    cleanup.push(host.close);
    return host;
}
function directory() {
    const path = mkdtempSync(join(tmpdir(), 'dh-host-'));
    cleanup.push(() => rmSync(path, { recursive: true, force: true }));
    return path;
}
function headers(r: Response) {
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive, nosnippet');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.has('set-cookie')).toBe(false);
}
const post = (data: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
const binding = (text: string, key: string) => text.split('\n').find(line => line.startsWith(key + '='))!.slice(key.length + 1);

describe('DH-2 standalone host', () => {
    it('serves inert HTTP, MCP and GraphQL surfaces with a single inspection and zero outbound fetches', async () => {
        const localFetch = fetch, outbound = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw Error('unexpected fetch'); });
        const events: AgentGuardEvent[] = [];
        const host = await start({ persona: true, layers: true, config: config({ onEvent: e => events.push(e) }) });
        const get = async (path: string, init?: RequestInit) => {
            const response = await localFetch(host.url + path, init);
            headers(response);
            return response;
        };
        for (const [i, path] of decoyPaths.entries()) {
            const r = await get(path, i === 4 ? post({}) : {});
            expect(r.status).toBe([200, 401, 200, 200, 401][i]);
            expect(await r.text()).not.toBe('');
        }
        expect((await get(decoyPaths[1]!, { headers: { authorization: 'Bearer synthetic' } })).status).toBe(403);
        expect(await (await get(layerPaths[2])).text()).toContain(layerPaths[3]);
        expect((await get(layerPaths[3])).status).toBe(200);
        const robots = await (await get('/robots.txt')).text();
        expect(robots.startsWith('User-agent: *\n')).toBe(true);
        expect(robots).toContain('Disallow: /.env\n');
        expect((await get('/robots.txt', { method: 'HEAD' })).status).toBe(200);
        expect((await get('/unmapped')).status).toBe(404);
        const rpc = (method: string, params = {}) => get('/mcp', post({ jsonrpc: '2.0', id: 1, method, params }));
        const list = (await (await rpc('tools/list')).json()).result.tools;
        expect(list).toHaveLength(3);
        expect((await (await rpc('tools/call', { name: list[0].name })).json()).error).toMatchObject({ code: -32003, message: 'Permission denied' });
        expect(events.filter(e => e.event === 'decoy_hit' && e.decoy?.id === 'MCP')).toHaveLength(1);
        const metadata = await (await get('/graphql', post({ query: '{ __schema { queryType { fields { name } } } }' }))).text();
        expect(JSON.parse(metadata).data.__schema.queryType.fields).toEqual([{ name: 'internalAdminUsers' }]);
        expect(lintSample({ name: 'Introspection', body: metadata, capBytes: 8192 })).toEqual([]);
        expect((await (await get('/graphql?query=' + encodeURIComponent('{ __type(name:"Query"){name} }'))).json()).data.__type.name).toBe('Query');
        for (const query of ['{ internalAdminUsers { id } __schema { types { name } } }', '{ other(text:"__schema") }'])
            expect((await (await get('/graphql', post({ query }))).json()).errors[0].extensions.code).toBe('FORBIDDEN');
        for (const path of ['/.env', '/mcp', '/graphql']) {
            const r = await get(path, { headers: { 'user-agent': 'Googlebot' } });
            expect(r.status).toBe(404);
            expect(await r.text()).toBe('Not Found\n');
        }
        await host.close();
        expect(outbound).not.toHaveBeenCalled();
    });
    it('starts the CLI with file configuration, initializes private secrets and stops on SIGTERM', async () => {
        const dir = directory(), path = join(dir, 'entry.json');
        const args = ['decoy-host', '--config', path, '--init-secrets', '--persona', '--layers', '--listen', '127.0.0.1:0',
            '--allow-local-dev', '--trusted-proxy', '127.0.0.1/32', '--forbid-writable', join(dir, 'absent')];
        const cli = spawn(process.execPath, ['--import', 'tsx', '-e',
            "process.getuid = process.geteuid = () => 42;process.argv.splice(1,0,'cli');import('./src/cli/main.ts')",
            '--', ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, AG_ALERT_WEBHOOK_URL: '' } });
        const exited = once(cli, 'exit');
        cleanup.push(async () => { if (cli.exitCode === null && cli.signalCode === null) cli.kill(); await exited; });
        const lines = createInterface({ input: cli.stdout });
        const [line] = await Promise.race([once(lines, 'line'), exited.then(() => { throw Error('CLI exited before listening'); })]);
        expect(line).toMatch(/^decoy-host listening at http:\/\/127\.0\.0\.1:\d+$/);
        expect((await fetch(line.split(' ').at(-1) + layerPaths[3])).status).toBe(200);
        expect(statSync(join(dir, '.env')).mode & 0o777).toBe(0o600);
        cli.kill('SIGTERM');
        expect((await exited)[0]).toBe(0);
    });
    it('refuses unsafe listener combinations, trap, remote key loading and non-regular registry inputs', async () => {
        await expect(start({ tcpBanner: '0.0.0.0:0' })).rejects.toThrow('public_bind_with_egress');
        await expect(start({ config: config({ mode: 'trap' }) })).rejects.toThrow();
        await expect(start({ config: config({ webBotAuth: { fetchKeys: { allowHosts: [], fetcher: fetch } } }) })).rejects.toThrow();
        const dir = directory(), file = join(dir, 'registry'), link = join(dir, 'link');
        writeFileSync(file, JSON.stringify(config().canary.registry));
        symlinkSync(file, link);
        for (const registry of [link, dir]) await expect(start({ registry })).rejects.toThrow();
        writeFileSync(file, JSON.stringify(link));
        await expect(start({ registry: file })).rejects.toThrow();
        for (const options of [{ maxConnections: 4097 }, { maxTcpConnections: 0 }, { maxTcpConnections: 1025 }])
            await expect(start(options)).rejects.toThrow('connection limit');
    });
});

it('DH-3 correlates a seeded file read, every replay location, persona and signed webhook delivery', async () => {
    const dir = directory(), honey = join(dir, 'honey'), registry = join(dir, 'registry.json');
    const seed = join(dir, 'seed'), manifest = join(dir, 'manifest.json');
    const alerts = await receiver();
    cleanup.push(alerts.close);
    const events: AgentGuardEvent[] = [];
    const base = config({ env: 'staging', alerts: { adapters: [webhookAdapter({ url: alerts.url, secret: 'webhook-test-secret' })] },
        onEvent: e => events.push(e) });
    writeFileSync(seed, base.projectSeed);
    const reservation = createServer();
    reservation.listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const listen = '127.0.0.1:' + (reservation.address() as AddressInfo).port;
    const callbackBase = 'http://' + listen;
    try {
        const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli/main.ts', 'seed', '--profile', 'node', '--dir', honey,
            '--persona', '--callback-base', callbackBase, '--registry', registry, '--manifest', manifest, '--seed-file', seed, '--env', 'staging', '--write'],
            { env: { ...process.env, AG_CANARY_SECRET: base.canary.secret }, encoding: 'utf8' });
        expect(cli.status, cli.stdout).toBe(0);
    } finally { await new Promise<void>(r => reservation.close(() => r())); }
    await start({ listen, callbackBase, persona: true, config: base, registry });
    const targets = loadHoneyfiles(honey, manifest, 'staging', registry);
    const file = join(honey, '.env.backup'), placement = 'honeyfile:node:.env.backup';
    const parser = createLogParser({ source: 'auditd', targets, project: base.project, env: base.env });
    expect(parser.parseLine('type=PATH msg=audit(1730000000.1:1): name="' + file + '"')[0])
        .toMatchObject({ event: 'honeyfile_read', honeyfile: { placement } });
    const body = readFileSync(file, 'utf8'), url = binding(body, 'SERVICE_ENDPOINT'), token = binding(body, 'ACCESS_TOKEN');
    expect(url).toBe(callbackBase);
    const id = body.split('# Company: Fictional Studio ')[1]!.split('\n')[0]!;
    const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    headers(response);
    expect(response.status).toBe(404);
    for (const [path, init] of [['/other?t=' + token, {}], ['/path/' + token, {}], ['/random', post({ credential: token })],
        ['/form', { method: 'POST', body: new URLSearchParams({ field: token }) }]] as const) await fetch(url + path, init);
    const replays = events.filter(e => e.event === 'canary_replay');
    expect(replays.map(e => e.canary?.found_in)).toEqual(['header', 'query', 'path', 'body', 'body']);
    for (const e of replays) expect(e).toMatchObject({ canary: { placement }, persona: { id }, severity: 'critical' });
    const d1 = await (await fetch(url + '/.env')).text();
    for (const line of body.split('\n').filter(line => line.startsWith('# Service:'))) expect(d1).toContain(line);
    const callback = binding(d1, 'CALLBACK_URL');
    for (const method of ['GET', 'HEAD']) {
        const r = await fetch(callback, { method });
        headers(r); expect(r.status).toBe(204); expect(await r.text()).toBe('');
    }
    expect((await fetch(callback + 'x')).status).toBe(404);
    await vi.waitFor(() => {
        for (const event of ['canary_callback', 'canary_replay'])
            expect(alerts.deliveries.find(d => d.valid && d.payload.event.event === event)).toBeDefined();
    });
});

it('DH-4 enforces independent socket, body and banner limits and recovers after disconnect', async () => {
    const events: AgentGuardEvent[] = [];
    const host = await start({ tcpBanner: '127.0.0.1:0', maxConnections: 1, maxTcpConnections: 1, config: config({ onEvent: e => events.push(e) }) });
    const http = Number(new URL(host.url).port), tcp = host.tcpPort!;
    const socket = (port: number) => {
        const client = connect(port, '127.0.0.1');
        cleanup.push(() => { client.destroy(); });
        return client;
    };
    const held = socket(http);
    await once(held, 'connect');
    await once(socket(http), 'close');
    const released = once(held, 'close');
    held.destroy(); await released;
    const d1 = await (await fetch(host.url + '/.env', { headers: { connection: 'close' } })).text();
    const token = binding(d1, 'ADMIN_API_TOKEN');
    for (const size of [16384, 16385]) {
        const r = await fetch(host.url, { method: 'POST', headers: { connection: 'close' }, body: 'x'.repeat(size) });
        headers(r); expect(r.status).toBe(size === 16384 ? 404 : 413);
    }
    const upload = socket(http);
    let raw = '';
    upload.on('data', c => raw += c.toString());
    upload.write('POST / HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n4000\r\n' + 'x'.repeat(16384) + '\r\n1\r\ny\r\n');
    await once(upload, 'close');
    expect(raw).toContain('413 Payload Too Large');
    expect(raw.toLowerCase()).toContain('connection: close');
    const banner = '220 maintenance.invalid Service unavailable\r\n';
    const idle = socket(tcp), began = performance.now();
    expect(String((await once(idle, 'data'))[0])).toBe(banner);
    await once(socket(tcp), 'close');
    await once(idle, 'close');
    expect(performance.now() - began).toBeLessThan(2200);
    for (const prefix of ['x'.repeat(256), ' ']) {
        const c = socket(tcp);
        expect(String((await once(c, 'data'))[0])).toBe(banner);
        c.write(prefix + token + ' '.repeat(300));
        await once(c, 'close');
    }
    expect(events.filter(e => e.event === 'probe' && e.signals?.includes('tcp_banner_touch'))).toHaveLength(3);
    expect(events.filter(e => e.event === 'canary_replay' && e.req.path === '/_tcp_banner')).toHaveLength(1);
    expect((await fetch(host.url + '/unknown')).status).toBe(404);
    const live = socket(tcp);
    await once(live, 'data');
    const disconnected = once(live, 'close');
    await Promise.all([host.close(), host.close(), disconnected]);
});
