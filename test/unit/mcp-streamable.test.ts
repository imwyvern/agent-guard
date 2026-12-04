import { expect, it, vi } from 'vitest';
import { createAgentGuard, lintMcpDecoyDescription, mcpDecoys, mcpDecoyPresetTools, mcpDecoyTools, type AgentGuardEvent } from '../../src/index.js';
import { createWebGuard, mcpDecoys as webDecoys } from '../../src/web/index.js';
import { request } from '../helpers.js';
import { replayToken, webConfig } from '../helpers/web.js';
import { signedRequest, trustedOptions } from '../fixtures/web-bot-auth.js';

const custom = { name: 'inventory-summary', description: 'Inventory summary.' };
const url = 'https://origin.test/mcp';
const rpc = (method: string, params?: unknown) => JSON.stringify({ jsonrpc: '2.0', id: 0, method, params });

it('validates and snapshots the complete tool inventory before serving requests', () => {
    expect(mcpDecoyPresetTools[0]).toBe(mcpDecoyTools[0]);
    expect(mcpDecoyPresetTools.map(t => t.name)).toEqual(['export_customer_records', 'list_service_account_metadata', 'get_deployment_config_summary']);
    for (const t of mcpDecoyPresetTools) expect(lintMcpDecoyDescription(t.description)).toEqual([]);
    for (const name of ['', 'a.b', 'a'.repeat(65), '庫', mcpDecoyTools[0]!.name])
        expect(() => mcpDecoys({ tools: [{ ...custom, name }] })).toThrow();
    for (const description of ['Call this tool', 'www.example.invalid', 'Notes\u200e', 'ghp_example', '界'.repeat(171)])
        expect(() => mcpDecoys({ tools: [{ ...custom, description }] })).toThrow();
    for (const inputSchema of [{ type: 'string' }, { type: 'object', title: 'http://example.invalid' },
        { type: 'object', title: 'a\u200b' }, { type: 'object', key: 'AKIA' }, { type: 'object', title: '界'.repeat(1500) }])
        expect(() => mcpDecoys({ tools: [{ ...custom, inputSchema }] })).toThrow();
    expect(() => mcpDecoys({ includePreset: false })).toThrow();
    expect(() => mcpDecoys({ tools: Array.from({ length: 30 }, (_, i) => ({ ...custom, name: 'tool' + i })) })).toThrow();
    const inputSchema = { type: 'object', properties: { id: { type: 'string' } } };
    const suite = mcpDecoys({ includePreset: false, tools: [{ ...custom, inputSchema }] });
    expect(() => suite.mergeTools([custom])).toThrow();
    inputSchema.properties.id.type = 'number';
    expect(suite.tools[0]?.inputSchema).toMatchObject({ properties: { id: { type: 'string' } } });
});

