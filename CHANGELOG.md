# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [SemVer](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- 2026-12-21 (HKT)，v0.7c 为 Node 与 Web 新增默认关闭的 [`automationSignals`](docs/edge.md#automation-signals)。`no_static_assets`、`skipped_robots` 和 `head_options_enum` 仅附在既有事件的 `automation_signals` 字段中，不提高分数、严重级别或事件置信度，不触发 trap 或 hooks。Web 需要 `StateStore`。[BS-1～BS-7 验收](test/unit/behavior-signals.test.ts)

- 2026-12-14 (HKT)，v0.7b 新增 [E-5 本地 Helm Chart 源码模板](deploy/helm/agent-guard/README.md)与 [HT-1～HT-6 验收](test/unit/helm-template.test.ts)。支持固定上游 `proxy` 和无上游的隔离 `decoy-host`。默认 ClusterIP、非 root、只读根文件系统和 NetworkPolicy，须提供已有 Secret。隔离主机要求无默认路由的 CNI 环境。模板仅随 git 提供，未发布 Chart、镜像或 npm 包。

### Changed

- 2026-12-09 (HKT)，v0.7a（unreleased）新增 Node 独立诱饵主机、零发包隔离自检和本地 Compose 源码模板。现在可以从业务机 seed 文件的读取记录，追踪到隔离主机上的凭据回放、原始 placement 与签名告警。HTTP、MCP、GraphQL 和可选 TCP banner 均受资源上限约束。D2/D5 继续拒绝认证。[操作指南](docs/decoy-host.md)

- 2026-12-07 (HKT)，v0.5f（unreleased）加入 RFC 5424 导出与 Node `syslogAdapter`（TLS、TCP、UDP）。Node 与 Web/Edge 均支持可选的 robots、HTML、`llms.txt` 变换和 AIPREF `Content-Usage` 偏好头。新增 `spaBundleComment` 构建辅助器、[SPA 登录](docs/scenarios/spa-auth.md)与[文档站](docs/scenarios/docs-site.md)场景指南。

