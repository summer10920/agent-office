// Office cat and robot vacuum (purely decorative).

import { LAYOUT, WANDER_NODES, nodePos, type Vec } from "./layout";
import { Sprite, snap } from "./fine";
import { nearestNode, route } from "./path";

type Ctx = CanvasRenderingContext2D;

export interface PetWorld {
  /** positions of visible (non-gone) agents */
  agents(): { id: string; x: number; y: number }[];
  /** free lounge spots (no standing spots) */
  freeSpots(): { idx: number; x: number; y: number; node: string }[];
  spotTaken(idx: number): boolean;
  /** desk tops that nobody sits at; `via` leads from the node up to the spot and is used backwards to leave */
  freeDesks(): { x: number; y: number; node: string; via: Vec[] }[];
  rand(): number;
}

const rect = (ctx: Ctx, x: number, y: number, w: number, h: number, c: string): void => {
  ctx.fillStyle = c;
  ctx.fillRect(snap(x), snap(y), w, h);
};

export class Cat {
  x = 150;
  y = 169;
  dir: 1 | -1 = 1;
  path: Vec[] = [];
  mode: "idle" | "walk" | "nap" | "follow" = "idle";
  timer = 2;
  anim = 0;
  followId: string | null = null;
  replan = 0;
  private napPose: "curl" | "loaf" = "curl";

  constructor(private w: PetWorld) {}

  /** Way back down from a desk top; empty on the floor. */
  private exit: Vec[] = [];
  private via: Vec[] = [];

  private routeTo(node: string): Vec[] {
    const from = this.exit.at(-1) ?? { x: this.x, y: this.y };
    return [...this.exit, ...route(LAYOUT.graph, from, node)];
  }

  private goNode(node: string, extra: Vec[] = []): void {
    this.path = [...this.routeTo(node), ...extra];
    this.mode = "walk";
  }

  private pickNext(): void {
    const r = this.w.rand();
    const agents = this.w.agents();
    if (r < 0.22 && agents.length) {
      const a = agents[Math.floor(this.w.rand() * agents.length)]!;
      this.followId = a.id;
      this.mode = "follow";
      this.timer = 8 + this.w.rand() * 6;
      this.replan = 0;
      return;
    }
    if (r < 0.55) {
      const spots: { pos: Vec; node: string; spot?: number; via?: Vec[] }[] = [];
      for (const s of this.w.freeSpots()) spots.push({ pos: { x: s.x, y: s.y + 1 }, node: s.node, spot: s.idx });
      for (const d of this.w.freeDesks()) spots.push({ pos: { x: d.x, y: d.y }, node: d.node, via: d.via });
      if (!spots.length) {
        this.timer = 2;
        this.mode = "idle";
        return;
      }
      const sp = spots[Math.floor(this.w.rand() * spots.length)]!;
      const node = LAYOUT.graph.nodes.has(sp.node) ? sp.node : nearestNode(LAYOUT.graph, sp.pos, false);
      this.via = sp.via ?? [];
      this.goNode(node, [...this.via, sp.pos]);
      this.napAt = sp.pos;
      this.napSpot = sp.spot ?? -1;
      return;
    }
    this.napAt = null;
    this.napSpot = -1;
    const n = WANDER_NODES[Math.floor(this.w.rand() * WANDER_NODES.length)]!;
    this.goNode(n);
  }
  private napAt: Vec | null = null;
  private napSpot = -1;

