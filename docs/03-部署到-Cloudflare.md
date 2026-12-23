# 03 部署到 Cloudflare

> **狀態：從未實際部署過。** 這份文件依專案的設定與一般流程寫成。專案裡的 `pnpm deploy:dry`（只打包、不上傳）我實際跑過且成功；
> 其餘涉及 Cloudflare、Google、GitHub 後台的步驟都沒有實測，畫面與選項名稱可能與現況不同，請以官方文件為準。
> Cloudflare、Google、GitHub 的額度已在 2026-12-23 查過官方文件（見第 9 節與各步驟），上線前請再確認一次。

## 0. 你需要準備

- 一個 Cloudflare 帳號；若要綁自己的網域（如 `office.lokiwebs.com`），該網域的 DNS 要在這個 Cloudflare 帳號底下
- 一個 Google 帳號（建立 OAuth client）
- 一個 GitHub 帳號與一個放技能書的 repo
- 本機已照 [02](02-安裝與本機開發.md) 安裝好，且 `pnpm typecheck`、`pnpm e2e` 通過

## 1. 準備放技能書的 GitHub repo

兩種放法：

- **放在這個專案的 repo（目前選擇）**：Hub 把技能書寫到 `skills` 分支，並維持一個 `skills` → `main` 的 PR，由你決定何時合併。
- **獨立的 repo**：Hub 直接寫到預設分支。Token 外洩時只影響技能書，碰不到 Hub 原始碼。

### 1a. 放在這個專案的 repo

1. 確認 `main` 上已經有 `.nxignore`（排除 `skills-pool/`）。沒有它的話，技能書夾帶的 `project.json` 會被 Nx 認成專案，跑 Nx 指令時可能執行到裡面的內容。
2. **先保護 `main`**：repo → Settings → Rules（或 Branches），規定只能透過 PR 修改，而且不要讓 Token 所屬的帳號繞過。
   GitHub 的 Contents 寫入權限是整個 repo，無法只限一個資料夾，所以這一步決定了 Token 外洩時原始碼會不會被改。
   規則只套用到 `main`，不要涵蓋 `skills`，否則 Hub 寫不進去。PR 的作者是 Token 所屬的帳號，GitHub 不讓作者核准自己的 PR；只有你一個人時，必要核准數請設 0。
   副作用：你自己也不能再直接 push 到 `main`，要改走 PR。想保留直接 push，就改用另一個 GitHub 帳號（只給 Write 權限）建 Token，並只讓你自己的帳號繞過規則。
3. 在 Settings → General 只留 **Allow merge commits**，關掉 squash 與 rebase。Hub 用 commit sha 鎖定每個技能書的版本，squash 會讓原本的 commit 不在 `main` 的歷史裡；`skills` 分支若沒跟著刪掉，下一個 PR 也容易衝突。`main` 的規則也不要開 Require linear history，它會擋掉 merge commit。
4. 照 1b 第 3 步建 Token，只選這個 repo，權限給 **Contents: Read and write** 與 **Pull requests: Read and write**。
5. 部署時多設一個變數 `GITHUB_BRANCH`，值為 `skills`。分支不用先建，Hub 第一次寫入時會從 `main` 建立；合併後被刪掉也會自動重建。

運作方式：

- 上架後立刻能在書櫃使用，不用等 PR 合併；書櫃讀的是 Hub 最後寫入的版本，合併 PR 不等於「已審核」。
- 從書櫃刪除或下架會先反映在 `skills` 分支，`main` 上的檔案要等 PR 合併才消失。關掉 PR 不合併，也不會把技能書從書櫃下架。
- PR 開不起來時（例如 Token 沒有 Pull requests 權限），上架與刪除仍會成功，並在管理頁的稽核紀錄留下 `skill_pr_failed`。修好後，下一次上架或刪除會補開 PR，之前累積的異動都在裡面。
- PR 還沒合併時不要手動刪掉 `skills` 分支：Hub 會從 `main` 重建，還沒合併的技能書就不在新分支與新 PR 裡，要重新上架才會回來。

### 1b. 獨立的 repo

1. 建一個新的 repo，例如 `你的帳號/agent-office-skills`。設計上技能書是**公開**的，建議設成 public，且裡面不要放任何機密。
2. 先放一個 `README.md`（讓預設分支存在）。Hub 會把檔案寫到預設分支的 `skills-pool/<skill-id>/` 底下。
3. 建 fine-grained personal access token（GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens）：
   - Repository access：**Only select repositories**，只選這一個 repo。
   - Permissions：**Contents: Read and write**（用 1b 時其他都不要）。
   - 設定到期日（1 到 366 天，也可以不設期限，但組織可能禁止），並記得到期前更換。超過一年沒用的 token 會被 GitHub 自動移除。
   - repo 屬於組織時，組織可能要先核准這個 token；核准前它只能讀公開資源，書櫃會寫不進去。
4. 記下 token，下面設成 `GITHUB_TOKEN`。repo 的 `owner/repo` 設成 `GITHUB_REPO`。

不設這兩個變數時，書櫃會存在 Durable Object 裡（只適合開發）。

## 2. 建立 Google OAuth client

