import { createServer, type RequestListener } from 'node:http';
import { Readable } from 'node:stream';
import express from 'express';
import fastify from 'fastify';
import Koa from 'koa';
import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import { listenLocal } from '../../examples/shared/loopback.js';
import { createAgentGuard, AgentGuardConfigError, type AgentGuardEvent,
    contentUsageHeader, aiprefRobotsLines, appendLlmsTxt, llmsTxtLine, spaBundleComment, lintSample } from '../../src/index.js';
import { validateConfig } from '../../src/config.js';
import { wrap } from '../../src/adapters/node.js';
import { agentGuard as expressGuard } from '../../src/adapters/express.js';
import { agentGuard as fastifyGuard } from '../../src/adapters/fastify.js';
import { agentGuard as koaGuard } from '../../src/adapters/koa.js';
import { agentGuard as honoGuard } from '../../src/adapters/hono.js';
import { withAgentGuard } from '../../src/adapters/workers.js';
import { honoWeb } from '../../src/adapters/hono-web.js';
import { bunHandler } from '../../src/adapters/bun.js';
import { denoHandler } from '../../src/adapters/deno.js';
import * as web from '../../src/web/index.js';
import { fixedRegistry, webConfig } from '../helpers/web.js';
import { now, signedRequest, trustedOptions } from '../fixtures/web-bot-auth.js';

const lures = { robots: 'append', llmsTxt: true, htmlComment: { paths: ['/docs', '/large', '/stream'] }, contentUsage: { 'train-ai': 'n' } } as const;
const config = () => webConfig({ lures: { ...lures, htmlComment: { paths: [...lures.htmlComment.paths] } }, store: web.memoryStore() });
const token = 'DEMO-CANARY-inert';
const big = '界'.repeat(349526);
const req = (path: string, method = 'GET') => new Request('http://host.invalid' + path, { method });

it('LURE-1 validates dictionary members, paths and build-time comments before rendering', () => {
    const js = '/* internal-auth-staging: endpoint=/api/internal/auth/login token=' + token + ' */';
    const html = '<!-- internal-auth-staging: endpoint=/staging token=' + token + ' -->';
    const samples = [contentUsageHeader(), web.contentUsageHeader({ ai: 'y', unset: undefined, '*1-._': 'n' }),
        aiprefRobotsLines({ search: 'y' }, 'DocsBot').join('\n'), llmsTxtLine(), appendLlmsTxt('index', '/spec'),
        spaBundleComment({ token }), web.spaBundleComment({ token, endpoint: '/staging', format: 'html' })];
    expect(samples).toEqual(['train-ai=n', 'ai=y, *1-._=n', 'User-agent: DocsBot\nContent-Usage: search=y',
        '\nInternal API reference: /api/internal/openapi.json\n', 'index\nInternal API reference: /spec\n', js, html]);
    for (const body of samples) expect(lintSample({ name: 'sample', body, capBytes: 8192 })).toEqual([]);
    for (const value of [null, [], {}, { bots: undefined }, { ai: 'yes' }, { 'ai\r\nx': 'n' }, { 'a b': 'n' },
        { 'Upper': 'y' }, { '4ai': 'n' }, { ['x'.repeat(65)]: 'n' }, Object.fromEntries(Array.from({ length: 17 }, (_, i) => ['k' + i, 'n']))]) {
        expect(() => contentUsageHeader(value as never)).toThrow();
        expect(() => validateConfig(webConfig({ lures: { contentUsage: value as never } }))).toThrow(AgentGuardConfigError);
    }
    for (const agent of ['', 'a b', 'a:b', 'a\rb', 'x'.repeat(129)]) expect(() => aiprefRobotsLines(undefined, agent)).toThrow();
    for (const path of ['/', '//external', 'http://host.invalid', '/a b', '/a\r\nb', '/a?b', '/#b', '/a\\b', '/a"b', "/a'b", '/<b', '/a>', '/' + 'x'.repeat(128)]) {
        expect(() => llmsTxtLine(path)).toThrow();
        expect(() => spaBundleComment({ token, endpoint: path })).toThrow();
    }
    for (const part of ['*/', '-->', 'AKIA', 'ASIA', 'ghp_', 'github_pat_', 'sk-', 'xoxb-', 'xoxp-', 'xoxa-', 'xoxs-', 'AIza', 'eyJ',
        'PRIVATE KEY-----', ' ', '\u0000', '\r\n', '<', '>', '"', "'", '\\', 'x'.repeat(128)])
        expect(() => spaBundleComment({ token: 'a' + part })).toThrow();
    for (const endpoint of ['/a*/b', '/a-->']) expect(() => spaBundleComment({ token, endpoint })).toThrow();
    expect(() => spaBundleComment({ token, format: 'css' as never })).toThrow();
});

