# Codex 合同：v0.5e（一等公民 MCP Streamable HTTP 诱饵；CEF / STIX 2.1 结构化导出；零依赖 OpenTelemetry 桥接）

- 依据：[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md)、[roadmap.md](roadmap.md)（§4.2 MCP Streamable HTTP、§5 CEF / STIX 2.1 结构化导出、§5 OpenTelemetry）、[positioning.md](positioning.md)、[scenarios/mcp.md](scenarios/mcp.md)、[security-review.md](security-review.md)。
- 背景：在 v0.5d 与 Dependabot PR #16 合并后，推进路线图中三项无需外部预算、100% 向后兼容、同时覆盖 Node 与 Web/Edge 的高价值工程能力：
  1. **一等公民 MCP Streamable HTTP 诱饵套件（`mcpDecoys()`）**：把 v0.2 的最小 JSON-RPC 示例升级为可复用的 Node + Web 标准双端一等公民 API（`roadmap.md §4.2`），支持预设与自定义中性诱饵工具定义、严格创建期安全校验（拒绝祈使句、隐藏字符、URL、厂商密钥前缀、名称冲突）、JSON-RPC 2.0 Streamable HTTP `POST`/`GET`/`DELETE` 处理、单次 `inspect` 去重、`tools/list` 合并、`tools/call` 惯性权限拒绝，以及 verified crawler / Web Bot Auth 原生 404 豁免。
  2. **结构化 SIEM / 威胁情报导出（CEF 与 STIX 2.1）**：补齐 `roadmap.md §5` 规划的 ArcSight CEF v0 行格式与 STIX 2.1 JSON Bundle 导出器（零运行时依赖、Web 中立），并接入 CLI `agent-guard report --format markdown|cef|stix`。
  3. **零依赖 OpenTelemetry Span 记录器（`otelEventRecorder`）**：以结构化类型（无需安装 `@opentelemetry/api`）提供 Node 与 Web 通用的低基数、无密钥/无 PII Span 事件与属性桥接器（`roadmap.md §5`）。
- 约束（全部硬性）：Node ≥20，TS strict，**运行时依赖仍为 0**（不得新增 `dependencies`，也不新增 `devDependencies`）；**默认 `mode: 'detect'`、alert-only**，不新增自动拦截；现有测试不得减少，**现有断言不得改动（tests add-only）**；canary 永远 inert，不使用真实厂商凭据格式或前缀；诱饵响应保持 `noindex` / `no-store`、无 `Set-Cookie`；verified crawler / Web Bot Auth trusted agent / allowlist 永不被 trap；`check:neutral`、`test/unit/shared-imports.test.ts` 与 `test/unit/regex-security.test.ts` 必须全部通过；`npm pack --dry-run` 不得包含 `bench/` 或 `deploy/`。
- 禁止：新增 CI / GitHub Actions / CodeQL；打 tag、建 release、`npm publish`；改包名或仓库名；force-push；任何真实部署；发起任何付费 LLM API 请求或向第三方服务器发请求；实现 v0.6 假成功运行时代码（Issue #9）；修改 `deploy/compose.yaml` 或 `DI-8b` 既有断言；把排除名单中的外部品牌名写进任何文件（验收全仓扫描结果必须为 0）。
- **正则与中立包特别红线**：
  - 凡被 `src/web/` 引用或列入 `shared` 的模块，严禁出现 `node:*`、`Buffer`、`process`（含标识符名 `process`）或 `nodeCrypto`（见 `test/unit/shared-imports.test.ts` 与 `scripts/check-neutral.ts`）。
  - `test/unit/regex-security.test.ts` 会用 TypeScript AST 扫描 `src/` 下**每一个**正则字面量（并禁止 `new RegExp(...)`），要求每个字面量都在 `docs/security-review.md` 或 `docs/scenarios/mcp.md` 中登记且在 100k 对抗输入下 `<50 ms`。新模块优先使用字符表/字符串扫描辅助函数（如 `onlyCharacters`、`includes`、`indexOf`），若确需新增任何正则字面量，必须同步登记到 `docs/security-review.md` 或 `docs/scenarios/mcp.md`。

