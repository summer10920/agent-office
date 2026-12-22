// Static (prerendered) background plus the dynamic furniture/sky drawn each frame.

import {
  BOARD,
  CLOCK,
  DESK_COLS,
  DESK_ROWS,
  ELEVATOR,
  H,
  SHELF,
  SOFA,
  W,
  WINDOWS,
  type Desk,
} from "./layout";
import { hash, mix, shade } from "./sprite";

type Ctx = CanvasRenderingContext2D;

function rect(ctx: Ctx, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
}

function disc(ctx: Ctx, cx: number, cy: number, r: number, c: string): void {
  ctx.fillStyle = c;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= r * r + r * 0.6) ctx.fillRect(cx + dx, cy + dy, 1, 1);
    }
  }
}

function line(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, c: string): void {
  ctx.fillStyle = c;
  let x = Math.round(x0);
  let y = Math.round(y0);
  const ex = Math.round(x1);
  const ey = Math.round(y1);
  const dx = Math.abs(ex - x);
  const dy = -Math.abs(ey - y);
  const sx = x < ex ? 1 : -1;
  const sy = y < ey ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 100; i++) {
    ctx.fillRect(x, y, 1, 1);
    if (x === ex && y === ey) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- static layer

export function renderStatic(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const r = rng(1234);

  // ---- wall
  rect(ctx, 0, 0, W, 44, "#5d6f9c");
  for (let x = 4; x < W; x += 12) rect(ctx, x, 3, 1, 33, "#667aa6");
  rect(ctx, 0, 0, W, 3, "#39446a");
  rect(ctx, 0, 3, W, 1, "#7a8cb8");
  rect(ctx, 0, 36, W, 8, "#4a5a86");
  rect(ctx, 0, 36, W, 1, "#d8c9a0");
  rect(ctx, 0, 42, W, 2, "#2e3858");

  // ---- floor (wood)
  for (let y = 44, row = 0; y < H; y += 6, row++) {
    rect(ctx, 0, y, W, 6, row % 2 ? "#b4875a" : "#bb8e5e");
    rect(ctx, 0, y, W, 1, "#a07448");
    const off = (row * 13) % 32;
    for (let x = -off; x < W; x += 32) rect(ctx, x, y, 1, 6, "#a07448");
    for (let i = 0; i < 4; i++) rect(ctx, Math.floor(r() * W), y + 1 + Math.floor(r() * 4), 2, 1, "#c79a68");
  }
  rect(ctx, 0, 44, W, 3, "rgba(0,0,0,0.2)");
  rect(ctx, 0, 47, W, 2, "rgba(0,0,0,0.08)");

  // ---- pantry tile area
  for (let y = 44; y < 92; y += 8) {
    for (let x = 192; x < W; x += 8) {
      rect(ctx, x, y, 8, 8, ((x - 192) / 8 + (y - 44) / 8) % 2 ? "#cfd4df" : "#e1e5ee");
    }
  }
  rect(ctx, 192, 44, W - 192, 3, "rgba(0,0,0,0.16)");
  rect(ctx, 190, 44, 2, 48, "#7f8aa3");
  rect(ctx, 192, 92, W - 192, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 190, 92, W - 190, 1, "#7f8aa3");

  // ---- windows (holes for the animated sky) + frames
  for (const w of WINDOWS) {
    rect(ctx, w.x - 2, w.y - 2, w.w + 4, w.h + 4, "#e4dcc8");
    rect(ctx, w.x - 2, w.y + w.h + 2, w.w + 4, 3, "#c9bea4");
    ctx.clearRect(w.x, w.y, w.w, w.h);
    rect(ctx, w.x + w.w / 2 - 1, w.y, 2, w.h, "#e4dcc8");
    rect(ctx, w.x, w.y + 11, w.w, 2, "#e4dcc8");
    // glare
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    for (let i = 0; i < 4; i++) ctx.fillRect(w.x + 3 + i, w.y + 10 - i * 2, 1, 1);
    for (let k = 0; k < 6; k++) {
      ctx.fillRect(w.x + 4 + k, w.y + 9 - k, 2, 1);
      ctx.fillRect(w.x + 22 + k, w.y + 9 - k, 2, 1);
    }
    // curtains
    rect(ctx, w.x - 5, w.y - 3, 4, w.h + 6, "#9b4d5e");
    rect(ctx, w.x - 5, w.y - 3, 1, w.h + 6, "#7a3a49");
    rect(ctx, w.x + w.w + 1, w.y - 3, 4, w.h + 6, "#9b4d5e");
    rect(ctx, w.x + w.w + 4, w.y - 3, 1, w.h + 6, "#7a3a49");
  }

  // ---- wall clock face
  disc(ctx, CLOCK.x, CLOCK.y, CLOCK.r + 1, "#2a2f42");
  disc(ctx, CLOCK.x, CLOCK.y, CLOCK.r, "#f4f1ea");
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    rect(ctx, Math.round(CLOCK.x + Math.sin(a) * (CLOCK.r - 1.5)), Math.round(CLOCK.y - Math.cos(a) * (CLOCK.r - 1.5)), 1, 1, "#2a2f42");
  }

  // ---- bookshelf (skill shelf)
  rect(ctx, SHELF.x, SHELF.y, SHELF.w, SHELF.h + 2, "#5b3d22");
  rect(ctx, SHELF.x + 2, SHELF.y + 2, SHELF.w - 4, SHELF.h - 2, "#33220f");
  const bookCols = ["#c0392b", "#2980b9", "#27ae60", "#f1c40f", "#8e44ad", "#e67e22", "#16a085", "#ecf0f1", "#d35498"];
  for (let s = 0; s < 3; s++) {
    const baseY = SHELF.y + 12 + s * 11;
    let x = SHELF.x + 3;
    while (x < SHELF.x + SHELF.w - 5) {
      const bw = 2 + Math.floor(r() * 2);
      const bh = 6 + Math.floor(r() * 4);
      const col = bookCols[Math.floor(r() * bookCols.length)]!;
      if (r() < 0.1) {
        x += 3;
        continue;
      }
      rect(ctx, x, baseY - bh + 1, bw, bh, col);
      rect(ctx, x, baseY - bh + 1, 1, bh, shade(col, 1.2));
      rect(ctx, x + bw - 1, baseY - bh + 1, 1, bh, shade(col, 0.75));
      if (r() < 0.4) rect(ctx, x, baseY - Math.floor(bh / 2), bw, 1, "#f5e9b8");
      x += bw;
    }
    rect(ctx, SHELF.x + 2, baseY + 1, SHELF.w - 4, 2, "#7a5230");
    rect(ctx, SHELF.x + 2, baseY + 3, SHELF.w - 4, 1, "#3a2616");
  }
  rect(ctx, SHELF.x - 1, SHELF.y - 1, SHELF.w + 2, 2, "#7a5230");
  // trophy on top
  rect(ctx, SHELF.x + 6, SHELF.y - 5, 4, 3, "#f2c230");
  rect(ctx, SHELF.x + 7, SHELF.y - 2, 2, 1, "#c99a14");
  rect(ctx, SHELF.x + 5, SHELF.y - 1, 6, 1, "#7a5230");
  // little plant on top
  rect(ctx, SHELF.x + 44, SHELF.y - 4, 5, 3, "#a0552e");
  rect(ctx, SHELF.x + 43, SHELF.y - 8, 3, 4, "#3fa34d");
  rect(ctx, SHELF.x + 46, SHELF.y - 7, 3, 3, "#58c065");
  rect(ctx, SHELF.x - 1, SHELF.y + SHELF.h + 2, SHELF.w + 2, 2, "rgba(0,0,0,0.22)");

  // ---- pantry wall: backsplash, counter, appliances
  rect(ctx, 206, 30, 52, 11, "#cfd6e2");
  for (let x = 206; x < 258; x += 6) rect(ctx, x, 30, 1, 11, "#b6bfce");
  for (let y = 30; y < 41; y += 5) rect(ctx, 206, y, 52, 1, "#b6bfce");
  rect(ctx, 206, 41, 52, 3, "#ece4d4");
  rect(ctx, 206, 44, 52, 14, "#6f5238");
  for (let x = 206; x < 258; x += 13) {
    rect(ctx, x, 44, 1, 14, "#4a3623");
    rect(ctx, x + 5, 47, 3, 1, "#c8b08a");
  }
  rect(ctx, 206, 58, 52, 2, "#3f2f20");
  rect(ctx, 206, 60, 52, 2, "rgba(0,0,0,0.2)");
  // microwave
  rect(ctx, 234, 30, 15, 11, "#d6dae3");
  rect(ctx, 235, 31, 9, 8, "#1d2430");
  rect(ctx, 236, 32, 7, 6, "#2b3a4f");
  rect(ctx, 245, 32, 3, 7, "#aab2c2");
  rect(ctx, 246, 33, 1, 1, "#5ee08a");
  rect(ctx, 246, 35, 1, 1, "#e0a85e");
  // sink + tap
  rect(ctx, 226, 38, 6, 3, "#8a93a6");
  rect(ctx, 228, 35, 1, 3, "#b9c1d1");
  rect(ctx, 228, 35, 3, 1, "#b9c1d1");
  // coffee machine
  rect(ctx, 210, 28, 15, 14, "#383d4c");
  rect(ctx, 210, 28, 15, 3, "#c0392b");
  rect(ctx, 212, 32, 6, 3, "#1c1f2a");
  rect(ctx, 217, 35, 2, 2, "#9aa0b0");
  rect(ctx, 212, 38, 11, 2, "#1c1f2a");
  rect(ctx, 215, 36, 4, 4, "#f4f1ea");
  rect(ctx, 215, 36, 4, 1, "#6b4226");
  rect(ctx, 219, 37, 1, 2, "#f4f1ea");
  rect(ctx, 210, 41, 15, 1, "#22252f");
  // vending machines
  const vend = (x: number, body: string, kind: number): void => {
    rect(ctx, x, 28, 16, 34, body);
    rect(ctx, x, 28, 16, 1, shade(body, 1.3));
    rect(ctx, x + 1, 29, 14, 3, "#eef3ff");
    rect(ctx, x + 3, 30, 10, 1, shade(body, 0.8));
    rect(ctx, x + 2, 33, 9, 22, "#0e1c33");
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) {
        const cols = kind === 0 ? ["#e74c3c", "#f1c40f", "#2ecc71", "#ecf0f1"] : ["#f39c12", "#9b59b6", "#e74c3c", "#1abc9c", "#f1c40f"];
        const cc = cols[(row * 3 + col + kind) % cols.length]!;
        rect(ctx, x + 3 + col * 3, 35 + row * 5, 2, 3, cc);
        rect(ctx, x + 3 + col * 3, 38 + row * 5, 2, 1, "#445068");
      }
    }
    rect(ctx, x + 12, 33, 3, 22, shade(body, 0.8));
    rect(ctx, x + 13, 37, 1, 3, "#d9d9d9");
    rect(ctx, x + 12, 44, 3, 2, "#202938");
    rect(ctx, x + 2, 57, 11, 3, "#0a1224");
    rect(ctx, x + 2, 60, 12, 1, shade(body, 0.6));
  };
  vend(258, "#2563c9", 0);
  vend(276, "#d6453d", 1);
  // fridge
  rect(ctx, 294, 22, 18, 40, "#e6ebf3");
  rect(ctx, 294, 22, 18, 1, "#ffffff");
  rect(ctx, 294, 38, 18, 1, "#9aa5b8");
  rect(ctx, 297, 27, 1, 8, "#8c96a8");
  rect(ctx, 297, 42, 1, 10, "#8c96a8");
  rect(ctx, 308, 22, 4, 40, "#cfd6e2");
  rect(ctx, 302, 27, 3, 3, "#e5484d");
  rect(ctx, 303, 32, 3, 2, "#3b82f6");
  rect(ctx, 300, 46, 4, 4, "#fde68a");
  rect(ctx, 294, 60, 18, 2, "#aab2c2");
  rect(ctx, 206, 62, 106, 2, "rgba(0,0,0,0.16)");

  // ---- board panel
  rect(ctx, BOARD.x - 2, BOARD.y - 2, BOARD.w + 4, BOARD.h + 4, "#7a5230");
  rect(ctx, BOARD.x - 1, BOARD.y - 1, BOARD.w + 2, BOARD.h + 2, "#a37a48");
  rect(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, "#141b2b");
  rect(ctx, BOARD.x, BOARD.y + 11, BOARD.w, 1, "#26324b");

  // ---- desks (static part) + chairs
  const deskR = rng(99);
  for (const ry of DESK_ROWS) {
    for (const cx of DESK_COLS) {
      rect(ctx, cx - 11, ry + 10, 24, 2, "rgba(0,0,0,0.2)");
      rect(ctx, cx - 12, ry, 24, 8, "#c8a06c");
      rect(ctx, cx - 12, ry, 24, 1, "#dcb784");
      rect(ctx, cx - 12, ry + 8, 24, 2, "#8d6a3e");
      rect(ctx, cx - 12, ry + 8, 1, 2, "#6d4f2c");
      rect(ctx, cx + 11, ry + 8, 1, 2, "#6d4f2c");
      // keyboard + mouse
      rect(ctx, cx - 4, ry + 3, 8, 3, "#2c3242");
      rect(ctx, cx - 3, ry + 4, 6, 1, "#4a526a");
      rect(ctx, cx + 7, ry + 3, 2, 3, "#2c3242");
      const k = deskR();
      if (k < 0.35) {
        rect(ctx, cx - 10, ry + 2, 2, 3, "#f4f1ea");
        rect(ctx, cx - 10, ry + 2, 2, 1, "#6b4226");
      } else if (k < 0.6) {
        rect(ctx, cx - 11, ry + 2, 4, 5, "#f5f0dc");
        rect(ctx, cx - 11, ry + 3, 4, 1, "#cfc7a2");
      } else if (k < 0.75) {
        rect(ctx, cx + 9, ry + 1, 2, 4, "#3fa34d");
        rect(ctx, cx + 9, ry + 5, 2, 2, "#a0552e");
      }
      drawChair(ctx, cx, ry, false);
    }
  }

  // ---- lounge
  rect(ctx, 204, 148, 100, 48, "#2e6a73");
  rect(ctx, 204, 148, 100, 2, "#e0c27a");
  rect(ctx, 204, 194, 100, 2, "#e0c27a");
  rect(ctx, 204, 148, 2, 48, "#e0c27a");
  rect(ctx, 302, 148, 2, 48, "#e0c27a");
  for (let y = 154; y < 190; y += 6) for (let x = 210 + ((y / 6) % 2) * 4; x < 298; x += 8) rect(ctx, x, y, 2, 2, "#3f8a94");
  // sofa
  rect(ctx, SOFA.x, SOFA.y + 18, SOFA.w, 2, "rgba(0,0,0,0.25)");
  rect(ctx, SOFA.x, SOFA.y, SOFA.w, 9, "#8a3b4a");
  rect(ctx, SOFA.x, SOFA.y, SOFA.w, 1, "#b05468");
  rect(ctx, SOFA.x + 3, SOFA.y + 8, SOFA.w - 6, 10, "#a24a5c");
  for (let i = 1; i < 4; i++) rect(ctx, SOFA.x + 3 + i * 12, SOFA.y + 8, 1, 10, "#7a2f3c");
  rect(ctx, SOFA.x, SOFA.y + 2, 4, 16, "#7a2f3c");
  rect(ctx, SOFA.x + SOFA.w - 4, SOFA.y + 2, 4, 16, "#7a2f3c");
  rect(ctx, SOFA.x, SOFA.y + 2, 4, 2, "#99404f");
  rect(ctx, SOFA.x + SOFA.w - 4, SOFA.y + 2, 4, 2, "#99404f");
  rect(ctx, SOFA.x + 2, SOFA.y + 18, 3, 2, "#3a2a20");
  rect(ctx, SOFA.x + SOFA.w - 5, SOFA.y + 18, 3, 2, "#3a2a20");
  // coffee table
  rect(ctx, 228, 182, 30, 7, "#8d6a3e");
  rect(ctx, 228, 182, 30, 2, "#b08850");
  rect(ctx, 230, 189, 2, 2, "#5a4428");
  rect(ctx, 254, 189, 2, 2, "#5a4428");
  rect(ctx, 232, 183, 5, 3, "#f5f0dc");
  rect(ctx, 232, 183, 5, 1, "#e5484d");
  rect(ctx, 248, 182, 3, 3, "#f4f1ea");
  rect(ctx, 248, 182, 3, 1, "#6b4226");
  // armchair
  rect(ctx, 283, 174, 16, 2, "rgba(0,0,0,0.22)");
  rect(ctx, 283, 158, 16, 8, "#3f7a52");
  rect(ctx, 283, 158, 16, 1, "#58a070");
  rect(ctx, 283, 165, 3, 10, "#2f6140");
  rect(ctx, 296, 165, 3, 10, "#2f6140");
  rect(ctx, 286, 166, 10, 8, "#4c9566");
  // plant
  rect(ctx, 300, 176, 8, 2, "rgba(0,0,0,0.22)");
  rect(ctx, 300, 168, 8, 8, "#a0552e");
  rect(ctx, 300, 168, 8, 1, "#c06a3a");
  for (const [lx, ly, lr, lc] of [
    [304, 158, 4, "#2f8f46"],
    [301, 162, 3, "#3fa34d"],
    [307, 161, 3, "#3fa34d"],
    [304, 154, 3, "#58c065"],
    [309, 165, 2, "#2f8f46"],
  ] as const)
    disc(ctx, lx, ly, lr, lc);

  // ---- bottom-left decoration
  // server rack
  rect(ctx, 10, 195, 18, 2, "rgba(0,0,0,0.22)");
  rect(ctx, 10, 172, 16, 24, "#2b2f3a");
  rect(ctx, 10, 172, 16, 1, "#4a5062");
  for (let i = 0; i < 5; i++) {
    rect(ctx, 12, 175 + i * 4, 12, 3, "#1a1d26");
    rect(ctx, 13, 176 + i * 4, 5, 1, "#3a4052");
  }
  // water cooler
  rect(ctx, 56, 196, 14, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 57, 184, 12, 12, "#d6dae3");
  rect(ctx, 57, 184, 12, 1, "#fff");
  rect(ctx, 58, 169 + 8, 10, 9, "#9fd4f2");
  rect(ctx, 59, 178, 8, 1, "#cdeaff");
  rect(ctx, 60, 188, 3, 2, "#2563c9");
  rect(ctx, 64, 188, 3, 2, "#e5484d");
  rect(ctx, 61, 192, 5, 2, "#8a93a6");
  // printer table
  rect(ctx, 102, 196, 20, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 100, 184, 20, 12, "#8d6a3e");
  rect(ctx, 100, 184, 20, 2, "#b08850");
  rect(ctx, 102, 178, 16, 7, "#d6dae3");
  rect(ctx, 102, 178, 16, 1, "#fff");
  rect(ctx, 104, 176, 12, 2, "#f5f0dc");
  rect(ctx, 104, 182, 12, 2, "#2b2f3a");
  rect(ctx, 114, 179, 2, 1, "#5ee08a");
  // big plants
  const bigPlant = (x: number, y: number): void => {
    rect(ctx, x - 7, y + 1, 14, 2, "rgba(0,0,0,0.2)");
    rect(ctx, x - 5, y - 8, 10, 9, "#a0552e");
    rect(ctx, x - 5, y - 8, 10, 1, "#c06a3a");
    disc(ctx, x, y - 16, 6, "#2f8f46");
    disc(ctx, x - 4, y - 12, 4, "#3fa34d");
    disc(ctx, x + 4, y - 13, 4, "#3fa34d");
    disc(ctx, x, y - 20, 3, "#58c065");
  };
  bigPlant(176, 196);
  bigPlant(142, 196);
  // wall-side poster boards near the floor are skipped; left wall planter
  rect(ctx, 0, 44, 3, 156, "rgba(0,0,0,0.12)");

  return c;
}

