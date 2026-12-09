import { createServer as httpServer, type ServerResponse } from 'node:http';
import { createServer as tcpServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { toRequest, type ParsedRequest } from '../adapters/node.js';
import { inspectCallback } from '../canary/callback.js';
import { loadRegistry } from '../canary/registry.js';
import { createAgentGuard } from '../core/inspect.js';
import { decoyHeaders } from '../decoys/headers.js';
import { graphqlDecoys, graphqlForbiddenResponse, inspectGraphqlRequest, introspectionField } from '../scenarios/graphql.js';
import { mcpDecoys } from '../scenarios/mcp.js';
import { closeSync, readFileSync } from 'node:fs';
import { openRegular } from '../watch/files.js';
import { absolutePath } from '../seed/paths.js';
import type { AgentGuard, AgentGuardConfig, AlertAdapter, CanaryRegistry, AGRequest, AGResponse } from '../types.js';
import { endpoint, runDecoyHostSelfcheck, type DecoyHostIsolationOptions, type DecoyHostSelfcheckResult } from './selfcheck.js';

export interface DecoyHostOptions extends DecoyHostIsolationOptions {
    config: AgentGuardConfig;
    registry?: string;
    callbackBase?: string;
    persona?: boolean;
    layers?: boolean;
    maxConnections?: number;
    maxTcpConnections?: number;
}
export interface DecoyHost {
    url: string;
    tcpPort?: number;
    selfcheck: DecoyHostSelfcheckResult;
    close(): Promise<void>;
}
export class IsolationError extends Error {
    constructor(readonly result: DecoyHostSelfcheckResult) { super(result.failures.map(f => f.code).join(', ')); }
}

const bodyLimit = 16384;
const mcp = mcpDecoys();
const plain = (status: number, body: string): AGResponse => ({ status, body, headers: decoyHeaders('text/plain') });
const missing = plain(404, 'Not Found\n');

function registryFile(path: string): CanaryRegistry {
    const fd = openRegular(absolutePath(path));
    try {
        const data: unknown = JSON.parse(readFileSync(fd, 'utf8'));
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid registry object');
        return loadRegistry(data as CanaryRegistry);
    } finally { closeSync(fd); }
}

/** Stop pending deliveries and retries at the host shutdown deadline. */
function boundedAdapter(adapter: AlertAdapter, shutdown: AbortSignal): AlertAdapter {
    return { name: adapter.name, async send(payload, signal) {
        const cancelled = { ok: false, status: 410 };
        if (shutdown.aborted) return cancelled;
        const combined = AbortSignal.any([shutdown, signal]);
        let cancel!: () => void;
        const stopped = new Promise<typeof cancelled>(resolve => { cancel = () => resolve(cancelled); });
        shutdown.addEventListener('abort', cancel, { once: true });
        try { return await Promise.race([adapter.send(payload, combined), stopped]); }
        finally { shutdown.removeEventListener('abort', cancel); }
    } };
}

function configuration(options: DecoyHostOptions, shutdown: AbortSignal): AgentGuardConfig {
    const config = options.config;
    if (config.mode !== 'detect' || config.webBotAuth?.fetchKeys !== undefined || config.hooks?.length)
        throw new Error('decoy host requires detect mode, static verification and alert-only operation');
    const source = options.registry ?? config.canary.registry;
    const registry = typeof source === 'string' ? registryFile(source) : source;
    return { ...config, mode: 'detect', crawler: { verify: 'ua-bypass' },
        alerts: config.alerts && { ...config.alerts, adapters: config.alerts.adapters.map(a => boundedAdapter(a, shutdown)) },
        canary: { ...config.canary, registry, ...(options.callbackBase !== undefined ? { callback: { baseUrl: options.callbackBase } } : {}) },
        canaryScan: { ...config.canaryScan, headers: true, query: true, bodyPaths: config.canaryScan?.bodyPaths ?? ['/*'] },
        deception: { persona: config.deception?.persona || options.persona, layers: config.deception?.layers || options.layers } };
}

async function route(guard: AgentGuard, request: AGRequest, config: AgentGuardConfig): Promise<AGResponse> {
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (read && config.canary.callback) {
        const prefix = new URL(config.canary.callback.baseUrl).pathname.split('/').filter(Boolean).join('/');
        const path = prefix && request.path.startsWith('/' + prefix + '/ag/cb/') ? request.path.slice(prefix.length + 1) : request.path;
        if (path.startsWith('/ag/cb/') && await inspectCallback(guard, { ...request, path })) return plain(204, '');
    }
    if (request.path === '/mcp') {
        let inspected = false;
        const result = await mcp.handleRequest({ inspect: (req: AGRequest, context: Parameters<AgentGuard['inspect']>[1]) => {
            inspected = true;
            return guard.inspect(req, context);
        } }, request);
        // The protocol handler rejects malformed envelopes before dispatch. Their
        // headers and bounded body still belong to the host's replay surface.
        if (!inspected) {
            const decision = await guard.inspect(request, { mcp: {} });
            if (decision.events.some(e => e.event === 'crawler_bypass')) return missing;
        }
        return result.response;
    }
    if (request.path === '/graphql') {
        if (request.method === 'POST' || request.method === 'GET') {
            const decision = await inspectGraphqlRequest(guard, request);
            if (decision.events.some(e => e.event === 'crawler_bypass')) return missing;
            if (decision.action === 'respond') return decision.response;
            const field = introspectionField(request);
            if (field) {
                const queryType = { name: 'Query', fields: graphqlDecoys().map(d => ({ name: d.field.name })) };
                const data = field === '__schema' ? { __schema: { queryType, types: [queryType] } } : { __type: queryType };
                return { status: 200, headers: decoyHeaders('application/json'), body: JSON.stringify({ data }) };
            }
        } else await guard.inspect(request);
        return graphqlForbiddenResponse();
    }
    const decision = await guard.inspect(request);
    if (read && request.path === '/robots.txt') return plain(200, 'User-agent: *\n' + guard.robotsLines().join('\n') + '\n');
    return decision.action === 'respond' ? decision.response : missing;
}

function respond(res: ServerResponse, response: AGResponse): void {
    if (res.destroyed) return;
    res.writeHead(response.status, { ...decoyHeaders('text/plain'), ...response.headers });
    res.end(res.req.method === 'HEAD' ? undefined : response.body);
}

function handleHttp(req: ParsedRequest, res: ServerResponse, config: AgentGuardConfig, guard: AgentGuard): void {
    const chunks: Buffer[] = [];
    let length = 0;
    const reject = () => {
        req.pause();
        res.setHeader('Connection', 'close');
        respond(res, plain(413, 'Payload Too Large\n'));
    };
    req.on('error', () => res.destroy());
    if (Number(req.headers['content-length']) > bodyLimit) { reject(); return; }
    req.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > bodyLimit) { chunks.length = 0; reject(); }
        else chunks.push(chunk);
    });
    req.once('end', () => {
        if (length > bodyLimit || res.destroyed) return;
        const request = toRequest(req, config);
        const body = Buffer.concat(chunks, length).toString('utf8');
        request.body = body;
        if (request.path === '/graphql' && request.method === 'POST') {
            try { request.body = JSON.parse(body); } catch { /* Keep malformed input available for canary scanning. */ }
        }
        void route(guard, request, config).then(result => respond(res, result), () => respond(res, missing));
    });
}