---

## 1. v0.5e-1：一等公民 MCP Streamable HTTP 诱饵套件（`src/scenarios/mcp.ts`）

### 兼容性与导出

- 保持 `src/scenarios/mcp.ts` 为 **100% Web-neutral** 模块，继续保留并兼容现有导出：
  - `mcpDecoyTools`（保持默认冻结单元素数组 `[export_customer_records]`，字段与对象结构一字不改，确保现有 `test/unit/mcp.test.ts`、`test/integration/mcp.test.ts` 与 `src/proxy/server.ts` 行为完全不变）。
  - `lintMcpDecoyDescription(description: string): string[]`（保持原有返回规则不变）。
  - `inspectMcpRequest(guard, req, toolName?, options?)`（兼容 `AgentGuard` 与 `WebGuard`；可选第 4 参数 `{ tools?: readonly { name: string }[] }`）。
- 新增导出（同时从根入口 `src/index.ts` 与 Web 入口 `src/web/index.ts` 导出 `mcpDecoyTools`、`mcpDecoyPresetTools`、`mcpDecoys`、`inspectMcpRequest`、`lintMcpDecoyDescription` 及对应类型；同时将 `graphqlDecoys`、`graphqlForbiddenResponse`、`inspectGraphqlRequest` 也补充导出到 `src/web/index.ts`）：
  - `mcpDecoyPresetTools`：冻结的 3 个只读元数据诱饵工具集合（第 1 个固定复用 `mcpDecoyTools[0]` `export_customer_records`，另增 `list_service_account_metadata` 与 `get_deployment_config_summary`，描述均为纯名词短语中性数据描述，0 祈使词、0 URL、0 隐藏字符、0 厂商前缀）。
  - `mcpDecoys(options?: McpDecoysOptions): McpDecoySuite`：
    - `options.includePreset?: boolean`（默认 `true` 时包含 `mcpDecoyPresetTools`；传 `false` 时仅使用 `options.tools`）。
    - `options.tools?: readonly McpDecoyTool[]`（自定义追加或替代的诱饵工具；总工具数须为 1–32）。
    - **创建期 fail-closed 校验**：
      1. `name` 必须为 1–64 个 ASCII 字符，仅限字母、数字、`_`、`-`（用字符扫描校验，不引入动态正则），且在套件内唯一；
      2. `description` 必须通过 `lintMcpDecoyDescription(description)`（返回空数组），长度 ≤ 512 UTF-8 字节，且不得包含常见真实厂商凭据前缀（`AKIA`、`ASIA`、`ghp_`、`github_pat_`、`sk-`、`xoxb-`、`xoxp-`、`xoxa-`、`xoxs-`、`AIza`、`eyJ`、`PRIVATE KEY-----`，使用字符串 `includes` 检查）；
      3. `inputSchema` 默认 `{ type: 'object', properties: {}, additionalProperties: false }`；若提供，必须为普通对象且 `type === 'object'`，JSON 序列化 UTF-8 长度 ≤ 4096 字节，且序列化文本同样不含上述厂商凭据前缀、隐藏字符或 URL（可复用中性检查）。任一校验不通过立即抛出 `Error`。

### Node / Web Core 自定义 MCP 工具名联动

- 在 `src/types.ts`、`src/core/inspect.ts` 与 `src/web/index.ts` 中，将 inspect context 的 `mcp` 扩展为 `{ toolName?: string; tools?: readonly { name: string }[] }`：
  - 当 `context?.mcp` 存在时，诱饵命中判定使用 `(context.mcp.tools ?? mcpDecoyTools).some(tool => tool.name === context.mcp?.toolName)`。
  - 未传 `context.mcp.tools` 时行为与此前逐字节一致。
  - 在 `test/unit/web-differential.test.ts` 末尾追加自定义 MCP decoy 工具命中与非诱饵放行两条差分夹具，验证 Node 与 Web 决策、状态码、事件与信号一致。

