# Codex 合同：v0.5f（RFC 5424 Syslog 导出与零依赖传输；IETF AIPREF `Content-Usage` 与 Web/Edge 诱饵对齐；SPA / Docs 场景套件）

- 依据：[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md)、[roadmap.md](roadmap.md)（§1 robots.txt / AIPREF / `llms.txt`、§4.2 `SPA + auth API` 与 `Docs site`、§5 Syslog 结构化导出与传输）、[positioning.md](positioning.md)、[edge.md](edge.md)、[security-review.md](security-review.md)。
- 背景：2026-12-07（HKT）例行迭代，仓库无未合并 Dependabot PR。对照 `roadmap.md` 推进两项无需外部付费预算、100% 向后兼容、同时覆盖 Node 与 Web/Edge 的工程闭环：
  1. **RFC 5424 结构化 Syslog 导出与 Node 零依赖 `syslogAdapter`（`roadmap.md §5`）**：在 CEF / STIX 2.1 基础上补齐 Web-neutral 的 RFC 5424 结构化格式化器（`formatSyslog`、`syslogSink`）、CLI `agent-guard report --format syslog`，以及 Node 零依赖告警适配器 `syslogAdapter`（支持 RFC 5425 TLS、RFC 6587 TCP Octet-Counting、RFC 5426 UDP，默认拒绝非回环明文传输）。
  2. **IETF AIPREF `Content-Usage` 偏好头、Web/Edge 诱饵对齐与 `SPA + auth API` / `Docs site` 场景套件（`roadmap.md §1 & §4.2`）**：提供 RFC 9651 语法校验的 `contentUsageHeader` / `aiprefRobotsLines`、可复用的 `llmsTxtLine` / `appendLlmsTxt`、构建期无副作用 SPA 注释金丝雀 `spaBundleComment`，在 `WebGuard` 及 Web 适配器上补齐与 Node 对齐的 opt-in 诱饵变换（`robotsLines`、`htmlCommentFor`、`applyLures`），并补齐 `docs/scenarios/spa-auth.md` 与 `docs/scenarios/docs-site.md`。
- 约束（全部硬性）：Node ≥20，TS strict，**运行时依赖仍为 0**（不得新增 `dependencies` 或 `devDependencies`）；**默认 `mode: 'detect'`、alert-only**，不新增自动拦截，不把“违反 `Content-Usage` 偏好”当作攻击信号；现有测试不得减少，**现有断言不得改动（tests add-only）**；canary 永远 inert，不使用真实厂商凭据格式或前缀；诱饵响应保持 `noindex` / `no-store`、无 `Set-Cookie`；verified crawler / Web Bot Auth trusted agent / allowlist 永不被 trap；`check:neutral`、`test/unit/shared-imports.test.ts` 与 `test/unit/regex-security.test.ts` 必须全部通过；`npm pack --dry-run` 不得包含 `bench/` 或 `deploy/`。
- 禁止：新增 CI / GitHub Actions / CodeQL；打 tag、建 release、`npm publish`；改包名或仓库名；force-push；任何真实部署；发起任何付费 LLM API 请求或向第三方服务器发请求；实现 v0.6 假成功运行时代码（Issue #9）；修改 `deploy/compose.yaml` 或 `DI-8b` 既有断言；把排除名单中的外部品牌名写进任何文件（验收全仓扫描结果必须为 0）。
- **正则与中立包特别红线**：
  - 凡被 `src/web/` 引用或列入 `shared` 的模块，严禁出现 `node:*`、`Buffer`、`process`（含任何名为 `process` 的标识符）或 `nodeCrypto`（见 `test/unit/shared-imports.test.ts` 与 `scripts/check-neutral.ts`）。
  - `test/unit/regex-security.test.ts` 会扫描 `src/` 下每一个正则字面量（并禁止 `new RegExp(...)`），要求每个字面量都在 `docs/security-review.md` 或 `docs/scenarios/mcp.md` 中登记且在 100k 对抗输入下 `<50 ms`。新模块**优先使用字符表 / 字符串扫描辅助函数**（零新增正则字面量最稳妥）；若确需新增任何正则字面量，必须同步登记到 `docs/security-review.md`。

