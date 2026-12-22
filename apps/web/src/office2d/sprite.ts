// Pixel characters and small pixel icons (all drawn with fillRect, no assets).

import type { Dir } from "./layout";

export interface Look {
  skin: string;
  hair: string;
  style: 0 | 1 | 2;
  shirt: string;
  shirtDark: string;
  pants: string;
}

export type Pose = "stand" | "walk" | "type" | "sitIdle" | "sleepDesk" | "sleepSofa" | "drink";

export interface DrawOpts {
  dir: Dir;
  pose: Pose;
  /** walk frame 0/1 */
  frame: number;
  /** seconds, for small animations */
  t: number;
  item?: "cup" | "snack" | null;
  /** drink: hand raised to the mouth */
  raised?: boolean;
  alpha?: number;
}

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shade(hex: string, f: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1]!, 16);
  const c = (n: number): number => Math.max(0, Math.min(255, Math.round(n * f)));
  const r = c((v >> 16) & 255);
  const g = c((v >> 8) & 255);
  const b = c(v & 255);
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

export function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number): number => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

const SKINS = ["#f6d2b0", "#e8b48a", "#c68a5e", "#8d5a3b"];
const HAIRS = ["#2b1d14", "#5a3825", "#b0763a", "#e0b050", "#8a2d2d", "#3b3f55"];

export function lookFor(user: string, shirtHex: string): Look {
  const h = hash(user || "?");
  return {
    skin: SKINS[h % SKINS.length]!,
    hair: HAIRS[(h >>> 3) % HAIRS.length]!,
    style: ((h >>> 7) % 3) as 0 | 1 | 2,
    shirt: shirtHex,
    shirtDark: shade(shirtHex, 0.72),
    pants: "#2f3650",
  };
}

const EYE = "#1b1b2a";
const SHOE = "#1d1d28";

