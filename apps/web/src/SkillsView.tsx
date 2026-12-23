import { useCallback, useEffect, useRef, useState } from "react";
import { SKILL_CATEGORIES, type SkillCategory, type SkillSummary } from "@agent-office/shared";
import { api, errMsg } from "./api";
import { useApp } from "./ctx";
import { CATEGORY_IDS, CategoryDot, heldState } from "./SkillBook";
import { SkillWindow } from "./SkillWindow";
import { SlotGrid } from "./SlotGrid";

type Category = SkillCategory | "all" | "none";
type Filter = "all" | "update" | "mine" | "unrev" | "rev";

const inBag = (s: SkillSummary) => heldState(s) !== "none";
const inCategory = (s: SkillSummary, c: Category) => c === "all" || (c === "none" ? s.categories.length === 0 : s.categories.includes(c));

/** The public shelf next to the user's own bag: the books their agents took from it. */
export function SkillsView() {
  const { me, toast } = useApp();
  const [query, setQuery] = useState("");
  const [skills, setSkills] = useState<SkillSummary[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<"new" | "name">("new");
  const searched = useRef(""); // the query behind the current list, not what is being typed

  const load = useCallback(async () => {
    try {
      setSkills((await api<{ skills: SkillSummary[] }>(`/api/skills?query=${encodeURIComponent(searched.current)}`)).skills);
    } catch (e) {
      toast(errMsg(e));
    }
  }, [toast]);

  // People switch to their agent to take a book, so look again when they come back.
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [load]);

  const all = skills ?? [];
  const matches: Record<Filter, (s: SkillSummary) => boolean> = {
    all: () => true,
    update: (s) => heldState(s) === "old",
    mine: (s) => s.contributor === me.user.user_name,
    unrev: (s) => !s.reviewed,
    rev: (s) => s.reviewed,
  };
  const books = all
    .filter((s) => inCategory(s, category) && matches[filter](s))
    .sort((a, b) => (sort === "name" ? a.id.localeCompare(b.id) : b.updated_at.localeCompare(a.updated_at)));
  const categories = (["all", ...CATEGORY_IDS, "none"] as Category[])
    .map((id) => ({ id, count: all.filter((s) => inCategory(s, id)).length }))
    .filter((c) => c.id === "all" || c.id === category || c.count > 0);
  const opened = all.find((s) => s.id === openId);
  const nothing = !skills ? "載入中…" : all.length === 0 && !searched.current ? "書櫃還沒有書。請你的 agent 上架第一本。" : "沒有符合的書。";

  return (
    <div className="inv">
      <form className="inv-search" role="search" onSubmit={(e) => { e.preventDefault(); searched.current = query; void load(); }}>
        <label htmlFor="sk-q" className="sr-only">搜尋書櫃</label>
        <input id="sk-q" className="slot-input grow" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="標題、id、描述或分類" />
        <button type="submit">搜尋</button>
      </form>
      <div className="chips" role="group" aria-label="分類">
        {categories.map(({ id, count }) => (
          <button key={id} className={`chip-btn ${category === id ? "on" : ""}`} aria-pressed={category === id} onClick={() => setCategory(id)}>
            {id !== "all" && id !== "none" && <CategoryDot category={id} />}
            {id === "all" ? "全部" : id === "none" ? "未分類" : SKILL_CATEGORIES[id]} {count}
          </button>
        ))}
      </div>
      <div className="chips" role="group" aria-label="篩選與排序">
        {([["all", "不限"], ["update", `有新版 ${all.filter(matches.update).length}`], ["mine", "我貢獻的"], ["unrev", "未審核"], ["rev", "已審核"]] as const).map(([k, l]) => (
          <button key={k} className={`chip-btn ${filter === k ? "on" : ""}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        {([["new", "最新"], ["name", "名稱"]] as const).map(([k, l]) => (
          <button key={k} className={`chip-btn ${sort === k ? "on" : ""}`} aria-pressed={sort === k} onClick={() => setSort(k)}>排序：{l}</button>
        ))}
      </div>

      <div className="inv-panels">
        <SlotGrid title="公用倉庫" books={books} fadeTaken openId={openId} onOpen={setOpenId} empty={nothing} />
        <SlotGrid title="我的背包" books={books.filter(inBag)} openId={openId} onOpen={setOpenId}
          empty={skills && !all.some(inBag) ? "背包還是空的。從倉庫挑一本，再請你的 agent 取用。" : nothing}>
          <div className="howto">
            <h4>怎麼請 agent 上下傳</h4>
            <dl>
              <dt>下載</dt><dd>點開一本書，複製裡面那句話，貼給你的 agent。</dd>
              <dt>更新</dt><dd>標「↑」的書有新版，點開後做法相同。</dd>
              <dt>上傳</dt><dd>在做出 skill 的那個對話裡，請 agent 上架到書櫃；它會先問你分類。</dd>
            </dl>
            <p className="small">倉庫是公開的，不要放機密。</p>
          </div>
        </SlotGrid>
      </div>
      <p className="inv-note">
        書皮顏色是分類；倉庫裡半透明的已經在你的背包。
        <span aria-hidden="true">↑ 有新版　! 未審核　✓ 已審核　⚙ 含腳本。</span>
        <strong>未審核的書使用前請自行閱讀。</strong>
      </p>

      {opened && <SkillWindow key={opened.id} skill={opened} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
