# 下一阶段实施规划：服务器层预警与拖延（v0.4b → v0.7）

> 状态更新于 2026-12-21（HKT）。v0.7c 已实现 Node 与 Web 共享的可选自动化行为观测。v0.4b 至 v0.5f 已交付到 unreleased 源码树；v0.6a persona、共享状态与分层泄露已实现 / unreleased，opt-in、默认关闭。v0.5d 增加 macOS 路径兼容、迷宫计数及 #11 本地框架。真实 LLM 评测尚未运行，预算待批。v0.7a 隔离诱饵主机已实现 / unreleased。v0.7b 已实现 E-5 本地 Helm 源码模板（unreleased），公开 Chart 与 npm 发布待批。假成功（Issue #9）已有 RFC 与书面安全评估草案，运行时实现仍待单独批准。[评测报告模板](bench-agents-template.md) · [#9 RFC](rfc-fake-success.md)。
> 起点：Dan 的定位——「放假配置和假密钥，攻击者的 AI 一碰就告警，再拖慢它，给运维留出处置时间」。本文保留版本计划，并以 [seed.md](seed.md)、[incident-response.md](incident-response.md) 与 [positioning.md](positioning.md) 标注当前已实现范围。
> 范围约束不变：canary 永远 inert、不用任何真实厂商凭据格式、不做生产环境 reverse prompt injection、不做对第三方的外联探测、默认 detect-only、trap 与 deception 全部 opt-in。agent-guard 只提供程序和部署模板，**不替任何人部署**。

## 0. 总览与依赖

| 版本 | 主题 | 覆盖的方向 | 前置 |
| --- | --- | --- | --- |
| v0.4b（已实现，unreleased） | Web 标准核心 + Edge 适配器 | Edge 适配器 | 无 |
| v0.5a（已实现，unreleased） | 服务器层与处置 | ① seed / Linux-log watch ② incident timeline / CLI / log.file / metrics / opt-in escalation 与 Node hooks | v0.4a |
| v0.5b（两批入口已实现，unreleased） | 一键入口 | ③ proxy / init / HTTP-log 模式与 Docker / Compose / 网关本地模板、本地 SBOM 已实现 | v0.5a |
| v0.5c（已实现，unreleased） | Workers 模板与正向身份验证 | E-5 detect-only 本地源码模板；WebCrypto Web Bot Auth（草案 -01，兼容 legacy bare-string），验签默认关闭、无默认出站 | v0.5b / Web core |
| v0.5d（已实现，unreleased） | macOS 兼容、迷宫计数与本地评测 | ④ `bench/agents` 的四条件 stub 自检、报告模板与 EV-1～EV-4。#11 真实评测等待预算批准 | v0.5b / Node 与 Web 计数 |
| v0.5e（已实现，unreleased） | MCP Streamable HTTP 与事件导出 | Node / Web 共享 `mcpDecoys()`、CEF / STIX 2.1 与零依赖 OpenTelemetry。CLI 按时间窗输出三种格式 | v0.5c 信任判断与现有事件 schema |
| v0.5f（已实现，unreleased） | RFC 5424 与 SPA / 文档站场景 | Node/Web 导出，Node TLS、TCP、UDP 告警。可选 AIPREF 偏好、Edge 响应变换、构建期惰性注释。[SPA](scenarios/spa-auth.md) · [Docs](scenarios/docs-site.md) | v0.5e 事件清洗与现有诱饵、爬虫豁免 |
| v0.6a（已实现 / unreleased，opt-in、默认关闭） | 人设与观测层 | ⑤ 统一人设 + 共享状态 + 分层泄露；不含假成功 | v0.5e / Web core；效果评测未运行，不宣传骗过 AI 或 token 消耗 |
| v0.6 后续（规划，未交付） | 假成功（Issue #9） | 合成只读视图，拟 opt-in、默认关闭；D2/D5 当前仍拒绝；#9 RFC 与书面安全评估已起草 | 书面安全评估、单独批准与真实 agent 评测 |
| v0.7a（已实现 / unreleased） | 独立蜜罐机 | ⑥ `decoy-host` 独立进程 / 容器，与真实业务隔离 | v0.5 假文件、v0.6a 人设 |
| v0.7b（已实现 / unreleased） | E-5 Helm Chart | 本地源码支持 `proxy` 和隔离 `decoy-host`，仅随 git 提供 | v0.5b / v0.7a |
| v0.7c（已实现 / unreleased，opt-in、默认关闭） | `automationSignals` 自动化行为观测 | 未加载静态资源、跳过 `robots.txt` 和 `HEAD`/`OPTIONS` 枚举只记入 `automation_signals`，不改变检测或 trap 决策。[BS-1～BS-7](../test/unit/behavior-signals.test.ts) | Node 有界 LRU，Web 需要 `StateStore` |