  update(dt: number): void {
    this.anim += dt;
    if ((this.mode === "nap" || this.mode === "walk") && this.napSpot >= 0 && this.w.spotTaken(this.napSpot)) {
      // an agent needs this spot: hop off and go elsewhere
      this.napAt = null;
      this.napSpot = -1;
      this.mode = "idle";
      this.timer = 0.3;
      this.path = [];
      this.y += 2;
    }
    if (this.mode === "idle") {
      this.timer -= dt;
      if (this.timer <= 0) this.pickNext();
    } else if (this.mode === "nap") {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.mode = "idle";
        this.timer = 1 + this.w.rand() * 3;
      }
    } else if (this.mode === "follow") {
      this.timer -= dt;
      const a = this.w.agents().find((q) => q.id === this.followId);
      if (!a || this.timer <= 0) {
        this.mode = "idle";
        this.timer = 2 + this.w.rand() * 3;
        this.path = [];
      } else {
        this.replan -= dt;
        if (this.replan <= 0) {
          this.replan = 0.8;
          const n = nearestNode(LAYOUT.graph, { x: a.x, y: a.y }, false);
          this.path = Math.hypot(a.x - this.x, a.y - this.y) < 14 && !this.exit.length ? [] : this.routeTo(n);
        }
      }
    }
    if (this.path.length) this.move(dt, 24);
    else if (this.mode === "walk") {
      if (this.napAt) {
        this.mode = "nap";
        this.exit = [...this.via].reverse();
        this.timer = 12 + this.w.rand() * 18;
        this.napPose = this.w.rand() < 0.5 ? "curl" : "loaf";
        this.dir = this.w.rand() < 0.5 ? 1 : -1;
      } else {
        this.mode = "idle";
        this.timer = 1.5 + this.w.rand() * 4;
      }
    }
  }

  private move(dt: number, speed: number): void {
    let b = speed * dt;
    while (b > 0 && this.path.length) {
      const p = this.path[0]!;
      const dx = p.x - this.x;
      const dy = p.y - this.y;
      const d = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.2) this.dir = dx > 0 ? 1 : -1;
      if (d <= b) {
        this.x = p.x;
        this.y = p.y;
        b -= d;
        this.path.shift();
        if (p === this.exit[0]) this.exit.shift();
      } else {
        this.x += (dx / d) * b;
        this.y += (dy / d) * b;
        b = 0;
      }
    }
  }

  get napping(): boolean {
    return this.mode === "nap";
  }

  draw(ctx: Ctx): void {
    const x = snap(this.x);
    const y = snap(this.y);
    const m = this.dir === -1;
    const sp = new Sprite();
    const R = (rx: number, ry: number, w: number, h: number, c: string): void => sp.rect(m ? -rx - w : rx, ry, w, h, c);
    const show = (): void => sp.draw(ctx, x, y, "#3a2010");
    const O = "#e0883a";
    const D = "#a85a22";
    const Wh = "#fff3e0";
    if (!this.napping) {
      rect(ctx, x - 4, y, 9, 1, "rgba(0,0,0,0.25)");
    }
    if (this.napping) {
      const br = Math.floor(this.anim * 1.2) % 2;
      if (this.napPose === "curl") {
        R(-4, -4 + br, 8, 4 - br, O);
        R(-3, -5 + br, 6, 1, O);
        R(-4, -2, 2, 1, D);
        R(0, -3 + br, 1, 2, D);
        R(2, -3 + br, 1, 2, D);
        R(-5, -2, 2, 2, Wh);
        R(2, -5, 2, 2, O);
        R(2, -7, 1, 2, O);
        R(4, -7, 1, 2, O);
        R(3, -4 + br, 1, 1, "#2b2b3a");
      } else {
        R(-4, -3 + br, 8, 3 - br, O);
        R(-4, -2, 1, 1, D);
        R(0, -3 + br, 1, 2, D);
        R(3, -4, 3, 3, O);
        R(3, -5, 1, 1, O);
        R(5, -5, 1, 1, O);
        R(5, -3, 1, 1, "#2b2b3a");
        R(-6, -1, 3, 1, O);
      }
      show();
      // little z
      const ph = (this.anim * 0.5) % 1;
      ctx.globalAlpha = 1 - ph;
      rect(ctx, x + 4 + ph * 3, y - 10 - ph * 6, 3, 1, "#e8eeff");
      rect(ctx, x + 5 + ph * 3, y - 9 - ph * 6, 1, 1, "#e8eeff");
      rect(ctx, x + 4 + ph * 3, y - 8 - ph * 6, 3, 1, "#e8eeff");
      ctx.globalAlpha = 1;
      return;
    }
    const moving = this.path.length > 0;
    const f = moving ? Math.floor(this.anim * 7) % 2 : 0;
    const sitting = !moving && this.mode !== "follow";
    if (sitting) {
      R(-2, -5, 4, 5, O);
      R(-2, -7, 4, 3, O);
      R(-2, -9, 1, 2, O);
      R(1, -9, 1, 2, O);
      R(-1, -6, 1, 1, "#2b2b3a");
      R(1, -6, 1, 1, "#2b2b3a");
      R(-1, -2, 2, 2, Wh);
      const tw = Math.floor(this.anim * 2) % 2;
      R(2 + tw, -2, 1, 2, D);
      R(2, -1, 3, 1, D);
    } else {
      R(-4, -5, 7, 3, O);
      R(-2, -5, 1, 2, D);
      R(0, -5, 1, 2, D);
      R(3, -7, 3, 3, O);
      R(3, -8, 1, 1, O);
      R(5, -8, 1, 1, O);
      R(5, -6, 1, 1, "#2b2b3a");
      R(-4 - f, -7, 1, 3, D);
      R(-4 - f, -8, 1, 1, D);
      R(-3, -2, 1, 2 - f, D);
      R(2, -2, 1, 1 + f, D);
      R(-1, -2, 1, 1 + f, O);
      R(3, -2, 1, 2 - f, O);
    }
    show();
  }
}

