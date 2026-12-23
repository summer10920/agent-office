import { useEffect, useState } from "react";
import { MAX_SKILL_CATEGORIES, SKILL_CATEGORIES, type SkillCategory, type SkillDetail, type SkillSummary } from "@agent-office/shared";
import { api, errMsg, fmtSince, fmtTime } from "./api";
import { useApp } from "./ctx";
import { Confirm, CopyLine } from "./ui";
import { GameWindow } from "./GameWindow";
import { BookIcon, CATEGORY_IDS, CategoryDot, CategoryTags, SkillBadges, heldState } from "./SkillBook";

/** Picks categories in order: the first one decides the look of the book. */
function CategoryEditor({ value, onSave, onCancel }: { value: SkillCategory[]; onSave(v: SkillCategory[]): void; onCancel(): void }) {
  const [picked, setPicked] = useState(value);
  return (
    <div className="chips" role="group" aria-label={`分類，最多 ${MAX_SKILL_CATEGORIES} 個，第一個決定書皮顏色`}>
      {CATEGORY_IDS.map((c) => {
        const at = picked.indexOf(c);
        return (
          <button key={c} className={`chip-btn ${at >= 0 ? "on" : ""}`} aria-pressed={at >= 0} disabled={at < 0 && picked.length >= MAX_SKILL_CATEGORIES}
            onClick={() => setPicked(at >= 0 ? picked.filter((x) => x !== c) : [...picked, c])}>
            <CategoryDot category={c} />{SKILL_CATEGORIES[c]}{at >= 0 ? ` ${at + 1}` : ""}
          </button>
        );
      })}
      <span className="chip-sep" aria-hidden="true" />
      <button className="chip-btn" onClick={() => onSave(picked)}>儲存</button>
      <button className="chip-btn" onClick={onCancel}>取消</button>
      <span className="inv-note">最多 {MAX_SKILL_CATEGORIES} 個，第一個決定書皮顏色。</span>
    </div>
  );
}

/** One skill book. `skill` comes from the shelf list; the files are loaded here. */
export function SkillWindow({ skill, onClose, onChanged }: { skill: SkillSummary; onClose(): void; onChanged(): Promise<void> }) {
  const { me, toast } = useApp();
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const path = `/api/skills/${encodeURIComponent(skill.id)}`;
  const mine = skill.contributor === me.user.user_name;
  const held = heldState(skill);

  useEffect(() => {
    let stale = false;
    api<SkillDetail>(path)
      .then((d) => { if (!stale) setDetail(d); })
      .catch((e) => { if (!stale) toast(errMsg(e)); });
    return () => { stale = true; };
  }, [path, skill.sha, toast]);

  const saveCategories = async (categories: SkillCategory[]) => {
    try {
      await api(path, { method: "PATCH", body: { categories } });
      setEditing(false);
      await onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const remove = async () => {
    setDeleting(false);
    try {
      await api(path, { method: "DELETE" });
      toast(`已刪除 ${skill.id}`, "ok");
      onClose();
      await onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const main = detail?.files.find((f) => f.path === "SKILL.md");
  const others = detail?.files.filter((f) => f !== main) ?? [];
  return (
    <>
      <GameWindow title={`技能書 · ${skill.id}`} onClose={onClose}>
        <div className="inv inv-detail" aria-live="polite">
          <div className="detail-head">
            <span className="detail-icon"><BookIcon categories={skill.categories} /></span>
            <div className="grow">
              <h3 className="mono skill-title">{skill.id}</h3>
              {skill.title && skill.title !== skill.id && <p className="inv-note">{skill.title}</p>}
              {!editing && (
                <p className="cat-line">
                  <CategoryTags categories={skill.categories} />
                  {(mine || me.user.is_admin) && <button className="small-btn" onClick={() => setEditing(true)}>改分類</button>}
                </p>
              )}
            </div>
            {mine && <button className="danger" onClick={() => setDeleting(true)}>刪除</button>}
          </div>
          {editing && <CategoryEditor value={skill.categories} onSave={(v) => void saveCategories(v)} onCancel={() => setEditing(false)} />}
          {!detail && <p className="inv-note">載入中…</p>}
          {detail && (
            <>
              <div className="desc-block">
                <h4>Description</h4>
                {detail.summary ? <p>{detail.summary}</p> : <p className="muted">（沒有填寫 description）</p>}
              </div>
              <dl className="meta-strip">
                <div><dt>貢獻者</dt><dd>{detail.contributor}</dd></div>
                <div><dt>建立</dt><dd>{fmtTime(detail.created_at)}</dd></div>
                <div><dt>更新</dt><dd>{fmtTime(detail.updated_at)}</dd></div>
                <div><dt>審核</dt><dd><SkillBadges s={detail} /></dd></div>
                <div><dt>sha</dt><dd className="mono">{detail.sha ? detail.sha.slice(0, 7) : "—"}</dd></div>
              </dl>
              {!detail.reviewed && <p className="warning-box">站長還沒看過這個版本{detail.has_scripts ? "，而且含有腳本" : ""}。使用前請先讀過內容。</p>}
              <div className="howto">
                <h4>{held === "none" ? "放進背包" : "在我的背包裡"}</h4>
                {skill.copies && skill.copies.length > 0 && (
                  <ul className="copies">
                    {skill.copies.map((c) => (
                      <li key={c.agent}><strong>{c.agent}</strong>　{c.current ? "目前版本" : "舊版，書櫃已有新版"}　<span className="small">{fmtSince(c.at)}取用或上架</span></li>
                    ))}
                  </ul>
                )}
                <p>請對你的 agent 說：</p>
                <CopyLine text={`${held === "old" ? "重新取用" : "取用"}書櫃的 skill「${skill.id}」`} />
              </div>
              {main && (
                <div className="preview">
                  <h4 className="mono">SKILL.md（唯讀預覽）</h4>
                  <pre className="mono snippet preview-box" tabIndex={0}>{main.content}</pre>
                </div>
              )}
              {others.filter((f) => !f.path.startsWith(".")).map((f) => (
                <details key={f.path} className="file">
                  <summary className="mono">{f.path}</summary>
                  <pre className="mono snippet preview-box" tabIndex={0}>{f.content}</pre>
                </details>
              ))}
            </>
          )}
        </div>
      </GameWindow>
      {deleting && (
        <Confirm title={`刪除 ${skill.id}？`} message="這個 skill 會從書櫃移除，無法復原。這個 id 會替你保留（只有你可以再次使用）。" confirmLabel="刪除" onConfirm={remove} onCancel={() => setDeleting(false)} />
      )}
    </>
  );
}