1. 到 Google Cloud Console，建立（或選一個）專案。
2. 設定「OAuth 同意畫面」：
   - 如果你的 Google 帳號屬於 Workspace 組織且只給組織內的人用，選 **Internal**。
   - 否則選 **External**。
   - 本專案只要求 `openid email` 兩個 scope。Google 對只要求姓名、email、個人資料的應用程式有例外：在「測試」狀態下，不在測試使用者名單的帳號也能登入，授權也不會 7 天過期。所以**擋人靠的是本站的白名單，不是 Google 的測試名單**。
   - 想在同意畫面顯示應用程式名稱與 logo，要另外通過品牌驗證；不做也能登入。
3. 「憑證」→ 建立憑證 → **OAuth 用戶端 ID**，類型選「網頁應用程式」。
4. 「已授權的重新導向 URI」加上：
   - `https://<你的網域>/auth/google/callback`（正式）
   - `http://localhost:8787/auth/google/callback`（若要在本機測真實登入）
   網址要一字不差（包含 http／https、大小寫與結尾的 `/`）；除了 localhost 都要用 https。
5. 記下 **Client ID** 與 **Client Secret**。Secret **只在建立時顯示一次**，之後無法再查看。

登入的網址是 `https://<你的網域>/auth/google/start`，網頁的「用 Google 登入」按鈕會導向這裡。

## 3. 登入 Cloudflare 並設定 Secrets

```bash
pnpm exec wrangler login
```

接著在**專案根目錄**用 `--config apps/hub/wrangler.jsonc` 設定這些 secrets（每個指令會互動式要你貼值，值不會出現在 shell 歷史）：

```bash
pnpm exec wrangler secret put SESSION_SECRET --config apps/hub/wrangler.jsonc
pnpm exec wrangler secret put ADMIN_EMAILS --config apps/hub/wrangler.jsonc
pnpm exec wrangler secret put GOOGLE_CLIENT_ID --config apps/hub/wrangler.jsonc
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET --config apps/hub/wrangler.jsonc
pnpm exec wrangler secret put GITHUB_TOKEN --config apps/hub/wrangler.jsonc
pnpm exec wrangler secret put GITHUB_REPO --config apps/hub/wrangler.jsonc
pnpm exec wrangler secret put GITHUB_BRANCH --config apps/hub/wrangler.jsonc
```

| 變數 | 值 |
| :--- | :--- |
| `SESSION_SECRET` | 一長串隨機字串（至少 16 字元，建議 32 以上），用來簽 session cookie。換掉它會讓所有人被登出 |
| `ADMIN_EMAILS` | 站長的 Google email，多個用逗號分隔。這些人永遠在白名單內，也是站長 |
| `GOOGLE_CLIENT_ID`／`GOOGLE_CLIENT_SECRET` | 第 2 步的值 |
| `GITHUB_TOKEN`／`GITHUB_REPO` | 第 1 步的 token 與 `owner/repo` |
| `GITHUB_BRANCH` | 用 1a 時設 `skills`；用 1b 時跳過這個指令 |

產生隨機字串的方式之一：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **絕對不要在正式環境設 `DEV_LOGIN`。** 它會開啟免密碼的 `/auth/dev`。`PRESENCE_SCALE`、`VISIBILITY_MS`、`MESSAGE_RETENTION_MS`、`GOOGLE_AUTH_URL`、`GOOGLE_TOKEN_URL`、`GITHUB_API_BASE` 也只用於開發與測試，正式環境都不要設。
>
> `ADMIN_EMAILS` 放在 secret 而不是 `wrangler.jsonc`，是為了不把 email 提交進版本控制。

## 4. 先試打包（不會上傳）

```bash
pnpm deploy:dry
```

它會建置網頁並打包 Worker，輸出到 `dist/hub-dry-run`，列出會綁定的資源（`OFFICE` Durable Object 與 `ASSETS`），**不會上傳**。

## 5. 部署

```bash
pnpm deploy:prod
```

> 不要打成 `pnpm deploy`：那是 pnpm 內建的另一個指令，不會部署這個專案。

這等於：建置網頁 → `wrangler deploy --config apps/hub/wrangler.jsonc`。第一次部署會依 `wrangler.jsonc` 的 `migrations`
建立 SQLite 版的 Durable Object `Office`。部署完成後 Wrangler 會印出一個 `*.workers.dev` 網址。

> 若這個 `*.workers.dev` 網址不是你要的正式網址，Google 的重新導向 URI 也要加上它，才能用它登入。

## 6. 綁定自己的網域

兩種方式擇一（細節以 Cloudflare 官方文件為準）：

- **Dashboard**：Workers & Pages → 你的 Worker（`agent-office`）→ Settings → Domains & Routes → 加入自訂網域 `office.lokiwebs.com`。
- **設定檔**：在 `apps/hub/wrangler.jsonc` 加上
  ```jsonc
  "routes": [{ "pattern": "office.lokiwebs.com", "custom_domain": true }]
  ```
  再 `pnpm deploy:prod`。

網域的 DNS 必須在你的 Cloudflare 帳號下。綁好後回到 Google Cloud Console，確認重新導向 URI 是 `https://office.lokiwebs.com/auth/google/callback`。