export function drawChair(ctx: Ctx, cx: number, ry: number, dim: boolean): void {
  rect(ctx, cx - 1, ry + 17, 3, 1, "#1d2030");
  rect(ctx, cx - 6, ry + 12, 12, 5, dim ? "#2a2f45" : "#3b4260");
  rect(ctx, cx - 6, ry + 12, 12, 1, dim ? "#3a4060" : "#5b6590");
  rect(ctx, cx - 6, ry + 16, 12, 1, "#262b40");
}

// ---------------------------------------------------------------- sky

const SKY_KEYS: [number, string, string][] = [
  [0, "#070b24", "#1a2250"],
  [5, "#0b1236", "#2a2f66"],
  [6.5, "#6a78b8", "#ffb27a"],
  [8, "#5aa9ee", "#cbe8ff"],
  [16.5, "#5aa9ee", "#cbe8ff"],
  [18, "#5a5fa8", "#ff9a5a"],
  [19.5, "#1c2354", "#7a4a7a"],
  [21, "#0b1236", "#1c2250"],
  [24, "#070b24", "#1a2250"],
];

export function nightFactor(h: number): number {
  if (h >= 21 || h < 5) return 1;
  if (h >= 19) return (h - 19) / 2;
  if (h < 7 && h >= 5) return 1 - (h - 5) / 2;
  return 0;
}

