# Codex 合同：v0.7a（隔离诱饵主机 `agent-guard decoy-host`；零发包环境自检 `selfcheck`；本地隔离部署模板）

- 依据：[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md) §6（独立蜜罐机 `v0.7`，验收 `DH-1`～`DH-4`）、[roadmap.md](roadmap.md) §0.4、[positioning.md](positioning.md)、[distribution.md](distribution.md)、[seed.md](seed.md)、[deception.md](deception.md)。
- 前置确认：`v0.5a` 主机假文件（`seed` / `watch`）、`v0.5e` MCP Streamable HTTP 诱饵套件与 `v0.6a` 确定性人设（`persona`）及分层泄露（`layers`）均已合入 `main`。本批交付 **v0.7a 隔离诱饵主机程序、自检命令与本地隔离模板**，形成「业务机 `seed` 假凭据 → 隔离 `decoy-host` 回放/访问 → 高置信告警与事件时间线」完整闭环。
- 严格边界（全部硬性）：
  1. **只提供程序、本地源码模板与文档，绝不替任何人部署**，也不发布官方容器镜像、npm 包、tag 或 release。
  2. **严禁实现未获单独批准的 Issue #9 `fake-success` 运行时**：`decoy-host` 上的 D2/D5 继续保持既有 401/403 拒绝行为，不返回合成登录成功视图、不设 `Set-Cookie`、不签发任何会话。
  3. **零外部发包探测（Charter 红线）**：`decoy-host selfcheck` 检测出站隔离时，**严禁向任何公网/第三方 IP 或域名发送真实网络数据包**；必须采用本地路由表（Linux `/proc/net/route`、`/proc/net/ipv6_route`）加内核级无发包 UDP `connect()` 路由查询（对 RFC 5737 文档保留地址 `192.0.2.1:9` 调用 `dgram` `connect()` 后立即 `close()`，不调用 `send()`，线缆发包数为 0），并禁止 DNS 反查（固定 `crawler: { verify: 'ua-bypass' }`，拒绝 `webBotAuth.fetchKeys`）。
  4. Node ≥20，TS strict，**运行时依赖仍为 0**（不改 `package.json` 的 `dependencies` / `devDependencies` / `peerDependencies` / `files`）；默认 `mode: 'detect'`、alert-only；**现有测试不得减少，现有断言一行不得删改（tests add-only）**；不动现有 `deploy/Dockerfile`、`deploy/compose.yaml` 与 `test/unit/deploy.test.ts`（新模板独立放在 `deploy/decoy-host/`）；`check:neutral`、`test/unit/shared-imports.test.ts`、`test/unit/regex-security.test.ts` 与 `test/unit/entry-docs.test.ts` 必须全部通过；`npm pack --dry-run` 不含 `bench/` 或 `deploy/`；全仓排除名单外部品牌扫描必须为 0；无 `.github/workflows`。

---

## 1. v0.7a-1：零发包隔离环境自检（`src/decoy-host/selfcheck.ts`，验收 DH-1）

### 检查项与安全互锁

新建 Node 专属模块 `src/decoy-host/selfcheck.ts`（并从根入口 `src/index.ts` 导出 `runDecoyHostSelfcheck` 及类型，**不要**导出到 `src/web/index.ts`），校验以下三项硬隔离条件：

1. **非 root 运行用户（`non_root`）**：
   - 检查 `getuid()` 与 `geteuid()`（在支持 POSIX UID 的平台上）；若任一为 `0`，判定失败（`code: 'running_as_root'`）。
