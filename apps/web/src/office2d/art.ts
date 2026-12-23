// Static (prerendered) background plus the dynamic furniture/sky drawn each frame.

import {
  BOARD,
  CLOCK,
  ELEVATOR,
  H,
  LAYOUT,
  PODS,
  PUNCH_CLOCK,
  RACK,
  SHELF,
  SOFA_A,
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
      rect(ctx, x, y, 8, 8, ((x - 192) / 8 + (y - 44) / 8) % 2 ? "#cfdcd6" : "#eae7dc");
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
      ctx.fillRect(w.x + w.w - 8 + k, w.y + 9 - k, 2, 1);
    }
    // curtains
    rect(ctx, w.x - 5, w.y - 3, 4, w.h + 6, "#9b4d5e");
    rect(ctx, w.x - 5, w.y - 3, 1, w.h + 6, "#7a3a49");
    rect(ctx, w.x + w.w + 1, w.y - 3, 4, w.h + 6, "#9b4d5e");
    rect(ctx, w.x + w.w + 4, w.y - 3, 1, w.h + 6, "#7a3a49");
  }

  // ---- wall clock face (top right)
  disc(ctx, CLOCK.x, CLOCK.y, CLOCK.r + 2, "#6b4226");
  disc(ctx, CLOCK.x, CLOCK.y, CLOCK.r + 1, "#2a2f42");
  disc(ctx, CLOCK.x, CLOCK.y, CLOCK.r, "#f4f1ea");
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    rect(ctx, Math.round(CLOCK.x + Math.sin(a) * (CLOCK.r - 1.5)), Math.round(CLOCK.y - Math.cos(a) * (CLOCK.r - 1.5)), 1, 1, "#2a2f42");
  }

  // ---- bookshelf (skill shelf), compact two-row unit
  rect(ctx, SHELF.x, SHELF.y, SHELF.w, SHELF.h + 2, "#5b3d22");
  rect(ctx, SHELF.x + 2, SHELF.y + 2, SHELF.w - 4, SHELF.h - 2, "#33220f");
  const bookCols = ["#c0392b", "#2980b9", "#27ae60", "#f1c40f", "#8e44ad", "#e67e22", "#16a085", "#ecf0f1", "#d35498"];
  for (let s = 0; s < 4; s++) {
    const baseY = SHELF.y + 9 + s * 8;
    let x = SHELF.x + 3;
    while (x < SHELF.x + SHELF.w - 5) {
      const bw = 2 + Math.floor(r() * 2);
      const bh = 4 + Math.floor(r() * 4);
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
    rect(ctx, SHELF.x + 2, baseY + 1, SHELF.w - 4, 1, "#7a5230");
    rect(ctx, SHELF.x + 2, baseY + 2, SHELF.w - 4, 1, "#3a2616");
  }
  rect(ctx, SHELF.x - 1, SHELF.y - 1, SHELF.w + 2, 2, "#7a5230");
  rect(ctx, SHELF.x + 4, SHELF.y - 5, 4, 3, "#f2c230");
  rect(ctx, SHELF.x + 5, SHELF.y - 2, 2, 1, "#c99a14");
  rect(ctx, SHELF.x + 3, SHELF.y - 1, 6, 1, "#7a5230");
  rect(ctx, SHELF.x + 26, SHELF.y - 4, 5, 3, "#a0552e");
  rect(ctx, SHELF.x + 25, SHELF.y - 8, 3, 4, "#3fa34d");
  rect(ctx, SHELF.x + 28, SHELF.y - 7, 3, 3, "#58c065");
  rect(ctx, SHELF.x - 1, SHELF.y + SHELF.h + 2, SHELF.w + 2, 2, "rgba(0,0,0,0.22)");
  // wall frames around the shelf
  const frame = (x: number, y: number, w: number, h: number, a: string, b: string): void => {
    rect(ctx, x - 1, y - 1, w + 2, h + 2, "#e4dcc8");
    rect(ctx, x, y, w, h, a);
    rect(ctx, x, y + Math.floor(h / 2), w, Math.ceil(h / 2), b);
    rect(ctx, x + 1, y + 1, 2, 2, "#fff3a8");
  };
  frame(109, 14, 4, 12, "#7ab6e6", "#3f8a5a");
  frame(153, 14, 4, 16, "#e5484d", "#7a2f3c");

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

  // ---- team board panel (live counts + the interactive team hotspot)
  rect(ctx, BOARD.x - 2, BOARD.y - 2, BOARD.w + 4, BOARD.h + 4, "#7a5230");
  rect(ctx, BOARD.x - 1, BOARD.y - 1, BOARD.w + 2, BOARD.h + 2, "#a37a48");
  rect(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, "#141b2b");
  rect(ctx, BOARD.x + 28, BOARD.y + 1, 1, BOARD.h - 2, "#26324b");

  drawWorkZone(ctx);

  drawPunchClock(ctx);

  drawLoungeStatic(ctx);

  // ---- bottom-left decoration
  // server rack: tall unit on the floor against the top wall, same depth as the bookshelf
  {
    const RX = RACK.x;
    const RY = RACK.y;
    const RW = RACK.w;
    const RH = RACK.h;
    rect(ctx, RX - 1, RY + RH + 1, RW + 2, 2, "rgba(0,0,0,0.22)");
    rect(ctx, RX, RY, RW, RH + 2, "#2b2f3a");
    rect(ctx, RX + 2, RY + 2, RW - 4, RH - 2, "#14171f");
    rect(ctx, RX - 1, RY - 1, RW + 2, 2, "#4a5062");
    for (let i = 0; i < 6; i++) {
      const y = RY + 3 + i * 5;
      rect(ctx, RX + 3, y, RW - 6, 4, "#232838");
      rect(ctx, RX + 3, y, RW - 6, 1, "#3a4052");
      rect(ctx, RX + 4, y + 2, 6, 1, "#3a4052");
      rect(ctx, RX + RW - 6, y + 1, 2, 2, "#10141c");
    }
    rect(ctx, RX, RY + RH, RW, 2, "#1d2030");
  }
  // supply corner: floor tape around the equipment
  for (let x = 4; x < 98; x += 6) rect(ctx, x, 173, 4, 1, "#e0b84a");
  for (let y = 176; y < 198; y += 6) rect(ctx, 98, y, 1, 4, "#e0b84a");
  // water cooler
  ctx.save();
  ctx.translate(-46, 0);
  rect(ctx, 56, 196, 14, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 57, 184, 12, 12, "#d6dae3");
  rect(ctx, 57, 184, 12, 1, "#fff");
  rect(ctx, 58, 169 + 8, 10, 9, "#9fd4f2");
  rect(ctx, 59, 178, 8, 1, "#cdeaff");
  rect(ctx, 60, 188, 3, 2, "#2563c9");
  rect(ctx, 64, 188, 3, 2, "#e5484d");
  rect(ctx, 61, 192, 5, 2, "#8a93a6");
  ctx.restore();
  // printer table
  ctx.save();
  ctx.translate(-72, 0);
  rect(ctx, 102, 196, 20, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 100, 184, 20, 12, "#8d6a3e");
  rect(ctx, 100, 184, 20, 2, "#b08850");
  rect(ctx, 102, 178, 16, 7, "#d6dae3");
  rect(ctx, 102, 178, 16, 1, "#fff");
  rect(ctx, 104, 176, 12, 2, "#f5f0dc");
  rect(ctx, 104, 182, 12, 2, "#2b2f3a");
  rect(ctx, 114, 179, 2, 1, "#5ee08a");
  ctx.restore();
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
  // supply corner: filing cabinets, recycling bin
  const bigCabinet = (x: number, y: number): void => {
    rect(ctx, x, y + 14, 9, 1, "rgba(0,0,0,0.25)");
    rect(ctx, x, y, 9, 14, "#8a93a6");
    rect(ctx, x, y, 9, 1, "#c9ced8");
    for (let j = 0; j < 3; j++) {
      rect(ctx, x + 1, y + 2 + j * 4, 7, 3, "#a3acbd");
      rect(ctx, x + 3, y + 3 + j * 4, 3, 1, "#3a4156");
    }
  };
  ctx.save();
  ctx.translate(-72, 0);
  bigCabinet(126, 182);
  bigCabinet(135, 182);
  bigCabinet(144, 182);
  rect(ctx, 125, 196, 29, 1, "rgba(0,0,0,0.18)");
  rect(ctx, 156, 196, 11, 1, "rgba(0,0,0,0.2)");
  rect(ctx, 157, 185, 9, 11, "#3b6fb0");
  rect(ctx, 157, 185, 9, 2, "#5b8fd0");
  rect(ctx, 159, 189, 5, 4, "#cfe3f7");
  rect(ctx, 161, 190, 1, 2, "#3b6fb0");
  ctx.restore();
  // long wooden bench with cushions and a floor lamp on the bottom wall (decoration only)
  rect(ctx, 107, 196, 46, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 108, 186, 44, 4, "#a8794a");
  rect(ctx, 108, 186, 44, 1, "#c99a66");
  rect(ctx, 108, 190, 44, 2, "#7d5a34");
  rect(ctx, 110, 192, 3, 4, "#5b3d22");
  rect(ctx, 147, 192, 3, 4, "#5b3d22");
  rect(ctx, 112, 183, 8, 4, "#3fb0b8");
  rect(ctx, 112, 183, 8, 1, "#7fd6dc");
  rect(ctx, 124, 183, 8, 4, "#e8738f");
  rect(ctx, 124, 183, 8, 1, "#f5a3b8");
  rect(ctx, 136, 183, 8, 4, "#f2c230");
  rect(ctx, 136, 183, 8, 1, "#ffe27a");
  rect(ctx, 160, 196, 5, 1, "#3a2a20");
  rect(ctx, 162, 182, 1, 14, "#5a4a3a");
  rect(ctx, 159, 177, 7, 5, "#ffd88a");
  rect(ctx, 159, 177, 7, 1, "#fff0c0");
  // wall-side poster boards near the floor are skipped; left wall planter
  rect(ctx, 0, 44, 3, 156, "rgba(0,0,0,0.12)");

  return c;
}