export function drawChar(ctx: CanvasRenderingContext2D, x: number, y: number, look: Look, o: DrawOpts): void {
  const px = Math.round(x);
  const py = Math.round(y);
  const prevAlpha = ctx.globalAlpha;
  if (o.alpha !== undefined) ctx.globalAlpha = prevAlpha * o.alpha;
  const mirror = o.dir === "l";
  let ox = px - 4;
  let oy = py - 12;
  const R = (rx: number, ry: number, w: number, h: number, c: string): void => {
    ctx.fillStyle = c;
    ctx.fillRect(ox + (mirror ? 8 - rx - w : rx), oy + ry, w, h);
  };

  switch (o.pose) {
    case "type":
    case "sitIdle": {
      oy = py - 10;
      if (look.style === 1) R(0, 1, 8, 7, look.hair);
      R(1, 5, 6, 5, look.shirt);
      R(1, 9, 6, 1, look.shirtDark);
      R(1, 0, 6, 5, look.hair);
      if (look.style === 2) R(3, -1, 2, 1, look.hair);
      R(2, 5, 4, 1, look.skin); // neck
      const typing = o.pose === "type";
      const lf = typing ? Math.floor(o.t * 7) % 2 : 0;
      const rf = typing ? (Math.floor(o.t * 7) + 1) % 2 : 0;
      R(0, 5, 1, 2, look.shirt);
      R(7, 5, 1, 2, look.shirt);
      R(0, 3 + lf, 1, 2, look.skin);
      R(7, 3 + rf, 1, 2, look.skin);
      if (!typing) {
        // idle: slow head sway
        if (Math.floor(o.t * 0.8) % 4 === 0) R(1, 0, 1, 5, shade(look.hair, 0.8));
      }
      break;
    }
    case "sleepDesk": {
      oy = py - 10;
      R(1, 5, 6, 5, look.shirt);
      R(1, 9, 6, 1, look.shirtDark);
      R(0, 3, 8, 3, look.shirtDark);
      R(2, 2, 5, 4, look.hair);
      R(6, 3, 1, 2, look.skin);
      break;
    }
    case "sleepSofa": {
      oy = py - 7;
      if (look.style === 1) R(1, 1, 8, 6, look.hair);
      R(1, 6, 6, 3, look.shirt);
      R(1, 8, 6, 1, look.shirtDark);
      R(0, 6, 1, 3, look.shirt);
      R(7, 6, 1, 3, look.shirt);
      R(0, 9, 1, 1, look.skin);
      R(7, 9, 1, 1, look.skin);
      R(2, 1, 6, 2, look.hair);
      R(2, 3, 6, 3, look.skin);
      R(3, 4, 2, 1, EYE);
      R(6, 4, 1, 1, EYE);
      R(1, 9, 2, 2, look.pants);
      R(5, 9, 2, 2, look.pants);
      R(1, 11, 2, 1, SHOE);
      R(5, 11, 2, 1, SHOE);
      break;
    }
    default: {
      const walking = o.pose === "walk";
      const f = o.frame & 1;
      const vertical = o.dir === "u" || o.dir === "d";
      const swing = walking ? (f ? 1 : -1) : 0;
      if (vertical) {
        const back = o.dir === "u";
        const lenL = walking ? (f ? 3 : 2) : 3;
        const lenR = walking ? (f ? 2 : 3) : 3;
        if (look.style === 1) R(0, 1, 8, 6, look.hair);
        // legs
        R(2, 9, 2, lenL, look.pants);
        R(4, 9, 2, lenR, look.pants);
        R(2, 8 + lenL, 2, 1, SHOE);
        R(4, 8 + lenR, 2, 1, SHOE);
        // body
        R(1, 5, 6, 3, look.shirt);
        R(1, 8, 6, 1, look.shirtDark);
        const aL = swing > 0 ? 1 : 0;
        const aR = swing > 0 ? 0 : swing < 0 ? 1 : 0;
        R(0, 5 + aL, 1, 2, look.shirt);
        R(7, 5 + aR, 1, 2, look.shirt);
        R(0, 7 + aL, 1, 1, look.skin);
        R(7, 7 + aR, 1, 1, look.skin);
        if (back) {
          R(1, 0, 6, 5, look.hair);
          if (look.style === 2) R(3, -1, 2, 1, look.hair);
          R(2, 4, 4, 1, shade(look.hair, 0.8));
        } else {
          R(1, 2, 6, 3, look.skin);
          R(1, 0, 6, 2, look.hair);
          if (look.style === 2) R(3, -1, 2, 1, look.hair);
          if (look.style === 0) {
            R(1, 2, 1, 1, look.hair);
            R(6, 2, 1, 1, look.hair);
          }
          R(2, 3, 1, 1, EYE);
          R(5, 3, 1, 1, EYE);
          if (o.pose === "drink" && o.raised) R(3, 4, 2, 1, shade(look.skin, 0.8));
        }
        if (o.item && !back) {
          if (o.pose === "drink" && o.raised) {
            R(6, 2, 2, 3, "#f4f1ea");
            R(6, 2, 2, 1, "#6b4226");
            R(7, 5, 1, 2, look.skin);
            // steam
            ctx.fillStyle = "rgba(255,255,255,0.7)";
            const s = Math.floor(o.t * 4) % 3;
            ctx.fillRect(ox + (mirror ? 8 - 7 : 7), oy - 1 - s, 1, 1);
            ctx.fillRect(ox + (mirror ? 8 - 6 : 6), oy - 3 - s, 1, 1);
          } else {
            R(7, 6, 2, 3, o.item === "cup" ? "#f4f1ea" : "#e8a43a");
            if (o.item === "cup") R(7, 6, 2, 1, "#6b4226");
          }
        }
      } else {
        // side view (facing right; mirrored for left)
        const legSpread = walking && f === 0;
        if (look.style === 1) R(1, 1, 3, 7, look.hair);
        // legs
        if (!walking) {
          R(3, 9, 2, 3, look.pants);
          R(4, 9, 2, 3, shade(look.pants, 0.85));
          R(3, 11, 3, 1, SHOE);
        } else if (legSpread) {
          R(2, 9, 2, 3, shade(look.pants, 0.85));
          R(5, 9, 2, 3, look.pants);
          R(2, 11, 2, 1, SHOE);
          R(5, 11, 3, 1, SHOE);
        } else {
          R(3, 9, 2, 2, shade(look.pants, 0.85));
          R(4, 9, 2, 3, look.pants);
          R(3, 10, 2, 1, SHOE);
          R(4, 11, 3, 1, SHOE);
        }
        R(2, 5, 4, 3, look.shirt);
        R(2, 8, 4, 1, look.shirtDark);
        const sw = walking ? (f ? 1 : -1) : 0;
        R(3 + sw, 5, 2, 2, look.shirtDark);
        R(3 + sw, 7, 2, 1, look.skin);
        // head
        R(3, 2, 4, 3, look.skin);
        R(1, 0, 6, 2, look.hair);
        R(1, 2, 2, 3, look.hair);
        if (look.style === 2) R(3, -1, 2, 1, look.hair);
        R(5, 3, 1, 1, EYE);
        if (o.item) {
          R(6, 6, 2, 3, o.item === "cup" ? "#f4f1ea" : "#e8a43a");
          if (o.item === "cup") R(6, 6, 2, 1, "#6b4226");
        }
      }
    }
  }
  ctx.globalAlpha = prevAlpha;
}

// ---------- icons ----------

const ICONS: Record<string, string[]> = {
  gear: ["...#...", ".#.#.#.", "..###..", "###.###", "..###..", ".#.#.#.", "...#..."],
  cup: ["..#.#..", ".#.#...", "#####..", "#####.#", "#####.#", "#####.#", ".###.#."],
  zzz: ["#####..", "...#...", "..#.###", ".#....#", "#####.#", "....#..", "....###"],
  env: ["#######", "##...##", "#.#.#.#", "#..#..#", "#######"],
  book: ["######.", "#.#..#.", "#.#..#.", "#.#..#.", "#.#..#.", "######."],
};

export function drawIcon(ctx: CanvasRenderingContext2D, kind: keyof typeof ICONS, x: number, y: number, color: string): void {
  const rows = ICONS[kind];
  if (!rows) return;
  ctx.fillStyle = color;
  const ix = Math.round(x);
  const iy = Math.round(y);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let c = 0; c < row.length; c++) if (row[c] === "#") ctx.fillRect(ix + c, iy + r, 1, 1);
  }
}