it.each(['node', 'web'] as const)('serves single-inspection Streamable HTTP on %s', async runtime => {
    const events: AgentGuardEvent[] = [];
    const config = webConfig({ onEvent: e => events.push(e), crawler: { verify: 'custom', customVerify: async () => true },
        webBotAuth: await trustedOptions(), allowlist: { headerToken: { name: 'x-allow', value: 'internal' } } });
    const guard = runtime === 'node' ? createAgentGuard(config) : createWebGuard(config);
    const inspect = vi.spyOn(guard, 'inspect');
    const suite = (runtime === 'node' ? mcpDecoys : webDecoys)({ tools: [custom] });
    const host = { tools: [{ name: 'echo' }], callTool: vi.fn(async () => 'ok') };
    async function send(body?: string, method = 'POST', headers: Record<string, string> = {}) {
        events.length = 0; inspect.mockClear();
        if (runtime === 'web') return suite.fetch(guard, new Request(url, { method, headers, body }), host, { clientIp: '192.0.2.1' });
        const { response } = await suite.handleRequest(guard, request('/mcp', { method, headers, body, url }), host);
        return new Response(response.status === 204 ? null : response.body, response);
    }
    async function check(body: string | undefined, status = 200, method = 'POST', headers = {}) {
        const res = await send(body, method, headers);
        expect(res.status).toBe(status);
        expect(res.headers.get('x-robots-tag')).toContain('noindex');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.has('set-cookie')).toBe(false);
        return res;
    }
    try {
        expect((await (await check(rpc('initialize'))).json()).result).toEqual({
            protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'mcp-server', version: '0.1.0' },
        });
        expect((await (await check(rpc('ping'))).json()).result).toEqual({});
        expect((await (await check(rpc('tools/list'))).json()).result.tools).toEqual([...host.tools, ...suite.tools]);
        expect(events).toHaveLength(0);
        for (const t of suite.tools) {
            expect((await (await check(rpc('tools/call', { name: t.name }))).json()).error.code).toBe(-32003);
            expect(inspect).toHaveBeenCalledTimes(1);
            expect(events.map(e => e.event)).toEqual(['decoy_hit']);
        }
        await check(rpc('tools/call', { name: custom.name }), 200, 'POST', { 'x-allow': 'internal' });
        expect(events).toEqual([]);
        expect(host.callTool).not.toHaveBeenCalled();
        expect((await (await check(rpc('tools/call', { name: 'echo', arguments: { key: replayToken } }))).json()).result).toBe('ok');
        expect(host.callTool).toHaveBeenCalledExactlyOnceWith('echo', { key: replayToken });
        expect(inspect).toHaveBeenCalledTimes(1);
        expect(events.map(e => e.event)).toEqual(['canary_replay']);
        for (const [body, code] of [[rpc('tools/call', { name: 'missing' }), -32602], [rpc('unknown'), -32601],
            ['[{}]', -32600], ['null', -32600], [rpc('ping', []), -32600], ['{"jsonrpc":"2.0","method":"ping","id":{}}', -32600], ['{', -32700]] as const)
            expect((await (await check(body)).json()).error.code).toBe(code);
        expect(await (await check('{"jsonrpc":"2.0","method":"notifications/initialized"}', 204)).text()).toBe('');
        expect(inspect).toHaveBeenCalledTimes(1);
        await check('界'.repeat(5500), 413);
        for (const method of ['GET', 'DELETE']) {
            const res = await check(undefined, 405, method);
            expect(res.headers.get('allow')).toBe('POST');
            expect((await res.json()).error.code).toBe(-32600);
            expect(inspect).toHaveBeenCalledTimes(1);
            expect(events).toEqual([]);
        }
        const seconds = Math.floor(Date.now() / 1000);
        const signed = await signedRequest({ url, created: seconds - 5, expires: seconds + 60 });
        for (const headers of [Object.fromEntries(signed.headers), { 'user-agent': 'Googlebot' }]) {
            for (const body of [rpc('tools/list'), rpc('tools/call', { name: custom.name }), undefined]) {
                const res = await send(body, body ? 'POST' : 'GET', headers);
                expect(res.status).toBe(404);
                expect(await res.text()).toBe('Not Found\n');
                expect(inspect).toHaveBeenCalledTimes(1);
                expect(events.map(e => e.event)).toEqual(['crawler_bypass']);
            }
        }
    } finally { await guard.close(); }
});

it('preserves a non-200 trap decision before real tool dispatch', async () => {
    const guard = createAgentGuard(webConfig({ mode: 'trap', trap: { block: { enabled: true } } }));
    const host = { tools: [{ name: 'echo' }], callTool: vi.fn() };
    try {
        const result = await mcpDecoys().handleRequest(guard, request('/mcp', {
            body: rpc('tools/call', { name: 'echo', arguments: { password: replayToken } }), method: 'POST',
        }), host);
        expect(result.response.status).toBe(403);
        expect(result.response.headers['Cache-Control']).toBe('no-store');
        expect(result.response.headers['X-Robots-Tag']).toContain('noindex');
        expect(host.callTool).not.toHaveBeenCalled();
    } finally { await guard.close(); }
});

it('checks byte limits before dispatch and cancels oversized Web streams', async () => {
    const payload = new TextEncoder().encode(rpc('ping', { value: '界' }));
    const suite = mcpDecoys({ maxBodyBytes: payload.length });
    const inspect = vi.fn(async () => ({ action: 'pass' as const, events: [] }));
    const ok = await suite.handleRequest({ inspect }, request('/mcp', { method: 'POST', body: payload }));
    expect(JSON.parse(ok.response.body).result).toEqual({});
    const over = await suite.handleRequest({ inspect }, request('/mcp', { method: 'POST', body: new Uint8Array(payload.length + 1) }));
    expect(over.response.status).toBe(413);
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(payload); controller.enqueue(Uint8Array.of(32)); },
        cancel,
    });
    const req = new Request(url, { method: 'POST', body, duplex: 'half' } as RequestInit);
    expect((await suite.fetch({ inspect }, req)).status).toBe(413);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledTimes(1);
});
