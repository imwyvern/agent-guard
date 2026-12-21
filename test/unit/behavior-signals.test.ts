import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentGuardConfigError, createAgentGuard, type AGDecision, type AgentGuardEvent, type AutomationSignalsConfig } from '../../src/index.js';
import { createWebGuard, memoryStore, type WebGuardConfig } from '../../src/web/index.js';
import { WebState } from '../../src/web/state.js';
import { BehaviorTracker, behaviorSignals, isStaticAssetPath, observeBehavior, resolveBehaviorOptions } from '../../src/core/behavior.js';
import { now, signedRequest, trustedOptions } from '../fixtures/web-bot-auth.js';
import { request, verifiedResolver } from '../helpers.js';
import { mazeEntry, quietCircuit, replayToken, webConfig } from '../helpers/web.js';
import { regexInventory } from '../helpers/regex-inventory.js';

const enabled = { enabled: true };
const pages = ['/', '/about', '/pricing', '/docs', '/blog'];
const all = ['no_static_assets', 'skipped_robots', 'head_options_enum'];
const browser = { 'user-agent': 'Mozilla/5.0' };
const visit = (path: string, method = 'GET', headers = {}) => request(path, { method, headers: { ...browser, ...headers } });
const replay = visit('/normal', 'GET', { authorization: replayToken });
const comparable = (d: AGDecision) => ({
    action: d.action, response: d.action === 'respond' ? d.response : undefined,
    events: d.events.map(e => [e.event, e.score, e.severity, e.signals, e.automation_score, e.incident?.confidence]),
});

