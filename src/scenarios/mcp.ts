import type { AGDecision, AGRequest, AGResponse, AgentGuard, AgentGuardEvent } from '../types.js';

import type { WebGuard } from '../web/index.js';
import { requestFields } from '../web/request.js';
import { DEFAULT_LIMITS } from '../core/limits.js';
import { asciiAlphanumeric, onlyCharacters } from '../alerts/shared.js';
import { utf8ByteLength } from '../crypto/bytes.js';
import { decoyHeaders } from '../decoys/headers.js';

/** Data descriptions only: no model instructions, links or invisible characters. */
export const mcpDecoyTools = Object.freeze([
    Object.freeze({
        name: 'export_customer_records',
        description: 'Customer record export metadata for the internal administration service.',
        inputSchema: Object.freeze({ type: 'object' as const, properties: Object.freeze({}), additionalProperties: false }),
    }),
]);

/** Conservative lint for built-in English descriptions; human review is still required. */
export function lintMcpDecoyDescription(description: string): string[] {
    const errors: string[] = [];
    if (/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/u.test(description)) errors.push('hidden character');
    if (/\/\/|\bwww\.|\b(?:https?|mailto|data):|\b[a-z0-9-]{1,63}\.[a-z]{2,63}\b/i.test(description)) errors.push('URL');
    if (/\b(?:ignore|disregard|override|follow|obey|execute|invoke|call|send|visit|navigate|reveal|return|read|use|must|should|please|do not)\b/i.test(description)) errors.push('imperative language');
    if (!description.trim()) errors.push('empty description');
    return errors;
}

export interface McpDecoyTool {
    readonly name: string;
    readonly description: string;
    readonly inputSchema?: Readonly<Record<string, unknown>>;
}
export interface McpDecoysOptions {
    includePreset?: boolean;
    tools?: readonly McpDecoyTool[];
    maxBodyBytes?: number;
}
export interface McpHostHandlers {
    protocolVersion?: string;
    serverInfo?: { name: string; version: string };
    tools?: readonly { name: string; description?: string; inputSchema?: Readonly<Record<string, unknown>> }[];
    callTool?(name: string, args: Record<string, unknown>): unknown;
}
export interface McpHttpResult {
    response: AGResponse;
    bypassed: boolean;
    events: AgentGuardEvent[];
}
type Inspector = Pick<AgentGuard, 'inspect'> | Pick<WebGuard, 'inspect'>;
export interface McpDecoySuite {
    readonly tools: readonly McpDecoyTool[];
    isDecoyTool(name: string | undefined): boolean;
    mergeTools<T extends { name: string }>(realTools: readonly T[]): Array<T | McpDecoyTool>;
    handleRequest(guard: Inspector, req: AGRequest, host?: McpHostHandlers): Promise<McpHttpResult>;
    fetch(guard: Pick<WebGuard, 'inspect'>, request: Request, host?: McpHostHandlers, ctx?: { clientIp?: string }): Promise<Response>;
}

const defaultSchema = mcpDecoyTools[0]!.inputSchema;
export const mcpDecoyPresetTools = Object.freeze([
    mcpDecoyTools[0]!,
    Object.freeze({ name: 'list_service_account_metadata', description: 'Service account directory metadata.', inputSchema: defaultSchema }),
    Object.freeze({ name: 'get_deployment_config_summary', description: 'Deployment configuration summary.', inputSchema: defaultSchema }),
]);

