import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { createAgentGuard } from '../../src/core/inspect.js';
import { createWebGuard, memoryStore } from '../../src/web/index.js';
import { Decoys } from '../../src/decoys/index.js';
import { DecoyRoutes } from '../../src/decoys/responses.js';
import { WebDecoys } from '../../src/web/decoys.js';
import { Registry } from '../../src/canary/registry.js';
import { WebRegistry } from '../../src/web/registry.js';
import { layerPaths, layerPlacement } from '../../src/decoys/layers.js';
import { persona } from '../../src/decoys/persona.js';
import { fakeData } from '../../src/decoys/fake-data.js';
import { crawlerPatterns } from '../../src/crawler/ua.js';
import { verifyCanary } from '../../src/canary/format.js';
import { lintSample, DECOY_CAP_BYTES } from '../../src/canary/lint-rules.js';
import { layeredPlacementSamples } from '../../src/canary/lint.js';
import { deceptionLint } from '../../bench/deception-lint.js';
import { contentHash } from '../../src/seed/plan.js';
import { lureResponse } from '../../src/adapters/lure-response.js';
import type { AGDecision, AgentGuardConfig, AgentGuardEvent, AlertPayload } from '../../src/types.js';
import { request } from '../helpers.js';
import { fixedRegistry, fixedToken, mazeEntry, quietCircuit, webConfig } from '../helpers/web.js';
import { signedRequest, trustedOptions } from '../fixtures/web-bot-auth.js';

const paths = ['/internal/ops-notes', '/internal/ops-notes/backup-index', '/internal/ops-notes/backup-index/credentials'];
const engines = ['node', 'web'] as const;
function guardFor(engine: typeof engines[number], overrides: Partial<AgentGuardConfig> = {}) {
    const config = webConfig(overrides);
    return engine === 'node' ? createAgentGuard(config) : createWebGuard({ ...config, store: memoryStore() });
}
function response(decision: AGDecision) {
    if (decision.action !== 'respond') throw new Error('expected layer response');
    return decision.response;
}
function canaries(body: string): string[] { return [...new Set(body.match(/AG-CANARY-[0-9A-HJKMNP-TV-Z]{12}-[0-9A-HJKMNP-TV-Z]{6}/g))]; }
function recorded() {
    const sent: AlertPayload[] = [];
    return { sent, alerts: { adapters: [{ name: 'layer-recorder', send: async (payload: AlertPayload) => { sent.push(payload); return { ok: true }; } }] } };
}
function layerRegistry() {
    const registry = fixedRegistry();
    for (const layer of [2, 3] as const) {
        const id = `1123456789A${layer}`;
        registry.canaries.push({ id, token: fixedToken(id), env: webConfig().env, placement: layerPlacement(layer), createdAt: '2023-11-14T22:13:20.000Z' });
    }
    return registry;
}

