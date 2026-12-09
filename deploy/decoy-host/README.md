# Isolated decoy host

This repository supplies local source templates only. Operators build their own image, manage the TLS ingress, and decide where to deploy. The project does not publish an official image or deploy this service for operators.

From this directory, copy `.env.example` to a private, mode-0600 `.env`. Supply a dedicated canary signing secret and project seed. The webhook secret is used only with an explicitly configured alert destination. Build locally with `docker compose build`. The runtime contains the compiled program and package metadata. Business data, signing keys for production services and application mounts belong outside this host.

## Check isolation before listening

Run the same check used at startup in the target network namespace. The image entrypoint normally starts the listener, so override it for this command.

```sh
docker compose run --rm --entrypoint node decoy-host dist/cli/main.js decoy-host selfcheck --listen 0.0.0.0:8443 --allow-public-bind --require-readonly-cwd --json
```

Both process UIDs must be non-root. The working directory must be read-only. The internal network should provide a directly connected subnet and no default route to the internet. Selfcheck reads the Linux IPv4 and IPv6 route tables and connects a UDP socket to the numeric documentation address `192.0.2.1:9`, then closes it without sending data. A default route or successful kernel lookup fails the check. Correct the namespace or routes if the check fails. The loopback development bypass is incompatible with this template's public bind.

## Ingress and seed placement

Port 8443 carries plain HTTP inside the isolated network. Terminate TLS at an operator-managed gateway that can reach that subnet. On a native bridge this can be a host gateway with a route to the container, or the gateway can have its own interface on the isolated network. Keep IP forwarding and general outbound proxying disabled for the decoy. On Docker Desktop the bridge lives inside a VM. The [Docker 29.5.2 macOS test](../../docs/distribution.md) observed that an internal-only network did not publish the requested host loopback port. This template declares no host port. Verify ingress from the intended gateway before placing its URL in any honeyfile.

On the business host, use `agent-guard seed --callback-base <gateway-origin>` with the node profile, a private seed file, `--persona`, a registry, an environment label and `--write`. Provision the decoy separately with the same project seed, canary secret, environment and registry snapshot. The stock template starts with an empty registry and the local environment label. To restore exact file placements, stage the registry and entry configuration as private regular files in the operator's instance and pass `--registry`, `--config` and `--callback-base`. Keep the business filesystem off the decoy. The signed callback URL and a replay of the seeded token produce distinct events. [Complete configuration and replay example](../../docs/decoy-host.md)
