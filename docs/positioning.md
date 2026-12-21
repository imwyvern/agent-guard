# Positioning

This page states what agent-guard is for, what it ships today, and what it does not claim. It is the honest companion to the README.

Status as of 2026-12-21 (HKT). The unreleased source tree includes changes through v0.7c. Author: agent-guard maintainers.

## The pitch

Dan's own summary, written for colleagues (unedited):

> 弄了一套 AI 安全蜜罐系统，现在黑客都用 AI 入侵，我弄了一套可以诱骗 AI 误以为他入侵成功服务器，提供假的对应的服务环境配置和相关 key 之类的一套仿真环境，这样 AI 攻击到我们虚假的，就会陷入死循环，消耗他的 token，同时我们会知道被入侵了，可以有一个时间给我们操作对应安全措施。可以算是服务器层面的一个最后一道抵御外部的安全防线这样。

In English, as the project's narrative spine:

Attackers now use AI agents to probe servers, read configuration, and replay whatever keys they find. agent-guard plants isolated fake configs, keys, and endpoints — inert canaries that unlock nothing — so that when an attacker's AI touches them, the operator gets an early, high-confidence alert and a window of time to respond. Optional, default-off trap mode can slow or rate-limit a confirmed client.

This is a **last-line tripwire and early-warning / delay layer at the server**. It is not a replacement for patching, a WAF, or least privilege.

The tagline stays: *an AI-agent honeypot middleware for Node and the edge*.

Parts of that pitch are the direction of travel, not present-tense capability. The table below separates shipped behavior from planned work and from claims we will not make until there is evidence.

## Scope today

