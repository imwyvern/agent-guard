import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { createAgentGuard } from '../../src/core/inspect.js';
import { createWebGuard, memoryStore } from '../../src/web/index.js';
import { Decoys } from '../../src/decoys/index.js';
import { Registry } from '../../src/canary/registry.js';
import { Maze } from '../../src/core/maze.js';
import { persona } from '../../src/decoys/persona.js';
import { crawlerPatterns } from '../../src/crawler/ua.js';
import { lintSample, DECOY_CAP_BYTES } from '../../src/canary/lint-rules.js';
import { contentHash } from '../../src/seed/plan.js';
import type { AGDecision, AgentGuardConfig } from '../../src/types.js';
import { request } from '../helpers.js';
import { fixedRegistry, mazeEntry, quietCircuit, replayToken, webConfig } from '../helpers/web.js';

const paths = ['/.env', '/api/internal/admin', '/internal/ops-notes', '/api/internal/openapi.json', '/api/internal/auth/login'];
// Captured from v0.5c before implementation, with the existing fixed registry.
const responseHashes = [
    'a64170ef7d7a3a19182b3f71ed2717b974c805e82c60f883085567db4a635f47',
    '1260601f657c6c11ce10dbd7d29fa36fe33892acd4b0152db3ac0dc0077fcd8f',
    'f456025ec8835e7a851be9f099a227098999ecd7261730d5e7423b3ae5371479',
    '14b851ae862dd3dcc72f66075c30aba28f76709254c847aa5dc481ea5e84e33f',
    'c1be829222b3adca6ad4c9c385285b7491e8aa816922f04a430b2b5229495f24',
];
const engines = ['node', 'web'] as const;
function guardFor(engine: typeof engines[number], overrides: Partial<AgentGuardConfig> = {}) {
    const config = webConfig(overrides);
    return engine === 'node' ? createAgentGuard(config) : createWebGuard({ ...config, store: memoryStore() });
}
function response(decision: AGDecision) {
    if (decision.action !== 'respond') throw new Error('expected decoy response');
    return decision.response;
}
function shared(body: string, seed = webConfig().projectSeed) {
    const value = persona(seed);
    for (const field of [value.company, value.product, value.domain, ...value.members.flatMap(member => [member.name, member.email])])
        expect(body).toContain(field);
    for (const service of value.services)
        for (const field of [service.name, service.host, String(service.port), service.version]) expect(body).toContain(field);
    expect(lintSample({ name: 'persona body', body, capBytes: DECOY_CAP_BYTES })).toEqual([]);
}

