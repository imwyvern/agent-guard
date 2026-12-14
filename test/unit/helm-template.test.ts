import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseYAML, stringifyYAML } from 'confbox/yaml';
import { expect, it } from 'vitest';
import { chart, readChart, renderHelm } from '../helpers/helm-render.js';
import { proxyOptions } from '../../src/cli/proxy.js';
import { entryConfig } from '../../src/cli/entry-config.js';
import { DECOY_HOST_USAGE } from '../../src/cli/decoy-host.js';

const secret = { existingSecret: 'guard-bindings' };
const upstream = 'http://catalog.default.svc.cluster.local:3000';
const proxy = { secret, proxy: { upstream } };
const decoy = { secret, workloadMode: 'decoy-host' };
const trustedProxies = ['10.0.0.0/24', '2001:db8::/64'];
const configJson = JSON.stringify(entryConfig());
const configPath = '/etc/agent-guard/agent-guard.config.json';
const ingress = { enabled: true, host: 'guard.example.com', tlsSecretName: 'guard-tls' };
const webhook = { enabled: true, url: 'https://alerts.example.com/events' };
const rule = (app: string, port: number) => ({ to: [{ podSelector: { matchLabels: { app } } }], ports: [{ protocol: 'TCP', port }] });
const networkPolicy = { upstreamEgress: [rule('catalog', 3000)], alertEgress: [rule('alerts', 443)] };
const fullProxy = { ...proxy, proxy: { upstream, timeoutMs: 5000 }, trustedProxies, configJson, ingress,
    alerts: { webhook }, networkPolicy, replicaCount: 2 };
const fullDecoy = { ...decoy, decoyHost: { tcpBannerPort: 2222, existingRegistryConfigMap: 'registry',
    callbackBase: 'https://guard.example.com' }, trustedProxies, configJson, nodeSelector: { pool: 'isolated' },
    tolerations: [{ key: 'isolated', operator: 'Exists' }], affinity: { nodeAffinity: {} } };

it('HT-1: local application chart, empty bindings, private defaults and ignored operator files', () => {
    expect(parseYAML(readChart('Chart.yaml'))).toMatchObject({ apiVersion: 'v2', name: 'agent-guard', version: '0.1.0',
        appVersion: '0.1.0', type: 'application', kubeVersion: '>=1.25.0-0' });
    expect(parseYAML(readChart('Chart.yaml'))).not.toHaveProperty('dependencies');
    const values = parseYAML(readChart('values.yaml'));
    expect(values).toMatchObject({ workloadMode: 'proxy', replicaCount: 1,
        image: { repository: 'agent-guard-local', tag: 'dev', pullPolicy: 'IfNotPresent' },
        secret: { existingSecret: '' }, proxy: { upstream: '' },
        decoyHost: { persona: true, layers: true, maxConnections: 128, tcpBannerPort: null, maxTcpConnections: 64,
            callbackBase: '', existingRegistryConfigMap: '', registryKey: 'agent-guard.canaries.json' },
        service: { type: 'ClusterIP', allowExternalServiceType: false }, ingress: { enabled: false },
        networkPolicy: { enabled: true, upstreamEgress: [], alertEgress: [] }, alerts: { webhook: { enabled: false } } });
    const example = parseYAML(readChart('secret.example.yaml'));
    expect(example).toMatchObject({ kind: 'Secret', stringData: { AG_CANARY_SECRET: '', AG_PROJECT_SEED: '', AG_WEBHOOK_SECRET: '' } });
    function checkEmpty(value: unknown) {
        if (!value || typeof value !== 'object') return;
        for (const [key, child] of Object.entries(value)) {
            if (/secret|seed|password|token|apiKey/i.test(key) && typeof child !== 'object') expect(child, key).toBe('');
            checkEmpty(child);
        }
    }
    checkEmpty(values);
    checkEmpty(example);
    expect(readdirSync(chart + '/templates')).not.toContain('secret.example.yaml');
    const ignore = readChart('.helmignore').split('\n');
    for (const file of ['.env', '.env.*', '*.pem', '*.key', '*.tgz', 'node_modules/', 'test/']) expect(ignore).toContain(file);
    for (const file of ['secret.local.yaml', 'values.local.yaml']) {
        expect(ignore).toContain(file);
        expect(spawnSync('git', ['check-ignore', chart + '/' + file]).status).toBe(0);
    }
});

