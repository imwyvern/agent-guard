# Codex 合同：v0.7c（可选观测型自动化行为信号 `automationSignals`：无静态资源加载、跳过 `robots.txt`、`HEAD`/`OPTIONS` 枚举；Node + Web 共享、BS-1～BS-7 验收与 2026-12-21 同类动态及文档同步）

- 依据：[roadmap.md](roadmap.md) §4.3（`Mechanical timing` 其余待做信号：无静态资源加载、跳过 robots、`HEAD`/`OPTIONS` 枚举，借鉴 Drosera 三轴分离）、[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md)、[positioning.md](positioning.md)、[edge.md](edge.md)、[security-review.md](security-review.md)。
- 前置确认：`v0.4b`–`v0.7b` 与 Dependabot PR #18 均已合入 `main`。本批补齐 `docs/roadmap.md` §4.3 中最后一项无需额外付费预算、不触碰红线的深层观测能力：**可选、默认关闭的自动化行为信号（`automationSignals`）**，同时同步 `2026-12-21（HKT）` 同类生态动态与全仓文档状态。
- 严格红线与边界（全部硬性）：
  1. **严禁触碰任何红线或待批门禁项**：不发 npm、不打 tag、不建 GitHub Release、不发布容器镜像、不新增 `.github/workflows` CI；不实现 Issue #9 假成功运行时代码；不运行 Issue #11 付费真实 LLM 评测；**严禁修改 `deploy/compose.yaml` 或 `test/unit/deploy.test.ts`（含 `DI-8b` 断言）**；不部署到任何服务器，不发送外部消息。
  2. **零新增依赖、零新增 RegExp 字面量、tests add-only**：**严禁修改 `package.json` 或 `package-lock.json`**（运行时依赖保持 `0`）；`src/` 中**严禁新增任何 RegExp 字面量**（静态资源与路径判断全部采用纯字符串/后缀/前缀检查，确保 `test/unit/regex-security.test.ts` 原样通过）；**现有测试文件一行不得删改**（仅新增测试文件 `test/unit/behavior-signals.test.ts`）。
  3. **默认关闭、零热路径回归、三轴严格隔离**：`automationSignals.enabled` 默认 `false`；关闭或未配置时不分配状态、不改变任何默认事件/响应/`signals`/`score`/`severity`/`prometheusText()`。即使显式启用，新信号也**只输出到独立可选字段 `event.automation_signals`**，永不提升 `score` 或 `severity`，永不升级 `incident.confidence`，永不满足 `trap.gate` 或触发 `delay`/`rateLimit`/`block`/`maze`/`hooks`，永不对普通正常请求单独发事件；verified crawler（含受信任 `web_bot_auth`）与 allowlist 永不记录状态、永不附带 `automation_signals`。
  4. **6 语 README 守卫**：不改任何现有 fenced code block（保证 6 份 README 代码块 100% 逐字节一致），严格守护 `test/unit/entry-docs.test.ts` 中的所有受检短语与相对链接。
  5. **零外部品牌词与规范提交署名**：全仓严禁出现任何外部业务品牌词。所有 git 提交末尾必须附一次 `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`。

---

## 1. v0.7c-1：共享观测型自动化行为信号模块（Node + Web）与 BS-1～BS-7 验收

### 1.1 配置与类型（`src/types.ts`、`src/config.ts`、`schema/event.v1.json`）

1. **`src/types.ts`**：
   - 导出类型：
     ```ts
     export type AutomationSignal = 'no_static_assets' | 'skipped_robots' | 'head_options_enum';
     export interface AutomationSignalsConfig {
       /** Opt-in observational behavior signals on the automation axis; default false. */
       enabled?: boolean;
       /** Distinct non-static, non-API GET page paths before emitting no_static_assets. Default 5 (2–50). */
       minPageRequests?: number;
       /** Distinct HEAD/OPTIONS paths before emitting head_options_enum. Default 4 (2–50). */
       minMethodEnumPaths?: number;
       /** Bounded Node LRU client capacity; default 2048 (1–50000). */
       capacity?: number;
       /** Optional absolute path prefixes treated as static assets (default ['/static/', '/assets/']); max 32 entries. */
       staticPrefixes?: string[];
     }
     ```
   - 在 `AgentGuardEvent` 追加可选字段：
     ```ts
     /** Opt-in observational behavioral signals on the automation axis; independent of detection score and severity. */
     automation_signals?: AutomationSignal[];
     ```
   - 在 `AgentGuardConfig` 追加可选字段：`automationSignals?: AutomationSignalsConfig;`。
   - 确认 `src/index.ts` 与 `src/web/index.ts` 正常 re-export `AutomationSignal` 与 `AutomationSignalsConfig` 类型。
