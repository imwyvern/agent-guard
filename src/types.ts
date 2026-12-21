import type { AiprefUsageMap } from './lures/aipref.js';
import type { WebBotAuthOptions, WebBotAuthReason } from './crawler/web-bot-auth-types.js';

export type AutomationSignal = 'no_static_assets' | 'skipped_robots' | 'head_options_enum';
export interface AutomationSignalsConfig {
    /** Opt-in observational behavior signals on the automation axis; default false. */
    enabled?: boolean;
    /** Distinct non-static, non-API GET page paths before emitting no_static_assets. Default 5 (2–50). */
    minPageRequests?: number;
    /** Distinct HEAD/OPTIONS paths before emitting head_options_enum. Default 4 (2–50). */
    minMethodEnumPaths?: number;
    /** Bounded Node LRU client capacity; default 2048 (1–50000). */
    capacity?: number;
    /** Optional absolute path prefixes treated as static assets (default ['/static/', '/assets/']); max 32 entries. */
    staticPrefixes?: string[];
}

export type Severity = 'debug' | 'info' | 'medium' | 'high' | 'critical';
export type DecoyId = 'D1' | 'D2' | 'D3' | 'D4' | 'D5';
export type DeceptionLayer = 1 | 2 | 3;
export type UAClass = 'browser' | 'automation' | 'verified_crawler' | 'spoofed_crawler' | 'declared_ai_crawler' | 'unknown';
export interface AGRequest {
    method: string;
    path: string;
    query: Record<string, string | string[]>;
    headers: Record<string, string | string[] | undefined>;
    ip: string;
    body?: unknown;
    /** Origin-observed absolute URL for HTTP signatures; never infer it from forwarded headers. */
    url?: string;
}
export interface AGResponse {
    status: number;
    headers: Record<string, string>;
    body: string;
}
export type AGDecision = {
    action: 'pass';
    events: AgentGuardEvent[];
} | {
    action: 'respond';
    response: AGResponse;
    events: AgentGuardEvent[];
};
export interface CanaryEntry {
    id: string;
    token: string;
    env: string;
    placement: string;
    createdAt: string;
}
export interface CanaryRegistry {
    version: 1;
    prefix: string;
    canaries: CanaryEntry[];
}
export type HookTrigger = 'incident_high' | 'canary_replay' | 'honeyfile_read';
export interface ResponseHook {
    on: HookTrigger;
    /** Fixed literal argv; executable must be an absolute slash-separated path. No shell or inherited environment. */
    run: [string, ...string[]];
    /** Default 5000; safe integer 1–60000 ms. SIGTERM, then SIGKILL after 1000 ms. */ timeoutMs?: number;
    /** Default 10; safe integer 1–100. Fixed one-hour window per entry, from its first admitted attempt. */ maxPerHour?: number;
    /** Default 2; safe integer 1–8. Pending starts count toward concurrency. */ maxConcurrent?: number;
}
export interface AgentGuardEvent {
    v: 1;
    ts: string;
    event_id: string;
    event: 'decoy_hit' | 'canary_replay' | 'probe' | 'ai_discovery' | 'crawler_bypass' | 'alert_sent' | 'alert_failed' | 'trap_block' | 'trap_circuit_open' | 'exhaust_budget_spent' | 'canary_callback' | 'honeyfile_read' | 'incident_ack' | 'incident_escalated' | 'incident_reminder' | 'hook_result';
    severity: Severity;
    project: string;
    env: string;
    /** Present only for observations from read-only HTTP access logs. */
    source?: 'access_log';
    req: {
        method: string;
        path: string;
        client_key: string;
        query_keys?: string[];
        ip?: string;
        ua?: string;
        ua_class?: UAClass;
        referer?: string;
        has_session?: boolean;
        country?: string;
    };
    decoy?: {
        id: DecoyId | 'MCP' | 'GQL';
        status: number;
    };
    /** Opt-in correlation for decoys and replays sharing the deployment persona. */
    persona?: { id: string };
    /** Opt-in observation of a layered decoy or its canary replay. */
    deception?: { layer: DeceptionLayer };
    honeyfile?: {
        path: string;
        placement: string;
        source: 'auditd' | 'inotify';
        uid?: string;
        comm?: string;
    };
    hook?: {
        on: HookTrigger;
        status: 'success' | 'failure' | 'timeout' | 'refused' | 'cancelled';
        reason?: 'spawn_error' | 'exit_nonzero' | 'signal' | 'rate_limit' | 'concurrency_limit' | 'global_concurrency_limit' | 'closed';
    };
    canary?: {
        id: string;
        placement: string;
        env: string;
        found_in: 'header' | 'query' | 'body' | 'path';
        field: string;
        /** Registry placement where this inert token originated. */ leaked_at?: string;
        /** Replay pathname (without query). */ replayed_at?: string;
        /** Milliseconds since first decoy delivery; absent after eviction/restart. */ dwell_ms?: number;
        /** Distinct replaying client keys in bounded instance-local state, saturated at 8. */ client_keys_seen?: number;
    };
    incident?: {
        id: string;
        /** Most recent 32 ordered observations; decoy hits use their IDs. */ sequence: string[];
        first_seen: string;
        last_seen: string;
        confidence: 'low' | 'medium' | 'high';
        first_touch_at?: string;
        alerted_at?: string;
        /** Milliseconds from first touch to this event, clamped on clock rollback. */ dwell_ms?: number;
    };
    score?: number;
    /** Request timing regularity in [0, 1]; independent of detection score and severity. */
    automation_score?: number;
    /** Opt-in observational behavioral signals on the automation axis; independent of detection score and severity. */
    automation_signals?: AutomationSignal[];
    signals?: string[];
    crawler?: {
        claimed: string;
        verified: boolean;
        rdns?: string;
        cache: boolean;
    };
    /** Observational signature metadata only; signature bytes are never recorded. */
    web_bot_auth?: {
        agent_url?: string;
        keyid?: string;
        verified: boolean;
        trusted: boolean;
        reason?: WebBotAuthReason;
    };
    alert?: {
        channel: string;
        latency_ms?: number;
        status?: number;
        deduped?: boolean;
    };
}
export interface AlertPayload {
    event: AgentGuardEvent;
    summary: {
        deduped: number;
        rate_limited: number;
    };
}
export interface AlertAdapter {
    name: string;
    send(alert: AlertPayload, signal: AbortSignal): Promise<{
        ok: boolean;
        status?: number;
    }>;
}
export interface Resolver {
    reverse(ip: string): Promise<string[]>;
    resolve(host: string): Promise<string[]>;
}
/** Limits (all optional, finite nonnegative integers). Exhaustion skips/truncates inspection;
 * it never denies a request. Byte budgets count UTF-8 bytes. */