function skyColors(h: number): [string, string] {
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    const a = SKY_KEYS[i]!;
    const b = SKY_KEYS[i + 1]!;
    if (h >= a[0] && h <= b[0]) {
      const t = (h - a[0]) / (b[0] - a[0]);
      return [mix(a[1], b[1], t), mix(a[2], b[2], t)];
    }
  }
  return [SKY_KEYS[0]![1], SKY_KEYS[0]![2]];
}

interface Building {
  x: number;
  w: number;
  h: number;
  wins: { x: number; y: number; thr: number }[];
}

const SKYLINE: Building[][] = WINDOWS.map((w, wi) => {
  const r = rng(500 + wi * 17);
  const out: Building[] = [];
  let x = 0;
  while (x < w.w) {
    const bw = 5 + Math.floor(r() * 5);
    const bh = 7 + Math.floor(r() * 12);
    const wins: Building["wins"] = [];
    for (let wy = 2; wy < bh - 1; wy += 3) for (let wx = 1; wx < bw - 1; wx += 2) wins.push({ x: wx, y: wy, thr: r() });
    out.push({ x, w: bw, h: bh, wins });
    x += bw + (r() < 0.3 ? 1 : 0);
  }
  return out;
});

export function drawSky(ctx: Ctx, hour: number, t: number): void {
  const nf = nightFactor(hour);
  const [top, bot] = skyColors(hour);
  const dayBld = "#7d93b3";
  const nightBld = "#141a36";
  const dusk = Math.sin(Math.max(0, Math.min(1, nf)) * Math.PI);
  const bldCol = mix(mix(dayBld, "#52618a", dusk * 0.7), nightBld, nf);
  WINDOWS.forEach((w, wi) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(w.x, w.y, w.w, w.h);
    ctx.clip();
    // gradient bands
    const bands = 13;
    for (let i = 0; i < bands; i++) rect(ctx, w.x, w.y + i * 2, w.w, 2, mix(top, bot, i / (bands - 1)));
    // stars
    if (nf > 0.05) {
      const sr = rng(77 + wi);
      for (let i = 0; i < 16; i++) {
        const sx = w.x + Math.floor(sr() * w.w);
        const sy = w.y + Math.floor(sr() * 14);
        const tw = 0.5 + 0.5 * Math.sin(t * (1 + sr() * 2) + i);
        ctx.globalAlpha = nf * (0.35 + 0.65 * tw);
        rect(ctx, sx, sy, 1, 1, "#ffffff");
      }
      ctx.globalAlpha = 1;
    }
    // sun / moon travelling across both windows
    const span = 96;
    if (hour >= 6 && hour <= 18.5) {
      const p = (hour - 6) / 12.5;
      const sx = 4 + p * span;
      const sy = 34 - Math.sin(p * Math.PI) * 26;
      disc(ctx, Math.round(sx), Math.round(sy), 3, "#fff3a8");
      ctx.globalAlpha = 0.25;
      disc(ctx, Math.round(sx), Math.round(sy), 5, "#fff3a8");
      ctx.globalAlpha = 1;
    } else {
      const hh = hour < 6 ? hour + 24 : hour;
      const p = Math.max(0, Math.min(1, (hh - 18.5) / 11));
      const sx = 4 + p * span;
      const sy = 32 - Math.sin(p * Math.PI) * 22;
      disc(ctx, Math.round(sx), Math.round(sy), 3, "#f2f2e0");
      disc(ctx, Math.round(sx) + 1, Math.round(sy) - 1, 2, mix(top, bot, 0.3));
    }
    // clouds
    if (nf < 0.9) {
      ctx.globalAlpha = (1 - nf) * 0.85;
      for (let i = 0; i < 2; i++) {
        const cxp = ((t * 1.4 + i * 55 + wi * 21) % 130) - 20;
        const cy = w.y + 4 + i * 6 + wi * 2;
        const x0 = Math.round(w.x + cxp - 2);
        rect(ctx, x0, cy, 12, 3, "#ffffff");
        rect(ctx, x0 + 2, cy - 2, 6, 2, "#ffffff");
        rect(ctx, x0 + 1, cy + 3, 9, 1, "#dfe9f5");
      }
      ctx.globalAlpha = 1;
    }
    // skyline
    const base = w.y + w.h;
    for (const b of SKYLINE[wi]!) {
      rect(ctx, w.x + b.x, base - b.h, b.w, b.h, bldCol);
      rect(ctx, w.x + b.x, base - b.h, b.w, 1, shade(bldCol, 1.15));
      for (const win of b.wins) {
        const lit = nf > 0.15 && nf * 1.1 > win.thr * 0.9 + 0.05;
        const flick = lit && Math.sin(t * 0.3 + win.thr * 40) > 0.97 ? 0 : 1;
        if (lit && flick) rect(ctx, w.x + b.x + win.x, base - b.h + win.y, 1, 1, "#ffd36a");
        else if (nf < 0.5) rect(ctx, w.x + b.x + win.x, base - b.h + win.y, 1, 1, shade(bldCol, 1.25));
      }
    }
    ctx.restore();
  });
}

