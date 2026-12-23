import { useLayoutEffect, useRef, useState } from "react";
import { SKILL_CATEGORIES, type SkillSummary } from "@agent-office/shared";
import { fmtSince } from "./api";
import { BookIcon, CategoryDot, CategoryTags, heldState } from "./SkillBook";

function Tooltip({ s, at }: { s: SkillSummary; at: React.CSSProperties }) {
  const held = heldState(s);
  return (
    <div className="tooltip" role="tooltip" style={at}>
      <div className="tt-name">{s.id}</div>
      <div className="cat-line"><CategoryTags categories={s.categories} /></div>
      <div className={s.reviewed ? "tt-ok" : "tt-bad"}>{s.reviewed ? "已審核" : "未審核"}{s.has_scripts ? "・含腳本" : ""}</div>
      <div className="tt-desc">{s.summary || "（沒有填寫 description）"}</div>
      {held !== "none" && <div className="tt-held">{held === "old" ? "背包裡是舊版" : "已在背包"}：{s.copies!.map((c) => c.agent).join("、")}</div>}
      <div className="tt-meta">{s.contributor}・{fmtSince(s.updated_at)}</div>
    </div>
  );
}

const describe = (s: SkillSummary) => {
  const held = heldState(s);
  return [
    s.id,
    s.categories.map((c) => SKILL_CATEGORIES[c]).join("、") || "未分類",
    s.reviewed ? "已審核" : "未審核",
    s.has_scripts && "含腳本",
    held === "current" && "已在背包",
    held === "old" && "背包裡是舊版",
  ].filter(Boolean).join("，");
};

interface Props {
  title: string;
  books: SkillSummary[];
  /** fade the books whose current version is already in the bag */
  fadeTaken?: boolean;
  openId: string | null;
  onOpen(id: string): void;
  /** shown when there is no book */
  empty: string;
  /** shown below the slots */
  children?: React.ReactNode;
}

/** An inventory panel: as many slots as fit, more by scrolling. Arrow keys move between books, Enter opens one. */
export function SlotGrid({ title, books, fadeTaken = false, openId, onOpen, empty, children }: Props) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [{ cols, rows }, setFit] = useState({ cols: 1, rows: 1 });
  const [focused, setFocused] = useState(0);
  const [tip, setTip] = useState<{ s: SkillSummary; at: React.CSSProperties } | null>(null);
  const focusIdx = Math.max(0, Math.min(focused, books.length - 1));

  // The CSS decides the size of the slots; the arrow keys need the columns, and empty slots fill the visible rows.
  useLayoutEffect(() => {
    const grid = gridRef.current!;
    const scroller = grid.parentElement!;
    const measure = () => {
      const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length);
      setFit({ cols, rows: Math.max(1, Math.floor(scroller.clientHeight / (grid.clientWidth / cols))) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    const to = { ArrowRight: focusIdx + 1, ArrowLeft: focusIdx - 1, ArrowDown: focusIdx + cols, ArrowUp: focusIdx - cols, Home: 0, End: books.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to >= 0 && to < books.length) gridRef.current?.querySelector<HTMLElement>(`[data-idx="${to}"]`)?.focus();
  };

  const showTip = (s: SkillSummary, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const w = Math.min(320, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    const below = r.bottom < window.innerHeight * 0.6;
    setTip({ s, at: { left, ...(below ? { top: r.bottom + 8 } : { bottom: window.innerHeight - r.top + 8 }) } });
  };

  const empties = Math.max(rows, Math.ceil(books.length / cols)) * cols - books.length;
  return (
    <section className="inv-panel" aria-label={title}>
      <h3 className="inv-head">{title} <span>{books.length}</span></h3>
      <div className="inv-scroll">
        <div className="inv-grid" ref={gridRef} role="grid" aria-label={`${title}：每格是一本技能書，可用方向鍵移動，Enter 開啟`} onKeyDown={onKey} onMouseLeave={() => setTip(null)}>
          {books.map((s, i) => (
            <div role="gridcell" key={s.id} className="slot-cell">
              <button
                data-idx={i}
                className={`slot ${s.reviewed ? "rev" : ""} ${fadeTaken && heldState(s) === "current" ? "taken" : ""} ${s.id === openId ? "sel" : ""}`}
                tabIndex={i === focusIdx ? 0 : -1}
                aria-label={describe(s)}
                onClick={() => { setTip(null); onOpen(s.id); }}
                onMouseEnter={(e) => showTip(s, e.currentTarget)}
                onFocus={(e) => { setFocused(i); showTip(s, e.currentTarget); }}
                onBlur={() => setTip(null)}
              >
                <BookIcon categories={s.categories} />
                <span className={`corner ${s.reviewed ? "ok" : "bad"}`} aria-hidden="true">{s.reviewed ? "✓" : "!"}</span>
                {s.has_scripts && <span className="corner gear" aria-hidden="true">⚙</span>}
                {heldState(s) === "old" && <span className="corner update" aria-hidden="true">↑</span>}
                {s.categories.length > 1 && <span className="corner more" aria-hidden="true">{s.categories.slice(1).map((c) => <CategoryDot key={c} category={c} />)}</span>}
              </button>
            </div>
          ))}
          {Array.from({ length: empties }, (_, i) => <div key={`e${i}`} className="slot empty" aria-hidden="true" />)}
        </div>
      </div>
      {books.length === 0 && <p className="inv-empty">{empty}</p>}
      {children}
      {tip && <Tooltip {...tip} />}
    </section>
  );
}