2. **无外部出站路由（`no_egress`）**：
   - 严禁发起 TCP 连接、HTTP 请求、DNS 查询或 UDP `send()`。
   - 默认探测逻辑 `detectExternalRoute()`：
     - 若 Linux `/proc/net/route` 可读且存在 Destination 为 `00000000` 且 Flags 含 `0x0001`（UP）的默认路由，或 `/proc/net/ipv6_route` 存在非 `lo` 接口的 `/00` 默认路由，记为存在外部路由；
     - 同时用 `node:dgram` 创建 `udp4` socket，对其调用 `socket.connect(9, '192.0.2.1')`（RFC 5737 `TEST-NET-1`），在回调中立即 `socket.close()`（绝不调用 `send`）：若内核 `connect(2)` 成功，说明宿主存在通往外部网段的路由；若报 `ENETUNREACH` / `EHOSTUNREACH` / `EADDRNOTAVAIL` / `EACCES`，说明无外部出站路由。
   - 若检测到存在外部路由：
     - 默认拒绝通过（`code: 'egress_route_present'`）；
     - 仅当调用方显式开启 `allowLocalDev: true`（CLI `--allow-local-dev`）**且**监听地址严格为回环地址（`127.0.0.1` 或 `::1`）时放行，并在结果中标记 `egressBypassedForLoopbackDev: true` 且向 `stderr` 输出明确警告；
     - **安全互锁**：若非回环监听（或带 `--allow-public-bind`）同时传入 `--allow-local-dev`，必须直接拒绝（`code: 'public_bind_with_egress'`），防止带公网出站能力的实例被公开暴露。
3. **禁止可写业务/敏感目录（`readonly_paths`）**：
   - 对每个 `--forbid-writable <path>` 指定的路径：若路径存在且 `accessSync(path, constants.W_OK)` 可写，或路径包含符号链接段（复用 `src/seed/paths.ts` 的安全路径检查原则，允许 macOS 顶级系统根软链 `/var`、`/tmp`、`/etc`），立即拒绝（`code: 'writable_forbidden_path'`）；
   - 当开启 `requireReadonlyCwd: true`（CLI `--require-readonly-cwd`，容器模板默认开启）时，额外检查 `process.cwd()` 必须不可写（`accessSync(cwd, constants.W_OK)` 必须失败，否则报 `code: 'writable_cwd'`）。

### 可注入依赖与 CLI 子命令

- `runDecoyHostSelfcheck(options, deps?)` 支持注入 `{ getuid, geteuid, hasExternalRoute, isPathWritable, cwd }`，以便在 macOS 与 Linux 单测中确定性覆盖所有成功与拒绝分支。
- CLI 子命令：`agent-guard decoy-host selfcheck [--listen 127.0.0.1:8443] [--allow-public-bind] [--allow-local-dev] [--require-readonly-cwd] [--forbid-writable <path>...] [--json]`
  - 自检通过返回退出码 `0`；任一隔离项不通过返回退出码 `1`（输出清洗后的失败原因代码，不回显敏感环境变量）；非法 CLI 参数返回退出码 `2`。

---

## 2. v0.7a-2：零上游独立诱饵服务器与 CLI（`src/decoy-host/server.ts`、`src/cli/decoy-host.ts`，验收 DH-2 / DH-3 / DH-4）

### 核心架构与安全边界

新建 `src/decoy-host/server.ts`（从 `src/index.ts` 导出 `createDecoyHost` 及配置/结果类型）与 `src/cli/decoy-host.ts`，并在 `src/cli/main.ts` 与 `src/cli/commands.ts` 顶层 usage 中接入 `decoy-host`：

1. **零上游转发（Zero Upstream）与零被动外联**：
   - `decoy-host` 不接受 `--upstream`，**永远不向任何后端转发流量**。
   - 强制 `mode: 'detect'`（拒绝 `mode: 'trap'` 配置）、`crawler: { verify: 'ua-bypass' }`（0 次 DNS 查询），且拒绝配置 `webBotAuth.fetchKeys`（仅允许静态 `trustedAgents` 公钥，0 次 JWKS 出站抓取）。唯一允许的出站请求是运营者显式配置的 `alerts.adapters`（如签名 webhook / syslog）。
   - 启动监听前强制运行 `runDecoyHostSelfcheck`，不通过立即拒绝启动（退出码 `1`）。
