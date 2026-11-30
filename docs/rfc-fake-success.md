# [RFC] Opt-in Fake-Success Deception Environment (v0.6) & Safety Assessment

- **Status**: Draft RFC — awaiting maintainer (Dan) safety sign-off and explicit approval. **No runtime code changes land with this RFC.**
- **Tracking Issue**: [#9 — Design an opt-in fake-success deception environment](https://github.com/imwyvern/agent-guard/issues/9)
- **Date**: 2026-11-30 (HKT)
- **Author**: agent-guard maintainers
- **Related Docs**: [deception.md](deception.md), [positioning.md](positioning.md), [plan-v0.5-v0.7.md](plan-v0.5-v0.7.md), [trap-mode.md](trap-mode.md), [threat-model.md](threat-model.md)

> Do not start runtime implementation until (1) this RFC and safety assessment are explicitly approved by the maintainer, and (2) the Issue #11 real-agent evaluation baseline has been run to establish honest metrics.

---

## 1. Summary

Introduce an **opt-in, default-off** deception layer for v0.6 consisting of:

1. **Deterministic unified persona (`persona`)**: generated strictly from `projectSeed` so decoy artifacts (`.env`, ops notes, OpenAPI, seed honeyfiles, and decoy endpoints) share consistent fictional service names, internal `.invalid`/`.example` domains, ports, and engineering metadata.
2. **Layered canary disclosure**: progressive, inert `AG-CANARY-…` tokens across decoy surfaces to trace multi-step exploration chains.
3. **Opt-in per-route "fake success" responses**: when a client replays a **confirmed** project canary (`canary_replay` or `incident.confidence === 'high'`) against isolated decoy routes (`D2` admin API or `D5` decoy login), return a bounded, **read-only synthetic view** instead of an immediate `401`/`403`, keeping the attacker's agent inside the isolated decoy surface while emitting high-confidence alerts and extending the operator response window.

Default `mode: 'detect'` remains completely unchanged (detect-and-alert only; `D2`/`D5` still deny by default).

---

## 2. Motivation

Today's decoys (`D1`–`D5`, MCP, GraphQL) reliably detect scanning and credential replay, but experienced autonomous agents often recognize uniform `401`/`403` denials or thin single-token decoys and immediately abandon the decoy path. Returning consistent, synthetic, read-only decoy state **only after confirmed canary replay** can:

- Increase observation depth (seeing which endpoints, exports, or lateral-movement paths an autonomous agent attempts next).
- Provide operators a longer, measurable incident response window (`dwell_ms`) without ever exposing real routes, real data, or real sessions.

---

## 3. Proposed Change

### 3.1 Configuration Surface (Default Off, Explicit Opt-In)

```ts
deception?: {
  persona?: {
    enabled?: boolean;              // default: false
  };
  fakeSuccess?: {
    enabled?: boolean;              // default: false (even when mode === 'trap')
    routes?: Array<'D2' | 'D5'>;    // explicit per-route opt-in; empty by default
    maxRequestsPerClient?: number;  // default: 10, hard cap: 50
    maxBytesPerClient?: number;     // default: 65536 (64 KiB), hard cap: 262144
    maxDurationMs?: number;         // default: 300000 (5 min), hard cap: 600000
    maxConcurrentClients?: number;  // default: 20, hard cap: 100
    maxBytesPerMinute?: number;     // default: 2097152 (2 MiB)
  };
}
```

### 3.2 Admission Gate

Fake-success responses MUST NEVER be served to ordinary traffic or first-touch probes:

1. **Verified crawlers, trusted Web Bot Auth agents, and allowlisted clients**: **always immune** (continue to receive native `404` on decoys / `pass` on real paths).
2. **`mode !== 'trap'` or `deception.fakeSuccess.enabled !== true` or route not listed in `routes`**: disabled; existing `D2`/`D5` deny responses remain byte-identical.
3. **Confirmation gate**: only a client key with a confirmed `canary_replay` (on a valid project canary) or `incident.confidence === 'high'` may enter fake-success; a single unconfirmed `/.env` hit is insufficient.
4. **Kill switch & circuit breaker**: `AGENT_GUARD_TRAP=off`, `guard.setTrapEnabled(false)`, and the existing trap circuit breaker immediately disable fake-success and revert `D2`/`D5` to standard `401`/`403` denials.

### 3.3 Behavior on Admitted Requests

- **D2 (`/api/internal/admin/*`)**: when an admitted client sends a valid project canary in `Authorization: Bearer …`, returns `200 OK` with `application/json`, `X-Robots-Tag: noindex, nofollow, noarchive`, `Cache-Control: no-store`, and a deterministic read-only JSON payload of fictional synthetic records derived from `projectSeed` (≤8 KiB per response) containing a layer-2 inert `AG-CANARY-…` token. Non-GET/HEAD write methods (`POST`/`PUT`/`PATCH`/`DELETE`) either return `405 Method Not Allowed` or a read-only validation error — never mutating any state.
- **D5 (`/api/internal/auth/login`)**: when an admitted client submits a valid project canary as password/token via `POST`, returns `200 OK` JSON with an inert, clearly non-auth synthetic payload (containing a layer-2 `AG-CANARY-…` token that no real auth layer accepts) and **zero `Set-Cookie` headers**. Real application routes never accept this token; replaying it on any real route simply triggers another `canary_replay` alert and falls through to the host's own auth rejection.
- **Budget exhaustion**: once any per-client (`maxRequestsPerClient`, `maxBytesPerClient`, `maxDurationMs`) or global (`maxConcurrentClients`, `maxBytesPerMinute`) cap is reached, the client immediately reverts to standard `401`/`403` denial and emits a single bounded event.

### 3.4 Telemetry Additions (Additive Only)

- Event optional fields (additive on v1 schema): `persona?: { id: string }`, `deception?: { layer: number; fake_success: boolean }`.
- No existing event enum values are modified or removed.
- Prometheus: additive label-less counter `agent_guard_deception_fake_success_total` (no path, IP, or client labels).

---

## 4. Written Safety Assessment

| Safety Axis | Risk | Hard Mitigation / Invariant | Verification Gate |
| --- | --- | --- | --- |
| **1. Isolation & Synthetic Data** | Real user/business records or real internal hostnames leak into decoy responses | 100% deterministic synthesis from `projectSeed`; zero host DB/FS/upstream calls during decoy generation; all hostnames restricted to `.invalid`, `.example`, or RFC 5737/3849 reserved ranges (plus explicitly configured self-hosted callback host if enabled). | Automated `deception-lint` over ≥100 seeds + unit tests asserting zero real env/process values enter responses. |
| **2. Zero Cookies & Zero Accepted Sessions** | A fake-success response accidentally sets a session cookie or mints a token accepted by real routes, creating an auth bypass | Hard invariant: `Set-Cookie` header is **forbidden** on all fake-success responses; synthetic tokens strictly use the inert `AG-CANARY-…` format (never JWTs signed with app keys, never real vendor prefixes/checksums). Guard middleware never alters host `req.user` / session objects. | Acceptance test `DC-2`: assert `response.headers['set-cookie'] === undefined`, replay fake-success token against protected host route and assert host returns `401`/`403` while guard emits `canary_replay`. |
| **3. Zero Real Side Effects** | Attacker sends mutating verbs (`POST`/`DELETE`) expecting state change and reaches real backend | Fake-success intercepts strictly within isolated decoy routes (`D2`/`D5`); host `next()` is never called for matched decoy requests; mutating verbs on `D2` return `405` / read-only synthetic error. | Unit/integration test asserting host handler spy is called `0` times on all fake-success interactions. |
| **4. Crawler / Web Bot Auth / Allowlist Immunity** | Search engines or trusted AI agents index or interact with fake-success views | Verified crawlers (DNS/IP), trusted Web Bot Auth signers (`trustedAgents`), and allowlisted clients bypass decoy/trap evaluation before fake-success; all fake-success responses carry `X-Robots-Tag: noindex, nofollow, noarchive` and `Cache-Control: no-store`. | Regression tests `AC-3`, `AC-17`, `AC-18`, plus Web Bot Auth `WBA-6` regression asserting native `404` and zero fake-success delivery. |
| **5. Lure / Prompt-Injection Guardrails** | Richer synthetic text accidentally contains model-directed instructions (reverse prompt injection / E4) or hidden Unicode | Every generated persona and fake-success payload passes the existing `deception-lint` & placement linter: zero imperative verbs directed at agents, zero invisible Unicode (`U+200B–200F`, `U+202A–202E`, `U+2060`, `U+FEFF`), zero unauthorized external URLs, strict 8 KiB/16 KiB size caps. | `npm run bench:deception-lint` = 0 violations (`DC-5`). |
| **6. Resource Exhaustion & Kill Switch** | Attacker abuses fake-success to consume CPU/memory/bandwidth | Strict per-client LRU (bounded capacity, TTL), per-client request/byte/duration caps, global concurrency & bytes-per-minute caps, zero LLM calls at runtime (pure template synthesis), immediate kill via `AGENT_GUARD_TRAP=off` or `guard.setTrapEnabled(false)`, plus existing trap circuit breaker. | `DC-3` budget exhaustion test, kill-switch test, and `bench:latency:hr` default-config zero-regression gate (`DC-4`). |
| **7. Zero Outbound Probing & Zero New Runtime Deps** | Deception layer phones home or pulls third-party dependencies | Zero outbound network requests (except existing operator-configured alert adapters); zero runtime `dependencies`; Web-standard core compatibility preserved (`check:neutral`). | `check:neutral`, `package.json` zero-dep check, outbound fetch spy = 0 calls. |

---

## 5. Alternatives Considered

1. **LLM-generated dynamic fake responses (like Beelzebub)**: Rejected for core middleware — adds latency, external API dependencies, cost amplification risk, and unpredictable prompt-injection/hallucination surface. Pure deterministic templates keep latency sub-millisecond and runtime dependencies at zero.
2. **Enabling fake-success by default in `mode: 'detect'`**: Rejected — breaks the core contract that default mode is strictly detect-and-alert with benign denials.
3. **Returning realistic cloud/SaaS vendor key prefixes**: Rejected — risks triggering third-party automated secret-revocation scanners or matching real accounts. All canaries remain `AG-CANARY-…` (unless the maintainer later approves an explicit operator-owned custom prefix policy).

---

## 6. Validation Plan (When Approved for v0.6)

- **DC-1**: Persona determinism (same `projectSeed` → identical persona across decoys; different seeds → distinct personas).
- **DC-2**: Fake-success emits zero `Set-Cookie`, zero host-handler invocations, and no token accepted by real auth middleware.
- **DC-3**: Per-client and global budgets revert cleanly to `401`/`403`; `AGENT_GUARD_TRAP=off` disables immediately.
- **DC-4**: Default `mode: 'detect'` responses are byte-identical to v0.5c/v0.5d; `bench:latency:hr` & `bench:latency:web` show no regression.
- **DC-5**: `bench:deception-lint` reports 0 violations across all persona and fake-success fixtures.
- **EV real-agent measurement (Issue #11)**: Only after real-agent testing demonstrates believability (target ≥50% misclassified as real by controlled agents) may README/positioning mention "fake-success believability"; before that, claims remain strictly factual.

---

## 7. Docs & Rollout

- **Off by default**: requires `mode: 'trap'`, `deception.fakeSuccess.enabled: true`, and explicit `routes: ['D2']` / `['D5']`.
- **Docs to update upon implementation**: `README.md` + 5 translations (`zh-CN`, `zh-TW`, `ja`, `ko`, `es`), `CHANGELOG.md`, `docs/positioning.md`, `docs/deception.md`, `docs/roadmap.md`, `docs/plan-v0.5-v0.7.md`, `docs/threat-model.md`.
- **Approval gate before any v0.6 runtime commit**:
  - [ ] Issue #11 real-agent evaluation budget approved and baseline run recorded.
  - [ ] Maintainer (Dan) approves this RFC & safety assessment.
  - [ ] Maintainer (Dan) explicitly approves enabling opt-in fake-success implementation for v0.6.