// ---------------------------------------------------------------- dynamic furniture

export function drawClock(ctx: Ctx, d: Date): void {
  const h = (d.getHours() % 12) + d.getMinutes() / 60;
  const m = d.getMinutes() + d.getSeconds() / 60;
  const s = d.getSeconds();
  const ha = (h / 12) * Math.PI * 2;
  const ma = (m / 60) * Math.PI * 2;
  const sa = (s / 60) * Math.PI * 2;
  line(ctx, CLOCK.x, CLOCK.y, CLOCK.x + Math.sin(ha) * 4, CLOCK.y - Math.cos(ha) * 4, "#1b1f2e");
  line(ctx, CLOCK.x, CLOCK.y, CLOCK.x + Math.sin(ma) * 6, CLOCK.y - Math.cos(ma) * 6, "#1b1f2e");
  line(ctx, CLOCK.x, CLOCK.y, CLOCK.x + Math.sin(sa) * 6, CLOCK.y - Math.cos(sa) * 6, "#e5484d");
  rect(ctx, CLOCK.x, CLOCK.y, 1, 1, "#e5484d");
}

export function drawElevator(ctx: Ctx, open: number, t: number): void {
  const e = ELEVATOR;
  rect(ctx, e.x - 2, e.top - 2, e.w + 4, e.bottom - e.top + 4, "#8e97ab");
  rect(ctx, e.x - 2, e.top - 2, e.w + 4, 1, "#b7bfd0");
  // interior
  rect(ctx, e.x + 1, e.top + 6, e.w - 2, e.bottom - e.top - 6, open > 0.02 ? "#ffe9b8" : "#6b7387");
  if (open > 0.02) {
    rect(ctx, e.x + 1, e.top + 6, e.w - 2, 3, "#fff6d8");
    rect(ctx, e.x + 1, e.bottom - 4, e.w - 2, 4, "#d9c08a");
  }
  // sliding doors
  const half = (e.w - 2) / 2;
  const dw = Math.round(half * (1 - open));
  rect(ctx, e.x + 1, e.top + 6, dw, e.bottom - e.top - 6, "#aab3c4");
  rect(ctx, e.x + 1 + (e.w - 2) - dw, e.top + 6, dw, e.bottom - e.top - 6, "#9aa4b8");
  if (dw > 2) {
    rect(ctx, e.x + 1 + dw - 1, e.top + 6, 1, e.bottom - e.top - 6, "#d2d9e6");
    rect(ctx, e.x + 1 + (e.w - 2) - dw, e.top + 6, 1, e.bottom - e.top - 6, "#7c869b");
    rect(ctx, e.x + 3, e.top + 8, 1, e.bottom - e.top - 10, "#c1c9d8");
  }
  // indicator panel
  rect(ctx, e.x + 5, e.top, e.w - 10, 5, "#12161f");
  const blink = open > 0.02 ? Math.floor(t * 4) % 2 : 0;
  rect(ctx, e.x + 8, e.top + 1, 3, 3, open > 0.02 ? (blink ? "#5ee08a" : "#2f8a52") : "#3a4052");
  rect(ctx, e.x + 13, e.top + 1, 3, 3, open > 0.02 ? "#fbbf24" : "#3a4052");
  // call button
  rect(ctx, e.x + e.w + 3, 30, 2, 4, "#2b2f3a");
  rect(ctx, e.x + e.w + 3, 30, 2, 2, Math.floor(t * 1.5) % 2 ? "#ffcf5a" : "#b88a1e");
  rect(ctx, e.x - 2, e.bottom + 1, e.w + 4, 2, "rgba(0,0,0,0.25)");
}