---

## 1. v0.5f-1：RFC 5424 结构化 Syslog 导出与 Node 零依赖 `syslogAdapter`

### Web-neutral RFC 5424 格式化器（`src/export/siem.ts`）

- 保持 `src/export/siem.ts` 100% Web-neutral，保留既有 `formatCef`、`cefSink`、`toStixBundle` 行为不变，新增并从根入口 `src/index.ts` 与 Web 入口 `src/web/index.ts` 同步导出：
  - `SyslogOptions`：`{ facility?: number; hostname?: string; appName?: string; procId?: string; sdId?: string }`
  - `formatSyslog(event: AgentGuardEvent, options?: SyslogOptions): string`
  - `syslogSink(write?: (line: string) => void, options?: SyslogOptions): (event: AgentGuardEvent) => void`
- **RFC 5424 格式规范（`formatSyslog`）**：
  1. 输入先经 `exportEvent(event)` 清洗（剥离控制字符并剔除残留 `*-CANARY-*` 令牌，不修改传入对象）。
  2. `facility`：默认 `10`（security/authorization）；校验为 `0..23` 的安全整数（`Number.isSafeInteger`），否则抛出 `RangeError`。
  3. 严重级别映射：`critical → 2`（Critical），`high → 3`（Error），`medium → 4`（Warning），`info → 6`（Informational），`debug → 7`（Debug）；计算 `pri = facility * 8 + sev`。
  4. Header 各字段（单行，无尾随 `\r`/`\n`）：
     - `<TIMESTAMP>`：若 `Number.isFinite(Date.parse(e.ts))` 输出 `new Date(Date.parse(e.ts)).toISOString()`，否则输出 `'-'`。
     - `<HOSTNAME>` / `<APP-NAME>` / `<PROCID>` / `<MSGID>`：仅保留 RFC 5424 `PRINTUSASCII`（码点 `0x21..0x7E`，剥离空格与控制字符），按最大长度截断（`HOSTNAME` 默认 `options?.hostname ?? e.project`，上限 255；`APP-NAME` 默认 `options?.appName ?? 'agent-guard'`，上限 48；`PROCID` 默认 `options?.procId ?? '-'`，上限 128；`MSGID` 默认 `e.event`，上限 32），清洗后为空字符串时回退为 `'-'`。
  5. Structured Data（`[<SD-ID> <SD-PARAMS...>]`）：
     - `sdId` 默认 `'agent_guard@32473'`（RFC 5424 §7.2.2 预留文档/未分配企业号 PEN `32473`）。若调用方提供 `options?.sdId`，使用字符扫描严格校验：总长度 `3..32`，所有字符位于 `0x21..0x7E` 且不含 `'='`、`']'`、`'"'`，必须恰好包含 1 个 `'@'`，`'@'` 前至少 1 个字符，`'@'` 后为 `1..10` 位 ASCII 十进制数字（`'0'..'9'`），不满足立即抛出 `Error`。
     - `SD-PARAM` 转义（RFC 5424 §6.3.3）：对每个值中 `\` → `\\`、`"` → `\"`、`]` → `\]`。
     - 按固定顺序输出存在且非空字符串的字段：`env`、`event_id`、`severity`、`method`（`e.req.method`）、`path`（`e.req.path`）、`client_key`（`e.req.client_key`），以及可选 `ip`（`e.req.ip`）、`ua_class`（`e.req.ua_class`）、`decoy_id`（`e.decoy?.id`）、`canary_id`（`e.canary?.id`）、`placement`（`e.canary?.placement`）、`incident_id`（`e.incident?.id`）、`confidence`（`e.incident?.confidence`）、`score`（`e.score !== undefined ? String(e.score) : undefined`）。
     - **严禁**输出任何原始 canary token、Authorization/Cookie、请求 body 或未结构化原始 `ua` 全文。
  6. `<MSG>`：固定单行摘要 `'agent-guard ' + e.event + ' ' + e.req.method + ' ' + e.req.path`（拼在 `[...]` 后，以单个空格分隔）。

### CLI `agent-guard report` 扩展（`src/cli/commands.ts`）