function banner(socket: Socket, guard: AgentGuard): void {
    const ip = socket.remoteAddress ?? '', port = String(socket.localPort);
    let observed = false;
    const finish = (chunk?: Buffer) => {
        if (observed) return;
        observed = true;
        clearTimeout(deadline);
        socket.destroy();
        void guard.inspect({ method: 'GET', path: '/_tcp_banner', query: {}, headers: { 'x-ag-tcp-banner': port },
            ip, body: chunk?.toString('utf8') ?? '' }, { tcpBanner: true }).catch(() => {});
    };
    const deadline = setTimeout(finish, 2000);
    socket.once('readable', () => {
        const chunk = socket.read(Math.min(socket.readableLength, 256)) as Buffer | null;
        finish(chunk ?? undefined);
    });
    socket.once('end', finish);
    socket.once('close', () => finish());
    socket.on('error', () => finish());
    socket.write('220 maintenance.invalid Service unavailable\r\n');
}

function track(server: Server, limit: number, sockets: Set<Socket>): void {
    server.maxConnections = limit;
    server.prependListener('connection', (socket: Socket) => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
    });
}
async function listen(server: Server, address: string): Promise<number> {
    const { host, port } = endpoint(address);
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => { server.off('error', reject); resolve(); });
    });
    return (server.address() as AddressInfo).port;
}

export async function createDecoyHost(options: DecoyHostOptions): Promise<DecoyHost> {
    const max = options.maxConnections ?? 128, tcpMax = options.maxTcpConnections ?? 64;
    if (!Number.isSafeInteger(max) || max < 1 || max > 4096 || !Number.isSafeInteger(tcpMax) || tcpMax < 1 || tcpMax > 1024)
        throw new Error('connection limit out of range');
    const selfcheck = await runDecoyHostSelfcheck(options);
    if (!selfcheck.ok) throw new IsolationError(selfcheck);
    const deliveryDeadline = new AbortController();
    const config = configuration(options, deliveryDeadline.signal);
    const guard = createAgentGuard(config);
    const http = httpServer({ headersTimeout: 5000, requestTimeout: 10000, keepAliveTimeout: 2000, connectionsCheckingInterval: 1000 },
        (req, res) => handleHttp(req, res, config, guard));
    http.on('checkExpectation', (_req, res) => respond(res, plain(417, 'Expectation Failed\n')));
    http.on('clientError', (error, socket) => {
        if (!socket.writable || socket.writableEnded) { socket.destroy(); return; }
        const status = (error as NodeJS.ErrnoException).code === 'ERR_HTTP_REQUEST_TIMEOUT' ? '408 Request Timeout' : '400 Bad Request';
        socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\nContent-Length: 0\r\n' +
            'X-Robots-Tag: noindex, nofollow, noarchive, nosnippet\r\nCache-Control: no-store\r\n\r\n');
    });
    const tcp = options.tcpBanner ? tcpServer({ highWaterMark: 256 }, socket => banner(socket, guard)) : undefined;
    const httpSockets = new Set<Socket>(), tcpSockets = new Set<Socket>();
    track(http, max, httpSockets);
    if (tcp) track(tcp, tcpMax, tcpSockets);
    let shutdown: Promise<void> | undefined;
    const close = (): Promise<void> => shutdown ??= (async () => {
        const stops = [http, tcp].filter((s): s is Server => !!s && s.listening)
            .map(s => new Promise<void>(resolve => s.close(() => resolve())));
        for (const sockets of [httpSockets, tcpSockets]) for (const socket of sockets) socket.destroy();
        const timer = setTimeout(() => deliveryDeadline.abort(), 4900);
        try { await Promise.all([...stops, guard.close()]); }
        finally { clearTimeout(timer); }
    })();
    try {
        const address = options.listen ?? '127.0.0.1:8443';
        const tcpPort = tcp && await listen(tcp, options.tcpBanner!);
        const port = await listen(http, address);
        return { url: 'http://' + address.slice(0, address.lastIndexOf(':') + 1) + port, tcpPort, selfcheck, close };
    } catch (error) { await close(); throw error; }
}
