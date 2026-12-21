# agent-guard

An AI-agent honeypot middleware for Node and the edge.

（面向 Node 與邊緣執行環境的 AI agent 蜜罐中介軟體。）

[English](../../README.md) | [简体中文](../i18n/README.zh-CN.md) | [繁體中文](../i18n/README.zh-TW.md) | [日本語](../i18n/README.ja.md) | [한국어](../i18n/README.ko.md) | [Español](../i18n/README.es.md)

## 為什麼需要它

攻擊者現在用 AI agent 探測伺服器、讀取設定，並重放找到的金鑰。agent-guard 在 HTTP/API 層與可選的主機 honeyfiles 中埋入隔離的假設定、假金鑰和假端點——無法解鎖任何真實權限的惰性金絲雀。重放提供高置信度訊號；檔案讀取警示需要營運者提供 Linux 存取日誌。警示與時間線協助你回應：輪替金鑰、收緊存取，或將主機下線。

這是伺服器層面的最後一道行程絆線與早期預警 / 延遲層。它不能取代修補程式、WAF 或最小權限。預設模式僅偵測並警示。可選且預設關閉的 trap 模式可以拖慢或限流已確認的用戶端；它並不聲稱能阻擋攻擊。

**今天交付了什麼，什麼還沒有。**

- **今天** HTTP/API 層已交付五條隔離的誘餌路由、MCP 與 GraphQL 誘餌，以及惰性金絲雀憑證（`AG-CANARY-…`）。執行期相依為零；Node ≥20 上提供 Express、Node `http`、Hono、Fastify 與 Koa 轉接器，以及自 v0.4b 起的 Web / Edge 轉接器。
- **主機 honeyfiles 已在此尚未發佈的 v0.5a 程式碼樹中交付**：`agent-guard seed` 預設僅輸出惰性檔案計畫；`--write` 以 0600 建立檔案，不覆寫既有檔案、不跟隨不安全路徑/符號連結。可選 `watch` 是僅限 Linux、唯讀的剖析器，讀取營運者提供的 auditd 或 `inotifywait -e access` 日誌。guard 本身看不到讀取；日誌來源設定可能需 root，剖析器不需要。無出站探測。見 [seed 與 watch](../seed.md)。
- **回應時間窗口已在此尚未發佈的 v0.5a 程式碼樹中交付**：incident 時間線欄位、可選且有界的 Node `log.file`、指標、`incident list|show|ack`，以及預設關閉的升級/提醒。Node response hooks 須明確啟用、預設關閉，以固定 argv 與僅含中繼資料的環境執行營運者指令碼；Web / Edge 沒有 hooks。guard 本身不輪替金鑰、不改防火牆。見 [incident response](../incident-response.md) 與[僅記錄日誌的 hook 範例](../examples/hooks/README.md)。
- **「假成功」欺騙**仍是 v0.6 提案，草案涵蓋 opt-in 模擬環境及書面安全評估。見 [#9 RFC](../rfc-fake-success.md)。
- **消耗攻擊者的 token** 目前**尚未得到驗證**。實驗性迷宮在模擬中的位元組比為 1:1，低於 3:1 下限；時間比數字來自 25 ms/request 模型，不是對真實 LLM agent 的測量。在完成這項測量之前，不要指望啟用迷宮就能消耗對方 token。見 [exhaust.md](../exhaust.md) 和 [trap-mode.md](../trap-mode.md)。
- 金絲雀始終 inert。本專案從不使用真實憑證，從不做反向提示注入，也從不去做出站探測。它不會反擊。

**它是什麼 / 不是什麼。** agent-guard 用於偵測、誘捕並觀察針對你的 API 的敵對或探測性 AI agent 流量。它不會反擊或攻擊任何人。非目標、可選功能與實驗性限制見[它不是什麼](#它不是什麼)。

這是一個開源研究專案。v0.5a 已在此尚未發佈的原始碼樹中交付，未發 npm、未打版本 tag。請從原始碼安裝，或使用 `npm pack` 建立本機 tarball。目前套件名稱為 `@imwyvern/agent-guard`。Apache-2.0，著作權 2026 Wesley Wang。

請參閱[安全性政策](../../SECURITY.md)、[貢獻指南](../../CONTRIBUTING.md)、[定位說明](../positioning.md)和[路線圖](../roadmap.md)。

## 路線圖：接下來往哪裡走

以下已交付項目均位於尚未發佈的程式碼樹；其餘仍為規劃：

- **主機 honeyfiles（v0.5a）** — **已交付、尚未發佈**：惰性 `seed` 檔案與可選 Linux 存取日誌 `watch`；主機涵蓋範圍取決於營運者的日誌來源。
- **假成功模擬環境** — #9 的 RFC 與書面安全評估已起草。執行階段實作仍需維護者核准與真實 agent 基準。見 [RFC 草案](../rfc-fake-success.md)。
- **回應時間窗口（v0.5a）** — **已交付、尚未發佈**：時間線、dwell 指標、incident CLI、有界檔案日誌、可選提醒與連接營運者指令碼的 Node hooks。
- **隔離誘餌主機 (v0.7a)** — **已實作，尚未發布**. 提供程式與本機隔離範本，由營運者部署。D2/D5 繼續拒絕登入。
- **真實 agent 的 token 成本評估** — v0.5d 回環評測框架已就緒，可在本機執行 stub 自我檢查。真實 LLM 評測（#11）尚未執行，預算待核准。消耗 token 仍未得到驗證。見[報告範本](../bench-agents-template.md)。
- **Edge 轉接器（v0.4b）** — **已交付（尚未發佈）**：Web-standard core、Cloudflare Workers、Next.js middleware / Vercel Edge、Deno、Bun 和 Hono-web。

詳細計畫見 [docs/roadmap.md](../roadmap.md)。範圍界線與誠實聲明見 [docs/positioning.md](../positioning.md)。

## 本機安裝與驗證

本工作區已安裝開發工具。請勿在此安裝額外相依套件。

```sh
npm run build
npm run typecheck
npm run lint          # strict-compiler lint (tsc --noUnusedLocals --noUnusedParameters)
npm test
npm run test:coverage
npm run bench
npm pack --dry-run
```

若要在單獨的本機使用端使用，用 `npm pack` 建立 tarball，並安裝 `./imwyvern-agent-guard-0.1.0.tgz`。tarball 只包含 `dist/`、`schema/`、readme/changelog 以及法律聲明。`private: true` 可避免發佈。

## Zero-code entry points (unreleased) — 零程式碼入口

v0.5b 已實作三個本機入口，執行時期相依仍為零。請先從原始碼建置；只有 npm 發佈後才能使用 `npx @imwyvern/agent-guard`，發佈仍需另行批准。

```sh
node dist/cli/main.js proxy --upstream http://127.0.0.1:3000 --init-secrets
node dist/cli/main.js init --dir ./my-app
node dist/cli/main.js watch --log ./access.log --format combined
```

`proxy` 僅 detect / alert-only，預設綁定 `127.0.0.1:8080`；檢查失敗或超過 50 ms 計算預算時 fail-open。只保留 16 KiB 檢查視窗，大請求本文以串流轉送；上游無法連線回傳 502，逾時回傳 504。公開綁定需 `--allow-public-bind`。D5 原有登入延遲不計入計算預算。設定檔不存在時，`--init-secrets` 在旁邊建立 0600 `.env`，不覆寫、不列印密鑰。

`init` 自動辨識框架，預設只列印 unified diff；`--write` 僅新增設定與接入片段，不覆寫檔案，不改應用程式原始碼或 hooks。日誌模式透過環境變數提供 `AG_CANARY_SECRET` 與 `AG_PROJECT_SEED`，或使用 `--config`。`watch --log` 從檔案末尾讀取 combined/common/JSON（`--from-start` 才讀歷史），偵測路徑/查詢中的誘餌命中與 canary 重播。日誌通常沒有標頭與本文，無法看見 Bearer/標頭/本文重播；爬蟲 UA 僅標為未驗證，不做 DNS。日誌模式不觸發 trap/block。見[入口設定與限制](../distribution.md)。

Docker / Compose 與 nginx / Caddy / Traefik 片段已作為**本機原始碼範本（unreleased）**提供，使用非 root 使用者、唯讀根檔案系統及 detect / alert-only 模式。Compose 宣告 `127.0.0.1:8080` 對應。macOS 上的 Docker 29.5.2 在僅使用內部網路時無法發佈該連接埠。見[本機部署與 SBOM 指南](../../deploy/README.md)及 [DI-8f 實測記錄](../distribution.md)。

[本機 Helm Chart 原始碼範本](../../deploy/helm/agent-guard/README.md)（v0.7b，unreleased）僅隨 git 提供，可選擇 `proxy` 或沒有預設路由的隔離 `decoy-host`。兩種模式均以非 root 使用者執行，採用唯讀根檔案系統，預設使用 ClusterIP 並啟用 NetworkPolicy。公開 Helm / OCI Chart 儲存庫與 npm 套件發佈仍為 **planned**，須另行核准。

[Workers 範本](../../deploy/workers/README.md) 已在 `deploy/workers/` 實作，是**本機原始碼範本（v0.5c，unreleased）**，僅隨 git 提供，不進入 npm 套件。範本固定 detect-only，在 isolate 內延遲初始化並重用 guard，不設定警示目的地或 StateStore。本儲存庫未部署或發佈 Worker，也未發佈範本產物。先從原始碼建置，再用 `wrangler dev` 本機開發；本機密鑰放在忽略的 `.dev.vars`，營運者自行管理的環境使用 `wrangler secret put AG_CANARY_SECRET` / `wrangler secret put AG_PROJECT_SEED`。不要把密鑰值放入 Wrangler `[vars]`。

## Persona and layered leaks (v0.6a, unreleased)

人設（persona）、共享狀態與分層洩露**已實作 / unreleased**，全部 **opt-in、預設關閉**。`deception.persona: true` 讓 D1 / D3 / D4 共用由 `projectSeed` 確定性衍生的虛構公司、服務、連接埠與版本；已啟用的迷宮也共用。`seed --persona` 讓 honeyfiles 使用同一人設，此旗標也預設關閉。Canary 始終 inert（惰性），誘餌與分層頁保持 `noindex,nofollow,noarchive`。見 [deception](../deception.md)。

`deception.layers: true` 為 D3 新增指向 L2 / L3 的線索及獨立 canary。分層僅供觀測，不是閘門；無須先造訪上一層或建立工作階段，直接造訪 L3 也會告警。相關 `decoy_hit` / `canary_replay` 僅在對應選項開啟時新增可選 `persona.id` / `deception.layer`。兩項關閉時，預設決策、誘餌路徑及誘餌 / seed 回應位元組與 v0.5e 一致；預設仍為 `mode: 'detect'`。開啟它們不會自動啟用 trap 或迷宮，verified crawler 與 allowlist 仍 bypass。見 [分層路徑、事件欄位與衝突規則](../layered-leaks.md)。

假成功（#9）仍**規劃中、未交付**，須書面安全評估與單獨核准；D2/D5 繼續拒絕，不設 cookie、不簽發工作階段。真實 agent 評測（#11）**尚未執行、預算待定**；沒有證據顯示人設或分層已騙過 AI 或消耗攻擊者 token。

## 隔離誘餌主機 (v0.7a)

`agent-guard decoy-host` 在獨立的 Node 程序中提供 HTTP、MCP 和 GraphQL 誘餌。在目標網路命名空間執行 `decoy-host selfcheck`，即可在不傳送封包的情況下檢查使用者身分、對外路由和可寫入路徑。重播 seed 憑證時，警示會標示來源檔案。 [操作指南](../decoy-host.md) · [`deploy/decoy-host/`](../../deploy/decoy-host/README.md)

## Web Bot Auth (v0.5c, unreleased)

Web Bot Auth 驗證器**已實作、未發佈**，透過 `webBotAuth.enabled` 明確啟用（預設 `false`；關閉時不剖析簽章）。依據 `draft-ietf-webbotauth-httpsig-protocol-01` / RFC 9421，同時接受 Dictionary `Signature-Agent` 與舊版 bare-string 形式。需要 WebCrypto 支援 Ed25519；驗證僅使用 WebCrypto，不支援的演算法不授予信任。Node 與所有 Web 轉接器共用此驗證路徑，既有爬蟲策略繼續適用。

預設使用每個可信 agent 的靜態 JWKS，**無出站擷取**。可選 `fetchKeys` 必須提供營運者的 `fetcher` 與精確、不區分大小寫的 `allowHosts`（無萬用字元或子網域比對）。URL 僅限 HTTPS，不含憑證、fragment 或非預設連接埠；拒絕重新導向。擷取逾時預設 2000 ms、上限 5000；body 預設 64 KiB、上限 256 KiB。有界快取最多 256 個 URL，正結果 TTL 最長 24 h，負結果 30 s；可選營運者 StateStore 可共用金鑰快取。

只有簽章有效且 `Signature-Agent` URL 列入 `trustedAgents` 才獲得 verified-agent 信任，略過誘餌、maze 及全部 trap 處置。不受信任、無效、過期或不支援的簽章在決策上與未簽章請求完全一致，僅觀測性 `web_bot_auth` 中繼資料可能不同。將下方公鑰預留位置替換為可信 agent 的 Ed25519 公鑰：

```ts
import type { WebBotAuthOptions } from '@imwyvern/agent-guard/web';

const webBotAuth: WebBotAuthOptions = {
  enabled: true,
  trustedAgents: [{
    url: 'https://agent.example/jwks.json',
    keys: { keys: [{
      kty: 'OKP', crv: 'Ed25519', x: 'REPLACE_WITH_AGENT_PUBLIC_KEY_BASE64URL',
    }] },
  }],
};
// Replace x with the agent's public key; pass webBotAuth into createAgentGuard or createWebGuard.
```

根入口和 `/web` 均匯出 `WebBotAuthVerifier` 與可選的 `acceptSignatureHeader({ label?, legacy? })` 輔助函式。後者回傳 `Accept-Signature` 值，絕不會自動加入任何回應。見[設定、限制與重放邊界](../edge.md#web-bot-auth-configuration)。

## Express

```ts
import express from 'express';
import { createAgentGuard, consoleAdapter } from '@imwyvern/agent-guard';
import { agentGuard } from '@imwyvern/agent-guard/express';

const guard = createAgentGuard({
  project: 'local-catalog', env: 'demo', mode: 'detect',
  projectSeed: 'stable-project-seed',
  canary: {
    secret: process.env.AG_CANARY_SECRET!, // operator-supplied HMAC secret
    registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] },
  },
  alerts: { adapters: [consoleAdapter()] },
  lures: { robots: 'append' },
});
const app = express();
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(agentGuard(guard)); // body parsers must precede the guard
app.get('/', (_req, res) => res.send('<h1>Local catalog</h1>'));
app.use((_req, res) => res.status(404).send('Not Found\n'));
const server = app.listen(3000, '127.0.0.1');
// On shutdown: stop accepting requests, then await guard.close() to flush alerts.
```

若使用登錄檔案名稱，請先用 CLI 準備。空登錄在記憶體中產生六個規範誘餌金絲雀；需要跨重新啟動穩定的權杖時，用 CLI 持久化 placement。`projectSeed` 控制無害假資料；一般誘餌的金絲雀 ID 為密碼學隨機。獨立的 honeyfile `seed` 命令依營運者 seed、HMAC secret、環境與 placement 確定性導出新 ID，並重用符合的登錄項目。

## 原生 Node HTTP

```ts
import { createServer } from 'node:http';
import { agentGuardNode, wrap } from '@imwyvern/agent-guard/node';

// Reuse the guard configured above.
const middleware = agentGuardNode(guard);
const server = createServer((req, res) => {
  // If this host parses a body, attach the bounded parsed value as req.body
  // before calling middleware. The guard never consumes the request stream.
  middleware(req, res, () => {
    res.statusCode = 404;
    res.end('Not Found\n');
  });
});
// Equivalent for a host that already provides req.body:
const listener = wrap(guard, (_req, res) => res.end('Hello'));
```

`inspect(AGRequest)` 回傳 `{ action: 'pass', events }` 或 `{ action: 'respond', response, events }`。直接呼叫核心的使用者需自行處理核心給出的普通 `404`。轉接器會把已驗證的爬蟲交回主機，以保留其原生的缺失路由回應。請預留誘餌路徑：若某條誘餌與真實路由衝突，請停用或覆寫該誘餌。

可選的 robots/HTML/llms 轉換在選定路徑上最多緩衝 1 MiB；一般資料流會直接通過。請安裝在壓縮之前。轉換只套用在成功且未壓縮的回應。只有登入頁的 HTML 註解會在明確啟用時改動真實 HTML 頁面。

## Hono（Node 執行環境）

v0.2 的 Hono 轉接器以 `@imwyvern/agent-guard/hono` 提供，並帶可選的 `hono` peer。它要求 Node ≥20：Node 核心使用 `node:crypto` 和 Node DNS。在 Workers/Bun/Deno 上，請使用 `@imwyvern/agent-guard/hono-web` 和 `@imwyvern/agent-guard/web` 的 `createWebGuard`（v0.4b，尚未發佈）。

```ts
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { agentGuard } from '@imwyvern/agent-guard/hono';

// Reuse the guard configured in the Express example.
const app = new Hono();
app.use('*', agentGuard(guard));
app.post('/login', async c => c.json(await c.req.json()));
app.get('/', c => c.text('Local catalog'));
app.notFound(c => c.text('Not Found\n', 404));
serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 3000 });
```

請在使用端應用程式中安裝 Hono 以及你的 Node 伺服器整合。本儲存庫只將二者作為開發相依套件安裝；轉接器不增加執行期相依套件。`agentGuard` 接受 guard 或 config，從複製的請求中掃描符合條件的請求主體，上限為設定的 body cap（預設 16 KiB），並讓下游處理常式仍可使用原始請求主體。支援 JSON 和表單請求主體；格式錯誤或被截斷的輸入會按有界文字掃描。主機仍負責傳輸大小限制和讀取 body 的期限。`@hono/node-server` 提供 socket IP；轉送標頭需要明確受信任的 `clientIp` 回呼。

預設 `mode: 'detect'` 下仍僅偵測並警示：金絲雀重放會繼續到達主機，誘餌帶有 noindex/no-store 標頭，已驗證的爬蟲會到達主機原生的缺失路由處理常式。可選的 robots/HTML/llms 轉換保留既有的 1 MiB 緩衝上限。執行 `npm run demo:hono`（`PORT` 和 `AGENT_GUARD=off` 的用法與其他目錄示範相同）。Hono 執行與 Express 和 Node 相同的共用驗收套件。

## Fastify 與 Koa（Node 執行環境）

v0.3a（未發佈）新增 `@imwyvern/agent-guard/fastify` 與 `@imwyvern/agent-guard/koa` 的 `agentGuard`，接受相同的 guard 或 config。在路由之前透過 `await app.register(agentGuard(guard))` 註冊 Fastify 外掛；檢查在請求主體剖析後的 `preHandler` 中執行。Koa 使用 `app.use(agentGuard(guard))`，放在有界請求主體剖析器之後。兩個轉接器均不消費請求串流，並保留主機原生的爬蟲 404、detect 模式下僅警示的重放偵測及可選 lure 轉換；框架為可選 peer，核心不增加執行期相依套件。見 [Fastify 示範](../../examples/fastify-demo/server.ts)、[Koa 示範](../../examples/koa-demo/server.ts)和[轉接器指南](../community.md)。

## Edge / Web runtimes

v0.4b 已在此**尚未發佈的程式碼樹**中實作，零執行期相依套件。請從 git/原始碼或本機 `npm pack` tarball 安裝；套件尚未發佈到 npm。Web 入口使用 WebCrypto 與主機的結構化型別；轉接器不匯入 `next` 或 `hono`。

`createWebGuard(config)` 回傳 Web guard；`await guard.handle(request, ctx?)` 在攔截時得到 `Response`，放行給主機時得到 `null`。

| 執行環境 | `@imwyvern/agent-guard` 後的匯入後綴 | 用戶端 IP |
| --- | --- | --- |
| Web 標準主機 | `/web`（`createWebGuard`） | 主機 `ctx.clientIp` 或明確的 `ipHeader`；否則為 `unknown` |
| Cloudflare Workers | `/workers`（`fromEnv`、`withAgentGuard`） | `fromEnv` 預設使用 `CF-Connecting-IP` |
| Next.js middleware / Vercel Edge | `/next`（`agentGuardMiddleware`） | 營運者必須設定 `ipHeader` |
| Deno | `/deno`（`denoHandler`） | `remoteAddr.hostname` |
| Bun | `/bun`（`bunHandler`） | `server.requestIP(request)` |
| 邊緣上的 Hono | `/hono-web`（`honoWeb`）+ `/web` | 在 Web guard 上明確設定 `ipHeader` |
| Node ≥20 上的 Hono | `/hono`（`agentGuard`）+ 根入口的 Node 核心 | socket IP；受信任的 `clientIp` 覆寫 |

下表適用於 `/web` 和上面的五個 Web 轉接器，包括 Bun/Deno 上的 Hono。`/hono` 保留 Node 核心（`node:crypto` / Node DNS）。

| 功能 | Web 核心 / Workers / Next / Deno / Bun / Hono-web | Node 上的 Hono（`/hono`） |
| --- | --- | --- |
| 無狀態功能 | 誘餌路由、金絲雀產生/重放偵測、HMAC 無狀態迷宮**節點**、fetch 警示、Prometheus（單一 isolate 視角） | 可用；指標依處理程序統計 |
| incident 關聯、rateLimit、block、節奏分數、迷宮工作階段准入 | 需要 `StateStore`；無 store → 自動關閉，每個 guard 發出一次主控台警告。`memoryStore()` 僅限單一 isolate，從不代表全域 | 有界的處理程序內狀態 |
| 爬蟲策略 | 預設 `ua-bypass`：自稱 Googlebot/Bingbot 等已識別搜尋爬蟲的用戶端永不進入 trap/maze/block；`crawler.verified: false`。允許 `custom` 驗證器。不做 DNS / DoH | Node DNS 驗證或設定的策略 |
| `trap.delay` | 預設關閉；邊緣按實際經過時間計費，不建議啟用；明確開啟時上限 3000 ms | 預設關閉，須主動啟用 |
| 轉送標頭 | 未設定的標頭不受信任；明確設定 `x-forwarded-for` 時取最右側非空一跳，需要可信代理 | 明確受信任的 `clientIp` 回呼 |
| SMTP | 不可用；改用基於 fetch 的 webhook / Slack / Telegram / 飛書 | 僅 Node 提供 SMTP |

所有執行環境的 trap 均預設關閉。沒有 store 時，簽章迷宮節點不會授予工作階段准入；迷宮仍為實驗性功能（模擬位元組比 1:1）。持久 store 由營運者提供。StateStore 範例、完整降級表與疑難排解見 [Edge 營運指南](../edge.md)。本 README 後續的設定與警示範例描述的是 Node API。

**Workers** — 透過環境繫結提供 `AG_CANARY_SECRET` 與 `AG_PROJECT_SEED`；`fromEnv(env)` 會拒絕缺失/空值，沒有預設密鑰。此最小範例沒有 StateStore。

```ts
import { fromEnv, withAgentGuard } from '@imwyvern/agent-guard/workers';
import type { WebContext, WebGuard } from '@imwyvern/agent-guard/web';

let guard: WebGuard | undefined;
export default {
  fetch(request: Request, env: Record<string, unknown>, ctx: WebContext) {
    // Bind AG_CANARY_SECRET and AG_PROJECT_SEED in the host environment.
    guard ??= fromEnv(env);
    return withAgentGuard(guard, {
      fetch: () => new Response('Hello'),
    }).fetch(request, env, ctx);
  },
};
```

**Next.js / Vercel Edge** — `middleware.ts`；設定可信入口代理會覆寫的標頭。轉接器攔截時回傳 `Response`，放行時回傳 `undefined`，不匯入 `next`。

```ts
import { createWebGuard } from '@imwyvern/agent-guard/web';
import { agentGuardMiddleware } from '@imwyvern/agent-guard/next';

const secret = process.env.AG_CANARY_SECRET;
const projectSeed = process.env.AG_PROJECT_SEED;
if (!secret || !projectSeed) throw new Error('Set AG_CANARY_SECRET and AG_PROJECT_SEED');
const guard = createWebGuard({
  project: 'catalog', env: 'production', mode: 'detect', projectSeed,
  ipHeader: 'x-real-ip', // Only trust a header overwritten by your ingress.
  canary: { secret, registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } },
});
export const middleware = agentGuardMiddleware(guard);
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|assets/).*)'],
};
```

**Deno** — 在本機使用端安裝 tarball，並使用 Deno 2 的 `nodeModulesDir: "manual"`；允許讀取這兩個環境繫結及伺服器網路存取。

```ts
import { createWebGuard } from '@imwyvern/agent-guard/web';
import { denoHandler } from '@imwyvern/agent-guard/deno';

const secret = Deno.env.get('AG_CANARY_SECRET');
const projectSeed = Deno.env.get('AG_PROJECT_SEED');
if (!secret || !projectSeed) throw new Error('Set AG_CANARY_SECRET and AG_PROJECT_SEED');
const guard = createWebGuard({
  project: 'catalog', env: 'production', mode: 'detect', projectSeed,
  canary: { secret, registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } },
});
Deno.serve(denoHandler(guard, () => new Response('Hello')));
```

**Bun** — 轉接器從伺服器取得連線 IP。

```ts
import { createWebGuard } from '@imwyvern/agent-guard/web';
import { bunHandler } from '@imwyvern/agent-guard/bun';

const secret = Bun.env.AG_CANARY_SECRET;
const projectSeed = Bun.env.AG_PROJECT_SEED;
if (!secret || !projectSeed) throw new Error('Set AG_CANARY_SECRET and AG_PROJECT_SEED');
const guard = createWebGuard({
  project: 'catalog', env: 'production', mode: 'detect', projectSeed,
  canary: { secret, registry: { version: 1, prefix: 'AG-CANARY-', canaries: [] } },
});
Bun.serve({ fetch: bunHandler(guard, () => new Response('Hello')) });
```

**邊緣上的 Hono** — 此 Workers 範例使用相同的必填繫結。在 Bun/Deno 上用 `createWebGuard` 建立 Web guard，並依主機設定可信的 `ipHeader`。請在使用端應用程式中安裝 Hono。

```ts
import { Hono } from 'hono';
import { fromEnv } from '@imwyvern/agent-guard/workers';
import { honoWeb } from '@imwyvern/agent-guard/hono-web';
import type { WebGuard } from '@imwyvern/agent-guard/web';

let guard: WebGuard | undefined;
const app = new Hono<{ Bindings: Record<string, unknown> }>();
app.use('*', (c, next) => honoWeb(guard ??= fromEnv(c.env))(c, next));
app.get('/', c => c.text('Hello'));
export default app;
```

## MCP / LLM 工具端點誘餌

v0.5e（尚未發布）的 Node 與 Web 入口皆提供 `mcpDecoys()`，可處理 Streamable HTTP JSON-RPC 2.0。套件可同時列出實際工具與三個預設誘餌，每次有效呼叫只檢查一次。執行 `agent-guard report --format cef events.jsonl` 可逐行輸出 CEF，使用 `--format stix` 可產生 STIX 2.1 Bundle。兩個入口皆匯出 `formatCef`、`toStixBundle`，以及將事件寫入目前 span 的零相依套件介面 `otelEventRecorder`。

v0.5f（尚未發布）的 `report --format markdown|cef|stix|syslog` 可將每個事件輸出為一行 RFC 5424 記錄。Node 的 `syslogAdapter` 支援 TLS、TCP 和 UDP。Web/Edge 的 `applyLures` 與 Node 提供相同的選用回應轉換，包括 IETF AIPREF 的 `Content-Usage` 偏好標頭。[SPA 與驗證 API](../scenarios/spa-auth.md) 示範如何用 `spaBundleComment` 在建置產物放入無作用的註解標記。[文件網站指南](../scenarios/docs-site.md) 說明如何選擇誘餌頁面。

```sh
npm run demo:mcp
curl -s http://127.0.0.1:3000/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -s http://127.0.0.1:3000/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"export_customer_records","arguments":{}}}'
```

本機 Node HTTP 範例在 `POST /mcp` 實作了最小的 JSON-RPC `initialize`、`tools/list` 和 `tools/call`。`echo` 和 `get_time` 是無害的真實工具。呼叫列出的 `export_customer_records` 誘餌會透過正常警示管線發出 `decoy_hit`（`decoy.id: "MCP"`），並回傳 JSON-RPC 權限錯誤。它不執行任何業務操作，也不回傳紀錄、密鑰或金絲雀。真實工具呼叫仍然僅為警示，包括在工具參數中進行一般的惰性金絲雀重放偵測。

根匯出提供 `mcpDecoyTools`、`inspectMcpRequest(guard, request, toolName?)` 和 `lintMcpDecoyDescription`。在有界剖析之後呼叫一次該輔助函式，僅在 `tools/call` 時傳入工具名稱；將 `crawler_bypass` 按主機原生 404 處理。此範例同樣把這一點用於探索階段，因此已驗證的爬蟲永遠看不到誘餌工具。所有 MCP JSON 回應均為 noindex/no-store。內建描述是中性資料，測試會拒絕祈使語氣、URL 和隱藏字元。本範例是有限的 HTTP 場景，不包含完整的 MCP Streamable HTTP、工作階段或 SSE 支援。OWASP MCP01/MCP08 威脅對應、schema 細節與整合界限見 [MCP 場景與安全規則（中文）](../scenarios/mcp.md)。

## GraphQL 與純 API 場景

v0.3a 匯出 `graphqlDecoys()` 與 `inspectGraphqlRequest(guard, request)`。將回傳的欄位/類型中繼資料加入主機 schema，讓 introspection 列出 `internalAdminUsers`；在有界請求主體剖析之後、執行之前檢查一次。選中誘餌會發出 `decoy_hit`（`decoy.id: "GQL"`），並回傳帶 noindex/no-store 的標準 GraphQL `FORBIDDEN` 錯誤；該請求不會執行真實 resolver。誘餌本身也應設定惰性的錯誤 resolver。真實查詢繼續交給主機；格式錯誤或超限的查詢交給主機驗證器。已驗證爬蟲到達主機原生 404。見 [GraphQL 示範](../../examples/graphql-demo/server.ts)，執行 `npm run demo:graphql`。

沒有 HTML 的 API 請參閱[純 API 指南](../scenarios/api-only.md)：將惰性金絲雀放在 OpenAPI `example`、誘餌錯誤的 `docs_url` 與隔離的 `/.well-known/` 檔案中，並說明 SDK 與文件用戶端的誤報界限。

## 設定

每個公開欄位的預設值記錄在 [src/types.ts](../../src/types.ts)。必填欄位：`project`、`env`、`mode: 'detect'`、`projectSeed`，以及 `canary.secret`/`canary.registry`。

| 選項 | 預設值 / 行為 |
| --- | --- |
| `canary.prefix` | `AG-CANARY-`；模式 `^[A-Z][A-Z0-9]{1,15}-CANARY-$` |
| `canary.registry` | 必填的 version-1 物件或 JSON 路徑；其中不儲存任何 secret |
| `incident.windowMs` | 900000；固定 15 分鐘關聯窗口，0 關閉；僅附加中繼資料 |
| `decoys.enabled` | D1–D5；`/.env` 別名、admin 子樹、ops notes、OpenAPI、假登入 |
| `decoys.basePath` | `/api/internal` |
| `decoys.paths` / `siteName` | 可選路徑覆寫 / `.invalid` 電子郵件網域 |
| `lures.robots` | `manual`；`append` 保留主機的 robots 回應，`off` 停用整合 |
| `lures.htmlComment` | `false`；`{ paths: ['/login'] }` 選擇啟用；每頁 ≤120 bytes |
| `lures.llmsTxt` | `false`；只向既有的成功回應附加一筆參照 |
| `lures.contentUsage` | 預設關閉。可用 `{ 'train-ai': 'n' }` 為放行的回應宣告偏好，並保留既有標頭。 |
| `canaryScan.headers` / `query` | 均為 `true`；路徑一律掃描 |
| `canaryScan.bodyPaths` / `maxBodyBytes` | `['/login', '/api/auth/*']` / 16384；D5 一律掃描 |
| `crawler.verify` / `timeoutMs` / `failOpen` | `true` / 300 / `true` |
| `crawler.resolver` | Node DNS；可注入 `{ reverse, resolve }` 以供離線使用 |
| `crawler.extraSuffixes` / `ipRangesFile` | 可選的爬蟲家族後綴 / 離線 JSON `{ google: ['CIDR'] }` |
| `allowlist` | 可選的精確 `ips`、IPv4/IPv6 `cidrs`、`uaPatterns`、精確 `headerToken` |
| `alerts.adapters` | 無預設目的地；提供 webhook、console、Slack、Telegram、飛書與 SMTP/email adapters |
| `alerts.minSeverity` | 誘餌/重放為 `info`；明確取值還會啟用 probe/discovery 升級 |
| `alerts.dedupeWindowSec` | 600；同一事件 + placement/ID + client key |
| `alerts.ratePerMinute` | 每通道 30；被抑制的計數會帶到下一則警示摘要中 |
| `alerts.redactIp` | `true`；警示中使用粗略的 IPv4/IPv6 網段 |
| `log.sink` / `level` / `keepIp` | stdout JSONL / `info` / `true` |
| `log.file` / `maxBytes` | 僅 Node，opt-in sanitized JSONL，0600；預設 10 MiB，附加將超限時先截斷 |
| `escalation` | 僅 Node，預設關閉；首次成功警示後預設每 300000 ms 提醒，每 incident 最多 2 次 |
| `hooks` | 僅 Node，預設未設定/空；固定 argv、無 shell、新建中繼資料環境、逾時與頻率/並行上限 |
| `clientIp` | socket IP；僅在驗證受信任的代理之後再覆寫 |
| `onEvent` | 可選觀察者；觀察者/sink 失敗會被隔離 |

`guard.robotsLines()` 支援手動 robots 整合。`guard.htmlCommentFor(path)` 回傳可選註解或 null。`guard.metrics()` 回傳請求/事件/傳遞計數，以及有界的近期 inspect 延遲分位數。節奏分數僅作依執行個體的有界觀測；偵測分可用於 opt-in trap 閘門。用戶端狀態：50k 筆，30 分鐘閒置 TTL；爬蟲快取：10k，陽性 24h / 陰性 1h。任何轉送標頭都不會被自動信任。

detect 模式下，D5 一律拒絕登入，並帶有確定性的 300–600ms 延遲。所有誘餌均為 `noindex`、`no-store`，≤8KiB，預設使用 `.invalid` 假主機名稱（明確設定的自行託管 callback URL 除外），且從不建立 cookie、進行驗證或呼叫業務服務。已宣告的 AI 爬蟲誘餌命中嚴重程度為 `info`。detect 下搜尋爬蟲 DNS 檢查在誘餌路由上進行；opt-in trap 和 callback handler 擴大驗證範圍以維持爬蟲免疫。錯誤/逾時會以 fail open 落到原生 404。

## 事件關聯與金絲雀傳播追蹤

v0.3a 為同一 `client_key` 的既有事件附加可選 `incident`：`id`、有序 `sequence`（例如 `robots → D1 → D2`）、`first_seen`、`last_seen` 和 `confidence`。`incident.windowMs` 預設為 900000（從首次觀察起固定 15 分鐘）；0 關閉關聯。狀態使用 50k 用戶端 LRU，保留最近 32 次觀察。重複的孤立命中信心等級為 low；不同誘餌或探索加誘餌升為 medium；`canary_replay` 升為 high。同一窗口內信心等級不會降低。robots 存取僅作內部標記，不增加事件類型。共用網路可能合併用戶端；關聯不提升嚴重程度；預設 detect 下保留 HTTP 回應和誘餌決策，v0.4a opt-in trap 可將 high confidence 用於閘門。verified crawler 與 allowlist 始終免疫。見 [trap 模式](../trap-mode.md)。

重放警示保留 `canary.id`、`placement`、`env`、`found_in`、`field`，新增 `leaked_at`（放置位置）、`replayed_at`（路徑）、`dwell_ms`（首次誘餌下發至重放的時間）與 `client_keys_seen`（不同重放用戶端鍵的數量，上限 8）。只有回傳的誘餌回應主體包含權杖時才記錄下發；HEAD 與爬蟲繞過不計。追蹤僅存在於處理程序內，使用 50k 筆 LRU 與 24 小時 TTL。淘汰、重新啟動或內建誘餌之外的下發會使時間未知，因此省略 `dwell_ms`。這些觀察無法證明身分或惡意意圖。

## 主機 honeyfiles 與 incident response（v0.5a，尚未發佈）

使用下方已建置 CLI（或本機使用端安裝的 `agent-guard`）。準備非空 UTF-8 seed 檔案，透過 secret 機制設定 `AG_CANARY_SECRET`；命令不列印這些值。dry-run 需要既有的 `--dir`；`--write` 可建立目錄。Profiles 為 `node`、`python`、`k8s`、`generic`。內容為 inert，相同輸入/registry 得到確定性內容，不使用真實廠商憑證格式或前綴；callback URL 只能由營運者自行託管。

```sh
node dist/cli/main.js seed --profile node --dir ./honeyfiles --seed-file ./operator-seed.txt --env demo
node dist/cli/main.js seed --profile node --dir ./honeyfiles --seed-file ./operator-seed.txt --env demo --write
node dist/cli/main.js seed --profile node --dir ./honeyfiles --seed-file ./operator-seed.txt --env demo --verify
```

`--write` 預設持久化 `agent-guard.canaries.json` 與 `agent-guard.seed.json`。metadata 放在 honeyfile 目錄之外。驗證唯讀，報告缺失/修改或權限錯誤；發現不是存取警示。見 [profiles、路徑安全與日誌來源範本](../seed.md)。

營運者自行設定 auditd 或執行 `inotifywait -e access`。`watch` 預設從日誌末尾跟隨，除非設定 `--from-start`；它不使用 `fs.watch` 或 atime 偵測讀取。選擇一種來源：

```sh
node dist/cli/main.js watch --inotify-log ./access.log --dir ./honeyfiles --manifest ./agent-guard.seed.json --project local-catalog --env demo
# Alternative: use an operator-configured auditd log.
node dist/cli/main.js watch --auditd /var/log/audit/audit.log --dir ./honeyfiles --manifest ./agent-guard.seed.json --project local-catalog --env demo
```

`watch` 向 stdout 輸出 medium `honeyfile_read` JSONL；同時設定 `AG_ALERT_WEBHOOK_URL` 與 `AG_ALERT_WEBHOOK_SECRET` 時可選 webhook 警示。這些事件永不觸發 trap/block，也沒有 HTTP incident ID；收集至 CLI 輸入日誌後顯示為日誌相鄰紀錄。獨立 watch CLI 沒有 hook 設定參數。

Node 建立 guard 時可加入以下選項。先建立日誌父目錄；HTTP replay 來源定位需使用 seed 的 registry 及相同 secret/seed/環境；將 executable/script 路徑換成主機絕對路徑。hook 範例僅附加本機日誌行，其日誌目錄必須已存在。見 [hooks 安全用法](../incident-response.md)與[範例設定](../examples/hooks/README.md)。

```ts
const responseOptions = {
  log: { file: './events.jsonl', maxBytes: 10 * 1024 * 1024, keepIp: false },
  escalation: { enabled: true, remindAfterMs: 300000, maxReminders: 2 },
  hooks: [{
    on: 'canary_replay' as const,
    run: ['/usr/bin/node', '/absolute/path/to/agent-guard/docs/examples/hooks/append-log.mjs'] as [string, ...string[]],
    timeoutMs: 1000, maxPerHour: 10, maxConcurrent: 1,
  }],
};
// Pass ...responseOptions into createAgentGuard({...}). Omit to keep these options off.
```

Hooks 用 `spawn` / `shell: false`，不把請求內容插入 argv，只在可用時接收 `AG_INCIDENT_ID`、`AG_EVENT_TYPE`、`AG_CLIENT_KEY_HASH`、`AG_CANARY_ID`、`AG_PLACEMENT`。不繼承父處理程序 secret。逾時先 SIGTERM 再 SIGKILL；每小時與並行上限限制執行。失敗發出 `hook_result`，永不影響 `inspect`；stdout/stderr 丟棄。Hooks 僅 Node、預設關閉。

時間線位於 `event.incident`：`first_touch_at`、`alerted_at`（首次成功投遞）、`dwell_ms`（首次觸碰至目前事件，最小為零）。它不同於 `event.canary.dwell_ms`，後者測量已知誘餌下發至重放；未知下發（包括 seed 檔案）時省略。Node Prometheus summaries `agent_guard_time_to_alert_seconds` 與 `agent_guard_incident_dwell_seconds` 沒有 path、UA 或 IP labels。

```sh
node dist/cli/main.js incident list --log ./events.jsonl
node dist/cli/main.js incident show INCIDENT_ID --log ./events.jsonl --json
node dist/cli/main.js incident ack INCIDENT_ID --log ./events.jsonl
```

將 `INCIDENT_ID` 換成 `list` 的 ID。`list`、`show` 唯讀；`ack` 附加 `incident_ack`。升級/提醒預設關閉。啟用後，Node guard 只有透過同一 `log.file` 才能看到 CLI 確認；使用其他檔案或沒有 `log.file` 時，提醒仍有上限，但看不到這些 ack。留存與關聯有界且僅在處理程序內；限制見 [incident response](../incident-response.md)。

## 警示與簽章

除 webhook 與 console 外，現已提供 `slackAdapter`、`telegramAdapter`、`feishuAdapter` 與 `smtpAdapter`。目的地與憑證必須明確設定，預設均不啟用，零新增執行期相依。新增 HTTP adapters 除 loopback 外要求 HTTPS，拒絕重新導向；SMTP 支援 465 隱式 TLS、587 STARTTLS 與 AUTH PLAIN/LOGIN。它們共用下述佇列、去重、速率限制與 `close()` 刷新。

```ts
import { webhookAdapter, verifyWebhookSignature } from '@imwyvern/agent-guard';
const adapter = webhookAdapter({
  url: 'http://127.0.0.1:4000/events', secret: process.env.AG_WEBHOOK_SECRET!,
  timeoutMs: 5000,
});
// Receiver: verify the ORIGINAL body string before parsing JSON.
const valid = verifyWebhookSignature({
  body: rawBody, timestamp: timestampHeader, signature: signatureHeader,
  secret: process.env.AG_WEBHOOK_SECRET!, toleranceSec: 300,
});
```

HMAC 輸入為 `timestamp + '.' + body`；標頭為 `X-AgentGuard-Timestamp` 和 `X-AgentGuard-Signature: sha256=<hex>`。重新導向會被拒絕。接收端還應另外對事件 ID 去重，以拒絕時間戳記窗口內的重複傳遞。傳遞以非同步方式執行，使用八個 worker、有界佇列、5s 嘗試期限和兩次重試；`close()` 會刷出待傳遞項目。Webhook 專用期限可以更短。警示紀錄只包含請求中繼資料和金絲雀 ID/來源，從不包含 body 或 Cookie/Authorization 的值。摘要計數代表被抑制的通知，並隨下一則被接受的警示發出，而不是由背景計時器發出。探測/探索流量預設只記錄日誌，不發警示。

## 金絲雀 CLI

```sh
# Set AG_CANARY_SECRET in your environment; never commit it.
node dist/cli/main.js canary new --env demo --placement 'D1:/.env#ADMIN_API_TOKEN'
node dist/cli/main.js canary list
node dist/cli/main.js canary scan ./config
node dist/cli/main.js canary scan ./config --registry agent-guard.canaries.json
node dist/cli/main.js report --since 7d ./events.jsonl
node dist/cli/main.js lint ./config
```

`agent-guard lint <path>`（或上面的已建置 CLI）檢查內建誘餌/lure 輸出及放置檔案中的祈使語句、隱藏字元、非保留 URL 主機名稱與真實廠商密鑰前綴。發現問題結束代碼為 1；用法錯誤為 2。它檢查放置安全性；權杖意外洩漏另用 `canary scan` 檢查。

建立登錄時，`canary new` 也接受 `--prefix ACME-CANARY-` 以及 `--registry <file>`。當規範前綴或登錄權杖出現在登錄/`src/decoys/*.ts` 白名單之外時，掃描以結束代碼 1 結束並輸出 `file:line`；用法錯誤以結束代碼 2 結束。符號連結以及 `.git`、`node_modules`、`dist`、`coverage` 會被略過。請掃描指定的設定目錄，以避免命中文件/測試中有意放置的範例。登錄的精確比對允許在密鑰輪替後仍辨識舊權杖。`report` 彙總觀察到的事件/傳遞延遲；誤報率/偵測率需要帶標註的模擬工作階段。

採用專案的 CI 步驟範例（只使用已建置的 CLI）：

```yaml
- name: Prevent canaries in real configuration
  run: node dist/cli/main.js canary scan ./config --registry agent-guard.canaries.json
```

## 示範與基準測試

```sh
npm run demo:express
npm run demo:hono
npm run demo:fastify
npm run demo:koa
npm run demo:graphql
npm run demo:mcp
PORT=3001 npm run demo:node
AGENT_GUARD=off npm run demo:express
npm run bench:simulate
npm run bench:exhaust-sim
npm run bench:deception-lint
npm run bench:latency
npm run bench:latency:hr
npm run lhci
npm run bench
```

示範預設使用 `PORT=3000`、`AGENT_GUARD=on`、主控台警示，以及離線注入的 DNS。可選的 `AG_WEBHOOK_URL` 會啟用帶簽章的 webhook；`AG_WEBHOOK_SECRET` 和 `AG_CANARY_SECRET` 可覆寫本機示範用密鑰。這些示範預設值僅供本機研究使用。

兩個示範共用 `/`、`/list`、`/item/:id`、`/login`、`/logout`、`/pricing`、robots/sitemap/靜態內容，以及原生 404。示範登入使用 `demo@example.invalid` / `demo-password`。基準測試在兩個示範上以指定的工作階段數與固定種子執行 S1–S5，驗證已簽章警示是否送達，執行延遲預熱 + 三次執行的中位數，並檢查 50k 用戶端記憶體。在 TCP 可用時，每次執行會用 autocannon 跑 30 seconds / 100 connections。Lighthouse 使用本機 Chrome、`--headless --no-sandbox`、兩種裝置形態、五個 URL，以及每個 URL/mode/demo 五次執行。

對正在執行的示範做快速手動檢查（第二個終端機）：

```sh
PORT=3000 npm run demo:express          # or: npm run demo:node
curl -s -A 'Mozilla/5.0 Chrome/130' http://127.0.0.1:3000/   # real page, no event
TOKEN=$(curl -s http://127.0.0.1:3000/.env | sed -n 's/^ADMIN_API_TOKEN=//p')   # decoy_hit (high)
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/internal/admin/users   # canary_replay (critical)
```

示範終端機會列印單行 JSON 事件和主控台警示。所有權杖都是惰性的 `AG-CANARY-` 字串，無法解鎖任何內容。

自 v0.2 起，`npm run bench:latency:hr` 是 Express、Node 和 Hono 的主要 AC-10 量測方式：隔離的 keep-alive 用戶端/伺服器、微秒級計時、在 100/10 connections 下交錯三次執行，以及核心 inspect 的 ns/op（約 3 分鐘）。門檻仍為 Δp50 ≤200 µs、Δp99 ≤1000 µs，以及 50k-client heap ≤10 MB；只有 100-connection 那一列決定延遲是否通過。見 [v0.2 結果與設定](../bench-v0.2.md)；原始 JSON 為 `bench/results/latency-hr.json`，其中包含歷史 autocannon 的次要證據。原來的 `bench` 命令仍保留其 v0.1 的 autocannon 門檻檢查。自 v0.5c 起，通過與否依 **`HR_OUTER_RUNS`（預設 3）次獨立外層執行（每次重啟伺服器）的中位數**判定，並回報最小–最大範圍；`bench:latency:web` 同樣依 `WEB_RUNS`（預設 5）次執行的中位數判定並回報範圍。門檻不變；見 [延遲門檻方法](../bench-gate.md)。

量測門檻檢查失敗會使基準測試以非零結束代碼結束。`bench:latency` 在各自的子行程中執行每個示範伺服器，並用 autocannon 驅動（100 connections，30 s，3 次執行的中位數）；它還會記錄一次非門檻的固定速率執行，以及由吞吐量推導的每請求額外開銷估計。完整矩陣的 Lighthouse 大約需要 35 分鐘。若沙盒禁止本機 socket，研究工具會在記憶體中的 Duplex 資料流上使用實際的 HTTP 請求/回應物件；TCP 延遲仍為 **未驗證**。Chrome 啟動失敗會被 **略過**，而不是記為通過。確切的環境限制見 [基準測試報告](../bench-v0.1.md) 和 [實作說明](../implementation-notes.md)。本程式庫不包含此測試工具。

自 v0.3b 起，`npm run bench:exhaust-sim` 在記憶體中以腳本化的貪婪 agent 對有界迷宮做成本比模擬，`npm run bench:deception-lint` 則對現有誘餌輸出與確定性人設原型做安全掃描。這兩條命令不會啟用 trap；v0.4a 已另行實作 opt-in trap 與實驗性迷宮。見 [v0.3b 離線評估](../bench-v0.3b.md)。

## 它不是什麼

它不是 WAF、DDoS 防護、身分驗證系統或通用機器人阻擋工具。它不能取代修補程式、最小權限或金鑰衛生。本研究專案不提供正式環境部署，也不保證搜尋引擎行為。

主機涵蓋範圍僅限可選的 seed honeyfiles 與營運者設定的 Linux 日誌，guard 本身看不到檔案讀取。假成功仍待審查其 RFC 草案並取得真實 agent 基準。v0.7a 僅提供本機誘餌主機程式與隔離原始碼範本，由營運者自行部署。本專案不提供代管誘餌服務。消耗 token 尚未得到驗證。見[定位說明](../positioning.md)與上文[路線圖列表](#路線圖接下來往哪裡走)。

反向提示注入 / counter-injection（E4）永不進入產品。不做出站探測，也不由 guard 主動向第三方回連；營運者設定的警示 adapters 是唯一的出站通知例外，既有爬蟲身分 DNS 驗證不變。金絲雀始終是 inert HMAC 權杖，不是真實廠商憑證。不使用第三方 honeytoken 服務（Canarytokens 等）；callback canary 僅由營運者自行託管。

Edge / Web 執行環境**已在尚未發佈的 v0.4b 程式碼樹中支援**。持久狀態須由營運者提供 store：沒有 `StateStore` 時，incident 關聯、rateLimit、block、節奏分數和迷宮工作階段准入均關閉，並發出一次警告；`memoryStore()` 僅限單一 isolate。爬蟲預設使用未經驗證的 `ua-bypass`（無 DNS / DoH）；SMTP 僅限 Node；`trap.delay` 預設關閉，邊緣不建議啟用，明確開啟時上限 3000 ms。見 [Edge 營運指南](../edge.md)。

v0.4a 已實作以下**明確 opt-in、預設關閉**的整合與控制；預設仍為 `mode: 'detect'`：

- Slack、Telegram、飛書和 SMTP/email 警示 adapters，零新增執行期相依、無預設目的地。
- `guard.prometheusText()` / `prometheusHandler(guard)` 文字匯出器，不預設掛載端點、無路徑 label。
- `mode: 'trap'`，`delay`、`rateLimit`、`block` 與**實驗性** `maze` 獨立開關；verified crawler 與 allowlist 永不被 trap。
- `canary.callback.baseUrl` + `callbackHandler(guard)` 自行託管的回呼金絲雀。handler 必須明確掛載，guard 永不 fetch `baseUrl`。

機械節奏 `automation_score` 也已實作，但僅供觀測：不提升嚴重程度，不單獨觸發 block/maze。目前程式碼在樣本足夠後自動產生分數，沒有獨立啟用開關。

v0.7c 新增選用的 [`automationSignals`](../edge.md#automation-signals)，預設關閉。啟用後，Node 與 Web 可在既有事件的 `automation_signals` 欄位中記錄 `no_static_assets`、`skipped_robots` 和 `head_options_enum`。這三項訊號僅供 `automation` 軸觀測，不提高嚴重程度，也不觸發 trap。Web 需要 `StateStore`。

**實驗性迷宮**應在營運者完成自己的真實 agent 測量後才考慮啟用。[v0.3b 離線模擬](../bench-v0.3b.md) 中，腳本 agent 在 **25 ms/request** 模型下的時間比為數百比一，但**位元組比為 1:1，低於 3:1 下限**，不能證明真實 agent 的成本效益。設定與風險見 [trap-mode.md](../trap-mode.md) 和 [Exhaust](../exhaust.md)。

## 路線圖與設計文件

- [定位說明](../positioning.md) — 專案敘事、範圍界線，以及誠實聲明表（聲明 / 狀態 / 證據）。
- [社群參與](../community.md) — 如何貢獻轉接器、偵測特徵、譯本和 RFC。
- [路線圖](../roadmap.md) — v0.7a 已實作隔離誘餌主機，尚未發布。假成功仍在規劃中。
- [Seed 與 watch](../seed.md) — 惰性 honeyfiles、權限、驗證與營運者提供的 Linux 存取日誌。
- [Incident response](../incident-response.md) — 時間線、有界日誌、指標、確認、可選提醒與[僅記錄日誌的 hooks](../examples/hooks/README.md)。
- [Edge 營運指南](../edge.md) — 執行環境接入、StateStore 範例、降級與疑難排解。
- [Exhaust](../exhaust.md) — 已實作的 opt-in 延遲與實驗性迷宮；上下文消耗（E3）尚未實作；消耗 token 尚未得到驗證。
- [Deception](../deception.md) — 提高誘餌資料的可信度，讓攻擊者的 agent 可能把它當成真實資料。[假成功 RFC 與書面安全評估](../rfc-fake-success.md)是 v0.6 草案。
- [設計](../design.md)、[合約](../codex-contract.md)、[KPI](../kpi.md)和[威脅模型](../threat-model.md)。既有文獻僅用於啟發概念；並未複製任何第三方專案程式碼。
