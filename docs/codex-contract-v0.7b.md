# Codex 合同：v0.7b（E-5 本地 Helm Chart 源码模板 `deploy/helm/agent-guard/`，覆盖 `proxy` 与隔离 `decoy-host` 双工作负载模式；HT-1～HT-6 验收与文档同步）

- 依据：[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md) §0 / §3（E-5 本地模板规划）、[distribution.md](distribution.md) §1 / §7、[decoy-host.md](decoy-host.md)、[roadmap.md](roadmap.md) §0 / §1、[positioning.md](positioning.md)。
- 前置确认：`v0.5b` 反向代理 `proxy` 与本地 Docker/Compose 模板、`v0.5c` Workers 本地源码模板、以及 `v0.7a` 零发包自检与隔离诱饵主机 `decoy-host` 均已合入 `main`。本批补齐 `v0.5b–v0.7` 规划中最后一项无需额外预算或门禁审批的本地交付物：**E-5 本地 Helm Chart 源码模板（`deploy/helm/agent-guard/`）**，同时同步 2026-12-14（HKT）同类生态动态与全仓文档状态。
- 严格红线与边界（全部硬性）：
  1. **仅提供本地源码模板与文档，绝不替任何人部署**，不发布任何 Helm / OCI Chart 仓库、Artifact Hub 条目、容器镜像、npm 包、git tag 或 GitHub Release，不新增 `.github/workflows` CI。
  2. **严禁触碰任何待批门禁项**：不实现 Issue #9 `fake-success` 运行时；不运行真实付费 LLM 评测（Issue #11）；**严禁修改既有 `deploy/Dockerfile`、`deploy/compose.yaml`、`deploy/decoy-host/*`、`deploy/workers/*` 或 `test/unit/deploy.test.ts`（含 `DI-8b` 断言）**。
  3. **零运行时变更、零新增依赖、tests add-only**：本批**不修改 `src/` 与 `package.json`**（运行时依赖保持 `0`，`devDependencies` 与 `files` 白名单原封不动）；**现有测试文件一行断言不得删改**（尤其注意守护 `test/unit/entry-docs.test.ts` 的受检短语与代码块逐字节一致性）。
  4. **零内嵌密钥、默认最小暴露、仅 `detect` 模式**：`values.yaml` 与模板中严禁出现任何默认密钥值、真实凭证或 `:latest` 镜像标签；默认 `Service` 仅限集群内部 `ClusterIP`，`Ingress` 默认关闭，`NetworkPolicy` 默认开启；仅允许 `proxy`（E-1）与 `decoy-host`（v0.7a）两种 `detect` / alert-only 工作负载模式，绝不支持 `mode: trap` 或 `--init-secrets`。
  5. 全仓排除名单外部品牌扫描必须为 `0`（严禁把外部业务品牌词写入仓库任何文件）。所有 git 提交末尾必须附一次 `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`。

---

## 1. v0.7b-1：本地 Helm Chart 源码模板（`deploy/helm/agent-guard/`）与 HT-1～HT-6 验收测试

### 1.1 目录与文件结构

在 `deploy/helm/agent-guard/` 下新增标准 Helm v3 Chart 源码模板（仅随 git 提供，不进入 `npm pack`）：