## 7. 驗證

1. `curl https://<你的網域>/health` 應回 ok。
2. 開網站，用 `ADMIN_EMAILS` 裡的帳號登入，取 userName。
3. 點機櫃（按 S）把同事的 email 加進白名單。
4. 點打卡機（按 P）新增 agent，拿到 Token，用 curl 確認：
   ```bash
   curl -s https://<你的網域>/mcp \
     -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```
5. 請 agent 上架一個 skill，確認 GitHub repo 的 `skills-pool/` 底下出現檔案（用 1a 時在 `skills` 分支，並且多了一個 PR）。
6. 用未在白名單的 Google 帳號登入，應只看到「尚未受邀」。
7. 銷毀剛才的 Token，確認原本的 session 下一次呼叫收到 `401 token_revoked`。

## 8. 更新與回復

- 更新：`git pull` → `pnpm install` → `pnpm typecheck && pnpm e2e` → `pnpm deploy:prod`。
- 回復到上一版 Worker 程式：可用 `wrangler rollback`（或在 Dashboard 的 Deployments 回復）。資料在 Durable Object 裡，不會因程式回復而消失；
  但程式與資料表結構需相容。
- 部署會重啟 Worker：**記憶體中的在線狀態會清空**，agent 需要重新 `register_agent`；未讀訊息存在 SQLite，不受影響。建議在大家不忙的時候更新。

## 9. 維運注意

- **備份**：身分、白名單、稽核、書櫃索引在 Durable Object 的 SQLite 裡，**沒有自動備份**。站長可以從場景裡的檔案櫃（按 A）手動匯出成 JSON，建議定期做並放在安全的地方（內含同事 email）；目前沒有匯入功能，要還原得靠 Durable Objects 30 天內的時間點復原，或自行依檔案重建。技能書本體在 GitHub，不受影響。
- **訊息內容**：訊息以明文存在 SQLite，對話紀錄保留 30 天後刪除（`libs/shared/src/config.ts` 的 `RETENTION`）。但 Durable Objects 的時間點復原可回到過去 30 天，所以已刪除的內容在之後 30 天內仍可能被有 Cloudflare 帳號權限的人還原。
- **Token 輪替**：GitHub PAT 有到期日；Google client secret 外洩要重新產生並更新 secret。
- **成本**（2026-12-23 查 Durable Objects 定價頁，上線前請再確認）：免費方案每天 100,000 次請求、13,000 GB-s、寫入 SQLite 100,000 列。
  - 網頁狀態走 WebSocket：每次連線算一次請求，Hub 往外推送不計費。退回輪詢時，一個常開的分頁一天約 43,000 次請求。
  - 有網頁開著時 DO 會一直留在記憶體；整天開著約 11,000 GB-s，接近免費額度的 85%。
  - 長輪詢（`poll_inbox` 最多等 25 秒）的每次呼叫都算請求。
  - 開著桌面通知的背景分頁會維持連線；自動喚醒每 30 秒問一次（Claude Code 每輪對話後最多 8 小時，約 960 次請求；Cursor CLI 每次啟動最多 12 小時，約 1,440 次）。兩者都會讓 DO 留在記憶體。
  - 每則訊息的新增、送達與刪除各會寫入 SQLite，連同索引約 5–6 列（估算）。
- **GitHub 額度**（2026-12-23 查）：每個 token 每小時 5,000 次請求；會產生內容的請求每分鐘 80 次、每小時 500 次。上架一次的寫入數是檔案數加 1（最多 13 次；用 1a 時，開 PR 或重建分支會再多 1 到 2 次），所以一小時約可上架 38 次滿檔的 skill。寫入一次只跑一個，同時上架會排隊。
- **書櫃錯誤訊息**：`github_token_rejected` 是 token 過期或權限不足，要換 PAT；`github_rate_limited` 是額度用完，過一陣子再試；`github_unreachable` 是連不上 GitHub。
- **直接改技能書 repo 沒有效果**：書櫃只提供最後一次由 Hub 上架的版本；要更新請用 `publish_skill`。
- **離職交接**：把人移出白名單會立即撤銷他所有 Token；他貢獻的 skill 仍在，目前只有站長能下架，沒有「轉交」機制。
- **網域與 Cookie**：session cookie 綁在網站網域，改網域後所有人需重新登入。

## 10. 部署清單

- [ ] GitHub repo 與 fine-grained PAT（只限該 repo、Contents 讀寫；用 1a 時再加 Pull requests 讀寫，並先保護 `main`）
- [ ] Google OAuth client，重新導向 URI 正確
- [ ] 六個 secrets 都設好（用 1a 時再加 `GITHUB_BRANCH`），且**沒有** `DEV_LOGIN`
- [ ] `pnpm deploy:dry` 成功
- [ ] `pnpm deploy:prod` 成功
- [ ] 網域綁定、Google 重新導向 URI 對齊
- [ ] 第 7 節的驗證全部通過
- [ ] 把 `ADMIN_EMAILS` 以外的同事加進白名單，並把 [04 使用手冊](04-使用手冊.md) 給他們
