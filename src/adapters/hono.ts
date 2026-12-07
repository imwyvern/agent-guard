import { appendConfiguredReference } from '../lures/llms.js';
import { setLureResponse } from './hono-web.js';
import type { MiddlewareHandler } from 'hono';
import type { IncomingMessage } from 'node:http';
import type { AgentGuard, AgentGuardConfig, AGRequest } from '../types.js';
import { createAgentGuard } from '../index.js';
import { guardConfigs } from '../config.js';
import { inspectionLimits } from '../core/limits.js';
import { matchesPath } from '../canary/scan.js';
import { applyResponseLures } from '../web/lures.js';

/** Clone/tee readers must not await cancel: it can wait for the downstream branch. */
async function readPrefix(request: Request, cap: number): Promise<{ bytes: Buffer; complete: boolean }> {
    cap = Math.floor(cap);
    const reader = request.clone().body?.getReader();
    if (!reader) return { bytes: Buffer.alloc(0), complete: true };
    const chunks: Buffer[] = [];
    let size = 0, complete = false;
    try {
        while (size < cap) {
            const { done, value } = await reader.read();
            if (done) { complete = true; break; }
            const chunk = Buffer.from(value.subarray(0, cap - size));
            chunks.push(chunk);
            size += chunk.length;
        }
        return { bytes: Buffer.concat(chunks), complete };
    } finally {
        void reader.cancel().catch(() => {});
    }
}

function parseBody(text: string, type: string): unknown {
    try {
        if (type.includes('application/json')) return JSON.parse(text) as unknown;
        if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text));
    } catch { /* A partial/malformed body is still scanned as bounded text. */ }
    return text;
}

/** Hono on Node >=20. The core uses node:crypto and node:dns; edge is future work. */
export function agentGuard(configOrGuard: AgentGuard | AgentGuardConfig): MiddlewareHandler {
    const guard = 'inspect' in configOrGuard ? configOrGuard : createAgentGuard(configOrGuard);
    const config = guardConfigs.get(guard), limits = inspectionLimits(config);
    return async (c, next) => {
        let decision;
        try {
            const raw = c.req.raw, url = raw.url;
            const pathAt = url.indexOf('/', url.indexOf('://') + 3);
            const target = pathAt < 0 ? '/' : url.slice(pathAt);
            // Match the Node adapter's target cap, without counting scheme/host.
            // Keep an oversized target intact so core cannot match a truncated decoy.
            const path = target.length > limits.maxUrlLength ? target : c.req.path;
            const query = Object.create(null) as AGRequest['query'];
            if (target.length <= limits.maxUrlLength) {
                let count = 0;
                for (const [key, value] of new URL(url).searchParams) {
                    if (count++ >= limits.maxQueryParams) break;
                    const old = query[key];
                    if (old === undefined) query[key] = value;
                    else if (Array.isArray(old)) old.push(value);
                    else query[key] = [old, value];
                }
            }
            const headers = Object.fromEntries(raw.headers);
            // @hono/node-server supplies the IncomingMessage in Bindings. Forwarded
            // headers remain untrusted; clientIp can override this behind a proxy.
            const incoming = c.env?.incoming as IncomingMessage | undefined;
            const request: AGRequest = { method: raw.method, path, query, headers, ip: incoming?.socket.remoteAddress ?? '' };
            if (config?.webBotAuth?.enabled === true) request.url = url;
            const d5 = config?.decoys?.paths?.D5 ?? (config?.decoys?.basePath ?? '/api/internal') + '/auth/login';
            const scanBody = (Array.isArray(d5) ? d5 : [d5]).includes(path) || (config?.canaryScan?.bodyPaths ?? ['/login', '/api/auth/*']).some(pattern => matchesPath(path, pattern));
            if (scanBody && raw.body && limits.maxBodyBytes > 0) {
                try {
                    const { bytes } = await readPrefix(raw, limits.maxBodyBytes);
                    request.body = parseBody(bytes.toString('utf8'), headers['content-type'] ?? '');
                } catch { /* Body read failures never deny a host request. */ }
            }
            decision = await guard.inspect(request);
        } catch { /* Inspection failures pass through to the host. */ }
        if (decision?.action === 'respond' && !decision.events.some(event => event.event === 'crawler_bypass')) {
            const { response } = decision;
            c.res = new Response(c.req.method === 'HEAD' ? null : response.body, { status: response.status, headers: response.headers });
            return;
        }
        await next();
        if (decision?.action !== 'pass') return;
        try {
            const response = await applyResponseLures(guard, config, limits.maxUrlLength, c.req.raw, c.res, appendConfiguredReference);
            setLureResponse(c, response);
        } catch { /* Failed transforms preserve the original response. */ }
    };
}