const invalid: [object, string][] = [
    [{ secret: { existingSecret: '' } }, 'secret.existingSecret'],
    [{ image: { tag: 'latest' } }, 'image.tag'], [{ image: { tag: '' } }, 'image.tag'],
    [{ workloadMode: 'trap' }, 'workloadMode'], [{ workloadMode: 'other' }, 'workloadMode'],
    ...['', 'ftp://host', 'http://a:b@host', 'https://host/x', 'http://host?', 'http://host#frag',
        'http://:3000', 'http://host:65536'].map((value): [object, string] => [{ proxy: { upstream: value } }, 'proxy.upstream']),
    [{ workloadMode: 'decoy-host' }, 'proxy.upstream'],
    [{ service: { type: 'NodePort' } }, 'allowExternalServiceType'],
    [{ service: { type: 'LoadBalancer' } }, 'allowExternalServiceType'],
    [{ service: { type: 'ExternalName', allowExternalServiceType: true } }, 'service.type'],
    [{ ingress: { enabled: true } }, 'ingress.host'],
    [{ ingress: { enabled: true, host: ingress.host } }, 'ingress.tlsSecretName'],
    [{ alerts: { webhook: { enabled: true } } }, 'alerts.webhook.url'],
    [{ configJson: '{"mode":"trap"}' }, 'configJson'], [{ configJson: '{' }, 'configJson'],
    [{ configJson: '{"mode":"detect","canary":{"secret":"inline"}}' }, 'inline secrets'],
    [{ configJson: '{"mode":"detect","project\\u0053eed":"inline"}' }, 'inline secrets'],
    [{ configJson: '{"mode":"detect","AG_WEBHOOK_SECRET":"inline"}' }, 'inline secrets'],
    [{ ingress: { enabled: 'false' } }, 'booleans'],
    [{ networkPolicy: { ingressFrom: [] } }, 'networkPolicy.ingressFrom'],
    [{ proxy: { upstream, timeoutMs: -1 } }, 'proxy.timeoutMs'],
    [{ ...decoy, proxy: {}, decoyHost: { maxConnections: 4097 } }, 'maxConnections'],
    [{ ...decoy, proxy: {}, decoyHost: { maxTcpConnections: -1 } }, 'maxTcpConnections'],
    [{ trustedProxies: ['--init-secrets'] }, 'trustedProxies'],
    [{ ...decoy, proxy: {}, decoyHost: { registryKey: '../file' } }, 'registryKey'],
    [{ ...decoy, proxy: {}, decoyHost: { tcpBannerPort: 8443 } }, 'tcpBannerPort'],
    [{ ...decoy, proxy: {}, decoyHost: { callbackBase: 'http://bad' } }, 'callbackBase'],
    [{ proxy: { upstream, port: 65536 } }, 'HTTP port'],
];
it.each(invalid)('HT-2: rejects %j with a specific error', (changes, error) => {
    expect(() => renderHelm({ ...proxy, ...changes })).toThrow(error);
});

function documents(values: object) {
    const { manifests, notes } = renderHelm({ ...values });
    const docs = Object.values(manifests).map(text => parseYAML<Record<string, any>>(text));
    const byKind = Object.fromEntries(docs.map(doc => [doc.kind, doc]));
    expect(Object.keys(byKind)).toHaveLength(docs.length);
    return { byKind, notes };
}

const binding = (key: string) => ({ name: key, valueFrom: { secretKeyRef: { name: secret.existingSecret, key } } });
function restricted(values: object, alerts = false) {
    const { byKind, notes } = documents(values);
    const { Deployment, Service, NetworkPolicy, ConfigMap, Ingress } = byKind;
    const pod = Deployment!.spec.template.spec;
    const identity = { runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532 };
    expect(pod).toMatchObject({ automountServiceAccountToken: false, enableServiceLinks: false, hostNetwork: false,
        hostPID: false, hostIPC: false, securityContext: { ...identity, seccompProfile: { type: 'RuntimeDefault' } } });
    expect(pod.containers).toHaveLength(1);
    const container = pod.containers[0];
    expect(container.securityContext).toEqual({ ...identity, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true,
        privileged: false, capabilities: { drop: ['ALL'] } });
    expect(container.command).toEqual(['node', 'dist/cli/main.js']);
    expect(container.image).toBe('agent-guard-local:dev');
    expect(container.resources).toEqual({ requests: { cpu: '50m', memory: '64Mi' }, limits: { cpu: '500m', memory: '256Mi' } });
    expect(container.env).toEqual([binding('AG_CANARY_SECRET'), binding('AG_PROJECT_SEED'), ...(alerts ?
        [{ name: 'AG_ALERT_WEBHOOK_URL', value: webhook.url }, binding('AG_WEBHOOK_SECRET')] : [])]);
    for (const mount of container.volumeMounts ?? []) expect(mount.readOnly).toBe(true);
    for (const volume of pod.volumes ?? []) expect(Object.keys(volume).sort()).toEqual(['configMap', 'name']);
    const selector = Deployment!.spec.selector.matchLabels;
    expect(Deployment!.spec.template.metadata.labels).toMatchObject(selector);
    expect(Service!.spec.selector).toEqual(selector);
    expect(NetworkPolicy!.spec.podSelector.matchLabels).toEqual(selector);
    expect(NetworkPolicy!.spec.policyTypes).toEqual(['Ingress', 'Egress']);
    expect(Service!.spec.type).toBe('ClusterIP');
    expect(notes).toContain('kubectl port-forward svc/demo-agent-guard --address 127.0.0.1');
    expect(notes).not.toContain(secret.existingSecret);
    const args: string[] = container.args;
    for (const flag of ['--allow-local-dev', '--init-secrets', '--mode']) expect(args).not.toContain(flag);
    return { pod, container, args, notes, Deployment: Deployment!, Service: Service!, NetworkPolicy: NetworkPolicy!, ConfigMap, Ingress };
}