- 2026-12-04 (HKT)，v0.5e（unreleased）：Node 与 Web 的 inspect context 支持自定义 MCP 工具列表，Web 入口也导出 GraphQL helpers。`report` 共用原有时间窗，默认输出 Markdown。
- 2026-11-30 (HKT)，v0.5d（unreleased）：macOS 路径校验允许经过验证的 `/var`、`/tmp`、`/etc` 系统根级软链，honeyfile 日志匹配接受逻辑路径与真实路径。六语 README 同步 #11 自检、#9 假成功 RFC 与书面安全评估草案。macOS Docker 29.5.2 的 DI-8f 宿主机端口发布问题待维护者批准修复。见[安全评审](docs/security-review.md)和[分发记录](docs/distribution.md)。
- 2026-11-23 (HKT)，v0.5c（unreleased）：Node / Web 核心与全部适配器接入 Web Bot Auth 信任判断；只有验签成功且 Signature-Agent URL 列入 `trustedAgents` 才绕过 decoy / maze / 全部 trap，事件为 `crawler_bypass`、`ua_class: verified_crawler` 并附 `web_bot_auth` 元数据。不可信、无效或 unsupported 签名的决策与未签名请求一致；原有 crawler / allowlist 策略保留。同步六份 README、路线图、分发、Edge 与安全边界；Helm 仍 planned，真实 agent 评测 #11 尚未运行、预算待定。未发 npm、未部署或发布 Worker。
- 2026-11-23 (HKT)：延迟门禁改为多次运行中位数：`bench:latency:hr` 按 `HR_OUTER_RUNS`（默认 3，每次重启服务器）次独立外层运行的 Δ 中位数判定并报告最小–最大范围与每次取值，任一外层运行有错误即失败；`bench:latency:web` 的运行次数可由 `WEB_RUNS`（默认 5）配置并报告范围。阈值不变（Δp50 ≤200 µs、Δp99 ≤1000 µs、heap ≤10 MB）。新增 [docs/bench-gate.md](docs/bench-gate.md) 及 README / 五语译本说明。
- 2026-11-23 (HKT)：`.github/dependabot.yml` 忽略 `typescript` 与 `graphql` 的 semver-major 更新（需单独评审迁移）；dev-dependencies 分组仅合并 minor / patch，其余 major 更新单独成 PR。关闭捆绑 TypeScript 7 / graphql 17 的 Dependabot PR #14（未合并）。非 CI 工作流，未新增 GitHub Actions。
- 2026-11-23 (HKT)，v0.5b 第二批（unreleased）：同步 README 与五语译本、distribution、plan、roadmap、positioning 与 community 的 E-2 / DI-8 状态与证据；区分本地源码模板与已发布产物，注明容器绑定和宿主机回环端口边界、只读根文件系统不依赖 --init-secrets、网关保留 noindex / robots 与 crawler 豁免。Workers 模板 / Helm、真实 agent 评测仍 planned；无运行时改动，未发布镜像/npm、未打 tag、无新增 CI。
- 2026-11-16 (HKT)，v0.5b 第一批（unreleased）：同步 README/五语译本、distribution、plan、roadmap、positioning、threat model 与 community；明确代理进入数据通路的固定目标/头处理/有界 body/绑定边界、日志缺少头/body 与未验证 UA。E-1/E-3/E-4 已实现；Docker、Workers 模板/Helm 与真实 agent 评测仍 planned。未发 npm、未打 tag、无新增 CI。
- 2026-11-11 (HKT)，v0.4b（unreleased）：README 与 zh-CN / zh-TW / ja / ko / es 五语译本加入 Edge 支持/降级矩阵与一致的接入示例；同步路线图、核心分层、威胁模型、社区与分发边界。无 StateStore 时 incident / rateLimit / block / timing / maze 会话准入自动关闭并警告；`memoryStore()` 仅单 isolate；Web 默认 `ua-bypass`（未验证、无 DNS / DoH）、无 SMTP，trap 默认关闭，edge delay 不建议启用且显式启用上限 3000 ms。未发 npm、未打 tag。
- 2026-11-11 (HKT)：按「服务器层面最后一道行程绊线与早期预警 / 延迟层」重写 README 与五语译本的顶部叙事；补充诚实边界（今日仅为 HTTP/API 层；主机 honeyfile 与「假成功」均为规划中、尚未交付；消耗攻击者 token 尚未得到验证，迷宫模拟字节比 1:1）。新增 [docs/positioning.md](docs/positioning.md) 定位与声明表，同步 [docs/roadmap.md](docs/roadmap.md)、[docs/community.md](docs/community.md) 的后续方向与 good first issue 想法。未改运行时行为，未发 npm，未打 tag。
- 2026-11-11 (HKT)，v0.4a（unreleased）：同步 README 与五语译本的「What it is NOT」、路线图、设计、威胁模型与社区说明；补全 trap 操作指南及 Exhaust 状态，区分已实现的 opt-in 能力、实验性迷宫和仍不做的功能。默认仍为 `mode: 'detect'`，trap 各项开关默认关闭；当时 Edge / Web-standard core 留待 v0.4b（现已实现，unreleased）。
- 2026-11-10 17:10 (HKT)：范围调整为纯开源研究（不部署）。移除特定站点集成内容；验证改为本地 Express / 原生 http demo + 自动化测试 + 流量模拟 benchmark；MVP 告警仅 webhook(HMAC) + console，Slack/Telegram/飞书/email 当时改为 future（已由 v0.4a 的 opt-in adapters 取代）；Fastify/Hono adapter 当时推迟（Hono 已于 v0.2 完成；Fastify/Koa 已于 v0.3a / unreleased 完成）；仓库提案写入工作默认值（imwyvern/agent-guard、@imwyvern/agent-guard、Apache-2.0、个人账号，pending Dan confirmation）；Codex 合同同步修订。

### Added

