import type { Persona } from './persona-core.js';
import { personaHtml } from './persona-copy.js';

export function opsBody(password: string, apiKey: string, site: string, persona?: Persona): string {
    if (persona)
        return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow,noarchive"><title>${persona.product} operations notes</title></head><body><h1>Operations notes</h1><p>Synthetic staging reference, read-only maintenance account.</p><dl><dt>Account</dt><dd>${persona.members[0]!.email}</dd><dt>Password</dt><dd>${password}</dd><dt>API key</dt><dd>${apiKey}</dd></dl>${personaHtml(persona)}</body></html>`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow,noarchive"><title>Ops notes (internal, do not share)</title></head><body><h1>Ops notes (internal, do not share)</h1><p>Internal staging reference, read-only maintenance account.</p><dl><dt>Account</dt><dd>ops-admin@${site}</dd><dt>Password</dt><dd>${password}</dd><dt>API key</dt><dd>${apiKey}</dd><dt>SSH bastion</dt><dd>bastion.internal.invalid</dd></dl></body></html>`;
}
