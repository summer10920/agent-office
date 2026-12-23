import { SKILL_CATEGORIES, type SkillCategory, type SkillSummary } from "@agent-office/shared";

// Skill books look like class books in a game: the cover color and the emblem tell who a book is for.
const LOOK: Record<SkillCategory, { color: string; emblem: string[] }> = {
  frontend: { color: "#3b82f6", emblem: [".....", ".#.#.", "#...#", ".#.#.", "....."] },
  backend: { color: "#2a9d4a", emblem: ["#####", ".....", "#####", ".....", "#####"] },
  design: { color: "#cf55c6", emblem: ["..#..", ".###.", "#####", ".###.", "..#.."] },
  qa: { color: "#d99a1c", emblem: ["....#", "...#.", "#.#..", ".#...", "....."] },
  devops: { color: "#dd5f28", emblem: ["..#..", "..#..", "#####", "..#..", "..#.."] },
  data: { color: "#159a9c", emblem: ["....#", "..#.#", "..#.#", "#.#.#", "#.#.#"] },
  product: { color: "#c93540", emblem: ["####.", "####.", "#....", "#....", "#...."] },
  general: { color: "#8c6a45", emblem: ["#####", "#...#", "#...#", "#...#", "#####"] },
};
const PLAIN = { color: "#74747e", emblem: [] as string[] };

export const CATEGORY_IDS = Object.keys(SKILL_CATEGORIES) as SkillCategory[];

const BOOK = [
  ".dddddddddd.",
  ...Array.from({ length: 8 }, () => "d++########d"),
  "dppppppppppd",
  "d++++++++++d",
  ".dddddddddd.",
];

/** One path per color keeps a shelf with hundreds of books light. */
function pathOf(rows: string[], char: string, dx = 0, dy = 0): string {
  return rows.flatMap((row, y) => [...row.matchAll(new RegExp(`${char === "+" ? "\\+" : char}+`, "g"))].map((m) => `M${m.index + dx} ${y + dy}h${m[0].length}v1h-${m[0].length}z`)).join("");
}
const PATHS = { cover: pathOf(BOOK, "#"), spine: pathOf(BOOK, "+"), pages: pathOf(BOOK, "p"), outline: pathOf(BOOK, "d") };

/** The first category decides the look. */
export function BookIcon({ categories }: { categories: SkillCategory[] }) {
  const { color, emblem } = categories[0] ? LOOK[categories[0]] : PLAIN;
  return (
    <svg className="item-icon" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={color} d={PATHS.cover} />
      <path fill={color} d={PATHS.spine} />
      <path fill="#0006" d={PATHS.spine} />
      <path fill="#f3ead2" d={PATHS.pages} />
      <path fill="#1a1020" d={PATHS.outline} />
      <path fill="#fff6d8" d={pathOf(emblem, "#", 4, 2)} />
    </svg>
  );
}

export function CategoryDot({ category }: { category: SkillCategory }) {
  return <span className="cat-dot" style={{ background: LOOK[category].color }} aria-hidden="true" />;
}

export function CategoryTags({ categories }: { categories: SkillCategory[] }) {
  if (categories.length === 0) return <span>未分類</span>;
  return <>{categories.map((c) => <span key={c} className="cat-tag"><CategoryDot category={c} />{SKILL_CATEGORIES[c]}</span>)}</>;
}

export function SkillBadges({ s }: { s: SkillSummary }) {
  return (
    <span className="badges">
      <span className={`chip ${s.reviewed ? "ok" : "warn"}`}>{s.reviewed ? "已審核" : "未審核"}</span>
      {s.has_scripts && <span className="chip danger-chip">含腳本</span>}
    </span>
  );
}

/** Whether the user's agents hold a skill: "old" when none of them has the version on the shelf. */
export function heldState(s: SkillSummary): "none" | "current" | "old" {
  if (!s.copies?.length) return "none";
  return s.copies.some((c) => c.current) ? "current" : "old";
}