it('HT-3: parses the actual proxy argv and verifies opt-in TLS, config, egress and webhook', () => {
    const base = restricted(proxy);
    expect(base.pod.volumes).toBeUndefined();
    expect(base.container.volumeMounts).toBeUndefined();
    expect(base.NetworkPolicy.spec.egress).toEqual([]);
    expect(base.ConfigMap).toBeUndefined();
    expect(base.Ingress).toBeUndefined();
    expect(base.args).toEqual(['proxy', '--listen', '0.0.0.0:8080', '--allow-public-bind', '--upstream', upstream]);
    const { Deployment, Service, NetworkPolicy, ConfigMap, Ingress, container, args } = restricted(fullProxy, true);
    expect(Deployment.spec.replicas).toBe(2);
    expect(args[0]).toBe('proxy');
    expect(proxyOptions(args.slice(1), () => {})).toEqual({ host: '0.0.0.0', port: 8080, initSecrets: false,
        upstream, trusted: trustedProxies, timeoutMs: 5000, configPath });
    expect(Service.spec.ports).toEqual([{ name: 'http', port: 8080, targetPort: 'http' }]);
    expect(NetworkPolicy.spec.egress).toEqual([...networkPolicy.upstreamEgress, ...networkPolicy.alertEgress]);
    expect(JSON.parse(ConfigMap!.data['agent-guard.config.json'])).toEqual(entryConfig());
    expect(container.volumeMounts).toEqual([{ name: 'config', mountPath: configPath, subPath: 'agent-guard.config.json', readOnly: true }]);
    expect(Ingress!.spec.tls).toEqual([{ hosts: [ingress.host], secretName: ingress.tlsSecretName }]);
    expect(Ingress!.spec.rules[0].host).toBe(ingress.host);
    expect(Ingress!.spec.rules[0].http.paths[0].backend.service).toEqual({ name: Service.metadata.name, port: { name: 'http' } });
    for (const type of ['NodePort', 'LoadBalancer']) {
        const { byKind } = documents({ ...proxy, service: { type, allowExternalServiceType: true }, networkPolicy: { enabled: false } });
        expect(byKind.Service!.spec.type).toBe(type);
        expect(byKind.NetworkPolicy).toBeUndefined();
    }
});

