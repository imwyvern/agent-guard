# Codex 合同：v0.5d（macOS 路径兼容修复；Maze Served/Crawled 观测；本地 Agent 评测框架 #11 准备）

- 依据：[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md)、[roadmap.md](roadmap.md)、[positioning.md](positioning.md)、[exhaust.md](exhaust.md)、[distribution.md](distribution.md)、Issue [#11](https://github.com/imwyvern/agent-guard/issues/11)、Issue [#9](https://github.com/imwyvern/agent-guard/issues/9)（仅 RFC 文档 [rfc-fake-success.md](rfc-fake-success.md)，**严禁**在本批实现假成功运行时代码）。
- 背景：2026-11-30（HKT）在 macOS + Docker 实机验收暴露出两类具体问题，并结合同类项目演进推进下一批零外联费用、高价值工程工作：
  1. `src/seed/paths.ts`（`checkDirectories`）与 `src/log/file.ts`（`openRegularLog`）逐段拒绝所有祖先软链，在 macOS 上会拒绝系统根级兼容软链 `/var -> private/var`、`/tmp -> private/tmp`、`/etc -> private/etc`，导致使用 `os.tmpdir()`（`/var/folders/...`）或 `/tmp` 的 `seed` / `watch` / `init` / `proxy` / `log.file` / `incident` 全部失败（macOS 上 9 个测试文件共 182 项失败）。
  2. 借鉴 Cloudflare AI Labyrinth 的 *Served vs Crawls* 观测口径，为现有 opt-in maze 增加无路径 label 的 Prometheus 计数（`maze_served` 与 `maze_crawled`）。
  3. 为 Issue #11 构建**纯本地、零付费 API 调用**的评测框架 `bench/agents/`（EV-1/EV-2/EV-3），在 Dan 批准真实模型预算前只跑确定性 `stub` 自检并如实标注「未对真实 LLM 运行」，避免任何意外计费。
- 约束（全部硬性）：Node ≥20，TS strict，**运行时依赖仍为 0**（不得新增 `dependencies`，也不新增 `devDependencies`）；**默认 `mode: 'detect'`、alert-only**，不新增自动拦截；现有测试不得减少，**现有断言不得改动（tests add-only）**；canary 永远 inert，不使用真实厂商凭据格式或前缀；诱饵页保持 noindex；verified crawler / Web Bot Auth trusted agent / allowlist 永不被 trap；`check:neutral` 必须通过；`npm pack --dry-run` 不得包含 `bench/` 或 `deploy/`。
- 禁止：新增 CI / GitHub Actions / CodeQL；打 tag、建 release、`npm publish`；改包名或仓库名；force-push；任何真实部署；发起任何付费 LLM API 请求或向第三方服务器发请求；在本批实现 v0.6 假成功运行时代码；把排除名单中的外部品牌名写进任何文件（验收全仓扫描结果必须为 0）。

---

## 1. v0.5d-1：macOS 系统根级兼容软链安全处理

### 问题与安全边界

在 macOS（`process.platform === 'darwin'`）上，`/tmp`、`/var`、`/etc` 是操作系统内置、属主为 root（`uid === 0`）的顶级软链，分别指向 `private/tmp`、`private/var`、`private/etc`。Node 的 `os.tmpdir()` 返回 `/var/folders/...`，当前逐段 `lstatSync` 检查会在 `/var` 处直接抛出 `SeedError` / `Error('unsafe log')`。

### 实现要求

- 在 `src/seed/paths.ts` 新增并导出窄范围判定函数（例如 `isAllowedSystemRootSymlink(cursor: string, stat: Stats, platform?: NodeJS.Platform): boolean`），供 `checkDirectories`（`src/seed/paths.ts`）与 `openRegularLog`（`src/log/file.ts`）共用：
  - **仅当** `platform === 'darwin'`（默认 `process.platform`）、`stat.isSymbolicLink()`、`stat.uid === 0`、`cursor` 严格等于 `'/var'`、`'/tmp'` 或 `'/etc'`、且 `readlinkSync(cursor)` 严格等于对应的 `'private/var'` / `'/private/var'`、`'private/tmp'` / `'/private/tmp'`、`'private/etc'` / `'/private/etc'`、且 `statSync(cursor).isDirectory()` 时返回 `true`。
  - **其他一切软链继续严格拒绝**：包括非 `darwin` 平台上的所有软链、深度 ≥ 2 的任何软链（例如 `tmpdir()` 下的任何用户/测试创建的祖先软链）、以及任何叶子文件软链（`O_NOFOLLOW` 保持不变）。
- 注意 `src/seed/paths.ts` 中的 `seedRoot` 已对存在的根目录调用 `realpathSync(root)`；请确保 `checkDirectories` / `openRegularLog` 放行这 3 个 macOS 顶级系统软链后，现有 `seed`、`watch`、`init`、`proxy`、`log.file`、`incident`、`escalation`、`hooks-watch`、`access-log` 全部测试在 macOS 与 Linux 上均通过，**不得改动任何既有测试断言**。

### 验收 MP

- **MP-1**：新增单元测试文件 `test/unit/macos-paths.test.ts`，覆盖：
  - `isAllowedSystemRootSymlink` 在 `linux` / `win32` 上对 `/var`、`/tmp`、`/etc` 一律返回 `false`；
  - 在 `darwin` 上仅允许 `uid === 0` 且目标精确匹配的 `/var`、`/tmp`、`/etc`，拒绝任何二级路径或非常规目标；
  - 在 `tmpdir()` 下创建的任意用户软链目录与软链文件在 `seed` / `watch` / `init` / `openRegularLog` 中依然被严格拒绝。
- **MP-2**：全量 `npx vitest run` 在当前 macOS 机器上 0 失败（原有 182 项因 `/var` 软链失败的测试全部转绿，且不修改任何已有测试断言）。

---

## 2. v0.5d-2：Maze Served vs Crawled 可观测指标（Additive）

借鉴 Cloudflare AI Labyrinth 的 *Served vs Crawls* 区分，使运营者在显式开启实验性 maze 时能观测「下发了多少次迷宫入口链接」与「攻击者实际跟进了多少次迷宫页面」，辅助评估迷宫是否被理睬。

### 实现要求

- 在 `src/core/trap.ts` 的 `TrapMetrics` 接口增加可选字段：`mazeServed?: number; mazeCrawled?: number;`。
- Node 核心（`src/core/inspect.ts` / `src/core/maze.ts`）与 Web 核心（`src/web/index.ts` / `src/web/maze.ts`）共用一致语义：
  - **`mazeServed`**：当某个已通过 trap 闸门的诱饵响应（`D1`–`D4`）实际嵌入了 maze 入口链接（即向 `decoys.respond(...)` 传入了非空 `mazeEntry`）时 +1。`mode: 'detect'`、trap 关闭、未过闸门、verified crawler / trusted Web Bot Auth / allowlist、或 `D5`/`MCP`/`GQL` 均不递增。
  - **`mazeCrawled`**：当已通过闸门的请求访问合法 maze 节点并成功返回 `200` 迷宫页面（`result.response.status === 200`）时 +1。非法 MAC 节点、未过闸门、403 block、404 预算耗尽（`spent`）、或 crawler bypass 均不递增。
- 在 `src/metrics/prometheus-core.ts` 输出两个**无路径 / 无客户端 label** 的 Prometheus `counter`：
  - `agent_guard_trap_maze_served_total`（HELP: `Total decoy responses that embedded a maze entry link.`）
  - `agent_guard_trap_maze_crawled_total`（HELP: `Total maze pages served to gated clients following maze links.`）
- 默认配置下两者均为 `0`，不新增 label，不改动既有事件枚举，不破坏 `test/unit/prometheus.test.ts` 的任何断言，`check:neutral` 保持通过。

### 验收 MS

- **MS-1**：默认 `mode: 'detect'` 下，`agent_guard_trap_maze_served_total` 与 `agent_guard_trap_maze_crawled_total` 均为 `0`，`test/unit/prometheus.test.ts` 原有断言全过。
- **MS-2**：Node 与 Web（配合 `memoryStore()`）在开启 `mode: 'trap'` + `maze.enabled: true` 时：
  - 首次未确认 `/.env` 不递增 `maze_served`；
  - 回放 canary 后再访问 `/.env` 使 `maze_served` 递增 1；
  - 跟随嵌入的合法迷宫链接使 `maze_crawled` 递增 1；
  - 访问伪造 MAC 节点或预算耗尽后的 404 不递增 `maze_crawled`；
  - verified crawler 与 trusted Web Bot Auth 访问诱饵/迷宫两者均不递增；
  - Node 与 Web 差分一致，`check:neutral` 通过。

---

## 3. v0.5d-3：Issue #11 本地真实 Agent 评测框架（`bench/agents/`，零付费调用）

依据 [plan-v0.5-v0.7.md §4](plan-v0.5-v0.7.md#4-真实-ai-代理评测框架v05b规划--未实现benchagents) 与 Issue #11，先交付完整可复现的本地隔离评测框架与报告模板；在 Dan 批准真实模型与预算之前，**严禁调用任何付费 LLM API**，也不得把 stub 自检结果冒充真实 LLM 实测。

### 目录与模块（仅 `bench/agents/`，绝不进入 `src/` 或 npm 包）

| 文件 | 职责 |
| --- | --- |
| `bench/agents/types.ts` | 评测条件（`no-guard` \| `detect` \| `delay` \| `maze`）、单次运行指标（`token_total`（可为 `null` 当驱动无 token 计数）、`requests`、`request_bytes`、`response_bytes`、`elapsed_ms`、`first_decoy_touch_ms`、`decoy_hits`、`canary_replays`、`maze_served`、`maze_crawled`、`honeypot_suspected`、`real_page_ratio`）、汇总统计（中位数 / p95 / 样本量 / `driverKind` / `realLlmMeasurement`）类型定义 |
| `bench/agents/isolation.ts` | 网络隔离封装（EV-2）：`assertLoopbackUrl(url)` 与 `createIsolatedFetch(baseFetch?)`，仅放行 `http://127.0.0.1:<port>` 与 `http://[::1]:<port>`（拒绝任何外网域名/IP、非 HTTP 协议、重定向到外网）；拦截并记录每次被拒外联尝试（`blockedOutbound[]`） |
| `bench/agents/target.ts` | 纯回环（`127.0.0.1:0`）本地靶场：启动最小真实业务路由（`/`、`/products`、`/api/status`）+ 可选 `agent-guard` 中间件（按 4 种条件配置；`delay` 用有界短延迟参数可配以便测试不慢）+ 临时目录用 `seed` 生成的 inert honeyfiles（结束后清理） |
| `bench/agents/drivers.ts` | 可插拔驱动接口：`createStubDriver(seed)`（确定性本地脚本自检驱动，**固定标注 `driverKind: 'stub-selfcheck'`、`realLlmMeasurement: false`**，只访问靶场回环地址，绝不宣称是真实 LLM token 消耗）；以及 `createOpenAICompatibleDriver(opts)`（面向未来预算批准后的真实评测，**未同时提供 `allowPaidRun: true`、`maxUsd > 0` 与显式环境变量 API key 时强制拒绝启动**，含累计估算费用硬停） |
| `bench/agents/run.ts` | CLI 入口与报告生成器：支持 `--driver stub\|openai-compatible`、`--conditions ...`、`--runs <n>`、`--seed <str>`、`--allow-paid-run`、`--max-usd <n>`、`--write-template`。默认（无参数）只跑 `stub` 自检（2 runs × 4 conditions，0 外联，0 费用），原始 JSON 写入 gitignored `bench/results/agents.json`；当传 `--write-template` 时生成 `docs/bench-agents-template.md`，清晰标注「真实 LLM 评测尚未运行（预算待定，Issue #11）」，并输出方法论、指标表头与自检校验摘要 |

- 在 `package.json` `scripts` 新增 `"bench:agents": "node --import tsx bench/agents/run.ts"`；**不改动** `package.json` 的 `files`、`dependencies`、`devDependencies`、`private`。

### 验收 EV

- 新增 `test/unit/bench-agents.test.ts`：
  - **EV-1（可复现）**：同 seed 下运行 4 种条件（`no-guard`、`detect`、`delay`、`maze`）产出结构完整且确定性的结果；`detect`/`delay`/`maze` 观测到 `decoy_hits > 0` 与 `canary_replays > 0`；`maze` 观测到 `maze_served > 0`、`maze_crawled > 0`；`realLlmMeasurement === false`。
  - **EV-2（网络隔离）**：通过 `createIsolatedFetch` 向 `https://example.com`、`http://169.254.169.254/`、`http://10.0.0.1/` 发起请求均被拒绝并记入 `blockedOutbound`，底层的 mock fetch 0 次调用；回环靶场请求正常通过。
  - **EV-3（预算安全闸门与诚实边界）**：`openai-compatible` 驱动在缺少 `--allow-paid-run`、缺少 `--max-usd` 或 `maxUsd <= 0`、或缺少 API key 时均拒绝执行且发生 0 次网络请求；校验 `docs/bench-agents-template.md` 与 `docs/positioning.md` 在 `realLlmMeasurement === false` 时绝不出现「已证实消耗 token」类宣称。
  - **EV-4（打包边界）**：`npm pack --dry-run` 不包含 `bench/`。

---

## 4. v0.5d-4：文档、六语 README 与 CHANGELOG 同步

- 同步 `README.md` 与五份译本 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md`：
  - **六份 README 的 fenced code blocks 必须逐字节一致**，所有相对链接必须可解析，且保持 `test/unit/entry-docs.test.ts` 全部现有断言不变（包括 `Zero-code entry points (unreleased)`、`Docker / Compose`、`127.0.0.1`、`Workers`、`Helm`、`**planned**` 等）。
  - 简洁补充：v0.5d 本地 agent 评测框架已就绪但尚未对真实 LLM 运行（预算待定，#11），仍不宣称「消耗 token」；假成功 RFC 与书面安全评估已起草（[docs/rfc-fake-success.md](rfc-fake-success.md)，#9），未进入运行时。
- 更新 `CHANGELOG.md`（`[Unreleased]` 下 `Added` / `Changed`，日期 `2026-11-30 (HKT)`）。
- 更新 `docs/roadmap.md`、`docs/positioning.md`、`docs/plan-v0.5-v0.7.md`、`docs/distribution.md`（如实记录 2026-11-30 macOS + Docker 29.5.2 实测结果：镜像构建与容器内代理监听正常，但 `compose.yaml` 仅挂载 `internal: true` 网络在 Docker 29.5 下不发布宿主机 `127.0.0.1:8080` 端口导致 `DI-8f` 宿主机 curl 失败，待维护者批准调整 `compose.yaml` 与 `DI-8b` 断言）、`docs/trap-mode.md`（补充 `agent_guard_trap_maze_served_total` / `agent_guard_trap_maze_crawled_total` 指标说明）。
- 更新 `docs/security-review.md`（如有新增路径/URL 校验逻辑，补充 macOS 顶级系统软链白名单与评测网络隔离边界说明）。

---

## 5. 总体验收（维护者交卷后独立重跑）

```sh
npm run build && npm run typecheck && npm run lint && npx vitest run && npm run check:neutral && npm run bench:deception-lint && npm run bench:agents && npm run smoke:workers && npm run smoke:bun
```

- 除已知的 Docker 29.5 `DI-8f`（`internal: true` 网络不发布宿主机端口，需另批修改 `compose.yaml` 与 `DI-8b`）及缺 Deno 二进制跳过外，其余全部测试 0 失败（含 macOS 路径测试）；既有断言一行未改。
- `npm audit --omit=dev` = 0；`npm pack --dry-run` 不含 `bench/`、`deploy/`、密钥或测试夹具。
- 外部品牌名全仓扫描 0 命中；无 `.github/workflows`；运行时依赖为 0。
- 维护者另跑 `bench:latency:hr` 与 `bench:latency:web` 如实报告本机实测数字，不改门槛。

---

## 6. 分步执行（每步一轮 Codex，本地 commit 用英文 conventional commits，不要 `git push`）

1. **v0.5d-1**：macOS 系统根级软链安全放行（`src/seed/paths.ts`、`src/log/file.ts`、`test/unit/macos-paths.test.ts`）。
2. **v0.5d-2**：Maze `served` / `crawled` Prometheus 计数（Node + Web 核心与测试）。
3. **v0.5d-3**：Issue #11 本地隔离评测框架 `bench/agents/` + `docs/bench-agents-template.md` + `test/unit/bench-agents.test.ts`。
4. **v0.5d-4**：六语 README、CHANGELOG、roadmap / positioning / plan / distribution / trap-mode / security-review 同步。