const CHAIR = "#3b4260";

function drawPunchClock(ctx: Ctx): void {
  const P = PUNCH_CLOCK;
  rect(ctx, P.x + 1, P.y + 24, P.w, 1, "rgba(0,0,0,0.2)");
  rect(ctx, P.x, P.y + 3, P.w, 21, "#3a4156");
  rect(ctx, P.x, P.y + 3, P.w, 1, "#6a7699");
  rect(ctx, P.x, P.y + 23, P.w, 1, "#232838");
  rect(ctx, P.x + 1, P.y + 5, 9, 5, "#0b1a14");
  rect(ctx, P.x + 1, P.y + 5, 9, 1, "#1d3a2c");
  rect(ctx, P.x + 2, P.y + 12, 2, 2, "#5a1a1d");
  rect(ctx, P.x + 7, P.y + 12, 2, 2, "#17331f");
  rect(ctx, P.x + 3, P.y + 15, 5, 4, "#f4f1ea");
  rect(ctx, P.x + 3, P.y + 16, 5, 1, "#3b82f6");
  rect(ctx, P.x + 2, P.y + 18, 7, 2, "#10141c");
  rect(ctx, P.x + 4, P.y + 21, 3, 1, "#ffcf5a");
  rect(ctx, P.x, P.y + 26, P.w, 7, "#6b4a2b");
  rect(ctx, P.x, P.y + 26, P.w, 1, "#8d6a3e");
  rect(ctx, P.x + 1, P.y + 27, 2, 4, "#e5484d");
  rect(ctx, P.x + 4, P.y + 27, 2, 4, "#3b82f6");
  rect(ctx, P.x + 7, P.y + 27, 2, 4, "#3fb950");
  rect(ctx, P.x, P.y + 30, P.w, 2, "#4a3420");
}

/** what covers a seated agent: the chair back (u) or the desk with the monitor back (d). */
export function drawSeatOverlay(ctx: Ctx, d: Desk): void {
  if (d.face === "u") {
    rect(ctx, d.cx - 1, d.ry + 17, 3, 1, "#1d2030");
    rect(ctx, d.cx - 6, d.ry + 12, 12, 5, CHAIR);
    rect(ctx, d.cx - 6, d.ry + 12, 12, 1, "#5b6590");
    rect(ctx, d.cx - 6, d.ry + 16, 12, 1, "#262b40");
  } else drawDeskFront(ctx, d);
}

function drawDeskFront(ctx: Ctx, d: Desk): void {
  const { cx, ry, w } = d;
  const x0 = cx - w / 2;
  rect(ctx, x0 + 1, ry + 9, w, 2, "rgba(0,0,0,0.2)");
  rect(ctx, x0, ry, w, 7, "#c8a06c");
  rect(ctx, x0, ry, w, 1, "#dcb784");
  rect(ctx, x0, ry + 7, w, 2, "#8d6a3e");
  // back of a 16:9 monitor (14x8) with a small stand foot
  rect(ctx, cx - 3, ry + 6, 6, 1, "#1a1d26");
  rect(ctx, cx - 7, ry - 2, 14, 8, "#2a2f3c");
  rect(ctx, cx - 7, ry - 2, 14, 1, "#454d63");
  rect(ctx, cx - 7, ry + 5, 14, 1, "#1f232f");
  rect(ctx, cx - 3, ry + 1, 6, 2, "#232733");
  rect(ctx, x0 - 1, ry + 8, w + 2, 2, "#4a6f86");
  rect(ctx, x0 - 1, ry + 8, w + 2, 1, "#7ea4bd");
}

