# agent-guard

An AI-agent honeypot middleware for Node and the edge.

[English](README.md) | [简体中文](docs/i18n/README.zh-CN.md) | [繁體中文](docs/i18n/README.zh-TW.md) | [日本語](docs/i18n/README.ja.md) | [한국어](docs/i18n/README.ko.md) | [Español](docs/i18n/README.es.md)

## Why

Attackers now use AI agents to probe servers, read configuration, and replay whatever keys they find. agent-guard plants isolated fake configs, keys, and endpoints — inert canaries that unlock nothing — on your HTTP/API surface and, optionally, in host honeyfiles. Replay provides a high-confidence signal; file-read alerts require operator-supplied Linux access logs. Alerts and timelines help you respond: rotate keys, tighten access, or take the host offline.

This is a last-line tripwire and early-warning / delay layer at the server. It is not a replacement for patching, a WAF, or least privilege. Default mode is detect-and-alert only. An optional, default-off trap mode can slow or rate-limit a confirmed client; it does not claim to block attacks.

**What ships today, and what does not.**

- **Today** the HTTP/API layer ships five isolated decoy routes, MCP and GraphQL decoys, and inert canary credentials (`AG-CANARY-…`). Zero runtime dependencies; adapters for Express, Node `http`, Hono, Fastify, and Koa on Node ≥20, plus Web / Edge adapters from v0.4b.
- **Host honeyfiles ship in this unreleased v0.5a tree**: `agent-guard seed` plans inert files by default; `--write` creates them at mode 0600 without overwriting existing files or following unsafe paths/symlinks. Optional `watch` is a Linux-only, read-only parser of operator-supplied auditd or `inotifywait -e access` logs. The guard cannot observe reads itself; log-source setup may need root, the parser does not. No outbound probing. See [seed and watch](docs/seed.md).
- **Response time window ships in this unreleased v0.5a tree**: incident timeline fields, optional bounded Node `log.file`, metrics, `incident list|show|ack`, and default-off escalation/reminders. Opt-in, default-off Node response hooks run operator scripts with fixed argv and a metadata-only environment; Web / Edge has no hooks. The guard itself does not rotate keys or change firewalls. See [incident response](docs/incident-response.md) and [log-only hook examples](docs/examples/hooks/README.md).
- **"Fake success" deception** remains a v0.6 proposal. The draft covers an opt-in simulation and its written safety assessment. [RFC for #9](docs/rfc-fake-success.md).
- **Burning the attacker's tokens** is **not yet demonstrated**. The experimental maze's byte ratio was 1:1 in simulation, below the 3:1 floor; the time-ratio numbers are a 25 ms/request model, not a measurement against real LLM agents. Do not enable the maze expecting token drain until that is measured. See [exhaust.md](docs/exhaust.md) and [trap-mode.md](docs/trap-mode.md).
- Canaries stay inert. The project never uses real credentials, never performs reverse prompt injection, and never probes outbound. It does not hack back.

**What it is / is not.** agent-guard detects, traps, and observes hostile or exploratory AI-agent traffic on your APIs. It does not hack back or attack anyone. See [What it is NOT](#what-it-is-not) for non-goals, opt-in features and experimental limits.

This is an open-source research project. v0.5a is shipped in this unreleased source tree, with no npm publication or version tag. Install from source or create a local tarball with `npm pack`. The working package name is `@imwyvern/agent-guard`. Apache-2.0, copyright 2026 Wesley Wang.

See the [security policy](SECURITY.md), [contributing guide](CONTRIBUTING.md), [positioning](docs/positioning.md), and [roadmap](docs/roadmap.md).

## Roadmap: where this is heading

The shipped items below are in the unreleased tree; the remaining items are planned:

- **Host honeyfiles (v0.5a)** — **shipped, unreleased**: inert `seed` files plus optional Linux access-log parsing with `watch`; host coverage depends on the operator's log source.
- **Fake-success environment** — the RFC and written safety assessment are drafted for #9. Runtime work awaits maintainer approval and the real-agent baseline. [Draft RFC](docs/rfc-fake-success.md).
- **Response time window (v0.5a)** — **shipped, unreleased**: timeline, dwell metrics, incident CLI, bounded file log, optional reminders and Node hooks to operator scripts.
- **Isolated decoy host (v0.7a)** — **implemented, unreleased**. The program and local isolation templates are available for operator deployment. D2/D5 retain their refusal responses.
- **Real-agent token-cost evaluation** — the v0.5d loopback harness is ready for local stub self-checks. Real LLM evaluation (#11) is pending budget approval. Token drain remains unproven. [Report template](docs/bench-agents-template.md).
- **Edge adapters (v0.4b)** — **shipped (unreleased)**: Web-standard core, Cloudflare Workers, Next.js middleware / Vercel Edge, Deno, Bun, and Hono-web.

The detailed plan is in [docs/roadmap.md](docs/roadmap.md). Scope and honest claims are in [docs/positioning.md](docs/positioning.md).

## Install and validate locally

Development tools are already installed in this workspace. Do not install additional dependencies here.

```sh
npm run build
npm run typecheck
npm run lint          # strict-compiler lint (tsc --noUnusedLocals --noUnusedParameters)
npm test
npm run test:coverage
npm run bench
npm pack --dry-run
```

For a separate local consumer, create a tarball with `npm pack` and install `./imwyvern-agent-guard-0.1.0.tgz`. The tarball contains only `dist/`, `schema/`, the readme/changelog, and legal notices. `private: true` prevents publishing.

## Zero-code entry points (unreleased)

v0.5b implements three local entry points with zero runtime dependencies. Build from source first; `npx @imwyvern/agent-guard` will work only after npm publication, which still requires separate approval.

```sh
node dist/cli/main.js proxy --upstream http://127.0.0.1:3000 --init-secrets
node dist/cli/main.js init --dir ./my-app
node dist/cli/main.js watch --log ./access.log --format combined
```

`proxy` is detect / alert-only, binds to `127.0.0.1:8080` by default, and fails open when inspection fails or exceeds its 50 ms computation budget. It streams larger bodies after a 16 KiB inspection window; upstream failures return 502, timeouts 504. Public binds require `--allow-public-bind`. D5 retains its intentional login delay outside the computation budget. `--init-secrets` creates a private 0600 `.env` beside a missing config without overwriting it or printing secrets.

`init` detects the framework and only prints a unified diff by default; `--write` creates config/setup files without overwriting files or modifying application source/hooks. For log mode, supply `AG_CANARY_SECRET` and `AG_PROJECT_SEED` through the environment or use `--config`. `watch --log` reads combined/common/JSON logs from EOF (`--from-start` reads history), reporting decoy hits and canary replay in paths/query strings. Logs usually omit headers and bodies, so Bearer/header/body replay is invisible; crawler UA claims stay unverified, with no DNS. Log mode never traps or blocks. See [entry-point configuration and limits](docs/distribution.md).

Docker / Compose and nginx / Caddy / Traefik snippets are available as **local source templates (unreleased)** with a non-root user, a read-only root filesystem, and detect / alert-only mode. Compose declares a `127.0.0.1:8080` mapping. Docker 29.5.2 on macOS failed to publish it with the internal-only network. [Local deployment and SBOM guide](deploy/README.md) · [DI-8f finding](docs/distribution.md).

The [local Helm chart](deploy/helm/agent-guard/README.md) (v0.7b, unreleased) is available only in git. Choose `proxy` or an isolated `decoy-host` without a default route. Both run as non-root with a read-only root filesystem, a ClusterIP Service and NetworkPolicy enabled by default. A public Helm / OCI chart repository and npm publication remain **planned** and require separate approval.

The [Workers template](deploy/workers/README.md) is implemented in `deploy/workers/` as a **local source template (v0.5c, unreleased)**, supplied only in git and excluded from the npm package. It is detect-only, lazily reuses one guard per isolate, and configures no alert destination or StateStore. This repository has not deployed or published a Worker or template artifact. Build from source for local `wrangler dev`; use local ignored `.dev.vars` for development and `wrangler secret put AG_CANARY_SECRET` / `wrangler secret put AG_PROJECT_SEED` for an operator-managed environment. Never put secret values in Wrangler `[vars]`.

## Persona and layered leaks (v0.6a, unreleased)

Persona, shared state and layered leaks are **implemented, unreleased**, **opt-in and default off**. `deception.persona: true` gives D1 / D3 / D4 the same deterministic fictional company, services, ports and versions from `projectSeed`; an already enabled maze shares them too. `seed --persona` opts honeyfiles into the same persona and is also default off. Canaries stay inert, and decoy and layer pages keep `noindex,nofollow,noarchive`. See [deception](docs/deception.md).

`deception.layers: true` adds hints from D3 to L2 / L3 with independent canaries. Layers are observational, not a gate: a direct L3 visit also alerts, without prior visits or a session. Related `decoy_hit` / `canary_replay` events add optional `persona.id` / `deception.layer` only when the corresponding option is enabled. With both options off, default decisions, decoy paths and decoy / seed response bytes remain identical to v0.5e; default mode remains `mode: 'detect'`. Enabling them does not enable trap or maze; verified crawlers and allowlists still bypass. See [layer paths, event fields and collision rules](docs/layered-leaks.md).

Fake success (#9) remains **planned, not shipped** and requires a written safety assessment and separate approval; D2/D5 still reject without cookies or sessions. Real-agent evaluation (#11) has **not yet run; budget pending**. There is no evidence that persona or layers have fooled AI or consumed attacker tokens.

## Isolated decoy host (v0.7a)

`agent-guard decoy-host` serves inert HTTP, MCP and GraphQL endpoints in a separate Node process. Run `decoy-host selfcheck` in its network namespace to check the UID, outbound routes and writable paths without sending a packet. Seeded credentials replayed here retain their file placement. [Operator guide](docs/decoy-host.md) · [`deploy/decoy-host/`](deploy/decoy-host/README.md)

## Web Bot Auth (v0.5c, unreleased)

The Web Bot Auth verifier is **implemented, unreleased**, and opt-in via `webBotAuth.enabled` (default `false`; disabled means no signature parsing). It follows `draft-ietf-webbotauth-httpsig-protocol-01` / RFC 9421, accepting both Dictionary `Signature-Agent` and the legacy bare-string form. Ed25519 support in WebCrypto is required; verification uses WebCrypto only, and unavailable algorithms grant no trust. Node and all Web adapters share this verification path; existing crawler policies still apply.

Static JWKS per trusted agent is the default: **no outbound fetch**. Optional `fetchKeys` requires an operator-provided `fetcher` and exact, case-insensitive `allowHosts` (no wildcards/subdomains). URLs must be HTTPS, with no credentials, fragment or non-default port; redirects are refused. Fetch timeout defaults to 2000 ms (maximum 5000); body size defaults to 64 KiB (maximum 256 KiB). The bounded cache holds 256 URLs, positive TTL up to 24 h and negative results for 30 s; an optional operator `StateStore` can share cached keys.

Only a valid signature whose `Signature-Agent` URL is listed in `trustedAgents` grants verified-agent trust and bypasses decoys, maze and every trap action. Untrusted, invalid, expired or unsupported signatures are treated exactly like unsigned requests for decisions; only observational `web_bot_auth` metadata may differ. Replace the public-key placeholder below with your trusted agent's Ed25519 public key:

```ts
import type { WebBotAuthOptions } from '@imwyvern/agent-guard/web';

const webBotAuth: WebBotAuthOptions = {
  enabled: true,
  trustedAgents: [{
    url: 'https://agent.example/jwks.json',
    keys: { keys: [{
      kty: 'OKP', crv: 'Ed25519', x: 'REPLACE_WITH_AGENT_PUBLIC_KEY_BASE64URL',
    }] },
  }],
};
// Replace x with the agent's public key; pass webBotAuth into createAgentGuard or createWebGuard.
```

`WebBotAuthVerifier` and the optional `acceptSignatureHeader({ label?, legacy? })` helper are exported from the root and `/web` entries. The helper returns an `Accept-Signature` value; it is never added automatically to any response. See [configuration, limits and replay boundaries](docs/edge.md#web-bot-auth-configuration).

## Express

```ts
import express from 'express';
import { createAgentGuard, consoleAdapter } from '@imwyvern/agent-guard';
import { agentGuard } from '@imwyvern/agent-guard/express';

const guard = createAgentGuard({
  project: 'local-catalog', env: 'demo', mode: 'detect',
  projectSeed: 'stable-project-seed',
  canary: {
    secret: process.env.AG_CANARY_SECRET!, // operator-supplied HMAC secret
    registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] },
  },
  alerts: { adapters: [consoleAdapter()] },
  lures: { robots: 'append' },
});
const app = express();
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(agentGuard(guard)); // body parsers must precede the guard
app.get('/', (_req, res) => res.send('<h1>Local catalog</h1>'));
app.use((_req, res) => res.status(404).send('Not Found\n'));
const server = app.listen(3000, '127.0.0.1');
// On shutdown: stop accepting requests, then await guard.close() to flush alerts.
```

When using a registry filename, prepare it with the CLI. An empty registry generates six canonical decoy canaries in memory. Persist registry placements with the CLI if tokens must remain stable across restarts. `projectSeed` controls harmless fake data; ordinary decoy canary IDs are cryptographically random. The separate honeyfile `seed` command derives new IDs deterministically from the operator seed, HMAC secret, environment and placement, and reuses matching registry entries.

## Native Node HTTP

```ts
import { createServer } from 'node:http';
import { agentGuardNode, wrap } from '@imwyvern/agent-guard/node';

// Reuse the guard configured above.
const middleware = agentGuardNode(guard);
const server = createServer((req, res) => {
  // If this host parses a body, attach the bounded parsed value as req.body
  // before calling middleware. The guard never consumes the request stream.
  middleware(req, res, () => {
    res.statusCode = 404;
    res.end('Not Found\n');
  });
});
// Equivalent for a host that already provides req.body:
const listener = wrap(guard, (_req, res) => res.end('Hello'));
```

`inspect(AGRequest)` returns `{ action: 'pass', events }` or `{ action: 'respond', response, events }`. Direct users handle the core's plain `404` themselves. Adapters delegate verified crawlers to the host so its native missing-route response is preserved. Reserve decoy paths: disable or override any decoy that collides with a real route.

Opt-in robots/HTML/llms transformations buffer at most 1 MiB on selected paths; ordinary streams pass through. Install before compression. Transformations apply only to successful, uncompressed responses. Only the login HTML comment changes a real HTML page, when explicitly enabled.

## Hono (Node runtime)

The v0.2 Hono adapter is available as `@imwyvern/agent-guard/hono`, with an optional `hono` peer. It requires Node ≥20: its Node core uses `node:crypto` and Node DNS. For Workers/Bun/Deno, use `@imwyvern/agent-guard/hono-web` with `createWebGuard` from `@imwyvern/agent-guard/web` (v0.4b, unreleased).

```ts
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { agentGuard } from '@imwyvern/agent-guard/hono';

// Reuse the guard configured in the Express example.
const app = new Hono();
app.use('*', agentGuard(guard));
app.post('/login', async c => c.json(await c.req.json()));
app.get('/', c => c.text('Local catalog'));
app.notFound(c => c.text('Not Found\n', 404));
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 3000 });
```

Install Hono and your Node server integration in the consuming app. This repository installs both only as dev dependencies; the adapter adds no runtime dependencies. `agentGuard` accepts a guard or config, scans eligible bodies from a cloned request up to the configured body cap (default 16 KiB), and leaves the original body available to downstream handlers. JSON and form bodies are supported; malformed/truncated input is scanned as bounded text. The host remains responsible for wire-size limits and body-read deadlines. `@hono/node-server` supplies the socket IP; forwarded headers require an explicit trusted `clientIp` callback.

In default `mode: 'detect'`, detection remains alert-only: canary replay continues to the host, decoys have noindex/no-store headers, and verified crawlers reach the host's native missing-route handler. Opt-in robots/HTML/llms transforms preserve the existing 1 MiB buffer limit. Run `npm run demo:hono` (`PORT` and `AGENT_GUARD=off` work as in the other catalog demos). Hono runs the same shared acceptance suite as Express and Node.

## Fastify and Koa (Node runtime)

v0.3a (unreleased) adds `agentGuard` at `@imwyvern/agent-guard/fastify` and `@imwyvern/agent-guard/koa`, accepting the same guard or config. Register the Fastify plugin with `await app.register(agentGuard(guard))` before routes; inspection runs in `preHandler` after body parsing. Use `app.use(agentGuard(guard))` in Koa after your bounded body parser. Neither adapter consumes the request stream. Both preserve native crawler 404s, alert-only replay in detect mode, and opt-in lure transforms; frameworks are optional peers and the core adds no runtime dependencies. See the [Fastify demo](examples/fastify-demo/server.ts), [Koa demo](examples/koa-demo/server.ts), and [adapter guide](docs/community.md).

## Edge / Web runtimes

v0.4b is implemented in this **unreleased tree**, with zero runtime dependencies. Install from git/source or a local `npm pack` tarball; this package is not published to npm. Web entries use WebCrypto and structural host types; the adapters do not import `next` or `hono`.

`createWebGuard(config)` returns a Web guard; `await guard.handle(request, ctx?)` yields `Response` when intercepted or `null` to continue to the host.

| Runtime | Import suffix after `@imwyvern/agent-guard` | Client IP |
| --- | --- | --- |
| Web-standard host | `/web` (`createWebGuard`) | Host `ctx.clientIp`, or explicit `ipHeader`; otherwise `unknown` |
| Cloudflare Workers | `/workers` (`fromEnv`, `withAgentGuard`) | `fromEnv` defaults to `CF-Connecting-IP` |
| Next.js middleware / Vercel Edge | `/next` (`agentGuardMiddleware`) | Operator must set `ipHeader` |
| Deno | `/deno` (`denoHandler`) | `remoteAddr.hostname` |
| Bun | `/bun` (`bunHandler`) | `server.requestIP(request)` |
| Hono on edge | `/hono-web` (`honoWeb`) + `/web` | Explicit `ipHeader` on the Web guard |
| Hono on Node ≥20 | `/hono` (`agentGuard`) + root Node core | Socket IP; trusted `clientIp` override |

The following applies to `/web` and all five Web adapters above, including Hono on Bun/Deno. `/hono` retains the Node core (`node:crypto` / Node DNS).

| Feature | Web core / Workers / Next / Deno / Bun / Hono-web | Hono on Node (`/hono`) |
| --- | --- | --- |
| Stateless features | Decoy routes, canary generation/replay detection, HMAC-stateless maze **nodes**, fetch alerts, Prometheus (single isolate view) | Available; metrics are per process |
| Incident correlation, rateLimit, block, timing scores, maze session admission | Need `StateStore`; no store → automatically off, one console warning per guard. `memoryStore()` is per isolate, never global | Bounded process-local state |
| Crawler policy | Default `ua-bypass`: claimed Googlebot/Bingbot and other recognized search crawlers never enter trap/maze/block; `crawler.verified: false`. `custom` verifier allowed. No DNS / no DoH | Node DNS verification, or configured policy |
| `trap.delay` | Default-off; discouraged on edge because of wall-time billing; capped at 3000 ms when explicitly enabled | Default-off, opt-in |
| Forwarded headers | Unconfigured headers are untrusted; explicitly configured `x-forwarded-for` uses the rightmost nonempty hop, requiring a trusted proxy | Explicit trusted `clientIp` callback |
| SMTP | Unavailable; use webhook / Slack / Telegram / Feishu via fetch | Node-only SMTP available |

Trap remains default-off everywhere. Signed maze nodes do not grant session admission without a store; the maze remains experimental (simulation byte ratio 1:1). Durable/persistent stores are operator-provided. See [the Edge operator guide](docs/edge.md) for StateStore examples, the full degradation table, and troubleshooting. The configuration and alert examples later in this README describe the Node API.

**Workers** — supply `AG_CANARY_SECRET` and `AG_PROJECT_SEED` through environment bindings; `fromEnv(env)` rejects missing/empty values and has no default secret. This minimal example has no StateStore.

```ts
import { fromEnv, withAgentGuard } from '@imwyvern/agent-guard/workers';
import type { WebContext, WebGuard } from '@imwyvern/agent-guard/web';

let guard: WebGuard | undefined;
export default {
  fetch(request: Request, env: Record<string, unknown>, ctx: WebContext) {
    // Bind AG_CANARY_SECRET and AG_PROJECT_SEED in the host environment.
    guard ??= fromEnv(env);
    return withAgentGuard(guard, {
      fetch: () => new Response('Hello'),
    }).fetch(request, env, ctx);
  },
};
```

**Next.js / Vercel Edge** — `middleware.ts`; configure a header your trusted ingress overwrites. The adapter returns `Response` on interception and `undefined` to continue, without importing `next`.

```ts
import { createWebGuard } from '@imwyvern/agent-guard/web';
import { agentGuardMiddleware } from '@imwyvern/agent-guard/next';

const secret = process.env.AG_CANARY_SECRET;
const projectSeed = process.env.AG_PROJECT_SEED;
if (!secret || !projectSeed) throw new Error('Set AG_CANARY_SECRET and AG_PROJECT_SEED');
const guard = createWebGuard({
  project: 'catalog', env: 'production', mode: 'detect', projectSeed,
  ipHeader: 'x-real-ip', // Only trust a header overwritten by your ingress.
  canary: { secret, registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } },
});
export const middleware = agentGuardMiddleware(guard);
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|assets/).*)'],
};
```

**Deno** — use a local consumer installation of the tarball with Deno 2's `nodeModulesDir: "manual"`; allow environment access for these two bindings and network access for the server.

```ts
import { createWebGuard } from '@imwyvern/agent-guard/web';
import { denoHandler } from '@imwyvern/agent-guard/deno';

const secret = Deno.env.get('AG_CANARY_SECRET');
const projectSeed = Deno.env.get('AG_PROJECT_SEED');
if (!secret || !projectSeed) throw new Error('Set AG_CANARY_SECRET and AG_PROJECT_SEED');
const guard = createWebGuard({
  project: 'catalog', env: 'production', mode: 'detect', projectSeed,
  canary: { secret, registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } },
});
Deno.serve(denoHandler(guard, () => new Response('Hello')));
```

**Bun** — the adapter takes the connection IP from the server.

```ts
import { createWebGuard } from '@imwyvern/agent-guard/web';
import { bunHandler } from '@imwyvern/agent-guard/bun';

const secret = Bun.env.AG_CANARY_SECRET;
const projectSeed = Bun.env.AG_PROJECT_SEED;
if (!secret || !projectSeed) throw new Error('Set AG_CANARY_SECRET and AG_PROJECT_SEED');
const guard = createWebGuard({
  project: 'catalog', env: 'production', mode: 'detect', projectSeed,
  canary: { secret, registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } },
});
Bun.serve({ fetch: bunHandler(guard, () => new Response('Hello')) });
```

**Hono on edge** — this Workers example uses the same required bindings. For Bun/Deno, create the Web guard with `createWebGuard` and configure a trusted `ipHeader` for that host. Install Hono in the consuming application.

```ts
import { Hono } from 'hono';
import { fromEnv } from '@imwyvern/agent-guard/workers';
import { honoWeb } from '@imwyvern/agent-guard/hono-web';
import type { WebGuard } from '@imwyvern/agent-guard/web';

let guard: WebGuard | undefined;
const app = new Hono<{ Bindings: Record<string, unknown> }>();
app.use('*', (c, next) => honoWeb(guard ??= fromEnv(c.env))(c, next));
app.get('/', c => c.text('Hello'));
export default app;
```

## MCP / LLM tool endpoint decoy

In v0.5e (unreleased), Node and Web hosts can mount `mcpDecoys()` to serve Streamable HTTP JSON-RPC 2.0. The suite lists real tools alongside three preset decoys and inspects each valid call once. Use `agent-guard report --format cef events.jsonl` for CEF lines or `--format stix` for a STIX 2.1 bundle. Both entry points export `formatCef`, `toStixBundle`, and the zero-dependency `otelEventRecorder` for recording events on an active span.

The unreleased v0.5f CLI accepts `report --format markdown|cef|stix|syslog`. Select `syslog` for one RFC 5424 record per event. Node's `syslogAdapter` sends records over TLS, TCP or UDP. Web/Edge `applyLures` supports the same optional response additions as Node, including the IETF AIPREF `Content-Usage` preference header. The guides show how to place an inert build comment with `spaBundleComment` and select documentation pages for lures. [SPA and auth API](docs/scenarios/spa-auth.md) · [Docs site](docs/scenarios/docs-site.md)

```sh
npm run demo:mcp
curl -s http://127.0.0.1:3000/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -s http://127.0.0.1:3000/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"export_customer_records","arguments":{}}}'
```

The local Node HTTP example implements minimal JSON-RPC `initialize`, `tools/list` and `tools/call` at `POST /mcp`. `echo` and `get_time` are harmless real tools. Calling the listed `export_customer_records` decoy emits `decoy_hit` with `decoy.id: "MCP"` through the normal alert pipeline and returns a JSON-RPC permission error. It executes no business operation and returns no records, secrets or canaries. Real tool calls remain alert-only, including normal inert canary replay detection in tool arguments.

The root exports `mcpDecoyTools`, `inspectMcpRequest(guard, request, toolName?)` and `lintMcpDecoyDescription`. Call the helper once after bounded parsing, passing a tool name only for `tools/call`; handle `crawler_bypass` as the host's native 404. The example applies this to discovery too, so verified crawlers never see decoy tools. All MCP JSON responses are noindex/no-store. Built-in descriptions are neutral data, with tests rejecting imperative language, URLs and hidden characters. This example is a limited HTTP scenario, without full MCP Streamable HTTP, sessions or SSE support. See [MCP scenario and safety rules（中文）](docs/scenarios/mcp.md) for OWASP MCP01/MCP08 threat mapping, schema details and integration boundaries.

## GraphQL and API-only scenarios

v0.3a exports `graphqlDecoys()` and `inspectGraphqlRequest(guard, request)`. Add the returned field/type metadata to your host schema so introspection lists `internalAdminUsers`, then inspect once after bounded body parsing and before execution. A selected decoy emits `decoy_hit` with `decoy.id: "GQL"` and returns a standard GraphQL `FORBIDDEN` error with noindex/no-store; no real resolver executes for that request. Give the decoy its own inert error resolver too. Real queries pass through; malformed or excessive queries go to the host validator. Verified crawlers reach the host's native 404. See the [GraphQL demo](examples/graphql-demo/server.ts) and run `npm run demo:graphql`.

For APIs without HTML, see the [API-only guide](docs/scenarios/api-only.md): inert canaries in OpenAPI `example`, decoy error `docs_url`, and isolated `/.well-known/` files, with boundaries for SDKs and documentation clients.

## Configuration

Every public field has defaults documented in [src/types.ts](src/types.ts). Required fields: `project`, `env`, `mode: 'detect'`, `projectSeed`, and `canary.secret`/`canary.registry`.

| Option | Default / behavior |
| --- | --- |
| `canary.prefix` | `AG-CANARY-`; pattern `^[A-Z][A-Z0-9]{1,15}-CANARY-$` |
| `canary.registry` | Required version-1 object or JSON path; no secret is stored in it |
| `incident.windowMs` | 900000; fixed 15-minute correlation window, 0 disables; metadata only |
| `decoys.enabled` | D1–D5; `/.env` aliases, admin subtree, ops notes, OpenAPI, fake login |
| `decoys.basePath` | `/api/internal` |
| `decoys.paths` / `siteName` | Optional path overrides / `.invalid` email domain |
| `lures.robots` | `manual`; `append` preserves the host robots response, `off` disables integration |
| `lures.htmlComment` | `false`; `{ paths: ['/login'] }` opts in; ≤120 bytes/page |
| `lures.llmsTxt` | `false`; appends a reference only to an existing successful response |
| `lures.contentUsage` | Off by default. A dictionary such as `{ 'train-ai': 'n' }` adds a preference to passed responses and preserves an existing header. |
| `canaryScan.headers` / `query` | Both `true`; paths always scanned |
| `canaryScan.bodyPaths` / `maxBodyBytes` | `['/login', '/api/auth/*']` / 16384; D5 always scanned |
| `crawler.verify` / `timeoutMs` / `failOpen` | `true` / 300 / `true` |
| `crawler.resolver` | Node DNS; inject `{ reverse, resolve }` for offline use |
| `crawler.extraSuffixes` / `ipRangesFile` | Optional crawler-family suffixes / offline JSON `{ google: ['CIDR'] }` |
| `allowlist` | Optional exact `ips`, IPv4/IPv6 `cidrs`, `uaPatterns`, exact `headerToken` |
| `alerts.adapters` | No default destinations; webhook, console, Slack, Telegram, Feishu and SMTP/email adapters available |
| `alerts.minSeverity` | `info` for decoy/replay; explicit value also enables probe/discovery escalation |
| `alerts.dedupeWindowSec` | 600; same event + placement/ID + client key |
| `alerts.ratePerMinute` | 30 per channel; suppressed counts carried in the next alert summary |
| `alerts.redactIp` | `true`; coarse IPv4/IPv6 networks in alerts |
| `log.sink` / `level` / `keepIp` | stdout JSONL / `info` / `true` |
| `log.file` / `maxBytes` | Node-only, opt-in sanitized JSONL, mode 0600; default 10 MiB, truncates before an append exceeding the bound |
| `escalation` | Node-only, default off; reminders default to 300000 ms after first successful alert, at most 2 per incident |
| `hooks` | Node-only, unset/empty by default; fixed argv, no shell, fresh metadata environment, timeout and rate/concurrency caps |
| `clientIp` | Socket IP; override only after validating a trusted proxy |
| `onEvent` | Optional observer; observer/sink failures are isolated |

`guard.robotsLines()` supports manual robots integration. `guard.htmlCommentFor(path)` returns the opt-in comment or null. `guard.metrics()` returns request/event/delivery counts and bounded recent inspect timing quantiles. Timing scores are bounded per-instance observations; detection scores may qualify opt-in trap gates. Client state: 50k entries, 30-minute idle TTL; crawler cache: 10k, positive 24h / negative 1h. No forwarded header is trusted automatically.

In detect mode, D5 always denies login with a deterministic 300–600ms delay. All decoys are `noindex`, `no-store`, ≤8KiB, use `.invalid` fake hostnames by default (an explicitly configured self-hosted callback URL is the exception), and never create cookies, authenticate, or call business services. Declared AI crawler decoy hits have `info` severity. In detect mode, search crawler DNS checks occur on decoy routes; opted-in trap and callback handling extend verification to preserve crawler immunity. Errors/timeouts fail open to a native 404.

## Incident correlation and canary propagation

v0.3a attaches optional `incident` metadata to existing events for the same `client_key`: `id`, ordered `sequence` (for example `robots → D1 → D2`), `first_seen`, `last_seen`, and `confidence`. `incident.windowMs` defaults to 900000 (15 minutes from the first observation); 0 disables correlation. State uses a 50k-client LRU and retains the latest 32 observations. Repeated isolated hits have low confidence; distinct decoys or discovery plus a decoy raise it to medium; `canary_replay` raises it to high. Confidence never falls within the window. Robots visits are internal markers and add no new event type. Shared networks can merge clients; correlation does not raise severity. In default detect mode it preserves HTTP responses and decoy decisions; opt-in v0.4a trap can use high confidence as a gate. Verified crawlers and allowlists remain immune. See [trap mode](docs/trap-mode.md).

Replay alerts retain `canary.id`, `placement`, `env`, `found_in`, and `field`, adding `leaked_at` (placement), `replayed_at` (pathname), `dwell_ms` (time since first decoy delivery), and `client_keys_seen` (distinct replaying client keys, capped at 8). Issuance starts when a returned decoy body contains the token; HEAD and crawler bypass do not count. Tracing is process-local, with a 50k-entry LRU and 24-hour TTL. Eviction, restart, or delivery outside built-in decoys leaves issuance unknown, so `dwell_ms` is omitted. These observations do not prove identity or malicious intent.

## Host honeyfiles and incident response (v0.5a, unreleased)

Use the built CLI below (or `agent-guard` in a local consumer installation). Prepare a nonempty UTF-8 seed file and set `AG_CANARY_SECRET` through your secret mechanism; neither command prints their values. Dry-run needs an existing `--dir`; `--write` can create it. Profiles are `node`, `python`, `k8s`, and `generic`. Contents are inert and deterministic for matching inputs/registry, without real vendor credential formats or prefixes; any callback URL must be operator-hosted.

```sh
node dist/cli/main.js seed --profile node --dir ./honeyfiles --seed-file ./operator-seed.txt --env demo
node dist/cli/main.js seed --profile node --dir ./honeyfiles --seed-file ./operator-seed.txt --env demo --write
node dist/cli/main.js seed --profile node --dir ./honeyfiles --seed-file ./operator-seed.txt --env demo --verify
```

`--write` persists `agent-guard.canaries.json` and `agent-guard.seed.json` by default. Keep metadata outside the honeyfile directory. Verification is read-only and reports missing/modified files or incorrect permissions; findings are not access alerts. See [profiles, path safety and log-source templates](docs/seed.md).

Operators configure auditd or run `inotifywait -e access` themselves. `watch` tails the supplied log from its end unless `--from-start` is set; it does not use `fs.watch` or atime to detect reads. Choose one source:

```sh
node dist/cli/main.js watch --inotify-log ./access.log --dir ./honeyfiles --manifest ./agent-guard.seed.json --project local-catalog --env demo
# Alternative: use an operator-configured auditd log.
node dist/cli/main.js watch --auditd /var/log/audit/audit.log --dir ./honeyfiles --manifest ./agent-guard.seed.json --project local-catalog --env demo
```

`watch` emits medium-severity `honeyfile_read` JSONL to stdout, with optional webhook alerts when both `AG_ALERT_WEBHOOK_URL` and `AG_ALERT_WEBHOOK_SECRET` are configured. These events never trigger trap/block and have no HTTP incident ID; the incident CLI shows them as log-adjacent records when collected into its input log. The standalone watch CLI has no hook-config flag.

For Node, add these options when creating your guard. Create the log's parent directory first, use the seeded registry with the same secret/seed/environment for HTTP replay provenance, and replace executable/script paths with absolute paths on your host. This hook example only appends a local log line; its log directory must already exist. See [safe hook usage](docs/incident-response.md) and the [example setup](docs/examples/hooks/README.md).

```ts
const responseOptions = {
  log: { file: './events.jsonl', maxBytes: 10 * 1024 * 1024, keepIp: false },
  escalation: { enabled: true, remindAfterMs: 300000, maxReminders: 2 },
  hooks: [{
    on: 'canary_replay' as const,
    run: ['/usr/bin/node', '/absolute/path/to/agent-guard/docs/examples/hooks/append-log.mjs'] as [string, ...string[]],
    timeoutMs: 1000, maxPerHour: 10, maxConcurrent: 1,
  }],
};
// Pass ...responseOptions into createAgentGuard({...}). Omit to keep these options off.
```

Hooks use `spawn` with `shell: false`, never interpolate request content into argv, and receive only `AG_INCIDENT_ID`, `AG_EVENT_TYPE`, `AG_CLIENT_KEY_HASH`, `AG_CANARY_ID`, `AG_PLACEMENT` when available. No parent secrets are inherited. Timeouts send SIGTERM then SIGKILL; per-hour and concurrency caps bound execution. Failures emit `hook_result` and never affect `inspect`; stdout/stderr are discarded. Hooks are Node-only and default off.

Timeline metadata lives under `event.incident`: `first_touch_at`, `alerted_at` (first successful delivery), and `dwell_ms` (first touch to this event, clamped at zero). This differs from `event.canary.dwell_ms`, which measures known decoy issuance to replay and is absent for unknown issuance, including seeded files. Node Prometheus summaries `agent_guard_time_to_alert_seconds` and `agent_guard_incident_dwell_seconds` have no path, UA or IP labels.

```sh
node dist/cli/main.js incident list --log ./events.jsonl
node dist/cli/main.js incident show INCIDENT_ID --log ./events.jsonl --json
node dist/cli/main.js incident ack INCIDENT_ID --log ./events.jsonl
```

Replace `INCIDENT_ID` with an ID from `list`. `list` and `show` are read-only; `ack` appends `incident_ack`. Escalation/reminders are default off. When enabled, the Node guard can see CLI acknowledgments only through the same `log.file`; with another file or no `log.file`, reminders stay capped but cannot see those acks. Retention and correlation are bounded and process-local; see [incident response](docs/incident-response.md) for limits.

## Alerts and signatures

First-party adapters now include `slackAdapter`, `telegramAdapter`, `feishuAdapter` and `smtpAdapter`, alongside webhook and console. Configure destinations and credentials explicitly; none is enabled by default, and they add zero runtime dependencies. The new HTTP adapters require HTTPS except loopback and refuse redirects; SMTP supports implicit TLS (465) and STARTTLS (587), with AUTH PLAIN/LOGIN. They share the queue, deduplication, rate limits and `close()` flush described below.

```ts
import { webhookAdapter, verifyWebhookSignature } from '@imwyvern/agent-guard';
const adapter = webhookAdapter({
  url: 'http://127.0.0.1:4000/events', secret: process.env.AG_WEBHOOK_SECRET!,
  timeoutMs: 5000,
});
// Receiver: verify the ORIGINAL body string before parsing JSON.
const valid = verifyWebhookSignature({
  body: rawBody, timestamp: timestampHeader, signature: signatureHeader,
  secret: process.env.AG_WEBHOOK_SECRET!, toleranceSec: 300,
});
```

HMAC input is `timestamp + '.' + body`; headers are `X-AgentGuard-Timestamp` and `X-AgentGuard-Signature: sha256=<hex>`. Redirects are refused. The receiver should additionally deduplicate event IDs to reject duplicate delivery inside the timestamp window. Delivery runs asynchronously with eight workers, a bounded queue, 5s attempt deadline, and two retries; `close()` flushes pending deliveries. Webhook-specific deadlines can be shorter. Alert records contain only request metadata and canary ID/provenance, never body or Cookie/Authorization values. Summary counts represent suppressed notifications and are emitted with the next admitted alert, not a background timer. Probe/discovery traffic logs without alerting by default.

## Canary CLI

```sh
# Set AG_CANARY_SECRET in your environment; never commit it.
node dist/cli/main.js canary new --env demo --placement 'D1:/.env#ADMIN_API_TOKEN'
node dist/cli/main.js canary list
node dist/cli/main.js canary scan ./config
node dist/cli/main.js canary scan ./config --registry agent-guard.canaries.json
node dist/cli/main.js report --since 7d ./events.jsonl
node dist/cli/main.js lint ./config
```

`agent-guard lint <path>` (or the built CLI above) checks built-in decoy/lure output and placement files for imperative language, hidden characters, non-reserved URL hosts, and real vendor key prefixes. Findings exit 1; usage errors exit 2. It checks placement safety; use `canary scan` separately to detect accidental token leakage.

`canary new` also accepts `--prefix ACME-CANARY-` when creating a registry and `--registry <file>`. Scan exits 1 with `file:line` when canonical prefixes or registry tokens appear outside the registry/`src/decoys/*.ts` whitelist; usage errors exit 2. Symlinks and `.git`, `node_modules`, `dist`, `coverage` are skipped. Scan a targeted configuration directory to avoid intentional documentation/test examples. Registry exact matches permit older tokens after secret rotation. `report` summarizes observed events/delivery latency; FP/detection rates require labeled simulation sessions.

Example adopting-project CI step (uses only the built CLI):

```yaml
- name: Prevent canaries in real configuration
  run: node dist/cli/main.js canary scan ./config --registry agent-guard.canaries.json
```

## Demos and benchmarks

```sh
npm run demo:express
npm run demo:hono
npm run demo:fastify
npm run demo:koa
npm run demo:graphql
npm run demo:mcp
PORT=3001 npm run demo:node
AGENT_GUARD=off npm run demo:express
npm run bench:simulate
npm run bench:exhaust-sim
npm run bench:deception-lint
npm run bench:latency
npm run bench:latency:hr
npm run lhci
npm run bench
```

Demos default to `PORT=3000`, `AGENT_GUARD=on`, console alerts, and offline injected DNS. Optional `AG_WEBHOOK_URL` adds the signed webhook; `AG_WEBHOOK_SECRET` and `AG_CANARY_SECRET` override local demo secrets. These demo defaults are for local research.

Both demos share `/`, `/list`, `/item/:id`, `/login`, `/logout`, `/pricing`, robots/sitemap/static content, and the native 404. Demo login uses `demo@example.invalid` / `demo-password`. The benchmark runs S1–S5 on both demos with the specified session counts and a fixed seed, validates signed alert arrival, runs latency warmup + median of three runs, and checks 50k client memory. With TCP available it runs autocannon for 30 seconds / 100 connections per run. Lighthouse uses local Chrome, `--headless --no-sandbox`, both form factors, five URLs, and five runs per URL/mode/demo.

Quick manual check against a running demo (second terminal):

```sh
PORT=3000 npm run demo:express          # or: npm run demo:node
curl -s -A 'Mozilla/5.0 Chrome/130' http://127.0.0.1:3000/   # real page, no event
TOKEN=$(curl -s http://127.0.0.1:3000/.env | sed -n 's/^ADMIN_API_TOKEN=//p')   # decoy_hit (high)
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/internal/admin/users   # canary_replay (critical)
```

The demo terminal prints one-line JSON events and console alerts. All tokens are inert `AG-CANARY-` strings that unlock nothing.

From v0.2, `npm run bench:latency:hr` is the primary AC-10 measurement for Express, Node and Hono: isolated keep-alive clients/servers, µs-resolution timing, three interleaved runs at 100/10 connections, and core inspect ns/op (about 3 minutes). Thresholds remain Δp50 ≤200 µs, Δp99 ≤1000 µs, and 50k-client heap ≤10 MB; only the 100-connection row decides latency. See [v0.2 results and configuration](docs/bench-v0.2.md); raw JSON is `bench/results/latency-hr.json`, including historical autocannon secondary evidence. The original `bench` command retains its v0.1 autocannon gate. Since v0.5c the pass/fail judgement uses the **median of `HR_OUTER_RUNS` (default 3) independent outer runs**, each restarting the servers, and reports the min–max range; `bench:latency:web` likewise gates on the median of `WEB_RUNS` (default 5) runs with the range reported. Thresholds are unchanged; see [latency gate method](docs/bench-gate.md).

Measured gate failures produce a nonzero benchmark exit. `bench:latency` runs each demo server in its own child process and drives it with autocannon (100 connections, 30 s, median of 3 runs); it also records a non-gating fixed-rate run and a throughput-derived per-request overhead estimate. Lighthouse needs about 35 minutes for the full matrix. If a sandbox forbids local sockets, the research harness uses actual HTTP request/response objects over in-memory Duplex streams; TCP latency remains **unvalidated**. Chrome startup failures are **skipped**, not passed. See [benchmark report](docs/bench-v0.1.md) and [implementation notes](docs/implementation-notes.md) for the exact environment limitations. The library does not include this harness.

From v0.3b, `npm run bench:exhaust-sim` runs an in-memory cost-ratio simulation of a bounded maze against scripted greedy agents, and `npm run bench:deception-lint` safety-scans current decoy output plus a deterministic persona prototype. Neither command enables trap features; v0.4a now separately ships opt-in trap mode with an experimental maze. See [v0.3b offline evaluation](docs/bench-v0.3b.md).

## What it is NOT

It is not a WAF, DDoS defense, authentication system or general bot blocker. It is not a replacement for patching, least privilege, or secret hygiene. This research project provides neither a production deployment nor a guarantee of search-engine behavior.

Host coverage is limited to optional seeded honeyfiles and Linux logs configured by the operator. The guard itself cannot see file reads. Fake success awaits review of the draft RFC and real-agent baseline. v0.7a provides the local decoy host program and isolation templates for operators to deploy. We offer no hosted decoy service. Token drain remains unproven. See [positioning](docs/positioning.md) and the short [roadmap list](#roadmap-where-this-is-heading) above.

Reverse prompt injection / counter-injection (E4) is never in the product. There is no outbound probing or guard-initiated callback toward third parties; operator-configured alert adapters are the only outbound notification exception. Existing crawler-identity DNS checks remain unchanged. Canaries stay inert HMAC tokens, never real vendor credentials. No third-party honeytoken service (Canarytokens, etc.) is used; the callback canary is operator-hosted only.

Edge / Web runtimes are **supported in this unreleased v0.4b tree**. There is no durable state unless the operator provides a store: without `StateStore`, incident correlation, rateLimit, block, timing scores and maze session admission are off with one warning; `memoryStore()` is per isolate only. The default crawler policy is unverified `ua-bypass` (no DNS / no DoH); SMTP is Node-only; `trap.delay` is default-off, discouraged on edge, and capped at 3000 ms if explicitly enabled. See [Edge / Web runtimes](#edge--web-runtimes) and [the operator guide](docs/edge.md).

v0.4a ships these **opt-in, default-off** integrations and controls. Default mode remains `mode: 'detect'`:

- Slack, Telegram, Feishu and SMTP/email alert adapters, with zero new runtime dependencies and no default destinations.
- Prometheus text export via `guard.prometheusText()` / `prometheusHandler(guard)`: no endpoint is mounted by default, and there are no path labels.
- `mode: 'trap'` with independently switched `delay`, `rateLimit`, `block` and **experimental** `maze`; verified crawlers and allowlists are never trapped.
- Self-hosted callback canaries via `canary.callback.baseUrl` + `callbackHandler(guard)`. The handler must be mounted explicitly; the guard never fetches `baseUrl`.

Mechanical timing `automation_score` also ships as an observation only: it never promotes severity or triggers block/maze by itself. The current code collects timing automatically after enough samples and has no separate enable flag.

In v0.7c, [`automationSignals`](docs/edge.md#automation-signals) is optional and off by default. Node and Web can add `no_static_assets`, `skipped_robots` and `head_options_enum` to `automation_signals` on existing events. These observations stay on the `automation` axis and never raise severity or trigger a trap. Web requires a `StateStore`.

The **experimental maze** needs the operator's own real-agent measurement before enabling it. In the [v0.3b offline simulation](docs/bench-v0.3b.md), scripted agents showed time ratios of hundreds-to-one under a **25 ms/request** model, but a **1:1 byte ratio**, below the **3:1 floor**. This does not establish real-agent cost savings. See [trap controls and risks](docs/trap-mode.md) and [Exhaust](docs/exhaust.md).

## Roadmap & design docs

- [Positioning](docs/positioning.md) — the pitch, scope boundaries, and an honest claims table (claim / status / evidence).
- [Community](docs/community.md) — how to contribute adapters, signatures, translations, and RFCs.
- [Roadmap](docs/roadmap.md) — v0.7a adds the isolated host. Fake success remains planned.
- [Seed and watch](docs/seed.md) — inert honeyfiles, permissions, verification and operator-supplied Linux access logs.
- [Incident response](docs/incident-response.md) — timeline, bounded logs, metrics, acknowledgments, optional reminders and [log-only hooks](docs/examples/hooks/README.md).
- [Edge operator guide](docs/edge.md) — runtime setup, StateStore examples, degradation, and troubleshooting.
- [Exhaust](docs/exhaust.md) — implemented opt-in delay and experimental maze; context burn (E3) remains unimplemented; token drain is not demonstrated.
- [Deception](docs/deception.md) — making decoy data believable so an attacker’s agent may treat it as real. The [fake-success RFC and written safety assessment](docs/rfc-fake-success.md) are drafts for v0.6.
- [Design](docs/design.md), [contract](docs/codex-contract.md), [KPI](docs/kpi.md), and [threat model](docs/threat-model.md). Prior art informed concepts only; no third-party project code was copied.