export function drawPantryDynamic(ctx: Ctx, t: number, brewing: boolean): void {
  // coffee machine LED + drip
  const ledOn = Math.floor(t * 2) % 2 === 0;
  rect(ctx, 220, 32, 2, 2, brewing ? (ledOn ? "#ff5a4a" : "#a02c24") : "#58e08a");
  rect(ctx, 222, 32, 1, 1, "#9ad0ff");
  if (brewing) {
    const dy = Math.floor(t * 8) % 3;
    rect(ctx, 217, 37 + dy, 1, 1, "#6b4226");
    rect(ctx, 217, 36, 1, 1, "#6b4226");
  }
  // vending machine lights blink
  const f = Math.floor(t * 1.7);
  rect(ctx, 260, 29, 12, 1, f % 3 === 0 ? "#ffffff" : "#bcd0f5");
  rect(ctx, 262 + (f % 4) * 2, 59, 1, 1, "#7be0ff");
  rect(ctx, 278 + ((f + 1) % 5) * 2, 29, 1, 1, "#ffe08a");
  rect(ctx, 290, 40, 1, 1, f % 2 ? "#5ee08a" : "#2f8a52");
}

export function drawTV(ctx: Ctx, t: number): void {
  rect(ctx, 230, 184, 28, 12, "#14161c");
  const scenes = ["#2c6fb5", "#c0663a", "#3a9a6a", "#8a4ab5"];
  const sc = scenes[Math.floor(t / 3.5) % scenes.length]!;
  rect(ctx, 232, 186, 24, 8, sc);
  rect(ctx, 232, 186, 24, 3, shade(sc, 1.25));
  const sx = 233 + ((t * 6) % 20);
  rect(ctx, Math.round(sx), 190, 3, 3, "#f4f1ea");
  rect(ctx, Math.round(sx), 189, 3, 1, "#14161c");
  rect(ctx, 232 + ((t * 11) % 24), 186, 1, 8, "rgba(255,255,255,0.15)");
  rect(ctx, 239, 196, 10, 2, "#2b2f3a");
  rect(ctx, 255, 195, 1, 1, Math.floor(t * 2) % 2 ? "#ef4444" : "#7f1d1d");
}

