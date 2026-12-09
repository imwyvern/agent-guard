import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync('deploy/decoy-host/' + name, 'utf8');
it('builds a pinned two-stage local image with a non-root, read-only-CWD entrypoint', () => {
    const lines = read('Dockerfile').trim().split('\n');
    const runtime = lines.indexOf('FROM node:20.19-slim AS runtime');
    expect(lines.filter(l => l.startsWith('FROM '))).toEqual(['FROM node:20.19-slim AS build', 'FROM node:20.19-slim AS runtime']);
    expect(lines.slice(runtime).filter(l => l.startsWith('COPY '))).toEqual([
        'COPY --from=build /app/dist ./dist', 'COPY --from=build /app/package.json ./package.json',
    ]);
    expect(lines.slice(runtime)).toContain('USER 65532:65532');
    expect(JSON.parse(lines.at(-1)!.slice('ENTRYPOINT '.length))).toEqual(['node', 'dist/cli/main.js', 'decoy-host', '--listen',
        '0.0.0.0:8443', '--allow-public-bind', '--require-readonly-cwd', '--persona', '--layers']);
    expect(lines.join('\n')).not.toMatch(/\.env|--init-secrets|AG_\w+|^COPY \. |^(?:ENV|ARG|ADD) /m);
});

it('defines one isolated service with no mounts and only empty example bindings', () => {
    const compose = read('compose.yaml');
    expect(compose.match(/^  [\w-]+:$/gm)).toEqual(['  decoy-host:', '  isolated:']);
    for (const setting of ['user: "65532:65532"', 'read_only: true', 'cap_drop: [ALL]', 'security_opt: ["no-new-privileges:true"]',
        'pids_limit: 64', 'mem_limit: "256m"', 'env_file: .env', 'networks: [isolated]'])
        expect(compose.split('\n')).toContain('    ' + setting);
    expect(compose).toContain('networks:\n  isolated:\n    internal: true');
    expect(compose).not.toMatch(/upstream|volumes:|ports:|network_mode:|privileged:/);
    expect(read('.env.example').trimEnd().split('\n')).toEqual(['AG_CANARY_SECRET=', 'AG_PROJECT_SEED=', 'AG_WEBHOOK_SECRET=']);
    expect(spawnSync('git', ['check-ignore', 'deploy/decoy-host/.env']).status).toBe(0);
});

it('keeps deployment sources, fixtures and private environment files out of npm pack', () => {
    const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8' }));
    const paths: string[] = pack.files.map((f: { path: string }) => f.path);
    expect(paths).toContain('package.json');
    expect(paths.filter(p => /^(?:deploy|bench|test)\/|(?:^|\/)\.env(?:$|\.)|\.pem$/.test(p))).toEqual([]);
});
