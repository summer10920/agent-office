import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SkillDetail, SkillSummary } from "@agent-office/shared";
import { api, errMsg, fmtTime } from "./api";
import { useApp } from "./ctx";
import { Confirm } from "./ui";
import { GameWindow } from "./GameWindow";

export function SkillBadges({ s }: { s: SkillSummary }) {
  return (
    <span className="badges">
      <span className={`chip ${s.reviewed ? "ok" : "warn"}`}>{s.reviewed ? "已審核" : "未審核"}</span>
      {s.has_scripts && <span className="chip danger-chip">含腳本</span>}
    </span>
  );
}

function relTime(v: string): string {
  const t = new Date(v).getTime();
  if (isNaN(t)) return v;
  const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (sec < 60) return "剛剛";
  if (sec < 3600) return `${Math.floor(sec / 60)} 分鐘前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小時前`;
  return `${Math.floor(sec / 86400)} 天前`;
}

/** The API truncates `summary` to 200 chars; recover the full frontmatter description from SKILL.md. */
function fullDescription(d: SkillDetail): string {
  const md = d.files.find((f) => f.path === "SKILL.md")?.content ?? "";
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (fm) {
    const lines = fm[1]!.split(/\r?\n/);
    const i = lines.findIndex((l) => /^description\s*:/.test(l));
    if (i >= 0) {
      let first = lines[i]!.replace(/^description\s*:\s*/, "");
      const parts: string[] = [];
      for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]!); j++) parts.push(lines[j]!.trim());
      if (/^[>|][+-]?$/.test(first)) first = "";
      const text = [first.replace(/^["']|["']$/g, ""), ...parts].filter(Boolean).join(" ").trim();
      if (text) return text;
    }
  }
  return d.summary;
}

// ---------- original pixel skill-book icon, tinted from the skill id ----------
const BOOK = [".dddddd.", "d+#####d", "d+#aa##d", "d+#aa##d", "d+#####d", "d+####ad", "dppppppd", ".dddddd."];

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

function BookIcon({ id, size }: { id: string; size: number }) {
  const h = hash(id);
  const hue = h % 360;
  const light = 40 + ((h >>> 9) % 3) * 5;
  const colors: Record<string, string> = {
    "#": `hsl(${hue} 55% ${light}%)`,
    "+": `hsl(${hue} 55% ${light - 15}%)`,
    a: `hsl(${(hue + 150) % 360} 80% 70%)`,
    p: "#f3ead2",
    d: "#1a1020",
  };
  const rects: React.ReactNode[] = [];
  BOOK.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== ".") rects.push(<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={colors[c]} />);
  }));
  return <svg className="item-icon" width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">{rects}</svg>;
}

function CornerBadge({ s }: { s: SkillSummary }) {
  return (
    <>
      <span className={`corner ${s.reviewed ? "ok" : "bad"}`} aria-hidden="true">{s.reviewed ? "✓" : "!"}</span>
      {s.has_scripts && <span className="corner gear" aria-hidden="true">⚙</span>}
    </>
  );
}

const MIN_ROWS = 8;