2. **配置、人设与 `seed` 注册表联动（DH-3 闭环）**：
   - CLI 参数：`agent-guard decoy-host [--listen 127.0.0.1:8443] [--allow-public-bind] [--allow-local-dev] [--require-readonly-cwd] [--forbid-writable <path>...] [--config <file>] [--registry <file>] [--callback-base <http(s)://host:port>] [--persona] [--layers] [--trusted-proxy <cidr>...] [--max-connections 128] [--tcp-banner <ip:port>] [--max-tcp-connections 64] [--init-secrets]`
   - 复用 `loadEntryConfig(configPath, initSecrets)` 加载基础配置（支持 `${AG_*}` 环境变量展开与 `--init-secrets` 首次 0600 `.env` 生成，不打印任何密钥值）；
   - 若传 `--registry <file>`，用 `loadRegistry` 安全读取（校验普通文件、拒绝不安全软链）作为 `config.canary.registry`，使 `agent-guard seed --write --registry <file>` 落盘的假文件 token 在 `decoy-host` 上回放时精确还原 `placement: 'honeyfile:<profile>:<path>'`！
   - 若传 `--callback-base <url>`，设置 `config.canary.callback = { baseUrl: url }`；
   - 若传 `--persona` 或配置已设 `deception.persona: true`，开启 `deception.persona: true`（与 `seed --persona` 在相同 `projectSeed` 下共享完全一致的公司、服务主机、端口、版本与 `persona.id`）；若传 `--layers`，开启 `deception.layers: true`；
   - **全路径请求体金丝雀扫描**：因为隔离诱饵主机上没有任何真实业务路由，默认设置 `config.canaryScan = { ...config.canaryScan, headers: true, query: true, bodyPaths: config.canaryScan?.bodyPaths ?? ['/*'] }`（扫描前 16 KiB 有界请求体），确保攻击者拿 `seed` 假文件里的 `SERVICE_ENDPOINT` + `ACCESS_TOKEN` 访问蜜罐机上**任意路径**（无论放在 `Authorization` 头、query、URL 路径还是 JSON/form body）都会触发 `canary_replay` 高置信告警！
3. **HTTP 诱饵服务面（严格不含 fake-success）**：
   - 默认监听 `127.0.0.1:8443`（必须是 IP 字面量；非回环地址必须显式带 `--allow-public-bind`，且不得与 `--allow-local-dev` 同用）。
   - 对每个请求按以下顺序处理（全部响应均带 `noindex, nofollow, noarchive, nosnippet` 与 `Cache-Control: no-store`，且**绝不设置 `Set-Cookie`**）：
     - 若配置了 `canary.callback` 且请求为 `GET`/`HEAD` 且命中合法签名 callback token 路径（接入 `CallbackCanaries` / `callbackHandler` 逻辑）：发出 `canary_callback` 告警并返回 `204 No Content`（`Cache-Control: no-store`）；
     - 若路径为 `/mcp`：交由 `mcpDecoys()`（3 个内置中性只读元数据诱饵工具，0 个真实工具）单次 `handleRequest(guard, request)` 处理（`tools/list` 展示诱饵工具，`tools/call` 触发 `MCP` `decoy_hit` 并返回 `-32003 Permission denied`，verified crawler / trusted Web Bot Auth 返回纯文本 `404 Not Found\n`）；
     - 若路径为 `/graphql`：若为 `POST` / `GET`，调用 `inspectGraphqlRequest(guard, request)`；若触发 `crawler_bypass` 返回纯文本 `404 Not Found\n`；若命中 `graphqlDecoys()`（`internalAdminUsers`）返回 `graphqlForbiddenResponse()`；若包含 `__schema` / `__type` 内省查询返回仅含 `Query.internalAdminUsers` 元数据的最小惰性 JSON introspection 响应（经 `lintSample` 安全校验，无真实数据、无祈使句）；其余 GraphQL 请求返回 `graphqlForbiddenResponse()`；
     - 若路径为 `/robots.txt`（`GET`/`HEAD`）：先经 `guard.inspect(request)` 记录观测，再返回 `User-agent: *\n` + `guard.robotsLines().join('\n') + '\n'`（`decoyHeaders('text/plain')`）；
     - 其余所有路径：调用一次 `guard.inspect(request)`；若 `decision.action === 'respond'`（如命中 D1–D5 或 `L2`/`L3` 分层页，或 `crawler_bypass` 404）：直接写回 `decision.response`（D2/D5 保持 401/403 拒绝，无 fake-success）；若 `decision.action === 'pass'`（未知路径，可能已触发 `canary_replay` / `probe` / `ai_discovery`）：返回 `404` + `decoyHeaders('text/plain')` + `'Not Found\n'`。