export function drawDeskStatic(ctx: Ctx, d: Desk, r: () => number): void {
  const { cx, ry, w } = d;
  const x0 = cx - w / 2;
  const k = r();
  if (d.face === "u") {
    rect(ctx, x0 + 1, ry + 10, w, 2, "rgba(0,0,0,0.2)");
    rect(ctx, x0, ry - 4, w, 4, "#c8a06c");
    rect(ctx, x0, ry, w, 8, "#c8a06c");
    rect(ctx, x0, ry, w, 1, "#dcb784");
    rect(ctx, x0, ry + 8, w, 2, "#8d6a3e");
    if (!LAYOUT.desks.some((o) => o !== d && o.ry === d.ry && o.cx === cx - w)) rect(ctx, x0, ry + 8, 1, 2, "#6d4f2c");
    if (!LAYOUT.desks.some((o) => o !== d && o.ry === d.ry && o.cx === cx + w)) rect(ctx, x0 + w - 1, ry + 8, 1, 2, "#6d4f2c");
    rect(ctx, cx - 4, ry + 3, 8, 3, "#2c3242");
    rect(ctx, cx - 3, ry + 4, 6, 1, "#4a526a");
    rect(ctx, cx + 6, ry + 3, 2, 3, "#2c3242");
    if (k < 0.3) {
      rect(ctx, x0 + 2, ry + 2, 2, 3, "#f4f1ea");
      rect(ctx, x0 + 2, ry + 2, 2, 1, "#6b4226");
    } else if (k < 0.5) {
      rect(ctx, x0 + 1, ry + 2, 4, 4, "#fde68a");
      rect(ctx, x0 + 2, ry + 3, 2, 1, "#d8b84a");
    } else if (k < 0.7) {
      rect(ctx, x0 + w - 4, ry + 1, 2, 4, "#3fa34d");
      rect(ctx, x0 + w - 4, ry + 5, 2, 2, "#a0552e");
    } else if (k < 0.85) {
      rect(ctx, x0 + w - 5, ry + 1, 1, 5, "#8a93a6");
      rect(ctx, x0 + w - 6, ry + 0, 3, 1, "#ffd36a");
    }
    drawSeatOverlay(ctx, d);
  } else {
    rect(ctx, cx - 6, ry - 9, 12, 4, CHAIR);
    rect(ctx, cx - 6, ry - 9, 12, 1, "#5b6590");
    drawDeskFront(ctx, d);
    if (k < 0.35) {
      rect(ctx, x0 + 2, ry + 1, 2, 3, "#f4f1ea");
      rect(ctx, x0 + 2, ry + 1, 2, 1, "#6b4226");
    } else if (k < 0.6) {
      rect(ctx, x0 + w - 5, ry + 1, 4, 4, "#fde68a");
    } else if (k < 0.8) {
      rect(ctx, x0 + w - 4, ry - 2, 2, 4, "#3fa34d");
      rect(ctx, x0 + w - 4, ry + 2, 2, 2, "#a0552e");
    }
  }
}

function plantAt(ctx: Ctx, x: number, y: number): void {
  rect(ctx, x - 5, y + 1, 11, 2, "rgba(0,0,0,0.2)");
  rect(ctx, x - 3, y - 6, 7, 7, "#a0552e");
  rect(ctx, x - 3, y - 6, 7, 1, "#c06a3a");
  disc(ctx, x, y - 11, 4, "#2f8f46");
  disc(ctx, x - 2, y - 9, 3, "#3fa34d");
  disc(ctx, x + 3, y - 9, 2, "#3fa34d");
  disc(ctx, x, y - 14, 2, "#58c065");
}

/** carpeted work zone with six-seat tables */
function drawWorkZone(ctx: Ctx): void {
  const r = rng(99);
  // carpet tiles
  for (let y = 52; y < 164; y += 8) {
    for (let x = 4; x < 188; x += 8) rect(ctx, x, y, 8, 8, ((x - 4) / 8 + (y - 52) / 8) % 2 ? "#667191" : "#6d789a");
  }
  rect(ctx, 4, 52, 184, 1, "#4c5676");
  rect(ctx, 4, 163, 184, 1, "#4c5676");
  rect(ctx, 4, 52, 1, 112, "#4c5676");
  rect(ctx, 187, 52, 1, 112, "#4c5676");
  // aisle runner (lighter strip) along the top aisle
  rect(ctx, 5, 48, 182, 3, "rgba(255,255,255,0.05)");
  // ceiling light panels
  for (const lx of [33, 113]) for (const ly of [72, 128]) {
    rect(ctx, lx, ly, 46, 10, "rgba(255,255,255,0.05)");
    rect(ctx, lx + 1, ly + 1, 44, 8, "rgba(255,255,255,0.04)");
  }
  // pods: back-to-back desks with divider panels, each table on a rug of its own colour
  const podTint = ["#5b8fd0", "#4fa878", "#9a78d0", "#d09a50"];
  PODS.forEach((p, i) => {
    const w = p.cols * 22;
    rect(ctx, p.px - 4, p.py - 2, w + 8, 44, "rgba(0,0,0,0.07)");
    ctx.globalAlpha = 0.2;
    rect(ctx, p.px - 4, p.py - 2, w + 8, 44, podTint[i % podTint.length]!);
    ctx.globalAlpha = 0.55;
    rect(ctx, p.px - 4, p.py + 41, w + 8, 1, podTint[i % podTint.length]!);
    ctx.globalAlpha = 1;
    rect(ctx, p.px - 4, p.py - 2, w + 8, 1, "rgba(255,255,255,0.08)");
  });
  for (const d of LAYOUT.desks) drawDeskStatic(ctx, d, r);
  // soft boundaries and furniture between the pods
  plantAt(ctx, 156, 47);
  // doormat in front of the elevator
  rect(ctx, 164, 47, 24, 3, "#6b2f35");
  rect(ctx, 165, 48, 22, 1, "#8a4a50");
}

