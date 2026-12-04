import { ipNumber } from '../core/ip-parse.js';
import type { AgentGuardEvent } from '../types.js';
import { exportEvent } from './event.js';
import { stixId } from './uuid.js';

const severity = { debug: 1, info: 3, medium: 6, high: 8, critical: 10 };
export function formatCef(event: AgentGuardEvent): string {
    const e = exportEvent(event);
    const header = e.event.replaceAll('\\', '\\\\').replaceAll('|', '\\|');
    const fields: string[] = [];
    function field(key: string, value: string | number | undefined, label?: string) {
        if (value === undefined || value === '') return;
        if (label) fields.push(key + 'Label=' + label);
        fields.push(key + '=' + String(value).replaceAll('\\', '\\\\').replaceAll('=', '\\=').replaceAll('\r', '\\r').replaceAll('\n', '\\n'));
    }
    const millis = Date.parse(e.ts);
    if (Number.isFinite(millis)) field('rt', millis);
    field('dvchost', e.project);
    field('cs1', e.env, 'env');
    field('externalId', e.event_id);
    field('requestMethod', e.req.method);
    field('request', e.req.path);
    field('suser', e.req.client_key);
    field('src', e.req.ip);
    field('requestClientApplication', e.req.ua);
    field('cs2', e.decoy?.id, 'decoyId');
    field('cs3', e.canary?.id, 'canaryId');
    field('cs4', e.incident?.id, 'incidentId');
    field('cn1', e.score, 'score');
    return ['CEF:0', 'agent-guard', 'agent-guard', '1', header, header, severity[e.severity], fields.join(' ')].join('|');
}

export function cefSink(write: (line: string) => void = console.log): (event: AgentGuardEvent) => void {
    return event => write(formatCef(event));
}

export interface StixObject {
    type: string;
    id: string;
    spec_version: '2.1';
    object_refs?: string[];
    [property: string]: unknown;
}
export interface StixBundle { type: 'bundle'; id: string; objects: StixObject[] }

function object(type: string, key: string, properties: Record<string, unknown>): StixObject {
    return { type, id: stixId(type, key), spec_version: '2.1', ...properties };
}
function metadata(e: AgentGuardEvent) {
    return { event_id: e.event_id, event: e.event, severity: e.severity, project: e.project, env: e.env,
        method: e.req.method, path: e.req.path, client_key: e.req.client_key,
        ...(e.decoy && { decoy_id: e.decoy.id }), ...(e.canary && { canary_id: e.canary.id, placement: e.canary.placement }),
        ...(e.incident && { incident_id: e.incident.id, confidence: e.incident.confidence }),
        ...(e.score !== undefined && { score: e.score }) };
}

export function toStixBundle(events: readonly AgentGuardEvent[], options?: { created?: string }): StixBundle {
    const ordered = events.map(exportEvent).sort((a, b) => a.ts.localeCompare(b.ts) || a.event_id.localeCompare(b.event_id));
    const created = options?.created ?? ordered[0]?.ts ?? '1970-01-01T00:00:00.000Z';
    const identity = object('identity', 'agent-guard', { created, modified: created, name: 'agent-guard', identity_class: 'system' });
    const objects = new Map([[identity.id, identity]]);
    const groups = new Map<string, { first: string; last: string; refs: string[] }>();
    for (const e of ordered) {
        const refs: string[] = [];
        const ip = e.req.ip;
        const traffic: Record<string, unknown> = { protocols: ['http'], extensions: {
            'http-request-ext': { request_method: e.req.method.toLowerCase(), request_value: e.req.path },
        } };
        if (ip && !ip.includes('%') && ipNumber(ip)) {
            const address = object(ip.includes(':') ? 'ipv6-addr' : 'ipv4-addr', ip, { value: ip });
            objects.set(address.id, address);
            refs.push(address.id);
            traffic.src_ref = address.id;
        } else {
            // STIX requires a traffic endpoint. Mark the reserved destination as synthetic.
            const endpoint = object('domain-name', 'agent-guard.invalid', { value: 'agent-guard.invalid', x_agent_guard_placeholder: true });
            objects.set(endpoint.id, endpoint);
            traffic.dst_ref = endpoint.id;
        }
        const network = object('network-traffic', e.event_id, traffic);
        objects.set(network.id, network);
        refs.push(network.id);
        const observed = object('observed-data', e.event_id, { created: e.ts, modified: e.ts, created_by_ref: identity.id,
            first_observed: e.ts, last_observed: e.ts, number_observed: 1, object_refs: refs, x_agent_guard: metadata(e) });
        objects.set(observed.id, observed);
        if (e.incident?.id) {
            const { id, first_seen, last_seen } = e.incident;
            const group = groups.get(id) ?? { first: first_seen, last: last_seen, refs: [] };
            if (first_seen < group.first) group.first = first_seen;
            if (last_seen > group.last) group.last = last_seen;
            group.refs.push(observed.id);
            groups.set(id, group);
        }
    }
    for (const [id, group] of groups) {
        const grouping = object('grouping', id, { created_by_ref: identity.id, created: group.first, modified: group.last,
            name: 'agent-guard incident ' + id, context: 'suspicious-activity', object_refs: group.refs });
        objects.set(grouping.id, grouping);
    }
    return { type: 'bundle', id: stixId('bundle', JSON.stringify(ordered.map(e => e.event_id))), objects: [...objects.values()] };
}
