# Deception：统一人设与分层观测（v0.6a，unreleased）

> 状态：2026-12-07（HKT），v0.6a persona、共享状态与分层泄露已实现 / unreleased，全部 opt-in、默认关闭。假成功（Issue #9）仍为规划、未交付，须书面安全评估与单独批准。真实 agent 评测（Issue #11）尚未运行、预算待定；没有证据声称已「骗过 AI」或「消耗攻击者 token」。
> 与 [exhaust.md](exhaust.md) 配合：本文记录合成数据的一致性与观测能力，可信度与成本效果仍需评测。

## 1. 为什么要做

现在的诱饵（D1–D5）能抓到"碰了就告警"的对象，但经验丰富的 agent 会因为内容过于粗糙（例如只有一行 token）而判断为蜜罐并绕开。可信度越高，对方越可能把假凭据带去回放，我们就越有机会拿到高置信度告警，并看清对方的后续动作。

## 2. 不可逾越的安全线

1. **永远是合成数据**：绝不含真实的用户、密钥、主机名、IP、业务数据。数据由 `projectSeed` 通过确定性算法生成。
2. **凭据永远 inert**：格式像真的，但不属于任何真实系统，签发方根本不存在。
   - 不使用任何云厂商或第三方服务的**真实有效格式前缀与校验位**（避免触发厂商自动吊销、被第三方扫描器误报、或碰巧匹配到真实账号）。
   - 假服务主机名只用 `.invalid`、`.example`、保留网段（RFC 5737 / 3849）；v0.4a 可显式配置运营者自托管的 callback URL，见 [trap-mode.md](trap-mode.md)。
3. **不能成为注入源**：内容是数据，不含给 agent 的祈使句、隐藏字符或外呼指令。除显式配置的自托管 callback URL 外不放外部 URL，迷宫 HTML 始终无外部 URL。沿用 MCP 诱饵的描述检查（`lintMcpDecoyDescription`）与 placement lint；可选 `allowedHosts` 只放行精确指定的 callback 主机。
4. **不主动连接第三方**：guard 永不 fetch callback baseUrl；不使用第三方 honeytoken 服务、不探测请求方。运营者配置的告警 adapters 是唯一出站通知例外，爬虫 DNS 身份验证沿用既有边界。
5. 默认仍是 **`mode: 'detect'`、alert-only**；v0.4a 的 opt-in trap 依照 [exhaust.md](exhaust.md) / [trap-mode.md](trap-mode.md) 的闸门与预算执行。v0.6a persona 与 layers 分别 opt-in、默认关闭，不自动开启 trap 或迷宫；未启用时默认请求决策、诱饵路径集合及诱饵 / seed 响应字节保持与 v0.5e 一致。假成功仍未实现，D2/D5 继续拒绝，不设 cookie、不签发会话。
6. **诱饵与分层页始终 `noindex,nofollow,noarchive`**；verified crawler / allowlist 永不进入诱饵、分层页或 trap，开启 persona / layers 也不改变豁免。

## 3. 真实度手段

| 手段 | 做法 | 目的 |
| --- | --- | --- |
| **统一人设（persona，v0.6a 已实现 / unreleased）** | `deception.persona: true` 由同一 `projectSeed` 确定性生成虚构公司、产品、保留域名与团队成员，供 D1 / D3 / D4 共用；默认关闭 | 跨页一致；真实 agent 识别效果未评测 |
| **共享状态（v0.6a 已实现 / unreleased）** | D1、OpenAPI、运维笔记、已启用的迷宫页与 `seed --persona` 引用同一批假服务、假端口、假版本号；seed 的 `--persona` 默认关闭，文件保持 inert、0600、不覆盖 | 合成元数据一致；不创建登录或会话状态 |
| **按技术栈给形** | `.env` 的变量名、日志格式、错误页风格、`Server` 头都与 demo 宿主声明的栈一致 | 让对方的栈推断指向我们设定的方向 |
| **有"故事"的内容** | 带时间线的运维笔记、过期的备份说明、半截 TODO、已吊销但仍留在文件里的旧 key | 更像真实工程遗留物 |
| **适度的不完美** | 少量拼写不一致、被注释掉的配置、过期的版本号 | 过于整齐反而像蜜罐 |
| **分层泄露（v0.6a 已实现 / unreleased）** | `deception.layers: true` 在 D3 追加下一层线索与 L2 / L3 路径，每层有独立 inert canary；默认关闭，可直接访问任何层，无须先访问上一层 | 仅观测决策链，不是闸门或访问控制 |
| **假"成功"反馈（规划中，未交付）** | 拟在假 canary 回放到诱饵登录或 API 时返回受限的合成只读视图 | 未来评测其效果；Issue #9 须书面安全评估与单独批准 |

> 「按技术栈给形」「有故事的内容」「适度的不完美」仍是设计方向，并非所有内容都已实现。假成功是后续规划：现在 D2/D5 始终拒绝。未来如获批准，必须只返回合成数据，不执行任何真实操作，不设 cookie，不签发可被其他接口接受的会话，并且 opt-in；不属于 v0.6a。

运营者可在 [layered-leaks.md](layered-leaks.md) 查看三层路径、路径冲突优先级、robots 与 crawler 豁免，以及 `persona.id` / `deception.layer` 事件字段。

## 4. 追踪

- 每个层级、每个页面、每个假凭据各带独立 canary，回放时可以还原对方的路径、顺序和时延。
- schema v1 已追加可选字段：相关 `decoy_hit` / `canary_replay` 的 `persona.id` 与 `deception.layer`（1 / 2 / 3），分别仅在对应选项启用时出现；不新增事件类型。`deception.fake_success` 未实现，不是当前字段。
- 可用同一 `client_key` 的层级事件序列观察访问与回放顺序；直接访问 L3 也告警。日志不能证明 agent 身份、恶意意图或它是否相信了合成数据，不做外联验证。

## 5. 验证

- **逼真度测试（规划，未运行）**：Issue #11 预算待定。拟用我们自己控制的若干 agent，在本地 demo 上让它们判断"这是真数据还是蜜罐"，记录判断准确率；假数据被误判为真实的比例 ≥ 50% 只是目标，不是结果。
- **安全测试**：对所有生成物做自动扫描，断言无真实格式前缀、无非保留主机（仅精确配置的自托管 callback 例外）、无祈使句、无隐藏字符，体积不超限。
- **回归**：真人和 verified crawler 不可见任何诱饵内容（沿用 AC-3、AC-17、AC-18）。

## 6. 路线

| 版本 | 内容 |
| --- | --- |
| v0.3b（原型已完成） | 离线 persona 生成器原型与安全扫描器；脚本化迷宫模拟不是真实 agent 逼真度或 token 评测 |
| v0.6a（已实现 / unreleased，opt-in、默认关闭） | persona 与共享状态接入 D1 / D3 / D4、已启用的迷宫和 `seed --persona`；分层泄露仅观测；追加可选 `persona.id` / `deception.layer`，默认行为与字节不变 |
| 后续（规划，未交付） | 假成功（Issue #9，opt-in），须书面安全评估与单独批准；真实 agent 评测（Issue #11）尚未运行、预算待定 |