| 文件 | 职责与安全约束 |
| --- | --- |
| `deploy/helm/agent-guard/Chart.yaml` | `apiVersion: v2`、`name: agent-guard`、`version: 0.1.0`、`appVersion: "0.1.0"`、`type: application`、`kubeVersion: ">=1.25.0-0"`；**零外部 subchart 依赖**（无 `dependencies`）。 |
| `deploy/helm/agent-guard/.helmignore` | 排除 `.env`、`.env.*`、`*.pem`、`*.key`、`secret.local.yaml`、`values.local.yaml`、`*.tgz`、`node_modules/`、`test/`。同步在根 `.gitignore` 追加 `secret.local.yaml` 与 `values.local.yaml` 忽略规则。 |
| `deploy/helm/agent-guard/values.yaml` | 默认 `workloadMode: "proxy"`；`image.repository: "agent-guard-local"`、`image.tag: "dev"`、`image.pullPolicy: "IfNotPresent"`（注明由运营者从源码本地构建，非已发布官方镜像，禁止 `:latest`）；`secret.existingSecret: ""`（必填，默认空以强制运营者显式传入）；`proxy.upstream: ""`（`proxy` 模式必填 HTTP(S) origin，无路径/查询/凭据）；`decoyHost` 选项（`persona: true`、`layers: true`、`maxConnections: 128`、`tcpBannerPort: null`、`maxTcpConnections: 64`、`callbackBase: ""`、`existingRegistryConfigMap: ""`、`registryKey: "agent-guard.canaries.json"`）；`service.type: "ClusterIP"`、`service.allowExternalServiceType: false`；`ingress.enabled: false`；`networkPolicy.enabled: true`；有界 `resources.requests` 与 `resources.limits`；可选 `nodeSelector` / `tolerations` / `affinity`。**不含任何密钥值**。 |
| `deploy/helm/agent-guard/secret.example.yaml` | 位于 `templates/` **之外**（防止 Helm 渲染或安装空密钥），仅提供 `AG_CANARY_SECRET: ""`、`AG_PROJECT_SEED: ""`、`AG_WEBHOOK_SECRET: ""` 空占位示例。 |
| `deploy/helm/agent-guard/templates/_helpers.tpl` | 定义名称、标准标签、选择器标签，以及模板级输入校验宏（校验 `workloadMode`、`image.tag != "latest"`、`secret.existingSecret` 非空、`proxy` 与 `decoy-host` 互斥互锁、`Service` 类型门禁等）。 |
| `deploy/helm/agent-guard/templates/deployment.yaml` | 严格满足 Kubernetes PodSecurity `restricted` 基线的单副本（可配 `replicaCount`）`Deployment`，显式覆盖 `command: ["node", "dist/cli/main.js"]` 与对应模式的 `args`（从而兼容 `deploy/Dockerfile` 或 `deploy/decoy-host/Dockerfile` 本地构建产物）。 |
| `deploy/helm/agent-guard/templates/service.yaml` | 默认 `ClusterIP`；`proxy` 暴露 HTTP 端口（默认 `8080`），`decoy-host` 暴露 HTTP 端口（默认 `8443`）及可选 `tcpBannerPort`。 |
| `deploy/helm/agent-guard/templates/networkpolicy.yaml` | `networkPolicy.enabled: true` 时渲染 `policyTypes: ["Ingress", "Egress"]`：`proxy` 仅放行显式配置的 `networkPolicy.upstreamEgress`（加可选 `alertEgress`）；`decoy-host` 默认 `egress: []`（零出站，甚至不开放 DNS；仅在运营者显式配置 `networkPolicy.alertEgress` 时按精确规则放行告警接收端）。 |
| `deploy/helm/agent-guard/templates/configmap.yaml` | 仅当 `configJson` 非空时渲染只读 `ConfigMap`（挂载为 `/etc/agent-guard/agent-guard.config.json`，`readOnly: true`）；模板级校验拒绝含 `"trap"` 模式或内嵌明文密钥字段的 `configJson`。 |
| `deploy/helm/agent-guard/templates/ingress.yaml` | 仅当 `ingress.enabled: true` 时渲染（强制要求显式填写 `ingress.host` 与 `ingress.tlsSecretName`，在 Ingress 层终止 TLS，保留诱饵响应及 `noindex` / `Cache-Control: no-store` 头，爬虫豁免交由 guard 处理）。 |
| `deploy/helm/agent-guard/templates/NOTES.txt` | 输出基于 `kubectl port-forward svc/<fullname> 127.0.0.1:<port>:<port>` 的本地回环自检命令与隔离提醒，绝不回显密钥。 |
| `deploy/helm/agent-guard/README.md` | 完整说明本地镜像构建、Kubernetes Secret 注入、`proxy` 与 `decoy-host` 两种模式用法、**Kubernetes CNI 默认路由与 `decoy-host selfcheck` 的诚实边界**（见 §1.2）、TLS Ingress 注意事项及「不发布官方 Chart/镜像、不替运营者部署」声明。 |

### 1.2 核心安全互锁与 Kubernetes CNI 诚实边界