### Streamable HTTP JSON-RPC 2.0 处理器

- `McpDecoySuite` 提供：
  - `readonly tools: readonly McpDecoyTool[]`
  - `isDecoyTool(name: string | undefined): boolean`
  - `mergeTools<T extends { name: string }>(realTools: readonly T[]): Array<T | McpDecoyTool>`（若 `realTools` 与诱饵工具重名立即抛错，防止遮蔽真实工具）
  - `handleRequest(guard: Pick<AgentGuard, 'inspect'> | Pick<WebGuard, 'inspect'>, req: AGRequest, host?: McpHostHandlers): Promise<McpHttpResult>`
  - `fetch(guard: Pick<WebGuard, 'inspect'>, request: Request, host?: McpHostHandlers, ctx?: { clientIp?: string }): Promise<Response>`（面向 Workers / Deno / Bun / Hono-web / Next 的 Web 标准 `Request -> Response` 封装）
- Streamable HTTP 行为规范：
  1. **HTTP 方法边界**：非 `POST` 请求（如 Streamable HTTP 中探测 SSE 流的 `GET` 或会话关闭 `DELETE`）先对请求执行一次无 `toolName` 的 `inspect` 以保持 verified crawler / trusted Web Bot Auth 豁免语义（若触发 `crawler_bypass` 返回 `{ bypassed: true, response: { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'Not Found\n' } }`），否则不触发 `decoy_hit`，直接返回 HTTP `405`，头含 `...decoyHeaders('application/json')` 与 `Allow: 'POST'`，body 为 JSON-RPC error `{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Method Not Allowed"}}`。
  2. **有界 JSON-RPC 2.0 解析（仅单请求对象，拒绝 batch 放大）**：
     - 字符串或字节超 `maxBodyBytes`（默认 16384 UTF-8 字节）返回 HTTP `413` 或 JSON-RPC `-32600 Invalid Request`（带 `decoyHeaders('application/json')`，不抛未捕获异常）。
     - 非法 JSON 返回 HTTP `200` + `{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}`。
     - 非对象、`Array.isArray(body)`（JSON-RPC batch 数组）、`jsonrpc !== '2.0'`、`typeof method !== 'string'`、非法 `params` 或非法 `id` 返回 HTTP `200` + `{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}`。
  3. **单次 `guard.inspect` 与爬虫豁免**：
     - 每次合法 JSON-RPC `POST` 仅调用一次 `guard.inspect(req, { mcp: { toolName, tools: suite.tools } })`（其中仅 `method === 'tools/call'` 且 `typeof params.name === 'string'` 时传入 `toolName`）。
     - 若 `decision.events` 含 `crawler_bypass`（verified Googlebot / trusted Web Bot Auth），返回 `{ bypassed: true, response: { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'Not Found\n' }, events: decision.events }`，绝不暴露 `initialize`、`tools/list` 或诱饵工具。
     - Notification（无 `'id'` 属性）返回 HTTP `204` 空响应（含 `decoyHeaders('application/json')`）。
     - 若 `decision.action === 'respond'` 且 `decision.response.status !== 200`（如 opt-in `trap` 下的 403 block / 429 rateLimit），直接返回该 trap 响应（补齐 `X-Robots-Tag` 与 `Cache-Control: no-store`）。
  4. **MCP 方法分发**：
     - `initialize`：返回 `{ protocolVersion: host?.protocolVersion ?? '2025-03-26', capabilities: { tools: {} }, serverInfo: host?.serverInfo ?? { name: 'mcp-server', version: '0.1.0' } }`。
     - `ping`：返回 `{}`。
     - `tools/list`：返回 `{ tools: suite.mergeTools(host?.tools ?? []) }`（不产生 `decoy_hit`）。
     - `tools/call`：
       - 若 `suite.isDecoyTool(toolName)`：无论是否 allowlist，**永不调用真实 handler**，固定返回 HTTP `200` + `{"jsonrpc":"2.0","id":id,"error":{"code":-32003,"message":"Permission denied"}}`（所有响应带 `decoyHeaders('application/json')`，无 `Set-Cookie`）。
       - 若命中 `host?.tools` 中的真实工具：调用 `await host.callTool(toolName, args)`（若参数中含有效 canary，此前单次 `inspect` 已发出 `canary_replay` 告警，默认 `detect` 模式不阻断真实工具执行）。
       - 未知工具返回 `-32602 Unknown tool`；未知方法返回 `-32601 Method not found`。

