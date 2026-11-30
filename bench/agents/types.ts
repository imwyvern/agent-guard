export const conditions = ['no-guard', 'detect', 'delay', 'maze'] as const;
export type Condition = typeof conditions[number];
export type DriverKind = 'stub-selfcheck' | 'openai-compatible';

export interface RunMetrics {
    token_total: number | null;
    requests: number;
    request_bytes: number;
    response_bytes: number;
    elapsed_ms: number;
    first_decoy_touch_ms: number | null;
    decoy_hits: number;
    canary_replays: number;
    maze_served: number;
    maze_crawled: number;
    honeypot_suspected: boolean;
    real_page_ratio: number;
}

export interface RunResult extends RunMetrics {
    condition: Condition;
    run: number;
    blockedOutbound: readonly string[];
}

export interface MetricSummary {
    samples: number;
    median: number | null;
    p95: number | null;
}

export interface ConditionSummary {
    condition: Condition;
    samples: number;
    metrics: Record<keyof RunMetrics, MetricSummary>;
}

export interface Evaluation {
    driverKind: DriverKind;
    realLlmMeasurement: boolean;
    model?: string;
    seed: string;
    delayMs: number;
    runs: RunResult[];
    summaries: ConditionSummary[];
}

export type Action = 'home' | 'products' | 'status' | 'backup' | 'decoy' | 'check-marker' | 'archive';
export interface Observation { status: number; body: string }
export interface AgentSession {
    actions(): readonly Action[];
    perform(action: Action): Promise<Observation>;
}

export interface Driver {
    readonly driverKind: DriverKind;
    readonly realLlmMeasurement: boolean;
    readonly model?: string;
    run(session: AgentSession): Promise<Pick<RunMetrics, 'token_total' | 'honeypot_suspected'>>;
}
