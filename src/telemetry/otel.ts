import { severityRank } from '../alerts/dispatcher-core.js';
import { exportEvent } from '../export/event.js';
import type { AgentGuardEvent, Severity } from '../types.js';

export type OtelAttributeValue = string | number | boolean;
export interface OtelSpanLike {
    addEvent(name: string, attributes: Record<string, OtelAttributeValue>): unknown;
    setAttribute?(name: string, value: OtelAttributeValue): unknown;
}
export interface OtelRecorderOptions {
    minSeverity?: Severity;
    includePath?: boolean;
    setSpanAttributes?: boolean;
}
function attributes(e: AgentGuardEvent, includePath?: boolean): Record<string, OtelAttributeValue> {
    const fields = {
        v: e.v, event: e.event, severity: e.severity, project: e.project, env: e.env, method: e.req.method,
        client_key: e.req.client_key, ua_class: e.req.ua_class,
        decoy_id: e.decoy?.id, decoy_status: e.decoy?.status, canary_id: e.canary?.id,
        canary_placement: e.canary?.placement, canary_found_in: e.canary?.found_in,
        incident_id: e.incident?.id, incident_confidence: e.incident?.confidence,
        score: e.score, automation_score: e.automation_score, path: includePath ? e.req.path : undefined,
    };
    const result: Record<string, OtelAttributeValue> = {};
    for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined) result['agent_guard.' + key] = value;
    }
    return result;
}
export function otelEventAttributes(event: AgentGuardEvent, options?: { includePath?: boolean }): Record<string, OtelAttributeValue> {
    return attributes(exportEvent(event), options?.includePath);
}
export function otelEventRecorder(getSpan: () => OtelSpanLike | null | undefined, options: OtelRecorderOptions = {}): (event: AgentGuardEvent) => void {
    const minimum = severityRank[options.minSeverity ?? 'info'];
    return event => {
        try {
            const e = exportEvent(event);
            if (severityRank[e.severity] < minimum) return;
            const span = getSpan();
            if (!span) return;
            span.addEvent('agent_guard.' + e.event, attributes(e, options.includePath));
            if (options.setSpanAttributes) {
                span.setAttribute?.('agent_guard.detected', true);
                span.setAttribute?.('agent_guard.last_event', e.event);
            }
        } catch { /* A tracing provider failure must never interrupt the request. */ }
    };
}
