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

export type Pose = "stand" | "walk" | "type" | "sitIdle" | "sleepSofa" | "sleepBack" | "sleepSide" | "sleepLie" | "sleepStand" | "stretch" | "drink";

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
      if (o.dir === "d") {
        const typingF = o.pose === "type";
        const bob = typingF && Math.floor(o.t * 2.2) % 5 === 0 ? 1 : 0;
        const faceC = typingF ? mix(look.skin, "#cfe9ff", 0.38) : look.skin;
        if (look.style === 1) R(0, 1 + bob, 8, 6, look.hair);
        R(1, 5, 6, 5, look.shirt);
        R(1, 9, 6, 1, look.shirtDark);
        R(0, 6, 1, 3, look.shirt);
        R(7, 6, 1, 3, look.shirt);
        R(1, 2 + bob, 6, 3, faceC);
        R(1, 0 + bob, 6, 2, look.hair);
        if (look.style === 2) R(3, -1 + bob, 2, 1, look.hair);
        if (look.style === 0) {
          R(1, 2 + bob, 1, 1, look.hair);
          R(6, 2 + bob, 1, 1, look.hair);
        }
        const blink = Math.floor(o.t * 1.3) % 9 === 0;
        if (!blink) {
          R(2, 3 + bob, 1, 1, EYE);
          R(5, 3 + bob, 1, 1, EYE);
        }
        if (typingF) {
          ctx.fillStyle = "rgba(150,210,255,0.35)";
          ctx.fillRect(ox + 1, oy + 2 + bob, 6, 1);
          if (Math.floor(o.t * 7) % 3 === 0) {
            ctx.fillStyle = "rgba(255,255,255,0.8)";
            ctx.fillRect(ox + 4, oy - 2, 1, 1);
          }
        }
        break;
      }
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
      R(0, 3 + lf, 1, 2, typing ? "#ffe9cf" : look.skin);
      R(7, 3 + rf, 1, 2, typing ? "#ffe9cf" : look.skin);
      if (typing) {
        ctx.fillStyle = "rgba(150,210,255,0.6)";
        ctx.fillRect(ox + 1, oy, 6, 1);
        ctx.fillRect(ox + 1, oy + 5, 6, 1);
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        if (Math.floor(o.t * 7) % 3 === 0) ctx.fillRect(ox + 3, oy - 2, 1, 1);
      }
      if (!typing) {
        // idle: slow head sway
        if (Math.floor(o.t * 0.8) % 4 === 0) R(1, 0, 1, 5, shade(look.hair, 0.8));
      }
      break;
    }
    case "sleepBack": {
      oy = py - 9;
      const nod = Math.floor(o.t * 0.8) % 7 === 0 ? 1 : 0;
      if (look.style === 1) R(0, 1, 8, 6, look.hair);
      R(1, 4, 6, 5, look.shirt);
      R(2, 0 + nod, 6, 5, look.hair);
      R(1, 6, 7, 3, "#6f7fe0");
      R(1, 6, 7, 1, "#9aa8ff");
      R(1, 8, 7, 1, "#5566c4");
      break;
    }
    case "sleepSide": {
      oy = py - 9;
      const nod = Math.floor(o.t * 0.8) % 7 === 0 ? 1 : 0;
      R(2, 4, 4, 5, look.shirt);
      R(3, 0 + nod, 4, 4, look.skin);
      R(2, 0 + nod, 5, 2, look.hair);
      R(2, 2 + nod, 2, 3, look.hair);
      R(6, 2 + nod, 1, 1, EYE);
      R(1, 6, 7, 3, "#6f7fe0");
      R(1, 6, 7, 1, "#9aa8ff");
      R(1, 8, 7, 1, "#5566c4");
      break;
    }
    case "sleepLie": {
      ox = px - 6;
      oy = py - 5;
      const Q = (rx: number, ry: number, w: number, h: number, c: string): void => {
        ctx.fillStyle = c;
        ctx.fillRect(ox + (mirror ? 13 - rx - w : rx), oy + ry, w, h);
      };
      const br = Math.floor(o.t * 1.2) % 2;
      Q(0, 1, 4, 4, "#f4f1ea");
      Q(1, 1, 3, 3, look.skin);
      Q(1, 0, 3, 2, look.hair);
      Q(3, 2, 1, 1, EYE);
      Q(4, 1 + br, 8, 4 - br, "#6f7fe0");
      Q(4, 1 + br, 8, 1, "#9aa8ff");
      Q(7, 1 + br, 1, 4 - br, "#8a98f0");
      Q(10, 1 + br, 1, 4 - br, "#8a98f0");
      Q(4, 2, 1, 2, look.shirt);
      Q(12, 3, 1, 2, SHOE);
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
      R(0, 8, 8, 4, "#6f7fe0");
      R(0, 8, 8, 1, "#9aa8ff");
      R(1, 10, 6, 1, "#5566c4");
      R(1, 11, 1, 1, "#9aa8ff");
      R(4, 11, 1, 1, "#9aa8ff");
      break;
    }
    default: {
      const walking = o.pose === "walk";
      const sleepy = o.pose === "sleepStand";
      const armsUp = o.pose === "stretch";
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
        if (armsUp) {
          R(0, 1, 1, 5, look.shirt);
          R(7, 1, 1, 5, look.shirt);
          R(0, 0, 1, 1, look.skin);
          R(7, 0, 1, 1, look.skin);
        } else {
          R(0, 5 + aL, 1, 2, look.shirt);
          R(7, 5 + aR, 1, 2, look.shirt);
          R(0, 7 + aL, 1, 1, look.skin);
          R(7, 7 + aR, 1, 1, look.skin);
          if (sleepy) R(1, 6, 6, 1, look.shirtDark);
        }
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
          if (sleepy) {
            R(1, 2, 6, 1, look.hair);
            R(2, 4, 2, 1, EYE);
            R(4, 4, 2, 1, EYE);
          } else if (armsUp) {
            R(2, 3, 2, 1, EYE);
            R(4, 3, 2, 1, EYE);
          } else {
            R(2, 3, 1, 1, EYE);
            R(5, 3, 1, 1, EYE);
          }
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

const BADGE_FILL: Record<string, string> = { busy: "#bdeccb", chilling: "#ffe5a6", sleeping: "#c8d3ff" };
const BADGE_INK: Record<string, string> = { busy: "#14502a", chilling: "#6b3d0e", sleeping: "#232f8a" };

function pix(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number, c: string): void {
  ctx.fillStyle = c;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    for (let k = 0; k < row.length; k++) if (row[k] === "#") ctx.fillRect(x + k, y + r, 1, 1);
  }
}