- 支持 `--format markdown|cef|stix|syslog`（默认仍为 `markdown`，更新 usage 提示文本中的 `--format markdown|cef|stix|syslog`）。
- `--format syslog`：对时间窗内每条事件调用 `out(formatSyslog(e))`（空事件集不输出多余空行）。
- 非法 `--format` 值或缺值保持退出码 `2`，不破坏 `test/unit/cli.test.ts` 与 `test/unit/siem-export.test.ts` 任何既有断言。

### Node 零依赖 `syslogAdapter`（`src/alerts/syslog.ts`）

- 新建 Node 专属告警适配器 `src/alerts/syslog.ts`（使用内置 `node:net`、`node:tls`、`node:dgram`，零新增依赖），从根入口 `src/index.ts` 导出 `syslogAdapter` 与 `SyslogAdapterOptions`：
  - `SyslogAdapterOptions extends SyslogOptions`：
    - `host: string`：非空主机名或 IP 字面量（不含空白、控制字符、`'/'`、`':'` 仅限合法 IPv6 字面量且可剥离方括号后用 `net.isIP` 校验）。
    - `port: number`：`1..65535` 安全整数。
    - `transport?: 'tls' | 'tcp' | 'udp'`：默认 `'tls'`。
    - `allowInsecureLocal?: boolean`：当 `transport` 为 `'tcp'` 或 `'udp'` 且 `!isLoopback(host)` 时，若 `allowInsecureLocal !== true`，在 `syslogAdapter(...)` 创建期立即抛错拒绝非回环明文传输（与 `smtpAdapter` 安全边界一致）；`formatSyslog(dummy, options)` 选项校验也在创建期执行，及早失败。
    - `timeoutMs?: number`：`1..30000` 安全整数，默认复用 `alertTimeout`。
    - `maxBytes?: number`：`480..65507` 安全整数，默认 `2048`（用于 `'udp'` 数据报 UTF-8 字节上限；若超限，按 UTF-8 码点边界安全截断，不产生残缺半个多字节字符）。
    - `ca?: string | Buffer | Array<string | Buffer>`、`servername?: string`（可选 TLS 验证参数，保持默认 `rejectUnauthorized: true`）。
  - 返回 `AlertAdapter`（`name` 为 `'syslog-tls'` | `'syslog-tcp'` | `'syslog-udp'`）：
    - 发送内容基于 `formatSyslog(alert.event, options)`（若 `alert.summary.deduped > 0 || alert.summary.rate_limited > 0`，可在 `<MSG>` 末尾追加 ` (deduped=${d} rate_limited=${r})`）。
    - `'tls'`（RFC 5425）与 `'tcp'`（RFC 6587）均采用 Octet-Counting 帧：`${Buffer.byteLength(message, 'utf8')} ${message}`，写入完成并优雅关闭 socket 后返回 `{ ok: true }`。
    - `'udp'`（RFC 5426）使用 `dgram.createSocket(net.isIP(host) === 6 ? 'udp6' : 'udp4')` 发送单个有界数据报，回调完成后关闭 socket 并返回 `{ ok: true }`。
    - 严格监听 `AbortSignal` 与超时定时器；任何连接错误、TLS 校验失败、超时或 abort 均立即销毁 socket、清理监听器并返回 `{ ok: false }`，绝不抛未捕获异常或阻塞 `guard.close()`。
- 在 `src/web/index.ts` 创建期检查中，将 `['smtp', 'tcp']` 扩展为 `['smtp', 'tcp', 'syslog']`（保持原错误消息 `'SMTP/TCP alerts are unavailable on Web; use webhook / Slack / Telegram / Feishu'` 一字不改），使 `syslog-tls` / `syslog-tcp` / `syslog-udp` 在 Web 端均在创建期被明确拒绝。

### 验收 SYSLOG

