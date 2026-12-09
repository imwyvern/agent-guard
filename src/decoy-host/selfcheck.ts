import { createSocket } from 'node:dgram';
import { accessSync, constants, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { dirname } from 'node:path';
import { absolutePath, checkDirectories, isAllowedSystemRootSymlink, statPath } from '../seed/paths.js';

export interface DecoyHostIsolationOptions {
    listen?: string;
    tcpBanner?: string;
    allowPublicBind?: boolean;
    allowLocalDev?: boolean;
    requireReadonlyCwd?: boolean;
    forbidWritable?: readonly string[];
}
export interface DecoyHostSelfcheckDependencies {
    getuid?: () => number;
    geteuid?: () => number;
    hasExternalRoute?: () => boolean | Promise<boolean>;
    isPathWritable?: (path: string) => boolean;
    cwd?: () => string;
}
type FailureCode = 'running_as_root' | 'egress_route_present' | 'public_bind_with_egress' |
    'public_bind_not_allowed' | 'route_check_failed' | 'writable_forbidden_path' | 'writable_cwd';
export interface DecoyHostSelfcheckResult {
    ok: boolean;
    failures: { check: 'non_root' | 'no_egress' | 'readonly_paths'; code: FailureCode }[];
    egressBypassedForLoopbackDev: boolean;
}

export function decimal(value: string, min: number, max: number): number {
    const number = Number(value);
    if (!value || [...value].some(c => c < '0' || c > '9') || !Number.isSafeInteger(number) || number < min || number > max)
        throw new Error('invalid numeric option');
    return number;
}

export function endpoint(value: string): { host: string; port: number } {
    const split = value.lastIndexOf(':');
    const address = value.slice(0, split);
    const bracketed = address.startsWith('[') && address.endsWith(']');
    const host = bracketed ? address.slice(1, -1) : address;
    if (split < 1 || isIP(host) !== (bracketed ? 6 : 4)) throw new Error('expected IP literal and port');
    return { host, port: decimal(value.slice(split + 1), 0, 65535) };
}

export function hasDefaultRoute(table: string, ipv6: boolean): boolean {
    return table.split('\n').some(line => {
        const fields = line.trim().replaceAll('\t', ' ').split(' ').filter(Boolean);
        return ipv6
            ? fields.length >= 10 && fields[0] === '0'.repeat(32) && fields[1] === '00' && fields.at(-1) !== 'lo'
            : fields[1] === '00000000' && (Number.parseInt(fields[3] ?? '', 16) & 1) !== 0;
    });
}

async function detectExternalRoute(): Promise<boolean> {
    let route = false;
    if (process.platform === 'linux') {
        for (const [path, ipv6] of [['/proc/net/route', false], ['/proc/net/ipv6_route', true]] as const) {
            try { if (hasDefaultRoute(readFileSync(path, 'utf8'), ipv6)) route = true; }
            catch { /* procfs may be unavailable. The kernel lookup still runs. */ }
        }
    }
    const reachable = await new Promise<boolean>((resolve, reject) => {
        // Supply the literal directly even to Node's internal lookup hook.
        const socket = createSocket({ type: 'udp4', lookup: (literal, _options, done) => process.nextTick(done, null, literal, 4) });
        socket.once('error', (error: NodeJS.ErrnoException) => {
            socket.close();
            if (['ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL', 'EACCES'].includes(error.code ?? '')) resolve(false);
            else reject(error);
        });
        // A callback passed to connect() can receive a connection error on some
        // Node versions. Separate events keep success and failure unambiguous.
        socket.once('connect', () => { socket.close(); resolve(true); });
        socket.connect(9, '192.0.2.1');
    });
    return route || reachable;
}

function unsafePath(path: string): boolean {
    const target = absolutePath(path);
    checkDirectories(dirname(target), false, true);
    const stat = statPath(target);
    if (!stat) return false;
    if (stat.isSymbolicLink() && !isAllowedSystemRootSymlink(target, stat)) return true;
    try { accessSync(target, constants.W_OK); return true; }
    catch (error) {
        if (['EACCES', 'EPERM', 'EROFS'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
        throw error;
    }
}

export async function runDecoyHostSelfcheck(options: DecoyHostIsolationOptions = {}, deps: DecoyHostSelfcheckDependencies = {}): Promise<DecoyHostSelfcheckResult> {
    const failures: DecoyHostSelfcheckResult['failures'] = [];
    const endpoints = [endpoint(options.listen ?? '127.0.0.1:8443')];
    if (options.tcpBanner !== undefined) endpoints.push(endpoint(options.tcpBanner));
    const publicBind = endpoints.some(({ host }) => host !== '127.0.0.1' && host !== '::1');
    let egressBypassedForLoopbackDev = false;
    if ((deps.getuid ?? process.getuid)?.() === 0 || (deps.geteuid ?? process.geteuid)?.() === 0)
        failures.push({ check: 'non_root', code: 'running_as_root' });
    if (options.allowLocalDev && (publicBind || options.allowPublicBind)) {
        failures.push({ check: 'no_egress', code: 'public_bind_with_egress' });
    } else if (publicBind && !options.allowPublicBind) {
        failures.push({ check: 'no_egress', code: 'public_bind_not_allowed' });
    } else {
        try {
            if (await (deps.hasExternalRoute ?? detectExternalRoute)()) {
                if (options.allowLocalDev) {
                    egressBypassedForLoopbackDev = true;
                    console.error('WARNING: external route present. Local development bypass applies only to loopback listeners.');
                } else failures.push({ check: 'no_egress', code: 'egress_route_present' });
            }
        } catch { failures.push({ check: 'no_egress', code: 'route_check_failed' }); }
    }
    const writable = (path: string) => {
        try { return (deps.isPathWritable ?? unsafePath)(path); } catch { return true; }
    };
    if (options.forbidWritable?.some(writable)) failures.push({ check: 'readonly_paths', code: 'writable_forbidden_path' });
    if (options.requireReadonlyCwd && writable((deps.cwd ?? process.cwd)())) failures.push({ check: 'readonly_paths', code: 'writable_cwd' });
    return { ok: !failures.length, failures, egressBypassedForLoopbackDev };
}