2. **`src/config.ts`**：
   - 在 `validateConfig` 中校验 `c.automationSignals`（若已提供）：
     - 必须为普通对象（非 `null`、非数组），否则抛 `AgentGuardConfigError`；
     - `enabled` 若提供必须为 `boolean`；
     - `minPageRequests` 若提供必须为安全整数 `2..50`；
     - `minMethodEnumPaths` 若提供必须为安全整数 `2..50`；
     - `capacity` 若提供必须为安全整数 `1..50000`；
     - `staticPrefixes` 若提供必须为数组（长度 `<= 32`），每项为非空字符串、以 `'/'` 开头、长度 `<= 128`、不含控制字符/空白/`?`/`#`（用纯字符遍历检查，**不新增 RegExp**）。
3. **`schema/event.v1.json`**：
   - 保持 `required`、`additionalProperties: false` 与 `properties.event.enum` 原封不动；
   - 在 `properties` 中新增可选字段 `automation_signals`：
     ```json
     "automation_signals": {
       "type": "array",
       "items": {
         "enum": [
           "no_static_assets",
           "skipped_robots",
           "head_options_enum"
         ]
       },
       "uniqueItems": true,
       "maxItems": 3,
       "description": "Opt-in observational behavioral signals on the automation axis; independent of detection score, severity and trap gates"
     }
     ```

### 1.2 Web-neutral 纯逻辑模块（`src/core/behavior.ts`）

新建 `src/core/behavior.ts`（严格 Web-neutral：**零 `node:*`、零 `Buffer`、零 `process`、零 RegExp 字面量**）：

1. **静态资源判定 `isStaticAssetPath(path: string, staticPrefixes?: readonly string[]): boolean`**：
   - 将 pathname 转为小写，先检查是否以任一 `staticPrefixes`（默认 `['/static/', '/assets/']`，规范化前缀匹配）开头；
   - 再检查最后一段 basename 的后缀（从最后一个 `.` 起，要求 `.` 不在段首以免误把 `/.env` 视为扩展名）：内置后缀集合包含 `.css`、`.js`、`.mjs`、`.cjs`、`.map`、`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.ico`、`.woff`、`.woff2`、`.ttf`、`.otf`、`.eot`、`.avif`、`.wasm`。
2. **紧凑可序列化状态 `BehaviorSnapshot`**：
   ```ts
   export interface BehaviorSnapshot {
     seenAt: number;
     seenRobots: boolean;
     seenStatic: boolean;
     pages: string[];      // 有界去重路径集合，长度上限为 minPageRequests，每条路径截断至 <= 128 字符
     methodEnum: string[]; // 有界去重 HEAD/OPTIONS 路径集合，长度上限为 minMethodEnumPaths，每条路径截断至 <= 128 字符
   }
   ```
   - 过期时间窗为 `30 * 60_000` ms（与 `Clients` / `stateTtl` 一致）；若 `now - state.seenAt >= 1_800_000`（时钟回拨安全：`Math.max(0, now - state.seenAt)`），重置为全新空状态。
3. **请求记录 `observeBehavior(state: BehaviorSnapshot, input: { method: string; path: string; accept?: string }, options: ResolvedBehaviorOptions, now: number): BehaviorSnapshot`**：
   - `path === '/robots.txt'`：`state.seenRobots = true`，不计入 `pages`。
   - `isStaticAssetPath(path, options.staticPrefixes)`：`state.seenStatic = true`，不计入 `pages`。
   - `method === 'HEAD' || method === 'OPTIONS'`：若 `state.methodEnum.length < options.minMethodEnumPaths` 且不在 `state.methodEnum` 中，追加截断路径。
   - `method === 'GET'` 且非 `/robots.txt`、非静态资源、非 `/api/`（`path !== '/api'` 且 `!path.startsWith('/api/')`），且 `Accept` 头不是纯 JSON API 客户端（即不满足：小写 `accept` 含 `'application/json'` 且不含 `'text/html'` 与 `'*/*'`）：若 `!state.seenStatic` 且 `state.pages.length < options.minPageRequests` 且不在 `state.pages` 中，追加截断路径。
