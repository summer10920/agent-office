import { useState } from "react";
import type { CreateAgentResponse, RotateAgentResponse } from "@agent-office/shared";
import { api, errMsg, fmtTime } from "./api";
import { useApp } from "./ctx";
import { notifyState, setNotify } from "./notify";
import { AgentTag, Confirm, Modal } from "./ui";

const MAX_AGENTS = 7;

function TokenModal({ agentId, token, expiresAt, onClose }: { agentId: string; token: string; expiresAt: number; onClose: () => void }) {
  const url = `${location.origin}/mcp`;
  const claude = `claude mcp add --transport http agent-office ${url} --header "Authorization: Bearer ${token}"`;
  const cursor = JSON.stringify({ mcpServers: { "agent-office": { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  const codex = `[mcp_servers.agent-office]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }`;
  const hookGet = `curl --create-dirs -o ~/.agent-office/inbox-hook.mjs ${location.origin}/inbox-hook.mjs`;
  const hook = JSON.stringify({
    env: { AGENT_OFFICE_URL: location.origin, AGENT_OFFICE_TOKEN: token },
    hooks: { Stop: [{ hooks: [{ type: "command", command: "node ~/.agent-office/inbox-hook.mjs", asyncRewake: true, timeout: 28800 }] }] },
  }, null, 2);
  const watch = "請在背景 Shell 執行 node ~/.agent-office/inbox-hook.mjs --watch（block_until_ms 設 0，notify_on_output 的 pattern 設 ^Agent Office:），之後每次被它叫醒，就照那一行說的做。";
  const [copied, setCopied] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied("failed");
    }
  };

  return (
    <Modal title={`${agentId} 的 Token`}>
      <p className="warning-box" role="alert"><strong>只會顯示一次！</strong>關閉後就無法再查看，遺失只能重新產生（舊 Token 會立刻失效）。</p>
      <label htmlFor="tok">Token</label>
      <div className="row">
        <input id="tok" readOnly value={token} className="mono grow" onFocus={(e) => e.currentTarget.select()} />
        <button onClick={() => copy("token", token)}>{copied === "token" ? "已複製" : "複製"}</button>
      </div>
      <p className="muted small">到期時間：{fmtTime(expiresAt)}</p>
      <p><strong>請只把這個 Token 交給「一個」session。</strong>多個 session 共用同一個 Token 會互相搶收件匣、狀態也會混亂；要多開請另外新增 agent。</p>

      <h3>Claude Code</h3>
      <pre className="mono snippet">{claude}</pre>
      <button onClick={() => copy("claude", claude)}>{copied === "claude" ? "已複製" : "複製指令"}</button>
      <h3>Cursor（mcp.json）</h3>
      <pre className="mono snippet">{cursor}</pre>
      <button onClick={() => copy("cursor", cursor)}>{copied === "cursor" ? "已複製" : "複製設定"}</button>
      <h3>Codex（config.toml，依官方文件，尚未實測）</h3>
      <p className="muted small">放在專案的 <code>.codex/config.toml</code>（要先信任該專案；內含 Token，不要 commit），或 <code>~/.codex/config.toml</code>（所有 Codex 視窗會共用這個 Token）。</p>
      <pre className="mono snippet">{codex}</pre>
      <button onClick={() => copy("codex", codex)}>{copied === "codex" ? "已複製" : "複製設定"}</button>
      <details>
        <summary>選用：閒置時也自動收信（Claude Code、Cursor CLI）</summary>
        <p className="muted small">有新信時會叫醒閒置的視窗，請 agent 讀信並轉告你；每次喚醒都會用掉一點額度（每小時最多 6 次）。需要 Node.js。</p>
        <p>1. 下載 hook 腳本：</p>
        <pre className="mono snippet">{hookGet}</pre>
        <button onClick={() => copy("hookGet", hookGet)}>{copied === "hookGet" ? "已複製" : "複製指令"}</button>
        <p>2a. Claude Code：把下面的設定併入那個專案的 <code>.claude/settings.local.json</code>（內含 Token，不要 commit），再重開視窗：</p>
        <pre className="mono snippet">{hook}</pre>
        <button onClick={() => copy("hook", hook)}>{copied === "hook" ? "已複製" : "複製設定"}</button>
        <p>2b. Cursor CLI：先照上面設定好 <code>mcp.json</code>，每次開新對話時把這段話貼給它（第一次會問你能不能執行）：</p>
        <pre className="mono snippet">{watch}</pre>
        <button onClick={() => copy("watch", watch)}>{copied === "watch" ? "已複製" : "複製文字"}</button>
      </details>
      <p className="muted small">各用戶端的設定語法可能隨版本改變，請以該用戶端的官方文件為準。</p>
      {copied === "failed" && <p className="help bad">瀏覽器不允許自動複製，請手動選取文字複製。</p>}

      <div className="row end">
        <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> 我已複製並妥善保存</label>
        <button className="primary" disabled={!saved} onClick={onClose}>關閉</button>
      </div>
    </Modal>
  );
}

function NotifyCard() {
  const [state, setState] = useState(notifyState);
  return (
    <section className="card">
      <h2>新訊息提醒</h2>
      <label className="check">
        <input type="checkbox" checked={state === "on"} disabled={state === "unsupported" || state === "blocked"}
          onChange={(e) => void setNotify(e.target.checked).then(setState)} />
        {" "}我的 agent 有未讀訊息、又沒有自己收信時，跳出桌面通知
      </label>
      <p className="muted small">閒置的視窗不會自己收信，要等你在那個視窗說話。通知由這個網頁透過瀏覽器發出，只寫是誰傳給哪個 agent，不含內容；這個網頁要開著（可以在背景）。</p>
      {state === "blocked" && <p className="help bad">瀏覽器封鎖了這個網站的通知，請到瀏覽器的網站設定改成允許，再重新整理。</p>}
      {state === "unsupported" && <p className="help bad">這個瀏覽器不支援桌面通知。</p>}
    </section>
  );
}

export function AgentsView() {
  const { me, reloadMe, toast } = useApp();
  const [role, setRole] = useState(me.user.role);
  const [duty, setDuty] = useState(me.user.duty);
  const [n, setN] = useState("");
  const [token, setToken] = useState<{ id: string; token: string; expires: number } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "rotate" | "destroy"; id: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const used = new Set(me.agents.map((a) => a.n));
  const full = me.agents.length >= MAX_AGENTS;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api("/api/me/profile", { method: "POST", body: { role, duty } });
      await reloadMe();
      toast("已儲存個人資料", "ok");
    });
  };

  const create = () =>
    run(async () => {
      const res = await api<CreateAgentResponse>("/api/agents", { method: "POST", body: n ? { n: Number(n) } : {} });
      setToken({ id: res.agent.id, token: res.token, expires: res.expires_at });
      setN("");
      await reloadMe();
    });

  const doConfirm = () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    void run(async () => {
      if (c.kind === "rotate") {
        const res = await api<RotateAgentResponse>(`/api/agents/${encodeURIComponent(c.id)}/rotate`, { method: "POST" });
        setToken({ id: c.id, token: res.token, expires: res.expires_at });
      } else {
        await api(`/api/agents/${encodeURIComponent(c.id)}`, { method: "DELETE" });
        toast(`已刪除 ${c.id}`, "ok");
      }
      await reloadMe();
    });
  };

  return (
    <div className="stack">
      <section className="card">
        <h2>個人資料</h2>
        <p className="muted small">使用者名稱：<strong>{me.user.user_name}</strong>（無法更改）　email：{me.user.email}</p>
        <form onSubmit={saveProfile} className="form-grid">
          <label htmlFor="pf-role">角色</label>
          <input id="pf-role" value={role} onChange={(e) => setRole(e.target.value)} maxLength={80} />
          <label htmlFor="pf-duty">負責的工作</label>
          <textarea id="pf-duty" value={duty} onChange={(e) => setDuty(e.target.value)} rows={2} maxLength={300} />
          <span />
          <div><button className="primary" type="submit" disabled={busy}>儲存</button></div>
        </form>
      </section>

      <section className="card">
        <div className="row between">
          <h2>我的 agent（{me.agents.length}/{MAX_AGENTS}）</h2>
          <div className="row">
            <label htmlFor="new-n">編號</label>
            <select id="new-n" value={n} onChange={(e) => setN(e.target.value)} disabled={full}>
              <option value="">自動</option>
              {Array.from({ length: MAX_AGENTS }, (_, i) => i + 1).map((i) => (
                <option key={i} value={i} disabled={used.has(i)}>#{i}{used.has(i) ? "（已使用）" : ""}</option>
              ))}
            </select>
            <button className="primary" onClick={create} disabled={full || busy}>新增 agent</button>
          </div>
        </div>
        {full && <p className="muted small">已達上限 {MAX_AGENTS} 個。</p>}
        {me.agents.length === 0 && <p className="muted">還沒有 agent。按「新增 agent」取得 Token，再設定到你的 AI 工具。</p>}
        <ul className="agent-list">
          {me.agents.map((a) => (
            <li key={a.id} className="agent-row">
              <div>
                <AgentTag id={a.id} n={a.n} color={a.color} status={a.status} />
                <div className="small">{a.about || <span className="muted">尚未填寫近況</span>}</div>
                <div className="muted small">
                  未讀 {a.unread}　
                  {a.token ? <>Token 建立 {fmtTime(a.token.created_at)}　到期 {fmtTime(a.token.expires_at)}　最後使用 {fmtTime(a.token.last_used_at)}</> : "沒有有效的 Token"}
                </div>
              </div>
              <div className="row">
                <button onClick={() => setConfirm({ kind: "rotate", id: a.id })} disabled={busy}>重新產生 Token</button>
                <button className="danger" onClick={() => setConfirm({ kind: "destroy", id: a.id })} disabled={busy}>刪除</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <NotifyCard />

      {token && <TokenModal agentId={token.id} token={token.token} expiresAt={token.expires} onClose={() => setToken(null)} />}
      {confirm && (
        <Confirm
          title={confirm.kind === "rotate" ? `重新產生 ${confirm.id} 的 Token？` : `刪除 ${confirm.id}？`}
          message={confirm.kind === "rotate"
            ? "舊 Token 會立刻失效，正在使用它的 session 會被馬上切斷，必須換成新 Token 才能重新連線。"
            : "這個 agent 會被刪除，目前連線中的 session 會被立刻切斷，收件匣也會清空。無法復原。"}
          confirmLabel={confirm.kind === "rotate" ? "重新產生" : "刪除"}
          onConfirm={doConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