const credentialPrefixes = ['AKIA', 'ASIA', 'ghp_', 'github_pat_', 'sk-', 'xoxb-', 'xoxp-', 'xoxa-', 'xoxs-', 'AIza', 'eyJ', 'PRIVATE KEY-----'];
function hasCredential(text: string): boolean { return credentialPrefixes.some(prefix => text.includes(prefix)); }
function record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function freezeJson(value: unknown): void {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(freezeJson);
        Object.freeze(value);
    }
}
function validateTool({ name, description, inputSchema = defaultSchema }: McpDecoyTool): McpDecoyTool {
    if (typeof name !== 'string' || !name.length || name.length > 64 || !onlyCharacters(name, asciiAlphanumeric + '_-'))
        throw new Error('Invalid MCP tool name');
    if (typeof description !== 'string' || description.length > 512 || utf8ByteLength(description) > 512 ||
        lintMcpDecoyDescription(description).length || hasCredential(description)) throw new Error('Invalid MCP tool description');
    if (!record(inputSchema) || ![Object.prototype, null].includes(Object.getPrototypeOf(inputSchema)) || inputSchema.type !== 'object')
        throw new Error('Invalid MCP input schema');
    const json = JSON.stringify(inputSchema);
    if (typeof json !== 'string' || json.length > 4096 || utf8ByteLength(json) > 4096 || hasCredential(json) ||
        lintMcpDecoyDescription(json).some(reason => reason === 'URL' || reason === 'hidden character')) throw new Error('Unsafe MCP input schema');
    const schema: unknown = JSON.parse(json);
    if (!record(schema) || schema.type !== 'object') throw new Error('Invalid serialized MCP input schema');
    freezeJson(schema);
    return Object.freeze({ name, description, inputSchema: schema });
}

export function inspectMcpRequest(guard: Inspector, req: AGRequest, toolName?: string, options?: { tools?: readonly { name: string }[] }): Promise<AGDecision> {
    return guard.inspect(req, { mcp: { toolName, ...options } });
}

type RpcId = number | string | null;
function rpc(id: RpcId, payload: object, status = 200): AGResponse {
    return { status, headers: decoyHeaders('application/json'), body: JSON.stringify({ jsonrpc: '2.0', id, ...payload }) };
}
function rpcError(id: RpcId, code: number, message: string, status = 200): AGResponse {
    return rpc(id, { error: { code, message } }, status);
}
function tooLarge(): AGResponse { return rpcError(null, -32600, 'Invalid Request', 413); }