/** rounded 11x11 badge with a light fill, 1px dark outline and a pointer; returns the icon origin. */
function badge(ctx: CanvasRenderingContext2D, x: number, y: number, fill: string, pointer: boolean): { ix: number; iy: number } {
  ctx.fillStyle = "#10141c";
  ctx.fillRect(x + 1, y, 9, 11);
  ctx.fillRect(x, y + 1, 11, 9);
  if (pointer) {
    ctx.fillRect(x + 4, y + 11, 3, 1);
    ctx.fillRect(x + 5, y + 12, 1, 1);
  }
  ctx.fillStyle = fill;
  ctx.fillRect(x + 2, y + 1, 7, 9);
  ctx.fillRect(x + 1, y + 2, 9, 7);
  if (pointer) ctx.fillRect(x + 5, y + 10, 1, 1);
  return { ix: x + 2, iy: y + 2 };
}

/** status badge, 11x13 incl. pointer; (cx, top) = top centre. Shape (not colour) tells the status. */
export function drawChip(ctx: CanvasRenderingContext2D, cx: number, top: number, status: string, t: number, pointer = true): void {
  if (status === "offline") return;
  const fill = BADGE_FILL[status] ?? "#dddddd";
  const ink = BADGE_INK[status] ?? "#222222";
  const { ix, iy } = badge(ctx, Math.round(cx) - 5, Math.round(top), fill, pointer);
  if (status === "busy") {
    pix(ctx, [".#####.", ".#...#.", ".#...#.", ".#####.", "#######", "#.#.#.#", "#######"], ix, iy, ink);
    const k = Math.floor(t * 3) % 3;
    ctx.fillStyle = "#1fa34a";
    ctx.fillRect(ix + 2 + k, iy + 1 + (Math.floor(t * 1.5) % 2), 1, 1);
  } else if (status === "chilling") {
    const f = Math.floor(t * 2) % 2;
    pix(ctx, f ? [".#.#...", "..#.#.."] : ["..#.#..", ".#.#..."], ix, iy, "#9a8a78");
    pix(ctx, ["#####..", "#####.#", "#####.#", "#####.#", ".###.#."], ix, iy + 2, ink);
    ctx.fillStyle = "#c98a3a";
    ctx.fillRect(ix + 1, iy + 3, 3, 1);
  } else {
    const f = Math.floor(t * 1.5) % 2;
    pix(ctx, ["..###", ".##..", "##...", ".##..", "..###"], ix, iy + 1, ink);
    pix(ctx, ["###", ".#.", "###"], ix + 4, iy + f, "#5565d8");
  }
}