1. **必填与互斥互锁（Fail-Closed）**：
   - `secret.existingSecret` 为空时直接 `fail` / `required` 报错拒绝渲染；
   - `image.tag` 为空或为 `"latest"` 时直接 `fail` 拒绝渲染；
   - `workloadMode` 仅允许 `"proxy"` 或 `"decoy-host"`，传入 `"trap"` 或其他值立即 `fail`；
   - 当 `workloadMode == "proxy"`：
     - `proxy.upstream` 必填，且必须以 `http://` 或 `https://` 开头、不含 `@`（凭据）、`?`、`#` 或路径后缀（纯 origin，如 `http://catalog.default.svc.cluster.local:3000`）；
     - 容器 `args` 严格为：`["proxy", "--listen", "0.0.0.0:<port>", "--allow-public-bind", "--upstream", "<proxy.upstream>", ...]`（可选追加 `--timeout-ms <ms>`、可重复 `--trusted-proxy <cidr>`、以及挂载 `configJson` 时的 `--config /etc/agent-guard/agent-guard.config.json`）；**绝不包含** `--init-secrets`、`--mode` 或 `--allow-local-dev`。
   - 当 `workloadMode == "decoy-host"`：
     - **禁止设置 `proxy.upstream`**（非空即 `fail`，确保零上游隔离）；
     - 容器 `args` 严格为：`["decoy-host", "--listen", "0.0.0.0:<port>", "--allow-public-bind", "--require-readonly-cwd", ...]`（按 `decoyHost.*` 配置追加 `--persona`、`--layers`、`--max-connections <n>`、可选 `--callback-base <url>`、可选只读挂载 `existingRegistryConfigMap` 时的 `--registry /etc/agent-guard-registry/<registryKey>`、可选 `--tcp-banner 0.0.0.0:<tcpBannerPort>` 与 `--max-tcp-connections <n>`、可选 `--trusted-proxy <cidr>`、以及挂载 `configJson` 时的 `--config /etc/agent-guard/agent-guard.config.json`）；**绝不包含** `--allow-local-dev`、`--init-secrets` 或 `--upstream`。
   - `service.type` 默认 `"ClusterIP"`；若设为 `"NodePort"` 或 `"LoadBalancer"` 且 `service.allowExternalServiceType` 不为 `true`，立即 `fail` 拒绝渲染。
2. **PodSecurity `restricted` 硬加固**：
   - Pod 层：`automountServiceAccountToken: false`、`enableServiceLinks: false`、`hostNetwork: false`、`hostPID: false`、`hostIPC: false`、`securityContext: { runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532, seccompProfile: { type: RuntimeDefault } }`。
   - Container 层：`securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, privileged: false, runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532, capabilities: { drop: ["ALL"] } }`。
   - 环境变量：`AG_CANARY_SECRET` 与 `AG_PROJECT_SEED` 仅通过 `valueFrom.secretKeyRef`（引用 `secret.existingSecret`）注入；可选签名 Webhook 告警仅在 `alerts.webhook.enabled: true` 时注入 `AG_ALERT_WEBHOOK_URL` 与 `valueFrom.secretKeyRef` 的 `AG_WEBHOOK_SECRET`；无任何明文 secret 值。
   - 所有可选 `volumeMounts`（`configJson`、`existingRegistryConfigMap`）强制 `readOnly: true`；默认无 `hostPath`、无 PVC、无可写目录挂载。
3. **诚实披露 Kubernetes CNI 路由表与 `decoy-host selfcheck` 边界（写进 `deploy/helm/agent-guard/README.md` 与 `docs/distribution.md`）**：
   - Kubernetes `NetworkPolicy`（`egress: []`）在 CNI（iptables/eBPF）层面丢弃出站数据包，但常规 Pod 网络命名空间内的 `/proc/net/route` 仍存在指向 Pod 网关的 `0.0.0.0/0` 默认路由；
   - `agent-guard decoy-host` 启动前运行零发包 `selfcheck`（读取 `/proc/net/route` 并对 `192.0.2.1:9` 执行无发包 UDP 内核路由查询），因此在保留默认路由的普通 CNI Pod 中会按设计以 `egress_route_present` 拒绝启动（且公开绑定 `0.0.0.0` 下不能使用 `--allow-local-dev`）；
   - 若在 Kubernetes 中运行 `workloadMode: "decoy-host"`，运营者必须为该 Pod 提供**无默认路由的隔离 CNI 网络附件**（例如 Multus 无 `gateway` 的隔离 bridge/macvlan 网络或同等无外部路由命名空间），并配合独立节点池（`nodeSelector` / `tolerations`）与 `NetworkPolicy` 双重隔离。