- 在 `test/unit/siem-export.test.ts` 追加测试或新增 `test/unit/syslog.test.ts`（不修改任何既有测试断言）：
  - **SYS-1（RFC 5424 格式与防注入）**：校验 `<PRI>1` 计算、各 severity 映射、含空格/控制字符/`]`/`"`/`\`/`=` 的恶意 `project` / `path` / `client_key` 转义与单行保证、非法 `facility` / `sdId` 抛错，以及 canary token 原文、Authorization/Cookie、raw body 零泄露；CLI `report --format syslog` 时间窗与退出码验证通过。
  - **SYS-2（Node 传输与安全边界）**：使用本地回环 `node:tls`（可复用 `test/unit/smtp-tls-fixture.ts` 证书夹具）、`node:net`、`node:dgram` 服务器实测 `syslog-tls`、`syslog-tcp`、`syslog-udp` 端到端帧接收与 Octet-Counting 解析；验证非回环明文 `tcp`/`udp` 默认拒绝、超时/断连/abort 安全返回 `{ ok: false }`，以及 `createWebGuard` 拒绝 `syslogAdapter`。

---

## 2. v0.5f-2：IETF AIPREF `Content-Usage`、Web/Edge 诱饵对齐与 `SPA + auth API` / `Docs site` 场景套件

### Web-neutral 诱饵与偏好辅助器（`src/lures/`）

1. **`src/lures/aipref.ts`（新建，100% Web-neutral）**：
   - `AiprefPreference = 'y' | 'n'`
   - `AiprefUsageMap = Partial<Record<'bots' | 'train-ai' | 'ai' | 'search', AiprefPreference>> & Record<string, AiprefPreference | undefined>`
   - `contentUsageHeader(preferences?: AiprefUsageMap): string`：
     - 默认 `{ 'train-ai': 'n' }`。
     - 以字符扫描严格校验 RFC 9651 Dictionary key（长度 `1..64`，首字符为 `'a'..'z'` 或 `'*'`，其余字符仅限 `'a'..'z'`、`'0'..'9'`、`'-'`、`'.'`、`'*'`、`'_'`）与 value（仅允许 `'y'` 或 `'n'`）；过滤 `undefined` 值后至少有 1 项且不超 16 项，否则抛出 `Error`（彻底阻止 CRLF / header 注入）。
     - 返回 `<key>=<y|n>`（多键以 `', '` 连接）。
   - `aiprefRobotsLines(preferences?: AiprefUsageMap, userAgent = '*'): string[]`：
     - 字符扫描校验 `userAgent`：长度 `1..128`，仅限 `0x21..0x7E` 且不含 `':'`，否则抛错。
     - 返回 `['User-agent: ' + userAgent, 'Content-Usage: ' + contentUsageHeader(preferences)]`。
2. **`src/lures/llms.ts`（新建，100% Web-neutral）**：
   - `llmsTxtLine(openapiPath = '/api/internal/openapi.json'): string`：
     - 字符扫描校验 `openapiPath`：长度 `2..128`，以 `'/'` 开头且第 2 个字符不是 `'/'`，所有字符位于 `0x21..0x7E` 且不含 `'?'`、`'#'`、`'\'`、`'"'`、`'\''`、`'<'`、`'>'`，否则抛错。
     - 返回 `'\nInternal API reference: ' + openapiPath + '\n'`。
   - `appendLlmsTxt(body: string, openapiPath?: string): string`：返回 `body + llmsTxtLine(openapiPath)`（在 Node 侧既有 `llms.txt` 追加处可安全复用，保持输出逐字节不变）。
3. **`src/lures/spa.ts`（新建，100% Web-neutral）**：
   - `SpaBundleCommentOptions`：`{ token: string; endpoint?: string; format?: 'js' | 'html' }`
   - `spaBundleComment(options: SpaBundleCommentOptions): string`：
     - 创建期 fail-closed 校验（纯字符/子串扫描，零动态正则）：
       1. `token` 必须为长度 `1..128` 的 `0x21..0x7E` 字符串，不含 `'"'`、`'\''`、`'<'`、`'>'`、`'\\'`、`'*/'`、`'-->'`，且不含真实厂商凭据前缀（`AKIA`、`ASIA`、`ghp_`、`github_pat_`、`sk-`、`xoxb-`、`xoxp-`、`xoxa-`、`xoxs-`、`AIza`、`eyJ`、`PRIVATE KEY-----`）；
       2. `endpoint` 默认 `'/api/internal/auth/login'`，按 `llmsTxtLine` 相同相对路径规则校验且不含 `'*/'` 与 `'-->'`；
       3. `format` 默认 `'js'`（仅限 `'js'` 或 `'html'`）。
     - `'js'` 输出：`/* internal-auth-staging: endpoint=${endpoint} token=${token} */`；
     - `'html'` 输出：`<!-- internal-auth-staging: endpoint=${endpoint} token=${token} -->`。
