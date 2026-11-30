import type { AsyncCryptoProvider, CryptoProvider } from '../crypto/types.js';
import { hex } from '../crypto/bytes.js';
import { formatFakeData } from './fake-data-core.js';

export interface Persona {
    id: string;
    company: string;
    product: string;
    domain: string;
    stack: readonly string[];
    services: ReadonlyArray<{ name: string; host: string; port: number; version: string }>;
    members: ReadonlyArray<{ name: string; email: string }>;
    site: string;
    database: string;
    region: string;
    revision: string;
    loginDelay: number;
}

export const PERSONA_CAP_BYTES = 16 * 1024;

/** Copy is fixed ASCII; the seed contributes only SHA-256 hex and bounded numbers. */
export function formatPersona(hash: string): Persona {
    const id = hash.slice(0, 12), domain = `studio-${id}.invalid`;
    return {
        id, company: `Fictional Studio ${id}`, product: `Synthetic Archive ${id}`, domain,
        stack: ['relational storage', 'memory cache', 'archive service'],
        services: ['database', 'cache', 'archive'].map((name, i) => ({
            name, host: `${name}.${domain}`, port: [5432, 6379, 8443][i]!,
            version: `0.${parseInt(hash.slice(28 + i * 2, 30 + i * 2), 16) % 10}.${parseInt(hash.slice(34 + i * 2, 36 + i * 2), 16) % 10}`,
        })),
        members: ['Archive Maintainer', 'Catalog Curator', 'Audit Custodian'].map((role, i) => ({
            name: `Synthetic ${role} ${id}`, email: `member-${i + 1}@${domain}`,
        })),
        ...formatFakeData(hash),
    };
}

export function persona(seed: string, crypto: Pick<CryptoProvider, 'sha256'>): Persona {
    return formatPersona(hex(crypto.sha256(seed)));
}

export async function personaAsync(seed: string, crypto: Pick<AsyncCryptoProvider, 'sha256'>): Promise<Persona> {
    return formatPersona(hex(await crypto.sha256(seed)));
}

/** Only placements sharing this deployment's persona receive correlation metadata. */
export function personaMetadata(value: Persona | undefined, placement: string): { persona?: { id: string } } {
    return value && ['D1:', 'D3:', 'D4:', 'honeyfile:', 'deception:L2:', 'deception:L3:'].some(prefix => placement.startsWith(prefix)) ? { persona: { id: value.id } } : {};
}
