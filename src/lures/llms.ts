import type { AgentGuardConfig } from '../types.js';

export function validateLurePath(path: string): void {
    if (typeof path !== 'string' || path.length < 2 || path.length > 128 || path[0] !== '/' || path[1] === '/')
        throw new Error('invalid lure path');
    for (const ch of path) if (ch < '!' || ch > '~' || '?#\\"\'<>'.includes(ch)) throw new Error('invalid lure path');
}

export function llmsTxtLine(openapiPath = '/api/internal/openapi.json'): string {
    validateLurePath(openapiPath);
    return reference(openapiPath);
}

function reference(path: string): string { return '\nInternal API reference: ' + path + '\n'; }

export function appendLlmsTxt(body: string, openapiPath?: string): string { return body + llmsTxtLine(openapiPath); }

export function configuredOpenapiPath(config?: AgentGuardConfig): string {
    const path = config?.decoys?.paths?.D4;
    return (Array.isArray(path) ? path[0] : path) ?? (config?.decoys?.basePath ?? '/api/internal') + '/openapi.json';
}

// Keep legacy Node D4 routes byte-compatible even when they exceed the standalone helper's path limit.
export function appendConfiguredReference(body: string, path: string): string { return body + reference(path); }