export function SkillsView() {
  const { me, toast } = useApp();
  const [query, setQuery] = useState("");
  const [skills, setSkills] = useState<SkillSummary[] | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [focusIdx, setFocusIdx] = useState(0);
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [del, setDel] = useState<SkillSummary | null>(null);
  const [cols, setCols] = useState(12);
  const [filter, setFilter] = useState<"all" | "mine" | "unrev" | "rev">("all");
  const [sort, setSort] = useState<"new" | "name">("new");
  const [open, setOpen] = useState(false);
  const [tip, setTip] = useState<{ s: SkillSummary; x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (q: string) => {
    try {
      const r = await api<{ skills: SkillSummary[] }>(`/api/skills?query=${encodeURIComponent(q)}`);
      setSkills(r.skills);
      setSelId((cur) => (cur && r.skills.some((x) => x.id === cur) ? cur : r.skills[0]?.id ?? null));
      setFocusIdx(0);
    } catch (e) {
      toast(errMsg(e));
    }
  }, [toast]);

  useEffect(() => { void load(""); }, [load]);

  useEffect(() => {
    if (!selId || !open) { setDetail(null); return; }
    let stale = false;
    api<SkillDetail>(`/api/skills/${encodeURIComponent(selId)}`)
      .then((d) => { if (!stale) setDetail(d); })
      .catch((e) => { if (!stale) toast(errMsg(e)); });
    return () => { stale = true; };
  }, [selId, open, toast]);

  // Track how many columns the CSS grid currently has (for 2-D arrow navigation and empty slots).
  useLayoutEffect(() => {
    const g = gridRef.current;
    if (!g) return;
    const measure = () => setCols(Math.max(1, getComputedStyle(g).gridTemplateColumns.split(" ").length));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(g);
    return () => ro.disconnect();
  }, []);

  const canDelete = (s: SkillSummary) => s.contributor === me.user.user_name;

  const doDelete = async () => {
    const s = del;
    setDel(null);
    if (!s) return;
    try {
      await api(`/api/skills/${encodeURIComponent(s.id)}`, { method: "DELETE" });
      toast(`已刪除 ${s.id}`, "ok");
      setDetail(null);
      setOpen(false);
      await load(query);
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const list = (skills ?? [])
    .filter((x) => filter === "all" || (filter === "mine" ? x.contributor === me.user.user_name : filter === "rev" ? x.reviewed : !x.reviewed))
    .sort((a, b) => (sort === "name" ? a.id.localeCompare(b.id) : b.updated_at.localeCompare(a.updated_at)));
  const total = Math.max(MIN_ROWS * cols, Math.ceil(list.length / cols) * cols);
  const empties = Math.max(0, total - list.length);

  const moveFocus = (i: number) => {
    setFocusIdx(i);
    gridRef.current?.querySelector<HTMLElement>(`[data-idx="${i}"]`)?.focus();
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    if (list.length === 0) return;
    let i = focusIdx;
    switch (e.key) {
      case "ArrowRight": i += 1; break;
      case "ArrowLeft": i -= 1; break;
      case "ArrowDown": i += cols; break;
      case "ArrowUp": i -= cols; break;
      case "Home": i = 0; break;
      case "End": i = list.length - 1; break;
      default: return;
    }
    e.preventDefault();
    if (i >= 0 && i < list.length) moveFocus(i);
  };

  const showTip = (s: SkillSummary, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const w = Math.min(320, window.innerWidth - 16);
    const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    setTip({ s, x, y: r.bottom + 8 });
  };

  const main = detail?.files.find((f) => f.path === "SKILL.md");
  const others = detail?.files.filter((f) => f !== main) ?? [];
  const desc = detail ? fullDescription(detail) : "";
  return (
    <div className="inv">
      <form className="inv-search" role="search" onSubmit={(e) => { e.preventDefault(); void load(query); }}>
        <label htmlFor="sk-q">搜尋書櫃</label>
        <input id="sk-q" className="slot-input grow" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="標題、id 或描述" />
        <button type="submit">搜尋</button>
      </form>
      <p className="inv-note"><strong>未審核的 skill 可能含有未經檢查的內容，使用前請自行閱讀。</strong>　<span aria-hidden="true">! 未審核（書本蒙塵）　✓ 已審核（書本發光）　⚙ 含腳本</span></p>

      <div className="chips" role="group" aria-label="篩選與排序">
        {([["all", "全部"], ["mine", "我的"], ["unrev", "未審核"], ["rev", "已審核"]] as const).map(([k, l]) => (
          <button key={k} className={`chip-btn ${filter === k ? "on" : ""}`} aria-pressed={filter === k} onClick={() => { setFilter(k); setFocusIdx(0); }}>{l}</button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        {([["new", "最新"], ["name", "名稱"]] as const).map(([k, l]) => (
          <button key={k} className={`chip-btn ${sort === k ? "on" : ""}`} aria-pressed={sort === k} onClick={() => { setSort(k); setFocusIdx(0); }}>排序：{l}</button>
        ))}
        <span className="inv-note">{list.length} 本</span>
      </div>
      {!skills && <p className="inv-note">載入中…</p>}
      <div className="inv-scroll"><div className="inv-grid" ref={gridRef} role="grid" aria-label="書櫃：每格是一本 skill 技能書，可用方向鍵移動，Enter 開啟" onKeyDown={onGridKey} onMouseLeave={() => setTip(null)}>
        {list.map((s, i) => (
          <div role="gridcell" key={s.id} className="slot-cell">
            <button
              data-idx={i}
              className={`slot ${s.reviewed ? "rev" : "unrev"} ${s.id === selId ? "sel" : ""}`}
              tabIndex={i === focusIdx ? 0 : -1}
              aria-label={`${s.id}，${s.reviewed ? "已審核" : "未審核"}${s.has_scripts ? "，含腳本" : ""}`}
             
              onClick={() => { setSelId(s.id); setFocusIdx(i); setOpen(true); }}
              onMouseEnter={(e) => showTip(s, e.currentTarget)}
              onFocus={(e) => { setFocusIdx(i); showTip(s, e.currentTarget); }}
              onBlur={() => setTip(null)}
            >
              <BookIcon id={s.id} size={40} />
              <CornerBadge s={s} />
            </button>
          </div>
        ))}
        {Array.from({ length: empties }, (_, i) => <div key={`e${i}`} className="slot empty" aria-hidden="true" />)}
      </div></div>
      {skills && skills.length === 0 && <p className="inv-note">沒有符合的 skill。</p>}

      {tip && (
        <div className="tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          <div className="tt-name">{tip.s.id}</div>
          <div className={tip.s.reviewed ? "tt-ok" : "tt-bad"}>{tip.s.reviewed ? "已審核" : "未審核"}{tip.s.has_scripts ? "・含腳本" : ""}</div>
          <div className="tt-desc">{tip.s.summary || "（沒有填寫 description）"}</div>
          <div className="tt-meta">{tip.s.contributor}・{relTime(tip.s.updated_at)}</div>
        </div>
      )}

      {open && selId && (
        <GameWindow title={`技能書 · ${selId}`} onClose={() => setOpen(false)}>
          <div className="inv inv-detail" aria-live="polite">
            {!detail && <p className="inv-note">載入中…</p>}
            {detail && (
              <>
                <div className="detail-head">
                  <span className="detail-icon"><BookIcon id={detail.id} size={64} /></span>
                  <div className="grow">
                    <h3 className="mono skill-title">{detail.id}</h3>
                    {detail.title && detail.title !== detail.id && <p className="inv-note">{detail.title}</p>}
                  </div>
                  {canDelete(detail) && <button className="danger" onClick={() => setDel(detail)}>刪除</button>}
                </div>
                <div className="desc-block">
                  <h4>Description</h4>
                  {desc ? <p>{desc}</p> : <p className="muted">（沒有填寫 description）</p>}
                </div>
                <dl className="meta-strip">
                  <div><dt>貢獻者</dt><dd>{detail.contributor}</dd></div>
                  <div><dt>建立</dt><dd>{fmtTime(detail.created_at)}</dd></div>
                  <div><dt>更新</dt><dd>{fmtTime(detail.updated_at)}</dd></div>
                  <div><dt>審核</dt><dd><SkillBadges s={detail} /></dd></div>
                  <div><dt>sha</dt><dd className="mono">{detail.sha ? detail.sha.slice(0, 7) : "—"}</dd></div>
                </dl>
                {detail.warning && <p className="warning-box" role="alert">{detail.warning}</p>}
                <div className="howto">
                  <h4>How to use this skill</h4>
                  <p>請對你的 agent 說：<strong>取用書櫃的 skill「{detail.id}」</strong></p>
                  <p className="small">agent 會呼叫 MCP 工具 <code className="mono">search_and_fetch_skill</code>，參數 <code className="mono">skill_id = {detail.id}</code>。</p>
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
      )}

      {del && (
        <Confirm title={`刪除 ${del.id}？`} message="這個 skill 會從書櫃移除，無法復原。這個 id 會替你保留（只有你可以再次使用）。" confirmLabel="刪除" onConfirm={doDelete} onCancel={() => setDel(null)} />
      )}
    </div>
  );
}
