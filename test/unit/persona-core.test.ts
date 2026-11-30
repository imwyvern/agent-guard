import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { nodeCrypto } from '../../src/crypto/node.js';
import { webCrypto } from '../../src/crypto/web.js';
import { hex } from '../../src/crypto/bytes.js';
import { fakeData } from '../../src/decoys/fake-data.js';
import { formatFakeData } from '../../src/decoys/fake-data-core.js';
import { formatPersona, persona, personaAsync, PERSONA_CAP_BYTES } from '../../src/decoys/persona-core.js';
import { persona as nodePersona } from '../../src/decoys/persona.js';
import { lintSample } from '../../src/canary/lint-rules.js';
import { validateConfig } from '../../src/config.js';
import type { AgentGuardConfig } from '../../src/types.js';
import { webConfig } from '../helpers/web.js';

describe('P-1 / P-3 / P-5 deterministic persona core', () => {
    it.each(['', 'run4-fixed-seed', 'another-seed', 'fixture-é中😀', '\u200b<seed>\n'])('matches Node and Web SHA-256 for %j', async seed => {
        const value = nodePersona(seed), hash = hex(nodeCrypto.sha256(seed));
        expect(await personaAsync(seed, webCrypto)).toEqual(value);
        expect(persona(seed, nodeCrypto)).toEqual(value);
        expect(formatPersona(hash)).toEqual(value);
        const { site, database, region, revision, loginDelay } = value;
        expect({ site, database, region, revision, loginDelay }).toEqual(formatFakeData(hash));
        expect({ site, database, region, revision, loginDelay }).toEqual(fakeData(seed));
        expect(value.id).toBe(hash.slice(0, 12));
        expect(lintSample({ name: 'persona', body: JSON.stringify(value), capBytes: PERSONA_CAP_BYTES })).toEqual([]);
    });

    it('uses one provider digest and no randomness', async () => {
        const sha256 = vi.fn(nodeCrypto.sha256);
        expect(persona('seed', { sha256 })).toEqual(nodePersona('seed'));
        expect(sha256).toHaveBeenCalledExactlyOnceWith('seed');
        const asyncSha256 = vi.fn(webCrypto.sha256);
        expect(await personaAsync('seed', { sha256: asyncSha256 })).toEqual(nodePersona('seed'));
        expect(asyncSha256).toHaveBeenCalledExactlyOnceWith('seed');
    });

    it('varies identity, company and domain across seeds with bounded reserved metadata', async () => {
        const values = await Promise.all(Array.from({ length: 32 }, (_, i) => personaAsync(`persona-${i}`, webCrypto)));
        for (const key of ['id', 'company', 'domain'] as const) expect(new Set(values.map(value => value[key])).size).toBe(32);
        for (const value of values) {
            expect(value.domain).toMatch(/^[a-z0-9-]+\.(invalid|example)$/);
            expect(value.services).toHaveLength(3);
            for (const service of value.services) {
                expect(service.host.endsWith('.' + value.domain)).toBe(true);
                expect(service.port).toBeGreaterThan(0);
                expect(service.port).toBeLessThanOrEqual(65535);
                expect(service.version).toMatch(/^\d+\.\d+\.\d+$/);
            }
            expect(value.members.every(member => member.email.endsWith('@' + value.domain))).toBe(true);
            expect(lintSample({ name: value.id, body: JSON.stringify(value), capBytes: PERSONA_CAP_BYTES })).toEqual([]);
        }
    });

    it('keeps persona core and copy modules free of Node imports', () => {
        for (const file of ['persona-core.ts', 'persona-copy.ts']) {
            const source = readFileSync(new URL('../../src/decoys/' + file, import.meta.url), 'utf8');
            expect(source).not.toMatch(/node:|\bBuffer\b|\bprocess\s*\.|\brequire\s*\(/);
        }
    });
});

describe('persona configuration', () => {
    it.each([undefined, {}, { persona: false }, { persona: true }, { layers: true }, { persona: true, layers: true }])('accepts opt-in booleans: %j', deception => {
        expect(() => validateConfig(webConfig({ deception }))).not.toThrow();
    });
    it.each([null, [], true, 'enabled', { persona: 'true' }, { persona: null }, { layers: 1 }])('rejects invalid configuration: %j', deception => {
        expect(() => validateConfig(webConfig({ deception: deception as AgentGuardConfig['deception'] }))).toThrow(/deception/);
    });
    it('follows existing handling of unknown configuration fields', () => {
        const deception = { persona: false, future: true };
        expect(() => validateConfig(webConfig({ deception }))).not.toThrow();
    });
});
