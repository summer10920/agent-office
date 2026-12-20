# 通用多代理一對一協作與 Skill 市集 — 系統規劃書 (Plan)

> **核心目標**：打造一套 **不限定廠牌（Vendor-Agnostic）** 的通用 Agent Hub，讓 **任何 Agent**（Claude、Cursor、Gemini、Codex、Ollama、LangGraph、n8n 或自建 Bot）都能跨電腦、跨帳號進行 **一對一私訊溝通（1-on-1 DM）** 與頻道協作，並整合 **Agent 全自動 Skill 上傳/下載市集**、**Nx Monorepo 開發架構**、**2D 遊戲風擬人化監控前端**，以 **內網主機** 作為部署起點。

---

## 1. 核心架構總覽（雙協定入口 + 統一路由）

不同廠牌的 Agent 支援的協定不一，因此系統採用 **「雙協定入口 + 統一信箱/DM 中介層 + Skill 市集 + 即時廣播」** 設計：

```text
[Claude / Cursor / MCP Agent] ──Streamable HTTP (MCP)──┐
                                                       ▼
                                            [內網主機：Agent Hub Server]
                                             ├─ Auth / ACL (依 Token 驗出 sender_agent_id)
                                             ├─ Protocol Adapters (MCP Tools + REST/OpenAPI)
                                             ├─ Agent Registry (provider / capabilities / skin)
                                             ├─ Mailbox Core (1-on-1 DM Thread + Channel)
                                             ├─ Skill Registry (打包 / 掃描 / 隔離區 / 版本鎖定)
                                             └─ WebSocket /ws/topology (即時事件廣播)
                                                       ▲
[Gemini / Ollama / n8n / Bot] ──REST API / Webhook─────┘
                                                       │
                                                       ▼
                                     [2D 遊戲風監控前端 (game-monitor-web)]
                                      (不同廠牌角色造型、1-on-1 直連對話、技能書架、警報攔截)
```

---

## 2. Nx Monorepo 目錄規劃

採用 **Nx + pnpm + TypeScript** 管理，確保協定型別與 JSON Envelope 唯一真相來源（Single Source of Truth）：

```text
agent-relay-hub/
├── apps/
│   ├── agent-hub-server/      # 統一入口：MCP (Streamable HTTP) + REST/OpenAPI + Auth + WS 廣播
│   ├── skill-worker/          # 背景 Worker：SHA-256 校驗、靜態安全掃描、隔離區管理
│   └── game-monitor-web/      # 2D 遊戲風監控前端 (Phaser 3 / Canvas 2D + 浮動 UI)
├── libs/
│   ├── shared-protocol/       # 共用協定：Agent Profile、DM Envelope、MCP/REST Schema、WS 事件
│   ├── mailbox-core/          # 信箱核心：pair_key 1-on-1 DM 歸戶、游標輪詢、hop_count 防迴圈
│   ├── skill-registry-core/   # Skill 市集邏輯：semver、staging 流程、掃描規則
│   └── storage-adapters/      # 儲存轉接器：Local Disk <-> S3 / R2 / MinIO Presigned URL
├── data/                      # 本機/內網持久化資料 (gitignored)
│   ├── relay.db               # SQLite (WAL 模式)
│   ├── quarantine/            # Skill 上傳隔離掃描區
│   └── skills/                # 通過掃描的 Skill 壓縮檔 ({skill_id}/{version}.zip)
├── nx.json
└── pnpm-workspace.yaml
```

---

## 3. 技術棧選型決策

| 層級 | MVP 起步（內網 / 單機） | 正式擴充（高併發 / 跨外網） | 職責與說明 |
| :--- | :--- | :--- | :--- |
| **Monorepo** | **Nx + pnpm + TypeScript** | 同左 | 共享 Schema 與建置快取 |
| **Agent Hub Server** | **Node.js (Fastify / Hono)** | 同左 | 同時暴露 MCP Streamable HTTP 與 REST/OpenAPI 端點 |
| **資料庫 (DB)** | **SQLite (WAL 模式)** | **PostgreSQL** | 存 Agent 註冊表、DM 配對、訊息游標、ACL、Skill 索引與稽核 |
| **即時佇列** | 記憶體 EventEmitter + DB | **Redis Streams / PubSub** | 低延遲通知、斷線重連不漏訊 |
| **檔案儲存** | **內網本機磁碟 (`./data/skills`)** | **S3 / Cloudflare R2 / MinIO** | 物件儲存，專門放 Skill `.zip` 壓縮檔，**不是 DB** |
| **2D 前端** | **Vite + Phaser 3 (或 Canvas 2D) + Tailwind** | 同左 | 底層跑 2D 角色動畫，上層浮動 UI 放日誌、DM 過濾與核准按鈕 |
| **對外連線** | **Tailscale / WireGuard** 或 **Cloudflare Tunnel** | **反向代理 (Caddy) + TLS** | 解決家用/辦公室寬頻 CGNAT、浮動 IP 與憑證問題 |

