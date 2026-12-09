# Isolated decoy host (v0.7a, unreleased)

`agent-guard decoy-host` runs a standalone Node HTTP listener, separate from the production application and its data. A honeyfile on the business host can point to this listener. A replay of its inert credential identifies the file placement, and an explicitly configured alert adapter can deliver the observation. The host has no upstream, sessions or real tools. D2 returns 401 or 403 and D5 rejects POST with 401. Issue #9 fake success remains pending separate approval. The repository supplies a program and local source templates. Operators manage deployment. [Deployment template](../deploy/decoy-host/README.md)

## Startup and isolation

Run the following in the target network namespace under the runtime account. Repeat `--forbid-writable` for each sensitive path. Every server start repeats the check before listening.

```sh
agent-guard decoy-host selfcheck --require-readonly-cwd --forbid-writable /srv/business --json
```

- **Identity and files.** A zero real or effective UID fails on POSIX. Each forbidden path must be absent or unwritable. A symbolic link in the path also fails, including a dangling link. On macOS the root-owned system aliases for `/tmp`, `/var` and `/etc` are accepted. The container requires an unwritable working directory.
- **Routing.** On Linux, selfcheck reads the UP default route in `/proc/net/route` and checks `/proc/net/ipv6_route` for a default route on any interface except `lo`. It also opens a UDP socket, calls `connect(9, '192.0.2.1')` and immediately closes it. This asks the kernel to select a route. There is no datagram, DNS lookup, TCP connection or HTTP request. A default route or successful lookup fails the check. An unexpected socket error also fails. A passing result describes the checked routes at that moment. The operator controls namespace routes and firewall policy throughout the process lifetime.
- **Development.** Only `127.0.0.1` and `::1` (written `[::1]:8443`) qualify for `--allow-local-dev`. The bypass emits a stderr warning and sets `egressBypassedForLoopbackDev` in the result when a route is present. Either a non-loopback listener or `--allow-public-bind` makes that flag combination fail. These rules cover the optional TCP listener too.
- **Results.** Exit 0 indicates a pass, 1 an isolation failure, and 2 a CLI usage error. JSON includes `ok`, `failures` with check names and reason codes, and the bypass marker. Failures can include `running_as_root`, `egress_route_present`, `public_bind_with_egress`, `writable_forbidden_path` and `writable_cwd`.

## Connect a seed placement to the host

For a local exercise, build the CLI and use a non-root account. The commands below use `agent-guard` for the built `node dist/cli/main.js` entry point. Use fresh private directories. On separate machines, provision the same dedicated `AG_CANARY_SECRET` and `AG_PROJECT_SEED` on both sides, transfer the registry snapshot privately, and use the reachable TLS gateway origin for both callback bases. The decoy never needs a mount of the business host.

**On the seed side**, with both bindings already set in the environment, write the node-profile honeyfiles and keep the registry, seed and manifest outside the target directory.

```sh
umask 077
mkdir -p ./private
printf '%s\n' "$AG_PROJECT_SEED" > ./private/project-seed
agent-guard seed --profile node --dir ./honeyfiles --seed-file ./private/project-seed \
  --env staging --persona --callback-base http://127.0.0.1:8443 \
  --registry ./private/registry.json --manifest ./private/manifest.json --write
```

**On the decoy side**, save the following as `entry.json`. The CLI expands environment references when it reads the file. Use a matching environment label for callback signatures. The `--registry` argument below replaces the empty inline registry.

```json
{
  "project": "archive",
  "env": "staging",
  "mode": "detect",
  "projectSeed": "${AG_PROJECT_SEED}",
  "canary": {
    "secret": "${AG_CANARY_SECRET}",
    "registry": { "version": 1, "prefix": "AG-CANARY-", "canaries": [] }
  }
}
```

```sh
agent-guard decoy-host --listen 127.0.0.1:8443 --allow-local-dev \
  --config ./entry.json --registry ./private/registry.json \
  --callback-base http://127.0.0.1:8443 --persona --layers
```

For an isolated instance, omit `--allow-local-dev`. Private `--init-secrets` initialization is also available for a missing entry configuration. It creates a 0600 `.env` once. Supply those bindings on subsequent launches. Use `--trusted-proxy <cidr>` only for operator-controlled ingress peers.

**Observe the two hosts.** On the business host, optional Linux `watch` processing of operator-supplied auditd or inotify access logs emits `honeyfile_read`. In the local exercise, read `SERVICE_ENDPOINT` and `ACCESS_TOKEN` as data from the generated file. Send the token to the loopback decoy.

```sh
endpoint=$(sed -n 's/^SERVICE_ENDPOINT=//p' ./honeyfiles/.env.backup)
token=$(sed -n 's/^ACCESS_TOKEN=//p' ./honeyfiles/.env.backup)
curl -i -H "Authorization: Bearer $token" "$endpoint/"
unset token
```

The root path returns 404. Its `canary_replay` event records `honeyfile:node:.env.backup` and the shared `persona.id`. Headers, query values, URL paths and bounded request bodies are scanned. Explicit `canaryScan.bodyPaths` overrides the default `['/*']`. To observe `canary_callback`, fetch the signed `CALLBACK_URL` from the decoy's `/.env` response with GET or HEAD. A valid signature gets 204. The unsigned service endpoint alone is a replay destination. A matching placement links file-read and replay evidence across hosts. Node incident timelines are instance-local. [Seed and watch guide](seed.md) · [Incident timelines](incident-response.md)

The default log is local JSONL. For signed delivery set `AG_ALERT_WEBHOOK_URL` and `AG_WEBHOOK_SECRET` to an operator-controlled receiver reachable on the isolated subnet. Programmatic callers can supply `alerts.adapters`. The host forces UA-only crawler bypass, permits static Web Bot Auth keys, and rejects key fetching, trap mode and response hooks.

## Listeners and limits

| Surface | Default or limit | Behavior |
| --- | --- | --- |
| HTTP | `127.0.0.1:8443`, 128 connections (1–4096) | Extra sockets close immediately. Header, request and keep-alive timeouts are 5 s, 10 s and 2 s. |
| Request body | 16,384 bytes | An oversized body gets 413 and connection close, including chunked transfers. |
| TCP banner | Disabled, 64 connections when enabled (1–1024) | `--tcp-banner <ip:port>` writes one fixed `220 maintenance.invalid Service unavailable` line. It inspects at most the first 256 bytes, then closes on first input, EOF or a 2 s deadline. |
| Shutdown | 5 s | Stops accepting connections, closes active sockets and bounds alert draining. |

Use `--max-connections` and `--max-tcp-connections` to change admission limits independently. TCP touches produce `probe` with `tcp_banner_touch`. A valid token in the inspected bytes also produces `canary_replay`. The banner implements no SSH or database protocol.

HTTP serves D1–D5, optional L2/L3 pages, `/robots.txt`, a three-tool read-only MCP metadata suite at `/mcp`, and minimal GraphQL introspection at `/graphql`. MCP decoy calls return `-32003 Permission denied`. The GraphQL decoy field returns `FORBIDDEN`. Unknown paths return 404. Responses carry `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`. None issues a cookie.

The Node root exports `runDecoyHostSelfcheck(options, deps?)` and `createDecoyHost({ config, ...options })`. Await host creation to obtain `url`, optional `tcpPort`, `selfcheck` and an idempotent asynchronous `close()`. Use port 0 for an ephemeral local test listener. [Selfcheck tests](../test/unit/decoy-host-selfcheck.test.ts) · [Loopback integration tests](../test/integration/decoy-host.test.ts)
