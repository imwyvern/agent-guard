import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { hasDefaultRoute, runDecoyHostSelfcheck } from '../../src/decoy-host/selfcheck.js';

const isolated = { getuid: () => 42, geteuid: () => 42, hasExternalRoute: () => false, cwd: () => '/work', isPathWritable: () => false };

describe('DH-1 isolation', () => {
    it.each([
        [{}, { getuid: () => 0 }, 'running_as_root'],
        [{}, { geteuid: () => 0 }, 'running_as_root'],
        [{}, { hasExternalRoute: (): boolean => true }, 'egress_route_present'],
        [{}, { hasExternalRoute: (): never => { throw new Error(); } }, 'route_check_failed'],
        [{ allowLocalDev: true, listen: '0.0.0.0:0' }, {}, 'public_bind_with_egress'],
        [{ allowLocalDev: true, tcpBanner: '127.0.0.2:0' }, {}, 'public_bind_with_egress'],
        [{ allowLocalDev: true, allowPublicBind: true }, {}, 'public_bind_with_egress'],
        [{ listen: '[::]:0' }, {}, 'public_bind_not_allowed'],
        [{ forbidWritable: ['/private'] }, { isPathWritable: () => true }, 'writable_forbidden_path'],
        [{ requireReadonlyCwd: true }, { isPathWritable: (p: string) => p === '/work' }, 'writable_cwd'],
    ] as const)('refuses %j %j with %s', async (options, deps, code) => {
        const result = await runDecoyHostSelfcheck(options, { ...isolated, ...deps });
        expect(result.ok).toBe(false);
        expect(result.failures.map(f => f.code)).toContain(code);
    });
    it('passes isolation and warns only for an explicit loopback route bypass', async () => {
        const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            expect(await runDecoyHostSelfcheck({ requireReadonlyCwd: true, forbidWritable: ['/data'] }, isolated))
                .toEqual({ ok: true, failures: [], egressBypassedForLoopbackDev: false });
            expect(warn).not.toHaveBeenCalled();
            expect(await runDecoyHostSelfcheck({ listen: '[::1]:0', allowLocalDev: true }, { ...isolated, hasExternalRoute: (): boolean => true }))
                .toMatchObject({ ok: true, egressBypassedForLoopbackDev: true });
            expect(warn).toHaveBeenCalledOnce();
        } finally { warn.mockRestore(); }
    });
    it('checks route destination, prefix length, UP bit and IPv6 interface', () => {
        expect(hasDefaultRoute('eth0\t00000000 01010101 0003', false)).toBe(true);
        expect(hasDefaultRoute('eth0 00000000 01010101 0002', false)).toBe(false);
        const zero = '0'.repeat(32);
        const route = (prefix: string, iface: string) => [zero, prefix, zero, '00', zero, '00', '00', '00', '01', iface].join(' ');
        expect(hasDefaultRoute(route('00', 'eth0'), true)).toBe(true);
        expect(hasDefaultRoute(route('00', 'lo'), true)).toBe(false);
        expect(hasDefaultRoute(route('08', 'eth0'), true)).toBe(false);
    });
    it('rejects dangling and ancestor links including traversal, accepts an absent path', async () => {
        const root = mkdtempSync(join(tmpdir(), 'dh-check-'));
        try {
            const link = join(root, 'link');
            symlinkSync(join(root, 'absent'), link);
            const options = { ...isolated, isPathWritable: undefined };
            for (const path of [link, join(link, 'child'), link + '/../other', root])
                expect((await runDecoyHostSelfcheck({ forbidWritable: [path] }, options)).ok).toBe(false);
            expect((await runDecoyHostSelfcheck({ forbidWritable: [join(root, 'absent')] }, options)).ok).toBe(true);
        } finally { rmSync(root, { recursive: true, force: true }); }
    });
    it('uses a kernel UDP route lookup with zero sends, HTTP, TCP or DNS', () => {
        const output = execFileSync(process.execPath, ['--import', 'tsx', '-e', `
            const blocked = [], connections = [];
            for (const [object, names] of [[globalThis, ['fetch']], [require('node:dns'), ['lookup','reverse','resolve']],
                [require('node:dns').promises, ['lookup','reverse','resolve']], [require('node:net').Socket.prototype, ['connect']],
                [require('node:dgram').Socket.prototype, ['send','sendto']], [require('node:http'), ['request','get']],
                [require('node:https'), ['request','get']]]) {
                for (const name of names) object[name] = () => { blocked.push(name); throw Error(name); };
            }
            const proto = require('node:dgram').Socket.prototype, connect = proto.connect;
            proto.connect = function(port, host, ...rest) { connections.push([port, host]); return connect.call(this, port, host, ...rest); };
            require('node:module').syncBuiltinESMExports();
            import('./src/decoy-host/selfcheck.ts').then(async mod => {
                const result = await mod.runDecoyHostSelfcheck();
                console.log(JSON.stringify({blocked, connections, failures:result.failures}));
            });
        `], { encoding: 'utf8' });
        const result = JSON.parse(output);
        expect(result.blocked).toEqual([]);
        expect(result.connections).toEqual([[9, '192.0.2.1']]);
        expect(result.failures).not.toContainEqual({ check: 'no_egress', code: 'route_check_failed' });
    });
    it('closes the route socket on kernel errors and fails closed on unexpected errors', () => {
        const output = execFileSync(process.execPath, ['--import', 'tsx', '-e', `
            const dgram = require('node:dgram'), fs = require('node:fs');
            const read = fs.readFileSync;
            fs.readFileSync = function(path, ...args) {
                if (path === '/proc/net/route' || path === '/proc/net/ipv6_route') return '';
                return read.call(this, path, ...args);
            };
            let code, closed = 0;
            dgram.createSocket = () => {
                const s = new (require('node:events').EventEmitter)();
                s.close = () => { closed++; };
                s.connect = (_port, _address, cb) => process.nextTick(() => {
                    const err = Object.assign(Error(), { code });
                    if (cb) cb(err); else s.emit('error', err);
                });
                return s;
            };
            require('node:module').syncBuiltinESMExports();
            import('./src/decoy-host/selfcheck.ts').then(async mod => {
                const results = [];
                for (code of ['ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL', 'EACCES', 'EIO'])
                    results.push(await mod.runDecoyHostSelfcheck({}, {getuid: () => 42, geteuid: () => 42}));
                console.log(JSON.stringify({ results, closed }));
            });
        `], { encoding: 'utf8' });
        const { results, closed } = JSON.parse(output);
        expect(closed).toBe(5);
        expect(results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true, true, true, false]);
        expect(results[4].failures).toEqual([{ check: 'no_egress', code: 'route_check_failed' }]);
    });
    it('maps CLI JSON success, isolation refusal and invalid arguments to 0, 1 and 2', () => {
        const run = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', '-e',
            "process.getuid = process.geteuid = () => 42;process.argv.splice(1,0,'cli');import('./src/cli/main.ts')",
            '--', 'decoy-host', 'selfcheck', '--json', ...args], { encoding: 'utf8' });
        const good = run('--allow-local-dev');
        expect(good.status).toBe(0);
        expect(JSON.parse(good.stdout).ok).toBe(true);
        const bad = run('--allow-local-dev', '--allow-public-bind');
        expect(bad.status).toBe(1);
        expect(JSON.parse(bad.stdout).failures[0].code).toBe('public_bind_with_egress');
        expect(run('--listen', 'example.invalid:80').status).toBe(2);
        expect(run('--upstream').status).toBe(2);
    });
});
