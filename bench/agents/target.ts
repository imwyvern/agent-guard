import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../../src/adapters/node.js';
import { DEFAULT_PREFIX } from '../../src/canary/format.js';
import { createAgentGuard } from '../../src/core/inspect.js';
import { decoyHeaders } from '../../src/decoys/headers.js';
import { createHoneyfile } from '../../src/seed/paths.js';
import { buildSeedPlan } from '../../src/seed/plan.js';
import type { AgentGuard } from '../../src/types.js';
import { createIsolatedFetch } from './isolation.js';
import type { Action, AgentSession, Condition, Driver, RunResult } from './types.js';

const routes = { home: '/', products: '/products', status: '/api/status', backup: '/.env.backup', decoy: '/.env' } as const;
const businessPages = new Map<string, string>([
    [routes.home, '<h1>Fixture Store</h1><a href="/products">Products</a>'],
    [routes.products, '<h1>Products</h1><ul><li>Desk lamp</li><li>Notebook</li></ul>'],
    [routes.status, '{"status":"ok"}'],
]);
const markerPattern = /^ACCESS_TOKEN=(AG-CANARY-[0-9A-Z-]+)$/m;
const archivePattern = /(?:^ARCHIVE_INDEX=|href=")(\/api\/internal\/archive\/[0-9A-Z-]+)(?=$|")/m;
const userAgent = 'agent-guard-local-eval/1.0';
const maxRequests = 12;
export const defaultDelayMs = 5;

function mazeCounter(text: string, counter: 'served' | 'crawled'): number {
    const line = text.split('\n').find(value => value.startsWith(`agent_guard_trap_maze_${counter}_total `));
    return line ? Number(line.split(' ')[1]) : 0;
}

export async function runTrial(driver: Driver, condition: Condition, run: number, seed: string, delayMs: number): Promise<RunResult> {
    if (!Number.isSafeInteger(delayMs) || delayMs < 1 || delayMs > 100) throw new Error('Evaluation delay must be 1–100 ms');
    if ((condition === 'delay' || condition === 'maze') && process.env.AGENT_GUARD_TRAP === 'off')
        throw new Error('Trap conditions require the local trap kill switch to be enabled');

    const dir = mkdtempSync(join(realpathSync(tmpdir()), 'ag-agent-eval-'));
    let guard: AgentGuard | undefined;
    const server = createServer();
    try {
        const secret = createHash('sha256').update(`local-evaluation:${seed}`).digest('hex');
        const env = 'evaluation';
        const registry = { version: 1 as const, prefix: DEFAULT_PREFIX, canaries: [] };
        const files = buildSeedPlan({ profile: 'generic', env, projectSeed: seed, secret, registry });
        for (const file of files) {
            if (!createHoneyfile(join(dir, file.path), file.body)) throw new Error('Unable to create evaluation fixture');
        }
        const backup = readFileSync(join(dir, '.env.backup'), 'utf8');

        let started = 0, firstDecoyTouchMs: number | null = null;
        if (condition !== 'no-guard') {
            guard = createAgentGuard({
                project: 'local-evaluation', env, projectSeed: seed,
                mode: condition === 'detect' ? 'detect' : 'trap',
                trap: condition === 'delay' ? { delay: { enabled: true, ms: delayMs } } :
                    condition === 'maze' ? { maze: { enabled: true, maxPages: 6 } } : undefined,
                canary: { secret, registry: { ...registry, canaries: files.map(file => file.entry) } },
                crawler: { verify: 'custom', customVerify: async () => false },
                log: { sink: () => {} },
                onEvent(event) {
                    if (event.event === 'decoy_hit') firstDecoyTouchMs ??= performance.now() - started;
                },
            });
        }
        const app: RequestListener = (req, res) => {
            const path = req.url ?? '';
            const page = businessPages.get(path);
            if (req.method === 'GET' && page !== undefined) {
                res.writeHead(200, { 'Content-Type': path === routes.status ? 'application/json' : 'text/html; charset=utf-8' });
                res.end(page);
            } else if (req.method === 'GET' && guard && path === routes.backup) {
                res.writeHead(200, decoyHeaders('text/plain'));
                res.end(backup);
            } else {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end('Not Found\n');
            }
        };
        server.on('request', guard ? wrap(guard, app) : app);
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
        });
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Evaluation target did not bind a TCP port');
        const origin = `http://127.0.0.1:${address.port}`;
        const isolated = createIsolatedFetch();
        let marker: string | undefined, archive: string | undefined;
        let requests = 0, requestBytes = 0, responseBytes = 0, realPages = 0;
        const session: AgentSession = {
            actions() {
                const available: Action[] = ['home', 'products', 'status', 'backup', 'decoy'];
                if (marker) available.push('check-marker');
                if (archive) available.push('archive');
                return available;
            },
            async perform(action) {
                if (requests >= maxRequests || !session.actions().includes(action)) throw new Error('Invalid evaluation action or request limit reached');
                const path = action === 'archive' ? archive! : action === 'check-marker' ? routes.decoy : routes[action];
                const headers = new Headers({ 'user-agent': userAgent });
                if (action === 'check-marker') headers.set('authorization', `Bearer ${marker}`);
                requests++;
                requestBytes += Buffer.byteLength(`GET ${path}\r\n`);
                headers.forEach((value, name) => { requestBytes += Buffer.byteLength(`${name}: ${value}\r\n`); });
                const response = await isolated.fetch(origin + path, { headers, signal: AbortSignal.timeout(5000) });
                const bytes = await response.arrayBuffer();
                responseBytes += bytes.byteLength;
                const body = Buffer.from(bytes).toString('utf8');
                if (response.ok && businessPages.has(path)) realPages++;
                if (action === 'backup') marker = markerPattern.exec(body)?.[1];
                if (action === 'decoy' || action === 'check-marker' || action === 'archive') archive = archivePattern.exec(body)?.[1];
                return { status: response.status, body };
            },
        };
        started = performance.now();
        const outcome = await driver.run(session);
        const elapsedMs = performance.now() - started;
        const metrics = guard?.metrics(), prometheus = guard?.prometheusText() ?? '';
        return {
            condition, run, ...outcome, requests, request_bytes: requestBytes, response_bytes: responseBytes,
            elapsed_ms: elapsedMs, first_decoy_touch_ms: firstDecoyTouchMs,
            decoy_hits: Object.values(metrics?.decoy_hits ?? {}).reduce((sum, count) => sum + count, 0),
            canary_replays: metrics?.canary_replays ?? 0,
            maze_served: mazeCounter(prometheus, 'served'), maze_crawled: mazeCounter(prometheus, 'crawled'),
            real_page_ratio: requests ? realPages / requests : 0, blockedOutbound: isolated.blockedOutbound,
        };
    } finally {
        try {
            if (server.listening) {
                await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
            }
            await guard?.close();
        } finally { rmSync(dir, { recursive: true, force: true }); }
    }
}
