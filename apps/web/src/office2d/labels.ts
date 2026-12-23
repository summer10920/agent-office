// Name tag placement: tags never overlap each other. Pure, so it can be tested without a canvas.

export interface LabelIn {
  id: string;
  /** tag width */
  w: number;
  /** anchor: the point just above the character's head */
  ax: number;
  ay: number;
  /** higher goes first and is always shown */
  prio: number;
}

/** Something a tag should not cover, such as another character's status badge. */
export interface Block {
  owner: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Placed<T extends LabelIn> = T & { cx: number; cy: number; moved: boolean };

/** Offsets from the home position: rows upwards, and sideways as a fraction of the tag width. Cheapest first. */
const SLOTS = [0, 1, 2, 3]
  .flatMap((row) => [0, -0.55, 0.55].map((dx) => ({ dx, row, cost: row + Math.abs(dx) * 1.5 })))
  .sort((a, b) => a.cost - b.cost);
/** A tag stays in its previous slot unless another one is better by more than this, so tags do not flicker. */
const STICKY = 1;
const GAP = 2;

/**
 * Places tags of height `h` on a canvas `cw` wide. A tag without a free slot is left out, unless it has priority.
 * Tags avoid `blocks` of other owners when some slot allows it. `slots` remembers each tag's slot between frames.
 */
export function placeLabels<T extends LabelIn>(labels: T[], h: number, cw: number, slots: Map<string, number>, blocks: Block[] = []): Placed<T>[] {
  const placed: Placed<T>[] = [];
  const order = labels.slice().sort((a, b) => b.prio - a.prio || b.ay - a.ay || (a.id < b.id ? -1 : 1));
  for (const l of order) {
    const at = (i: number) => {
      const sl = SLOTS[i]!;
      return {
        cx: Math.max(l.w / 2 + 1, Math.min(cw - l.w / 2 - 1, l.ax + sl.dx * l.w)),
        cy: Math.max(h / 2 + 1, l.ay - h * 0.6 - sl.row * (h + GAP + 1)),
      };
    };
    const free = (i: number): boolean => {
      const { cx, cy } = at(i);
      return !placed.some((p) => Math.abs(p.cx - cx) < (p.w + l.w) / 2 + GAP && Math.abs(p.cy - cy) < h + GAP);
    };
    const clear = (i: number): boolean => {
      const { cx, cy } = at(i);
      return free(i) && !blocks.some((b) => b.owner !== l.id && Math.abs(b.x + b.w / 2 - cx) < (b.w + l.w) / 2 && Math.abs(b.y + b.h / 2 - cy) < (b.h + h) / 2);
    };
    let ok = clear;
    let best = SLOTS.findIndex((_, i) => ok(i));
    if (best < 0) {
      ok = free;
      best = SLOTS.findIndex((_, i) => ok(i));
    }
    const prev = slots.get(l.id);
    if (prev !== undefined && best >= 0 && SLOTS[prev]!.cost - SLOTS[best]!.cost <= STICKY && ok(prev)) best = prev;
    if (best < 0) {
      if (l.prio <= 0) {
        slots.delete(l.id);
        continue;
      }
      best = 0;
    }
    slots.set(l.id, best);
    placed.push({ ...l, ...at(best), moved: best !== 0 });
  }
  const ids = new Set(labels.map((l) => l.id));
  for (const id of slots.keys()) if (!ids.has(id)) slots.delete(id);
  return placed;
}
