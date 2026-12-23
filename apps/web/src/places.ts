import type { HotspotId } from "./office2d/engine";

export type WinId = "skills" | "agents" | "team" | "admin" | "rules" | "export" | "archive";

interface Place {
  /** object in the 2D scene that opens the window */
  hot: HotspotId;
  win: WinId;
  /** keyboard shortcut */
  key: string;
  name: string;
  purpose: string;
  /** one line for the rules window */
  about: string;
  adminOnly?: boolean;
}

/** The menu of the office: objects in the scene, the windows they open and their shortcuts. */
export const PLACES: Place[] = [
  { hot: "shelf", win: "skills", key: "B", name: "書櫃", purpose: "技能書", about: "技能書庫" },
  { hot: "kiosk", win: "agents", key: "P", name: "打卡機", purpose: "我的 agent", about: "我的 agent（建立、更換或銷毀 Token）" },
  { hot: "board", win: "team", key: "M", name: "黑板", purpose: "團隊", about: "團隊名單" },
  { hot: "printer", win: "export", key: "E", name: "影印機", purpose: "匯出對話紀錄", about: "匯出自己的對話與紀錄" },
  { hot: "server", win: "admin", key: "S", name: "機櫃", purpose: "管理", about: "管理白名單、使用者、skill 與稽核", adminOnly: true },
  { hot: "archive", win: "archive", key: "A", name: "檔案櫃", purpose: "全站匯出", about: "匯出全站資料", adminOnly: true },
];

export function windowTitle(win: WinId): string {
  const p = PLACES.find((x) => x.win === win);
  return p ? `${p.name}：${p.purpose}` : "辦公室說明";
}
