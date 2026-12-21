# agent-guard Roadmap（v0.7c 自动化行为信号已实现，unreleased）

> 状态更新于 2026-12-21（HKT）。v0.7c 为 Node 与 Web 补齐可选、默认关闭的 `automationSignals`。未加载静态资源、跳过 `robots.txt` 和 `HEAD`/`OPTIONS` 枚举仅记入观测字段 `automation_signals`。v0.7b 补齐 [`deploy/helm/agent-guard/`](../deploy/helm/agent-guard/README.md) 本地 Helm Chart 源码模板，仅随 git 提供。公开 Chart 仓库与 npm 发布仍待批。v0.7a 加入零发包自检、独立诱饵进程与本地隔离模板。v0.6a 已实现 opt-in、默认关闭的 persona、共享状态与分层泄露。v0.5f 已实现 Syslog 导出与传输、Node/Web 可选响应变换以及 SPA 与文档站场景。v0.5e 已实现 MCP Streamable HTTP 诱饵、CEF/STIX 导出与 OpenTelemetry span 记录。v0.5d 源码包含 macOS 系统根级软链兼容、迷宫下发与跟进计数，以及 #11 本地回环评测框架。假成功运行时（#9）仍待批。真实 agent 评测（#11）尚未运行，预算待批。版本顺序与交付范围见 [v0.5–v0.7 实施规划](plan-v0.5-v0.7.md)。作者为 agent-guard 维护者。

> 范围约束不变：**detect + alert only** 为默认；canary 永远 inert；decoy 永远 `noindex`；verified crawler 永远不进 decoy；任何 blocking / budget trap 只能 opt-in 且默认关闭；不做生产环境 reverse prompt injection、不做全站 tarpit、不攻击任何第三方系统；不 fork、不复制其他项目代码（尤其 GPL 的 Beelzebub，只借鉴思路）。
> 定位与诚实声明见 [positioning.md](positioning.md)：这是服务器层面的**最后一道行程绊线与早期预警 / 延迟层**，不能替代补丁、WAF 或最小权限。

## 0. 方向：接下来往哪里走

叙事主轴（方向，不是已交付能力的清单）：攻击者现在用 AI agent 入侵；我们在服务端埋入假配置、假密钥和假端点（inert canaries）；对方 AI 一旦触碰，我们得到高置信度的早期告警和一段可操作的响应窗口；可选的 opt-in trap 可以拖慢或限流已确认的客户端。

今日范围是 **HTTP/API 层 + 可选主机 honeyfiles**；读取告警依赖运营者提供的 Linux auditd/inotifywait 访问日志，guard 不能自行看见读取。下表区分本 unreleased 代码树中的已实现能力与规划：

| # | 方向 | 状态 | 说明 |
| --- | --- | --- | --- |
| 0.1 | **主机层 honeyfile**（`agent-guard seed`） | ✅ v0.5a 已实现，unreleased | 四种 profile，默认 dry-run；`--write` 创建 0600 inert 文件、不覆盖、不跟随不安全路径/符号链接，`--verify` 只读核查。可选 Linux-only `watch` 解析运营者 auditd / `inotifywait -e access` 日志；guard 不自行检测读取，来源配置可能需 root，parser 无需 root；`honeyfile_read` 不触发 trap/block。见 [seed.md](seed.md)。 |
| 0.2 | **假成功仿真环境（#9）** | RFC 与书面安全评估草案 | 运行时实现等待维护者批准与真实 agent 基线。opt-in；现有 D2/D5 仍始终拒绝。[v0.6 RFC](rfc-fake-success.md) · [deception.md](deception.md) |
| 0.3 | **响应时间窗口 / incident timeline** | ✅ v0.5a 已实现，unreleased | timeline 字段、Node 有界 0600 `log.file`、无 path/UA/IP labels 的 summaries、`incident list` / `show` / `ack`；升级/提醒与 Node hooks 均 opt-in、默认关闭，Web/Edge 无 hooks。CLI ack 只有写到同一 `log.file` 才被进程看到。guard 不轮换密钥、不改防火墙，示例仅记录日志。见 [incident-response.md](incident-response.md)。 |
| 0.4 | **隔离诱饵主机** | ✅ v0.7a 已实现，unreleased | 零发包自检、无上游 HTTP 服务与可选 TCP banner，模板由运营者部署。[隔离与回放指南](decoy-host.md) |
| 0.5 | **真实 agent 的 token 成本评估（#11）** | v0.5d 本地框架已就绪，真实评测尚未运行、预算待批 | stub 自检验证诱饵事件与迷宫计数。模拟字节比仍为 1:1，低于 3:1 下限，token 消耗尚未证实。[报告模板](bench-agents-template.md) · [评估标准](exhaust.md) |
| 0.6 | **Edge 适配器（v0.4b）** | ✅ 已完成，unreleased | Web-standard core、Cloudflare Workers、Next.js middleware / Vercel Edge、Deno、Bun、Hono-web。降级与接入见 [edge.md](edge.md)。 |

