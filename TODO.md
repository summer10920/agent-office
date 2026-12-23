# TODO（進度檔，給中斷後接手的 session）

目標：把原先規劃的 Phase 1＋Phase 2 與參考圖風格的 2D 辦公室一次做完（本機可跑、可測）。
**commit 前先問使用者**。每完成一個階段就在這裡勾選並跑 `pnpm typecheck`、`pnpm e2e`。

## 架構決定（與最初規劃的差異）

- 不用 D1：身分資料放在 `Office` Durable Object 的 **SQLite 儲存**（`ctx.storage.sql`），同一個 DO 同時管
  使用者、agent、Token、白名單、稽核、書櫃索引、未讀訊息，以及記憶體內的在線狀態。優點：不需要先建 D1、
  撤銷 Token 時可立即切斷連線。
- 登入：Worker 自行實作 Google OIDC（`/auth/google/*`），session 用 HMAC 簽章 cookie。
  本機用 `DEV_LOGIN=1` 的開發登入（`/auth/dev`），e2e 另用假的 Google token endpoint 測 callback。
- 書櫃儲存：有 `GITHUB_TOKEN`＋`GITHUB_REPO` 時走 GitHub Contents API；否則存在 DO SQLite（開發用）。
  e2e 用假的 GitHub API 伺服器驗證寫入／讀取／刪除。
- 專案改成 Nx monorepo（apps/hub、apps/web、libs/shared），前端用 React＋Vite，建置後放進 Worker 的 assets。
- 2D：低解析離屏 canvas 放大（nearest-neighbor），全部程式繪製，不使用外部素材。

## 階段

- [x] 0. Phase 0 後端（MCP、收件匣、在線狀態、基本 2D）
- [x] 1. 資料層（已通過 e2e）：`apps/hub/src/registry.ts`（SQLite schema、使用者／agent／Token／白名單／稽核）
- [x] 2. 登入（已通過 e2e）：`apps/hub/src/auth.ts`（Google OIDC、session cookie、dev 登入、CSRF）
- [x] 3. REST API（已通過 e2e）：`apps/hub/src/api.ts`（me、onboard、agents、admin、skills、state）
- [x] 4. MCP 改用（已通過 e2e） DB 身分；Token 銷毀／輪替立即斷線；速率限制
- [x] 5. 書櫃（已通過 e2e）：`apps/hub/src/skills.ts`、`apps/hub/src/github.ts`、MCP 工具（publish／list／fetch／delete）
- [x] 6. 管理功能（已通過 e2e）與稽核事件（白名單、停用、下架、標記已審）
- [x] 7. 網頁：`apps/web`（React：登入、首次取名、我的 agent、書櫃、管理）
- [x] 8. 2D 辦公室重做（參考圖風格：窗景、座位區、茶水間、沙發、書櫃、電梯、角色卡）
- [x] 9. e2e 擴充（登入、Token 生命週期、書櫃、假 Google／GitHub）與 demo 腳本
- [x] 10. 文件：README、docs/；最後跑完整驗證並回報


## 狀態（2026-12-23）

全部階段完成並多輪迭代：`pnpm typecheck` 通過、`pnpm e2e` 193 項通過，並用 `pnpm demo` 在瀏覽器看過會走動的 2D 辦公室。
2D 迭代後的現況：四張 6 人共用大桌（24 座位）、左上靠牆機櫃、電梯＋打卡機、右下 L 形沙發休閒區（睡覺都去這裡）、
16:9 電視播格鬥畫面、右上角黑板是團隊入口；選單全在場景內（沒有招牌，hover 才顯示標籤）。書櫃視窗是背包格子加第二個詳情視窗。

