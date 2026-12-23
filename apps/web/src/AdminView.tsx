import { useCallback, useEffect, useState } from "react";
import type { AdminOverview, SkillSummary } from "@agent-office/shared";
import { api, errMsg, fmtTime, STATUS_ZH } from "./api";
import { useApp } from "./ctx";
import { Confirm } from "./ui";
import { SkillBadges } from "./SkillsView";

interface Pending { title: string; message: string; label: string; run: () => Promise<unknown> }

function prettyDetail(s: string): string {
  try {
    return JSON.stringify(JSON.parse(s));
  } catch {
    return s;
  }
}

export function AdminView() {
  const { toast } = useApp();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<AdminOverview>("/api/admin/overview"));
      setSkills((await api<{ skills: SkillSummary[] }>("/api/skills")).skills);
    } catch (e) {
      toast(errMsg(e));
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, okMsg?: string) => {
    try {
      await fn();
      if (okMsg) toast(okMsg, "ok");
    } catch (e) {
      toast(errMsg(e));
    }
    await load();
  };

  const ask = (p: Pending) => setPending(p);
  const post = (path: string) => api(path, { method: "POST" });
  const enc = encodeURIComponent;

  if (!data) return <p className="muted">載入中…</p>;

  return (
    <div className="stack">
      <section className="card">
        <h2>白名單</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); const v = email.trim(); if (!v) return; setEmail(""); void act(() => api("/api/admin/allowlist", { method: "POST", body: { email: v } }), `已加入 ${v}`); }}>
          <label htmlFor="al-email">新增 email</label>
          <input id="al-email" type="email" className="grow" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="primary" type="submit">加入</button>
        </form>
        <ul className="plain">
          {data.allowlist.map((a) => (
            <li key={a.email} className="row between">
              <span>{a.email} <span className="muted small">由 {a.added_by} 於 {fmtTime(a.added_at)} 加入</span></span>
              <button className="danger" onClick={() => ask({ title: `移除 ${a.email}？`, message: "移除後這個 email 無法再登入；已建立的帳號會立刻停用，所有 agent 的 Token 會被撤銷、連線立即切斷（管理員帳號不受影響）。重新加入白名單會恢復帳號，但要重新產生 Token。", label: "移除", run: () => act(() => api(`/api/admin/allowlist?email=${enc(a.email)}`, { method: "DELETE" })) })}>移除</button>
            </li>
          ))}
          {data.allowlist.length === 0 && <li className="muted">白名單是空的。</li>}
        </ul>
      </section>

      <section className="card">
        <h2>使用者與 agent</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>使用者</th><th>角色</th><th>agent</th><th>操作</th></tr></thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className={u.disabled ? "dim" : ""}>
                  <td>{u.user_name ?? <span className="muted">（尚未命名）</span>}<div className="muted small">{u.email}</div>
                    {u.is_admin && <span className="chip">管理員</span>} {u.disabled && <span className="chip warn">已停用</span>}</td>
                  <td>{u.role}</td>
                  <td>
                    {u.agents.length === 0 && <span className="muted">—</span>}
                    {u.agents.map((a) => (
                      <div key={a.id} className="row">
                        <span className="mono">{a.id}</span> <span className="chip">{STATUS_ZH[a.status]}</span>
                        <span className="muted small">{a.token ? `Token 到期 ${fmtTime(a.token.expires_at)}` : "無 Token"}</span>
                        {a.token && <button className="danger small-btn" onClick={() => ask({ title: `撤銷 ${a.id} 的 Token？`, message: "這個 agent 的連線會被立即切斷，Token 立刻失效。", label: "撤銷", run: () => act(() => post(`/api/admin/agents/${enc(a.id)}/revoke`), `已撤銷 ${a.id}`) })}>撤銷 Token</button>}
                      </div>
                    ))}
                  </td>
                  <td>
                    {!u.disabled && !u.is_admin && <button className="danger" onClick={() => ask({ title: `停用 ${u.user_name ?? u.email}？`, message: "這位使用者無法再登入，所有 agent 的 Token 會被撤銷、連線立即切斷。", label: "停用", run: () => act(() => post(`/api/admin/users/${enc(u.id)}/disable`), "已停用使用者") })}>停用使用者</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>書櫃管理</h2>
        {skills.length === 0 && <p className="muted">書櫃是空的。</p>}
        <ul className="plain">
          {skills.map((s) => (
            <li key={s.id} className="row between">
              <span><strong>{s.title}</strong> <span className="mono muted small">{s.id}</span> <span className="muted small">by {s.contributor}</span> <SkillBadges s={s} /></span>
              <span className="row">
                {!s.reviewed && <button onClick={() => void act(() => post(`/api/admin/skills/${enc(s.id)}/review`), "已標記為已審核")}>標記已審核</button>}
                <button className="danger" onClick={() => ask({ title: `下架 ${s.id}？`, message: "這個 skill 會從書櫃移除。", label: "下架", run: () => act(() => api(`/api/skills/${enc(s.id)}`, { method: "DELETE" }), `已下架 ${s.id}`) })}>下架</button>
              </span>
            </li>
          ))}
        </ul>
        <h3>已刪除的 id（保留中）</h3>
        <ul className="plain">
          {data.tombstones.map((t) => (
            <li key={t.id} className="row between">
              <span className="mono">{t.id} <span className="muted small">原擁有者 {t.owner}，刪除於 {fmtTime(t.deleted_at)}</span></span>
              <button onClick={() => ask({ title: `釋出 ${t.id}？`, message: "釋出後任何人都可以使用這個 id 上架新的 skill。", label: "釋出", run: () => act(() => post(`/api/admin/skills/${enc(t.id)}/release`), `已釋出 ${t.id}`) })}>釋出 id</button>
            </li>
          ))}
          {data.tombstones.length === 0 && <li className="muted">沒有。</li>}
        </ul>
      </section>

      <section className="card">
        <h2>稽核紀錄（最新 100 筆）</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>時間</th><th>操作者</th><th>類型</th><th>內容</th></tr></thead>
            <tbody>
              {data.audit.slice(0, 100).map((a) => (
                <tr key={a.id}>
                  <td className="nowrap">{fmtTime(a.at)}</td>
                  <td>{a.actor}</td>
                  <td className="mono">{a.type}</td>
                  <td className="mono small wrap-any">{prettyDetail(a.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {pending && (
        <Confirm title={pending.title} message={pending.message} confirmLabel={pending.label}
          onConfirm={() => { const p = pending; setPending(null); void p.run(); }} onCancel={() => setPending(null)} />
      )}
    </div>
  );
}
