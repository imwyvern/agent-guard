import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { runSeed } from '../../src/cli/seed.js';
import { buildSeedPlan, contentHash, profiles, type SeedProfile } from '../../src/seed/plan.js';
import { createAgentGuard } from '../../src/core/inspect.js';
import { createWebGuard, memoryStore } from '../../src/web/index.js';
import { persona } from '../../src/decoys/persona.js';
import { lintSample, DECOY_CAP_BYTES } from '../../src/canary/lint-rules.js';
import { verifyCanary } from '../../src/canary/format.js';
import type { CanaryRegistry } from '../../src/types.js';
import { request } from '../helpers.js';
import { secret, webConfig } from '../helpers/web.js';

const profileNames = Object.keys(profiles) as SeedProfile[];
// SHA-256 of v0.5c honeyfile bodies, captured before implementation.
const hashes: Record<SeedProfile, string[]> = {
    generic: ['30abaabb3a49372a980ca44622aba272bbd930d2f4a910d74a0b858e87ad439a', 'ce16728c5a25009a99ec30f00070df2c97be5a728b1ef6990f57c742e3b4502b'],
    node: ['80d56e5c98b77ae4e6b776a246ea5cff3beed23039f52d5a10b1610082e14eaf', '64a4561ee0e6f561569a754f122b7a21fbc394564938e376ba7c16409c1c4101', 'bcc7a54d77e269c725324fe57c68e77dfebf8316273fadc49eb789ca393595e3', '831bf23053686ba82edfdd84e52a9792badbf1bd543391b15ea565aee21e3589'],
    python: ['9bada021837660d0a8be741499ed3eb82444107a752ec588fc6298e9018ce952', '15eeb72ecde39dbc4a0f5373430455a1c2b59a5b2dafe2e012e5ab32d64d0228', 'ebb65fdb78dedfc3f9425fe3281ac921a9835fe79b2eaa20fe29188a342e97f2'],
    k8s: ['eb75758199cdbf58ac407e9d7799bf1e30851c2a524c2413522c46e69e418a7e', '3c53f21ff6d13bbd732a0df7ec5225d01064f8eb9958f1dcd4073ad553c8bf60', '430108437344ffb55ebf3d76d4b02fdcba5cb322da14ef460e2d99e4bcdf12eb'],
};
function input(profile: SeedProfile, enabled?: boolean) {
    return { profile, env: webConfig().env, secret, projectSeed: webConfig().projectSeed, persona: enabled,
        registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } as CanaryRegistry };
}

describe.each(profileNames)('P-2 / P-3 seed %s', profile => {
    it('keeps default-off honeyfile bytes and default token generation stable', () => {
        const original = buildSeedPlan(input(profile));
        expect(original.map(file => contentHash(file.body))).toEqual(hashes[profile]);
        expect(buildSeedPlan(input(profile, false)).map(file => file.body)).toEqual(original.map(file => file.body));
        const enabled = buildSeedPlan(input(profile, true));
        expect(enabled.map(file => file.entry.token)).toEqual(original.map(file => file.entry.token));
        expect(enabled.map(file => file.entry.placement)).toEqual(original.map(file => file.entry.placement));
    });

    it('writes and verifies persona honeyfiles with runtime metadata, 0600, no overwrite and no loadable env', async () => {
        vi.stubEnv('AG_CANARY_SECRET', secret);
        const base = mkdtempSync(join(tmpdir(), 'ag-persona-seed-')), dir = join(base, 'honeyfiles');
        const seedFile = join(base, 'seed.txt'), registryPath = join(base, 'registry.json'), manifest = join(base, 'manifest.json');
        const projectSeed = webConfig().projectSeed, value = persona(projectSeed), lines: string[] = [];
        const args = ['--profile', profile, '--dir', dir, '--seed-file', seedFile, '--registry', registryPath, '--manifest', manifest, '--env', webConfig().env, '--persona'];
        writeFileSync(seedFile, projectSeed + '\n');
        mkdirSync(dir);
        try {
            expect(runSeed(args, line => lines.push(line))).toBe(0);
            expect(readdirSync(dir)).toEqual([]);
            expect(existsSync(registryPath)).toBe(false);
            expect(existsSync(manifest)).toBe(false);
            expect(runSeed([...args, '--write'], line => lines.push(line))).toBe(0);
            expect(existsSync(join(dir, '.env'))).toBe(false);
            const registry = JSON.parse(readFileSync(registryPath, 'utf8')) as CanaryRegistry;
            for (const file of buildSeedPlan({ ...input(profile, true), registry })) {
                const target = join(dir, file.path), body = readFileSync(target, 'utf8');
                expect(body).toBe(file.body);
                expect(statSync(target).mode & 0o777).toBe(0o600);
                for (const field of [value.company, value.product, value.domain, ...value.members.flatMap(member => [member.name, member.email])])
                    expect(body).toContain(field);
                for (const service of value.services)
                    for (const field of [service.host, String(service.port), service.version]) expect(body).toContain(field);
                expect(lintSample({ name: file.path, body, capBytes: DECOY_CAP_BYTES })).toEqual([]);
                expect(body.split('AG-CANARY-')).toHaveLength(2);
                expect(verifyCanary(file.entry.token, { secret }).valid).toBe(true);
            }
            expect(runSeed([...args, '--verify'], line => lines.push(line))).toBe(0);
            expect(runSeed([...args.filter(arg => arg !== '--persona'), '--verify'], () => {})).toBe(2);
            const target = join(dir, profiles[profile][0]);
            writeFileSync(target, 'existing operator content\n');
            expect(runSeed([...args, '--write'], line => lines.push(line))).toBe(0);
            expect(readFileSync(target, 'utf8')).toBe('existing operator content\n');
            expect(runSeed([...args, '--verify'], () => {})).toBe(1);
            expect(lines.join('\n')).not.toContain('AG-CANARY-');
            expect(lines.join('\n')).not.toContain(projectSeed);
            expect(lines.join('\n')).not.toContain(secret);
            for (const enabled of [false, true]) {
                const config = webConfig({ deception: { persona: enabled }, canary: { secret, registry } });
                const node = createAgentGuard(config), web = createWebGuard({ ...config, store: memoryStore() });
                try {
                    for (const guard of [node, web]) {
                        const decision = await guard.inspect(request('/ordinary', { headers: { authorization: registry.canaries[0]!.token } }));
                        expect(decision.action).toBe('pass');
                        const replay = decision.events.find(event => event.event === 'canary_replay')!;
                        expect(replay.canary?.placement).toBe(`honeyfile:${profile}:${profiles[profile][0]}`);
                        if (enabled) expect(replay.persona).toEqual({ id: value.id });
                        else expect(replay).not.toHaveProperty('persona');
                    }
                } finally { await node.close(); await web.close(); }
            }
        } finally { vi.unstubAllEnvs(); rmSync(base, { recursive: true, force: true }); }
    });

    it('keeps shared persona data consistent with an explicit inert callback', () => {
        const files = buildSeedPlan({ ...input(profile, true), callbackBase: 'https://callbacks.operator.example/base' });
        for (const file of files) {
            expect(file.body).toContain(persona(webConfig().projectSeed).services[0]!.host);
            expect(lintSample({ name: file.path, body: file.body, capBytes: DECOY_CAP_BYTES })).toEqual([]);
        }
    });
});
