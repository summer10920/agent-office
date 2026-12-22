import { useCallback, useEffect, useState } from "react";
import type { SkillDetail, SkillSummary } from "@agent-office/shared";
import { api, errMsg, fmtTime } from "./api";
import { useApp } from "./ctx";
import { Confirm } from "./ui";

export function SkillBadges({ s }: { s: SkillSummary }) {
  return (
    <span className="badges">
      <span className={`chip ${s.reviewed ? "ok" : "warn"}`}>{s.reviewed ? "已審核" : "未審核"}</span>
      {s.has_scripts && <span className="chip danger-chip">含腳本</span>}
    </span>
  );
}

export function SkillsView() {
  const { me, toast } = useApp();
  const [query, setQuery] = useState("");
  const [skills, setSkills] = useState<SkillSummary[] | null>(null);
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [del, setDel] = useState<SkillSummary | null>(null);

  const load = useCallback(async (q: string) => {
    try {
      const r = await api<{ skills: SkillSummary[] }>(`/api/skills?query=${encodeURIComponent(q)}`);
      setSkills(r.skills);
    } catch (e) {
      toast(errMsg(e));
    }
  }, [toast]);

  useEffect(() => { void load(""); }, [load]);

  const open = async (id: string) => {
    try {
      setDetail(await api<SkillDetail>(`/api/skills/${encodeURIComponent(id)}`));
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const canDelete = (s: SkillSummary) => me.user.is_admin || s.contributor === me.user.user_name;

  const doDelete = async () => {
    const s = del;
    setDel(null);
    if (!s) return;
    try {
      await api(`/api/skills/${encodeURIComponent(s.id)}`, { method: "DELETE" });
      toast(`已刪除 ${s.id}`, "ok");
      setDetail(null);
      await load(query);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <form className="row" role="search" onSubmit={(e) => { e.preventDefault(); void load(query); }}>
          <label htmlFor="sk-q">搜尋書櫃</label>
          <input id="sk-q" className="grow" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="標題、id 或摘要" />
          <button type="submit">搜尋</button>
        </form>
        <p className="muted small">書櫃的 skill 由成員的 agent 上架。<strong>未審核的 skill 可能含有未經檢查的內容，使用前請自行閱讀。</strong></p>
      </section>

      {!skills && <p className="muted">載入中…</p>}
      {skills && skills.length === 0 && <p className="muted">沒有符合的 skill。</p>}
      {skills && skills.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>標題</th><th>id</th><th>摘要</th><th>貢獻者</th><th>更新時間</th><th>狀態</th></tr></thead>
            <tbody>
              {skills.map((s) => (
                <tr key={s.id}>
                  <td><button className="linkish" onClick={() => open(s.id)}>{s.title}</button></td>
                  <td className="mono">{s.id}</td>
                  <td>{s.summary}</td>
                  <td>{s.contributor}</td>
                  <td>{fmtTime(s.updated_at)}</td>
                  <td><SkillBadges s={s} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <section className="card" aria-label={`skill ${detail.id} 詳細`}>
          <div className="row between">
            <h2>{detail.title} <span className="mono muted small">{detail.id}</span></h2>
            <div className="row">
              {canDelete(detail) && <button className="danger" onClick={() => setDel(detail)}>刪除</button>}
              <button onClick={() => setDetail(null)}>關閉</button>
            </div>
          </div>
          <p>{detail.summary}</p>
          <p className="muted small">貢獻者 {detail.contributor}　建立 {fmtTime(detail.created_at)}　更新 {fmtTime(detail.updated_at)}　<SkillBadges s={detail} /></p>
          {detail.warning && <p className="warning-box" role="alert">{detail.warning}</p>}
          {detail.files.map((f) => (
            <details key={f.path} className="file">
              <summary className="mono">{f.path}</summary>
              <pre className="mono snippet">{f.content}</pre>
            </details>
          ))}
        </section>
      )}

      {del && (
        <Confirm title={`刪除 ${del.id}？`} message="這個 skill 會從書櫃移除，id 會被保留一段時間。這個動作無法復原。" confirmLabel="刪除" onConfirm={doDelete} onCancel={() => setDel(null)} />
      )}
    </div>
  );
}
