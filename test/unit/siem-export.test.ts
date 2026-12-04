import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { cefSink, formatCef, toStixBundle, type AgentGuardEvent, type Severity } from '../../src/index.js';
import * as web from '../../src/web/index.js';
import { runCLI } from '../../src/cli/commands.js';
import { event } from '../helpers.js';
import { replayToken } from '../helpers/web.js';

const ts = '2026-01-01T00:00:00.000Z';
it('writes one escaped CEF record with ordered fields, without changing the input', () => {
    const e = event({ ts, env: 'prod', project: 'a|b\\c=d\r\n', score: 0,
        req: { method: 'GET', path: '/a\\b|c\r\n src=fake', client_key: 'key', ua: 'ua\u0000 x=y' } });
    const before = structuredClone(e);
    const line = formatCef(e);
    expect(line).toBe('CEF:0|agent-guard|agent-guard|1|decoy_hit|decoy_hit|8|rt=' + Date.parse(ts) +
        ' dvchost=a|b\\\\c\\=d cs1Label=env cs1=prod externalId=' + e.event_id +
        ' requestMethod=GET request=/a\\\\b|c src\\=fake suser=key requestClientApplication=ua x\\=y cs2Label=decoyId cs2=D1 cn1Label=score cn1=0');
    expect(e).toEqual(before);
    const write = vi.fn();
    cefSink(write)(e);
    expect(write).toHaveBeenCalledExactlyOnceWith(line);
    for (const [level, value] of Object.entries({ debug: 1, info: 3, medium: 6, high: 8, critical: 10 }))
        expect(web.formatCef({ ...e, severity: level as Severity }).split('|')[6]).toBe(String(value));
    expect(formatCef(event({ ts: 'invalid', env: '', event: 'a|b\\c\r\n' as AgentGuardEvent['event'] }))).toContain('|a\\|b\\\\c|a\\|b\\\\c|8|dvchost=test externalId=');
});

it('omits raw request data and redacts tokens in exportable metadata', () => {
    const e = event({ project: replayToken, req: { method: 'GET', path: '/' + replayToken, client_key: 'key', ua: replayToken } });
    Object.assign(e.req, { headers: { authorization: 'private-header', cookie: 'private-cookie' }, body: 'private-body' });
    for (const output of [formatCef(e), JSON.stringify(toStixBundle([e]))]) {
        for (const secret of [replayToken, 'private-header', 'private-cookie', 'private-body']) expect(output).not.toContain(secret);
    }
});

it('builds reproducible and connected STIX observations and incident groups, including without IPs', () => {
    const incident = { id: 'case-1', confidence: 'medium' as const, first_seen: ts, last_seen: ts, sequence: ['MCP'] };
    const ips = ['192.0.2.1', '2001:db8::1', '192.0.2.1', undefined, 'not-an-ip'];
    const events = ips.map((ip, i) => event({ event_id: 'e' + i, ts, incident: i < 2 ? incident : undefined,
        req: { method: 'GET', path: '/mcp', client_key: 'client', ip } }));
    const bundle = toStixBundle(events);
    expect(web.toStixBundle([...events].reverse())).toEqual(bundle);
    expect(toStixBundle([]).objects.map(o => o.type)).toEqual(['identity']);
    expect(toStixBundle([], { created: ts }).objects[0]).toMatchObject({ created: ts, modified: ts });
    const ids = new Set(bundle.objects.map(o => o.id));
    for (const o of [bundle, ...bundle.objects])
        expect(o.id).toMatch(new RegExp('^' + o.type + '--[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$'));
    for (const o of bundle.objects) expect(o.spec_version).toBe('2.1');
    expect(bundle.objects.filter(o => o.type.endsWith('-addr')).map(o => o.value)).toEqual(ips.slice(0, 2));
    const identity = bundle.objects[0]!;
    expect(identity).toMatchObject({ type: 'identity', name: 'agent-guard', identity_class: 'system' });
    // Independently check the UUIDv5 digest, namespace bytes and variant bits.
    for (let sequence = 0; ; sequence++) {
        const hash = createHash('sha1').update(Buffer.from('00abedb4aa42466c9c01fe3b1d654f42', 'hex'))
            .update(JSON.stringify(['identity', 'agent-guard', sequence])).digest();
        hash[8] = (hash[8]! & 63) | 128;
        if (hash[8] >= 144) continue;
        hash[6] = (hash[6]! & 15) | 80;
        expect(identity.id.slice(10).replaceAll('-', '')).toBe(hash.subarray(0, 16).toString('hex'));
        break;
    }
    const observed = bundle.objects.filter(o => o.type === 'observed-data');
    expect(observed).toHaveLength(events.length);
    observed.forEach((o, i) => {
        expect(o).toMatchObject({ created_by_ref: identity.id, first_observed: ts, last_observed: ts, number_observed: 1,
            x_agent_guard: { event_id: events[i]!.event_id, path: '/mcp', client_key: 'client' } });
        expect(o.object_refs!.length).toBeGreaterThan(0);
        for (const ref of o.object_refs!) expect(ids.has(ref)).toBe(true);
        const traffic = bundle.objects.find(n => n.type === 'network-traffic' && o.object_refs!.includes(n.id))!;
        expect(traffic.protocols).toEqual(['http']);
        expect(ids.has(String(traffic.src_ref ?? traffic.dst_ref))).toBe(true);
    });
    expect(bundle.objects.filter(o => o.type === 'grouping')).toMatchObject([{ name: 'agent-guard incident case-1',
        created: ts, modified: ts, context: 'suspicious-activity', object_refs: observed.slice(0, 2).map(o => o.id) }]);
});

it('reports the same time window in each CLI format', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ag-siem-')), file = join(dir, 'events.jsonl');
    const run = (...args: string[]) => {
        const lines: string[] = [];
        const code = runCLI(['report', ...args], line => lines.push(line));
        return { code, lines };
    };
    try {
        const recent = event(), old = event({ ts: '2000-01-01T00:00:00.000Z', event_id: 'old' });
        writeFileSync(file, [recent, old].map(e => JSON.stringify(e)).join('\n'));
        expect(run('--format', 'markdown', file)).toEqual(run(file));
        expect(run('--since', '1d', '--format', 'cef', file)).toEqual({ code: 0, lines: [formatCef(recent)] });
        expect(run('--format', 'stix', file, '--since', '1d')).toEqual({ code: 0, lines: [JSON.stringify(toStixBundle([recent]), null, 2)] });
        for (const args of [['--format', 'xml', file], [file, '--format'], ['--format', '--since', '7d', file]])
            expect(run(...args).code).toBe(2);
        writeFileSync(file, JSON.stringify(old));
        expect(run(file, '--format', 'cef')).toEqual({ code: 0, lines: [] });
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('redacts nonstandard canary values in retained metadata before formatting', () => {
    const token = 'TEST-CANARY-legacy-fixture';
    const e = event({ req: { method: 'POST', path: '/replay/' + token, client_key: 'key', ua: token } });
    for (const output of [formatCef(e), JSON.stringify(toStixBundle([e]))]) expect(output).not.toContain(token);
});