- HTTP coverage is the **HTTP/API layer** of a Node ≥20 or Web / Edge application: five isolated decoy routes (D1–D5), MCP and GraphQL decoys, and inert canary credentials in the `AG-CANARY-<id>-<hmac>` format.
- Adapters ship for Express, Node `http`, Hono, Fastify, and Koa on Node; v0.4b adds `/web`, Workers, Next.js middleware / Vercel Edge, Deno, Bun, and Hono-web in the unreleased tree. Zero runtime dependencies; not published to npm. Default `mode: 'detect'` is alert-only.
- v0.5a adds optional inert host honeyfiles (`seed`) and a Linux-only, read-only parser of operator-provided auditd/inotifywait access logs (`watch`); the guard cannot observe reads itself. It also ships the incident CLI/timeline, Node file log and summaries, plus default-off Node escalation/reminders and response hooks. See [seed.md](seed.md) and [incident-response.md](incident-response.md).
- v0.5b adds the detect-only proxy, init wizard, HTTP access-log watch, and local Docker / Compose / TLS gateway templates. Compose declares a loopback port mapping, and the macOS Docker 29.5.2 check found that the internal-only network prevented host publication. [Local deployment templates](../deploy/README.md) · [DI-8f finding](distribution.md).
- v0.5c adds a [Workers local source template](../deploy/workers/README.md) (detect-only, git only, excluded from npm, no deployed/published Worker) and opt-in Web Bot Auth verification. The verifier follows draft -01 with legacy bare-string compatibility, uses WebCrypto Ed25519, defaults off with static JWKS and no outbound fetch, and grants trust only to valid signatures for operator-listed agent URLs. See [configuration and limits](edge.md#web-bot-auth-configuration).
- v0.5d adds verified macOS system-root symlink support, Node and Web maze served/crawled counters, and a loopback-only evaluation harness. Its scripted self-check uses inert fixtures and reports no token counts. [Security review](security-review.md) · [Trap metrics](trap-mode.md) · [Evaluation report template](bench-agents-template.md).
- v0.5f adds RFC 5424 event export on Node and Web and a Node Syslog alert destination. Operators can select docs pages for inert lures, place a build-time marker in a SPA and publish AIPREF usage preferences. Only observed actions such as marker replay contribute to detection. [SPA and auth](scenarios/spa-auth.md) · [Docs site](scenarios/docs-site.md)
- Opt-in, default-off `mode: 'trap'` can delay, rate-limit, or block a confirmed client, and offers an experimental bounded maze. Verified crawlers and allowlists are never trapped. See [trap-mode.md](trap-mode.md).
- Canaries are always inert. The library never uses real vendor credentials, never performs reverse prompt injection or counter-injection (E4), and never probes outbound. Operator-configured alert adapters are the only outbound notification exception.

## Scope boundaries

- Not a WAF, DDoS defense, authentication system, or general bot blocker.
- Not a substitute for patching, least privilege, or secret hygiene.
- Host coverage is limited to the shipped optional `seed` honeyfiles and Linux-only `watch` access-log parser. Operators supply auditd / `inotifywait -e access` logs; the guard cannot see file reads itself. Source setup may require root; the parser does not. This is not complete host monitoring. See [seed.md](seed.md).
- The v0.6 fake-success proposal has a draft RFC and written safety assessment. Runtime work awaits maintainer approval and the Issue #11 real-agent baseline. [RFC for #9](rfc-fake-success.md).
- Not a demonstrated token-drain weapon: "burn the attacker's tokens" is a hypothesis. The [v0.3b simulation](bench-v0.3b.md) recorded a **1:1 byte ratio**, below the 3:1 floor; time-ratio figures used a 25 ms/request model against scripted agents, not real LLM agents. See [exhaust.md](exhaust.md).
- Not an attack tool: no hacking back, no outbound probing, no real credentials, no third-party honeytoken services.
- Edge runtimes and the Web-standard core are **implemented in v0.4b (unreleased)**. Without a StateStore, incident correlation, rateLimit, block, timing and maze session admission are off with one warning. `memoryStore()` is per isolate; persistent stores and coordination are operator-provided. Web uses unverified `ua-bypass` by default, no DNS/DoH, no SMTP; trap remains default-off and delay is discouraged on edge, capped at 3000 ms when explicitly enabled. `./hono` stays Node-only; use `./hono-web` for Web hosts. See [edge.md](edge.md).

## Honest claims

| Claim | Status | Evidence |
| --- | --- | --- |
| Isolated HTTP/API decoy routes and inert canaries detect exploratory scanning and credential replay | Shipped | Built-in D1–D5, MCP and GraphQL decoys; canary format and registry; local acceptance tests and demos |
| MCP Streamable HTTP decoys and event export on Node and Web | Implemented, unreleased v0.5e | Single-inspection tool discovery and calls, CEF lines, STIX 2.1 bundles and span events on the host tracer. [MCP handling](scenarios/mcp.md) · [Event export](edge.md#event-export-and-tracing) |
| Default mode is detect-and-alert only; it does not block, throttle, or retaliate unless the operator opts in | Shipped | `mode: 'detect'` default; trap flags default off; [trap-mode.md](trap-mode.md) |
| Replay and decoy observations support early alerting and a response window | Shipped, unreleased; signal confidence varies, response actions are the operator's | Async alerts; timeline and two distinct dwell clocks; optional Node script runner with inert examples, no built-in key rotation/firewall changes; [incident response](incident-response.md) |
| Node and Web can report automated request patterns | Implemented in v0.7c, unreleased. `automationSignals` is off by default. | Cached assets, direct links and routine preflights can resemble automation. The [three observations](edge.md#automation-signals) in `automation_signals` cannot establish that a client is an AI agent, raise incident confidence or trigger blocking. |
| Opt-in trap mode can delay, rate-limit, or block a confirmed client | Shipped, default off | Independent flags, confirmation gates, kill switch, circuit breaker; crawler and allowlist immunity |
| Experimental maze burns the attacker's tokens / traps them in a dead loop | **Not demonstrated** — do not claim this | [v0.3b](bench-v0.3b.md): byte ratio 1:1 (below the 3:1 floor); time ratio is a 25 ms/request model on scripted agents, not real LLM agents |
| Opt-in fake-success environment | **RFC and written safety assessment drafted (#9)** | [Draft RFC](rfc-fake-success.md); runtime work awaits maintainer approval and the real-agent baseline |
| Host honeyfiles with optional read alerts | **Shipped in this unreleased v0.5a tree**, with Linux-log caveat | [seed implementation](../src/seed/plan.ts), [safe paths](../src/seed/paths.ts), [watch parser](../src/watch/parser.ts), [operator guide](seed.md): dry-run default; explicit 0600 writes/no overwrite; deterministic inert values, no real vendor formats/prefixes; operator-hosted endpoints only; read-only Linux logs, no direct read sensor, no trap/block on `honeyfile_read` |
| Incident timeline, bounded log, summaries, incident CLI, escalation/reminders and response hooks | **Shipped in this unreleased v0.5a tree**; file log/escalation/hooks are Node-only, opt-in | [incident CLI](../src/cli/incident.ts), [log](../src/log/file.ts), [escalation](../src/incident/escalation.ts), [hooks](../src/hooks/runner.ts), [guide](incident-response.md): first touch/first successful alert/event dwell, no path/UA/IP labels, same-file ack visibility, capped reminders; no shell, fresh five-key env, execution caps, failures isolated from inspect |
| Zero-code proxy, init wizard and read-only HTTP access-log watch | **Implemented, unreleased v0.5b first batch** | [Entry-point guide](distribution.md), [proxy tests](../test/integration/proxy.test.ts), [init tests](../test/unit/init.test.ts), [log tests](../test/unit/access-log.test.ts): fixed upstream, fail-open, loopback default, diff-only init, no header/body visibility in logs; detect / alert-only, no new DNS |
| Docker / Compose / nginx / Caddy / Traefik templates and local SBOM | **Unreleased v0.5b local source templates** | [Deployment guide](../deploy/README.md) · [DI-8a–e tests](../test/unit/deploy.test.ts) · [DI-8f host publication finding](distribution.md) |
| Workers local source template | **Implemented, unreleased v0.5c; source in git only** | [Template guide](../deploy/workers/README.md), [WT tests](../test/unit/workers-template.test.ts): detect-only, lazy per-isolate guard, secrets via wrangler secret put, no default store/alert destination, no deployed Worker or published artifact; excluded from npm |
| Web Bot Auth verifier and Node/Web trust wiring | **Implemented, unreleased v0.5c; opt-in, default off** | [Operator guide](edge.md#web-bot-auth-configuration), [guard tests](../test/unit/web-bot-auth-guards.test.ts): draft-ietf-webbotauth-httpsig-protocol-01 plus legacy bare-string; WebCrypto Ed25519, static JWKS/no default fetch, bounded optional fetcher; valid signature + trustedAgents URL required for decoy/maze/trap bypass; untrusted/invalid signatures retain unsigned decisions; helper never attached automatically |
| Helm chart | Unreleased v0.7b local source template (git only, no published chart repository) | [Proxy and isolated decoy host](../deploy/helm/agent-guard/README.md) · [HT-1–HT-6](../test/unit/helm-template.test.ts) |
| Isolated decoy host, separate from the production application process | **Implemented, unreleased v0.7a** | Operators deploy the standalone program and local isolation templates. Seeded replay retains its file placement. [Operator guide](decoy-host.md) |
| Edge adapters (Workers, Next.js / Vercel Edge, Deno, Bun, Hono-web) and a Web-standard core | **Implemented, unreleased v0.4b**; state/crawler/transport degradation applies | [Operator guide](edge.md); golden vectors, 63 differentials, Web AC, and local smoke scripts (`smoke:workers`, `smoke:bun`, `smoke:deno`; skipped when a runtime binary is absent) |
| Real-agent token-cost evaluation before anyone should enable the maze | **Local harness ready. Real evaluation not yet run, budget pending (#11)** | The stub self-check records decoy and maze events with `realLlmMeasurement: false`. [Report template](bench-agents-template.md) · [Exhaust criteria](exhaust.md) |
| Blocks attacks / replaces a WAF, patching, or least privilege | **Will not claim** | Out of scope; last-line tripwire only |
| Reverse prompt injection, outbound probing, or use of real credentials | **Will not do** | Charter / non-goals in [roadmap.md](roadmap.md#6-明确不做non-goals延续-charter) |

## Where this is heading

The short list in the README, expanded in [roadmap.md](roadmap.md):

1. Host honeyfiles (`seed` / optional Linux-log `watch`) — shipped, unreleased v0.5a
2. Fake-success environment — draft RFC and written safety assessment ready for maintainer review. [RFC for #9](rfc-fake-success.md)
3. Response time window / timeline, metrics, incident CLI and optional Node hooks — shipped, unreleased v0.5a
4. Isolated decoy host (v0.7a, unreleased) — zero-packet startup checks and operator-managed local isolation templates
5. Real-agent token-cost evaluation (#11) — local stub harness in v0.5d. Budget approval and real measurement are pending. [Report template](bench-agents-template.md)
6. Edge adapters (v0.4b) — implemented, unreleased; future work follows the [v0.5–v0.7 plan](plan-v0.5-v0.7.md)

## Related documents

- [README](../README.md)
- [Roadmap](roadmap.md), [Edge operator guide](edge.md), [Seed and watch](seed.md), [Incident response](incident-response.md)
- [Exhaust](exhaust.md), [Deception](deception.md), [Trap mode](trap-mode.md)
- [Threat model](threat-model.md), [Community](community.md), [Distribution](distribution.md)