function drawLoungeStatic(ctx: Ctx): void {
  // big rug
  rect(ctx, 198, 114, 120, 84, "#2e6a73");
  rect(ctx, 198, 114, 120, 2, "#e0c27a");
  rect(ctx, 198, 196, 120, 2, "#e0c27a");
  rect(ctx, 198, 114, 2, 84, "#e0c27a");
  rect(ctx, 316, 114, 2, 84, "#e0c27a");
  for (let y = 120; y < 192; y += 6) for (let x = 204 + (((y - 120) / 6) % 2) * 4; x < 312; x += 8) rect(ctx, x, y, 2, 2, "#3f8a94");
  rect(ctx, 204, 120, 108, 1, "#7bc0c8");
  // TV unit: 16:9 screen, thin bezel, stand and a low media console (screen faces the sofas)
  rect(ctx, 226, 117, 62, 2, "rgba(0,0,0,0.22)");
  rect(ctx, 226, 111, 62, 6, "#6b4a2b");
  rect(ctx, 226, 111, 62, 1, "#8d6a3e");
  rect(ctx, 226, 116, 62, 1, "#4a3420");
  rect(ctx, 228, 101, 9, 10, "#2b2f3a");
  rect(ctx, 230, 103, 5, 3, "#14161c");
  rect(ctx, 230, 107, 5, 3, "#14161c");
  rect(ctx, 277, 101, 9, 10, "#2b2f3a");
  rect(ctx, 279, 103, 5, 3, "#14161c");
  rect(ctx, 279, 107, 5, 3, "#14161c");
  rect(ctx, 239, 90, 36, 20, "#0c0e13");
  rect(ctx, 239, 90, 36, 1, "#3a4156");
  rect(ctx, 254, 110, 6, 1, "#2b2f3a");
  rect(ctx, 250, 111, 14, 1, "#3a4156");
  rect(ctx, 231, 112, 4, 3, "#f5f0dc");
  rect(ctx, 278, 112, 4, 3, "#3fa34d");
  // coffee table in the middle between the sofa and the TV
  rect(ctx, 240, 145, 38, 2, "rgba(0,0,0,0.2)");
  rect(ctx, 240, 134, 38, 11, "#8d6a3e");
  rect(ctx, 240, 134, 38, 3, "#b08850");
  rect(ctx, 240, 143, 38, 2, "#6d4f2c");
  rect(ctx, 245, 137, 7, 4, "#f5f0dc");
  rect(ctx, 245, 137, 7, 1, "#e5484d");
  rect(ctx, 255, 138, 3, 3, "#f4f1ea");
  rect(ctx, 255, 138, 3, 1, "#6b4226");
  rect(ctx, 261, 138, 3, 3, "#f4f1ea");
  rect(ctx, 261, 138, 3, 1, "#6b4226");
  rect(ctx, 268, 136, 6, 5, "#3b82f6");
  rect(ctx, 268, 136, 6, 1, "#9ad0ff");
  // L-shaped sectional in the bottom-right corner (backrest is a depth-sorted overlay)
  {
    const S = SOFA_A;
    const f = S.feet;
    rect(ctx, S.x, f + 9, S.w, 3, "rgba(0,0,0,0.25)");
    rect(ctx, S.x, f - 12, 4, 20, "#7a2f3c");
    rect(ctx, S.x, f - 12, 4, 2, "#99404f");
    rect(ctx, S.x + 4, f - 10, 64, 14, "#a24a5c");
    rect(ctx, S.x + 4, f - 10, 64, 1, "#c0687a");
    for (const sx of [243, 257, 272]) rect(ctx, sx, f - 10, 1, 14, "#7a2f3c");
    // return side along the right edge (seats face left)
    rect(ctx, 294, 138, 16, 52, "#7a2f3c");
    rect(ctx, 294, 138, 16, 2, "#99404f");
    rect(ctx, 296, 142, 10, 38, "#a24a5c");
    rect(ctx, 296, 142, 10, 1, "#c0687a");
    rect(ctx, 296, 152, 10, 1, "#7a2f3c");
    rect(ctx, 296, 166, 10, 1, "#7a2f3c");
    rect(ctx, 306, 142, 4, 48, "#8a3b4a");
    rect(ctx, 306, 142, 1, 48, "#b05468");
    // throw pillows and a blanket
    rect(ctx, 231, f - 9, 5, 5, "#f2c230");
    rect(ctx, 231, f - 9, 5, 1, "#ffe27a");
    rect(ctx, 287, f - 9, 5, 5, "#3fb0b8");
    rect(ctx, 297, 143, 5, 5, "#e8738f");
    rect(ctx, 297, 170, 5, 5, "#f2c230");
    rect(ctx, 270, f - 6, 11, 5, "#e0b050");
    for (let i = 0; i < 11; i += 3) rect(ctx, 270 + i, f - 6, 1, 5, "#b8862a");
  }
  // armchairs and lazy seating
  for (const sp of LAYOUT.sleepSpots) {
    if (sp.kind === "chair") {
      const { x, y } = sp.pos;
      rect(ctx, x - 8, y + 4, 17, 2, "rgba(0,0,0,0.22)");
      rect(ctx, x - 8, y - 11, 17, 6, "#3f7a52");
      rect(ctx, x - 8, y - 11, 17, 1, "#58a070");
      rect(ctx, x - 8, y - 6, 3, 11, "#2f6140");
      rect(ctx, x + 6, y - 6, 3, 11, "#2f6140");
      rect(ctx, x - 5, y - 5, 11, 9, "#4c9566");
    } else if (sp.kind === "bean") {
      const { x, y } = sp.pos;
      const c = sp.idx % 2 ? "#3fa0a8" : "#d9642b";
      rect(ctx, x - 8, y + 1, 18, 2, "rgba(0,0,0,0.22)");
      rect(ctx, x - 7, y - 9, 15, 11, c);
      rect(ctx, x - 8, y - 6, 17, 6, c);
      rect(ctx, x - 5, y - 9, 8, 2, shade(c, 1.25));
      rect(ctx, x - 7, y, 15, 2, shade(c, 0.78));
    } else if (sp.kind === "cushion") {
      const { x, y } = sp.pos;
      const c = ["#e8738f", "#f2c230", "#8b6fe0"][sp.idx % 3]!;
      rect(ctx, x - 8, y + 2, 18, 2, "rgba(0,0,0,0.2)");
      rect(ctx, x - 8, y - 5, 17, 8, c);
      rect(ctx, x - 8, y - 5, 17, 1, shade(c, 1.25));
      rect(ctx, x - 8, y + 2, 17, 1, shade(c, 0.75));
      rect(ctx, x, y - 3, 1, 4, shade(c, 0.8));
    }
  }
  // bookshelf corner
  rect(ctx, 298, 124, 18, 2, "rgba(0,0,0,0.22)");
  rect(ctx, 298, 98, 18, 26, "#5b3d22");
  rect(ctx, 300, 100, 14, 22, "#33220f");
  const bc = ["#c0392b", "#2980b9", "#27ae60", "#f1c40f", "#8e44ad", "#e67e22"];
  for (let s = 0; s < 3; s++) {
    let x = 300;
    let i = 0;
    while (x < 313) {
      const bw = 2 + ((x + s) % 2);
      rect(ctx, x, 106 + s * 7 - 5 - ((x + s) % 3), bw, 5 + ((x + s) % 3), bc[(x + s * 2 + i) % bc.length]!);
      x += bw;
      i++;
    }
    rect(ctx, 300, 107 + s * 7, 14, 1, "#7a5230");
  }
  // plants
  const plant = (x: number, y: number): void => {
    rect(ctx, x - 6, y + 1, 13, 2, "rgba(0,0,0,0.2)");
    rect(ctx, x - 4, y - 7, 9, 8, "#a0552e");
    rect(ctx, x - 4, y - 7, 9, 1, "#c06a3a");
    disc(ctx, x, y - 14, 5, "#2f8f46");
    disc(ctx, x - 3, y - 11, 3, "#3fa34d");
    disc(ctx, x + 3, y - 12, 3, "#3fa34d");
    disc(ctx, x, y - 17, 2, "#58c065");
  };
  plant(203, 124);
  // floor lamps
  for (const [lx, ly] of LAMPS) {
    rect(ctx, lx - 2, ly, 5, 1, "#3a2a20");
    rect(ctx, lx, ly - 14, 1, 14, "#5a4a3a");
    rect(ctx, lx - 3, ly - 19, 7, 5, "#ffd88a");
    rect(ctx, lx - 3, ly - 19, 7, 1, "#fff0c0");
    rect(ctx, lx - 2, ly - 15, 5, 1, "#c9a050");
  }
}