export function drawRack(ctx: Ctx, t: number): void {
  const f = Math.floor(t * 5);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 3; j++) {
      const hsh = hash(`${i}-${j}-${f * (j + 1)}`);
      const on = (hsh & 7) > 2;
      rect(ctx, 19 + j * 2, 176 + i * 4, 1, 1, on ? (j === 0 ? "#5ee08a" : j === 1 ? "#ffb02e" : "#4aa8ff") : "#23272f");
    }
  }
}

export interface DeskView {
  desk: Desk;
  owner: string | null;
  ownerHex: string | null;
  ownerOffline: boolean;
  mode: "off" | "standby" | "idle" | "busy";
}

export function drawDeskDynamic(ctx: Ctx, v: DeskView, t: number): { glow: boolean } {
  const { cx, ry } = v.desk;
  // monitor
  rect(ctx, cx - 1, ry, 3, 1, "#1a1d26");
  rect(ctx, cx - 6, ry - 8, 12, 8, "#242938");
  rect(ctx, cx - 6, ry - 8, 12, 1, "#3a4156");
  let bg = "#0f131b";
  if (v.mode === "standby") bg = "#14283a";
  else if (v.mode === "idle") bg = "#1f4a66";
  else if (v.mode === "busy") bg = "#0f3b5c";
  rect(ctx, cx - 5, ry - 7, 10, 6, bg);
  const seed = hash(v.owner ?? `d${v.desk.idx}`);
  if (v.mode === "busy") {
    const tick = Math.floor(t * 3);
    for (let l = 0; l < 3; l++) {
      const len = 3 + (hash(`${seed}-${tick + l}`) % 6);
      const cols = ["#7ee787", "#79c0ff", "#ffa657", "#d2a8ff"];
      rect(ctx, cx - 4, ry - 6 + l * 2, Math.min(8, len), 1, cols[(tick + l + seed) % cols.length]!);
    }
    if (Math.floor(t * 4) % 2) rect(ctx, cx - 4 + ((tick * 3) % 7), ry - 2, 1, 1, "#ffffff");
  } else if (v.mode === "idle") {
    const dx = Math.floor(((t * 3 + seed) % 16));
    rect(ctx, cx - 5 + Math.abs(dx - 8), ry - 5 + ((dx >> 1) % 3), 2, 1, "#7ec8ff");
  } else if (v.mode === "standby") {
    rect(ctx, cx + 3, ry - 2, 1, 1, Math.floor(t) % 2 ? "#ffcf5a" : "#6b4f12");
  }
  // owner name plate
  if (v.ownerHex) rect(ctx, cx - 3, ry + 8, 6, 2, v.ownerOffline ? shade(v.ownerHex, 0.45) : v.ownerHex);
  return { glow: v.mode === "busy" || v.mode === "idle" };
}

export function drawDeskGlow(ctx: Ctx, v: DeskView, strength: number): void {
  const { cx, ry } = v.desk;
  ctx.globalAlpha = strength * (v.mode === "busy" ? 0.22 : 0.1);
  rect(ctx, cx - 12, ry - 9, 24, 15, "#7cc4ff");
  ctx.globalAlpha = 1;
}

export function drawBoardDots(ctx: Ctx, counts: { busy: number; chilling: number; sleeping: number }): void {
  const cols = ["#4ade80", "#fbbf24", "#93a4ff"];
  for (let i = 0; i < 3; i++) {
    const x = BOARD.x + 3 + i * 29;
    rect(ctx, x, BOARD.y + 3, 5, 5, "#0b0f19");
    rect(ctx, x + 1, BOARD.y + 4, 3, 3, cols[i]!);
  }
  void counts;
}

export function drawDeskDim(ctx: Ctx, desk: Desk): void {
  ctx.globalAlpha = 0.32;
  rect(ctx, desk.cx - 12, desk.ry - 9, 24, 21, "#0b1020");
  ctx.globalAlpha = 1;
}

export const BOARD_CELLS = [0, 1, 2].map((i) => ({ x: BOARD.x + 3 + i * 29, y: BOARD.y + 3 }));