/** white envelope with a red dot, bobbing; 11x13 badge placed beside the status badge. */
export function drawUnread(ctx: CanvasRenderingContext2D, cx: number, top: number, t: number, pointer = true): void {
  const bob = Math.floor(t * 2) % 2;
  const { ix, iy } = badge(ctx, Math.round(cx) - 5, Math.round(top) + bob, "#f4f6fb", pointer);
  pix(ctx, ["#######", "##...##", "#.#.#.#", "#..#..#", "#######"], ix, iy + 1, "#3a4258");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(ix + 1, iy + 2, 5, 3);
  pix(ctx, ["#######", "##...##", "#.#.#.#", "#..#..#", "#######"], ix, iy + 1, "#3a4258");
  ctx.fillStyle = "#ef4444";
  ctx.fillRect(ix + 5, iy - 1, 3, 3);
  ctx.fillStyle = "#10141c";
  ctx.fillRect(ix + 4, iy - 1, 1, 3);
  ctx.fillRect(ix + 5, iy - 2, 3, 1);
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

export function drawBubble(ctx: CanvasRenderingContext2D, cx: number, bottom: number, kind: "dots" | "bang" | "think", t: number): void {
  const x = Math.round(cx);
  const b = Math.round(bottom);
  if (kind === "think") {
    ctx.fillStyle = "#10141c";
    ctx.fillRect(x - 7, b - 9, 15, 8);
    ctx.fillRect(x - 6, b - 10, 13, 10);
    ctx.fillRect(x - 1, b - 1, 3, 3);
    ctx.fillStyle = "#f2f4fa";
    ctx.fillRect(x - 6, b - 8, 13, 6);
    ctx.fillRect(x - 5, b - 9, 11, 8);
    ctx.fillRect(x, b - 1, 2, 2);
    const k = Math.floor(t * 2.5) % 4;
    for (let i = 0; i < 3; i++) {
      if (i < k || k === 3) {
        ctx.fillStyle = "#4a5368";
        ctx.fillRect(x - 4 + i * 3, b - 6, 2, 2);
      }
    }
    return;
  }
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

export function drawZs(ctx: CanvasRenderingContext2D, x: number, headY: number, t: number, n = 3): void {
  for (let i = 0; i < n; i++) {
    const ph = (t * 0.55 + i / n) % 1;
    const zx = Math.round(x + 4 + ph * 6 + (i % 2) * 2);
    const zy = Math.round(headY - 2 - ph * 14);
    const s = ph < 0.35 ? 3 : 5;
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, ph - 0.6) / 0.4);
    ctx.fillStyle = "#e8eeff";
    ctx.fillRect(zx, zy, s, 1);
    ctx.fillRect(zx + s - 1, zy + 1, 1, 1);
    if (s === 5) ctx.fillRect(zx + 1, zy + 2, 1, 1);
    else ctx.fillRect(zx + 1, zy + 1, 1, 1);
    ctx.fillRect(zx, zy + s - 1, s, 1);
  }
  ctx.globalAlpha = 1;
}

export function drawNote(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
  const ph = (t * 0.8) % 1;
  const nx = Math.round(x + Math.sin(ph * 6) * 2);
  const ny = Math.round(y - ph * 8);
  ctx.globalAlpha = 1 - ph * ph;
  ctx.fillStyle = "#ffe08a";
  ctx.fillRect(nx + 1, ny, 3, 1);
  ctx.fillRect(nx + 1, ny, 1, 4);
  ctx.fillRect(nx + 3, ny, 1, 3);
  ctx.fillRect(nx, ny + 4, 2, 1);
  ctx.fillRect(nx + 2, ny + 3, 2, 1);
  ctx.globalAlpha = 1;
}