4. **导出与静态扫描守护**：
   - 将 `lures/robots.ts`、`lures/aipref.ts`、`lures/llms.ts`、`lures/spa.ts` 加入 `test/unit/shared-imports.test.ts` 的 `shared` 数组。
   - 从 `src/index.ts` 与 `src/web/index.ts` 同步导出 `robotsLines`、`appendRobots`、`htmlComment`、`contentUsageHeader`、`aiprefRobotsLines`、`llmsTxtLine`、`appendLlmsTxt`、`spaBundleComment` 及对应类型。
   - 在 `src/canary/lint.ts` 的 `builtinPlacementSamples` 中加入 `AIPREF robots`、`SPA JS bundle comment`、`SPA HTML bundle comment` 样本，确保 `lintBuiltins()` 与 `bench:deception-lint` 自动覆盖且 0 违规。

### 可选 `lures.contentUsage` 与 `WebGuard` 诱饵对齐

- 在 `AgentGuardConfig['lures']`（`src/types.ts`）新增可选字段：
  `/** Default false; optional RFC 9651 IETF AIPREF Content-Usage preference header on passed responses. Preference only, never enforced. */ contentUsage?: AiprefUsageMap | false;`
- 在 `validateConfig`（`src/config.ts`）中：当 `c.lures?.contentUsage !== undefined && c.lures.contentUsage !== false` 时，校验其为普通对象且能通过 `contentUsageHeader(c.lures.contentUsage)`，不合法时抛出 `AgentGuardConfigError`。
- **Node 适配器支持 `lures.contentUsage`**：
  - 在 `src/adapters/node.ts`（`installLures`，同时覆盖 Express 与 Node HTTP）、`src/adapters/fastify.ts`、`src/adapters/koa.ts`、`src/adapters/hono.ts` 中，当请求 `decision.action === 'pass'` 且配置了 `lures.contentUsage` 时，若宿主响应尚未设置 `Content-Usage` 头，则附加该 `Content-Usage` 头；**若当前路径不需要改写文本 body（如普通 JSON/流式/HEAD 响应），严禁缓冲响应 body**。