4. **可选最小只读 TCP Banner 监听器（`--tcp-banner <ip:port>`）**：
   - 默认不开启；显式传入 `--tcp-banner <ip:port>` 时校验 IP 字面量与端口（非回环同样要求 `--allow-public-bind` 且禁止 `--allow-local-dev`）。
   - 连接建立后立即写入固定静态惰性 banner：`220 maintenance.invalid Service unavailable\r\n`（使用 `.invalid` 保留域，不含任何真实软件如 OpenSSH/PostgreSQL 版本号，不回显客户端任何字节）。
   - 最多读取首包 **256 字节**，硬超时 **2000 ms**：收到首包（或超时/EOF）后，构造有界合成 `AGRequest`（`method: 'GET'`，`path: '/_tcp_banner'`，`ip: remoteAddress`，`headers: { 'x-ag-tcp-banner': String(port) }`，`body: chunkUtf8`）走一次 `guard.inspect`（或等价内部扫描通道：发出 `probe` 事件并附 `signals: ['tcp_banner_touch']`；若首包内含合法 `AG-CANARY-...` token 则同时触发标准 `canary_replay` 事件与告警，不新增 `schema/event.v1.json` 枚举值！），随即立即销毁/关闭 socket，绝不实现交互式协议或放行任何登录。
5. **严格资源上限（验收 DH-4）**：
   - HTTP server：跟踪并发连接集合，超过 `maxConnections`（默认 `128`，范围 `1–4096`）的新连接立即 `socket.destroy()`；设置 `headersTimeout = 5000`、`requestTimeout = 10000`、`keepAliveTimeout = 2000`；请求体最多读取前 `16384` 字节（超出部分直接返回 `413 Payload Too Large` + `Connection: close` + `decoyHeaders('text/plain')` 并断开，不缓存在内存中）。
   - TCP banner server：独立跟踪并发 socket，超过 `maxTcpConnections`（默认 `64`，范围 `1–1024`）立即 `socket.destroy()`；每个连接读满 256 字节或满 2000 ms 立即关闭。
   - `close()` 停止监听并在 5 s 上限内关闭所有剩余 HTTP/TCP socket 与 `guard.close()`。

---

## 3. v0.7a-3：本地隔离部署源码模板（`deploy/decoy-host/`）与 DH-1～DH-4 自动化测试

### 独立模板目录 `deploy/decoy-host/`（严禁修改现有 `deploy/Dockerfile`、`deploy/compose.yaml` 或 `test/unit/deploy.test.ts`）

- `deploy/decoy-host/Dockerfile`：
  - 固定 `FROM node:20.19-slim AS build` 与 `FROM node:20.19-slim AS runtime` 多阶段构建；
  - `USER 65532:65532`，仅复制 `dist` 与 `package.json`，不含任何 `.env`、密钥或 `--init-secrets`；
  - `ENTRYPOINT ["node", "dist/cli/main.js", "decoy-host", "--listen", "0.0.0.0:8443", "--allow-public-bind", "--require-readonly-cwd", "--persona", "--layers"]`。
- `deploy/decoy-host/compose.yaml`：
  - 仅定义单服务 `decoy-host`（**无 `upstream` 服务**，与业务彻底隔离）；
  - `user: "65532:65532"`、`read_only: true`、`cap_drop: [ALL]`、`security_opt: ["no-new-privileges:true"]`、`pids_limit: 64`、`mem_limit: "256m"`、无 `volumes:`、`env_file: .env`、`networks: [isolated]`；
  - `networks: isolated: internal: true`（内部无出站默认路由，容器内 `decoy-host selfcheck` 在零发包条件下原生通过）。