export const STATUS_COLOR: Record<string, string> = {
  busy: "#4ade80",
  chilling: "#fbbf24",
  sleeping: "#93a4ff",
  offline: "#8b949e",
};

/** 9x9 chip with a status icon; (cx, top) = top centre. */
export function drawChip(ctx: CanvasRenderingContext2D, cx: number, top: number, status: string, t: number): void {
  const x = Math.round(cx) - 4;
  const y = Math.round(top);
  const col = STATUS_COLOR[status] ?? "#8b949e";
  if (status === "offline") return;
  ctx.fillStyle = "rgba(10,14,22,0.82)";
  ctx.fillRect(x, y, 9, 9);
  ctx.fillStyle = col;
  ctx.globalAlpha *= 0.55;
  ctx.fillRect(x, y, 9, 1);
  ctx.fillRect(x, y + 8, 9, 1);
  ctx.fillRect(x, y, 1, 9);
  ctx.fillRect(x + 8, y, 1, 9);
  ctx.globalAlpha /= 0.55;
  const kind = status === "busy" ? "gear" : status === "chilling" ? "cup" : status === "sleeping" ? "zzz" : null;
  if (kind) {
    const bob = status === "sleeping" ? (Math.floor(t * 2) % 2 === 0 ? 0 : 0) : 0;
    drawIcon(ctx, kind, x + 1, y + 1 + bob, col);
  }
}

export function drawEnvelope(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  ctx.fillStyle = "#10141c";
  ctx.fillRect(ix - 1, iy - 1, 9, 7);
  ctx.fillStyle = "#fff6d6";
  ctx.fillRect(ix, iy, 7, 5);
  ctx.fillStyle = "#c9a14a";
  ctx.fillRect(ix, iy, 7, 1);
  ctx.fillRect(ix + 1, iy + 1, 1, 1);
  ctx.fillRect(ix + 5, iy + 1, 1, 1);
  ctx.fillRect(ix + 2, iy + 2, 1, 1);
  ctx.fillRect(ix + 4, iy + 2, 1, 1);
  ctx.fillRect(ix + 3, iy + 3, 1, 1);
}

export function drawBook(ctx: CanvasRenderingContext2D, cx: number, y: number, t: number): void {
  const x = Math.round(cx) - 4;
  const iy = Math.round(y) + (Math.floor(t * 3) % 2 === 0 ? 0 : -1);
  ctx.fillStyle = "#10141c";
  ctx.fillRect(x - 1, iy - 1, 10, 8);
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(x, iy, 8, 6);
  ctx.fillStyle = "#3b82f6";
  ctx.fillRect(x, iy, 1, 6);
  ctx.fillRect(x + 3, iy, 2, 6);
  ctx.fillStyle = "#8aa4c8";
  ctx.fillRect(x + 6, iy + 1, 1, 1);
  ctx.fillRect(x + 6, iy + 3, 1, 1);
}

export function drawBubble(ctx: CanvasRenderingContext2D, cx: number, bottom: number, kind: "dots" | "bang", t: number): void {
  const x = Math.round(cx);
  const b = Math.round(bottom);
  if (kind === "dots") {
    ctx.fillStyle = "#10141c";
    ctx.fillRect(x - 7, b - 8, 15, 8);
    ctx.fillRect(x - 1, b, 3, 1);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x - 6, b - 7, 13, 6);
    ctx.fillRect(x - 1, b - 1, 3, 1);
    ctx.fillRect(x, b, 1, 1);
    const k = Math.floor(t * 3) % 3;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === k ? "#10141c" : "#7b8494";
      ctx.fillRect(x - 4 + i * 3, b - 4 - (i === k ? 1 : 0), 2, 2);
    }
  } else {
    ctx.fillStyle = "#10141c";
    ctx.fillRect(x - 4, b - 10, 9, 10);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(x - 3, b - 9, 7, 8);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, b - 8, 1, 4);
    ctx.fillRect(x, b - 3, 1, 1);
  }
}

export function drawZs(ctx: CanvasRenderingContext2D, x: number, headY: number, t: number): void {
  for (let i = 0; i < 3; i++) {
    const ph = (t * 0.55 + i / 3) % 1;
    const zx = Math.round(x + 4 + ph * 6 + (i % 2) * 2);
    const zy = Math.round(headY - 2 - ph * 14);
    const s = ph < 0.4 ? 3 : 4;
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, ph - 0.6) / 0.4);
    ctx.fillStyle = "#e8eeff";
    ctx.fillRect(zx, zy, s, 1);
    ctx.fillRect(zx + s - 1, zy + 1, 1, 1);
    if (s === 4) ctx.fillRect(zx + 1, zy + 2, 1, 1);
    else ctx.fillRect(zx + 1, zy + 1, 1, 1);
    ctx.fillRect(zx, zy + s - 1, s, 1);
  }
  ctx.globalAlpha = 1;
}