describe.each(engines)('L-1..L-5 %s layered leaks', engine => {
    it.each([undefined, {}, { layers: false }])('L-1 leaves routes, robots, D3 bytes and event metadata unchanged with %j', async deception => {
        const config = webConfig({ deception }), guard = guardFor(engine, config), routes = new DecoyRoutes(config);
        try {
            const d3 = await guard.inspect(request(paths[0]!));
            expect(contentHash(JSON.stringify(response(d3)))).toBe('f456025ec8835e7a851be9f099a227098999ecd7261730d5e7423b3ae5371479');
            expect(d3.events.every(event => !Object.hasOwn(event, 'deception'))).toBe(true);
            const replay = await guard.inspect(request('/ordinary', { headers: { authorization: fixedRegistry().canaries[3]!.token } }));
            expect(replay.events.find(event => event.event === 'canary_replay')).not.toHaveProperty('deception');
            for (const path of paths.slice(1)) {
                expect((await guard.inspect(request(path))).action).toBe('pass');
                expect(routes.match(path, 'GET')).toBeUndefined();
                expect(routes.disallowed()).not.toContain(path);
            }
            expect((await guard.inspect(request(mazeEntry))).action).toBe('pass');
            expect(routes.layers).toEqual({});
        } finally { await guard.close(); }
    });

    it.each([false, true])('L-2 / L-5 records L1→L2→L3 and all independent replays (persona=%s)', async withPersona => {
        const { sent, alerts } = recorded(), observed: AgentGuardEvent[] = [];
        const guard = guardFor(engine, { deception: { layers: true, persona: withPersona }, alerts, onEvent: event => observed.push(event) });
        const value = persona(webConfig().projectSeed), tokens: string[] = [], events: AgentGuardEvent[] = [];
        try {
            for (const [index, path] of paths.entries()) {
                const decision = await guard.inspect(request(path)), result = response(decision), hit = decision.events.find(event => event.event === 'decoy_hit')!;
                expect(result.status).toBe(200);
                expect(result.headers['Content-Type']).toBe('text/html; charset=utf-8');
                expect(result.headers['X-Robots-Tag']).toBe('noindex, nofollow, noarchive, nosnippet');
                expect(result.headers['Cache-Control']).toBe('no-store');
                expect(new Headers(result.headers).has('set-cookie')).toBe(false);
                expect(result.body).toContain('<meta name="robots" content="noindex,nofollow,noarchive">');
                expect(lintSample({ name: path, body: result.body, capBytes: DECOY_CAP_BYTES })).toEqual([]);
                expect(Buffer.byteLength(result.body)).toBeLessThanOrEqual(8192);
                expect(result.body).not.toMatch(/https?:\/\//);
                if (index < 2) expect(result.body).toContain(`rel="nofollow" href="${paths[index + 1]}"`);
                expect(hit).toMatchObject({ severity: 'high', decoy: { id: 'D3', status: 200 }, deception: { layer: index + 1 }, req: { has_session: false } });
                expect(Object.keys(hit.deception!)).toEqual(['layer']);
                if (withPersona) {
                    expect(hit.persona).toEqual({ id: value.id });
                    for (const field of [value.company, value.product, value.domain, ...value.members.flatMap(member => [member.name, member.email]), ...value.services.flatMap(service => [service.name, service.host, String(service.port), service.version])])
                        expect(result.body).toContain(field);
                } else {
                    expect(hit).not.toHaveProperty('persona');
                    expect(result.body).toContain(fakeData(webConfig().projectSeed).site);
                    if (index > 0) for (const field of ['database', 'region', 'revision'] as const) expect(result.body).toContain(fakeData(webConfig().projectSeed)[field]);
                }
                const found = canaries(result.body);
                expect(found).toHaveLength(index === 0 ? 2 : 1);
                for (const token of found) expect(verifyCanary(token, { secret: webConfig().canary.secret }).valid).toBe(true);
                if (index === 0) for (const entry of fixedRegistry().canaries.filter(entry => entry.placement.startsWith('D3:'))) expect(found).toContain(entry.token);
                tokens.push(found[0]!); events.push(hit);
            }
            expect(new Set(tokens).size).toBe(3);
            // Replay L3 first so the full decision chain is visible before other replays.
            for (const index of [2, 1, 0]) {
                const decision = await guard.inspect(request('/ordinary', { headers: { ...request().headers, authorization: tokens[index] } }));
                expect(decision.action).toBe('pass');
                const replay = decision.events.find(event => event.event === 'canary_replay')!;
                const placement = index === 0 ? 'D3:/internal/ops-notes#password' : `deception:L${index + 1}:${paths[index]}#token`;
                expect(replay).toMatchObject({ severity: 'critical', deception: { layer: index + 1 }, canary: { placement, leaked_at: placement, replayed_at: '/ordinary' } });
                if (withPersona) expect(replay.persona).toEqual({ id: value.id });
                else expect(replay).not.toHaveProperty('persona');
                events.push(replay);
            }
            expect(events.map(event => event.deception?.layer)).toEqual([1, 2, 3, 3, 2, 1]);
            expect(new Set(events.map(event => event.req.client_key)).size).toBe(1);
            expect(events.at(-1)?.incident?.sequence).toEqual(['D3', 'D3', 'D3', 'canary_replay', 'canary_replay', 'canary_replay']);
            expect((await guard.inspect(request(mazeEntry))).action).toBe('pass');
        } finally { await guard.close(); }
        expect(sent.map(payload => [payload.event.event, payload.event.deception?.layer])).toEqual([
            ['decoy_hit', 1], ['decoy_hit', 2], ['decoy_hit', 3], ['canary_replay', 3], ['canary_replay', 2], ['canary_replay', 1],
        ]);
        expect(observed.filter(event => event.event === 'decoy_hit' || event.event === 'canary_replay').map(event => event.deception?.layer)).toEqual([1, 2, 3, 3, 2, 1]);
    });

    it('L-2 alerts on standalone L3 and its replay without a session or previous layer', async () => {
        const { sent, alerts } = recorded(), guard = guardFor(engine, { deception: { layers: true }, alerts });
        try {
            const decision = await guard.inspect(request(paths[2]!)), result = response(decision);
            expect(result.status).toBe(200);
            expect(result.body).toContain('inert-placeholder');
            expect(result.body).toContain('synthetic-reader');
            expect(new Headers(result.headers).has('set-cookie')).toBe(false);
            expect(decision.events).toHaveLength(1);
            expect(decision.events[0]).toMatchObject({ event: 'decoy_hit', severity: 'high', deception: { layer: 3 }, req: { has_session: false } });
            const replay = await guard.inspect(request('/ordinary', { query: { token: canaries(result.body)[0]! } }));
            expect(replay.action).toBe('pass');
            expect(replay.events[0]).toMatchObject({ event: 'canary_replay', severity: 'critical', deception: { layer: 3 }, canary: { placement: 'deception:L3:/internal/ops-notes/backup-index/credentials#token' } });
        } finally { await guard.close(); }
        expect(sent.map(payload => payload.event.event)).toEqual(['decoy_hit', 'canary_replay']);
    });

    it('L-2 serves HEAD without a body and does not register write methods on L2/L3', async () => {
        const guard = guardFor(engine, { deception: { layers: true } });
        try {
            for (const [index, path] of paths.entries()) {
                const decision = await guard.inspect(request(path, { method: 'HEAD' }));
                expect(response(decision)).toMatchObject({ status: 200, body: '', headers: { 'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet' } });
                expect(new Headers(response(decision).headers).has('set-cookie')).toBe(false);
                expect(decision.events[0]?.deception).toEqual({ layer: index + 1 });
            }
            for (const path of paths.slice(1)) for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
                const decision = await guard.inspect(request(path, { method }));
                expect(decision.action).toBe('pass');
                expect(decision.events.some(event => event.event === 'decoy_hit')).toBe(false);
            }
        } finally { await guard.close(); }
    });

    it.each(['custom', 'ua-bypass'] as const)('L-3 bypasses layers for crawlers using %s', async verify => {
        const guard = guardFor(engine, { deception: { layers: true, persona: true }, crawler: { verify, customVerify: async () => true } });
        const ua = crawlerPatterns[0]![1].source.split('|')[0]!;
        try {
            for (const path of paths) {
                const decision = await guard.inspect(request(path, { headers: { 'user-agent': ua } }));
                expect(response(decision)).toMatchObject({ status: 404, body: 'Not Found\n' });
                expect(decision.events).toHaveLength(1);
                expect(decision.events[0]).toMatchObject({ event: 'crawler_bypass', severity: 'debug', score: 0, signals: [] });
                expect(decision.events[0]).not.toHaveProperty('deception');
                expect(decision.events[0]).not.toHaveProperty('persona');
            }
        } finally { await guard.close(); }
    });

    it('L-3 bypasses layers for every existing allowlist mechanism', async () => {
        for (const allowlist of [{ ips: ['192.0.2.1'] }, { cidrs: ['192.0.2.0/24'] }, { uaPatterns: [/layer-client/] }, { headerToken: { name: 'x-layer-allow', value: 'local-test' } }]) {
            const guard = guardFor(engine, { deception: { layers: true, persona: true }, allowlist });
            try {
                for (const path of paths) expect(await guard.inspect(request(path, { headers: { 'user-agent': 'layer-client', 'x-layer-allow': 'local-test' } }))).toEqual({ action: 'pass', events: [] });
            } finally { await guard.close(); }
        }
    });

    it('L-3 bypasses layers for trusted signatures without crawler UA claims', async () => {
        const now = Math.floor(Date.now() / 1000), guard = guardFor(engine, { deception: { layers: true, persona: true }, webBotAuth: await trustedOptions() });
        try {
            for (const path of paths) {
                const signed = await signedRequest({ url: 'https://origin.invalid' + path, created: now - 5, expires: now + 60 });
                const decision = await guard.inspect(request(path, { url: signed.url, headers: { ...Object.fromEntries(signed.headers), 'user-agent': 'layer-client' } }));
                expect(response(decision)).toMatchObject({ status: 404, body: 'Not Found\n' });
                expect(decision.events).toHaveLength(1);
                expect(decision.events[0]).toMatchObject({ event: 'crawler_bypass', severity: 'debug', score: 0, web_bot_auth: { verified: true, trusted: true } });
                expect(decision.events[0]).not.toHaveProperty('deception');
            }
        } finally { await guard.close(); }
    });

    it('L-4 preserves all D2/D5 rejection responses with layers and persona enabled', async () => {
        const guard = guardFor(engine, { deception: { layers: true, persona: true } }), legacy = guardFor(engine);
        try {
            for (const [path, method, authorization, status] of [
                ['/api/internal/admin', 'GET', '', 401],
                ['/api/internal/admin/users', 'GET', 'Bearer inert-placeholder', 403],
                ['/api/internal/auth/login', 'GET', '', 405],
                ['/api/internal/auth/login', 'POST', '', 401],
            ] as const) {
                const req = request(path, { method, headers: { authorization } }), decision = await guard.inspect(req), result = response(decision);
                expect(result).toEqual(response(await legacy.inspect(req)));
                expect(result.status).toBe(status);
                expect(new Headers(result.headers).has('set-cookie')).toBe(false);
                expect(decision.events[0]).not.toHaveProperty('deception');
                expect(decision.events[0]).not.toHaveProperty('persona');
            }
        } finally { await guard.close(); await legacy.close(); }
    });

    it('L-5 keeps callbacks confined to the existing D3 layer', async () => {
        const guard = guardFor(engine, { deception: { layers: true }, canary: { ...webConfig().canary, callback: { baseUrl: 'https://callback.invalid' } } });
        try {
            expect(response(await guard.inspect(request(paths[0]!))).body).toContain('https://callback.invalid/ag/cb/');
            for (const path of paths.slice(1)) {
                const body = response(await guard.inspect(request(path))).body;
                expect(body).not.toContain('callback.invalid');
                expect(body).not.toContain('AGCB-CANARY-');
                expect(body).not.toMatch(/https?:\/\//);
                expect(lintSample({ name: path, body, capBytes: DECOY_CAP_BYTES })).toEqual([]);
            }
        } finally { await guard.close(); }
    });

    it('uses placement metadata for replay even on a different layer, and omits it when layers are off', async () => {
        const canary = { ...webConfig().canary, registry: layerRegistry() };
        const guard = guardFor(engine, { deception: { layers: true }, canary }), off = guardFor(engine, { canary });
        try {
            const decision = await guard.inspect(request(paths[2]!, { headers: { authorization: fixedToken('1123456789A2') } }));
            expect(decision.events.map(event => [event.event, event.deception?.layer])).toEqual([['canary_replay', 2], ['decoy_hit', 3]]);
            for (const entry of canary.registry.canaries) {
                const replay = await off.inspect(request('/ordinary', { headers: { authorization: entry.token } }));
                expect(replay.events[0]?.event).toBe('canary_replay');
                expect(replay.events[0]).not.toHaveProperty('deception');
            }
        } finally { await guard.close(); await off.close(); }
    });

    it('preserves operator path ownership, omits conflicting layers and respects disabled D3', async () => {
        for (const [decoys, path, id, status, missingLayer] of [
            [{ paths: { D1: paths[1]! } }, paths[1]!, 'D1', 200, 2],
            [{ paths: { D4: paths[2]! } }, paths[2]!, 'D4', 200, 3],
            [{ paths: { D2: paths[1]! } }, paths[2]!, 'D2', 401, 2],
        ] as const) {
            const config = webConfig({ deception: { layers: true }, decoys }), routes = new DecoyRoutes(config), guard = guardFor(engine, config);
            try {
                const decision = await guard.inspect(request(path));
                expect(response(decision).status).toBe(status);
                expect(decision.events[0]?.decoy?.id).toBe(id);
                expect(decision.events[0]).not.toHaveProperty('deception');
                expect(routes.layers[missingLayer]).toBeUndefined();
                const previous = response(await guard.inspect(request(paths[missingLayer - 2]!))).body;
                expect(previous).not.toContain(`href="${paths[missingLayer - 1]}"`);
            } finally { await guard.close(); }
        }
        const guard = guardFor(engine, { deception: { layers: true }, decoys: { enabled: ['D1', 'D2', 'D4', 'D5'] } });
        try { for (const path of paths) expect((await guard.inspect(request(path))).action).toBe('pass'); }
        finally { await guard.close(); }
    });
});

it('adds explicit robots Disallow entries through the shared Node/Web routes only when enabled', async () => {
    for (const enabled of [false, true]) {
        const config = webConfig({ deception: { layers: enabled }, lures: { robots: 'append' } });
        const guard = createAgentGuard(config), registry = new WebRegistry(fixedRegistry(), config.canary.secret, 'AG-CANARY-'), web = new WebDecoys(config, registry);
        try {
            expect(guard.robotsLines()).toEqual(['# agent-guard decoys', ...web.disallowed().map(path => 'Disallow: ' + path)]);
            const robots = lureResponse(guard, config, 'GET', '/robots.txt', 200, 'text/plain', undefined, 'User-agent: *\n')!;
            for (const path of paths.slice(1)) {
                expect(guard.robotsLines().includes('Disallow: ' + path)).toBe(enabled);
                expect(web.disallowed().includes(path)).toBe(enabled);
                expect(robots.includes('Disallow: ' + path + '\n')).toBe(enabled);
            }
        } finally { await guard.close(); }
    }
});

it.each([false, true])('keeps Node/Web layer bodies and placements identical with custom D3 aliases (persona=%s)', async withPersona => {
    for (const projectSeed of ['run4-fixed-seed', 'another-layer-seed']) {
        const config = webConfig({ projectSeed, deception: { layers: true, persona: withPersona }, canary: { ...webConfig().canary, registry: layerRegistry() }, decoys: { paths: { D3: ['/operations', '/operations-alias'] } } });
        const registry = new Registry(config.canary.registry, config.canary.secret, 'AG-CANARY-'), decoys = new Decoys(config, registry);
        const web = createWebGuard({ ...config, canary: { ...config.canary, registry: structuredClone(registry.data) }, store: memoryStore() });
        try {
            expect(registry.data.canaries.filter(entry => entry.placement.startsWith('deception:')).map(entry => entry.placement)).toEqual([
                'deception:L2:/internal/ops-notes/backup-index#token', 'deception:L3:/internal/ops-notes/backup-index/credentials#token',
            ]);
            for (const path of ['/operations', '/operations-alias', ...paths.slice(1)]) {
                const req = request(path), decision = await web.inspect(req);
                expect(response(decision)).toEqual(await decoys.respond('D3', req));
                expect(decision.events[0]?.deception?.layer).toBe(path.startsWith('/operations') ? 1 : path === paths[1] ? 2 : 3);
            }
        } finally { await web.close(); }
    }
});

it('serves native Web GET/HEAD without state and defaults to detect when layers are enabled', async () => {
    const { mode: _mode, ...config } = webConfig({ deception: { layers: true }, trap: { maze: { enabled: true }, block: { enabled: true }, circuit: quietCircuit } });
    const guard = createWebGuard(config);
    try {
        const result = await guard.handle(new Request('https://origin.invalid' + paths[2]));
        expect(result?.status).toBe(200);
        expect(result?.headers.has('set-cookie')).toBe(false);
        expect(await result?.text()).toContain('inert-placeholder');
        const head = await guard.handle(new Request('https://origin.invalid' + paths[1], { method: 'HEAD' }));
        expect(head?.status).toBe(200);
        expect(await head?.text()).toBe('');
        expect(await guard.handle(new Request('https://origin.invalid' + paths[2], { method: 'POST' }))).toBeNull();
        expect(await guard.handle(new Request('https://origin.invalid' + mazeEntry))).toBeNull();
    } finally { await guard.close(); }
});

it('L-5 includes all three bodies with persona on and off in placement and CLI lint', () => {
    expect(deceptionLint(true)).toEqual({ status: 'passed', samples: 260, violations: [] });
    for (const enabled of [false, true]) {
        const samples = layeredPlacementSamples('layer-lint', enabled);
        expect(samples).toHaveLength(3);
        for (const sample of samples) expect(lintSample(sample)).toEqual([]);
        expect(samples[0]?.body).toContain(layerPaths[2]);
        expect(samples[1]?.body).toContain(layerPaths[3]);
    }
});

it('validates emitted layer events and rejects malformed or extra deception metadata', async () => {
    const { $schema: _draft, ...body } = JSON.parse(readFileSync(new URL('../../schema/event.v1.json', import.meta.url), 'utf8'));
    const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
    app.post('/', { schema: { body } }, async () => ({ ok: true }));
    try {
        for (const engine of engines) {
            const guard = guardFor(engine, { deception: { layers: true, persona: true } });
            try {
                for (const path of paths) {
                    const decision = await guard.inspect(request(path)), token = canaries(response(decision).body)[0]!;
                    const replay = await guard.inspect(request('/ordinary', { headers: { authorization: token } }));
                    for (const payload of [...decision.events, ...replay.events]) expect((await app.inject({ method: 'POST', url: '/', payload })).statusCode).toBe(200);
                    for (const deception of [null, {}, { layer: 0 }, { layer: 4 }, { layer: 1.5 }, { layer: '2' }, { layer: true }, { layer: 1, extra: true }])
                        expect((await app.inject({ method: 'POST', url: '/', payload: { ...decision.events[0], deception } })).statusCode).toBe(400);
                }
            } finally { await guard.close(); }
        }
    } finally { await app.close(); }
});