it('HT-4: isolated decoy-host argv fits the CLI, mounts are read-only and egress excludes all upstream rules', () => {
    const { args, pod, container, Service, NetworkPolicy, notes } = restricted(fullDecoy);
    expect(args.slice(0, 5)).toEqual(['decoy-host', '--listen', '0.0.0.0:8443', '--allow-public-bind', '--require-readonly-cwd']);
    expect(args).not.toContain('--upstream');
    const string = { type: 'string' } as const, boolean = { type: 'boolean' } as const;
    const options = { listen: string, 'allow-public-bind': boolean, 'require-readonly-cwd': boolean, persona: boolean,
        layers: boolean, 'max-connections': string, 'callback-base': string, registry: string, 'tcp-banner': string,
        'max-tcp-connections': string, 'trusted-proxy': { ...string, multiple: true }, config: string } as const;
    for (const name of Object.keys(options)) expect(DECOY_HOST_USAGE.split('\n')[1]).toContain('--' + name);
    const registry = '/etc/agent-guard-registry/agent-guard.canaries.json';
    expect(parseArgs({ args: args.slice(1), options, strict: true }).values).toEqual({ listen: '0.0.0.0:8443',
        'allow-public-bind': true, 'require-readonly-cwd': true, persona: true, layers: true, 'max-connections': '128',
        'callback-base': fullDecoy.decoyHost.callbackBase, registry, 'tcp-banner': '0.0.0.0:2222', 'max-tcp-connections': '64',
        'trusted-proxy': trustedProxies, config: configPath });
    expect(pod).toMatchObject({ nodeSelector: fullDecoy.nodeSelector, tolerations: fullDecoy.tolerations, affinity: fullDecoy.affinity });
    expect(pod.volumes).toContainEqual({ name: 'registry', configMap: { name: 'registry' } });
    expect(container.volumeMounts).toContainEqual({ name: 'registry', mountPath: registry, subPath: 'agent-guard.canaries.json', readOnly: true });
    expect(Service.spec.ports).toEqual([{ name: 'http', port: 8443, targetPort: 'http' }, { name: 'banner', port: 2222, targetPort: 'banner' }]);
    expect(NetworkPolicy.spec.egress).toEqual([]);
    expect(NetworkPolicy.spec.ingress[0].ports).toEqual([{ protocol: 'TCP', port: 'http' }, { protocol: 'TCP', port: 'banner' }]);
    expect(notes).toContain('selfcheck');
    const minimal = restricted({ ...decoy, decoyHost: { persona: false, layers: false }, networkPolicy });
    expect(minimal.args).toEqual([...args.slice(0, 5), '--max-connections', '128']);
    expect(minimal.NetworkPolicy.spec.egress).toEqual(networkPolicy.alertEgress);
    expect(minimal.Service.spec.ports).toHaveLength(1);
});

it('HT-5: verifies operator guidance, relative links and anchors, and the npm boundary', () => {
    const readme = readChart('README.md');
    for (const text of ['docker build', 'secret.existingSecret', 'AG_PROJECT_SEED', 'AG_CANARY_SECRET', 'TLS Ingress',
        'noindex', 'crawler exemptions', 'no-store', 'CNI', 'default route', 'selfcheck', 'egress_route_present',
        '/proc/net/route', '192.0.2.1:9', 'no official chart or image']) expect(readme).toContain(text);
    for (const [, link] of readme.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
        if (/^[a-z]+:/i.test(link!)) continue;
        const [path, anchor] = decodeURIComponent(link!).split('#');
        const file = resolve(chart, path || 'README.md');
        expect(existsSync(file), link).toBe(true);
        if (anchor) {
            const headings = [...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gm)]
                .map(m => m[1]!.toLowerCase().replace(/[^\p{L}\p{N}_\s-]/gu, '').replace(/\s/g, '-'));
            expect(headings, link).toContain(anchor);
        }
    }
    const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(manifest.files).toEqual(['dist', 'schema', 'README.md', 'CHANGELOG.md', 'LICENSE', 'NOTICE']);
    expect(manifest.dependencies ?? {}).toEqual({});
    const packed = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8', timeout: 30000 });
    expect(packed.status, packed.stderr).toBe(0);
    const paths = JSON.parse(packed.stdout)[0].files.map((item: { path: string }) => item.path);
    expect(paths).toContain('package.json');
    expect(paths.filter((path: string) => path.startsWith('deploy/'))).toEqual([]);
}, 35000);

it('HT-6: helm lint and helm template agree with the local renderer for both modes', context => {
    const probe = spawnSync('helm', ['version', '--short'], { encoding: 'utf8' });
    if ((probe.error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        context.skip('HT-6 unavailable: helm binary is not installed');
        return;
    }
    expect(probe.status, probe.stderr).toBe(0);
    for (const [changes, error] of invalid) {
        const result = spawnSync('helm', ['template', 'demo', chart, '-f', '-'], {
            input: stringifyYAML({ ...proxy, ...changes }), encoding: 'utf8', timeout: 10000,
        });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(error);
    }
    for (const values of [proxy, fullProxy, decoy, fullDecoy]) {
        const input = stringifyYAML(values);
        for (const command of [['lint'], ['template', 'demo']]) {
            const result = spawnSync('helm', [...command, chart, '-f', '-'], { input, encoding: 'utf8', timeout: 10000 });
            expect(result.status, result.stderr + result.stdout).toBe(0);
            if (command[0] === 'template') {
                const actual = result.stdout.split(/^---\s*$/m).filter(s => s.trim()).map(s => parseYAML<{ kind: string }>(s));
                expect(Object.fromEntries(actual.map(doc => [doc.kind, doc]))).toEqual(documents(values).byKind);
            }
        }
    }
}, 35000);