4. **信号求值 `behaviorSignals(state: BehaviorSnapshot, eventType: AgentGuardEvent['event'], options: ResolvedBehaviorOptions): AutomationSignal[] | undefined`**：
   - 仅对 `decoy_hit`、`canary_replay`、`probe`、`ai_discovery` 四类观测事件求值；对 `crawler_bypass`、`alert_sent`、`alert_failed`、`trap_block`、`trap_circuit_open`、`exhaust_budget_spent`、`canary_callback`、`honeyfile_read`、`incident_*`、`hook_result` 一律返回 `undefined`。
   - 按固定确定顺序组装：
     1. 若 `!state.seenStatic && state.pages.length >= options.minPageRequests` → 加入 `'no_static_assets'`；
     2. 若 `!state.seenRobots && (eventType === 'decoy_hit' || eventType === 'probe' || eventType === 'ai_discovery')` → 加入 `'skipped_robots'`；
     3. 若 `state.methodEnum.length >= options.minMethodEnumPaths` → 加入 `'head_options_enum'`。
   - 结果为空数组时返回 `undefined`（事件中完全省略 `automation_signals` 字段）。
5. **Node 有界 LRU 容器 `BehaviorTracker`**：
   - 参照 `src/core/timing.ts` 的 `Map` LRU 实现，默认 `capacity = 2048`（可配 `1..50000`），暴露 `size`、`observe(key, input, now)` 与 `signals(key, eventType, now)`。

### 1.3 Node 与 Web 核心接入（`src/core/inspect.ts`、`src/web/state.ts`、`src/web/index.ts`）

1. **Node（`src/core/inspect.ts`）**：
   - 仅当 `config.automationSignals?.enabled === true` 时构造 `behavior = new BehaviorTracker(config.automationSignals)`；默认 `undefined`（关闭时零分配、零额外开销）。
   - 记录时机：**必须在 `allowed(req)`、`auth?.verified && auth.trusted` 与 `uaBypass / customCrawler verified` 绕过返回之后**，且在发现 DNS `verified?.verified` 时跳过记录，确保 allowlist 与任何已验证爬虫既不进入状态也不附带 `automation_signals`。
   - 对非绕过请求（排除 `context?.tcpBanner`）调用 `behavior.observe(key, { method: req.method, path: req.path, accept: typeof headers.accept === 'string' ? headers.accept : undefined })`。
   - 在 `push(event)` 中：若 `behavior` 已启用且 `!verified?.verified`，调用 `behavior.signals(key, event.event)`，非空时写入 `event.automation_signals`。**不得修改 `state.score`、`event.score`、`event.severity`、`event.signals`、`incidents`、`trap` 或 `hooks` 逻辑。**
2. **Web（`src/web/state.ts`、`src/web/index.ts`）**：
   - 在 `ClientState` 中新增可选 `behavior?: BehaviorSnapshot`；在 `WebState` 中提供 `behavior(state, input)` 方法——**无 `this.store` 时直接返回 `undefined`**（与 `timing` 的无 store 降级语义完全一致）；TTL 过期时同步清理 `delete state.behavior`。
   - 在 `src/web/index.ts` 中：仅当 `config.automationSignals?.enabled === true` 且通过 `allowed`、`auth?.verified && auth.trusted`、`crawler_bypass` 绕过检查之后，在 `state.run(key, ...)` 内调用 `state.behavior(client, ...)`；在 `push(event)` 内按 `behaviorSignals(...)` 附带 `event.automation_signals`（同样严格隔离 `score`/`severity`/`signals`/`incident`/`trap`）。
   - 若无 `StateStore` 时已有的单次降级警告保持原样（不破坏任何既有测试对警告字符串的断言）。

### 1.4 验收测试套件（新增 `test/unit/behavior-signals.test.ts`，BS-1～BS-7）