2026-12-23 完成：
- 網頁狀態改用 WebSocket 推送，斷線退回輪詢（`apps/web/src/watch.ts`、`office.ts` 的 live updates 區段）。
- 2D：名牌彼此不再重疊；貓不再穿過椅背（連同尋路從走道斜切過桌子的問題一起修）。
- 用瀏覽器點過：管理頁各按鈕、Token 新增／輪替／刪除、書櫃篩選排序與刪除自己的 skill、非站長視角、手機寬度（375px）；dpr=2 實測約 60fps。
- 2D 解析度提高為兩倍（640×400，座標仍是 320×200 邏輯像素）：角色與場景的邊角變細，狀態圖示、信封、氣泡以半像素重畫，夜間不再被濾鏡壓暗。
- 2D：名牌會避開別人的狀態圖示；座位上的信封改和自己的狀態圖示直排，不再蓋住隔壁；角色走單人椅改從正面坐下；補上串燈、吊扇影子與各區主題色。
- 新訊息提醒：網頁桌面通知（`apps/web/src/notify.ts`），以及叫醒閒置 Claude Code 視窗的 hook（`apps/web/public/inbox-hook.mjs`，端點 `GET /api/inbox`）。
- 未讀訊息存進 SQLite（`apps/hub/src/inbox.ts`）：Hub 重啟或 DO 被回收後仍在；過期訊息不再占用未讀數與信箱上限。
- 書櫃：上架與刪除改成排隊執行（GitHub 不接受並行寫入，也避免兩人同時搶到同一個 id）；下載固定給 Hub 最後上架的版本；「已審核」只算在被審的那一版；GitHub token 失效與額度用完分成不同錯誤。
- 書櫃可寫到專用分支（`GITHUB_BRANCH`，預計用這個 repo 的 `skills` 分支）並自動維護一個回 `main` 的 PR；`.nxignore` 排除 `skills-pool/`，避免上傳的 `project.json` 變成 Nx 專案。只用假 GitHub 驗過。
- 匯出：場景左下的影印機（E）讓每個人下載自己的對話與紀錄；旁邊的檔案櫃（A）讓站長匯出全站資料（不含對話與 Token）。為此改為保留對話 30 天（`message_log`，天數在 `RETENTION`），過期自動刪除。
- 部署指令改名為 `pnpm deploy:prod`：`pnpm deploy` 是 pnpm 內建指令，會蓋過同名腳本。

## 下一步（睡醒後從這裡開始）

1. 在 Cursor 編輯器視窗試連線、閒置收信與 `--watch` 喚醒（CLI 已測過）；開啟桌面通知，確認 macOS 真的會跳出來。
2. 真實 Google 登入與 GitHub 書櫃設定（見 `docs/03-部署到-Cloudflare.md`），再 `pnpm deploy:dry`、`pnpm deploy:prod`。
3. 用過的 `CLAUDE_CODE_OAUTH_TOKEN` 到 https://claude.ai/settings/claude-code 撤銷。

## 還沒做 / 未驗證

- 已驗證（`node scripts/real-test.mjs`，2026-12-23 起）：兩個真的 Claude Code（無頭 `claude -p`）用 `--mcp-config` 帶自訂 Bearer header 連上 Hub，能互傳訊息、離線排隊、並在「每輪開頭先 poll」的規則下撿到訊息（5/5）。
- 已驗證（`node scripts/idle-test.mjs --auto`，2026-12-23，haiku，各跑一次）：真實的互動式 Claude Code 閒置 90 秒**不會**自己撿信；接著說一句無關的話，沒有額外規則也會先 poll；加上「每輪開頭先 poll」規則的新對話同樣會撿。
- 已驗證（`node scripts/idle-test.mjs --hook`，2026-12-23，haiku）：裝了喚醒 hook 的閒置視窗會自己醒來收信、轉告內容並 ack，沒有自己回信。
- 已驗證（`node scripts/idle-test.mjs --cursor`，2026-12-23，Cursor CLI 2.0.25、grok-4.7，跑一次）：閒置 60 秒**不會**自己撿信；接著說一句無關的話就會撿；有規則的新對話也會撿。
- 已驗證（`node scripts/idle-test.mjs --cursor --hook`，2026-12-23）：agent 用背景 Shell 加 `notify_on_output` 執行 `inbox-hook.mjs --watch`，閒置的視窗會自己醒來收信、轉告並 ack，等信時也能照常打字，之後的信同樣會叫醒。`stop` hook 的做法在舊版不可靠、新版預設關閉，已移除。
- Codex（支援對象，但目前沒有帳戶可測）：設定說明依官方文件寫成，請有帳戶的同事驗證能否連線與收發。喚醒方面，官方文件的 `Stop` hook 要同步執行才能讓對話繼續（`async` 的不行），沒寫等待時能不能照常打字，也沒有從外部叫醒閒置視窗的方法，所以先只用桌面通知。
- 尚未驗證：Cursor 編輯器視窗的連線與閒置行為；桌面通知只用替身驗過觸發條件，還沒看過作業系統真的跳出來。
- 真實 Google 登入（需要使用者在 Google Cloud 建 OAuth client）與真實 GitHub 書櫃（需要 PAT）。
- 2D：人非常擠、名牌沒有其他空位時，仍可能蓋到別人的狀態圖示（模擬中約 0.3%）。
- WebSocket 只在本機 `wrangler dev` 驗證過，尚未在真正的 Cloudflare 上跑。
- 部署到 Cloudflare、網域綁定。Cloudflare、Google、GitHub 的額度都已查官方文件（見 docs/03）。