export const LAMPS: [number, number][] = [
  [219, 125],
  [310, 127],
  [201, 190],
];

/** warm pools of lamp light on the lounge floor at night */
export function drawLamps(ctx: Ctx, nf: number, t: number): void {
  if (nf <= 0.02) return;
  for (const [lx, ly] of LAMPS) {
    const fl = 1 + Math.sin(t * 3 + lx) * 0.03;
    for (const [rad, al] of [
      [20, 0.06],
      [14, 0.08],
      [8, 0.1],
    ] as const) {
      ctx.globalAlpha = al * nf * fl;
      ctx.fillStyle = "#ffcf7a";
      for (let dy = -rad * 0.6; dy <= rad * 0.6; dy++) {
        const half = Math.round(rad * Math.sqrt(1 - (dy / (rad * 0.6)) ** 2));
        ctx.fillRect(lx - half, ly - 8 + Math.round(dy), half * 2, 1);
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** Bulbs hung along the wall above the windows: [x, y], sagging between hooks. */
const BULBS: [number, number][] = (() => {
  const hooks = [30, 68, 107];
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < hooks.length; k++) {
    const x0 = hooks[k]!;
    const w = hooks[k + 1]! - x0;
    for (let x = x0; x < hooks[k + 1]!; x++) {
      const u = (x - x0) / w;
      out.push([x, Math.round(3 + 4 * 4 * u * (1 - u))]);
    }
  }
  return out;
})();
const BULB_COLORS = ["#ffd36a", "#ff8f7a", "#8be0a0", "#8cc8ff"];

/** string lights: dim by day, twinkling with a soft glow at night */
export function drawStringLights(ctx: Ctx, nf: number, t: number): void {
  for (const [x, y] of BULBS) rect(ctx, x, y, 1, 1, "#232a40");
  for (let i = 3; i < BULBS.length; i += 6) {
    const [x, y] = BULBS[i]!;
    const k = (i - 3) / 6;
    const c = BULB_COLORS[k % BULB_COLORS.length]!;
    const on = 0.7 + 0.3 * Math.sin(t * 1.7 + k * 2.1);
    if (nf > 0.02) {
      ctx.globalAlpha = 0.22 * nf * on;
      rect(ctx, x - 2, y, 5, 5, c);
      rect(ctx, x - 1, y - 1, 3, 7, c);
    }
    ctx.globalAlpha = 0.8 + 0.2 * nf * on;
    rect(ctx, x - 0.5, y + 1, 2, 1.5, c);
    rect(ctx, x, y + 2.5, 1, 0.5, c);
    ctx.globalAlpha = 1;
  }
}

/** Slowly turning ceiling fans, seen only as a faint shadow on the floor: [x, y, blade length]. */
const FANS: [number, number, number][] = [
  [95, 106, 30],
  [250, 78, 22],
  [258, 156, 28],
];
export function drawFanShadows(ctx: Ctx, nf: number, t: number): void {
  ctx.fillStyle = "#0a1020";
  ctx.globalAlpha = 0.1 * (1 - 0.6 * nf);
  for (const [cx, cy, len] of FANS) {
    const a0 = t * 0.9 + cx;
    // one row at a time, so overlapping parts are not darkened twice; flattened like the rest of the floor
    for (let dy = -len; dy <= len; dy += 2) {
      let start = 0;
      let run = 0;
      for (let dx = -len; dx <= len + 1; dx++) {
        const d = Math.hypot(dx, dy);
        const q = ((Math.atan2(dy, dx) - a0) / (Math.PI / 2)) % 1;
        const off = Math.abs(q - Math.round(q)) * (Math.PI / 2) * d; // distance from the nearest blade's centre line
        if (dx <= len && d <= len && (d < 3 || off < 1.5 + d * 0.07)) {
          if (!run) start = dx;
          run++;
        } else if (run) {
          ctx.fillRect(cx + start, cy + dy / 2, run, 1);
          run = 0;
        }
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** sofa backrests: drawn depth-sorted with the actors */
export function drawSofaBack(ctx: Ctx): void {
  const s = SOFA_A;
  const y = s.feet + 2;
  rect(ctx, s.x + 2, y, s.w - 2, 8, "#8a3b4a");
  rect(ctx, s.x + 2, y, s.w - 2, 1, "#b05468");
  rect(ctx, s.x + 2, y + 7, s.w - 2, 1, "#6a2634");
  for (const sx of [243, 257, 272]) rect(ctx, sx, y + 1, 1, 6, "#7a2f3c");
  rect(ctx, s.x + 4, y + 8, 3, 2, "#3a2a20");
  rect(ctx, s.x + s.w - 6, y + 8, 3, 2, "#3a2a20");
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

export function drawElevatorBack(ctx: Ctx, open: number): void {
  const e = ELEVATOR;
  rect(ctx, e.x - 2, e.top - 2, e.w + 4, e.bottom - e.top + 4, "#8e97ab");
  rect(ctx, e.x - 2, e.top - 2, e.w + 4, 1, "#b7bfd0");
  rect(ctx, e.x + 1, e.top + 6, e.w - 2, e.bottom - e.top - 6, open > 0.02 ? "#ffe9b8" : "#6b7387");
  if (open > 0.02) {
    rect(ctx, e.x + 1, e.top + 6, e.w - 2, 3, "#fff6d8");
    rect(ctx, e.x + 1, e.bottom - 4, e.w - 2, 4, "#d9c08a");
  }
}

/** sliding doors, indicator and call button: drawn after agents standing inside the cab */
export function drawElevatorDoors(ctx: Ctx, open: number, t: number): void {
  const e = ELEVATOR;
  const half = (e.w - 2) / 2;
  const dw = Math.round(half * (1 - open));
  rect(ctx, e.x + 1, e.top + 6, dw, e.bottom - e.top - 6, "#aab3c4");
  rect(ctx, e.x + 1 + (e.w - 2) - dw, e.top + 6, dw, e.bottom - e.top - 6, "#9aa4b8");
  if (dw > 2) {
    rect(ctx, e.x + 1 + dw - 1, e.top + 6, 1, e.bottom - e.top - 6, "#d2d9e6");
    rect(ctx, e.x + 1 + (e.w - 2) - dw, e.top + 6, 1, e.bottom - e.top - 6, "#7c869b");
    rect(ctx, e.x + 3, e.top + 8, 1, e.bottom - e.top - 10, "#c1c9d8");
  }
  rect(ctx, e.x + 5, e.top, e.w - 10, 5, "#12161f");
  const blink = open > 0.02 ? Math.floor(t * 4) % 2 : 0;
  rect(ctx, e.x + 8, e.top + 1, 3, 3, open > 0.02 ? (blink ? "#5ee08a" : "#2f8a52") : "#3a4052");
  rect(ctx, e.x + 13, e.top + 1, 3, 3, open > 0.02 ? "#fbbf24" : "#3a4052");
  rect(ctx, e.x - 6, 30, 2, 4, "#2b2f3a");
  rect(ctx, e.x - 6, 30, 2, 2, Math.floor(t * 1.5) % 2 ? "#ffcf5a" : "#b88a1e");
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

const GLYPHS: Record<string, string[]> = {
  F: ["###", "#..", "##.", "#..", "#.."],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  G: [".##", "#..", "#.#", "#.#", ".##"],
  H: ["#.#", "#.#", "###", "#.#", "#.#"],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  "!": [".#.", ".#.", ".#.", "...", ".#."],
  K: ["#.#", "#.#", "##.", "#.#", "#.#"],
  O: ["###", "#.#", "#.#", "#.#", "###"],
  ".": ["...", "...", "...", "...", ".#."],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  U: ["#.#", "#.#", "#.#", "#.#", "###"],
  N: ["###", "#.#", "#.#", "#.#", "#.#"],
  D: ["##.", "#.#", "#.#", "#.#", "##."],
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", "###", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", "..#", "..#", "..#"],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
};

function tvText(ctx: Ctx, txt: string, x: number, y: number, c: string, shadow = true): void {
  let cx = x;
  for (const ch of txt) {
    const g = GLYPHS[ch];
    if (g) {
      for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) if (g[r]![k] === "#") {
        if (shadow) rect(ctx, cx + k + 1, y + r + 1, 1, 1, "#1a0a20");
      }
      for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) if (g[r]![k] === "#") rect(ctx, cx + k, y + r, 1, 1, c);
    }
    cx += 4;
  }
}

type Move = "idle" | "punch" | "kick";
const P1_MOVES: Move[] = ["idle", "punch", "idle", "kick", "idle", "idle", "punch", "kick"];
const P2_MOVES: Move[] = ["idle", "idle", "punch", "idle", "kick", "punch", "idle", "idle"];

/** x,y = origin of the fighter (feet centre, in screen coordinates); dir 1 faces right */
function fighter(ctx: Ctx, ox: number, oy: number, dir: 1 | -1, body: string, move: Move, hit: boolean, down: boolean, step: number): void {
  const X = (x: number, w: number): number => (dir === 1 ? ox + x : ox - x - w + 1);
  const px = (x: number, y: number, w: number, h: number, c: string): void => rect(ctx, X(x, w), oy + y, w, h, c);
  const skin = hit ? "#ffffff" : "#f0c8a0";
  const gi = hit ? "#ffffff" : body;
  const dark = hit ? "#dddddd" : shade(body, 0.7);
  if (down) {
    // lying on the floor
    rect(ctx, ox - 5, oy - 2, 10, 2, dark);
    rect(ctx, ox - 5, oy - 3, 4, 3, skin);
    rect(ctx, ox - 5, oy - 4, 4, 1, "#2b1d14");
    rect(ctx, ox - 1, oy - 3, 5, 2, gi);
    return;
  }
  const bob = move === "idle" && step % 2 ? 1 : 0;
  const lean = hit ? -1 : move === "punch" ? 1 : 0;
  // legs
  if (move === "kick") {
    px(-1, -4, 2, 4, dark);
    px(1, -6, 5, 2, dark);
    px(6, -6, 1, 2, skin);
  } else {
    px(-2, -4, 2, 4, dark);
    px(1, -4, 2, 4, dark);
    px(-2, -1, 2, 1, "#1d1d28");
    px(1, -1, 2, 1, "#1d1d28");
  }
  // torso + belt
  px(-2 + lean, -9 + bob, 5, 5, gi);
  px(-2 + lean, -5 + bob, 5, 1, "#f2c230");
  // head
  px(-1 + lean, -12 + bob, 3, 3, skin);
  px(-1 + lean, -13 + bob, 3, 1, "#2b1d14");
  px(1 + lean, -11 + bob, 1, 1, "#1b1b2a");
  px(-2 + lean, -12 + bob, 1, 1, body === "#d63a3a" ? "#ffffff" : "#f2c230");
  // arms
  if (move === "punch") {
    px(3 + lean, -8 + bob, 4, 2, gi);
    px(7 + lean, -8 + bob, 1, 2, skin);
  } else {
    px(3 + lean, -8 + bob, 1, 3, gi);
    px(3 + lean, -5 + bob, 1, 1, skin);
  }
}

/** retro fighting game on the 16:9 TV (original generic pixel fighters) */
export function drawTV(ctx: Ctx, t: number): void {
  const SX = 241;
  const SY = 92;
  const CYC = 15;
  const ct = t % CYC;
  const koStart = 11;
  const koAt = ct >= koStart && ct < 13.6;
  ctx.save();
  ctx.beginPath();
  ctx.rect(SX, SY, 32, 18);
  ctx.clip();
  const shake = koAt && ct < 12.8 ? (Math.floor(t * 14) % 2 ? 1 : -1) : 0;
  ctx.translate(SX + shake, SY);
  const R = (x: number, y: number, w: number, h: number, c: string): void => rect(ctx, x, y, w, h, c);
  // sunset sky
  const sky = ["#3a2a6a", "#6a3a8a", "#a8478a", "#e0607a", "#f08a5a", "#f6b45a"];
  for (let i = 0; i < 6; i++) R(0, i * 2, 32, 2, sky[i]!);
  R(21, 8, 6, 4, "#ffd36a");
  R(22, 7, 4, 1, "#ffd36a");
  R(22, 12, 4, 1, "#f6b45a");
  // skyline
  const bl = [[0, 5, 5], [5, 8, 4], [9, 4, 6], [15, 7, 3], [18, 5, 5], [23, 8, 4], [27, 5, 5]];
  for (const [bx, bh, bw] of bl as number[][]) R(bx!, 13 - bh!, bw!, bh!, "#4a2a5a");
  for (const [bx, bh] of bl as number[][]) if (((bx! + bh!) & 1) === 0) R(bx! + 1, 13 - bh! + 2, 1, 1, "#ffd36a");
  // clouds
  const c1 = ((t * 1.5) % 44) - 10;
  const c2 = ((t * 0.9 + 20) % 44) - 10;
  R(Math.round(c1), 6, 6, 1, "#f2b0a0");
  R(Math.round(c1) + 1, 5, 3, 1, "#f2b0a0");
  R(Math.round(c2), 9, 5, 1, "#e89aa0");
  // floor
  R(0, 13, 32, 5, "#5a3a2a");
  R(0, 13, 32, 1, "#8a5a3a");
  for (let x = 0; x < 32; x += 6) R(x + ((Math.floor(t) % 2) ? 1 : 0), 15, 3, 1, "#7a4a30");
  // fight state
  const inFight = ct >= 2 && ct < koStart;
  const k = inFight ? Math.floor((ct - 2) / 0.4) : ct >= koStart ? 22 : 0;
  let a1 = 0;
  let a2 = 0;
  for (let i = 0; i <= Math.min(k, 22); i++) {
    if (inFight || i < 22) {
      if (P1_MOVES[i % 8] !== "idle" && i >= 1) a1++;
      if (P2_MOVES[i % 8] !== "idle" && i >= 1) a2++;
    }
  }
  const refill = ct >= 13.6 ? Math.min(1, (ct - 13.6) / 1.2) : 0;
  let h1 = Math.max(0.35, 1 - 0.07 * a2);
  let h2 = Math.max(0.0, 1 - 0.11 * a1);
  if (ct < 2) {
    h1 = 1;
    h2 = 1;
  } else if (ct >= koStart) h2 = Math.max(0, h2 - (ct - koStart) * 0.5);
  if (refill > 0) {
    h1 += (1 - h1) * refill;
    h2 += (1 - h2) * refill;
  }
  const m1 = inFight ? P1_MOVES[k % 8]! : "idle";
  const m2 = inFight ? P2_MOVES[k % 8]! : "idle";
  const sub = inFight ? ((ct - 2) % 0.4) / 0.4 : 0;
  // fighters
  const hit2 = inFight && m1 !== "idle" && sub < 0.5;
  const hit1 = inFight && m2 !== "idle" && sub < 0.5;
  const adv1 = m1 !== "idle" ? 2 : 0;
  const adv2 = m2 !== "idle" ? 2 : 0;
  const ko = ct >= koStart && ct < 13.6;
  fighter(ctx, 8 + adv1, 17, 1, "#d63a3a", ko ? "idle" : m1, hit1, false, k);
  fighter(ctx, 24 - adv2, 17, -1, "#3a6ad6", ko ? "idle" : m2, hit2, ko && ct > koStart + 0.4, k);
  // sparks
  if (hit2 || hit1) {
    const sx = hit2 ? 17 : 15;
    const sy = hit2 ? (m1 === "kick" ? 11 : 8) : (m2 === "kick" ? 11 : 8);
    const c = Math.floor(t * 12) % 2 ? "#ffffff" : "#ffe27a";
    R(sx, sy - 1, 1, 3, c);
    R(sx - 1, sy, 3, 1, c);
    R(sx - 2, sy - 2, 1, 1, c);
    R(sx + 2, sy + 2, 1, 1, c);
  }
  // HUD: health bars, timer
  R(0, 0, 32, 6, "rgba(10,6,20,0.45)");
  R(1, 1, 11, 3, "#2a1a1a");
  R(20, 1, 11, 3, "#2a1a1a");
  R(1, 1, Math.round(11 * h1), 3, h1 < 0.4 ? "#ff5a3a" : "#f2e23a");
  R(31 - Math.round(11 * h2), 1, Math.round(11 * h2), 3, h2 < 0.4 ? "#ff5a3a" : "#f2e23a");
  R(1, 4, 11, 1, "#fff");
  R(20, 4, 11, 1, "#fff");
  const secs = ct < 2 ? 99 : Math.max(0, 99 - Math.floor(ct - 2));
  tvText(ctx, String(Math.floor(secs / 10)), 13, 0, "#ffffff", false);
  tvText(ctx, String(secs % 10), 17, 0, "#ffffff", false);
  // banners
  if (ct < 1.1) tvText(ctx, "ROUND 1", 2, 7, "#ffe27a");
  else if (ct < 2) tvText(ctx, "FIGHT!", 4, 7, Math.floor(t * 6) % 2 ? "#ffffff" : "#ff5a3a");
  if (ko && ct < 13) {
    if (Math.floor(t * 5) % 2 || ct > 12.2) tvText(ctx, "K.O.!", 6, 7, "#ff3a3a");
    R(0, 0, 32, 18, `rgba(255,255,255,${ct < 11.25 ? 0.5 : 0})`);
  }
  // scanlines
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  for (let y = 1; y < 18; y += 2) ctx.fillRect(0, y, 32, 1);
  ctx.restore();
  rect(ctx, 273, 109, 1, 1, Math.floor(t * 2) % 2 ? "#ef4444" : "#7f1d1d");
}

/** soft glow of the TV on the nearby floor and sofa backs (more visible at night) */
export function drawTVGlow(ctx: Ctx, nf: number, t: number): void {
  const k = 0.05 + 0.07 * nf;
  const pulse = 1 + Math.sin(t * 3.1) * 0.15 + (Math.floor(t * 7) % 3 === 0 ? 0.1 : 0);
  const tint = ["#7a9aff", "#ffb07a", "#9aff9a"][Math.floor(t / 4) % 3]!;
  for (const [hw, hh, al] of [[34, 14, 0.4], [24, 10, 0.6], [14, 6, 0.8]] as const) {
    ctx.globalAlpha = k * al * pulse;
    ctx.fillStyle = tint;
    for (let dy = -hh; dy <= hh; dy++) {
      const half = Math.round(hw * Math.sqrt(1 - (dy / hh) ** 2));
      ctx.fillRect(257 - half, 122 + dy, half * 2, 1);
    }
  }
  ctx.globalAlpha = 1;
}

export function drawRack(ctx: Ctx, t: number): void {
  const f = Math.floor(t * 5);
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      const hsh = hash(`${i}-${j}-${f * (j + 1)}`);
      const on = (hsh & 7) > 2;
      rect(ctx, RACK.x + 4 + j * 2, RACK.y + 5 + i * 5, 1, 1, on ? (j === 0 ? "#5ee08a" : j === 1 ? "#ffb02e" : "#4aa8ff") : "#23272f");
    }
  }
}

export interface DeskView {
  desk: Desk;
  owner: string | null;
  ownerHex: string | null;
  ownerOffline: boolean;
  mode: "off" | "standby" | "idle" | "busy";
  /** unread mail: envelope + chat-window glow on the screen */
  mail: boolean;
}

function drawScreen(ctx: Ctx, x: number, y: number, w: number, h: number, mode: DeskView["mode"], mail: boolean, seed: number, t: number): void {
  rect(ctx, x - 1, y - 1, w + 2, h + 2, "#242938");
  rect(ctx, x - 1, y - 1, w + 2, 1, "#3a4156");
  let bg = "#0f131b";
  if (mode === "standby") bg = "#14283a";
  else if (mode === "idle") bg = "#1f4a66";
  else if (mode === "busy") bg = "#0f3b5c";
  if (mail && mode !== "off") bg = "#1c3f66";
  rect(ctx, x, y, w, h, bg);
  if (mail && mode !== "off") {
    const f = Math.floor(t * 2) % 2;
    rect(ctx, x + 1, y + 1, 4, 3, f ? "#ffffff" : "#c9d3f0");
    rect(ctx, x + 2, y + 2, 2, 1, "#7a86aa");
    rect(ctx, x + 4, y, 1, 1, "#ef4444");
    const tick = Math.floor(t * 2.5);
    rect(ctx, x + 6, y + 1, Math.min(w - 7, 1 + (hash(`${seed}-${tick}`) % 2)), 1, "#7ee787");
    rect(ctx, x + 6, y + 3, Math.min(w - 7, 1 + (hash(`${seed}-${tick + 1}`) % 2)), 1, "#79c0ff");
    return;
  }
  if (mode === "busy") {
    const tick = Math.floor(t * 3);
    const cols = ["#7ee787", "#79c0ff", "#ffa657", "#d2a8ff"];
    for (let l = 0; l < Math.floor((h + 1) / 2); l++) {
      const len = 3 + (hash(`${seed}-${tick + l}`) % Math.max(2, w - 2));
      rect(ctx, x + 1, y + 1 + l * 2, Math.min(w - 2, len), 1, cols[(tick + l + seed) % cols.length]!);
    }
    if (Math.floor(t * 4) % 2) rect(ctx, x + 1 + ((tick * 3) % Math.max(1, w - 2)), y + h - 1, 1, 1, "#ffffff");
  } else if (mode === "idle") {
    const dx = Math.floor((t * 3 + seed) % 16);
    rect(ctx, x + Math.min(w - 2, Math.abs(dx - 8)), y + ((dx >> 1) % Math.max(1, h - 1)), 2, 1, "#7ec8ff");
  } else if (mode === "standby") {
    rect(ctx, x + w - 2, y + h - 2, 1, 1, Math.floor(t) % 2 ? "#ffcf5a" : "#6b4f12");
  }
}

export function drawDeskDynamic(ctx: Ctx, v: DeskView, t: number): void {
  const { cx, ry } = v.desk;
  const seed = hash(v.owner ?? `d${v.desk.idx}`);
  if (v.desk.face === "u") {
    rect(ctx, cx - 1, ry - 1, 3, 1, "#1a1d26");
    rect(ctx, cx - 3, ry, 6, 1, "#1a1d26");
    drawScreen(ctx, cx - 7, ry - 9, 14, 8, v.mode, v.mail, seed, t);
    if (v.ownerHex) rect(ctx, cx - 3, ry + 8, 6, 2, v.ownerOffline ? shade(v.ownerHex, 0.45) : v.ownerHex);
  } else {
    const led = v.mail ? (Math.floor(t * 4) % 2 ? "#ffffff" : "#6aa8ff") : v.mode === "busy" ? (Math.floor(t * 3) % 2 ? "#5ee08a" : "#2f8a52") : v.mode === "off" ? "#1a1d26" : "#ffb02e";
    rect(ctx, cx + 5, ry + 4, 1, 1, led);
    if (v.mail && v.mode !== "off") {
      rect(ctx, cx + 8, ry - 3, 5, 3, "#f4f6fb");
      rect(ctx, cx + 9, ry - 2, 3, 1, "#7a86aa");
      rect(ctx, cx + 12, ry - 4, 1, 1, "#ef4444");
    }
    if (v.ownerHex) rect(ctx, cx - 3, ry + 6, 6, 1, v.ownerOffline ? shade(v.ownerHex, 0.45) : v.ownerHex);
  }
}

export function drawDeskGlow(ctx: Ctx, v: DeskView, strength: number): void {
  const { cx, ry, w } = v.desk;
  ctx.globalAlpha = strength * (v.mode === "busy" || v.mail ? 0.22 : 0.1);
  if (v.desk.face === "u") rect(ctx, cx - w / 2, ry - 11, w, 17, v.mail ? "#9ad0ff" : "#7cc4ff");
  else rect(ctx, cx - 8, ry - 3, 16, 10, v.mail ? "#9ad0ff" : "#7cc4ff");
  ctx.globalAlpha = 1;
}

export function drawBoardDots(ctx: Ctx, counts: { busy: number; chilling: number; sleeping: number }): void {
  const cols = ["#4ade80", "#fbbf24", "#93a4ff"];
  for (let i = 0; i < 3; i++) {
    const x = BOARD.x + 3;
    const y = BOARD.y + 2 + i * 7;
    rect(ctx, x, y, 5, 5, "#0b0f19");
    rect(ctx, x + 1, y + 1, 3, 3, cols[i]!);
  }
  void counts;
}

export const BOARD_CELLS = [0, 1, 2].map((i) => ({ x: BOARD.x + 3, y: BOARD.y + 2 + i * 7 }));