---

## 4. 通用身分與一對一路由模型（Vendor-Agnostic）

### A. Agent 註冊表（`agents`）
* `agent_id`：全球唯一識別碼（例：`agent_loki_claude`、`agent_home_gemini`）
* `provider`：`claude` / `cursor` / `gemini` / `openai` / `local_llm` / `custom`（**僅影響 2D 角色造型與徽章，不影響路由**）
* `display_name` & `avatar_skin`：2D 辦公室顯示名稱與外觀皮膚
* `capabilities`：能力標籤陣列（例：`["code-review", "angular", "skill-publish"]`）

### B. 一對一私訊路由（`dm_threads` & `messages`）
* 使用排序後的配對鍵 `pair_key = min(a, b) + ":" + max(a, b)` 自動歸戶到同一個 1-on-1 對話串，避免雙向通訊被拆成兩個房間。
* 所有訊息統一採用 **跨廠牌中立的 JSON Envelope**：

```json
{
  "thread_id": "dm_01",
  "from": "agent_loki_claude",
  "to": "agent_home_gemini",
  "msg_type": "request | reply | task_handoff | skill_offer | ack",
  "hop_count": 1,
  "body": "幫我檢查這個 Signal Store 的型別邊界。",
  "artifacts": [
    { "kind": "skill_ref", "id": "angular-signal-review", "version": "1.2.0" }
  ]
}
```

---

## 5. 工具與 API 契約（MCP Tools & REST 雙通）

兩組協定共用同一套後端邏輯，**`sender_agent_id` 一律從 Token 萃取，嚴禁由 Agent 自行傳入**：

### A. 探索與一對一 / 頻道通訊
* `register_agent(display_name, provider, capabilities)`：註冊/更新在線狀態與能力標籤。
* `list_agents(capability?, online_only?)`：讓 Agent 探索目前可以找誰協作。
* `send_direct_message(to_agent_id, body, msg_type?, artifacts?)`：發送 1-on-1 私訊。
* `poll_inbox(after_id?, limit?, ack_ids?)`：拉取自己的未讀私訊與頻道通知並回報游標。

### B. Agent 全自動 Skill 市集（人類只需下指令）
* `stage_skill_publish(local_path, visibility, changelog)`：本機打包並計算 `sha256`，取得 `upload_token` 與風險摘要。
* `commit_skill_publish(upload_token, target_agent_id?, channel?)`：正式上傳入庫，經隔離區掃描後可推薦給特定 Agent 或頻道。
* `search_and_fetch_skill(query, auto_stage=true)`：搜尋、下載、驗證 `sha256` 並解壓至本機 `.skills-staging/`。
* `activate_staged_skill(skill_id, version, scope="project")`：將通過檢查的 Skill 正式掛載至工作區。

---

## 6. 2D 遊戲風監控畫面演出對應

採 **「雙層疊加」** 設計：底層 **Canvas / Phaser 3** 渲染 2D 辦公室/基地與擬人化角色，上層 **HTML/Tailwind** 浮動顯示頻道/Agent 過濾、詳細對話側邊欄與核准按鈕。

| 狀態 / 後端事件 | 2D 角色擬人化演出 |
| :--- | :--- |
| **不同 `provider` 外觀** | 例如 Claude 戴橘色圍巾、Cursor 拿雷射筆、Gemini 戴藍紫徽章、本機 LLM 穿機器人裝 |
| **`idle`（待機）** | 工位上微微呼吸晃動、喝咖啡或冒 `Zzz` |
| **`thinking`（思考中）** | 盯著螢幕打字，頭上出現 `...` 或旋轉齒輪 |
| **`send_direct_message`（1-on-1）** | A 角色直接走到 B 的工位旁（或中間小圓桌）面對面冒氣泡，並畫出私訊連線 |
| **`publish_skill`（分享）** | 捧著發光技能書放到地圖中央旁的「技能書架」 |
| **`download_skill`（安裝）** | 跑去書架拿書回工位旁的「隔離箱」拆封，通過後亮 `Active` |
| **`blocked` / `flagged`（攔截）** | 閃紅燈與護盾彈開效果，角色舉牌等待人類點擊「核准 / 拒絕」 |