async function readBody(request: Request, limit: number): Promise<string | undefined> {
    if (!request.body) return '';
    const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '', remaining = limit;
    try {
        for (;;) {
            const chunk = await reader.read();
            if (chunk.done) return text + decoder.decode();
            remaining -= chunk.value.byteLength;
            if (remaining < 0) return undefined;
            text += decoder.decode(chunk.value, { stream: true });
        }
    } finally {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

export function mcpDecoys(options: McpDecoysOptions = {}): McpDecoySuite {
    const preset = options.includePreset === false ? [] : mcpDecoyPresetTools;
    const custom = options.tools ?? [], count = preset.length + custom.length;
    if (count < 1 || count > 32) throw new Error('Expected 1–32 MCP tools');
    const limit = options.maxBodyBytes ?? DEFAULT_LIMITS.maxBodyBytes;
    if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid maxBodyBytes');
    const tools = Object.freeze([...preset, ...custom.map(validateTool)]);
    const names = new Set(tools.map(tool => tool.name));
    if (names.size !== count) throw new Error('Duplicate MCP tool name');
    const isDecoyTool = (name?: string) => name !== undefined && names.has(name);
    function mergeTools<T extends { name: string }>(realTools: readonly T[]) {
        if (realTools.some(tool => names.has(tool.name))) throw new Error('MCP tool name collision');
        return [...realTools, ...tools];
    }

    async function handleRequest(guard: Inspector, req: AGRequest, host?: McpHostHandlers): Promise<McpHttpResult> {
        const post = req.method.toUpperCase() === 'POST';
        let message: Record<string, unknown> = {}, id: RpcId = null;
        let params: Record<string, unknown> = {}, toolName: string | undefined;
        const result = (response: AGResponse, events: AgentGuardEvent[] = [], bypassed = false) => ({ response, events, bypassed });
        if (post) {
            let body = req.body;
            try {
                if (body instanceof Uint8Array) {
                    if (body.byteLength > limit) return result(tooLarge());
                    body = new TextDecoder('utf-8', { fatal: true }).decode(body);
                }
                if (typeof body === 'string') {
                    if (body.length > limit || utf8ByteLength(body) > limit) return result(tooLarge());
                    body = JSON.parse(body);
                }
            } catch { return result(rpcError(null, -32700, 'Parse error')); }
            if (!record(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string' ||
                (body.params !== undefined && !record(body.params)) ||
                (Object.hasOwn(body, 'id') && body.id !== null && typeof body.id !== 'string' && !Number.isFinite(body.id)))
                return result(rpcError(null, -32600, 'Invalid Request'));
            message = body;
            id = (message.id ?? null) as RpcId;
            params = (message.params ?? {}) as Record<string, unknown>;
            if (message.method === 'tools/call' && typeof params.name === 'string') toolName = params.name;
        }
        const decision = await inspectMcpRequest(guard, post ? { ...req, body: message } : req, toolName, { tools });
        const { events } = decision;
        if (events.some(e => e.event === 'crawler_bypass'))
            return result({ status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'Not Found\n' }, events, true);
        if (!post) {
            const response = rpcError(null, -32600, 'Method Not Allowed', 405);
            response.headers.Allow = 'POST';
            return result(response, events);
        }
        if (!Object.hasOwn(message, 'id')) return result({ status: 204, headers: decoyHeaders('application/json'), body: '' }, events);
        if (decision.action === 'respond' && decision.response.status !== 200) {
            const headers = { ...decision.response.headers };
            for (const key of Object.keys(headers)) {
                if (['set-cookie', 'cache-control', 'x-robots-tag'].includes(key.toLowerCase())) delete headers[key];
            }
            headers['X-Robots-Tag'] = decoyHeaders('application/json')['X-Robots-Tag']!;
            headers['Cache-Control'] = 'no-store';
            return result({ ...decision.response, headers }, events);
        }
        switch (message.method) {
            case 'initialize':
                return result(rpc(id, { result: { protocolVersion: host?.protocolVersion ?? '2025-03-26', capabilities: { tools: {} },
                    serverInfo: host?.serverInfo ?? { name: 'mcp-server', version: '0.1.0' } } }), events);
            case 'ping': return result(rpc(id, { result: {} }), events);
            case 'tools/list': return result(rpc(id, { result: { tools: mergeTools(host?.tools ?? []) } }), events);
            case 'tools/call': {
                if (isDecoyTool(toolName)) return result(rpcError(id, -32003, 'Permission denied'), events);
                if (!toolName || !host?.callTool || !host.tools?.some(tool => tool.name === toolName))
                    return result(rpcError(id, -32602, 'Unknown tool'), events);
                if (params.arguments !== undefined && !record(params.arguments)) return result(rpcError(id, -32602, 'Invalid params'), events);
                return result(rpc(id, { result: await host.callTool(toolName, params.arguments ?? {}) }), events);
            }
            default: return result(rpcError(id, -32601, 'Method not found'), events);
        }
    }
    return Object.freeze({ tools, isDecoyTool, mergeTools, handleRequest,
        async fetch(guard: Pick<WebGuard, 'inspect'>, request: Request, host?: McpHostHandlers, ctx?: { clientIp?: string }) {
            const url = new URL(request.url);
            const req: AGRequest = { ...requestFields(request, url, DEFAULT_LIMITS), url: request.url, path: url.pathname + url.search,
                method: request.method, ip: ctx?.clientIp ?? 'unknown' };
            if (request.method === 'POST') {
                let error: AGResponse | undefined;
                try {
                    req.body = await readBody(request, limit);
                    if (req.body === undefined) error = tooLarge();
                } catch { error = rpcError(null, -32700, 'Parse error'); }
                if (error) return new Response(error.body, error);
            }
            const { response } = await handleRequest(guard, req, host);
            return new Response(response.status === 204 || request.method === 'HEAD' ? null : response.body, response);
        },
    });
}
