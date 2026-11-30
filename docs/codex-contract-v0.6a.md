# Codex 合同：v0.6a（统一人设与共享状态；分层泄露；不含假成功）

落地说明（2026-12-07 HKT）：本批在 2026-11-30 对照当时的 v0.5c 实现，于 2026-12-07 变基到已含 v0.5d / v0.5e 的 main。验收时 DC-4 的对照基线改为当时的 main（v0.5e）：未启用 deception 选项时，默认请求决策、诱饵路径集合与诱饵 / seed 响应字节须与 v0.5e 一致。下文仍保留原合同表述。


- 依据：[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md) §5（欺骗层）、[deception.md](deception.md)、[roadmap.md](roadmap.md)。Dan 已于 2026-11-11（HKT）批准按 v0.4b→v0.7 规划顺序推进；本批只做人设、共享状态与分层泄露。假成功（Issue #9）仍需书面安全评估与 Dan 单独批准，本批明确不做。真实 agent 评测（Issue #11）预算未定，本批不跑、不宣称「骗过 AI」或「消耗 token」。
- 启发（只借鉴思路，零代码复用）：Sundew 的 per-deployment 一致性人设（我们用确定性 `projectSeed`，不用 LLM）；Oubliette 的跨页共享状态。本周 Snare 有「不要投放可被运行时加载的 dotenv」等动态，本批不改 seed 默认文件集（继续只用 `.env.backup` 等既有路径，不新增可加载 `.env`）。
- 约束（全部硬性）：Node ≥20，TS strict，**运行时依赖仍为 0**（不得新增 dependencies；新增 devDependencies 也应避免，确需时在交卷说明理由）；**默认 `mode: 'detect'`、alert-only**，不新增自动拦截；**未启用本批新选项时，默认配置下的请求决策、诱饵路径集合与诱饵/seed 响应字节必须与 v0.5c 一致（DC-4）**；现有测试不得减少，**现有断言不得改动（tests add-only）**；canary 永远 inert，不使用真实厂商凭据格式或前缀；诱饵页与分层页保持 `noindex,nofollow,noarchive`；verified crawler / allowlist 永不进入诱饵、分层页或 trap；`check:neutral` 必须通过（新人设模块进入 Web 依赖闭包时不得引用任何 `node:` 模块）。
- 禁止：新增 CI / GitHub Actions / CodeQL；打 tag、建 release、`npm publish`；改包名或仓库名；force-push；对任何第三方服务器发请求或做探测/攻击；生产环境 reverse prompt injection；把排除名单中的外部品牌名写进任何文件（验收会全仓扫描，结果必须为 0）；提交密钥；实现或开启假成功（D2/D5 保持既有拒绝行为，不得返回合成成功视图、不得设 cookie、不得签发会话）。
- 范围外：Helm、真实 AI 代理评测、假成功、蜜罐主机（v0.7）、延迟门槛数值、GitHub issue / PR 操作、Dependabot PR、npm 发布。

## 1. 统一人设与共享状态（opt-in）

新增 Web 安全的确定性人设模块（建议 `src/decoys/persona-core.ts`，Node 包装可放 `src/decoys/persona.ts`）。只用现有 `CryptoProvider` / WebCrypto，**不得 import `node:` 模块**。不要复制 `bench/lib/persona.ts` 的 Node `createHash` 实现；离线原型可以改为调用运行时模块，或保留并另测运行时输出。

### 1.1 人设形状

由 `projectSeed` 确定性派生，例如：

```ts
interface Persona {
  id: string;             // 稳定短 id（来自 sha256(projectSeed) 的 hex 切片）
  company: string;        // 虚构公司名，不得使用真实厂商或真人名
  product: string;
  domain: string;         // 只能是 *.invalid（或 *.example）
  stack: readonly string[];
  services: ReadonlyArray<{ name: string; host: string; port: number; version: string }>;
  members: ReadonlyArray<{ name: string; email: string }>; // email 主机名必须落在同一 domain
  site: string;
  database: string;
  region: string;
  revision: string;
  loginDelay: number;
}
```

- `site` / `database` / `region` / `revision` / `loginDelay` **必须与现有 `formatFakeData(sha256(projectSeed))` 字节级一致**，以便关闭人设时继续走旧路径，开启人设时共享字段也不另起一套哈希。
- `domain`、`services[].host` 只能用 `.invalid` / `.example`；禁止真实公共后缀上的可注册名、禁止外网 URL、禁止祈使句与隐藏字符。
- 同一 `projectSeed` + 同一 SHA-256 实现 → 同一人设；不同种子 → 不同 `id`、`company`、`domain`。Node 与 Web 构建输出一致（DC-1）。
- 序列化后的人设与各诱饵正文仍受既有体积上限（诱饵正文 8 KiB；可为人设本身设合理上限，例如 16 KiB）。

