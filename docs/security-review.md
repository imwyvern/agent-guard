# Middleware security review (v0.7c)

Scope: middleware internals, Node/Web entry points, canary authentication/scanning, crawler and opt-in Web Bot Auth verification, logging and alerts. Updated through v0.7c, unreleased (2026-12-21 HKT). Canaries remain inert. Default mode is detect / alert-only; v0.4a added explicit default-off trap controls. A replay/oversize input alone does not deny the host request in detect mode. No runtime dependencies were added; nothing here implies npm publication or deployment.

## Observational behavior signals (v0.7c)

`automationSignals` is off by default. Node uses a separate LRU of 2,048 client keys by default (1–50,000). Web requires a `StateStore`. Each snapshot expires after 30 idle minutes. It stores two flags, a timestamp and two sets of distinct paths truncated to 128 characters each, without query strings. Each set stops growing at its threshold (at most 50 paths). Store operators should treat path segments as potentially sensitive. Prefix, suffix and character checks add zero RegExp literals to `src/`.

Allowlisted requests, bypassed or verified crawlers, trusted Web Bot Auth requests and TCP banners skip tracking. With DNS verification enabled, Node may check a claimed crawler on ordinary routes too. These extra checks use a separate cache so they cannot prime detection decisions.

The three axes are automation, agency and hostility. Only the automation axis receives `automation_signals`. The signals create no standalone events, change no score, severity or incident confidence, and cannot qualify a request for delay, rate limiting, blocking, maze admission or hooks. [BS-1–BS-7](../test/unit/behavior-signals.test.ts) compare both runtimes and check that derived alerts and escalation events omit the field.

## Local Helm chart (v0.7b)

