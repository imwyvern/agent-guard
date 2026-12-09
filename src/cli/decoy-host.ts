import { parseArgs } from 'node:util';
import { runDecoyHostSelfcheck, type DecoyHostSelfcheckDependencies } from '../decoy-host/selfcheck.js';

const isolationOptions = {
    listen: { type: 'string' }, 'allow-public-bind': { type: 'boolean' }, 'allow-local-dev': { type: 'boolean' },
    'require-readonly-cwd': { type: 'boolean' }, 'forbid-writable': { type: 'string', multiple: true },
} as const;
export const DECOY_HOST_USAGE = 'agent-guard decoy-host selfcheck [--listen 127.0.0.1:8443] [--allow-public-bind] [--allow-local-dev] [--require-readonly-cwd] [--forbid-writable <path>] [--json]';

export async function runDecoyHost(args: string[], deps?: DecoyHostSelfcheckDependencies): Promise<number> {
    try {
        if (args[0] !== 'selfcheck') throw new Error();
        const { values } = parseArgs({ args: args.slice(1), options: { ...isolationOptions, json: { type: 'boolean' } } });
        const result = await runDecoyHostSelfcheck({ listen: values.listen, allowPublicBind: values['allow-public-bind'],
            allowLocalDev: values['allow-local-dev'], requireReadonlyCwd: values['require-readonly-cwd'], forbidWritable: values['forbid-writable'] }, deps);
        console.log(values.json ? JSON.stringify(result) : result.ok ? 'selfcheck passed' : result.failures.map(f => f.code).join('\n'));
        return result.ok ? 0 : 1;
    } catch { console.error(DECOY_HOST_USAGE); return 2; }
}