export class Vacuum {
  x = 100;
  y = 169;
  private from = "100,169";
  private to = "126,169";
  private t = 0;
  private len = 26;
  anim = 0;
  private prev = "";
  /** pantry/lounge are skipped so it stays on the main floor */
  constructor() {
    const g = LAYOUT.graph.nodes;
    if (!g.has(this.from)) this.from = [...g.keys()][0]!;
    this.pickEdge();
  }

  private pickEdge(): void {
    const a = nodePos(this.from);
    const opts = (LAYOUT.graph.adj.get(this.from) ?? []).filter((n) => !LAYOUT.graph.nodes.get(n)!.seat && n !== this.prev);
    const list = opts.length ? opts : (LAYOUT.graph.adj.get(this.from) ?? []).filter((n) => !LAYOUT.graph.nodes.get(n)!.seat);
    this.to = list[Math.floor(Math.random() * list.length)] ?? this.from;
    const b = nodePos(this.to);
    this.len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    this.t = 0;
  }

  update(dt: number): void {
    this.anim += dt;
    this.t += (11 * dt) / this.len;
    if (this.t >= 1) {
      this.prev = this.from;
      this.from = this.to;
      this.pickEdge();
    }
    const a = nodePos(this.from);
    const b = nodePos(this.to);
    this.x = a.x + (b.x - a.x) * Math.min(1, this.t);
    this.y = a.y + (b.y - a.y) * Math.min(1, this.t);
  }

  draw(ctx: Ctx): void {
    const x = snap(this.x);
    const y = snap(this.y);
    rect(ctx, x - 4, y - 1, 9, 3, "rgba(0,0,0,0.25)");
    rect(ctx, x - 3, y - 4, 7, 4, "#c9ced8");
    rect(ctx, x - 4, y - 3, 9, 2, "#c9ced8");
    rect(ctx, x - 3, y - 4, 7, 1, "#eef1f6");
    rect(ctx, x - 1, y - 3, 3, 2, "#2b2f3a");
    rect(ctx, x + 2, y - 3, 1, 1, Math.floor(this.anim * 3) % 2 ? "#5ee08a" : "#2f8a52");
    // spinning brush
    const k = Math.floor(this.anim * 10) % 2;
    rect(ctx, x - 4 + k, y, 1, 1, "#4a5062");
    rect(ctx, x + 4 - k, y, 1, 1, "#4a5062");
  }
}