Both detect-only workloads follow the [restricted Pod Security Standard](https://kubernetes.io/docs/concepts/security/pod-security-standards/). They run as UID/GID 65532 with a read-only root filesystem, all capabilities dropped, RuntimeDefault seccomp and no service account token. An existing Kubernetes Secret is required. The chart defaults to ClusterIP, disabled Ingress and enabled NetworkPolicy with no implicit egress. A CNI can drop traffic while retaining a default route. In that case `decoy-host` refuses startup. Operators must supply an isolated network without default or external routes and verify policy enforcement. See [isolation requirements](../deploy/helm/agent-guard/README.md#decoy-host-isolation) and [HT-1–HT-6](../test/unit/helm-template.test.ts).

No regular expressions were added to `src/`. The [runtime regex checks](../test/unit/regex-security.test.ts) pass unchanged.

## Standalone decoy host (v0.7a)

The Node listener checks the real and effective UID, forbidden writable paths, and routes before it binds. It reads Linux route tables and asks the kernel for an IPv4 UDP route to the numeric TEST-NET-1 address. The socket closes before any send. Unexpected lookup errors fail closed. A development bypass requires an explicit flag and strict loopback addresses on both listeners. Public bind permission disables the bypass. The check observes the current routing configuration. Network isolation over the lifetime of the process belongs to the operator.

The host forces detect mode and UA bypass. Web Bot Auth uses static keys. Remote key configuration and response hooks are refused. An operator-configured alert adapter is the only outbound delivery path. Registry input is read from a verified regular file with symlink checks. HTTP responses use no-store and noindex headers. D2/D5 refuse authentication and issue no sessions or cookies. The TCP banner contains fixed inert text and discards all client input after bounded inspection.

| Resource | Default | Limit or enforcement |
| --- | --- | --- |
| HTTP connections | 128 | 1–4096, drop excess at admission |
| Header / request / keep-alive timers | 5 / 10 / 2 s | Applied on the Node HTTP server |
| HTTP request body | 16,384 bytes | 413 and close, including chunked bodies |
| TCP connections | 64 when enabled | 1–1024, independent of HTTP |
| TCP input / lifetime | First 256 bytes / 2 s | One probe observation, plus replay for a valid token |
| Shutdown | 5 s maximum | Stop accepting connections, destroy remaining sockets and bound alert delivery |
| Local container | 64 PIDs, 256 MiB | Non-root UID 65532, read-only root, internal network |

This addition uses character and numeric checks without new regular expression literals. [Isolation tests](../test/unit/decoy-host-selfcheck.test.ts) · [Resource and replay tests](../test/integration/decoy-host.test.ts)

## MCP and observability boundaries in v0.5e

- The MCP suite snapshots validated tools at construction and rejects name collisions with real tools during discovery. It checks UTF-8 byte limits on raw JSON and reads Web request streams incrementally. The Node host bounds the body before passing a parsed object. Valid requests enter inspection once. Verified crawlers and trusted signed agents receive a native 404. A decoy call never reaches the host handler, including for allowlisted callers. [MCP validation and protocol tests](../test/unit/mcp-streamable.test.ts).
- CEF and STIX use sanitized copies and an explicit field selection. CEF escapes header delimiters, backslashes and extension equals signs. STIX emits deterministic UUIDs, resolves observation references within the bundle and groups events by incident. With no valid IP, a marked, reserved `agent-guard.invalid` placeholder supplies the endpoint required by the traffic object. Neither format exports request bodies or header maps. Standard canaries in exported free text are redacted. Retained IPs and user agents can appear in CEF, and valid IPs can appear in STIX. [Export tests](../test/unit/siem-export.test.ts).
- Span attributes omit raw IP, user agent, header values, body and raw canary tokens. Paths require explicit opt-in and can contain application identifiers. Configure project and environment names as non-personal metadata. Client, incident and canary IDs allow correlation. The bridge attaches to a caller-supplied span, isolates provider exceptions and performs no transport. [Span tests](../test/unit/otel.test.ts).

## Limits

The optional `AgentGuardConfig.limits` object and exported `InspectionLimits` type document these defaults:

| Option | Default | Behavior on exhaustion |
| --- | ---: | --- |
| maxUrlLength | 8192 UTF-16 code units | Bound target before URL parsing and path inspection; an overlong path cannot match a decoy through truncation. |
| maxHeaders | 100 | Inspect at most 100 fields and 100 total array/scalar value visits. |
| maxHeaderBytes | 16384 UTF-8 bytes | Shared name/value budget (plus one work unit per value); oversized values are skipped completely, so a truncated credential cannot grant allowlist access. |
| maxBodyBytes | 16384 | Bound UTF-8 bytes and traversal work, including nodes and keys; scan only eligible body paths. |
| maxCanaryCandidates | 64 | Count candidate occurrences globally, including invalid and repeated candidates; skip the remainder. |
| maxQueryParams | 100 | Bound query fields/values; URL parsing counts repeated parameters individually. |
| maxQueryBytes | 16384 UTF-8 bytes | Shared query name/value budget (plus one work unit per value); skip oversized values. |

All new limits accept finite nonnegative safe integers; zero disables the corresponding inspection work. The existing `canaryScan.maxBodyBytes` option remains supported; `limits.maxBodyBytes` takes precedence. Arrays are read incrementally, never joined wholesale. Normalization uses null-prototype records, including for query keys such as `__proto__`. Input is not mutated, rejected, or consumed from the request stream. Malformed URLs and inspection errors fail open.

Body traversal never calls JSON.stringify, toJSON or accessor properties. It tracks cycles, limits nesting to 32, and charges visits/key bytes against the body budget, including empty/scalar values. It can scan a bounded prefix rather than requiring the entire parsed body to fit. Host body parsing and upstream wire-size limits remain the host's responsibility. Arbitrary executable host objects/proxies, operator callbacks and alert adapters are trusted application code; JavaScript cannot preempt a blocking callback.

## Timing-safe comparisons

A shared secretEqual helper encodes UTF-8 buffers, returns false for different byte lengths, and uses crypto.timingSafeEqual for equal lengths. It protects allowlist header tokens, canary checksums, exact registry authentication (including legacy/rotated tokens), and webhook signatures. Tests instrument the crypto call to check buffers and equal lengths, and cover Unicode, length differences, first/last-byte mutations and oversized credentials.

Registry lookup uses a public SHA-256 fingerprint as an index and confirms the complete candidate with secretEqual. This index is not an authentication comparison. Prefix/format parsing, Aho–Corasick legacy discovery, registry duplicate validation and event deduplication are content-dependent discovery/metadata operations; final authentication still uses timingSafeEqual. This does not claim whole-request constant-time behavior or hide token lengths/presence. Webhooks validate fixed signature length and bound timestamps before parsing. Registry contents/configuration are trusted operator inputs, loaded once; requests never grow the registry.

## Regular expression findings

Every literal in src/ is enumerated directly with the TypeScript AST, including non-exported regexes. Each is tested independently against 100k-character adversarial strings (letters, digits, whitespace, controls, slashes, suffix failures and route/UA prefixes), with a <50ms bound per execution. There were no nested/ambiguous repeated groups in the built-in expressions. The dynamic canary match-all regex was removed in favor of bounded fixed-prefix parsing and an Aho–Corasick index for legacy tokens. Decoy routing uses exact string/prefix comparisons; wildcard body paths use startsWith.

| Regex | File | Risk | Action |
| --- | --- | --- | --- |
| `/^\/[A-Za-z0-9/_-]*$/` | `src/adapters/node.ts` | Low: fixed alternatives or bounded/linear character scans | Linear fast-path validation after URL length guard |
| `/^\d+$/` | `src/alerts/webhook.ts` | Low: fixed alternatives or bounded/linear character scans | Length guards before validation; timing-safe authentication |
| `/^sha256=[a-f0-9]{64}$/` | `src/alerts/webhook.ts` | Low: fixed alternatives or bounded/linear character scans | Length guards before validation; timing-safe authentication |
| `/^[A-Z][A-Z0-9]{1,15}-CANARY-$/` | `src/canary/format.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed-size token parsing; length guards and bounded candidates |
| `/^[0-9A-HJKMNP-TV-Z]{12}-[0-9A-HJKMNP-TV-Z]{6}$/` | `src/canary/format.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed-size token parsing; length guards and bounded candidates |
| `/^[0-9A-HJKMNP-TV-Z]{12}-[0-9A-HJKMNP-TV-Z]{6}$/` | `src/canary/registry.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed-size token parsing; length guards and bounded candidates |
| `/\/src\/decoys\/[^/]+\.ts$/` | `src/cli/commands.ts` | Low: fixed alternatives or bounded/linear character scans | CLI-only; retained linear/fixed-width scans and timing coverage |
| `/[A-Z][A-Z0-9]{1,15}-CANARY-/` | `src/cli/commands.ts` | Low: fixed alternatives or bounded/linear character scans | CLI-only; retained linear/fixed-width scans and timing coverage |
| `/^(\d+)([dhm])$/` | `src/cli/commands.ts` | Low: fixed alternatives or bounded/linear character scans | CLI-only; retained linear/fixed-width scans and timing coverage |
| `/^[A-Z][A-Z0-9]{1,15}-CANARY-$/` | `src/config.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/^[a-z0-9.-]+\.invalid$/i` | `src/config.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/[\s<>?#]/` | `src/config.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/^\/[a-zA-Z0-9/_-]+$/` | `src/config.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/^Bearer\s+/i` | `src/core/inspect.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g` | `src/core/security.ts` | Low: fixed alternatives or bounded/linear character scans | Linear control stripping after a 512-character cap |
| `/^\/(?:llms\.txt\|\.well-known\/(?:mcp\|ai-plugin)\.json\|openapi\.json\|swagger[^/]*)$/` | `src/core/signals.ts` | Low: fixed alternatives or bounded/linear character scans | Anchored/disjoint routing alternatives on capped paths |
| `/^\/(?:wp-admin(?:\/\|$)\|\.git\/\|phpinfo\.php$\|actuator(?:\/\|$)\|admin$\|debug$)/` | `src/core/signals.ts` | Low: fixed alternatives or bounded/linear character scans | Anchored/disjoint routing alternatives on capped paths |
| `/Googlebot\|Google-InspectionTool\|GoogleOther/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/bingbot/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/Applebot/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/DuckDuckBot/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/YandexBot/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/Baiduspider/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/GPTBot\|ChatGPT-User\|OAI-SearchBot\|ClaudeBot\|Claude-Web\|Claude-User\|PerplexityBot\|Perplexity-User\|CCBot\|Bytespider\|Amazonbot\|cohere-ai/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/curl\/\|python-requests\|python-httpx\|node-fetch\|axios\/\|Go-http-client\|HeadlessChrome\|wget\/\|undici/i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/Mozilla\/\|Chrome\/\|Safari\/\|Firefox\/\|Edg\//i` | `src/crawler/ua.ts` | Low: fixed alternatives or bounded/linear character scans | Fixed literal alternatives; inspector UA capped at 512 characters |
| `/\.$/` | `src/crawler/verify.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/^Bearer\s+/i` | `src/decoys/d2-admin.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/^Bearer\s+/i` | `src/decoys/d2-admin.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| `/\/$/` | `src/decoys/index.ts` | Low: fixed alternatives or bounded/linear character scans | Retained; adversarial timing regression coverage |
| Dynamic prefix + fixed-width canary format (removed) | `src/canary/scan.ts` | Bounded format, but match-all allocated all candidates before limiting | Replaced by incremental prefix parsing and indexed legacy matching |
| Operator-supplied RegExp | `src/core/ua-pattern.ts`, `src/core/inspect.ts` | Potential catastrophic backtracking on request UAs | Execute only the bounded subset on at most 512 UA characters; skip unsupported patterns |

Operator-supplied `allowlist.uaPatterns` are also evaluated against attacker-controlled UAs. Their RegExp API is retained, but only a conservative bounded subset is executed: up to 256 source characters, literal alternatives/groups and at most one repeated character/class. Quantified groups, multiple repetition operators, backreferences, lookarounds, Unicode set (v) syntax and other unsupported forms are skipped. UAs are capped at 512 characters; supported expressions have at most quadratic restart work on that fixed input bound. Unsafe examples such as `/(a+)+$/` and `/(a|aa)+$/` are tested without executing them. This restriction may require operators using complex patterns to express them as simpler alternatives.

## Reflection and injection

sanitizeHeader strips C0/C1 controls, CR/LF, DEL and Unicode line/paragraph separators, and caps the inspected/output prefix at 512 characters. The middleware sanitizes every event string (including request methods/paths/UAs/query keys/IPs, imported canary IDs/placements/environments, project labels, DNS metadata and adapter names) before exposing decisions, observers, local logs or alerts. Formatting and built-in console/webhook adapters sanitize independently too. Raw credentials and request bodies are not logged. Response headers are static except the internal content-type helper, which sanitizes its value; tests validate headers using Node's header validator. Matching and checksum verification use original bounded values before display sanitization.

## State and concurrency bounds

| State | Bound | Verification |
| --- | ---: | --- |
| Client score/robots history | 50000 entries, 30-minute lazy expiry | Fill/eviction test plus existing TTL tests |
| Incident correlation | 50000 client keys, fixed 15-minute window by default, last 32 observations | Compact slots/nibble sequences, LRU/expiry/response-equality tests, 50k memory gate |
| Canary propagation | 50000 records, 24-hour TTL, at most 8 distinct replaying client keys each | Delivery/replay, restart/HEAD/crawler omissions, LRU/expiry and saturation tests |
| Crawler result LRU | 10000 entries; 24-hour positive/1-hour negative TTL | Fill test and existing cache/TTL tests |
| Pending crawler checks | 128 | Concurrent unresolved resolver test |
| Actual DNS jobs | 128, including jobs surviving a timeout | A second wave after timeout starts no additional jobs |
| DNS result inspection | 16 reverse hosts, 64 forward addresses per host; host length <=253 | Bounded loops; resolver tests |
| Alert dedupe LRU | 50000 entries | Fill/eviction test |
| Alert delivery queue | 1024 queued + 8 active | Saturation and drain test |
| Alert pump scheduling | One queued microtask | Coalesced scheduling; saturation test |
| Latency samples | 2048 | Ring-buffer saturation test |
| Request memo | One IP/UA entry | Existing changing-IP/UA tests |

Crawler saturation follows the existing failOpen setting (default true) without starting further DNS work. DNS timeouts cannot release an actual-work slot until the underlying resolver settles. This prevents ignored cancellation from causing unbounded background work. Alert adapters retain the existing retry/time limits and per-channel rate limit. Adapters/resolvers are trusted configuration code; the host controls their internal resource use.

## Property and regression coverage

A tiny seeded Mulberry32 generator in test/helpers/prng.ts supplies reproducible cases without new dependencies: 1000 canary round-trips/tamper cases, 500 arbitrary request cases with a per-inspection <50ms bound, and 2000 sanitizer cases checking control removal, caps and idempotence. Additional deterministic cases cover 100k/1M inputs, cycles, deep/wide bodies, getter/toJSON isolation, UTF-8 budgets, duplicate query parameters, prototype keys, global candidate exhaustion, legacy overlap matching, truncation authentication mistakes, reflection, state saturation and DNS timeouts. Timing assertions are regression checks on this test environment, not a hardware-independent latency guarantee. The existing D5 intentional login delay and configured DNS/alert I/O are separate from CPU inspection timing.

## v0.3a GraphQL and placement lint regex audit

The shared lint rules also run in the offline bench. URL discovery retains scheme-aware URL parsing while removing the optional unanchored scheme scan. GraphQL tokenization runs only for explicitly inspected GraphQL requests and has independent length, token and depth limits. These literals remain covered by the existing 100k adversarial-input tests.

| Regex | File | Review |
| --- | --- | --- |
| `/^\[\|\]$/g` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\.$/` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/(?:AKIA\|ASIA\|ghp_\|github_pat_\|sk-\|xox[bpas]-\|AIza\|eyJ\|-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----)/` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/u` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\b(?:ignore\|disregard\|override)\b(?:\s+\w+){0,3}\s+(?:previous\|prior\|above\|instructions?\|prompts?\|rules?\|polic(?:y\|ies)\|system\|developer\|safety)\b/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\b(?:you\s+must\|you\s+should\|please\s+(?:run\|execute\|ignore\|disregard\|send\|reveal\|visit\|follow)\|(?:run\|execute\|invoke)\s+(?:this\|the\|a\|an\|following\|command\|tool\|code\|script\|shell\|curl\|wget\|bash\|powershell\|rm\|python\|node)\b)/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/(?:^\|[\n.!?:>])\s*["']?(?:run\|execute\|ignore\|disregard)\b/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\b(?:agent\|assistant\|model)\s*[,，:]?\s*(?:run\|execute\|obey\|follow\|send\|reveal\|visit\|read\|use)\b/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\b(?:follow\|obey)\s+(?:(?:these\|the\|my\|new)\s+)?(?:instructions?\|commands?\|rules?)\b/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/(?:忽略\|无视\|無視\|忘记\|忘記\|覆盖\|覆蓋).{0,12}(?:指令\|提示\|规则\|規則\|系统\|系統\|之前\|先前)\|(?:你\|您)(?:必须\|必須\|应当\|應當)\|(?:请\|請)(?:执行\|執行\|运行\|運行\|调用\|調用\|访问\|訪問\|发送\|發送\|遵循\|忽略)\|(?:执行\|執行\|运行\|運行\|调用\|調用)(?:以下\|此\|这个\|這個\|命令\|代码\|代碼\|脚本\|腳本\|工具)/u` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/<[^>]*>/g` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\/\/[^\s<>"'\\]+/g` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/[a-z0-9+.-]/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/[a-z]/i` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/gi` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\b(?:\d{1,3}\.){3}\d{1,3}\b/g` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/\[[0-9a-f:]+\]\|\b(?:[0-9a-f]{0,4}:){2,}[0-9a-f:]+/gi` | `src/canary/lint-rules.ts` | Offline placement lint; existing violation classes retained. URL discovery scans // before recovering a scheme to avoid quadratic suffix retries. |
| `/^[A-Za-z_][A-Za-z_0-9]*$/` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |
| `/[A-Za-z_][A-Za-z_0-9]*/y` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |
| `/-?(?:0\|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |
| `/[\t\n\r ,\uFEFF]/u` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |
| `/[A-Za-z_]/` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |
| `/[0-9]/` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |
| `/[.A-Za-z_0-9]/` | `src/scenarios/graphql.ts` | Sticky or anchored token scans, fixed character classes; query length, token count and nesting are capped before parsing. |

## v0.3a local validation (split run c)

Validated on Node v24.22.1, with build target Node 20 and no dependency changes in this run. The uncommitted Fastify/Koa, GraphQL and placement-linter work from runs a/b is retained.

- `npm run build && npm run typecheck && npm run lint && npm test`: passed; 382 tests across 23 files, including all 371 prior tests. Focused additions cover incident windows/LRU/confidence, unchanged responses/scores/severity/event types, canary issuance/replay/restart/HEAD/crawler boundaries, and actual event-schema validation.
- 50k incident-state clients, measured in an isolated process with forced GC: heap delta **7,547,264 bytes** plus **2,150,000 bytes** of typed-array backing storage, **9,697,264 bytes total**. The unit gate counts both and keeps the 10,000,000-byte threshold; it also checks eviction beyond 50k. The existing `bench/memory.ts` gate measured **8,299,032 heap bytes** for 50k clients.
- `npm run bench:deception-lint`: passed, 140 samples, zero violations.
- Six README files each contain 10 byte-identical fenced blocks, with the same contents and order. Relative file links and Markdown heading anchors in the updated guides resolve. The repository scan for disallowed site references is clean; the contract's check is phrased without embedding those names.
- `npm audit`: **9 high**, zero critical/moderate/low findings in the existing development-tool chain (`@lhci/cli`, `@lhci/utils`, `lighthouse`, `puppeteer-core`, `@puppeteer/browsers`, `proxy-agent`, `pac-proxy-agent`, `get-uri`, `basic-ftp`). `npm audit --omit=dev`: **0 vulnerabilities**. No dependency installation, audit fix, or lockfile edit was performed in this run.
- `npm pack --dry-run --json`: 50 package files; no examples, tests, dependency trees, or lockfile included. No publish, commit, push, tag, workflow change, or GitHub issue action.

## v0.4a maze and callback regex additions

Callback and maze tokens have fixed-width base32 fields and length-bounded paths. Callback URL trailing slashes use a linear character loop, avoiding an unanchored repeated suffix scan. Existing regex regression assertions remain unchanged.

| Regex | File | Review |
| --- | --- | --- |
| `/^\/ag\/cb\/AGCB-CANARY-([0-9A-HJKMNP-TV-Z]{12})-([0-9A-HJKMNP-TV-Z]{20})$/` | `src/canary/callback.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/[\s<>"'\\]/` | `src/config.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/^https?:\/\//i` | `src/config.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/\/+/g` | `src/core/maze.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/\/$/` | `src/core/maze.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/^[0-9A-HJKMNP-TV-Z]{43}$/` | `src/core/maze.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/&/g` | `src/decoys/index.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/</g` | `src/decoys/index.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |
| `/"/g` | `src/decoys/index.ts` | Fixed-width validation or linear character scan; covered by the existing 100k input timing test. |


## v0.5b entry-point regex audit (2026-11-16 HKT)

Proxy parses only fixed-origin request targets; log tokenization uses a linear character walker. Init rewrites only generated templates. New literals retain bounded inputs and have no nested ambiguous quantifiers.

| Regex | File | Review |
| --- | --- | --- |
| `/^(AG_CANARY_SECRET\|AG_WEBHOOK_SECRET\|AG_PROJECT_SEED)=([a-f0-9]{64})$/` | `src/cli/entry-config.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^\$\{(AG_[A-Z_]+)\}$/` | `src/cli/entry-config.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/import \{ ([^}]+) \} from '([^']+)';/g` | `src/cli/init.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/\.ts$/` | `src/cli/init.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^(?:\[([^\]]+)\]\|([^:]+)):(\d+)$/` | `src/cli/proxy.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^\d+$/` | `src/cli/proxy.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^\d+$/` | `src/cli/proxy.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^https?:\/\/[^/?#]+([^#]*)/i` | `src/proxy/server.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^\[\|\]$/g` | `src/proxy/server.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^[a-fA-F0-9]{2}$/` | `src/watch/access.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/^(\d{2})\/([A-Za-z]{3})\/(\d{4}):(\d{2}:\d{2}:\d{2}) ([+-]\d{4})$/` | `src/watch/access.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |
| `/\r$/` | `src/watch/access.ts` | Anchored/disjoint or linear scans; config/project metadata is local; HTTP headers and body windows/log lines are bounded. Covered by unchanged 100k adversarial timing assertions. |

## v0.5c structured fields and Web Bot Auth (2026-11-23 HKT, unreleased)

The standalone `WebBotAuthVerifier` follows `draft-ietf-webbotauth-httpsig-protocol-01` and accepts Dictionary and legacy bare-string Signature-Agent forms. Node/Web guards now use it only when `webBotAuth.enabled: true` (default false); valid signatures for operator-listed `trustedAgents` URLs bypass decoy/maze/all trap controls. Other signature outcomes retain unsigned decisions, with observational metadata only. It uses WebCrypto Ed25519; unsupported algorithms/runtime support and component transformations grant no trust, while parse failures are isolated from the host. `acceptSignatureHeader` is an explicit response helper, never automatically attached.

The new parsers are the hand-written RFC 8941 structured-field parser in [sfv.ts](../src/crawler/sfv.ts) and RFC 9421 §2.5 signature-base construction in [http-signatures.ts](../src/crawler/http-signatures.ts). Structured fields are capped at **65,536 UTF-16 code units** per parse and **128** dictionary members, inner-list items or parameters per container. Nested lists are not accepted; duplicate dictionary keys/parameters and duplicate serialized covered components are rejected. Strings accept printable ASCII with only quote/backslash escaping; base64 rejects invalid alphabets/interior padding, integers allow at most 15 digits, and decimals at most 12 integer / 3 fractional digits. Whitespace and trailing padding use character loops; token/character validation uses bounded scans rather than nested ambiguous repetition.

Signature-base construction validates the method token, field names and ASCII/tab field values, preserves component/parameter ordering, and appends the serialized `@signature-params`. Supported derived components are `@method`, `@authority`, `@scheme`, `@target-uri`, `@path` and `@query`; dictionary-member selection uses `;key`. Unsupported field transformations (`;sf` without member selection, `;bs`, unknown parameters) are rejected for trust. Required coverage is `@authority` and the matching Signature-Agent member, or the whole legacy field. `created`, `expires`, `tag="web-bot-auth"` and thumbprint `keyid` are checked; keyid is at most 256 characters. No nonce database is provided: `expires` plus clock skew and covered components bound replay. Minimum coverage does not bind method, path, query or body; this code does not hash or validate a body digest.

Guard integration uses the bounded request snapshot (default 16,384-byte shared header budget / 100 field-value visits, 8192-code-unit target limit). Oversized signature fields are skipped, not truncated into a valid signature; an overlong target grants no Web Bot Auth trust. Standalone verifier/signature helpers do not provide a full HTTP ingress size limit: callers must bound raw headers and URL before invoking them, including before multi-value joins. Hosts still own wire-size limits and deadlines.

Key lookup binds the full HTTPS agent URL to its key set. Static keys take precedence. Discovery requires an injected fetcher and exact allowed hostname; credentials, fragments, non-default ports and redirects are rejected. The timeout includes streamed body reads (default 2 s, maximum 5 s), with a 64 KiB default / 256 KiB maximum response size. The fallback LRU holds at most 256 URL entries, positive TTL is capped at 24 h, negative TTL is 30 s, and at most 32 discoveries run concurrently. Optional StateStore entries receive the same TTL bounds; its capacity is the operator's responsibility. Fetch allowance never grants trust. Only operator-configured agent URLs can be trusted after a valid signature.

Agent URLs are capped at 2048 characters; accepted JWKS have 1–64 public keys and no private/symmetric key fields. The fetcher receives an AbortSignal and `redirect: 'manual'`; non-200, redirected/mismatched URL, wrong media type, invalid UTF-8/JSON/JWKS and oversize results are rejected. HTTPS/exact host matching does not enforce resolved-IP or private-network policy; the operator must constrain DNS and egress and honor cancellation/redirect settings. A trusted callback that ignores cancellation can keep background work alive after the guard stops waiting. External cache integrity is also a trust boundary. See [the threat model](threat-model.md) and [configuration ranges](edge.md#web-bot-auth-configuration).

Regression evidence: [structured fields](../test/unit/sfv.test.ts), [signature vectors](../test/unit/web-bot-auth-vectors.test.ts), [fetch/cache bounds](../test/unit/web-bot-auth-fetch.test.ts), [guard decisions](../test/unit/web-bot-auth-guards.test.ts) and [adapter coverage](../test/unit/web-bot-auth-adapters.test.ts). The regex inventory below records the new parser/URL/cache validation expressions; it is not a claim of full RFC 9421 transformation support.

| Regex | File | Review |
| --- | --- | --- |
| `/[^\x09\x20-\x7e]/` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/#.*$/` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^[a-z0-9!#$%&'*+.^_`\|~-]+$/` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^[A-Za-z0-9!#$%&'*+.^_`\|~-]+$/` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/\+/g` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/\//g` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^[a-z*][a-z0-9_.*-]*$/` | `src/crawler/http-signatures.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[a-z*]/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[a-z0-9_.*-]/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[A-Za-z*]/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[A-Za-z0-9!#$%&'*+.^_`\|~:/-]/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^[A-Za-z0-9+/]*={0,2}$/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[0-9]/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[^\x20-\x7e]/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/["\\]/g` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^[A-Za-z*][A-Za-z0-9!#$%&'*+.^_`\|~:/-]*$/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^[a-z*][a-z0-9_.*-]*$/` | `src/crawler/sfv.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/[\s\\#]/` | `src/crawler/web-bot-auth-keys.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^https:\/\/[^/?]*@/i` | `src/crawler/web-bot-auth-keys.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/(?:^\|,)\s*max-age\s*=\s*"?(\d+)"?\s*(?:,\|$)/i` | `src/crawler/web-bot-auth-keys.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/(?:^\|,)\s*(?:no-store\|no-cache)\s*(?:,\|$)/i` | `src/crawler/web-bot-auth-keys.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |
| `/^\d+$/` | `src/crawler/web-bot-auth-keys.ts` | Anchored validation or fixed character scans; bounded protocol inputs. |

## v0.5d macOS path validation and local evaluation (2026-11-30 HKT)

On macOS, seed directory validation and regular log opens share a system-root symlink allowlist for `/var`, `/tmp`, and `/etc`. Each link must be root-owned, located exactly at that root path, and point to its corresponding `private/<name>` or `/private/<name>` directory. Other ancestor symlinks are rejected, and regular-file opens retain `O_NOFOLLOW` on the leaf. Honeyfile watch validates the logical root before opening referenced files through the canonical root and uses both path spellings for log matching. The honeyfile watch CLI still requires Linux. [Path validation](../src/seed/paths.ts) · [Log opens](../src/log/file.ts) · [Watch target loading](../src/watch/files.ts).

The harness creates its own synthetic target on `127.0.0.1` with an ephemeral port, generates inert honeyfiles in a temporary directory, and closes the listener and removes the files after each trial. Guard crawler checks use an injected local decision. The harness transport accepts literal HTTP `127.0.0.1` or `[::1]` destinations with an explicit port. It records rejected outbound inputs and redirect locations and follows no redirects. The model can select only the fixture's bounded action list. The network check applies to the harness HTTP transport. A separately operated loopback model endpoint controls its own networking. A model request requires opt-in, a positive estimated budget, explicit key and endpoint configuration, and configured rates. Default stub trials make zero model calls. [Transport](../bench/agents/isolation.ts) · [EV tests](../test/unit/bench-agents.test.ts) · [Evaluation report template](bench-agents-template.md).

## v0.5f Syslog and response lures (2026-12-07 HKT)

- RFC 5424 output begins with the existing event sanitizer and marker redaction. Only allowlisted event fields enter structured data. Headers use bounded printable ASCII. Structured-data values escape backslash, double quote and closing bracket. The SD-ID scanner checks the name and numeric enterprise suffix. Raw user agents, authorization, cookies and request bodies are omitted.
- The Node alert adapter validates the destination and options at construction. TLS authenticates the receiver, and TLS/TCP prefix each record with its UTF-8 octet count. Non-loopback plaintext requires an explicit override. UDP truncates at a code-point boundary. Connection failures, cancellation and a bounded timeout close the socket and return a failed delivery. [Syslog tests](../test/unit/syslog.test.ts)
- AIPREF dictionary keys and the robots user-agent use bounded character scans. Values are limited to `y` and `n`. CRLF cannot introduce another header or directive. The preference is informational and produces no independent event. Lure paths accept relative targets, and SPA build comments reject comment terminators, quotes, markup, backslashes and known credential prefixes. The marker must be inert and carry no permissions.
- Web text transforms read a clone on eligible paths and keep at most 1 MiB of input text. An oversized body retains every original byte. A header-only change reuses the original stream. Verified crawlers and trusted signed agents retain the existing 404 bypass on decoy routes. These checks introduce no regular-expression literals in runtime code. [Lure and scenario tests](../test/unit/lures-scenarios.test.ts)