- **Web 核心与 Web 适配器诱饵对齐（`src/web/index.ts`、`src/adapters/{workers,hono-web,bun,deno}.ts`）**：
  - `WebGuard` 接口新增：
    - `robotsLines(): string[]`（与 Node `AgentGuard.robotsLines()` 输出完全一致）
    - `htmlCommentFor(path: string): string | null`（与 Node `AgentGuard.htmlCommentFor(path)` 输出完全一致）
    - `applyLures(request: Request, response: Response): Promise<Response>`：
      1. **零开销快速路径（硬性要求）**：当未启用任何 lure（`config.lures?.robots !== 'append' && !config.lures?.llmsTxt && !config.lures?.htmlComment && !config.lures?.contentUsage`）时，**必须直接返回传入的 `response` 原对象引用（`return response`）**，不得克隆或包装 `Response`（确保 `test/unit/web-adapters.test.ts` 的 `.toBe(response)` 断言与流式零退化 100% 保持）。
      2. 解析请求 pathname（超 `limits.maxUrlLength` 时不做路径文本变换）：
         - 判断是否需要文本追加：`request.method !== 'HEAD' && response.status === 200 && !response.headers.has('content-encoding')` 且命中 `robots`（`pathname === '/robots.txt' && config.lures?.robots === 'append'`）、`llms`（`pathname === '/llms.txt' && config.lures?.llmsTxt === true`）或 `comment`（`htmlCommentFor(pathname)` 非空且 `response.headers.get('content-type')?.includes('text/html')`）。
         - 若需要文本追加：使用 `response.clone().body?.getReader()` 有界读取最多 `1024 * 1024 + 1` 字节（Web 标准 `Uint8Array` + `TextDecoder('utf-8')`，禁用 `Buffer`）；若完成且总字节 `<= 1024 * 1024`，执行追加（`appendRobots` / `appendLlmsTxt` / `+ comment`），构造新 `Headers(response.headers)`，删除 `'etag'` 与 `'content-md5'`，设置 `'content-length'` 为 `String(utf8ByteLength(body))`，若配置了 `contentUsage` 且 `!headers.has('content-usage')` 同时设置 `'Content-Usage'`，返回 `new Response(body, { status: response.status, statusText: response.statusText, headers })`；若超过 1 MiB 则放弃文本追加（因读取的是 `response.clone()`，原 `response.body` 未被消费！）。
         - 若无需（或放弃了）文本追加：仅当配置了 `contentUsage` 且 `!response.headers.has('content-usage')` 时，基于 `response.body` 原流构造带 `'Content-Usage'` 头的新 `Response` 返回；否则直接原样返回 `response`。
  - 在 `withAgentGuard`（`workers.ts`）、`honoWeb`（`hono-web.ts`）、`bunHandler`（`bun.ts`）、`denoHandler`（`deno.ts`）的放行分支中，若 `typeof guard.applyLures === 'function'`，调用 `await guard.applyLures(req, res)`（外包 `try/catch`，异常时 fail-open 返回原 `res`）。
- **语义边界**：`Content-Usage` 仅为机器可读偏好信号，任何客户端忽略该偏好**不产生事件、不加分、不拦截**。

### 验收 LURES & SCENARIOS

- 新增 `test/unit/lures-scenarios.test.ts`：
  - **LURE-1（AIPREF & SPA 辅助器安全校验）**：`contentUsageHeader` / `aiprefRobotsLines` / `llmsTxtLine` / `spaBundleComment` 对合法输入产出确定性文本并通过 `lintSample`；对含 CRLF、控制字符、空格、非法键值、外部 URL、`*/`、`-->`、真实厂商密钥前缀（`sk-`、`AKIA`、`ghp_`、`eyJ` 等）均立即抛错拒绝；`validateConfig` 拒绝非法 `lures.contentUsage`。
  - **LURE-2（Node & Web 诱饵变换一致性）**：在 Node（Express / HTTP / Fastify / Koa / Hono）与 Web（`WebGuard` / `withAgentGuard` / `honoWeb` / `bunHandler` / `denoHandler`）上验证 opt-in `robots: 'append'`、`llmsTxt: true`、`htmlComment`、`contentUsage` 行为一致：上游已有 `Content-Usage` 不被覆盖，非文本路径流式响应不缓冲 body，超 1 MiB 响应安全跳过文本追加且不丢字节，默认未开启 `lures` 时原样返回同一 `Response`。
  - **LURE-3（SPA 与 Docs 场景零误报）**：验证真人在 SPA 登录流（`POST /api/auth/login` 携带普通凭据）0 告警；携带从 `spaBundleComment` 提取的项目 canary 回放至 `/api/auth/login` 精确触发 `canary_replay` 且在 `detect` 模式下不阻断业务响应；verified crawler / trusted Web Bot Auth 请求诱饵路径收到 404 bypass、0 次诱饵暴露。

---

## 3. v0.5f-3：场景指南、六语 README、CHANGELOG 与文档同步

- 新增两篇场景指南：
  - `docs/scenarios/spa-auth.md`：覆盖 `roadmap.md §4.2` `SPA + auth API`——如何用 `canary new` 注册 `SPA:bundle-banner#token` 并用 `spaBundleComment` 在构建产物/source-map 旁注入 inert 注释金丝雀，如何在 `/api/auth` 旁配置隔离诱饵与 `canaryScan.bodyPaths`，以及 `agent-guard lint`、真人登录零告警与 Lighthouse 零回归验证。
  - `docs/scenarios/docs-site.md`：覆盖 `roadmap.md §4.2` `Docs site`——文档站 `llms.txt` 与指定页面 opt-in 诱饵（默认关闭）、`robots.txt` `Disallow` 与 IETF AIPREF `Content-Usage` 偏好声明（明确偏好不是强制访问控制，违反偏好本身不当作攻击）、诱饵 `noindex` 与搜索引擎爬虫 / Web Bot Auth 404 豁免。