### 1.3 验收测试套件（`test/helpers/helm-render.ts` 与 `test/unit/helm-template.test.ts`）

本机可能未安装 `helm` 二进制，因此必须提供**零新增依赖**的确定性测试渲染辅助器 `test/helpers/helm-render.ts`（仅服务于 `deploy/helm/agent-guard/` 使用的 Helm v3 Go-template 子集，并使用现有 `confbox/yaml` 的 `parseYAML` / `stringifyYAML` 解析与序列化 YAML，不修改 `package.json`），在 `test/unit/helm-template.test.ts` 中覆盖以下验收项：

- **HT-1（Chart 元数据、零默认密钥与忽略规则）**：
  - `parseYAML` 解析 `Chart.yaml` 与 `values.yaml`：验证 `apiVersion: 'v2'`、无 `dependencies`、默认 `workloadMode: 'proxy'`、`image.repository: 'agent-guard-local'`、`image.tag: 'dev'`（非 `latest`）、`secret.existingSecret: ''`、`proxy.upstream: ''`、`service.type: 'ClusterIP'`、`ingress.enabled: false`、`networkPolicy.enabled: true`；
  - 遍历 `values.yaml` 与 `secret.example.yaml` 确认无任何非空密钥/种子值，`secret.example.yaml` 不在 `templates/` 目录内；
  - 验证 `.helmignore` 覆盖 `.env`、`*.pem`、`secret.local.yaml`、`values.local.yaml`，且 `git check-ignore deploy/helm/agent-guard/secret.local.yaml` 与 `deploy/helm/agent-guard/values.local.yaml` 退出码均为 `0`。
- **HT-2（必填项与安全互锁全部 Fail-Closed）**：
  - 缺少 `secret.existingSecret`、`image.tag: 'latest'`、非法 `workloadMode: 'trap'`、`proxy` 模式缺少 `proxy.upstream` 或传入含凭据/路径/非 HTTP(S) 的 `proxy.upstream`、`decoy-host` 模式非空 `proxy.upstream`、未开 `allowExternalServiceType` 时使用 `NodePort`/`LoadBalancer`、`ingress.enabled: true` 缺少 `host` 或 `tlsSecretName`、`configJson` 含 `"trap"` —— 每一项都必须显式抛出清晰的模板校验错误。
- **HT-3（`workloadMode: "proxy"` 渲染结果与真实 CLI 参数校验）**：
  - 使用 `parseYAML` 解析渲染出的 `Deployment`、`Service`、`NetworkPolicy`（以及启用 `configJson` 与 `ingress` 时的 `ConfigMap`、`Ingress`）；
  - 验证 Pod 与 Container 全部 PodSecurity `restricted` 字段（UID/GID `65532`、`readOnlyRootFilesystem: true`、`allowPrivilegeEscalation: false`、`capabilities.drop: ['ALL']`、`seccompProfile.type: 'RuntimeDefault'`、`automountServiceAccountToken: false`、有界 `resources`、只读 `volumeMounts`、`secretKeyRef` 环境变量）；
  - 将渲染出的容器 `args`（去掉首项 `'proxy'`）直接喂入真实 `proxyOptions()`（`src/cli/proxy.ts`），断言零报错且解析出的 `host === '0.0.0.0'`、`port === 8080`、`initSecrets === false`、`upstream` 与 `trusted` 完全匹配！
- **HT-4（`workloadMode: "decoy-host"` 渲染结果与零上游/零出站校验）**：
  - 渲染启用 `persona`、`layers`、`tcpBannerPort: 2222`、`existingRegistryConfigMap` 的 `decoy-host` 清单并用 `parseYAML` 解析；
  - 验证容器 `args` 首项为 `'decoy-host'`，包含 `'--listen'`, `'0.0.0.0:8443'`, `'--allow-public-bind'`, `'--require-readonly-cwd'`, `'--persona'`, `'--layers'`, `'--tcp-banner'`, `'0.0.0.0:2222'` 及 `'--registry'`，且**绝不含** `'--upstream'`、`'--allow-local-dev'`、`'--init-secrets'`；同时用 Node 内置 `parseArgs` 复核所有旗标均属于 `src/cli/decoy-host.ts` 合法参数集；
  - 验证 `Service` 同时暴露 `8443` 与 `2222`（`ClusterIP`），`NetworkPolicy` 的 `policyTypes` 为 `['Ingress', 'Egress']` 且默认 `egress` 为空数组 `[]`（零出站）。