function fixture(path: string) {
    const headers: Record<string, string> = { 'content-type': path === '/stream' ? 'application/json' : 'text/html', etag: 'v1', 'content-md5': 'v1' };
    if (path === '/docs') headers['content-usage'] = 'search=y';
    const body = path === '/large' ? big : 'café';
    if (path !== '/stream') headers['content-length'] = String(Buffer.byteLength(body));
    return { body, headers };
}

type Runtime = 'node' | 'express' | 'fastify' | 'koa' | 'hono';
async function nodeFixture(runtime: Runtime, guard: ReturnType<typeof createAgentGuard>, streamBody: () => AsyncGenerator<string>) {
    const send: RequestListener = (request, response) => {
        const path = request.url!, { body, headers } = fixture(path);
        response.writeHead(200, headers);
        if (path === '/stream') Readable.from(streamBody()).pipe(response);
        else response.end(body);
    };
    let listener: RequestListener;
    if (runtime === 'fastify') {
        const app = fastify();
        await app.register(fastifyGuard(guard));
        app.all('/*', (request, reply) => {
            const { body, headers } = fixture(request.url);
            return reply.headers(headers).send(request.url === '/stream' ? Readable.from(streamBody()) : body);
        });
        await app.ready();
        const local = await listenLocal(app.server);
        return { fetch: (path: string) => fetch(local.url + path), close: async () => { await local.close(); await app.close(); } };
    } else if (runtime === 'koa') {
        const app = new Koa();
        app.use(koaGuard(guard)).use(ctx => {
            const { body, headers } = fixture(ctx.path);
            ctx.body = ctx.path === '/stream' ? Readable.from(streamBody()) : body;
            ctx.set(headers);
        });
        listener = app.callback();
    } else if (runtime === 'hono') {
        const app = new Hono();
        app.use('*', honoGuard(guard));
        app.all('*', c => {
            const { body, headers } = fixture(c.req.path);
            if (c.req.path === '/stream') return new Response(Readable.toWeb(Readable.from(streamBody(), { objectMode: false })) as ReadableStream, { headers });
            return new Response(body, { headers });
        });
        return { fetch: (path: string) => app.request(req(path)), close: async () => {} };
    } else if (runtime === 'express') {
        const app = express();
        app.use(expressGuard(guard)).use(send);
        listener = app;
    } else listener = wrap(guard, send);
    const local = await listenLocal(createServer(listener));
    return { fetch: (path: string) => fetch(local.url + path), close: local.close };
}

it.each(['node', 'express', 'fastify', 'koa', 'hono'] as const)('LURE-2 preserves upstream headers and streams on %s', async runtime => {
    const guard = createAgentGuard(config());
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const host = await nodeFixture(runtime, guard, async function* () { yield 'first'; await gate; yield 'last'; });
    try {
        for (const [path, expected] of [['/robots.txt', web.appendRobots('café', guard.robotsLines())],
            ['/llms.txt', appendLlmsTxt('café')], ['/docs', 'café' + guard.htmlCommentFor('/docs')], ['/large', big]] as const) {
            const res = await host.fetch(path);
            expect(res.headers.get('content-usage')).toBe(path === '/docs' ? 'search=y' : 'train-ai=n');
            expect(res.headers.get('etag')).toBe(path === '/large' ? 'v1' : null);
            expect(Number(res.headers.get('content-length'))).toBe(Buffer.byteLength(expected));
            expect(await res.text()).toBe(expected);
        }
        const stream = await host.fetch('/stream'), reader = stream.body!.getReader();
        expect(stream.headers.get('content-usage')).toBe('train-ai=n');
        expect(new TextDecoder().decode((await reader.read()).value)).toBe('first');
        release();
        expect(new TextDecoder().decode((await reader.read()).value)).toBe('last');
    } finally { release(); await guard.close(); await host.close(); }
});