- `deploy/decoy-host/.env.example`：仅含空值占位 `AG_CANARY_SECRET=`、`AG_PROJECT_SEED=`、`AG_WEBHOOK_SECRET=`（确认 `git check-ignore deploy/decoy-host/.env` 退出码为 `0`；若 `.gitignore` 尚未覆盖 `deploy/decoy-host/.env`，在 `.gitignore` 追加一行 `deploy/decoy-host/.env`）。
- `deploy/decoy-host/README.md`：写明隔离要求、`selfcheck` 原理、与业务机 `agent-guard seed --callback-base` 的配合流程、容器内部网络路由与宿主机 TLS 网关接入注意事项（同时如实说明 Docker 29.5 下 `internal: true` 网络不直接发布宿主机回环端口的实测现象），并明确声明「本仓库仅提供本地源码模板，不发布官方镜像、不替运营者部署」。

### 验收测试套件（全部新增，不删改既有测试断言）

1. `test/unit/decoy-host-selfcheck.test.ts`（**DH-1**）：
   - 覆盖 `uid === 0` / `euid === 0` 拒绝、存在外部路由拒绝、`--forbid-writable` 目录可写拒绝、`--require-readonly-cwd` 可写拒绝、`--allow-local-dev` 搭配非回环/`--allow-public-bind` 互锁拒绝、满足全部隔离条件通过；
   - 验证真实默认 `runDecoyHostSelfcheck` 执行期间 `fetch` / DNS 未被调用（零外部发包）；
   - 验证 CLI `agent-guard decoy-host selfcheck`（含 `--json`）退出码 `0` / `1` / `2`。
2. `test/integration/decoy-host.test.ts`（**DH-2 / DH-3 / DH-4**）：
   - **DH-2**：启动本地回环 `decoy-host`（`--allow-local-dev --persona --layers` + 可选 `--tcp-banner 127.0.0.1:0`），验证 D1–D5、`L2`/`L3` 分层页、`/robots.txt`、`/mcp`（`tools/list` 与诱饵 `tools/call` `-32003`）、`/graphql`（内省与 `internalAdminUsers` `FORBIDDEN`）、未知路由 `404`（均含 `noindex` 与 `no-store`，无 `Set-Cookie`，D2/D5 仍拒绝无 fake-success）、Googlebot UA `404` 豁免；在未配外部 webhook 时拦截全局 `fetch` 确认 **0 次外部请求**；
   - **DH-3（完整闭环）**：在临时目录运行 `agent-guard seed --profile node --persona --callback-base <decoyHostUrl> --registry <registryPath> --seed-file <seedPath> --env staging --write` → 用 `createLogParser` 解析一条读取 `.env.backup` 的合成 `auditd` 日志得到 `honeyfile_read` → 从生成的 `.env.backup` 提取 `SERVICE_ENDPOINT` 与 `ACCESS_TOKEN` → 向 `SERVICE_ENDPOINT`（即本地 `decoy-host`，加载同一 `registryPath` 与本地回环签名 webhook 接收器）发起带 `Authorization: Bearer <ACCESS_TOKEN>` 的请求 → 验证 `decoy-host` 产出 `canary_replay`（`canary.placement === 'honeyfile:node:.env.backup'`，且 `persona.id` 与 `seed --persona` 一致）并成功投递签名 webhook 告警；同时验证签名 `canary_callback` URL 访问返回 `204` 并产出 `canary_callback` 事件；
   - **DH-4（资源上限）**：验证 HTTP `maxConnections` 超限连接被立即关闭且释放后服务立即恢复、超 `16 KiB` 请求体返回 `413` 且不崩溃、TCP banner 首包超 `256` 字节截断/带 canary 首包触发 `canary_replay` / 空闲连接在 `2000 ms` 内自动断开以及 `maxTcpConnections` 上限生效。