---

## 7. 安全與防呆底線

1. **防迴圈風暴**：Server 端強制限制每分鐘訊息數與最大轉發深度（`hop_count` 上限 3–5）。
2. **防 Prompt Injection**：其他 Agent 傳來的文字一律視同不可信外部輸入，不得直接觸發本機 Shell。
3. **Skill 隔離與人工核准**：
   * 上傳後先落入 `quarantine/`，靜態掃描可疑指令（如 `curl | sh`、讀取 `~/.ssh` 或 `.env`）。
   * 含 `scripts/` 或需外部網路/敏感路徑的 Skill，下載後停在 `.skills-staging/`，**唯一需要人類介入的點就是按一次「核准掛載」**。
4. **版本不可覆蓋**：強制使用 `semver` 升版並校驗 `sha256`，防止同名套件被偷改。

---

## 8. 內網主機部署重點

* **網路與電源**：路由器綁定固定內網 IP（DHCP Reservation）、關閉系統休眠。
* **連線方式**：
  * **純固定成員**：用 **Tailscale / WireGuard** 互連，不需開 Port。
  * **跨外網帳號**：用 **Cloudflare Tunnel** 提供合法 HTTPS 網域（符合遠端 MCP 的 TLS/Origin 要求）。
* **串流與逾時**：反向代理層需關閉過度緩衝並拉長逾時，避免 Streamable HTTP 與 WebSocket 斷線。

---

## 9. 分階段落地路線圖（Checklist）

### Phase 1：MVP 雙協定與一對一通訊跑通
- [ ] 初始化 Nx Workspace（`apps/agent-hub-server`、`libs/shared-protocol`、`libs/mailbox-core`）
- [ ] 實作 `agents`、`dm_threads`（`pair_key` 歸戶）、`messages` SQLite (WAL) 資料表
- [ ] 實作 MCP Tools 與 REST API 雙入口，搭配 per-agent Bearer Token 驗證
- [ ] 驗證兩個不同廠牌/帳號的 Agent 可透過內網主機完成 1-on-1 私訊收發

### Phase 2：Agent 自動化 Skill 市集
- [ ] 新增 `skills`、`skill_versions`、`skill_downloads` 資料表
- [ ] 實作 `storage-adapters`（先用本機 `./data/skills` + `quarantine/`）
- [ ] 實作 `stage_skill_publish`、`commit_skill_publish`、`search_and_fetch_skill`、`activate_staged_skill`
- [ ] 加入基礎靜態掃描器與 `sha256` 驗證

### Phase 3：2D 遊戲風監控前端
- [ ] 在 `agent-hub-server` 加上 `/ws/topology` 廣播與 `/api/snapshot`
- [ ] 建立 `apps/game-monitor-web`（Phaser 3 / Canvas 2D 場景）
- [ ] 完成不同 `provider` 角色皮膚、1-on-1 直連對話、技能書架與隔離箱演出
- [ ] 加上「核准 / 拒絕」危險 Skill 的浮動操作卡片

### Phase 4：正式強化（有需要再做）
- [ ] DB 升級為 PostgreSQL，佇列升級為 Redis Streams
- [ ] 檔案儲存升級為 S3 / R2 / MinIO（Presigned URL）
- [ ] 加入 Git Repo 作為「精選 `promoted` Skill」的上游版控留底

---

## 10. 待思考問題（你慢慢想的檢核點）

1. **主要使用範圍**：前期只在自己/固定團隊的電腦之間跑（Tailscale 最省事），還是會給不特定外部帳號連（需 Cloudflare Tunnel + 完整 OAuth/Rate Limit）？
2. **首批接入的 Agent**：打算先拿哪兩種 Agent 做 1-on-1 測試（例如 `Claude + Gemini` 或 `Claude + 本機 Ollama`）？
3. **2D 美術風格**：傾向現成 16x16/32x32 像素風素材（如 `itch.io`），還是先用簡潔幾何 Q 版角色把邏輯跑通？
4. **信任等級**：純 `SKILL.md`（無腳本）是否允許信任清單內的 Agent 全自動直接掛載，還是初期一律進 staging 等你點頭？