**tests add-only：绝不修改任何既有测试文件**，在 `test/unit/behavior-signals.test.ts` 中覆盖：
- **BS-1（默认关闭与零回归）**：未配置或 `automationSignals: { enabled: false }` 时，Node 与 Web 均省略 `automation_signals`，响应、`signals`、`score`、`severity`、`prometheusText()` 与基线完全一致。
- **BS-2（`no_static_assets` 精确边界）**：连续访问 5 个非静态 HTML 页面（`/`, `/about`, `/pricing`, `/docs`, `/blog`）后再命中 `/.env` 或 `/wp-admin` 产出 `no_static_assets`；访问过任意静态资源（`/static/site.css`、`/assets/app.js`、`/favicon.ico`、`/logo.png`）的模拟人类浏览器永不产出 `no_static_assets`；带 `Accept: application/json` 的 API 客户端与 `/api/*` 路径不产出 `no_static_assets`；不足阈值（4 个页面）不产出；正常浏览 20 个页面不发任何事件（零误报）。
- **BS-3（`skipped_robots` 与既有 `robots_then_disallowed` 互补）**：未访问 `/robots.txt` 直接命中 `/.env`、`/wp-admin` 或 `/llms.txt` 时产出 `skipped_robots`；先访问 `/robots.txt` 后再命中诱饵时不产出 `skipped_robots`（且既有 `signals` 中的 `robots_then_disallowed` 行为保持不变）；单独在普通路径上触发 `canary_replay` 不误标 `skipped_robots`。
- **BS-4（`head_options_enum` 精确边界）**：对 4 个不同路径发 `HEAD`/`OPTIONS` 探测后命中诱饵/探测点时产出 `head_options_enum`；普通 CORS 预检（1–2 个路径 `OPTIONS`）或单次 `HEAD /.env` 不产出 `head_options_enum`；重复对同一路径发 10 次 `OPTIONS` 不超过去重阈值。
- **BS-5（Drosera 三轴隔离与爬虫/白名单免疫）**：即使同时满足全部 3 项 `automation_signals` 且 `automation_score === 1`，事件 `score`、`severity`、`signals`、`incident.confidence` 及 `mode: 'trap'`（`delay`/`rateLimit`/`block`/`maze`）决策与关闭 `automationSignals` 时 100% 一致；allowlist IP/UA/Header、verified crawler（`ua-bypass` / DNS / `custom`）及受信任 `web_bot_auth` 签名请求永不产出 `automation_signals` 且不污染行为状态。
- **BS-6（Node / Web 一致性、无 store 降级、LRU 上限、TTL 过期与配置校验）**：Node `createAgentGuard` 与 Web `createWebGuard({ store: memoryStore() })` 在全部组合下产出一致的 `automation_signals`；无 `store` 的 `createWebGuard` 干净省略 `automation_signals`；LRU 超容淘汰与 30 分钟 TTL 过期生效；非法配置值（非布尔、越界阈值/容量、非法 `staticPrefixes`）均抛出 `AgentGuardConfigError`。
- **BS-7（Schema 严格校验与 Web-neutral / 零正则断言）**：用 Fastify AJV 验证含 `automation_signals` 的真实事件通过 `schema/event.v1.json`，非法值/重复值/超过 3 项均被拒绝；静态断言 `src/core/behavior.ts` 零 `node:*`、零 `Buffer`、零 `process`、零 RegExp 字面量。

---

## 2. v0.7c-2：2026-12-21（HKT）同类生态动态与全仓文档同步

