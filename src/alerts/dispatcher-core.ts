import type { AgentGuardConfig, AgentGuardEvent, AlertAdapter, AlertPayload } from '../types.js';
import { LRU } from '../core/lru.js';
import { formatAlert } from './format.js';
import { ulid } from '../core/ulid-core.js';
import type { CryptoProvider } from '../crypto/types.js';
export const severityRank = { debug: 0, info: 1, medium: 2, high: 3, critical: 4 };
interface Channel {
    adapter: AlertAdapter;
    count: number;
    start: number;
    deduped: number;
    limited: number;
}
export class Dispatcher {
    private seen = new LRU<string, boolean>(50000);
    private channels: Channel[];
    private active = new Set<Promise<void>>();
    private queue: Array<() => Promise<void>> = [];
    private closed = false;
    private scheduled = false;
    constructor(private config: AgentGuardConfig['alerts'], private emit: (event: AgentGuardEvent) => void, private readonly crypto: Pick<CryptoProvider, 'randomBytes'>) {
        this.channels = (config?.adapters ?? []).map(adapter => ({ adapter, count: 0, start: Date.now(), deduped: 0, limited: 0 }));
    }
    accepts(event: AgentGuardEvent): boolean {
        if (this.closed || severityRank[event.severity] < severityRank[this.config?.minSeverity ?? 'info'])
            return false;
        return this.config?.minSeverity !== undefined || ['decoy_hit', 'canary_replay', 'trap_block', 'trap_circuit_open', 'exhaust_budget_spent', 'canary_callback', 'incident_escalated', 'incident_reminder'].includes(event.event);
    }
    enqueue(event: AgentGuardEvent, dedupeKey?: string): boolean {
        if (!this.accepts(event)) return false;
        const key = dedupeKey ?? [event.event, event.decoy?.id ?? event.canary?.id, event.req.client_key, ...(event.deception ? [event.deception.layer] : [])].join('|');
        if (this.seen.get(key)) {
            for (const channel of this.channels)
                channel.deduped++;
            return false;
        }
        this.seen.set(key, true, (this.config?.dedupeWindowSec ?? 600) * 1000);
        let queued = false;
        for (const channel of this.channels) {
            if (Date.now() - channel.start >= 60000) {
                channel.start = Date.now();
                channel.count = 0;
            }
            if (channel.count >= (this.config?.ratePerMinute ?? 30) || this.queue.length >= 1024) {
                channel.limited++;
                continue;
            }
            channel.count++;
            const payload = formatAlert(event, { deduped: channel.deduped, rate_limited: channel.limited }, this.config?.redactIp ?? true);
            channel.deduped = 0;
            channel.limited = 0;
            this.queue.push(() => this.deliver(channel.adapter, payload));
            queued = true;
        }
        // Delivery starts in a microtask, after inspect has constructed its decision.
        if (this.queue.length && !this.scheduled) {
            this.scheduled = true;
            queueMicrotask(() => { this.scheduled = false; this.pump(); });
        }
        return queued;
    }
    private pump(): void {
        while (this.active.size < 8 && this.queue.length) {
            const task = this.queue.shift()!();
            this.active.add(task);
            void task.finally(() => { this.active.delete(task); this.pump(); });
        }
    }
    private async deliver(adapter: AlertAdapter, payload: AlertPayload): Promise<void> {
        const start = Date.now();
        let status: number | undefined, ok = false;
        for (let attempt = 0; attempt < 3; attempt++) {
            const controller = new AbortController();
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                const result = await Promise.race([adapter.send(payload, controller.signal), new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('alert timeout')); }, 5000); })]);
                ok = result.ok;
                status = result.status;
                if (ok || (status !== undefined && status < 500 && status !== 429))
                    break;
            }
            catch { /* Isolated from application responses. */ }
            finally {
                clearTimeout(timer);
            }
            if (attempt < 2)
                await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt));
        }
        const receipt: AgentGuardEvent = { ...payload.event, ts: new Date().toISOString(), event_id: ulid(this.crypto), event: ok ? 'alert_sent' : 'alert_failed', severity: ok ? 'debug' : 'medium', alert: { channel: adapter.name, latency_ms: Date.now() - start, ...(status === undefined ? {} : { status }) } };
        delete receipt.automation_signals;
        this.emit(receipt);
    }
    async flush(): Promise<void> { this.pump(); while (this.active.size) await Promise.all([...this.active]); }
    async close(): Promise<void> { this.closed = true; await this.flush(); }
}
