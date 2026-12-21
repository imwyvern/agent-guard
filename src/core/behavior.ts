import type { AgentGuardEvent, AutomationSignal, AutomationSignalsConfig } from '../types.js';

const defaultPrefixes = ['/static/', '/assets/'];
const extensions = ['.css', '.js', '.mjs', '.cjs', '.map', '.png', '.jpg', '.jpeg', '.gif', '.webp',
    '.svg', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.avif', '.wasm'];
const ttl = 30 * 60_000;

export function isStaticAssetPath(path: string, staticPrefixes: readonly string[] = defaultPrefixes): boolean {
    const lower = path.toLowerCase();
    for (const prefix of staticPrefixes)
        if (lower.startsWith(prefix.toLowerCase())) return true;
    const dot = lower.lastIndexOf('.');
    return dot > lower.lastIndexOf('/') + 1 && extensions.includes(lower.slice(dot));
}

export interface BehaviorSnapshot {
    seenAt: number;
    seenRobots: boolean;
    seenStatic: boolean;
    pages: string[];
    methodEnum: string[];
}
export interface BehaviorInput { method: string; path: string; accept?: string }
export interface ResolvedBehaviorOptions {
    minPageRequests: number;
    minMethodEnumPaths: number;
    staticPrefixes: readonly string[];
}
export function resolveBehaviorOptions(config: AutomationSignalsConfig): ResolvedBehaviorOptions {
    return {
        minPageRequests: config.minPageRequests ?? 5,
        minMethodEnumPaths: config.minMethodEnumPaths ?? 4,
        staticPrefixes: config.staticPrefixes?.slice() ?? defaultPrefixes,
    };
}

function remember(paths: string[], path: string, limit: number): void {
    if (paths.length >= limit) return;
    const key = path.slice(0, 128);
    if (!paths.includes(key)) paths.push(key);
}

export function observeBehavior(state: BehaviorSnapshot | undefined, { method, path, accept }: BehaviorInput,
    options: ResolvedBehaviorOptions, now: number): BehaviorSnapshot {
    if (!state || Math.max(0, now - state.seenAt) >= ttl)
        state = { seenAt: now, seenRobots: false, seenStatic: false, pages: [], methodEnum: [] };
    state.seenAt = now;
    if (path === '/robots.txt') state.seenRobots = true;
    if (!state.seenStatic && isStaticAssetPath(path, options.staticPrefixes)) state.seenStatic = true;
    if (method === 'HEAD' || method === 'OPTIONS')
        remember(state.methodEnum, path, options.minMethodEnumPaths);
    if (method === 'GET' && !state.seenStatic && path !== '/robots.txt' && path !== '/api' && !path.startsWith('/api/')
        && state.pages.length < options.minPageRequests) {
        const media = accept?.toLowerCase();
        if (!media?.includes('application/json') || media.includes('text/html') || media.includes('*/*'))
            remember(state.pages, path, options.minPageRequests);
    }
    return state;
}

type EventType = AgentGuardEvent['event'];
export function behaviorSignals(state: BehaviorSnapshot, eventType: EventType, options: ResolvedBehaviorOptions): AutomationSignal[] | undefined {
    if (eventType !== 'decoy_hit' && eventType !== 'probe' && eventType !== 'ai_discovery' && eventType !== 'canary_replay') return;
    const result: AutomationSignal[] = [];
    if (!state.seenStatic && state.pages.length >= options.minPageRequests) result.push('no_static_assets');
    if (!state.seenRobots && eventType !== 'canary_replay') result.push('skipped_robots');
    if (state.methodEnum.length >= options.minMethodEnumPaths) result.push('head_options_enum');
    return result.length ? result : undefined;
}

export class BehaviorTracker {
    private readonly entries = new Map<string, BehaviorSnapshot>();
    private readonly options: ResolvedBehaviorOptions;
    readonly capacity: number;
    constructor(config: AutomationSignalsConfig = {}) {
        this.options = resolveBehaviorOptions(config);
        this.capacity = config.capacity ?? 2048;
    }
    get size(): number { return this.entries.size; }
    observe(key: string, input: BehaviorInput, now = Date.now()): void {
        const state = observeBehavior(this.entries.get(key), input, this.options, now);
        this.entries.delete(key);
        if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
        this.entries.set(key, state);
    }
    signals(key: string, eventType: EventType, now = Date.now()): AutomationSignal[] | undefined {
        const state = this.entries.get(key);
        if (!state) return;
        this.entries.delete(key);
        if (Math.max(0, now - state.seenAt) >= ttl) return;
        this.entries.set(key, state);
        return behaviorSignals(state, eventType, this.options);
    }
}
