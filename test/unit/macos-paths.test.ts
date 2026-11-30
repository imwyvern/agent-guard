import { afterEach, expect, it, vi } from 'vitest';
import { closeSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync, type Stats } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCLI } from '../../src/cli/commands.js';
import { createWatchFromArgs } from '../../src/cli/watch.js';
import { openRegularLog } from '../../src/log/file.js';
import { isAllowedSystemRootSymlink } from '../../src/seed/paths.js';
import { loadHoneyfiles } from '../../src/watch/files.js';
import { createLogParser } from '../../src/watch/parser.js';

vi.mock('node:fs', async importOriginal => {
    const fs = await importOriginal<typeof import('node:fs')>();
    return { ...fs, readlinkSync: vi.fn(fs.readlinkSync), statSync: vi.fn(fs.statSync) };
});

const roots = ['/var', '/tmp', '/etc'];
const symlinkStat = { uid: 0, isSymbolicLink: () => true } as Stats;
const directoryStat = { isDirectory: () => true } as Stats;

afterEach(() => {
    vi.mocked(readlinkSync).mockReset();
    vi.mocked(statSync).mockReset();
    vi.unstubAllEnvs();
});

it.each(['linux', 'win32'] as const)('rejects all system root symlinks on %s', platform => {
    for (const path of roots) expect(isAllowedSystemRootSymlink(path, symlinkStat, platform)).toBe(false);
    expect(readlinkSync).not.toHaveBeenCalled();
    expect(statSync).not.toHaveBeenCalled();
});

it.each(roots)('allows exact relative and absolute macOS targets for %s', path => {
    for (const target of [`private${path}`, `/private${path}`]) {
        vi.mocked(readlinkSync).mockReturnValueOnce(target);
        vi.mocked(statSync).mockReturnValueOnce(directoryStat);
        expect(isAllowedSystemRootSymlink(path, symlinkStat, 'darwin')).toBe(true);
    }
    expect(readlinkSync).toHaveBeenCalledWith(path);
    expect(statSync).toHaveBeenCalledWith(path);
});

it.skipIf(process.platform !== 'darwin').each(roots)('accepts the live macOS system link at %s', path => {
    expect(isAllowedSystemRootSymlink(path, lstatSync(path))).toBe(true);
});

it('requires a root-owned symlink at an exact system path', () => {
    expect(isAllowedSystemRootSymlink('/var', { ...symlinkStat, uid: 501 }, 'darwin')).toBe(false);
    expect(isAllowedSystemRootSymlink('/var', { ...symlinkStat, isSymbolicLink: () => false }, 'darwin')).toBe(false);
    for (const path of ['/private/var', '/tmp/var', '/var/', '/VAR', '/bin'])
        expect(isAllowedSystemRootSymlink(path, symlinkStat, 'darwin')).toBe(false);
    expect(readlinkSync).not.toHaveBeenCalled();
});

it.each(['private/var', './private/tmp', '/private/tmp/', '//private/tmp', 'private/../private/tmp'])(
    'rejects the nonmatching target %s for /tmp', target => {
        vi.mocked(readlinkSync).mockReturnValueOnce(target);
        expect(isAllowedSystemRootSymlink('/tmp', symlinkStat, 'darwin')).toBe(false);
        expect(statSync).not.toHaveBeenCalled();
    },
);

it('rejects an exact macOS target that is a file or cannot be statted', () => {
    vi.mocked(readlinkSync).mockReturnValue('private/tmp');
    vi.mocked(statSync).mockReturnValueOnce({ isDirectory: () => false } as Stats).mockImplementationOnce(() => { throw new Error('missing'); });
    expect(isAllowedSystemRootSymlink('/tmp', symlinkStat, 'darwin')).toBe(false);
    expect(isAllowedSystemRootSymlink('/tmp', symlinkStat, 'darwin')).toBe(false);
});

it.each(['directory', 'file'])('rejects a temporary %s symlink in seed, watch, init and log opens', async kind => {
    const base = mkdtempSync(join(tmpdir(), 'ag-macos-paths-'));
    try {
        const real = join(base, 'real'), alias = join(base, 'alias');
        const input = join(real, 'input'), fileLink = join(real, 'package.json');
        mkdirSync(real);
        writeFileSync(input, '{}\n');
        symlinkSync(real, alias, 'dir');
        symlinkSync(input, fileLink, 'file');
        const linkedInput = kind === 'directory' ? join(alias, 'input') : fileLink;
        vi.stubEnv('AG_CANARY_SECRET', 'local-path-test-secret');
        vi.stubEnv('AG_PROJECT_SEED', 'local-path-test-seed');
        const out = () => {};
        const seedArgs = ['seed', '--profile', 'generic', '--dir', real, '--env', 'test',
            '--registry', join(base, 'registry.json'), '--manifest', join(base, 'manifest.json'), '--seed-file'];
        expect(runCLI([...seedArgs, input], out)).toBe(0);
        expect(runCLI([...seedArgs, linkedInput], out)).toBe(2);

        const config = join(base, 'config.json');
        writeFileSync(config, JSON.stringify({ project: 'paths', env: 'test', mode: 'detect', projectSeed: 'local-path-test-seed',
            canary: { secret: 'local-path-test-secret', registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } } }));
        const watchArgs = ['--format', 'common', '--config', config, '--log'];
        await createWatchFromArgs([...watchArgs, input], out, { adapters: [] }).close();
        expect(() => createWatchFromArgs([...watchArgs, linkedInput], out, { adapters: [] })).toThrow();

        if (kind === 'directory') rmSync(fileLink);
        expect(runCLI(['init', '--dir', kind === 'directory' ? alias : real, '--write'], out)).toBe(2);
        closeSync(openRegularLog(input));
        expect(() => closeSync(openRegularLog(linkedInput))).toThrow();
    } finally { rmSync(base, { recursive: true, force: true }); }
});

it.skipIf(process.platform !== 'darwin')('matches both /var and /private/var in honeyfile watch records', () => {
    const base = mkdtempSync('/var/tmp/ag-watch-alias-');
    try {
        const logicalRoot = join(base, 'seed');
        const canonicalRoot = `/private${logicalRoot}`;
        const seed = join(base, 'seed.txt'), manifest = join(base, 'manifest.json'), registry = join(base, 'registry.json');
        writeFileSync(seed, 'local-path-test-seed');
        vi.stubEnv('AG_CANARY_SECRET', 'local-path-test-secret');
        expect(runCLI(['seed', '--profile', 'generic', '--dir', logicalRoot, '--manifest', manifest, '--registry', registry,
            '--seed-file', seed, '--env', 'test', '--write'], () => {})).toBe(0);
        const targets = loadHoneyfiles(logicalRoot, manifest, 'test', registry);
        const parser = createLogParser({ source: 'inotify', targets, project: 'paths', env: 'test' });
        for (const root of [logicalRoot, canonicalRoot]) {
            expect(parser.parseLine(`${join(root, '.env.backup')} ACCESS`)).toMatchObject([
                { event: 'honeyfile_read', honeyfile: { path: '.env.backup' } },
            ]);
        }
    } finally { rmSync(base, { recursive: true, force: true }); }
});