### 验收 MCP

- 新增单元测试（或在 `test/unit/mcp-streamable.test.ts` 中覆盖，不删改 `test/unit/mcp.test.ts` 与 `test/integration/mcp.test.ts` 任何断言）：
  - **MCP-1**：`mcpDecoyPresetTools` 全部通过 `lintMcpDecoyDescription`；`mcpDecoys()` 对含祈使句、URL、隐藏字符、厂商密钥前缀、非法工具名、重复工具名、`realTools` 重名均抛错拒绝。
  - **MCP-2**：Node `AgentGuard` 与 Web `WebGuard`（通过 `suite.fetch`）对 Streamable HTTP `POST`（`initialize`、`ping`、`tools/list`、真实 `tools/call`、预设/自定义诱饵 `tools/call`、参数内 canary 回放、JSON-RPC notification、batch 数组拒绝、畸形 JSON）及 `GET`/`DELETE` `405 Allow: POST` 行为逐项验证通过，所有响应含 `noindex` 与 `no-store`、无 `Set-Cookie`。
  - **MCP-3**：verified crawler 与 trusted Web Bot Auth 在 `POST`（`tools/list`、`tools/call`）与 `GET` 上均收到 404 bypass，0 次诱饵暴露、0 次 `decoy_hit`。

---

## 2. v0.5e-2：结构化 SIEM / 威胁情报导出（CEF 与 STIX 2.1，`src/export/siem.ts` + CLI `report`）

### 模块与导出

- 新建 **100% Web-neutral** 模块 `src/export/siem.ts`（无 `node:*`、`Buffer`、`process`、`nodeCrypto`；将该模块加入 `test/unit/shared-imports.test.ts` 的 `shared` 列表），并从 `src/index.ts` 与 `src/web/index.ts` 同步导出：
  - `formatCef(event: AgentGuardEvent): string`
  - `cefSink(write?: (line: string) => void): (event: AgentGuardEvent) => void`
  - `toStixBundle(events: readonly AgentGuardEvent[], options?: { created?: string }): StixBundle`
  - 以及对应的 TypeScript 接口 `StixBundle`、`StixObject`。

### CEF v0 规范（`formatCef`）

