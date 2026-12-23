// The scene is laid out in logical pixels (320x200) but drawn on a canvas RES times finer. Artwork that is still drawn
// in whole logical pixels gets its diagonals and corners rounded with Scale2x; icons are drawn in half pixels.

export const RES = 2;
type Ctx = CanvasRenderingContext2D;

/** Snaps a logical coordinate to the fine grid. */
export const snap = (v: number): number => Math.round(v * RES) / RES;

/** Scale2x: doubles `src` (w x h) into a new array, rounding corners without inventing colours. */
export function scale2x<T, A extends { [i: number]: T; length: number }>(src: A, w: number, h: number, dst: A): A {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = src[i]!;
      const up = y > 0 ? src[i - w]! : p;
      const dn = y < h - 1 ? src[i + w]! : p;
      const lf = x > 0 ? src[i - 1]! : p;
      const rt = x < w - 1 ? src[i + 1]! : p;
      const o = y * 2 * w * 2 + x * 2;
      const corners = up !== dn && lf !== rt;
      dst[o] = corners && lf === up ? lf : p;
      dst[o + 1] = corners && up === rt ? rt : p;
      dst[o + w * 2] = corners && lf === dn ? lf : p;
      dst[o + w * 2 + 1] = corners && dn === rt ? rt : p;
    }
  }
  return dst;
}

/** Doubles a canvas with Scale2x. */
export function refine(src: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = src;
  const out = document.createElement("canvas");
  out.width = w * 2;
  out.height = h * 2;
  const octx = out.getContext("2d")!;
  const from = src.getContext("2d")!.getImageData(0, 0, w, h);
  const to = octx.createImageData(w * 2, h * 2);
  scale2x<number, Uint32Array>(new Uint32Array(from.data.buffer), w, h, new Uint32Array(to.data.buffer));
  octx.putImageData(to, 0, 0);
  return out;
}

/** Draws a bitmap whose cells are half a logical pixel. Characters map to colours in `pal`; others are transparent. */
export function pixFine(ctx: Ctx, rows: string[], x: number, y: number, pal: Record<string, string>): void {
  rows.forEach((row, r) => {
    for (let k = 0; k < row.length; ) {
      const ch = row[k]!;
      let n = 1;
      while (row[k + n] === ch) n++;
      const c = pal[ch];
      if (c) {
        ctx.fillStyle = c;
        ctx.fillRect(x + k / 2, y + r / 2, n / 2, 0.5);
      }
      k += n;
    }
  });
}

const GW = 26;
const GH = 24;
const OX = 11;
const OY = 19;

/**
 * A small sprite painted in whole pixels around an origin at its feet, then shown refined: rounded corners, a thin dark
 * outline and optional touch-ups in half pixels.
 */
export class Sprite {
  private cells: (string | null)[] = new Array<string | null>(GW * GH).fill(null);

  rect(x: number, y: number, w: number, h: number, c: string): void {
    for (let j = Math.max(0, y + OY); j < Math.min(GH, y + OY + h); j++) {
      for (let i = Math.max(0, x + OX); i < Math.min(GW, x + OX + w); i++) this.cells[j * GW + i] = c;
    }
  }

  /** Whole-pixel positions (relative to the origin) painted with `c`. */
  find(c: string): { x: number; y: number }[] {
    const out: { x: number; y: number }[] = [];
    this.cells.forEach((v, i) => { if (v === c) out.push({ x: (i % GW) - OX, y: Math.floor(i / GW) - OY }); });
    return out;
  }

  /** `touch` may recolour a fine cell; it gets the refined cells and an index (row stride `FW`). */
  draw(ctx: Ctx, x: number, y: number, outline: string | null, touch?: (fine: (string | null)[], i: number) => string | null): void {
    const fine = scale2x<string | null, (string | null)[]>(this.cells, GW, GH, new Array<string | null>(FW * GH * 2).fill(null));
    const x0 = snap(x) - OX;
    const y0 = snap(y) - OY;
    for (let j = 0; j < GH * 2; j++) {
      let runC: string | null = null;
      let runX = 0;
      for (let i = 0; i <= FW; i++) {
        let c: string | null = null;
        if (i < FW) {
          const k = j * FW + i;
          c = fine[k]!;
          if (c) c = touch?.(fine, k) ?? c;
          else if (outline && ((i > 0 && fine[k - 1]) || (i < FW - 1 && fine[k + 1]) || fine[k - FW] || fine[k + FW])) c = outline;
        }
        if (c === runC) continue;
        if (runC) {
          ctx.fillStyle = runC;
          ctx.fillRect(x0 + runX / 2, y0 + j / 2, (i - runX) / 2, 0.5);
        }
        runC = c;
        runX = i;
      }
    }
  }
}
export const FW = GW * 2;