README 六个语言版本的顶部都有同一份短列表。贡献入口见 [community.md](community.md) 的 roadmap / good first issue 说明。

> v0.5b 交付固定上游 proxy、init、只读 HTTP access-log watch 与 Docker / Compose / 网关本地模板。DI-1～DI-8e 已有本地测试。macOS Docker 29.5.2 环境下，DI-8f 的宿主机回环端口发布仍待修复。v0.5c 交付 detect-only 的 Workers 本地源码模板。v0.7b 的 E-5 Helm 模板支持固定上游代理和无默认路由的隔离诱饵主机。[分发与 DI-8f 记录](distribution.md) · [第一批验证](bench-v0.5b.md)。

## 1. 现状扫描（Landscape，2026-12）

**2026-12-21（HKT）同类动态**（截至本次核查，仅参考公开资料，零代码复用）

- **Beelzebub**（`beelzebub-labs/beelzebub`，GPL-3.0）于 12 月 17 日发布 [v3.10.2](https://github.com/beelzebub-labs/beelzebub/releases/tag/v3.10.2)。该版本停止向旧 Docker Hub 账号推送镜像（#408），用 `user` 角色包裹输出校验提示词（#378），支持云端热重载与按服务调用 `Stop`（#338），为 SSH banner 首次检查加入重试并补充主机密钥文档（#419），同时更新了 Go 依赖。另于 12 月 15 日合并 [#421](https://github.com/beelzebub-labs/beelzebub/pull/421)，允许为命令规则指定 `severity`。agent-guard 的事件已有 `severity` 分级，继续使用确定性静态诱饵，运行时无需 LLM。
- **IETF webbotauth 工作组**的[核心协议](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/)仍为 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29），尚未见 `-02`。个人草案 [`draft-suresh-webbotauth-verification-outcome-04`](https://datatracker.ietf.org/doc/html/draft-suresh-webbotauth-verification-outcome-04)（稿面日期 2026-12-18）更新了验证结果上报格式，不影响本库依据 `-01` 实现的请求验签。
- 12 月 14 日至 21 日，[Snare v0.8.1](https://github.com/peg/snare)、[Sundew v0.3.1](https://github.com/sundew-sh/sundew)、[Oubliette Trap v0.4.0](https://github.com/oubliettesecurity/oubliette-trap) 与 [Drosera v0.3.0](https://github.com/rod-trent/Drosera) 的公开发行记录和默认分支均未见新版本或提交。[Cloudflare AI Labyrinth](https://developers.cloudflare.com/bots/additional-configurations/ai-labyrinth/) 也未见新版本公告或[相关文档提交](https://github.com/cloudflare/cloudflare-docs/commits/production/src/content/docs/bots/additional-configurations/ai-labyrinth.mdx)。

**2026-12-14（HKT）同类动态**（仅核对公开资料，零代码复用）

- **Beelzebub**（`beelzebub-labs/beelzebub`，GPL-3.0）于 12 月 8 日发布 [v3.10.1](https://github.com/beelzebub-labs/beelzebub/releases/tag/v3.10.1)，将 `mcp-go` 升至 1.7.0 并更新多语文档。12 月 9 日合并的 [#408](https://github.com/beelzebub-labs/beelzebub/pull/408) 停止向旧 Docker Hub 账号推送镜像，[#378](https://github.com/beelzebub-labs/beelzebub/pull/378) 为 LLM 输出校验提示词补上 `user` 角色包裹。我们保留确定性静态诱饵，无运行时 LLM 生成或校验步骤，因而避开了这条路径上的提示词角色逃逸风险。
- **IETF webbotauth** 的[客户端请求签名协议](https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/)仍为 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29），未见 -02。个人草案 [`draft-popov-webbotauth-semantic-anchor-00`](https://datatracker.ietf.org/doc/draft-popov-webbotauth-semantic-anchor/)（*Identity Anchor for Domain-Root AI Discovery*）于 2026-06-05 提交，[12 月 7 日到期](https://www.ietf.org/archive/id/draft-popov-webbotauth-semantic-anchor-00.html)。它探讨用站点根级 JSON-LD 身份锚点供 AI 爬虫核验站点运营者，与客户端验签方向不同，本库继续依据 -01。
- 12 月 7 日至 14 日，在 [Cloudflare AI Labyrinth](https://developers.cloudflare.com/bots/additional-configurations/ai-labyrinth/)、[Snare v0.8.1](https://github.com/peg/snare/releases)、[Sundew v0.3.1](https://github.com/sundew-sh/sundew/releases)、[Oubliette Trap v0.4.0](https://github.com/oubliettesecurity/oubliette-trap/releases) 与 [Drosera v0.3.0](https://github.com/rod-trent/Drosera/releases) 的公开文档或发行说明中未见新版本或架构调整公告。

2026-12-07（HKT）同类动态（只借鉴思路，不复制代码）：Snare 于 2026-12-01 / 2026-12-03 发布 v0.8.0 与 v0.8.1，值得关注的思路包括每安装随机 callback 路径、对所有 callback 给出相同应答以免泄露 token 是否存在、避免把 canary 写入 git 跟踪的 dotfiles、退役无法在真实使用时触发的 canary，以及 secret scanner 会核验的 git-credentials canary；我们仍只做服务端 middleware，不在开发机种植凭据。Beelzebub 本周为安全报告邮箱与 mcp-go / AMQP 依赖更新，最新发行仍是 2026-10-27 的 v3.10.0，无新功能需跟进，且 GPL-3.0 与本仓库 Apache-2.0 不兼容，零代码复用。Sundew（最新 v0.3.1，2026-10-11）、Oubliette Trap（最新 v0.4.0，2026-10-06）、Drosera（最新 v0.3.0，2026-09-25）与 OWASP MCP Top 10 自 2026-11-23 以来无新提交。Web Bot Auth 正式草案仍为 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29，有效期至 2027-05-02），尚无 -02；本实现继续依据 -01。Cloudflare AI Labyrinth 仍为文档中的 opt-in beta，我们不做无限迷宫或全站 tarpit。

2026-11-30（HKT）状态补充：Web Bot Auth 正式草案仍为 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29），当时无 -02。

2026-11-23（HKT）同类动态：Beelzebub 仓库现位于 [beelzebub-labs/beelzebub](https://github.com/beelzebub-labs/beelzebub)（GPL-3.0），本周主要为 mcp-go 与文档依赖更新，无新功能需跟进；仅借鉴思路，不复制代码。Web Bot Auth 正式草案仍是 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29），编辑稿日期 2026-11-15，本实现依据 -01，兼容 legacy bare-string `Signature-Agent`；验证器与 Node/Web 信任接入现已在 v0.5c 实现（unreleased）。

2026-12-05 的外围草案 `draft-suresh-webbotauth-verification-outcome-03` 跟踪验证结果的表达。当前验签实现继续依据工作组协议草案 `draft-ietf-webbotauth-httpsig-protocol-01`，信任仍需有效签名和运营者配置的 agent URL。[外围草案版本](https://datatracker.ietf.org/doc/html/draft-suresh-webbotauth-verification-outcome-03)

| 项目 / 机制 | 定位 | 对 agent-guard 的启发 | 我们不做的部分 |
| --- | --- | --- | --- |
| **Sundew**（sundew.sh） | 独立部署的 AI-agent honeypot；persona engine 让每个实例长得不一样；MCP traps、REST traps；五类行为信号（timing、path enumeration、header、prompt leakage、MCP behavior chain） | ① per-deployment 随机化（anti-fingerprinting）；② session 级行为评分；③ 通过 `robots.txt` / `ai-plugin.json` / OpenAPI / MCP 广告吸引 agent | 可选独立诱饵主机与**嵌入站点的 middleware** 共用检测逻辑；不用 LLM 生成内容 |
| **Beelzebub**（GPL-3.0） | Go 写的通用 deception 框架，SSH/HTTP/TCP/MCP，可接 LLM 动态回复 | MCP decoy tool 的思路（"高权限看起来很香的工具"） | **零代码复用**（Apache-2.0 与 GPL 不兼容）；不做 LLM 动态交互 |
| **Oubliette Trap** | honeypot MCP server，15+ honey tools 组成相互引用的假环境；STIX 2.1 / CEF 导出 | ① decoy 之间的 shared state 抗指纹；② 结构化威胁情报导出格式 | 不做 active probe 型 instruction trap |
| **Drosera** | 用"理解力"判断 LLM agency：页面里放一段只有 LLM 会读懂并执行的说明，HMAC 签名 ticket；把 automation / LLM agency / hostility 三轴分开 | ① **三轴分离**：行为信号最多判到 `automation`，不能单靠流量形状判 `agent`；② lure 文本过 guardrail，只能让 agent "做更少" | 不在生产做 reverse prompt injection；我们的 lure 只放 inert 文本 |
| **Snare**（snare.sh, Apache-2.0） | 在开发机上放 inert 凭据（awsproc、ssh、kubeconfig、npm scope…），"use-based" 检测：只在凭据被**使用**时报警 | **use > read** 的高精度原则，与我们 canary replay 一致；分 precision tier | 不碰客户端/开发机，只做服务端 |
| **agent-canary / decoy-tripwire / mcp-canary / Agent Tripwire** | 面向 agent runtime 的 tripwire：decoy MCP tools、honeytoken 写进 tool description、per-run marker | ① `P(touch(C) | compliant) ≈ 0` 作为 canary 设计判据；② benign trip rate、time-to-trip 等指标；③ MCP decoy tool 返回 "plausible permission error" | 我们只做 HTTP 侧，不做 agent-side broker / fail-closed |
| **Cloudflare AI Labyrinth** | 对不守 no-crawl 的 crawler 注入隐形 `nofollow` 链接，进入 AI 生成的迷宫；只记录不拦截 | 隐形链接 + `nofollow` + `noindex` + "Served vs Crawls" 比率指标 | **不做无限迷宫 / 全站 tarpit**；最多 opt-in 的有限深度 maze |
| **Web Bot Auth**（IETF `webbotauth` WG，`draft-ietf-webbotauth-httpsig-protocol-01`，基于 RFC 9421 HTTP Message Signatures） | agent 用 Ed25519 对 `@authority` 与 `signature-agent` 等组件签名；`Signature-Agent` 直接指向 HTTPS JWKS；`tag="web-bot-auth"` | **v0.5c 已实现 / unreleased**：默认关闭、静态 JWKS 无出站；只有签名有效且 URL 列入 trustedAgents 才 bypass decoy/maze/trap | -01 Dictionary 与 legacy bare-string 均兼容；仅 WebCrypto Ed25519；可选 fetcher 受精确 allowHosts、HTTPS、禁重定向、超时/大小与缓存上限约束 |
| **robots.txt / AIPREF / ai.txt / llms.txt** | IETF AIPREF：`Content-Usage` 写进 robots.txt 和 HTTP header（`train-ai=n` 等）；`/.well-known/ai.txt`、`llms.txt` 为社区约定 | decoy 路径在 robots.txt `Disallow` → 守规矩的 crawler 永远不会碰；v0.5f 支持可选 `Content-Usage` header 和 robots 偏好行；`llms.txt` 是新的 agent 入口（可作为 opt-in lure 位置，但 lure 必须 inert） | 偏好不是强制，不把"违反偏好"本身当攻击 |
| **MCP / LLM tool endpoint 攻击面**（OWASP MCP Top 10、OWASP MCP Cheat Sheet） | tool poisoning、rug pull、tool shadowing、confused deputy、token 泄露（MCP01）、缺审计（MCP08）、shadow MCP server（MCP09） | 暴露在 HTTP 上的 MCP（Streamable HTTP, JSON-RPC）同样会被扫描：`/mcp`、`/sse`、`tools/list`、`tools/call` 枚举；decoy tool 被调用 = 高置信信号 | decoy tool description **不能含 imperative / 隐藏字符**（否则我们自己就成了 tool poisoning）；不回传诱导文本 |

**定位总结**：其他项目大多是"独立蜜罐"或"agent 侧 tripwire"。agent-guard 的差异点是 **嵌入 Node ≥20 或 Web / Edge 应用的零运行时依赖 middleware（v0.4b 已实现，unreleased）**，强调 **以零误报为目标（verified crawler / allowlist bypass）+ inert canary + 可观测**；并不保证识别人类或恶意意图。

## 2. 优先级原则

1. **先加固自身，再扩面**：middleware 跑在每个请求的 hot path 上，它自己的 bug（ReDoS、header injection、内存无界）比漏报更致命。
2. **Web-standard core 优先**：把 core 收敛到 `Request`/`Response` + WebCrypto，可一次性覆盖 Hono / Workers / Vercel Edge / Deno / Bun。
3. **高精度信号优先于启发式**：canary replay、decoy hit、Web Bot Auth 验签是确定性信号；行为评分只作为辅助、且永远不单独判定 `agent`。
4. **每项都有可自动化的验收**，进 CI。

## 3. v0.2 —— 加固 + 仓库卫生 + 第二个 runtime（本轮实施）

| # | 项目 | Rationale | Risk | Acceptance criteria |
| --- | --- | --- | --- | --- |
| 2.1 | **Timing-safe compare** 覆盖所有 HMAC / canary checksum / webhook signature 比较 | 防 timing oracle 伪造 canary 或 webhook 签名 | 长度不等时的处理泄露长度 → 先比长度再 `timingSafeEqual` | 全部比较点走统一 helper；单测覆盖等长/不等长/空 |
| 2.2 | **Input size caps**（URL、header 数/字节、body 扫描字节、canary 候选数、query 参数数） | 防资源耗尽；攻击者可以故意发巨大请求 | cap 太小会漏报 → 默认值宽松且可配置，超限计 metric | 超限请求不 throw、不阻断、耗时有上界；README "Limits" 列出默认值 |
| 2.3 | **ReDoS audit** | UA / path / canary 正则全在 hot path | 改写正则改变匹配语义 → 回归测试 | `docs/security-review.md` 列出每个 RegExp 的风险与处理；100k 字符对抗输入 < 50 ms |
| 2.4 | **Header / log injection 安全** | path、UA、canary id 会进日志、告警和响应头 | 过度清洗影响取证 → 只去控制字符 + 截断，原值长度记录 | CR/LF/控制字符被剥离；单测 |
| 2.5 | **Property / fuzz tests**（canary parser、request inspector、sanitizer） | 覆盖手写用例想不到的输入 | 测试时间变长 → 固定 seed、限制迭代数 | 永不 throw、round-trip、篡改必拒、时间有上界 |
| 2.6 | **Repo hygiene**：`SECURITY.md`、`CONTRIBUTING.md`、issue/PR templates、Dependabot（npm）；不使用 GitHub Actions CI/CodeQL（Dan 决定，改为本地 `npm test`/lint 验证） | 公开仓库的基本盘；OpenSSF Scorecard 的前置条件 | — | 本地测试全绿；Dependabot 配置生效 |
| 2.7 | **Hono adapter**（Node 上验证，`@imwyvern/agent-guard/hono`） | Hono 基于 Web 标准，是走向 Workers / Bun / Deno 的跳板 | `./hono` 保留 Node 核心；v0.4b 已另行实现 `./hono-web` + WebCrypto core（unreleased） | AC 主要用例（真人不触发、curl replay 必告警、Googlebot 不进 decoy）在 Hono 上通过 |
| 2.8 | **MCP / LLM tool endpoint decoy 示例** | MCP over HTTP 是 2026 年 agent 扫描的新热点 | decoy tool description 自身成为 tool poisoning → description 必须是中性描述、无 imperative、无隐藏字符，并有测试守护 | 示例 app 暴露一个 JSON-RPC `/mcp`：`tools/list` 含 decoy tool，调用即告警，返回 plausible permission error；canary inert；verified crawler 不进入 |
| 2.9 | **AC-10 测量修正** | autocannon 只给整数毫秒 percentile，p50 ≤ 0.2 ms 的门槛无法被它判定 | 换测量方法可能被视为"放水" → 原 autocannon 数据照常记录，新方法另列，诚实写清 | 新增 `process.hrtime.bigint()` 级别的高分辨率测量（in-process 和 loopback 两种），报告 µs 级 p50/p99 增量并写入 `docs/bench-v0.2.md` |

## 4. v0.3 —— 多 runtime + 多场景 + 深度检测

> **v0.3a / unreleased 已完成**：Fastify/Koa Node 适配器与共享验收、GraphQL helper/演示、API-only 放置文档、per-session incident、canary propagation tracing、placement linter/CLI，以及 README/五语译本和社区文档。当时为 detect-only；v0.4a 已补充 opt-in、默认关闭的 trap delay/rateLimit/block、实验性 maze、自托管 callback canary、告警 adapters 与 Prometheus 导出；机械 timing 自动观测，不参与处置。Web-standard core / Edge 已在 v0.4b 实现（unreleased）；Web Bot Auth 已在 v0.5c 实现（unreleased）；v0.5e 已实现无状态 MCP Streamable HTTP JSON 处理，其余行为信号仍待实现。

### 4.1 Runtimes
| 项目 | Rationale | Risk | Acceptance |
| --- | --- | --- | --- |
| **Web-standard core**（✅ done，v0.4b / unreleased；`./web`） | `Request`/`Response`、WebCrypto HMAC、CryptoProvider 与共享纯逻辑 | 无 canary 候选且无 decoy 的路径不做 HMAC；无 store 时自动降级 | neutral 构建与 `check:neutral`、golden vectors、63 条差分与 Web 共享验收 |
| **Fastify plugin**、**Koa middleware**（✅ done，v0.3a / unreleased） | Node 主流框架 | Fastify `preHandler` / Koa 宿主有界 body 解析后的顺序 | 每个 adapter 跑通共享 AC 套件 |
| **Next.js middleware / Vercel Edge**、**Cloudflare Workers**（✅ done，v0.4b / unreleased；`./next`、`./workers`） | 无框架运行时依赖的结构化类型适配器 | 无 store 时关闭 incident / rateLimit / block / timing / maze 会话准入；IP 头需可信入口 | miniflare/workerd 冒烟通过；Next 的 Response / undefined 语义以结构化请求测试，无需安装 Next |
| **Deno / Bun / Hono-web**（✅ done，v0.4b / unreleased；`./deno`、`./bun`、`./hono-web`） | Web core 的薄适配器；`./hono` 仍为 Node | `memoryStore()` 仅单 isolate；Web 不做 DNS / DoH，默认未验证 `ua-bypass`，无 SMTP | 提供 `smoke:workers` / `smoke:bun` / `smoke:deno`，运行时二进制不存在时如实跳过；Web/适配器测试与 `check:neutral` 通过 |

### 4.2 Scenarios
| 场景 | 设计要点 | Acceptance |
| --- | --- | --- |
| **API-only backend**（✅ 文档完成，v0.3a / unreleased） | 无 HTML lure；canary 放在 OpenAPI `example`、错误响应的 `docs_url`、假 `/.well-known/` 文件 | [放置指南](scenarios/api-only.md) + Express demo 配置变体；现有 JSON 客户端 AC 与传播单测保留响应行为 |
| **MCP Streamable HTTP**（✅ done，v0.5e / unreleased） | Node / Web 的 `mcpDecoys()` 支持预设与自定义工具、一次检查与惰性拒绝 | 有界 POST、GET/DELETE 405、可信爬虫 404。[场景与接入](scenarios/mcp.md) |
| **GraphQL**（✅ done，v0.3a / unreleased） | decoy field / type（如 `internalAdminUsers`）只在 introspection 里出现，查询即告警；不影响真实 schema | introspection 正常；查询 decoy field 告警；不改变真实 resolver |
| **SPA + auth API**（✅ done，v0.5f / unreleased） | canary 放在 source map / 构建产物注释中的 inert 假 key，`/api/auth` 旁的 decoy 路由 | Lighthouse 无回归；真人登录流程零告警。[构建与验证](scenarios/spa-auth.md) |
| **Docs site**（✅ done，v0.5f / unreleased） | `llms.txt` / docs 页面里的 opt-in inert canary；decoy 页 `noindex` | 搜索引擎 crawler 零进入；`llms.txt` lure 默认关。[文档站设置](scenarios/docs-site.md) |

### 4.3 Deeper detection
| 项目 | Rationale | Risk | Acceptance |
| --- | --- | --- | --- |
| **Per-session correlation**（✅ done，v0.3a / unreleased）：同一 `client_key` 的 decoy-hit 序列（robots → `.env` → admin API）附加可选 incident 字段（默认固定 15 min 窗口；最近 32 次观察；50k 客户端 LRU） | 单点 hit 有噪声，序列才是 agent 的典型 kill chain | client_key 在 NAT / 代理下合并多人 → detect 下 incident 只补充置信度；v0.4a opt-in trap 可用 high confidence 准入 | v1 可选字段，不新增事件类型；序列、响应不变、50k 客户端 ≤10 MB 内存测试 |
| **Canary propagation tracing**（✅ done，v0.3a / unreleased）：每个 canary 绑定 placement（哪个页面/文件/字段），replay 时报告"在 A 处泄露、在 B 处被回放、间隔多久、跨了几个 client_key" | 回答"agent 从哪里拿到的" | 进程内 50k 记录 LRU、24h TTL；下发未知则省略 dwell，重放 client_keys_seen 上限 8 | 告警新增 `leaked_at` / `replayed_at` / 可选 `dwell_ms` / `client_keys_seen`，保留原有 canary 字段 |
| **Mechanical timing**（已实现） | v0.4a 的 `automation_score` 自动观测最近 20 个请求间隔。**v0.7c（unreleased，opt-in、默认关闭）** 在 Node 与 Web 共享 `no_static_assets`、`skipped_robots`、`head_options_enum`，Web 需要 `StateStore` | 三项信号只写入 `automation_signals`，不参与 `score`、`severity` 或 `trap`，不单独判定 `agent` | [BS-1～BS-7](../test/unit/behavior-signals.test.ts) 覆盖普通浏览、爬虫豁免与决策隔离 |
| **Web Bot Auth verification（✅ done，v0.5c / unreleased）** | 基于 `draft-ietf-webbotauth-httpsig-protocol-01`，兼容 legacy bare-string；仅签名有效且运营者信任的 URL 才同 verified crawler 一样 bypass decoy/maze/全部 trap | 默认关闭、WebCrypto Ed25519、静态 JWKS 无出站；可选 fetcher 的精确 allowHosts / HTTPS / 禁重定向 / 超时 / 大小 / 有界缓存；(agent URL, key) 绑定；expires + 覆盖组件限制重放，无 nonce store | [验签与向量](../test/unit/web-bot-auth-vectors.test.ts)、[抓取限制](../test/unit/web-bot-auth-fetch.test.ts)、[Node/Web guards](../test/unit/web-bot-auth-guards.test.ts)、[适配器](../test/unit/web-bot-auth-adapters.test.ts)；[配置](edge.md#web-bot-auth-configuration) |
| **Prompt-injection-safe canary placement**（✅ done，v0.3a / unreleased；HTML / JSON / OpenAPI） | canary 文本可能被 agent 读进上下文 → 文本必须是数据，不是指令 | 自己变成 injection 源 → placement linter：禁止 imperative、禁止隐藏字符、禁止 URL 外呼诱导；v0.4a 已提供可选精确 `allowedHosts` 以 lint 运营者的 callback 放置，默认仍严格 | `agent-guard lint <path>` + 单测/文档；所有内置 decoy/lure 与 deception bench 通过 lint |

## 5. v0.4a / v0.4b / v0.5a 已实现与后续规划

> v0.5a 已实现主机 honeyfile 与响应时间窗口，v0.4b 已实现 Web-standard core / Edge。v0.5d 的评测框架当前仅有 stub 自检。假成功的 RFC 与书面安全评估待审核，v0.7a 隔离诱饵主机已实现，尚未发布。迷宫保持实验性和默认关闭。[实施顺序与验收](plan-v0.5-v0.7.md) · [假成功 RFC](rfc-fake-success.md)。

> **v0.6a 已实现 / unreleased，opt-in、默认关闭**：`deception.persona` 为 D1 / D3 / D4、已启用的迷宫与 `seed --persona` 提供确定性人设与共享合成服务元数据；`deception.layers` 追加 D3 的 L2 / L3 线索路径，独立 inert canary 仅供观测，不是闸门，直接访问任一层也告警。事件追加可选 `persona.id` / `deception.layer`；未启用时默认决策、路径与诱饵 / seed 响应字节保持 v0.5e 一致。默认仍 `mode: 'detect'`、alert-only，诱饵及分层页 noindex，verified crawler / allowlist bypass。见 [deception.md](deception.md) 与 [路径和事件字段](layered-leaks.md)。不含假成功，也不证明已骗过 AI 或消耗攻击者 token。

> **v0.4a / unreleased 已完成**：Slack / Telegram / 飞书 / SMTP 告警 adapters（opt-in、零运行时依赖）；Prometheus 文本导出（不默认挂载、无路径 label）；机械节奏观测（不升严重级别、不单独触发 block/maze）；独立 opt-in 的 delay / rateLimit / block；实验性有界 maze；自托管 callback canary（handler 显式挂载，guard 不 fetch baseUrl）；可选精确 lint 主机放行。默认 `mode: 'detect'`，trap 全部功能开关默认关闭。

> **v0.4b / unreleased 已完成**：CryptoProvider、StateStore / memoryStore、Web-standard core 与六个 Web 导出、neutral 构建与检查、golden / differential / Web AC、Workers/Bun 冒烟、Deno 脚本及 `bench:latency:web`。无 DNS / DoH；`ua-bypass` 或 `custom`；无 store 自动降级；trap 默认关闭，edge delay 不建议启用且上限 3000 ms。完整边界见 [edge.md](edge.md)。

| 项目 | Rationale | Risk | Acceptance |
| --- | --- | --- | --- |
| **OpenTelemetry**（✅ done，v0.5e / unreleased） | `otelEventRecorder` 向现有 span 写入事件 | 结构化接口，零依赖，默认省略路径 | Node 与 Web 的 span 事件、筛选、故障隔离测试 |
| **Prometheus metrics**（✅ done，v0.4a / unreleased；`prometheusText` / `prometheusHandler`，不默认挂载） | 运维习惯 | 指标泄露 decoy 路径 → 默认不暴露路径 label | 文本 `# HELP` / `# TYPE` 格式测试；无 promtool 依赖、无路径 label |
| **CEF / STIX 2.1 导出**（✅ done，v0.5e / unreleased） | `formatCef`、`cefSink`、`toStixBundle` 接入 SOC，Node JSONL 已在 v0.5a 实现 | 清洗字段、转义单行 CEF、可解析的 STIX 引用 | `report --format` 支持 markdown、cef、stix |
| **RFC 5424 Syslog**（✅ done，v0.5f / unreleased） | Node/Web 格式化，CLI 按时间窗输出，Node 可选 TLS/TCP/UDP 传输 | 结构化字段转义，默认 TLS，非回环明文须显式允许 | [格式、边界与回环传输测试](../test/unit/syslog.test.ts) |
| **Supply chain**：npm provenance、CycloneDX SBOM、signed tags、OpenSSF Scorecard workflow | 安全工具自身必须可信 | 需要 Dan 批准 npm publish 才有意义 | Scorecard ≥ 7；SBOM 随 release 附带 |
| **Opt-in delay / rateLimit / block 与实验性 maze**（✅ done，v0.4a / unreleased） | 对已确认的 decoy 命中者消耗其预算（借鉴 AI Labyrinth，但**有限深度、默认关、noindex、verified crawler 不进**） | 默认关；verified crawler / allowlist 免疫；replay / high incident 或先前信号 + 检测分闸门（block 只认前两者）；TTL/LRU、预算、kill switch、断路器 | 默认配置不生效；模拟 crawler 免疫；v0.3b 字节比 1:1，maze 未经自身真实 agent 测量不应启用 |
| **Community**：docs site（静态站，GitHub Pages）、贡献指南扩展、good-first-issue 标签、威胁模型公开讨论 | 长期维护 | 维护负担 | docs site 构建进 CI |

> 反向消耗（迷宫 / 拖慢 / 上下文消耗）的分级设计见 [exhaust.md](exhaust.md)，提升诱饵可信度（persona、分层泄露）见 [deception.md](deception.md)；v0.3b 离线模拟在 25 ms/request 模型下时间比数百比一，但字节比 1:1，低于 3:1 下限。E1/E2 已在 v0.4a 显式 opt-in 交付，E2 仍实验性；E3 未实现。配置与风险见 [trap-mode.md](trap-mode.md)。

## 6. 明确不做（Non-goals，延续 charter）

- 不 fork BLA，不复制任何第三方代码（Beelzebub GPL 尤其不碰）。
- E4 reverse prompt injection / counter-injection 永不进入产品，也不进路线图；不做全站 tarpit；不对任何第三方发起探测、反制或利用。
- 不使用真实厂商凭证或第三方 honeytoken 服务（Canarytokens 等）；自托管 callback 只接收入站，guard 不主动请求 baseUrl。运营者配置的告警 adapters 是唯一的出站通知例外；爬虫身份 DNS 校验维持原边界。
- canary 不可被用于真实认证；decoy 不返回真实数据；verified crawler / allowlist 永不进入 decoy/trap；Web Bot Auth 也只对签名有效且 trustedAgents 已配置的 agent URL 授予相同豁免。
- 默认 alert-only。

## 7. 参考

- [Edge / Web 运营指南](edge.md)：接入、StateStore、降级与故障排查。
- [v0.5–v0.7 实施规划](plan-v0.5-v0.7.md)：后续顺序与验收。

- Sundew: https://sundew.sh/ · Oubliette: https://github.com/oubliettesecurity/oubliette-trap · Drosera: https://droseraproject.org/ · Snare: https://snare.sh/
- Beelzebub（GPL-3.0，仅参考思路）: https://github.com/beelzebub-labs/beelzebub
- Agent Tripwire: https://8759s.github.io/research-posts/agent-tripwire/ · agent-canary: https://github.com/SamsonCyber/agent-canary
- Cloudflare AI Labyrinth: https://developers.cloudflare.com/bots/additional-configurations/ai-labyrinth/
- Web Bot Auth: https://datatracker.ietf.org/doc/html/draft-ietf-webbotauth-httpsig-protocol-01 · https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/ · RFC 9421
- IETF AIPREF: https://datatracker.ietf.org/doc/html/draft-ietf-aipref-attach
- OWASP MCP Top 10: https://owasp.org/projects/mcp-top-10 · OWASP MCP Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html