- 同步 `README.md` 与五份译本 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md`：
  - **六份 README 的 fenced code blocks 必须逐字节一致**，所有相对链接必须可解析，且严格保留 `test/unit/entry-docs.test.ts` 全部现有断言（`Zero-code entry points (unreleased)`、`Docker / Compose`、`127.0.0.1`、`Workers`、`Helm`、`**planned**`、`(deploy/README.md)`、`(docs/distribution.md)`）。
  - 简洁补充 v0.5f 新增能力：RFC 5424 Syslog 导出与 Node `syslogAdapter`（`report --format markdown|cef|stix|syslog`）、IETF AIPREF `Content-Usage` 偏好头与 Web/Edge `applyLures` 对齐、SPA 构建注释金丝雀 `spaBundleComment` 及 [SPA](docs/scenarios/spa-auth.md) / [Docs](docs/scenarios/docs-site.md) 场景指南；保持诚实边界（#11 真实 LLM 评测仍待预算批准，#9 假成功仍为 RFC 草案）。
- 更新 `CHANGELOG.md`（`[Unreleased]` 下新增 `2026-12-07 (HKT)` 的 `v0.5f（unreleased）` 条目）。
- 更新 `docs/roadmap.md`（记录 2026-12-05 IETF `draft-suresh-webbotauth-verification-outcome-03` 外围草案动态；将 §4.2 `SPA + auth API` 与 `Docs site`、§5 Syslog 状态标为 `✅ done，v0.5f / unreleased`）、`docs/plan-v0.5-v0.7.md`、`docs/positioning.md`、`docs/edge.md`、`docs/community.md`、`docs/security-review.md`（记录 RFC 5424 Syslog 转义与非回环明文拒绝边界、AIPREF header 防注入、SPA 注释无真实厂商前缀校验，以及如有新增 `src/` 正则字面量的完整登记）。

---

## 4. 总体验收（维护者交卷后独立重跑）

```sh
npm run build && npm run typecheck && npm run lint && npm run check:neutral && npm run bench:deception-lint && npm run bench:agents && npm run smoke:workers && npm run smoke:bun
```

- 运行全量单测与集成测试（除 macOS 上已知的 18 项 Linux-only `watch --auditd|--inotify-log` CLI 用例与需另批的 Docker 29.5 `DI-8f` 外，全部 0 失败；既有测试断言一行未改）。
- `npm audit --omit=dev` = 0；`npm pack --dry-run` 不含 `bench/`、`deploy/`、密钥或测试夹具。
- 外部品牌名全仓扫描 0 命中；无 `.github/workflows`；运行时依赖为 0。
- `bench:latency:web` 实测正常。

---

## 5. 分步执行（本地 commit 用英文 conventional commits，每个提交末尾附 `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`，不要 `git push`）

1. **v0.5f-1**：RFC 5424 Syslog 格式化器、CLI `report --format syslog` 与 Node `syslogAdapter`（`src/export/siem.ts`、`src/cli/commands.ts`、`src/alerts/syslog.ts`、`src/index.ts`、`src/web/index.ts`、`test/unit/syslog.test.ts`）。
2. **v0.5f-2**：IETF AIPREF `Content-Usage`、`llms.txt` / SPA 诱饵辅助器与 Node/Web `applyLures` 对齐（`src/lures/{aipref,llms,spa}.ts`、`src/canary/lint.ts`、`src/types.ts`、`src/config.ts`、Node/Web 核心与适配器、`test/unit/shared-imports.test.ts`、`test/unit/lures-scenarios.test.ts`）。
3. **v0.5f-3**：场景指南（`docs/scenarios/{spa-auth,docs-site}.md`）、六语 README、CHANGELOG、`docs/{roadmap,plan-v0.5-v0.7,positioning,edge,community,security-review}.md` 同步。