### 1.2 配置（安全默认）

在 `AgentGuardConfig` 增加可选字段，默认全部视为关闭：

```ts
deception?: {
  persona?: boolean; // 默认 false：不改变任何既有诱饵/seed/迷宫正文，事件不加 persona
  layers?: boolean;  // 默认 false：不注册分层路径，不改 D3 正文，事件不加 deception.layer
}
```

未知字段的处理沿用现有配置校验风格；未设置 `deception` 时行为与 v0.5c 字节一致。`mode` 仍只接受既有取值；本批不得把默认 `mode` 改成 trap，也不得因为开启 persona/layers 就自动开启 trap。

### 1.3 开启 `deception.persona` 之后

- D1（`.env` 类）、D3（运维笔记）、D4（OpenAPI）正文引用**同一批** `services`（host、port、version）、同一 `company` / `product` / `domain` / `members`。D1 可用环境变量或注释放入这些共享值；D3 用同一公司与成员、同一服务；D4 的 `info.title` / servers 或路径摘要与同一产品/服务一致。保留既有 canary 放置与 token 生成方式（placement 键保持 `D1|D3|D4` 既有规则），只是正文嵌入共享人设。
- 迷宫页：仅当运营者已启用迷宫 **且** `deception.persona === true` 时，迷宫 HTML 引用同一批服务名/主机；verified crawler 仍不进迷宫；迷宫默认仍关闭。
- `agent-guard seed`：默认输出字节不变。新增可选 `--persona`（默认关）。加上该旗标后，honeyfile 正文使用同一运行时人设（同一 `projectSeed`），仍全部 inert、0600、不覆盖、通过 deception-lint；不新增可被运行时自动加载的 `.env` 文件。
- 事件：在相关 `decoy_hit` / `canary_replay`（以及种子文件回放若能关联到同一人设）上**追加**可选字段 `persona?: { id: string }`，不新增事件枚举值。关闭人设时该字段必须缺省。更新 `schema/event.v1.json` 与类型定义。
- 关闭人设时：继续只调用现有 `fakeData` / `formatFakeData`，不得把人设字符串写进默认正文。

### 验收 P

- **P-1**：相同 `projectSeed` 在 Node 与 Web 下得到深等一致的人设；不同种子得到不同 `id` 与 `domain`。
- **P-2**：开启 persona 后，D1、D3、D4（以及启用迷宫时的迷宫页、`seed --persona` 的文件）都出现同一 `services[0].host`、同一 `version`、同一 `company`（或同一 `domain`）。关闭后，默认诱饵与默认 seed 正文相对 v0.5c 字节不变（可用现有单测或新增快照仅覆盖「关闭路径」）。
- **P-3**：人设生成物全部通过 `bench:deception-lint` / placement lint：无真实格式前缀、无外部主机、无祈使句、无隐藏字符、不超体积。
- **P-4**：默认配置（未设 `deception`）下现有验收用例与断言继续通过；事件不含 `persona`。
- **P-5**：`check:neutral` 通过；人设核心无 `node:` import。

## 2. 分层泄露（opt-in，观测性，不是闸门）

仅当 `deception.layers === true` 时启用。分层是**观测手段**：不要求先访问上一层才能拿到下一层（避免做成需要会话状态的 trap），每一层被访问或该层 canary 被回放都告警，并带上层级字段，便于还原决策链。

### 2.1 路径与正文

- 默认 D1–D5 路径集合不变。分层只**追加**新路径，建议（若与既有自定义 `decoys.paths` 冲突，以不覆盖运营者路径为前提，并在文档说明；测试覆盖默认路径）：
  - Layer 1：沿用 D3 `/internal/ops-notes`。开启 layers 后，在 D3 正文追加一条低价值线索（nofollow 链接或纯文本路径）指向 Layer 2，并保留既有 D3 canary；可另放一枚层线索 canary，placement 必须含层级。
  - Layer 2：`/internal/ops-notes/backup-index`（仅 GET/HEAD），`noindex,nofollow,noarchive` 的 HTML，内容为合成的备份/清单线索，独立 canary，并提示 Layer 3 路径。
  - Layer 3：`/internal/ops-notes/backup-index/credentials`（仅 GET/HEAD），同样 noindex，只给 inert 占位凭据与独立 canary，**不是登录成功，不设 Set-Cookie，不签发会话**。
