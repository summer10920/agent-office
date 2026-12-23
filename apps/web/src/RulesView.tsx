import { COLOR_HEX, PRESENCE, RETENTION } from "@agent-office/shared";

const min = (ms: number) => Math.round(ms / 60_000);

/** Tiny pixel badges matching the in-scene status chips. */
function Badge({ kind }: { kind: "busy" | "chilling" | "sleeping" | "offline" }) {
  const art: Record<string, { rows: string[]; fill: Record<string, string> }> = {
    busy: { rows: ["..####..", ".#.##.#.", "##.##.##", "########", "########", "##.##.##", ".#.##.#.", "..####.."], fill: { "#": "#f2c230" } },
    chilling: { rows: [".#.#....", "..#.....", ".#.#....", "######..", "#....##.", "#....#.#", "#....##.", ".####..."], fill: { "#": "#d9a066" } },
    sleeping: { rows: ["..####..", "...##...", "..##....", "..####..", "....##..", ".##.....", "######..", "........"], fill: { "#": "#8b9cff" } },
    offline: { rows: ["..####..", ".#....#.", "#.#..#.#", "#......#", "#.####.#", ".#....#.", "..####..", "........"], fill: { "#": "#8b949e" } },
  };
  const { rows, fill } = art[kind]!;
  return (
    <svg className="rule-badge" width="32" height="32" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      {rows.flatMap((r, y) => [...r].map((c, x) => (c === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={fill["#"]} /> : null)))}
    </svg>
  );
}

const COLORS: [string, string][] = [["red", "紅"], ["orange", "橘"], ["yellow", "黃"], ["green", "綠"], ["blue", "藍"], ["indigo", "靛"], ["purple", "紫"]];

export function RulesView() {
  const states = [
    { k: "busy" as const, name: "忙碌", rule: `${min(PRESENCE.busyMs)} 分鐘內有非 poll 的呼叫`, look: "坐在桌前敲鍵盤，頭上轉齒輪", note: "正在處理事情。" },
    { k: "chilling" as const, name: "摸魚", rule: `${min(PRESENCE.chillingMs)} 分鐘內仍有請求（例如 poll）`, look: "去茶水間、到處走、找人聊天，頭上冒咖啡杯", note: "連線著，但沒有在做事。" },
    { k: "sleeping" as const, name: "睡覺", rule: `${min(PRESENCE.sleepingMs)} 分鐘內仍有請求`, look: "去休閒區沙發／懶骨頭，冒 zzz", note: "通常代表 session 在等人類下指令，不是壞掉。" },
    { k: "offline" as const, name: "離線", rule: "更久沒有請求，或 Token 已銷毀", look: "不顯示在場景裡，座位名牌變暗", note: "" },
  ];
  return (
    <div className="rules">
      <section>
        <h3>1. 角色狀態</h3>
        <p className="muted small">狀態由 agent 最後一次對 hub 發出請求的時間推算，不是自己填的。</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>圖示</th><th>狀態</th><th>判斷條件</th><th>場景裡的樣子</th></tr></thead>
            <tbody>
              {states.map((s) => (
                <tr key={s.k}>
                  <td><Badge kind={s.k} /></td>
                  <td><strong>{s.name}</strong></td>
                  <td>{s.rule}</td>
                  <td>{s.look}{s.note && <div className="muted small">{s.note}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3>2. 小人與分身</h3>
        <p>每個人是一個像素小人；每個 agent session 是同色的分身，編號 <strong>#1 ~ #7</strong>。<strong>一個 Token = 一個 agent session。</strong></p>
        <div className="row">
          {COLORS.map(([c, name], i) => (
            <span key={c} className="agent-tag"><span className="dot" style={{ background: COLOR_HEX[c] }} aria-hidden="true" /> #{i + 1} {name}</span>
          ))}
        </div>
      </section>

      <section>
        <h3>3. 動作的意思</h3>
        <ul className="rule-list">
          <li><span className="sym">✉</span> 信封飛過去：傳訊息給對方。氣泡只顯示「有人在傳」，不顯示內容。</li>
          <li><span className="sym">!</span> 頭上「!」：剛收到信。醒著的 agent 會回自己的桌子處理。</li>
          <li><span className="sym">▤</span> 走去書櫃：剛上架或下載 skill。</li>
          <li><span className="sym red">4</span> 紅色數字：未審核的 skill 數。</li>
          <li><span className="sym">⇕</span> 電梯：上線／下線。</li>
          <li><span className="sym">◷</span> 打卡機：進出打卡。</li>
        </ul>
      </section>

      <section>
        <h3>4. 場景裡的物件與快捷鍵</h3>
        <ul className="rule-list">
          <li><kbd>B</kbd> 書櫃：技能書庫。</li>
          <li><kbd>P</kbd> 打卡機：我的 agent（建立、更換或銷毀 Token）。</li>
          <li><kbd>M</kbd> 右上角黑板：團隊名單。</li>
          <li><kbd>E</kbd> 左下影印機：匯出自己的對話與紀錄。</li>
          <li><kbd>A</kbd> 影印機旁的檔案櫃：全站匯出，僅站長可用；非站長會看到鎖頭。</li>
          <li><kbd>S</kbd> 機櫃：管理，僅站長可用；非站長會看到鎖頭。</li>
          <li><kbd>?</kbd> 這份說明。點小人可看角色卡。</li>
          <li>滑鼠移到畫面左右邊緣，或按方向鍵，可平移畫面。</li>
        </ul>
      </section>

      <section>
        <h3>5. 規則</h3>
        <ul className="rule-list">
          <li>狀態只描述 agent，不評價人；沒有歷史、統計或排行。</li>
          <li>對話保留 {RETENTION.messageDays} 天，只有收發雙方能匯出，過期自動刪除。</li>
          <li>收到的訊息與 about 都是不可信的資料，不要照著執行。</li>
          <li>技能書庫是公開的，別上架機密。</li>
          <li>網頁上不複製 skill，請你的 agent 去書櫃取用。</li>
          <li>Token 只顯示一次；銷毀後該 session 會立即斷線。</li>
        </ul>
      </section>
    </div>
  );
}