- **HT-5（文档相对链接可解析与 `npm pack --dry-run` 边界）**：
  - 校验 `deploy/helm/agent-guard/README.md` 包含本地构建、Secret 注入、CNI 默认路由与 `selfcheck` 说明、TLS Ingress `noindex` / 爬虫豁免边界及未发布官方产物声明，且所有相对链接均可解析到真实文件（含锚点校验）；
  - 验证 `package.json` 的 `files` 与 `dependencies` 未变，`npm pack --dry-run --json --ignore-scripts` 输出中不包含任何 `deploy/` 路径。
- **HT-6（可选本机 `helm` CLI 实机校验）**：
  - 检测本机是否存在 `helm` 可执行文件；若不存在，必须调用 `context.skip('HT-6 unavailable: helm binary is not installed')` 诚实跳过（绝不伪造通过）；若存在，对 `proxy` 与 `decoy-host` 两种配置运行 `helm lint` 与 `helm template` 并断言退出码为 `0`。

---

## 2. v0.7b-2：六语 README、CHANGELOG、同类生态动态与全仓文档同步

### 2.1 六语 README 同步（严格守护 `test/unit/entry-docs.test.ts`）

同步更新 `README.md` 与 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md`：

1. **`## Zero-code entry points (unreleased)` 章节**：
   - 将原本的「Helm 仍为 **planned**」更新为：本地 `Helm` Chart 源码模板已在 [`deploy/helm/agent-guard/`](deploy/helm/agent-guard/README.md)（译本中相对路径为 `../../deploy/helm/agent-guard/README.md`）提供（unreleased，仅随 git 提供，支持 `proxy` 与隔离 `decoy-host`，默认 `ClusterIP`、非 root、只读根文件系统与 `NetworkPolicy`），而**公开发布的 Helm / OCI Chart 仓库与 npm 包发布仍为 `**planned**`**（需单独批准）。
   - **硬性守护断言**：改动后，所有 6 份 README 的 `## Zero-code entry points (unreleased)` 章节内必须**同时继续包含** `'Docker / Compose'`、`'127.0.0.1'`、`'Workers'`、`'Helm'`、`'**planned**'`、`'(deploy/README.md)'`（译本 `'(../../deploy/README.md)'`）和 `'(docs/distribution.md)'`（译本 `'(../distribution.md)'`）！
2. **`## What it is NOT`（及各语种对应标题）章节遗留陈旧句修正**：
   - 修正 `v0.7a` 后遗留的陈旧句（英文 `The isolated decoy host remains planned.` 及五语对应句），改为如实表述：`v0.7a` 仅提供隔离诱饵主机本地程序与隔离源码模板（由运营者自行部署，本仓库不提供托管诱饵服务）。
3. **不动代码块与 `v0.6a` 受检段落**：
   - 本批若无需修改 README 代码块，保持 6 份 README 所有 fenced code blocks 100% 逐字节一致；**严禁触碰** `## Persona and layered leaks (v0.6a, unreleased)` 章节内的任何受检短语。

### 2.2 `docs/roadmap.md`（含 2026-12-14 HKT 同类动态）与其他设计文档同步

1. **`docs/roadmap.md`**：
   - 顶部状态日期更新为 `2026-12-14（HKT）`，注明 `v0.7b` 补齐 `deploy/helm/agent-guard/` 本地 Helm Chart 源码模板（公开 Chart 仓库与 npm 发布仍待批；假成功 #9 与真实 agent 评测 #11 仍待批）；
   - 在 `## 1. 现状扫描（Landscape，2026-12）` 顶部新增一段 **2026-12-14（HKT）同类动态**（只记录核实事实，零代码复用）：
     - **Beelzebub**（`beelzebub-labs/beelzebub`，GPL-3.0，零代码复用）：2026-12-08 发布 `v3.10.1`（`mcp-go` 升至 `1.7.0` 及多语文档更新），2026-12-09 提交停止向旧 Docker Hub 账号推送镜像（`#408`）并修复其 LLM 输出校验提示词中的 `user` 角色包裹（`#378`）——印证我们坚持确定性静态诱饵、不接运行时 LLM 生成可彻底规避提示词角色逃逸风险；
     - **IETF `webbotauth` 工作组**：核心协议草案仍为 `draft-ietf-webbotauth-httpsig-protocol-01`（2026-10-29，尚无 `-02`）；2026-12-08 新增个人草案 `draft-popov-webbotauth-semantic-anchor-00`（*Identity Anchor for Domain-Root AI Discovery*），探讨站点根级 JSON-LD 身份锚点供 AI 爬虫核验站点运营者身份（属站点身份发现方向，不影响本库基于 `-01` 的客户端请求签名验签器）；
     - **Cloudflare AI Labyrinth、Snare（v0.8.1）、Sundew（v0.3.1）、Oubliette Trap（v0.4.0）、Drosera（v0.3.0）**：近一周（12-07 至 12-14）无新版本或架构变化。