3. `test/unit/decoy-host-deploy.test.ts`：
   - 校验 `deploy/decoy-host/Dockerfile`（固定 `node:20.19-slim` 多阶段、`USER 65532:65532`、无密钥、ENTRYPOINT 为 `decoy-host`）、`deploy/decoy-host/compose.yaml`（无 `upstream`、`read_only: true`、`cap_drop: [ALL]`、`no-new-privileges:true`、`internal: true`、`pids_limit`、`mem_limit`、无 `volumes`）、`deploy/decoy-host/.env.example` 空绑定、`git check-ignore deploy/decoy-host/.env` 为 `0`，以及 `npm pack --dry-run` 不含 `deploy/`。

---

## 4. v0.7a-4：文档、六语 README 与 CHANGELOG 同步

- 新增 `docs/decoy-host.md`：详述隔离诱饵主机设计、零发包 `selfcheck` 机制、`seed` → `decoy-host` 闭环配置示例、资源上限及明确边界（不替任何人部署、不含 Issue #9 fake-success、不含完整 SSH/DB 交互协议仿真）。
- 同步 `README.md` 与五份译本 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md`：
  - 将顶部 Roadmap 列表中的 `Isolated decoy host` 更新为 `v0.7a` **已实现、未发布（仅程序与本地隔离模板，不含假成功，部署由运营者自行负责）**；
  - 在 `## Persona and layered leaks (v0.6a, unreleased)` 章节**之后**新增简短章节介绍 `agent-guard decoy-host` / `decoy-host selfcheck` 与 `deploy/decoy-host/`；
  - **特别注意守护既有测试**：**不得修改** `## Persona and layered leaks (v0.6a, unreleased)` 章节内的受检短语，且保持 `## Zero-code entry points (unreleased)` 章节继续包含 `Docker / Compose`、`127.0.0.1`、`Workers`、`Helm`、`**planned**`、`(deploy/README.md)`、`(docs/distribution.md)`；**六份 README 的所有 fenced code blocks 必须逐字节一致**，所有相对链接必须可解析（运行 `npx vitest run test/unit/entry-docs.test.ts` 验证）。
- 更新 `CHANGELOG.md`（`[Unreleased]` 下新增 `2026-12-09 (HKT)` 的 `v0.7a` 条目）、`docs/plan-v0.5-v0.7.md`（标注 `v0.7a` 已实现 / unreleased，注明假成功 #9 与真实 LLM 评测 #11 仍待批）、`docs/roadmap.md`、`docs/positioning.md`、`docs/distribution.md`、`docs/community.md` 与 `docs/security-review.md`（记录 `decoy-host` 边界、资源上限表及**任何**在 `src/` 新增的正则字面量，确保 `npx vitest run test/unit/regex-security.test.ts` 100% 通过）。

---

## 5. 总体验收（维护者交卷后独立重跑）

```sh
npm run build && npm run typecheck && npm run lint && npm run check:neutral && npm run bench:deception-lint && npm run bench:agents && npm run smoke:workers && npm run smoke:bun
```

- 全量测试（除 macOS 上已知的 18 项仅 Linux `watch --auditd|--inotify-log` CLI 用例与需另批的 `test/integration/docker.test.ts` 外）0 失败；既有测试断言 0 删改。
- `npm audit --omit=dev` = 0；`npm pack --dry-run` 不含 `bench/`、`deploy/`、密钥或测试夹具；外部品牌全仓扫描 0 命中；无 `.github/workflows`；运行时依赖为 0。

---

## 6. 分步执行（本地 commit 用英文 conventional commits，每个提交末尾必须附带一次指定的 Co-authored-by trailer，不要 `git push`）

1. **v0.7a-1**：零发包隔离环境自检 `src/decoy-host/selfcheck.ts` + `test/unit/decoy-host-selfcheck.test.ts`。
2. **v0.7a-2**：零上游独立诱饵服务器 `src/decoy-host/server.ts` + CLI `src/cli/decoy-host.ts` + `test/integration/decoy-host.test.ts`。
3. **v0.7a-3**：本地隔离部署源码模板 `deploy/decoy-host/` + `test/unit/decoy-host-deploy.test.ts`。
4. **v0.7a-4**：`docs/decoy-host.md`、六语 README、CHANGELOG、plan / roadmap / positioning / distribution / community / security-review 同步。