1. **`docs/roadmap.md`**：
   - 顶部状态日期更新至 `2026-12-21（HKT）`，注明 `v0.7c` 已补齐可选、默认关闭的自动化行为信号（`automationSignals`：无静态资源加载、跳过 `robots.txt`、`HEAD`/`OPTIONS` 枚举，Node + Web 共享，仅输出在 `automation_signals` 观测轴）；
   - 在 `## 1. 现状扫描（Landscape，2026-12）` 顶部新增一段 **2026-12-21（HKT）同类动态**（仅核实公开事实，零代码复用）：
     - **Beelzebub**（`beelzebub-labs/beelzebub`，GPL-3.0，零代码复用）：2026-12-17 发布 `v3.10.2`（合入 `#408` 停推旧 Docker Hub、`#378` 输出校验 `user` 角色包裹、`#338` 云端热重载与按服务 `Stop`、`#419` SSH banner 测试与主机密钥文档及 Go 依赖更新），另在 2026-12-15 合入 `#421` 为命令规则增加可选 `severity`。`agent-guard` 保持确定性静态诱饵（零运行时 LLM）且事件已原生带分级 `severity`，仅借鉴思路、零代码复用；
     - **IETF `webbotauth` 工作组**：核心协议草案仍为 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29，尚无 `-02`）；外围个人草案 `draft-suresh-webbotauth-verification-outcome` 于 2026-12-18 更新至 `-04`（验证结果上报格式），不影响本库基于 `-01` 的请求验签实现；
     - **Cloudflare AI Labyrinth**、**Snare**（`v0.8.1`）、**Sundew**（`v0.3.1`）、**Oubliette Trap**（`v0.4.0`）、**Drosera**（`v0.3.0`）：2026-12-14 至 2026-12-21 无新版本或提交。
   - 更新 §4.3 `Mechanical timing` 行：注明 `no_static_assets`、`skipped_robots`、`head_options_enum` 已在 **v0.7c（unreleased，opt-in、默认关闭）** 实现并共享给 Node 与 Web，严格隔离于 `automation_signals` 观测轴，不参与 `score`/`severity`/`trap`。
2. **`docs/plan-v0.5-v0.7.md`、`docs/positioning.md`、`docs/security-review.md`、`docs/edge.md`、`CHANGELOG.md`**：
   - `docs/plan-v0.5-v0.7.md`：更新状态日期至 `2026-12-21（HKT）`，在总览表补充 `v0.7c（已实现 / unreleased，opt-in、默认关闭）` 行；
   - `docs/positioning.md`：更新状态日期至 `2026-12-21 (HKT)`，补充 `v0.7c` 观测型自动化行为信号及诚实边界（不单独判 `agent`、不触发阻断）；
   - `docs/security-review.md`：更新至 `v0.7c, unreleased (2026-12-21 HKT)`，简述 `automationSignals` 的有界 LRU、30 分钟 TTL、零新增 RegExp 字面量、爬虫/白名单免疫与三轴隔离；
   - `docs/edge.md`：更新降级表补充 `automationSignals`（无 `StateStore` 时自动关闭，有 `store` 时可用，Node 核心可用），顺手修正第 29 行过时的 `Helm remains planned.`（说明本地 Helm 模板已在 `deploy/helm/agent-guard/` 提供，公开 Chart 仓库仍待批）；
   - `CHANGELOG.md`：在 `[Unreleased]` 下新增 `2026-12-21 (HKT)` 的 `v0.7c` 条目。
3. **六语 README（`README.md` 与 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md`）**：
   - 在既有说明段落中以简洁散文补充 `v0.7c` 可选、默认关闭的 `automationSignals`（`no_static_assets` / `skipped_robots` / `head_options_enum`，仅作 `automation` 轴观测，不升严重级别、不触发 trap）；
   - **严禁改动任何 fenced code block**，并确保 `test/unit/entry-docs.test.ts` 100% 通过。

---

## 3. 提交拆分与验收清单

按清晰原子提交落盘（每条 commit message 末尾附一次 `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`）：
1. `feat(core): add opt-in observational automation behavior signals (v0.7c-1)`
2. `docs: document v0.7c behavior signals and sync landscape (v0.7c-2)`

验收全部必须通过：
- `npm run build`
- `npm run typecheck`
- `npm run lint`
- `npm run check:neutral`
- `npm run bench:deception-lint`
- `npm run smoke:workers`
- `npm run smoke:bun`
- `npm audit --omit=dev`（0 vulnerabilities，0 runtime dependencies）
- `npm pack --dry-run --json --ignore-scripts`（白名单不变，排除 `deploy/` 与 `bench/`）
- 非 Linux / 非 DI-8f 全量 `vitest` 测试全绿（含 `test/unit/behavior-signals.test.ts`、`test/unit/entry-docs.test.ts`、`test/unit/event-schema.test.ts`、`test/unit/regex-security.test.ts`、`test/unit/timing.test.ts`、`test/unit/web-differential.test.ts`）
- 6 语 README fenced code blocks 逐字节一致
- 全仓外部品牌零命中检查通过