2. **`docs/distribution.md`、`deploy/README.md`、`docs/plan-v0.5-v0.7.md`、`docs/positioning.md`、`docs/community.md`、`docs/security-review.md`、`CHANGELOG.md`**：
   - `docs/distribution.md`：§1 表中 `E-5 Helm chart` 更新为「已实现本地源码模板 / unreleased（`deploy/helm/agent-guard/`，仅 git，未发布 Chart 仓库）」，新增小节简述 `proxy` / `decoy-host` 双模式、HT-1～HT-6 验收与 Kubernetes CNI 默认路由 vs `decoy-host selfcheck` 边界；
   - `deploy/README.md`：更新文末状态，链接到 `workers/` 与 `helm/agent-guard/` 本地源码模板，注明公开发布与 #11 真实评测仍待批；
   - `docs/plan-v0.5-v0.7.md`：更新状态至 `2026-12-14（HKT）`，将 E-5 本地 Helm 源码模板标为已实现（unreleased，公开 Chart/npm 发布待批）；
   - `docs/positioning.md`：更新状态日期至 `2026-12-14 (HKT)`（涵盖至 `v0.7b`），Honest claims 表中 `Helm chart` 行更新为 `Unreleased v0.7b local source template (git only; no published chart repository)` 并链到 `deploy/helm/agent-guard/README.md` 与 `test/unit/helm-template.test.ts`；
   - `docs/community.md`：在 `Zero-code entry points` 段落同步本地 Workers / Helm 源码模板已完成（unreleased），提醒贡献者维护 HT-1～HT-6 校验；
   - `docs/security-review.md`：顶部更新至 `v0.7b, unreleased (2026-12-14 HKT)`，简短记录本地 Helm 模板的 PodSecurity `restricted`、必填外部 Secret、`ClusterIP` 默认暴露、`NetworkPolicy` 与 `decoy-host` CNI 默认路由边界（确认 `src/` 无新增正则，`regex-security.test.ts` 保持 100% 通过）；
   - `CHANGELOG.md`：在 `[Unreleased]` 下新增 `2026-12-14 (HKT)` 的 `v0.7b` 条目。

---

## 3. 提交拆分与总体验收清单

按清晰原子提交落盘（每条 commit message 末尾必须带一次 `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`）：
1. `feat(deploy): add local Helm chart template for proxy and decoy-host (v0.7b-1)`
2. `docs(deploy): document local Helm template and sync landscape (v0.7b-2)`

交卷前必须本地跑通并确认：
- `npm run build`
- `npm run typecheck`
- `npm run lint`
- `npm run check:neutral`
- `npm run bench:deception-lint`
- `npm run smoke:workers`
- `npm run smoke:bun`
- `npm run sbom`
- `npm audit --omit=dev`（`0` 漏洞，`dependencies` 为空）
- `npm pack --dry-run`（文件清单仍只含 `dist/`、`schema/`、`README.md`、`CHANGELOG.md`、`LICENSE`、`NOTICE`，绝不含 `deploy/`、`bench/`、`test/` 或 `.env`）
- 单测与集成测试（在 macOS 上显式排除 18 项仅 Linux 的 `watch` CLI 测试与受既有 `DI-8b` 约束的 `test/integration/docker.test.ts`，验证其余测试全绿且既有断言零修改，特别核对 `test/unit/helm-template.test.ts`、`test/unit/entry-docs.test.ts`、`test/unit/regex-security.test.ts`、`test/unit/deploy.test.ts`、`test/unit/workers-template.test.ts`、`test/unit/decoy-host-deploy.test.ts`）。