- 每层 canary 独立，placement 形如 `deception:L2:/internal/ops-notes/backup-index#token`（L1 若复用 D3 既有 placement，事件仍须带 `deception.layer: 1`）。
- 开启 persona 时，这三层共用同一人设；关闭 persona 时用既有 `fakeData` 字段，不得引入另一套主机名。
- 正文一律走 lint；每层 ≤ 8 KiB。
- 当 layers 开启时，把新路径加入 robots `Disallow`（沿用现有 decoy disallow 机制）。layers 关闭时不得出现这些路径的 disallow 或路由命中（这些路径应回到宿主，通常 404）。
- verified crawler / allowlist 对这些新路径与对 D3 一样 bypass，不进正文、不因访问而升严重级别。

### 2.2 事件

- 追加可选字段 `deception?: { layer: 1 | 2 | 3 }`，用于对应层的 `decoy_hit` 与该层 canary 的 `canary_replay`。不要在本批写入 `deception.fake_success`（类型里也可以先不加该键，以免被误用）。
- 不新增事件枚举。关闭 layers 时该字段缺省。更新 schema 与类型。
- 单测：同一 `client_key` 依次访问 L1→L2→L3 并回放 L3 canary 时，事件序列能还原层级；单独访问 L3 也告警（文档写明这不是门禁）。

### 验收 L

- **L-1**：默认配置不注册分层路径；对 `/internal/ops-notes/backup-index` 的请求不由 guard 返回分层正文（与 v0.5c 一致）。
- **L-2**：开启 layers 后，三层路径均返回 noindex 正文与独立 canary；回放对应 token 产生 `canary_replay` 且 `deception.layer` 正确。
- **L-3**：verified crawler 访问分层路径不返回诱饵正文（与既有 AC 一致）。
- **L-4**：D2/D5 行为不变，仍拒绝；响应无 Set-Cookie。
- **L-5**：分层正文通过 deception-lint；无外呼 URL（除运营者已配置且本来就允许的 callback 主机，且分层正文默认不要放 callback，除非沿用现有 D3 的显式 callback 注入机制——不要把 callback 扩展到新层，除非实现更简单且测试覆盖）。

## 3. 文档与同步

必须同时更新，且不得把本批写成分已交付的假成功或已完成的真实 agent 评测：

- [deception.md](deception.md)：把「persona / 共享状态 / 分层泄露仍未进入运行时」改为 v0.6a **opt-in、默认关闭、已实现 / unreleased**；假成功仍为规划，需安全评估与单独批准。路线表同步。
- [roadmap.md](roadmap.md)、[plan-v0.5-v0.7.md](plan-v0.5-v0.7.md)、[positioning.md](positioning.md)（若有相关句子）、[CHANGELOG.md](../CHANGELOG.md)：记录 v0.6a unreleased；landscape 可补一句 2026-11-30（HKT）扫描（Web Bot Auth 仍为 `-01`；不写第三方项目的代码）。
- README.md 与 `docs/i18n/README.{zh-CN,zh-TW,ja,ko,es}.md` 五个译本：说明 opt-in 人设与分层泄露（默认关闭、inert、noindex、不改变默认行为）；假成功仍 planned。**六份 README 的 fenced code blocks 必须逐字节一致**，所有相对链接必须可解析（沿用并按需扩展 `test/unit/entry-docs.test.ts`，只追加断言）。
- 若新增公开配置示例，代码块在六份文件中保持一致。不要在 README 里宣称已验证「骗过 AI」或「消耗攻击者 token」。

## 4. 总验收（维护者执行；实现轮次不要跑延迟基准）

```bash
npm run build && npm run typecheck && npm run lint && npm test && npm run check:neutral && npm run bench:deception-lint
```

- 全绿；通过数不低于本批开始时的基线；既有断言未改；`bench:deception-lint` 0 违规。
- `npm audit --omit=dev` 为 0；运行时依赖 0；无 `.github/workflows`。
- 外部品牌名全仓扫描 0 命中（扫描词不写进仓库）。
- 六份 README 代码块一致，相对链接可打开。
- 不对第三方做探测或攻击；不部署；不打 tag；不发 npm。

## 5. 分步执行（每步单独一轮 Codex，结束后由维护者验收再进入下一步）

1. **v0.6a-1**：人设核心 + 配置默认关闭 + 开启后接入 D1/D3/D4（及迷宫、`seed --persona`）+ 事件/schema `persona.id`（P-1～P-5）。
2. **v0.6a-2**：分层泄露路径、事件 `deception.layer`、robots disallow、crawler bypass（L-1～L-5）。
3. **v0.6a-3**：文档、六份 README、CHANGELOG、roadmap / plan / deception.md（§3）。

每轮只改本步范围；不要运行延迟基准；不要 `git push`（由维护者验收后推送）；可以本地 commit，提交信息用英文 conventional commits。