- 2026-12-07 (HKT)，v0.6a（已实现 / unreleased，opt-in、默认关闭）：`deception.persona` 为 D1 / D3 / D4、已启用的 maze 与 `agent-guard seed --persona` 提供同一 `projectSeed` 派生的人设及共享状态（合成服务、端口、版本与公司元数据）；seed 的 `--persona` 默认关闭。`deception.layers` 追加 D3 的 L2 / L3 分层泄露与独立 inert canary，属观测能力、不是闸门，直接访问任一层也告警；路径与事件见 [layered-leaks](docs/layered-leaks.md)。现有事件 / schema 仅追加可选 `persona.id` / `deception.layer`，对应选项关闭时省略。默认 detect / alert-only、请求决策、诱饵路径集合与诱饵 / seed 响应字节保持 v0.5e 一致；诱饵 / 分层页保持 noindex，crawler / allowlist 豁免不变。假成功（#9）未做，仍须书面安全评估与单独批准；真实 agent 评测（#11）未运行、预算待定，不声称已骗过 AI 或消耗攻击者 token。未发 npm、未打 tag、未建 release、未新增 CI；Helm 与 v0.7 仍 planned。本批在本地完成于 2026-11-30，2026-12-07 变基到已含 v0.5d / v0.5e 的 main 后推送。
- 2026-12-04 (HKT)，v0.5e（unreleased）：`mcpDecoys()` 支持预设与自定义工具、单次检查与爬虫 404 豁免。增加 CEF v0、STIX 2.1 导出与 CLI 格式选项，以及向活动 span 写入事件的零依赖 `otelEventRecorder`。见 [MCP 接入指南](docs/scenarios/mcp.md) 与 [Web API](docs/edge.md)。
- 2026-11-30 (HKT)，v0.5d（unreleased）：Node / Web 增加无标签的 `agent_guard_trap_maze_served_total` 与 `agent_guard_trap_maze_crawled_total`，统计迷宫入口下发与成功跟进。见 [Trap mode](docs/trap-mode.md)。
- 2026-11-30 (HKT)，v0.5d（unreleased）：`npm run bench:agents` 提供 #11 的本地回环评测框架与 stub 自检，新增 EV-1～EV-4 验收与[报告模板](docs/bench-agents-template.md)。真实 LLM 评测尚未运行，预算待批，模型调用及费用均为零。
- 2026-11-23 (HKT)，v0.5c（unreleased）：WebCrypto-only `WebBotAuthVerifier`（`draft-ietf-webbotauth-httpsig-protocol-01` / RFC 9421），支持 Dictionary 与 legacy bare-string `Signature-Agent`、Ed25519、JWK thumbprint 与 (agent URL, key) 绑定。`webBotAuth.enabled` 默认关闭；默认静态 JWKS、无出站，显式注入 fetcher 才可按精确 allowHosts / HTTPS / 禁重定向 / 超时与大小限制抓取，缓存有界。根入口与 `/web` 导出可选 `acceptSignatureHeader`，从不自动添加响应头；无 nonce store，重放边界为 expires 与覆盖组件，零新增运行时依赖。
- 2026-11-23 (HKT)，v0.5c（unreleased）：[deploy/workers/](deploy/workers/README.md) E-5 本地源码模板（仅 git、不进 npm 包），使用 `fromEnv` / `withAgentGuard`、模块级惰性复用、固定 detect-only，无默认 StateStore 或告警目的地。固定 compatibility date、空密钥示例、本地 wrangler dev 与 wrangler secret put 说明、CF-Connecting-IP 信任边界及无 store 降级指南；模板类型检查与本地 miniflare 冒烟覆盖。此项不是已部署 Worker 或已发布产物。
- 2026-11-23 (HKT)，v0.5b 第二批（unreleased）：`deploy/` 本地 Docker / Compose 模板（Node 20.19 slim 多阶段、UID 65532、只读根、cap_drop ALL、no-new-privileges、127.0.0.1 宿主机端口、内部 upstream、运行时 env_file）、nginx / Caddy / Traefik TLS 网关片段与部署指南；根 .dockerignore 配合源码构建上下文排除密钥。零新增依赖的 `npm run sbom` 使用 npm 11 内置命令生成本机 gitignored CycloneDX；新增 DI-8a–e 与 Docker 可用时的 DI-8f 冒烟验收，无 Docker 时明确 skip。默认 detect / alert-only、canary inert、诱饵 noindex、npm files 不变。
- 2026-11-16 (HKT)，v0.5b 第一批（unreleased）：零运行时依赖的 `proxy`（固定 HTTP(S) 上游、默认回环、fail-open 检查、有界 16 KiB 检查与流式转发、502/504、显式可信代理、0600 首次 secrets 与 5 s 退出）、`init`（框架识别、默认 unified diff、安全 0644 新文件且不覆盖）、只读 `watch --log` combined/common/JSON（共享诱饵/registry/canary scanner、source: access_log、有界/轮转/速率）。默认 detect / alert-only，无新自动拦截，canary inert、诱饵 noindex；新增 DI-1～DI-7 与 CLI/片段/schema 测试。
- 2026-11-11 (HKT)，v0.5a（unreleased）：`agent-guard seed` 的 node/python/k8s/generic 惰性 honeyfiles、默认 dry-run、显式 `--write`（0600、不覆盖、不跟随不安全路径/符号链接）与只读 `--verify`；内容由运营者 seed 等输入确定性生成，不使用真实厂商凭据格式/前缀，callback 仅指向运营者自托管端点。
- 2026-11-11 (HKT)，v0.5a（unreleased）：可选、仅 Linux、只读的 `watch --auditd|--inotify-log`，解析运营者配置的访问日志，输出 medium `honeyfile_read`，不触发 trap/block；guard 不自行观测文件读取，不配置审计工具、不出站探测。
- 2026-11-11 (HKT)，v0.5a（unreleased）：incident 的 `first_touch_at` / `alerted_at` / `dwell_ms`、Node 可选有界 0600 sanitized `log.file`、无 path/UA/IP labels 的 `agent_guard_time_to_alert_seconds` / `agent_guard_incident_dwell_seconds` summaries、`incident list|show|ack` 与默认关闭的升级/提醒。同文件 `log.file` 才能让进程看到 CLI ack；watch 读取事件仅为日志相邻记录，不做跨进程身份关联。
- 2026-11-11 (HKT)，v0.5a（unreleased）：Node-only、opt-in 且默认关闭的 response hooks：绝对路径 executable + 固定 argv、`spawn` / `shell: false`、仅五个 `AG_*` 元数据环境变量、无继承 secret、SIGTERM/SIGKILL 超时与频率/并发上限；失败只发 `hook_result`，不影响 inspect。Web/Edge 无 hooks，guard 不轮换密钥、不改防火墙。
- 2026-11-11 (HKT)，v0.5a（unreleased）：新增 [seed/watch 指南](docs/seed.md)、[incident response 指南](docs/incident-response.md) 与 [仅记录/打印的 hook 示例](docs/examples/hooks/README.md)；同步 README 与五语译本、roadmap、positioning、threat model、design、community、v0.5–v0.7 计划。以上均为未发布代码树中的已实现能力，未发 npm、未打 tag。假成功、隔离诱饵主机和真实 agent token 成本评估仍未交付，模拟字节比仍为 1:1。
- 2026-11-11 (HKT)，v0.4b（unreleased）：Web-standard core（`createWebGuard`）、同步 Node / 异步 WebCrypto 的 CryptoProvider 分层、StateStore 与有界 `memoryStore()`；`./workers`、`./next`、`./deno`、`./bun`、`./hono-web` 适配器及 neutral 构建。现有 `./hono` 保持 Node 核心，零运行时依赖。
- 2026-11-11 (HKT)，v0.4b（unreleased）：`check:neutral`、canary / maze / webhook golden vectors、63 条 Node/Web 请求差分、Web 共享验收、miniflare/workerd 与 Bun 冒烟及 `bench:latency:web`。提供 `npm run smoke:workers` / `smoke:bun` / `smoke:deno`，运行时二进制不存在时如实跳过。Web/shared fetch 告警使用 `redirect: 'manual'` 并拒绝 3xx；workerd 不支持 `redirect: 'error'`，不跟随重定向。
- 2026-11-11 (HKT)，v0.4b（unreleased）：[docs/edge.md](docs/edge.md) 运营指南，含接入、完整降级表、Cloudflare KV / Durable Object / Vercel KV 的仅文档 StateStore 示例、IP 头信任与故障排查；示例不作为包依赖或打包的存储实现。
- 2026-11-11 (HKT)，v0.4a（unreleased）：Slack、Telegram、飞书和 SMTP/email 告警 adapters，全部显式 opt-in，零新增运行时依赖；沿用有界异步投递、去重、限流和关闭刷新。
- 2026-11-11 (HKT)，v0.4a（unreleased）：`guard.prometheusText()` / `prometheusHandler(guard)` 文本导出器，不默认挂载、无路径 label；机械节奏 `automation_score` 只作观测，不提升严重级别，不单独触发 block / maze。
- 2026-11-11 (HKT)，v0.4a（unreleased）：opt-in `mode: 'trap'`，独立的 delay / rateLimit / block 开关，确认闸门、TTL/LRU、运行时关闭开关和自保断路器；verified crawler / allowlist 永不被 trap。
- 2026-11-11 (HKT)，v0.4a（unreleased）：实验性有界 maze、自托管 callback canary 与显式挂载的 `callbackHandler`，以及可选的精确 lint 主机放行。guard 不主动请求 callback URL，不使用第三方 honeytoken 服务；v0.3b 字节比 1:1，迷宫须经运营者自己的真实 agent 测量后再考虑启用。
- v0.3a (unreleased): Fastify (`./fastify`) and Koa (`./koa`) adapters with optional peers, body-parser ordering, native crawler 404s, opt-in lure transforms, shared acceptance coverage, and `demo:fastify` / `demo:koa`.
- GraphQL schema metadata and bounded request inspection helpers, inert `FORBIDDEN` responses, additive `GQL` decoy schema/metrics, and `demo:graphql`; real resolvers and queries retain host behavior.
- Optional `incident` fields on existing events: configurable fixed 15-minute correlation, ordered recent 32-step sequence, stable incident ID/timestamps, monotonic low/medium/high confidence, and compact 50k-client LRU state with a ≤10,000,000-byte memory test. No new event enum or enforcement behavior.
- Optional canary propagation fields (`leaked_at`, `replayed_at`, `dwell_ms`, `client_keys_seen`), first-body-delivery tracking in a process-local 50k-record / 24h LRU, and distinct replaying client counts capped at 8. Unknown issuance after restart/eviction omits dwell time; existing canary provenance remains intact.
- Placement safety linter and `agent-guard lint <path>` CLI, shared deception benchmark rules, API-only placement/false-positive guide, and synchronized English/five-language README, community adapter guide, and roadmap completion status. At v0.3a, Edge runtimes and Exhaust/trap remained roadmap work and `mode` accepted only `detect` (trap superseded by v0.4a; Edge superseded by v0.4b / unreleased).
- Community guide, RFC and good-first-issue templates, and a Contributor Covenant 2.1 code of conduct that points to the existing SECURITY.md reporting channel; README tagline, Why section, and what-it-is / is-not pointer, synced to all five translations (2026-11-11, HKT).
- Local `bench:exhaust-sim` and `bench:deception-lint` commands for the v0.3b bounded-maze cost simulation, deterministic persona prototype and deception safety scan; offline evaluation only, with no runtime change.
- Docs: multilingual README (zh-CN, zh-TW, ja, ko, es)
- µs-resolution AC-10 latency runner (`bench:latency:hr`): isolated keep-alive clients/servers, interleaved 100/10-connection measurements, core inspect ns/op, raw JSON and Chinese v0.2 report; unchanged latency/memory thresholds and preserved autocannon secondary results.
- Hono middleware subpath (`@imwyvern/agent-guard/hono`) for Node ≥20, optional Hono peer, bounded cloned-body scanning, shared catalog demo (`demo:hono`) and the full Express/Node acceptance matrix on Hono.
- Minimal JSON-RPC MCP HTTP demo (`demo:mcp`) with harmless real tools and a neutral decoy tool, reusable MCP inspection/description-lint helpers, existing alert/canary/crawler pipeline integration, `MCP` decoy id in the v1 event schema and metrics, and Chinese scenario/safety documentation.
- Implemented v0.1 detect-only core, five inert decoys, canonical HMAC canaries and registry/CI scanner, crawler identity verification/cache, bounded state/metrics, signed asynchronous webhook and console alerts, and Express/native HTTP adapters.
- Added shared local demos, AC-1–AC-15 for each adapter, unit/integration/coverage gates, S1–S5 simulation and latency/Lighthouse runners, JSON event schema, CLI report, Apache-2.0 LICENSE and NOTICE.
- Added benchmark and implementation reports documenting this sandbox's denied loopback sockets and Chrome startup, with TCP latency partial and Lighthouse skipped.

- 2026-11-10 (HKT)：初始规格文档（P0，尚无代码）
  - `docs/threat-model.md`：攻击者分类、资产、入口点、out-of-scope
  - `docs/kpi.md`：KPI 与验证方法
  - `docs/design.md`：MVP（detect + canary）、5 条诱饵路由、canary 格式、verified-crawler bypass、日志 schema、告警通道、配置面、adapter、非目标
  - `docs/codex-contract.md`：Codex v0.1 实现合同与验收用例 AC-1…AC-15
  - `docs/repo-proposal.md`：仓库名/org/许可证/README 定位/v0.1 范围提案（待批准）