顺序理由：评测框架必须先于任何"消耗 token""骗过 AI"的宣传；假成功风险最高，放在评测之后；独立蜜罐机需要前面的人设和假文件指向它，才能形成「真服务器上的假凭据 → 蜜罐机上的假环境」闭环。

每个版本都必须同时更新 README、五个译本（zh-CN、zh-TW、ja、ko、es）和 CHANGELOG，并写进该版本的 Codex 合同验收项。

---

## 1. 服务器端假文件（v0.5a，已实现 / unreleased）

当前实际用法见 [seed.md](seed.md)。以下保留验收目标；读取只依赖运营者 Linux 日志，不能承诺必定观察到每一次读取。

**目标**：覆盖"攻击者已经进入服务器"的场景：在运营者指定目录放无害假凭据；回放由 HTTP inspection 检测，读取告警依赖运营者提供的 Linux 访问日志。

**做什么**
- `agent-guard seed --profile <node|python|k8s|generic> --dir <path> --seed-file <path> --env <name>`（另需 `AG_CANARY_SECRET`）：默认只打印将要创建的文件清单和内容摘要（dry-run），`--write` 才落盘，权限 0600，不覆盖已存在文件。
- 生成的文件（均在 `--dir` 内，按 profile 取子集）：`.env.backup`、`.aws/credentials`、无效 SSH placeholder `.ssh/id_rsa`、`.kube/config`、`.npmrc` / `.pypirc`、`db-connection.txt`。每个文件内含项目级 canary（`AG-CANARY-…`），相对路径与 profile 记入 canary registry 的 placement。
- `seed` 生成的内容全部来自 `projectSeed` 的确定性合成，**不使用任何云厂商或第三方的真实前缀与校验位**，主机名只用 `.invalid`、`.example` 或运营者自托管的 callback 域名。

**两层检测（诚实说明能力边界）**
1. **使用型（高置信，首选）**：seed 凭据在使用匹配 registry 的 HTTP guard 上重放时产生 `canary_replay` 与文件 placement。可将 endpoint 文本指向运营者自托管 URL，但普通 endpoint 请求不会自动触发 callback 告警；v0.4a `callbackHandler` 需要其自身签名 URL。隔离主机可加载同一 registry，记录来源文件与 persona。guard 不出站探测。
2. **读取型（中置信，可选，仅 Linux）**：Node 的 `fs.watch` 看不到"读"事件，`atime` 在 `noatime` 下不可靠，所以 guard 本身不假装能检测读取。提供 `agent-guard watch --auditd <log>` 与 `--inotify-log <log>` 两种**只读日志适配器**：运营者自行配置 auditd 规则或 `inotifywait -e access`，guard 解析其日志并关联到 canary placement。文档给出规则模板，并说明需要 root 配置、guard 本身不需要。

**验收（HF）**
- HF-1：dry-run 不改动任何文件；`--write` 权限 0600，重复执行幂等，不覆盖。
- HF-2：所有生成物通过 placement lint 与「无真实格式前缀」自动扫描（沿用 deception-lint）。
- HF-3：auditd / inotify 日志样本喂入后产生 `honeyfile_read` 事件，字段含 placement、路径、时间；普通日志零事件。
- HF-4（原目标，未自动实现）：seed 的 `--callback-base` 只替换 endpoint 文本，不生成签名 callback URL；普通 endpoint 请求不会自动变成 `canary_callback`。原有 callback handler 只识别其签名 URL；seed 凭据回放可经 HTTP canary inspection 关联文件 placement。
- HF-5：`seed` 不发网络请求；`watch` 无出站探测，只有显式配置后的运营者 webhook 告警可以出站。零运行时依赖。

## 2. 处置时间窗（v0.5a，已实现 / unreleased）

实际字段位于 `event.incident`，操作与限制见 [incident-response.md](incident-response.md)。CLI `list|show` 只读，`ack` 追加；可选 Node `log.file` 0600/有界/sanitized；只有同一文件中的 CLI ack 对进程可见。watch 事件无 HTTP incident ID，只作日志相邻展示。

