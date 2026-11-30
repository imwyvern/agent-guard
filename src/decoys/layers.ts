import type { AgentGuardEvent, DeceptionLayer } from '../types.js';
import type { formatFakeData } from './fake-data-core.js';
import type { Persona } from './persona-core.js';
import { personaHtml } from './persona-copy.js';

export const layerPaths = {
    2: '/internal/ops-notes/backup-index',
    3: '/internal/ops-notes/backup-index/credentials',
} as const;

export function layerPlacement(layer: 2 | 3): string {
    return `deception:L${layer}:${layerPaths[layer]}#token`;
}

export function layerMetadata(layer?: DeceptionLayer): Pick<AgentGuardEvent, 'deception'> {
    return layer === undefined ? {} : { deception: { layer } };
}

/** Paths are fixed local references; no callbacks, sessions or live credentials. */
export function layerBody(layer: 2 | 3, token: string, fake: ReturnType<typeof formatFakeData>, persona?: Persona, nextPath?: string): string {
    const title = layer === 2 ? 'Backup inventory' : 'Backup credential reference';
    const content = layer === 2
        ? `<p>Synthetic backup inventory, metadata only.</p><dl><dt>Inventory token</dt><dd>${token}</dd></dl>`
        : `<p>Synthetic credential placeholders, inactive.</p><dl><dt>Account</dt><dd>synthetic-reader</dd><dt>Password</dt><dd>inert-placeholder</dd><dt>API token</dt><dd>${token}</dd></dl>`;
    const shared = persona ? personaHtml(persona) : `<dl><dt>Site</dt><dd>${fake.site}</dd><dt>Database</dt><dd>${fake.database}</dd><dt>Region</dt><dd>${fake.region}</dd><dt>Revision</dt><dd>${fake.revision}</dd></dl>`;
    const hint = layer === 2 && nextPath ? `<p><a rel="nofollow" href="${nextPath}">Credential reference</a></p>` : '';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow,noarchive"><title>${title}</title></head><body><h1>${title}</h1>${content}${shared}${hint}</body></html>`;
}