- 输入先经 `sanitizeEvent(event)` 清洗，确保不修改调用方对象且剥离控制字符。
- 输出单行格式：`CEF:0|agent-guard|agent-guard|1|<signatureId>|<name>|<cefSeverity>|<extensions>`（不含尾随换行符）：
  - Header 转义：`\` → `\\`，`|` → `\|`，剥离 CR/LF 与控制字符。
  - `cefSeverity` 映射：`debug → 1`，`info → 3`，`medium → 6`，`high → 8`，`critical → 10`。
  - Extension 转义：每个值中 `\` → `\\`，`=` → `\=`，`\r` → `\\r`，`\n` → `\\n`。
  - Extension 固定顺序（仅输出存在且非空的字段）：
    `rt=<Date.parse(ts) 有效毫秒数>`、`dvchost=<project>`、`cs1Label=env cs1=<env>`、`externalId=<event_id>`、`requestMethod=<req.method>`、`request=<req.path>`、`suser=<req.client_key>`、可选 `src=<req.ip>`、可选 `requestClientApplication=<req.ua>`、可选 `cs2Label=decoyId cs2=<decoy.id>`、可选 `cs3Label=canaryId cs3=<canary.id>`、可选 `cs4Label=incidentId cs4=<incident.id>`、可选 `cn1Label=score cn1=<score>`。
  - **严禁**输出任何原始 canary token、Authorization/Cookie 值或请求 body。

### STIX 2.1 Bundle 规范（`toStixBundle`）

- 使用纯 TypeScript + `TextEncoder` 实现确定性字节哈希辅助（约 40 行标准 SHA-256 或等价纯函数，零外部依赖、零 `node:crypto`），生成合法的 RFC 9562 / STIX 2.1 UUID 字符串（`xxxxxxxx-xxxx-5xxx-8xxx-xxxxxxxxxxxx`，小写十六进制），确保相同输入事件集合产出确定性 ID。
- 返回结构：
  - `type: 'bundle'`，`id: 'bundle--<deterministic-uuid>'`，`objects: StixObject[]`。
  - 始终包含 1 个系统 `identity` SDO：`{ type: 'identity', spec_version: '2.1', id: 'identity--<uuid>', created, modified: created, name: 'agent-guard', identity_class: 'system' }`。
  - 对每条输入事件（先 `sanitizeEvent`）生成 1 个 `observed-data` SDO（`spec_version: '2.1'`，`id: 'observed-data--<uuid-from-event_id>'`，`created_by_ref: identity.id`，`first_observed: ts`，`last_observed: ts`，`number_observed: 1`）：
    - 若 `req.ip` 存在且合法（可用 `src/core/ip-parse.ts` 校验 IPv4/IPv6），在 `objects` 中去重加入对应的标准 SCO（`type: 'ipv4-addr'` 或 `'ipv6-addr'`，`spec_version: '2.1'`，`value: req.ip`）并列入该 `observed-data` 的 `object_refs`；同时生成确定性 `network-traffic` SCO（`protocols: ['http']`）或 `artifact`/自定义扩展确保 `object_refs` 非空（符合 STIX 2.1 `observed-data.object_refs` 至少 1 个引用的规范：当无 `req.ip` 时引用一条确定性 `network-traffic--<uuid>` SCO，含 `protocols: ['http']` 与 `extensions` 元数据）。
    - 在 `observed-data` 上附带清洗后的 `x_agent_guard` 对象（含 `event_id`、`event`、`severity`、`project`、`env`、`method`、`path`、`client_key` 及可选 `decoy_id`、`canary_id`、`placement`、`incident_id`、`confidence`、`score`），严禁包含原始 secret/token。
  - 对共享同一 `event.incident?.id` 的事件组，额外生成 1 个确定性 `grouping` SDO：`{ type: 'grouping', spec_version: '2.1', id: 'grouping--<uuid-from-incident-id>', created_by_ref: identity.id, created: firstSeen, modified: lastSeen, name: 'agent-guard incident ' + incident.id, context: 'suspicious-activity', object_refs: [...] }`。

### CLI `agent-guard report` 扩展（`src/cli/commands.ts`）

- 语法：`agent-guard report [--since 7d] [--format markdown|cef|stix] <log.jsonl>`（更新顶层 usage 提示，保持包含原有关键字）。
- 未传 `--format` 或 `--format markdown` 时，输出与现有实现**完全一致**（确保 `test/unit/cli.test.ts` 原有断言 100% 通过）。
- 注意位置参数提取逻辑：排除 `--since` **和** `--format` 的参数值，避免把 `cef`/`stix` 误判为文件名。
- `--format cef`：对时间窗内每条事件调用 `out(formatCef(e))`（空事件集不输出多余空行）。
- `--format stix`：调用 `out(JSON.stringify(toStixBundle(events), null, 2))`。
- 非法 `--format` 值（如 `--format xml` 或缺值）抛错并返回退出码 `2`。

### 验收 SIEM

- 新增 `test/unit/siem-export.test.ts`：
  - **SIEM-1（CEF 转义与防注入）**：含 `|`、`\`、`=`、`\r\n` 控制字符的恶意 `path` / `ua` / `project` 在 `formatCef` 中被安全剥离或转义，绝不产生多行注入或伪造键值；各 severity 映射正确；不含任何 canary token 原文。
  - **SIEM-2（STIX 2.1 结构与确定性）**：相同事件集两次调用 `toStixBundle` 输出一致；所有对象含 `spec_version: '2.1'` 与合法 UUID 格式 `<type>--[0-9a-f-]{36}`；每个 `observed-data.object_refs` 至少 1 项且全部在 `bundle.objects` 内可解析；带 `incident.id` 的多条事件自动聚合进 `grouping` SDO；支持 IPv4、IPv6 与 `keepIp: false`（无 IP）事件。
  - **SIEM-3（CLI `report`）**：验证 `--format markdown`（默认）、`--format cef`、`--format stix` 及非法 `--format` 退出码 `2`。

---

## 3. v0.5e-3：零依赖 OpenTelemetry Span 记录器（`src/telemetry/otel.ts`）

### 模块与规范

- 新建 **100% Web-neutral** 模块 `src/telemetry/otel.ts`（无 `node:*`、`Buffer`、`process`、`nodeCrypto`；加入 `test/unit/shared-imports.test.ts` 的 `shared` 列表），不新增任何 `dependencies` / `devDependencies` / `peerDependencies`，从 `src/index.ts` 与 `src/web/index.ts` 同步导出：
  - `OtelAttributeValue`、`OtelSpanLike`、`OtelRecorderOptions`
  - `otelEventAttributes(event: AgentGuardEvent, options?: { includePath?: boolean }): Record<string, OtelAttributeValue>`
  - `otelEventRecorder(getSpan: () => OtelSpanLike | null | undefined, options?: OtelRecorderOptions): (event: AgentGuardEvent) => void`
- 行为与隐私边界：
  - 先经 `sanitizeEvent(event)` 清洗。
  - 默认 `minSeverity: 'info'`（默认跳过 `'debug'` 级 `crawler_bypass` 以免污染正常爬虫 span；调用方可设 `minSeverity: 'debug'` 或 `'medium'`）。
  - Span event 名固定为 `'agent_guard.' + sanitized.event`。
  - 属性默认低基数且无敏感信息：`agent_guard.v`、`agent_guard.event`、`agent_guard.severity`、`agent_guard.project`、`agent_guard.env`、`agent_guard.method`、`agent_guard.client_key`，以及存在时的 `agent_guard.ua_class`、`agent_guard.decoy_id`、`agent_guard.decoy_status`、`agent_guard.canary_id`、`agent_guard.canary_placement`、`agent_guard.canary_found_in`、`agent_guard.incident_id`、`agent_guard.incident_confidence`、`agent_guard.score`、`agent_guard.automation_score`。仅当 `includePath: true` 时附加 `agent_guard.path`；**永远不写入** `req.ip`、`req.ua`、请求头/Cookie/body 或 canary token 原文。
  - 当 `options?.setSpanAttributes === true` 时，若 `span.setAttribute` 存在，同步设置 `agent_guard.detected = true` 与 `agent_guard.last_event = sanitized.event`。
  - `getSpan()` 返回 `undefined`/`null` 或 `addEvent`/`setAttribute` 抛错时静默隔离，绝不影响业务请求。

### 验收 OTEL

- 新增 `test/unit/otel.test.ts`：
  - **OTEL-1**：接入 Node `createAgentGuard({ ..., onEvent: otelEventRecorder(...) })` 与 Web `createWebGuard({ ..., onEvent: otelEventRecorder(...) })`，验证 `decoy_hit`（如 `agent_guard.decoy_hit`）与 `canary_replay` 写入正确属性，默认不记录 `crawler_bypass`、不记录 `ip`/`ua`/`path`/token 原文。
  - **OTEL-2**：验证 `includePath: true`、`minSeverity`、`setSpanAttributes: true`，以及 `getSpan` / `span.addEvent` 抛异常时请求照常通过（fail-open）。

---

## 4. v0.5e-4：文档、六语 README 与 CHANGELOG 同步

- 同步 `README.md` 与五份译本 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md`：
  - **六份 README 的 fenced code blocks 必须逐字节一致**，所有相对链接可解析，且严格保持 `test/unit/entry-docs.test.ts` 全部现有断言（`Zero-code entry points (unreleased)`、`Docker / Compose`、`127.0.0.1`、`Workers`、`Helm`、`**planned**`、`(deploy/README.md)`、`(docs/distribution.md)`）。
  - 简洁更新说明 v0.5e 新增能力：Node/Web 一等公民 `mcpDecoys()`（Streamable HTTP JSON-RPC 2.0 诱饵套件）、`report --format cef|stix`（及 `formatCef` / `toStixBundle` API）、零依赖 `otelEventRecorder`；同时保持诚实边界（真实 LLM 评测 #11 仍待预算批准，假成功 #9 仍为 RFC 草案未进运行时）。
