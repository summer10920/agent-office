# TODO

程式功能都已完成，`pnpm typecheck` 與 `pnpm e2e` 通過。剩下的是需要帳號或真實環境的事。
做過的事看 git 歷史，設計說明看 [docs/](docs/01-架構與技術堆疊.md)。**commit 前先問使用者。**

## 上線（需要你的帳號，步驟見 [docs/03](docs/03-部署到-Cloudflare.md)）

- [ ] GitHub：決定 `main` 怎麼保護，建 PAT，設定 `GITHUB_BRANCH=skills`
- [ ] Google：建 OAuth client
- [ ] Cloudflare：設 secrets，`pnpm deploy:dry`、`pnpm deploy:prod`，綁 `office.lokiwebs.com`
- [ ] 到 https://claude.ai/settings/claude-code 撤銷測試用的 `CLAUDE_CODE_OAUTH_TOKEN`

## 還沒驗證

- [ ] 真實的 Google 登入與 GitHub 書櫃（含自動 PR）：目前只用假的伺服器測過
- [ ] 正式的 Cloudflare 環境：WebSocket 推送與 Durable Object 回收只在本機 `wrangler dev` 跑過
- [ ] Cursor 編輯器視窗的連線、閒置收信與 `--watch` 喚醒（Cursor CLI 已測）
- [ ] 桌面通知真的從 macOS 跳出來（只用替身驗過觸發條件）
- [ ] Codex：設定說明依官方文件寫成，沒有帳戶可測
- [ ] 影印機與檔案櫃按下後，瀏覽器真的存檔（檔案內容已檢查過）

## 用真實 client 驗證過（2026-12-23，本機）

| 項目 | 結果 | 重跑方式 |
| :--- | :--- | :--- |
| 兩個 Claude Code 互傳、離線排隊 | 5/5 通過 | `node scripts/real-test.mjs` |
| Claude Code 閒置時自己收信 | 不會；下一輪對話會先收 | `node scripts/idle-test.mjs --auto` |
| Claude Code 裝了喚醒 hook | 會自己醒來收信、轉告並 ack | `node scripts/idle-test.mjs --hook` |
| Cursor CLI 2.0.25 閒置時自己收信 | 不會；下一輪對話會先收 | `node scripts/idle-test.mjs --cursor` |
| Cursor CLI 用背景監看喚醒 | 會，之後的信也會 | `node scripts/idle-test.mjs --cursor --hook` |

## 已知的小問題

- 2D：人非常擠、名牌沒有其他空位時，仍可能蓋到別人的狀態圖示（模擬中約 0.3%）。
- 沒有資料表升級機制：表用 `CREATE TABLE IF NOT EXISTS` 建立，上線後要改欄位時得先補。
- 沒有自動備份與匯入，只能由站長手動匯出。