**目标**：把「给我们留出的时间」变成可量化、可行动。

**做什么**
- 事件新增：`first_touch_at`、`alerted_at`、`dwell_ms`（首次触碰到现在）、`incident.id`；Prometheus 增加 `agent_guard_time_to_alert_seconds` 与 `agent_guard_incident_dwell_seconds`（无路径 label）。
- `agent-guard incident list|show <id> --log <jsonl>`（list 不带 id）：从本地 JSONL 事件日志还原时间线（首次触碰、读取假文件、回放假凭据、被限流、被拦截），只读。
- **Response hooks（opt-in）**：`hooks: [{ on: 'incident_high', run: ['/usr/bin/node', '/absolute/path/to/agent-guard/docs/examples/hooks/append-log.mjs'], timeoutMs, maxPerHour }]`。约束：只执行运营者在配置里写死的可执行文件和参数数组，不经过 shell；环境变量只传元数据（incident id、client key 哈希、canary id），不传请求内容；有超时、频率上限、并发上限；默认不配置；hook 失败只记录，不影响请求。guard 自己不做密钥轮换、不改防火墙。
- Webhook / Slack / Telegram / 飞书 / 邮件沿用 v0.4a 适配器，增加"事件升级"（首次告警 → 同一 incident 升级为 high → 超过时间窗仍未处置的提醒），避免告警疲劳。

**验收（IT）**
- IT-1：CLI 按时间戳排序保留的 incident 记录；字段可选，时钟回拨不产生负 `dwell_ms`，不承诺墙钟事件时间单调。
- IT-2：hook 超时被终止，频率上限生效，恶意构造的路径、UA 不会进入 argv 或环境变量。
- IT-3：未配置 hook 时保留 v0.4b 的默认请求决策与响应行为。
- IT-4：升级提醒每个 incident 有上限，不刷屏。

## 3. 一键入口（v0.5b 两批已实现 / unreleased，见 [distribution.md](distribution.md)）

v0.7b 的 [E-5 Helm 本地源码模板](../deploy/helm/agent-guard/README.md) 默认使用 ClusterIP、只读根文件系统和 NetworkPolicy，须引用已有 Secret。隔离主机还须提供无默认路由的 CNI 环境。[HT-1～HT-6 验收](../test/unit/helm-template.test.ts)

`proxy`（固定 HTTP(S) 上游、检查 fail-open、默认绑 127.0.0.1、16 KiB 检查窗口与流式 body）、`init`（默认只打印补丁、显式 --write 新增文件且不覆盖）与只读 `watch --log`（combined/common/JSON）已实现。DI-1～DI-7 的证据见 [distribution.md](distribution.md) 与 [验证记录](bench-v0.5b.md)。默认 detect / alert-only，不新增自动拦截；HTTP 日志看不到头/body，UA 声明未验证、无 DNS。这些入口和 v0.5a 的 Linux honeyfile 日志模式并列。

第二批 E-2 / DI-8 提供 Docker / Compose 与网关本地模板。容器使用 UID 65532、只读根文件系统和内部 upstream，Compose 声明宿主机 `127.0.0.1:8080` 映射。macOS Docker 29.5.2 的 DI-8f 实测发现内部网络阻止发布该端口。TLS 网关保留 noindex 与 crawler 豁免，运行时通过 env_file 注入密钥。本机 `npm run sbom` 将 CycloneDX 写入 gitignored 目录。[部署模板](../deploy/README.md) · [DI-8a–e 测试](../test/unit/deploy.test.ts) · [DI-8f 实测记录](distribution.md)。

v0.5c 的 E-5 Workers 本地源码模板固定为 detect-only，在模块内惰性复用 guard，未配置默认 StateStore 或告警目的地。秘密值通过本地 `.dev.vars` 或运营者环境的 `wrangler secret put` 注入。公开 Chart 和 npm 发布需要 Dan 单独批准。发布前可用 `node dist/cli/main.js <cmd>` 或源码运行。[Workers 本地源码模板](../deploy/workers/README.md)。

### v0.5c Web Bot Auth（已实现 / unreleased）