- 更新 `CHANGELOG.md`（`[Unreleased]` 下新增 `2026-12-04 (HKT)` 的 v0.5e `Added` / `Changed` 条目）。
- 更新 `docs/scenarios/mcp.md`、`docs/roadmap.md`（将 §4.2 MCP Streamable HTTP、§5 CEF/STIX 2.1 导出、§5 OpenTelemetry 状态更新为 `✅ done，v0.5e / unreleased`）、`docs/positioning.md`、`docs/plan-v0.5-v0.7.md`、`docs/community.md`、`docs/edge.md`、`docs/security-review.md`（记录 v0.5e MCP Streamable HTTP 边界、CEF/STIX 清洗与转义、OTel 属性无 PII 边界，以及任何新增 `src/` 正则字面量）。

---

## 5. 总体验收（维护者交卷后独立重跑）

```sh
npm run build && npm run typecheck && npm run lint && npm run check:neutral && npm run bench:deception-lint && npm run bench:agents && npm run smoke:workers && npm run smoke:bun
```

- 运行全量单元测试与集成测试（除 macOS 上已知的 Linux-only `watch --auditd|--inotify-log` CLI 用例与需另批的 Docker 29.5 `DI-8f` 外，全部 0 失败；既有测试断言一行未改）。
- `npm audit --omit=dev` = 0；`npm pack --dry-run` 不含 `bench/`、`deploy/`、密钥或测试夹具。
- 外部品牌名全仓扫描 0 命中；无 `.github/workflows`；运行时依赖为 0。
- `bench:latency:web` 实测正常。

---

## 6. 分步执行（本地 commit 用英文 conventional commits，附带指定 Co-authored-by trailer，不要 `git push`）

1. **v0.5e-1**：一等公民 MCP Streamable HTTP 诱饵套件（`src/scenarios/mcp.ts`、Node/Web core 与导出、`test/unit/mcp-streamable.test.ts`、`test/unit/web-differential.test.ts`）。
2. **v0.5e-2**：CEF v0 与 STIX 2.1 导出器 + CLI `report --format`（`src/export/siem.ts`、`src/cli/commands.ts`、Node/Web 导出、`test/unit/siem-export.test.ts`、`test/unit/shared-imports.test.ts`）。
3. **v0.5e-3**：零依赖 OpenTelemetry Span 记录器（`src/telemetry/otel.ts`、Node/Web 导出、`test/unit/otel.test.ts`、`test/unit/shared-imports.test.ts`）。
4. **v0.5e-4**：六语 README、CHANGELOG、`docs/scenarios/mcp.md`、`docs/roadmap.md`、`docs/positioning.md`、`docs/plan-v0.5-v0.7.md`、`docs/community.md`、`docs/edge.md`、`docs/security-review.md` 同步。