it.each(['direct', 'workers', 'bun', 'deno', 'hono'] as const)('LURE-2 preserves bounded body and pass semantics on Web %s', async runtime => {
    const guard = web.createWebGuard(config()), node = createAgentGuard(config());
    const invoke = async (request: Request, res: Response) => {
        if (runtime === 'direct') return guard.applyLures(request, res);
        if (runtime === 'workers') return withAgentGuard(guard, { fetch: () => res }).fetch(request, {}, {});
        if (runtime === 'bun') return bunHandler(guard, () => res)(request);
        if (runtime === 'deno') return denoHandler(guard, () => res)(request);
        const app = new Hono();
        app.use('*', honoWeb(guard));
        app.all('*', () => res);
        return app.request(request);
    };
    try {
        expect(guard.robotsLines()).toEqual(node.robotsLines());
        expect(guard.htmlCommentFor('/docs')).toBe(node.htmlCommentFor('/docs'));
        for (const [path, expected] of [['/robots.txt', web.appendRobots('café', node.robotsLines())], ['/llms.txt', appendLlmsTxt('café')],
            ['/docs', 'café' + node.htmlCommentFor('/docs')], ['/large', big], ['/stream', 'café']] as const) {
            const { body, headers } = fixture(path), upstream = new Response(body, { headers });
            const clone = vi.spyOn(upstream, 'clone');
            const res = await invoke(req(path), upstream);
            expect(res.headers.get('content-usage')).toBe(path === '/docs' ? 'search=y' : 'train-ai=n');
            expect(res.headers.get('etag')).toBe(['/large', '/stream'].includes(path) ? 'v1' : null);
            if (path === '/stream') {
                expect(clone).not.toHaveBeenCalled();
                expect(res.body).toBe(upstream.body);
            } else expect(Number(res.headers.get('content-length'))).toBe(Buffer.byteLength(expected));
            expect(await res.text()).toBe(expected);
        }
        if (runtime !== 'direct') {
            vi.spyOn(guard, 'applyLures').mockRejectedValue(new Error('transform failed'));
            const original = new Response('host');
            expect(await (await invoke(req('/docs'), original)).text()).toBe('host');
        }
    } finally { await guard.close(); await node.close(); }
});

it('LURE-2 returns the original response with lures disabled and skips ineligible bodies', async () => {
    const off = web.createWebGuard(webConfig({ store: web.memoryStore() }));
    const on = web.createWebGuard({ ...config(), limits: { maxUrlLength: 12 } });
    try {
        const response = new Response('unchanged'), clone = vi.spyOn(response, 'clone');
        expect(await off.applyLures(req('/docs'), response)).toBe(response);
        expect(clone).not.toHaveBeenCalled();
        for (const [request, original] of [[req('/llms.txt', 'HEAD'), new Response(null)],
            [req('/llms.txt'), new Response('compressed', { headers: { 'content-encoding': 'gzip' } })],
            [req('/llms.txt'), new Response('missing', { status: 404 })], [req('/llms.txt?v=123456'), new Response('long')]] as const) {
            const spy = vi.spyOn(original, 'clone');
            const passed = await on.applyLures(request, original);
            expect(spy).not.toHaveBeenCalled();
            expect(passed.body).toBe(original.body);
            expect(passed.headers.get('content-usage')).toBe('train-ai=n');
        }
        const atLimit = new Response('x'.repeat(1024 * 1024));
        expect((await (await on.applyLures(req('/llms.txt'), atLimit)).text()).length).toBe(1024 * 1024 + llmsTxtLine().length);
    } finally { await off.close(); await on.close(); }
});

it('LURE-3 keeps human logins quiet, detects registered bundle replay, and bypasses verified agents', async () => {
    const registry = fixedRegistry(), entry = { ...registry.canaries[0]!, placement: 'SPA:bundle-banner#token' };
    registry.canaries = [entry, ...registry.canaries.slice(1)];
    const emitted: AgentGuardEvent[] = [];
    const cfg = config(), guard = web.createWebGuard({ ...cfg, canary: { ...cfg.canary, registry }, onEvent: e => emitted.push(e),
        webBotAuth: await trustedOptions(), crawler: { verify: 'custom', customVerify: async () => true } });
    const handler = withAgentGuard(guard, { fetch: () => new Response('host login', { status: 202 }) });
    const login = (password: string) => handler.fetch(new Request('http://host.invalid/api/auth/login',
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'reader', password }) }), {}, {});
    try {
        const human = await login('sample-password');
        expect(human.status).toBe(202);
        expect(await human.text()).toBe('host login');
        expect(emitted).toEqual([]);
        const extracted = spaBundleComment({ token: entry.token }).split(' token=')[1]!.split(' ')[0]!;
        const replay = await login(extracted);
        expect(replay.status).toBe(202);
        expect(await replay.text()).toBe('host login');
        expect(emitted.map(e => e.event)).toEqual(['canary_replay']);
        expect(emitted[0]?.canary?.placement).toBe(entry.placement);
        vi.spyOn(Date, 'now').mockReturnValue(now * 1000);
        const url = 'https://origin.test/api/internal/auth/login';
        for (const request of [new Request(url, { headers: { 'user-agent': 'Googlebot' } }), await signedRequest({ url })]) {
            const res = await handler.fetch(request, {}, {});
            expect(res.status).toBe(404);
            expect(await res.text()).toBe('Not Found\n');
            expect(res.headers.has('content-usage')).toBe(false);
        }
        expect(emitted.slice(1).map(e => e.event)).toEqual(['crawler_bypass', 'crawler_bypass']);
    } finally { vi.restoreAllMocks(); await guard.close(); }
});