依据 `draft-ietf-webbotauth-httpsig-protocol-01` / RFC 9421，兼容 Dictionary 与 legacy bare-string `Signature-Agent`。`webBotAuth.enabled` 默认 false，静态 JWKS 默认无出站，仅 WebCrypto Ed25519；可选注入 fetcher 受精确 allowHosts、HTTPS、禁重定向、超时/大小与有界缓存限制。密钥按 (agent URL, key) 绑定，仅签名有效且 URL 列入 `trustedAgents` 才 bypass decoy/maze/全部 trap；不可信或无效签名不改变未签名请求的决策，原有 crawler 策略保留。`acceptSignatureHeader` 从不自动加入响应。无 nonce store，重放由 expires 与覆盖组件限定。详见 [配置与边界](edge.md#web-bot-auth-configuration) 及 [v0.5c 合同](codex-contract-v0.5c.md)。

<a id="4-真实-ai-代理评测框架v05b规划--未实现benchagents"></a>

## 4. 真实 AI 代理评测框架（v0.5d，已实现 / unreleased，`bench/agents`）

Issue #11 的本地框架已就绪。真实 LLM 评测尚未运行，预算待批。当前 maze 模拟字节比仍为 1:1，token 消耗尚未证实。[报告与自检模板](bench-agents-template.md)。

`npm run bench:agents` 默认在 `no-guard`、`detect`、`delay`、`maze` 四个条件下各运行两次确定性 stub。每次启动仅绑定 `127.0.0.1` 的临时业务站点，并在临时目录用 seed 逻辑生成 inert honeyfiles。运行结束后清理监听器和文件。默认试验的模型调用与费用均为零，JSON 写入 gitignored 的 `bench/results/agents.json`。

真模型驱动要求显式批准标志、正数预算、显式 API key 环境变量、回环模型端点及费率。每次模型请求前预留估算费用，预算跨试验累计。后续经批准的真实评测沿用固定任务，每组至少 20 次，报告模型版本、提示词、seed、样本量与中位数 / p95。记录 `token_total`、请求数和字节、响应字节、时间、诱饵命中及标记回放、迷宫下发及跟进次数、蜜罐判断、真实业务页面比例。token 消耗结论需要对照组的真实用量证据。

- EV-1 验证固定 seed 下可复现的非计时指标，以及四个条件的事件和计数。墙钟时间随运行变化。
- EV-2 验证 HTTP 封装拦截并记录外部目的地及外部重定向。
- EV-3 用 mock 验证费用闸门，并检查文档将 stub 标注为 `realLlmMeasurement: false`。
- EV-4 验证 `npm pack --dry-run` 排除 `bench/`。

真实评测的模型、费率和预算上限仍待 Dan 批准。[EV 单测](../test/unit/bench-agents.test.ts)。

## 5. 欺骗层：v0.6a 已实现与后续假成功规划

### v0.6a：人设、共享状态与分层泄露（已实现 / unreleased）

全部 opt-in、默认关闭，默认仍为 `mode: 'detect'`、alert-only，不自动开启 trap 或迷宫。具体边界见 [deception.md](deception.md) 与 [v0.6a 合同](codex-contract-v0.6a.md)。

1. **统一人设（persona）+ 共享状态**：`deception.persona: true` 由 `projectSeed` 确定性生成虚构公司、产品、`.invalid` 域名与团队成员。D1 / D3 / D4、已启用的迷宫与 `seed --persona` 引用同一批合成服务、端口、版本号；seed 的 `--persona` 默认关闭，文件仍 inert、0600、不覆盖，不新增可自动加载的 `.env`。
2. **分层泄露**：`deception.layers: true` 给 D3 添加下一层线索与独立 L2 / L3 canary。仅观测、不作闸门；无须先访问上一层，直接访问 L3 也告警。路径、冲突优先级与 robots 行为见 [layered-leaks.md](layered-leaks.md)。各层 canary 永远 inert，诱饵和分层页保持 `noindex,nofollow,noarchive`，verified crawler / allowlist bypass。
3. **事件与兼容**：现有事件 / schema 仅追加可选 `persona.id` / `deception.layer`（1 / 2 / 3），对应选项关闭时省略。默认请求决策、诱饵路径集合与诱饵 / seed 响应字节与 v0.5e 一致；D2/D5 继续拒绝，不设 cookie、不签发会话。`deception.fake_success` 未实现。

**验收范围**：DC-1 人设跨页及 Node / Web 一致；DC-4 默认配置字节不变；DC-5 生成物 deception-lint；完整 P / L 验收见合同。真实 agent 评测 #11 尚未运行、预算待定，不能把实现或 lint 结果当作「骗过 AI」或「消耗攻击者 token」的证据。

### 后续假成功（Issue #9，规划、未实现）

**目标与拟议设计**：未来可能在假 canary 回放到诱饵登录或 API 时返回只读的合成数据视图。拟逐路由 opt-in、默认关闭，只含合成记录、不执行真实操作、不设 cookie、不签发任何真实接口接受的会话；响应 noindex，客户端数据量、请求次数、持续时间有预算；kill switch 与 `AGENT_GUARD_TRAP=off` 同样生效。拟议 `deception.fake_success` 字段不属于当前 schema。

**门槛（必须全部满足才允许实现假成功）**
- 完成书面安全评估（沿用 [deception.md §2](deception.md#2-不可逾越的安全线) 的六条红线）并通过自动扫描：无真实格式前缀、无外部主机、无祈使句、无隐藏字符。
- 真实 agent EV 评测提供量化结果（假数据误判为真实的比例目标 ≥ 50%，尚无结果）；没有证据不宣传"骗过 AI"。
- 保持真人、verified crawler 豁免（AC-3、AC-17、AC-18 回归）。
- Dan 对假成功单独批准；此前 D2/D5 保持现有拒绝行为。

**未来验收**：DC-2 假成功响应无 Set-Cookie、无真实操作副作用；DC-3 预算耗尽后回到普通拒绝。这两项不属于 v0.6a 已实现能力。

## 6. 独立蜜罐机（v0.7a，已实现 / unreleased，`agent-guard decoy-host`）

业务主机上的 `seed --persona` 文件可指向隔离主机的入口。在隔离主机加载相同的 registry、环境、项目种子与 canary 密钥，回放即可生成带来源文件 placement 的告警。签名 callback 另行记录。两个主机通过 placement 对照事件，各自维护本地时间线。[配置实例](decoy-host.md)

| 验收 | 已实现的行为 |
| --- | --- |
| DH-1 | 启动前检查真实与有效 UID、出站路由和可写路径。路由表与 UDP 内核查询不发送报文。 |
| DH-2 | 独立进程提供 HTTP / MCP / GraphQL 诱饵，可选固定 TCP banner。D2/D5 维持拒绝，无会话。 |
| DH-3 | 读取日志、seed 凭据回放、共享 persona、签名 webhook 与 callback 已有本地回环集成测试。 |
| DH-4 | HTTP 默认最多 128 条连接，每请求 16 KiB。TCP 默认最多 64 条连接，每连接首包最多 256 字节，2 秒后关闭。 |

程序与隔离模板由运营者自行部署。假成功 #9 和真实 LLM 评测 #11 仍待批准。

---

## 7. v0.4b（承接，不变）

Web 标准核心（`Request`→decision，WebCrypto）+ Cloudflare Workers、Next.js middleware、Vercel Edge、Deno、Bun 适配器。边缘无持久内存，状态降级策略写进文档。顺带关闭 Issue #4（Next.js）。

## 8. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 假凭据被第三方扫描器当真 | 不使用真实格式前缀；自动扫描；保留域名只用 `.invalid` / `.example` / 自托管 |
| 假成功变成真实入口 | 只读合成视图、无会话、无 cookie、预算、kill switch、安全评估 |
| hook 被滥用成命令注入 | argv 数组、元数据白名单、超时与频率上限、默认不配置 |
| 读取检测依赖系统配置 | 明说 guard 不能自己检测读取，给 auditd / inotify 日志适配器与模板 |
| 评测成本与结论偏差 | 预算先批、固定种子、报告样本量与对照组、结论不挑样 |
| 范围膨胀成大型蜜罐平台 | 每个版本设验收闸门；达不到就不合入默认；不做 SSH/数据库协议的完整仿真 |

## 9. 开放问题（待 Dan 决定）

1. 评测使用的模型和费用上限。
2. 假凭据真实度与"不使用真实厂商前缀"之间的取舍：默认保持严格不用；是否允许运营者自行配置自家的前缀格式（仅用于自家系统）。
3. v0.6 假成功仍需安全评估与单独批准；v0.5a Node 本地 hooks 已实现，opt-in/默认关闭，示例仅记录日志。
4. v0.7a 已实现程序与本地隔离模板，尚未发布，部署由运营者负责。