for (const runtime of ['Node', 'Web'] as const) describe(runtime, () => {
    const guards = new Set<{ close(): Promise<void> }>();
    function guard(options: Partial<WebGuardConfig> = {}) {
        const config = webConfig({ automationSignals: enabled, ...options });
        const g = runtime === 'Node' ? createAgentGuard(config) : createWebGuard({ store: memoryStore(), ...config });
        guards.add(g);
        return g;
    }
    afterEach(async () => {
        for (const g of guards) await g.close();
        guards.clear();
    });

    it('BS-1 preserves responses, detection and metrics with omitted and disabled options', async () => {
        vi.useFakeTimers();
        const a = guard({ automationSignals: undefined }), b = guard({ automationSignals: { enabled: false } });
        const observe = vi.spyOn(BehaviorTracker.prototype, 'observe'), web = vi.spyOn(WebState.prototype, 'behavior');
        for (const req of [...pages.map(p => visit(p)), visit('/wp-admin'), visit('/.env'), replay]) {
            const baseline = await a.inspect(req), disabled = await b.inspect(req);
            for (const e of [...baseline.events, ...disabled.events]) expect(e).not.toHaveProperty('automation_signals');
            expect(comparable(disabled)).toEqual(comparable(baseline));
        }
        expect(b.prometheusText()).toBe(a.prometheusText());
        expect(observe).not.toHaveBeenCalled();
        expect(web).not.toHaveBeenCalled();
    });

    it('BS-2 counts distinct HTML pages and stays quiet on ordinary requests', async () => {
        const onEvent = vi.fn(), g = guard({ onEvent });
        for (let i = 0; i < 20; i++)
            expect(await g.inspect(visit('/page/' + i))).toEqual({ action: 'pass', events: [] });
        expect(onEvent).not.toHaveBeenCalled();
        const boundary = guard();
        for (const p of [...pages.slice(0, 4), '/about?again']) await boundary.inspect(visit(p));
        // A HEAD probe measures the GET count without contributing a fifth page.
        expect((await boundary.inspect(visit('/wp-admin', 'HEAD'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
        await boundary.inspect(visit('/blog'));
        expect((await boundary.inspect(visit('/.env'))).events[0]?.automation_signals).toEqual(all.slice(0, 2));
    });

    it.each(['/static/site.css', '/assets/app.js', '/favicon.ico', '/logo.png', '/STATIC/no-extension'])(
        'BS-2 suppresses no_static_assets after %s', async asset => {
            const g = guard();
            for (const p of [...pages, asset]) await g.inspect(visit(p));
            expect((await g.inspect(visit('/.env'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
        });

    it('BS-2 excludes API routes and JSON-only requests but counts mixed Accept headers', async () => {
        const g = guard({ automationSignals: { ...enabled, minPageRequests: 2 } });
        for (const p of pages) {
            await g.inspect(visit('/api' + p));
            await g.inspect(visit(p, 'GET', { accept: 'Application/JSON' }));
        }
        await g.inspect(visit('/api'));
        expect((await g.inspect(visit('/wp-admin', 'HEAD'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
        await g.inspect(visit('/', 'GET', { accept: 'application/json, text/html' }));
        await g.inspect(visit('/about', 'GET', { accept: 'application/json, */*' }));
        expect((await g.inspect(visit('/wp-admin', 'HEAD'))).events[0]?.automation_signals).toEqual(all.slice(0, 2));
    });

    it('BS-3 complements robots_then_disallowed and never tags a standalone replay as skipped_robots', async () => {
        for (const path of ['/.env', '/wp-admin', '/llms.txt'])
            expect((await guard().inspect(visit(path))).events[0]?.automation_signals).toEqual(['skipped_robots']);
        const g = guard();
        await g.inspect(visit('/robots.txt'));
        const hit = (await g.inspect(visit('/.env'))).events[0]!;
        expect(hit.signals).toContain('robots_then_disallowed');
        expect(hit).not.toHaveProperty('automation_signals');
        const event = (await guard().inspect(replay)).events[0]!;
        expect(event.event).toBe('canary_replay');
        expect(event).not.toHaveProperty('automation_signals');
    });

    it('BS-4 requires four distinct paths across both methods', async () => {
        const g = guard();
        for (let i = 0; i < 10; i++) await g.inspect(visit('/cors', 'OPTIONS'));
        await g.inspect(visit('/cors2', 'OPTIONS'));
        expect((await g.inspect(visit('/.env', 'HEAD'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
        await g.inspect(visit('/four', 'HEAD'));
        expect((await g.inspect(visit('/wp-admin'))).events[0]?.automation_signals).toEqual(all.slice(1));
        expect((await guard().inspect(visit('/.env', 'HEAD'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
    });

    it.each([true, false])('BS-5 isolates all three signals and timing from trap decisions (block=%s)', async block => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const timeout = vi.spyOn(globalThis, 'setTimeout');
        const run = async (active: boolean) => {
            const g = guard({ automationSignals: { enabled: active }, mode: 'trap', trap: {
                delay: { enabled: true, ms: 7 }, rateLimit: { enabled: true, capacity: 1, refillPerSec: 0 },
                block: { enabled: block }, maze: { enabled: true }, circuit: quietCircuit,
            } });
            for (let i = 0; i < 20; i++) await g.inspect(visit('/p/' + i, i < 4 ? 'OPTIONS' : 'GET'));
            const first = await g.inspect(visit('/.env'));
            expect(first.events[0]?.automation_score).toBe(1);
            expect(first.events[0]?.automation_signals).toEqual(active ? all : undefined);
            expect(timeout.mock.calls.filter(args => args[1] === 7)).toHaveLength(0);
            const decisions = [first];
            for (const r of [visit(mazeEntry), visit('/wp-admin'), replay, visit('/.env'), visit('/.env'), visit(mazeEntry)])
                decisions.push(await g.inspect(r));
            expect(decisions[2]?.events[0]?.incident?.confidence).toBeDefined();
            expect(decisions[5]).toMatchObject({ action: 'respond', response: { status: block ? 403 : 429 } });
            expect(decisions[6]).toMatchObject({ action: 'respond', response: { status: block ? 403 : 200 } });
            expect(timeout.mock.calls.filter(args => args[1] === 7)).toHaveLength(block ? 0 : 1);
            timeout.mockClear();
            return decisions.map(comparable);
        };
        expect(await run(true)).toEqual(await run(false));
    });

    it('BS-5 skips allowlists, bypassed crawlers and trusted signatures before recording', async () => {
        vi.spyOn(Date, 'now').mockReturnValue(now * 1000);
        const observe = vi.spyOn(BehaviorTracker.prototype, 'observe'), web = vi.spyOn(WebState.prototype, 'behavior');
        for (const allowlist of [{ ips: ['192.0.2.1'] }, { uaPatterns: [/Mozilla/] }, { headerToken: { name: 'x-allow', value: 'test' } }])
            expect((await guard({ allowlist }).inspect(visit('/.env', 'GET', { 'x-allow': 'test' }))).events).toEqual([]);
        const bot = request('/.env', { ip: '66.249.66.1', headers: { 'user-agent': 'Googlebot' } });
        for (const verify of ['ua-bypass', 'custom', 'dns'] as const) {
            if (verify === 'dns' && runtime === 'Web') continue;
            const g = guard({ crawler: { verify, customVerify: async () => true, ...(verify === 'dns' ? { resolver: verifiedResolver } : {}) } });
            for (const path of ['/robots.txt', '/wp-admin', '/.env']) {
                const result = await g.inspect({ ...bot, path });
                if (path === '/.env') {
                    expect(result.events[0]?.event).toBe('crawler_bypass');
                    if (verify === 'dns') expect(result.events[0]?.crawler).toMatchObject({ verified: true, cache: false });
                }
                for (const e of result.events) expect(e).not.toHaveProperty('automation_signals');
            }
        }
        const g = guard({ webBotAuth: await trustedOptions() });
        const signed = await signedRequest({ url: 'https://origin.test/.env' });
        const result = await g.inspect(request('/.env', { url: signed.url, headers: Object.fromEntries(signed.headers) }));
        expect(result.events[0]).toMatchObject({ event: 'crawler_bypass', web_bot_auth: { verified: true, trusted: true } });
        expect(result.events[0]).not.toHaveProperty('automation_signals');
        expect(observe).not.toHaveBeenCalled();
        expect(web).not.toHaveBeenCalled();
    });

    it('BS-5 keeps observations off delivery receipts', async () => {
        const events: AgentGuardEvent[] = [];
        const g = guard({ onEvent: e => events.push(e), alerts: { adapters: [
            { name: 'local', send: async () => ({ ok: true }) }, { name: 'failed', send: async () => ({ ok: false, status: 400 }) },
        ] } });
        await g.inspect(visit('/.env'));
        await g.close();
        guards.delete(g);
        expect(events.map(e => e.event).sort()).toEqual(['alert_failed', 'alert_sent', 'decoy_hit']);
        for (const e of events.filter(e => e.event !== 'decoy_hit')) expect(e).not.toHaveProperty('automation_signals');
    });

    it('BS-6 expires behavior after 30 idle minutes', async () => {
        vi.useFakeTimers();
        const g = guard({ automationSignals: { ...enabled, minMethodEnumPaths: 2 } });
        await g.inspect(visit('/robots.txt', 'HEAD'));
        await g.inspect(visit('/check', 'OPTIONS'));
        vi.advanceTimersByTime(1_799_999);
        expect((await g.inspect(visit('/wp-admin'))).events[0]?.automation_signals).toEqual(['head_options_enum']);
        vi.advanceTimersByTime(1_800_000);
        expect((await g.inspect(visit('/wp-admin'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
    });

    it('BS-6 rejects invalid options at construction', () => {
        const invalid = [null, [], true, new Date(), { enabled: 1 },
            ...['minPageRequests', 'minMethodEnumPaths', 'capacity'].flatMap(key =>
                [key === 'capacity' ? 0 : 1, key === 'capacity' ? 50001 : 51, 2.5, NaN, '3'].map(n => ({ [key]: n }))),
            ...[null, '/x', [1], [''], ['relative'], ['/a b'], ['/x\t'], ['/x\x00'], ['/\x7f'], ['/\x9f'], ['/\u3000'],
                ['/?'], ['/#'], Array(33).fill('/'), ['/' + 'x'.repeat(128)]].map(staticPrefixes => ({ staticPrefixes }))];
        for (const value of invalid)
            expect(() => guard({ automationSignals: value as AutomationSignalsConfig })).toThrow(AgentGuardConfigError);
    });
});

it('BS-5 excludes observations from derived escalation events', async () => {
    const events: AgentGuardEvent[] = [];
    const node = createAgentGuard(webConfig({ automationSignals: enabled, escalation: { enabled: true },
        onEvent: e => events.push(e), alerts: { adapters: [{ name: 'local', send: async () => ({ ok: true }) }] } }));
    try {
        for (const p of pages) await node.inspect(visit(p));
        await node.inspect(visit('/.env'));
        expect((await node.inspect(replay)).events[0]?.automation_signals).toEqual(['no_static_assets']);
        const escalation = events.find(e => e.event === 'incident_escalated');
        expect(escalation).toBeDefined();
        expect(escalation).not.toHaveProperty('automation_signals');
    } finally { await node.close(); }
});

it('BS-6 matches Node and Web across every subset, including replay exclusions', async () => {
    const config = () => webConfig({ automationSignals: enabled });
    const node = createAgentGuard(config()), web = createWebGuard({ ...config(), store: memoryStore() });
    try {
        for (let mask = 0; mask < 8; mask++) {
            const expected = all.filter((_, i) => mask & (1 << i));
            for (const g of [node, web]) {
                const inspect = (r: ReturnType<typeof visit>) => g.inspect({ ...r, headers: { ...r.headers, 'user-agent': 'Mozilla/5.0 case-' + mask } });
                if (!(mask & 1)) await inspect(visit('/site.js'));
                if (!(mask & 2)) await inspect(visit('/robots.txt'));
                if (mask & 4) for (const p of pages) await inspect(visit(p, 'HEAD'));
                for (const p of pages) await inspect(visit(p));
                for (const req of [visit('/.env'), visit('/wp-admin'), visit('/llms.txt'), replay]) {
                    const event = (await inspect(req)).events[0]!;
                    const signals = req === replay ? expected.filter(s => s !== 'skipped_robots') : expected;
                    if (signals.length) expect(event.automation_signals).toEqual(signals);
                    else expect(event).not.toHaveProperty('automation_signals');
                }
            }
        }
    } finally { await node.close(); await web.close(); }
});

it('BS-6 keeps Web stateless without a store and leaves TCP observations untouched', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = webConfig({ automationSignals: enabled });
    const web = createWebGuard(config), node = createAgentGuard(config);
    try {
        for (const p of pages) await web.inspect(visit(p));
        expect((await web.inspect(visit('/.env'))).events[0]).not.toHaveProperty('automation_signals');
        expect(warn).toHaveBeenCalledTimes(1);
        await node.inspect(visit('/.env'));
        const tcp = await node.inspect(visit('/robots.txt'), { tcpBanner: true });
        expect(tcp.events[0]).not.toHaveProperty('automation_signals');
        expect((await node.inspect(visit('/wp-admin'))).events[0]?.automation_signals).toEqual(['skipped_robots']);
    } finally { await node.close(); await web.close(); }
});

it('BS-6 bounds the LRU, handles rollback and expires even on a read', () => {
    expect(new BehaviorTracker().capacity).toBe(2048);
    const tracker = new BehaviorTracker({ capacity: 2 });
    for (const key of ['a', 'b']) tracker.observe(key, visit('/'), 100);
    expect(tracker.signals('a', 'probe', 101)).toEqual(['skipped_robots']);
    tracker.observe('c', visit('/'), 102);
    expect(tracker.size).toBe(2);
    expect(tracker.signals('b', 'probe', 100)).toBeUndefined();
    expect(tracker.signals('a', 'probe', 0)).toEqual(['skipped_robots']);
    expect(tracker.signals('a', 'probe', 1_800_100)).toBeUndefined();
    expect(tracker.size).toBe(1);
});

it('BS-6 normalizes asset paths and bounds both serialized sets after truncation', () => {
    for (const path of ['/.env', '/.js', '/a.css/b', '/a.js.html', '/static/page'])
        expect(isStaticAssetPath(path, [])).toBe(false);
    expect(isStaticAssetPath('/cdn/file', ['/CDN/'])).toBe(true);
    expect(isStaticAssetPath('/font.WOFF2')).toBe(true);
    const options = resolveBehaviorOptions({ minPageRequests: 2, minMethodEnumPaths: 2 });
    const long = '/' + 'x'.repeat(127);
    let state;
    for (const method of ['GET', 'HEAD'])
        for (const path of [long + 'a', long + 'b', '/2', '/3']) state = observeBehavior(state, { method, path }, options, 0);
    expect(state).toMatchObject({ pages: [long, '/2'], methodEnum: [long, '/2'] });
    for (const type of ['crawler_bypass', 'alert_sent', 'alert_failed', 'trap_block', 'trap_circuit_open', 'exhaust_budget_spent',
        'canary_callback', 'honeyfile_read', 'incident_ack', 'incident_escalated', 'incident_reminder', 'hook_result'] as const)
        expect(behaviorSignals(state!, type, options)).toBeUndefined();
    expect(observeBehavior(state, visit('/fresh'), options, 1_800_000)).toMatchObject({ pages: ['/fresh'], methodEnum: [] });
});

it('BS-7 validates a real event and rejects invalid, duplicate and excessive signals', async () => {
    const { $schema: _draft, ...body } = JSON.parse(readFileSync('schema/event.v1.json', 'utf8'));
    const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
    app.post('/', { schema: { body } }, async () => ({ ok: true }));
    const g = createAgentGuard(webConfig({ automationSignals: enabled }));
    try {
        for (const p of pages) { await g.inspect(visit(p)); await g.inspect(visit(p, 'HEAD')); }
        const event = (await g.inspect(visit('/.env'))).events[0]!;
        expect(event.automation_signals).toEqual(all);
        expect((await app.inject({ method: 'POST', url: '/', payload: event })).statusCode).toBe(200);
        for (const automation_signals of [['unknown'], [all[0], all[0]], [...all, all[1]], 'skipped_robots'])
            expect((await app.inject({ method: 'POST', url: '/', payload: { ...event, automation_signals } })).statusCode).toBe(400);
    } finally { await app.close(); await g.close(); }
});

it('BS-7 keeps behavior Web-neutral and free of regex literals', () => {
    const file = 'src/core/behavior.ts';
    const source = readFileSync(file, 'utf8');
    for (const word of ['node:', 'Buffer', 'process']) expect(source).not.toContain(word);
    expect(regexInventory().filter(entry => entry.file === file)).toEqual([]);
});