export interface InspectionLimits {
    /** Default 8192 UTF-16 code units, before URL parsing. */ maxUrlLength?: number;
    /** Default 100 header fields and 100 total value visits. */ maxHeaders?: number;
    /** Default 16384 total header name/value bytes. */ maxHeaderBytes?: number;
    /** Default 16384 body bytes/work units; overrides canaryScan.maxBodyBytes. */ maxBodyBytes?: number;
    /** Default 64 candidate occurrences, including invalid and repeated tokens. */ maxCanaryCandidates?: number;
    /** Default 100 query entries, including repeated parameters in URL parsing. */ maxQueryParams?: number;
    /** Default 16384 total query name/value bytes. */ maxQueryBytes?: number;
}
export interface AgentGuardConfig {
    automationSignals?: AutomationSignalsConfig;
    /** Limits: safe defaults are documented on InspectionLimits. */ limits?: InspectionLimits;
    /** Required project label; no default. */ project: string;
    /** Required environment label; no default. */ env: string;
    /** Required; detect preserves the default alert-only behavior. */ mode: 'detect' | 'trap';
    trap?: {
        delay?: { enabled?: boolean; /** Default 1000, maximum 3000 ms. */ ms?: number; /** Default 20. */ maxConcurrent?: number };
        rateLimit?: { enabled?: boolean; /** Default 10. */ capacity?: number; /** Default 1; 0 disables refill. */ refillPerSec?: number };
        block?: { enabled?: boolean; /** Default 15 minutes, maximum 24 hours. */ ttlMs?: number; /** Default 8192, maximum 50000. */ maxKeys?: number };
        maze?: {
            enabled?: boolean;
            /** Default 6; entry depth is 0, maximum 64. */ maxDepth?: number;
            /** Default 50. */ maxPages?: number;
            /** Default 512 KiB, UTF-8 response bodies. */ maxBytes?: number;
            /** Default 10 minutes, fixed from first maze page. */ maxDurationMs?: number;
            /** Default 20, maximum 8192. */ maxConcurrent?: number;
            /** Default 5 MiB per fixed one-minute window. */ bytesPerMinute?: number;
        };
        gate?: { /** Detection score only; default 200. Timing scores never qualify. */ minScore?: number };
        circuit?: { /** Default 5 seconds in nanoseconds, including intentional delays. */ inspectP99Ns?: number; /** Default 1000 ms. */ eventLoopDelayMs?: number };
    };
    /** Required seed for deterministic fake data; no default. */ projectSeed: string;
    deception?: {
        /** Default false; shares synthetic metadata across decoy bodies. */ persona?: boolean;
        /** Default false; adds observational backup layers to enabled D3 routes. */ layers?: boolean;
    };
    incident?: {
        /** Fixed window from first_seen; default 900000 ms (15 minutes). 0 disables correlation. */ windowMs?: number;
    };
    /** Node inspect path only; disabled unless enabled is true. */
    escalation?: {
        enabled?: boolean;
        /** Default 300000 ms; measured from first successful alert, then each reminder. */ remindAfterMs?: number;
        /** Default 2; maximum 100. */ maxReminders?: number;
    };
    /** Node only; unset/empty disables hooks. Maximum 32 entries and 16 pending/running children
     * across all runners in this module. Environment contains only AG_* metadata; client keys
     * use lowercase hex SHA-256. incident_high deduplication uses a 50000-entry LRU, matching correlation. */
    hooks?: ResponseHook[];
    canary: {
        /** Default AG-CANARY-. */ prefix?: string;
        /** Required HMAC secret from the operator; no default. */ secret: string;
        /** Required registry object or JSON filename. Empty registries receive decoy placements in memory. */ registry: CanaryRegistry | string;
        /** Opt-in, operator-hosted endpoint; HTTPS except explicit loopback hosts. */ callback?: { baseUrl: string };
    };
    decoys?: {
        /** Default D1–D5. */ enabled?: DecoyId[];
        /** Default /api/internal. */ basePath?: string;
        /** Overrides individual default paths; arrays allowed. */ paths?: Partial<Record<DecoyId, string | string[]>>;
        /** Default project-derived .invalid domain; non-.invalid names are rejected. */ siteName?: string;
    };
    lures?: {
        /** Default false; optional RFC 9651 IETF AIPREF Content-Usage preference header on passed responses. Preference only, never enforced. */
        contentUsage?: AiprefUsageMap | false;
        /** Default manual (authoritative §9). */ robots?: 'append' | 'manual' | 'off';
        /** Default false; adds at most 120 bytes on selected paths. */ htmlComment?: {
            paths: string[];
        } | false;
        /** Default false; append a D4 reference to an existing llms.txt. */ llmsTxt?: boolean;
    };
    canaryScan?: {
        /** Default true. */ headers?: boolean;
        /** Default true. */ query?: boolean;
        /** Default /login and /api/auth/*; D5 is always scanned. */ bodyPaths?: string[];
        /** Default 16384; bounds body traversal and UTF-8 bytes; limits.maxBodyBytes takes precedence. */ maxBodyBytes?: number;
    };
    crawler?: {
        /** Node defaults to DNS; Web defaults to ua-bypass. */ verify?: boolean | 'dns' | 'ua-bypass' | 'custom';
        customVerify?: (ip: string, ua: string) => Promise<boolean>;
        /** Default 300 ms. */ timeoutMs?: number;
        /** Default true on DNS errors/timeouts. */ failOpen?: boolean;
        /** Default empty; suffixes keyed by crawler family. */ extraSuffixes?: Record<string, string[]>;
        /** Default absent; offline JSON { crawler: [CIDR, ...] }. */ ipRangesFile?: string;
        /** Node defaults to its DNS resolver. Inject one for offline tests. */ resolver?: Resolver;
    };
    /** Disabled by default, with no signature parsing or outbound discovery. */
    webBotAuth?: WebBotAuthOptions;
    allowlist?: {
        /** Default empty. */ ips?: string[];
        /** Default empty; IPv4 and IPv6 CIDRs. */ cidrs?: string[];
        /** Default empty. Patterns outside the bounded subset (literal alternatives/groups, at most one repeated atom) are skipped. */ uaPatterns?: RegExp[];
        /** Default absent; exact match, never logged. */ headerToken?: {
            name: string;
            value: string;
        };
    };
    alerts?: {
        /** Default no adapters. */ adapters: AlertAdapter[];
        /** Default info for decoy/replay; probe/discovery remain log only unless explicitly set. */ minSeverity?: Severity;
        /** Default 600 seconds. */ dedupeWindowSec?: number;
        /** Default 30 deliveries per minute per channel. */ ratePerMinute?: number;
        /** Default true. */ redactIp?: boolean;
    };
    log?: {
        /** Default JSONL to stdout. */ sink?: (event: AgentGuardEvent) => void;
        /** Node only. Append sanitized JSONL to an existing directory; refuses symlinks. Replaces stdout, may accompany sink. */ file?: string;
        /** Default 10 MiB. Truncate before an append that would exceed this bound; oversized individual lines are dropped. */ maxBytes?: number;
        /** Default info. */ level?: Severity;
        /** Default true for local logs. */ keepIp?: boolean;
    };
    /** Default socket IP. Override only behind a trusted proxy; forwarded headers are never implicitly trusted. */ clientIp?: (req: AGRequest) => string;
    /** Default absent; synchronous observer, exceptions isolated from requests. */ onEvent?: (event: AgentGuardEvent) => void;
}
export interface AgentGuardMetrics {
    requests_inspected: number;
    decoy_hits: Record<DecoyId | 'MCP' | 'GQL', number>;
    canary_replays: number;
    crawler_bypass: number;
    alerts_sent: number;
    alerts_failed: number;
    inspect_ns_p50: number;
    inspect_ns_p99: number;
}
export interface AgentGuard {
    /** Trusted application metadata; never populate context directly from HTTP input.
     * Scenario contexts verify crawler identity even for discovery/real requests. */
    inspect(req: AGRequest, context?: { tcpBanner?: true; mcp?: { toolName?: string; tools?: readonly { name: string }[] }; graphql?: { fieldName?: string } }): Promise<AGDecision>;
    robotsLines(): string[];
    htmlCommentFor(path: string): string | null;
    metrics(): AgentGuardMetrics;
    /** Prometheus 0.0.4 text; the host must explicitly mount prometheusHandler. */
    prometheusText(): string;
    /** Runtime kill switch. true also resets an open circuit; the environment switch still wins. */
    setTrapEnabled(enabled: boolean): void;
    close(): Promise<void>;
}
