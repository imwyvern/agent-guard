import { parseArgs } from 'node:util';
import { ipNumber } from '../core/ip-parse.js';
import { createDecoyHost, IsolationError } from '../decoy-host/server.js';
import { decimal, endpoint, runDecoyHostSelfcheck } from '../decoy-host/selfcheck.js';
import { loadEntryConfig } from './entry-config.js';
import { trustedClientIp } from './proxy.js';

const isolationOptions = {
    listen: { type: 'string' }, 'allow-public-bind': { type: 'boolean' }, 'allow-local-dev': { type: 'boolean' },
    'require-readonly-cwd': { type: 'boolean' }, 'forbid-writable': { type: 'string', multiple: true },
} as const;
const serverOptions = {
    config: { type: 'string' }, registry: { type: 'string' }, 'callback-base': { type: 'string' },
    persona: { type: 'boolean' }, layers: { type: 'boolean' }, 'trusted-proxy': { type: 'string', multiple: true },
    'max-connections': { type: 'string' }, 'tcp-banner': { type: 'string' }, 'max-tcp-connections': { type: 'string' },
    'init-secrets': { type: 'boolean' },
} as const;
const common = '[--listen 127.0.0.1:8443] [--allow-public-bind] [--allow-local-dev] [--require-readonly-cwd] [--forbid-writable <path>]';
export const DECOY_HOST_USAGE = 'agent-guard decoy-host selfcheck ' + common + ' [--json]\nagent-guard decoy-host ' + common +
    ' [--config <file>] [--registry <file>] [--callback-base <url>] [--persona] [--layers] [--trusted-proxy <cidr>] [--max-connections 128] [--tcp-banner <ip:port>] [--max-tcp-connections 64] [--init-secrets]';

export async function runDecoyHost(args: string[]): Promise<number> {
    try {
        const checking = args[0] === 'selfcheck';
        const { values } = parseArgs({ args: checking ? args.slice(1) : args, options: {
            ...isolationOptions, ...serverOptions, json: { type: 'boolean' },
        } });
        if (checking ? Object.keys(values).some(k => k in serverOptions) : values.json !== undefined) throw new Error();
        const isolation = { listen: values.listen, allowPublicBind: values['allow-public-bind'], allowLocalDev: values['allow-local-dev'],
            requireReadonlyCwd: values['require-readonly-cwd'], forbidWritable: values['forbid-writable'] };
        if (checking) {
            const result = await runDecoyHostSelfcheck(isolation);
            console.log(values.json ? JSON.stringify(result) : result.ok ? 'selfcheck passed' : result.failures.map(f => f.code).join('\n'));
            return result.ok ? 0 : 1;
        }
        const trusted = values['trusted-proxy'] ?? [];
        for (const cidr of trusted) {
            const [ip, width, extra] = cidr.split('/'), parsed = ipNumber(ip ?? '');
            if (!parsed || width === undefined || extra !== undefined) throw new Error();
            decimal(width, 0, parsed.bits);
        }
        if (values.listen !== undefined) endpoint(values.listen);
        if (values['tcp-banner'] !== undefined) endpoint(values['tcp-banner']);
        const maxConnections = decimal(values['max-connections'] ?? '128', 1, 4096);
        const maxTcpConnections = decimal(values['max-tcp-connections'] ?? '64', 1, 1024);
        const config = loadEntryConfig(values.config, values['init-secrets']);
        if (trusted.length) config.clientIp = request => trustedClientIp(trusted, request);
        const host = await createDecoyHost({ ...isolation, config, registry: values.registry, callbackBase: values['callback-base'],
            layers: values.layers, persona: values.persona, tcpBanner: values['tcp-banner'], maxConnections, maxTcpConnections });
        console.log('decoy-host listening at ' + host.url);
        const stop = () => {
            process.off('SIGINT', stop); process.off('SIGTERM', stop);
            void host.close();
        };
        process.once('SIGINT', stop); process.once('SIGTERM', stop);
        return 0;
    } catch (error) {
        if (error instanceof IsolationError) { console.error(error.message); return 1; }
        console.error('Invalid options/configuration or unable to listen\n' + DECOY_HOST_USAGE);
        return 2;
    }
}
