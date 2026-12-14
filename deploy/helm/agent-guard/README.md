# Local Helm chart for agent-guard

This v0.7b source template is unreleased and available only in git. We publish
no official chart or image and do not deploy or host workloads for operators.
Use Helm 3 and Kubernetes 1.25 or newer. Both modes are detect / alert-only.
Start with [values.yaml](values.yaml) and review [isolation](#decoy-host-isolation)
before selecting a workload.

## Build and inject bindings

From the repository root, build one image and make that exact tag available
on each selected node. The chart overrides the entrypoint of either image.

```sh
chart=deploy/helm/agent-guard
docker build -f deploy/Dockerfile -t agent-guard-local:dev .
# Alternative for the isolated host
docker build -f deploy/decoy-host/Dockerfile -t agent-guard-local:dev .
```

Use a unique image tag for each build to avoid stale cached images.
Set `image.repository` and `image.tag` accordingly. The chart rejects `latest`.
Provision a Kubernetes Secret in the workload namespace using your secret
manager. [secret.example.yaml](secret.example.yaml) shows the key names only.
Never apply the empty example. Supply independent, high-entropy
`AG_CANARY_SECRET` and `AG_PROJECT_SEED` values and set
`secret.existingSecret` to the Secret name. The Pod reads them through
`secretKeyRef`. Keep all credentials out of git, Helm values and CLI arguments.

To sign alerts, set `alerts.webhook.enabled` to true, provide a public,
credential-free HTTPS endpoint in `alerts.webhook.url` and add
`AG_WEBHOOK_SECRET` to the same Secret. Authorize only the required destination
and port in `networkPolicy.alertEgress`. Without an isolated route to the
receiver, leave webhooks disabled and collect logs outside the Pod.

## Proxy

These commands only check and render manifests locally.

```sh
helm lint "$chart" --set secret.existingSecret=guard-bindings --set proxy.upstream=http://catalog:3000
helm template demo "$chart" --set secret.existingSecret=guard-bindings --set proxy.upstream=http://catalog:3000
```

The proxy listens on HTTP port 8080. Use one fixed HTTP(S) origin without a
path, query, fragment or user information. Set `proxy.timeoutMs` if needed.
Only list trusted ingress CIDRs in `trustedProxies`.

The default NetworkPolicy admits peers in the same namespace on the declared
ports. Outbound traffic, including DNS, starts denied. In an ignored
`values.local.yaml`, add explicit rules under `networkPolicy.upstreamEgress`
for your backend and, when using names, the actual cluster resolver. For
example, this rule alone allows TCP to matching backend Pods in this namespace.

```yaml
networkPolicy:
  upstreamEgress:
    - to:
        - podSelector:
            matchLabels:
              app: catalog
      ports:
        - protocol: TCP
          port: 3000
```

Pass the file with `-f` when rendering. Check the actual CNI enforces
[NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)
and review every policy selecting the Pod. Their permissions are additive.
Avoid empty rules or peer lists that would allow unrestricted traffic.

## Decoy-host isolation

```sh
helm lint "$chart" --set secret.existingSecret=guard-bindings --set workloadMode=decoy-host
helm template isolated "$chart" --set secret.existingSecret=guard-bindings --set workloadMode=decoy-host --set decoyHost.tcpBannerPort=2222
```

Keep `proxy.upstream` empty. This mode serves HTTP on 8443 and an optional
TCP banner. It ignores upstream egress rules. The default `egress: []`
permits no outbound connections, even for DNS. Only explicit alert rules
are included. With typical CNI networking, iptables or eBPF can drop packets
while the Pod still has a default route (`0.0.0.0/0`) via its gateway.
The zero-packet startup `selfcheck` inspects `/proc/net/route` and IPv6 routes
and asks the kernel for a UDP route to `192.0.2.1:9` without sending data.
A retained default route causes `egress_route_present` and startup refusal.
The public bind on `0.0.0.0` precludes `--allow-local-dev`.

Provide a network namespace with **no default route** and no external route,
for example an isolated Multus bridge or macvlan attachment without a gateway.
Adding a second interface while retaining the primary default route will fail.
Use a dedicated node pool with `nodeSelector`, `tolerations` or `affinity` and
keep NetworkPolicy enforced. The operator must provide this isolation.
See the [decoy host guide](../../../docs/decoy-host.md).

## Optional files

Both modes use non-root UID/GID 65532 and a read-only root filesystem.
For a custom configuration, supply a complete JSON string via `configJson`
or `--set-file configJson=path/to/config.json`. Use `"mode":"detect"` and
literal environment references `${AG_PROJECT_SEED}` and `${AG_CANARY_SECRET}`
for `projectSeed` and `canary.secret`. ConfigMaps are public configuration.
Review all fields before rendering. For seeded replay, set
`decoyHost.existingRegistryConfigMap` and optionally `decoyHost.registryKey`
(default `agent-guard.canaries.json`). Both files use read-only `subPath`
mounts so the CLI sees regular files. Restart Pods after changing these
files or rotating Secret bindings.

## TLS Ingress

Service exposure defaults to ClusterIP. NodePort and LoadBalancer require
`service.allowExternalServiceType: true`. Ingress is off by default.
To terminate TLS at your controller, set `ingress.enabled`, `ingress.host`
and `ingress.tlsSecretName`, configure the controller to require HTTPS and
restrict `networkPolicy.ingressFrom` to its peers. Route only HTTP to the
backend. Preserve decoy responses, `X-Robots-Tag: noindex` and
`Cache-Control: no-store`. Leave crawler exemptions to the guard.
For a local check in the release namespace, use the loopback command from
NOTES and inspect the response headers. See [deployment notes](../../README.md).