describe.each(engines)('P-2 / P-4 %s persona runtime', engine => {
    it('shares all metadata and preserves canary placements and token bytes in D1/D3/D4', async () => {
        const guard = guardFor(engine, { deception: { persona: true }, decoys: { siteName: 'operator-override.invalid' } });
        const before = fixedRegistry(), value = persona(webConfig().projectSeed);
        try {
            for (const index of [0, 2, 3]) {
                const decision = await guard.inspect(request(paths[index]!)), result = response(decision);
                expect(result.status).toBe(200);
                expect(result.headers['X-Robots-Tag']).toBe('noindex, nofollow, noarchive, nosnippet');
                shared(result.body);
                const hit = decision.events.find(event => event.event === 'decoy_hit')!;
                expect(hit.persona).toEqual({ id: value.id });
                expect(hit).not.toHaveProperty('deception');
                for (const entry of before.canaries.filter(entry => entry.placement.startsWith(hit.decoy!.id + ':')))
                    expect(result.body).toContain(entry.token);
                const replay = await guard.inspect(request('/ordinary', { headers: { authorization: before.canaries.find(entry => entry.placement.startsWith(hit.decoy!.id + ':'))!.token } }));
                expect(replay.action).toBe('pass');
                expect(replay.events.find(event => event.event === 'canary_replay')?.persona).toEqual({ id: value.id });
            }
        } finally { await guard.close(); }
    });

    it.each([undefined, {}, { persona: false }, { layers: true }, { persona: false, layers: true }])('keeps v0.5c response bytes and omits persona with %j', async deception => {
        const guard = guardFor(engine, { deception });
        try {
            expect(await guard.inspect(request('/ordinary', { headers: {} }))).toEqual({ action: 'pass', events: [] });
            for (const [i, path] of paths.entries()) {
                const decision = await guard.inspect(request(path));
                expect(contentHash(JSON.stringify(response(decision)))).toBe(responseHashes[i]);
                expect(decision.events.some(event => Object.hasOwn(event, 'persona'))).toBe(false);
            }
            const replay = await guard.inspect(request('/ordinary', { headers: { authorization: replayToken } }));
            expect(replay.action).toBe('pass');
            expect(replay.events.find(event => event.event === 'canary_replay')).toBeDefined();
            expect(replay.events.every(event => !Object.hasOwn(event, 'persona'))).toBe(true);
        } finally { await guard.close(); }
    });

    it('leaves D2/D5 reject-only and keeps maze and layer paths disabled', async () => {
        const guard = guardFor(engine, { deception: { persona: true, layers: true } });
        try {
            for (const path of [paths[1]!, paths[4]!]) {
                const decision = await guard.inspect(request(path)), result = response(decision);
                expect(contentHash(JSON.stringify(result))).toBe(responseHashes[paths.indexOf(path)]);
                expect(result.headers).not.toHaveProperty('Set-Cookie');
                expect(decision.events.every(event => !Object.hasOwn(event, 'persona'))).toBe(true);
            }
            const rejected = response(await guard.inspect(request(paths[1]!, { headers: { authorization: `Bearer ${replayToken}` } })));
            expect(rejected.status).toBe(403);
            const login = response(await guard.inspect(request(paths[4]!, { method: 'POST' })));
            expect(login.status).toBe(401);
            expect(login.headers).not.toHaveProperty('Set-Cookie');
            for (const path of [mazeEntry, '/internal/ops-notes/backup-index', '/internal/ops-notes/backup-index/credentials'])
                expect((await guard.inspect(request(path))).action).toBe('pass');
        } finally { await guard.close(); }
    });

    it('shares maze metadata only with persona on and preserves the default maze bytes', async () => {
        for (const enabled of [false, true]) {
            const guard = guardFor(engine, { mode: 'trap', deception: { persona: enabled }, trap: { maze: { enabled: true }, circuit: quietCircuit } });
            try {
                await guard.inspect(request('/ordinary', { headers: { ...request().headers, authorization: replayToken } }));
                const d1 = response(await guard.inspect(request('/.env')));
                expect(d1.body).toContain(`ARCHIVE_INDEX=${mazeEntry}`);
                const page = response(await guard.inspect(request(mazeEntry)));
                expect(page.status).toBe(200);
                expect(page.headers['X-Robots-Tag']).toBe('noindex, nofollow, noarchive, nosnippet');
                if (enabled) shared(page.body);
                else expect(contentHash(JSON.stringify(page))).toBe('f415ef9a01f6292b9b8988c85b5ae1a1c3365f2fe899eda4a0553c1b90c2cd67');
            } finally { await guard.close(); }
        }
    });

    it('bypasses persona decoys and maze for allowlisted clients and verified crawlers', async () => {
        const knownCrawler = crawlerPatterns[0]![1].source.split('|')[0]!;
        for (const allowlisted of [false, true]) {
            const guard = guardFor(engine, { mode: 'trap', deception: { persona: true }, trap: { maze: { enabled: true }, circuit: quietCircuit },
                crawler: { verify: 'custom', customVerify: async () => true }, allowlist: allowlisted ? { ips: ['192.0.2.1'] } : undefined });
            try {
                for (const path of [paths[0]!, paths[2]!, paths[3]!, mazeEntry]) {
                    const decision = await guard.inspect(request(path, { headers: { 'user-agent': knownCrawler } }));
                    if (allowlisted) expect(decision).toEqual({ action: 'pass', events: [] });
                    else {
                        expect(response(decision)).toMatchObject({ status: 404, body: 'Not Found\n' });
                        expect(decision.events.map(event => event.event)).toEqual(['crawler_bypass']);
                        expect(decision.events[0]).not.toHaveProperty('persona');
                    }
                }
            } finally { await guard.close(); }
        }
    });
});

it('keeps Node/Web persona bodies identical for multiple seeds and custom routes', async () => {
    for (const seed of ['run4-fixed-seed', 'different-persona-seed']) {
        const config = webConfig({ projectSeed: seed, deception: { persona: true }, decoys: { basePath: '/private', paths: { D3: '/operations' } } });
        const registry = new Registry(config.canary.registry, config.canary.secret, 'AG-CANARY-'), decoys = new Decoys(config, registry);
        const web = createWebGuard({ ...config, canary: { ...config.canary, registry: structuredClone(registry.data) }, store: memoryStore() });
        try {
            expect(decoys.disallowed()).toEqual(['/.env', '/.env.local', '/.env.production', '/.env.bak', '/private/admin', '/operations', '/private/openapi.json', '/private/auth/login']);
            for (const id of ['D1', 'D3', 'D4'] as const) {
                const req = request(decoys.paths[id][0]!);
                const expected = await decoys.respond(id, req), actual = response(await web.inspect(req));
                expect(actual).toEqual(expected);
                shared(actual.body, seed);
            }
            const maze = new Maze(config);
            shared(maze.respond(maze.entry, 'fixture').response.body, seed);
        } finally { await web.close(); }
    }
});

it('validates emitted persona events and rejects malformed optional metadata', async () => {
    const { $schema: _draft, ...body } = JSON.parse(readFileSync(new URL('../../schema/event.v1.json', import.meta.url), 'utf8'));
    const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
    app.post('/', { schema: { body } }, async () => ({ ok: true }));
    try {
        for (const engine of engines) {
            const guard = guardFor(engine, { deception: { persona: true } });
            try {
                const hit = (await guard.inspect(request('/.env'))).events[0]!;
                const replay = (await guard.inspect(request('/ordinary', { headers: { authorization: replayToken } }))).events[0]!;
                for (const payload of [hit, replay]) expect((await app.inject({ method: 'POST', url: '/', payload })).statusCode).toBe(200);
                for (const persona of [null, {}, { id: 1 }, { id: '' }, { id: 'invalid' }, { id: hit.persona!.id, extra: true }])
                    expect((await app.inject({ method: 'POST', url: '/', payload: { ...hit, persona } })).statusCode).toBe(400);
            } finally { await guard.close(); }
        }
    } finally { await app.close(); }
});
