import { sanitizeEvent } from '../core/security-core.js';
import type { AgentGuardEvent } from '../types.js';

// Match the file sink's marker rule, including custom prefixes, callback MACs
// and nonstandard suffixes. Only traverse the sanitizer's private JSON copy.
function redactCanaries(fields: object): void {
    for (const [key, value] of Object.entries(fields)) {
        if (typeof value === 'string' && value.includes('-CANARY-')) Reflect.set(fields, key, '[redacted]');
        else if (value && typeof value === 'object') redactCanaries(value);
    }
}
export function exportEvent(event: AgentGuardEvent): AgentGuardEvent {
    const e = sanitizeEvent(event);
    redactCanaries(e);
    // A replay can also involve an operator's legacy token with no marker.
    e.req.path = e.canary?.found_in === 'path' ? '[redacted]' : e.req.path.split('?', 1)[0]!;
    if (e.canary?.found_in === 'header' && e.canary.field.toLowerCase() === 'user-agent' && e.req.ua)
        e.req.ua = '[redacted]';
    return e;
}
