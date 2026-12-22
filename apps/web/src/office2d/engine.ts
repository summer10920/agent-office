import type { Snapshot, SnapshotAgent } from "@agent-office/shared";
import { Actor, type World } from "./actor";
import {
  BOARD_CELLS,
  drawBoardDots,
  drawChair,
  drawClock,
  drawDeskDim,
  drawDeskDynamic,
  drawDeskGlow,
  drawElevator,
  drawPantryDynamic,
  drawRack,
  drawSky,
  drawTV,
  nightFactor,
  renderStatic,
  type DeskView,
} from "./art";
import { BOARD, H, LAYOUT, SHELF, W, type Desk } from "./layout";
import { drawBook, drawBubble, drawChar, drawChip, drawEnvelope, drawZs } from "./sprite";

// CONTRACT between the React app and the 2D engine; class name, constructor and these four methods are stable.

export interface Office2DOptions {
  /** Called when the user clicks an agent (id like "loki#1") or empty space (null). */
  onSelect(agentId: string | null): void;
}

interface Label {
  id: string;
  x: number;
  top: number;
  hex: string;
}

interface View {
  s: number;
  ox: number;
  oy: number;
}

const BG = "#0b0e14";

export class Office2D {
  /** Fake the local hour (0-24) for testing the day/night sky. null = real clock. */
  hourOverride: number | null = null;

  private ctx: CanvasRenderingContext2D | null;
  private off: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private statics: HTMLCanvasElement;
  private actors = new Map<string, Actor>();
  private agents = new Map<string, SnapshotAgent>();
  private deskOf = new Map<string, number>();
  private sofa = new Map<string, number>();
  private seen = new Map<string, number>();
  private first = true;
  private selected: string | null = null;
  private hover: string | null = null;
  private raf = 0;
  private last = 0;
  private t = 0;
  private destroyed = false;
  private doorOpen = 0;
  private doorHold = 0;
  private view: View = { s: 1, ox: 0, oy: 0 };
  private skills = 0;
  private lastNow = 0;
  private counts = { busy: 0, chilling: 0, sleeping: 0 };
  private errCount = 0;

  private world: World = {
    actors: this.actors,
    rand: () => Math.random(),
    deskOf: (id) => {
      const i = this.deskOf.get(id);
      return i === undefined ? null : (LAYOUT.desks[i] ?? null);
    },
    claimSofa: (id) => {
      const have = this.sofa.get(id);
      if (have !== undefined) return have;
      const used = new Set(this.sofa.values());
      for (let i = 0; i < LAYOUT.sofaSeats.length; i++) {
        if (!used.has(i)) {
          this.sofa.set(id, i);
          return i;
        }
      }
      return -1;
    },
    releaseSofa: (id) => {
      this.sofa.delete(id);
    },
    door: () => {
      this.doorHold = 2.4;
    },
  };

  constructor(private canvas: HTMLCanvasElement, private opts: Office2DOptions) {
    this.ctx = canvas.getContext("2d");
    this.off = document.createElement("canvas");
    this.off.width = W;
    this.off.height = H;
    this.octx = this.off.getContext("2d")!;
    this.octx.imageSmoothingEnabled = false;
    this.statics = renderStatic();
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerleave", this.onLeave);
    document.addEventListener("visibilitychange", this.onVis);
    this.start();
  }

  // ------------------------------------------------------------ public API

  /** Feed the newest /api/state snapshot (the app polls every ~2s). */
  update(snapshot: Snapshot): void {
    try {
      this.applySnapshot(snapshot);
    } catch (e) {
      this.warn(e);
    }
  }

  /** Highlight an agent (selected from the side panel or header chips). null clears it. */
  select(agentId: string | null): void {
    this.selected = agentId;
  }

  /** Stop the animation loop and remove listeners. */
  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointermove", this.onMove);
    this.canvas.removeEventListener("pointerdown", this.onDown);
    this.canvas.removeEventListener("pointerleave", this.onLeave);
    document.removeEventListener("visibilitychange", this.onVis);
    this.canvas.style.cursor = "";
  }

  // ------------------------------------------------------------ snapshot

  private applySnapshot(snap: Snapshot): void {
    const list = Array.isArray(snap?.agents) ? snap.agents.filter((a) => a && typeof a.id === "string") : [];
    const now = Number.isFinite(snap?.now) ? snap.now : Date.now();
    this.lastNow = now;
    this.skills = Array.isArray(snap?.skills) ? snap.skills.length : 0;
    const ids = new Set(list.map((a) => a.id));

    // desks: stable assignment
    for (const id of [...this.deskOf.keys()]) if (!ids.has(id)) this.deskOf.delete(id);
    const used = new Set(this.deskOf.values());
    const fresh = list
      .filter((a) => !this.deskOf.has(a.id))
      .sort((a, b) => (a.user < b.user ? -1 : a.user > b.user ? 1 : a.n - b.n || (a.id < b.id ? -1 : 1)));
    for (const a of fresh) {
      for (let i = 0; i < LAYOUT.desks.length; i++) {
        if (!used.has(i)) {
          this.deskOf.set(a.id, i);
          used.add(i);
          break;
        }
      }
    }

    this.agents.clear();
    const counts = { busy: 0, chilling: 0, sleeping: 0 };
    for (const a of list) {
      this.agents.set(a.id, a);
      if (a.status === "busy") counts.busy++;
      else if (a.status === "chilling") counts.chilling++;
      else if (a.status === "sleeping") counts.sleeping++;
      let actor = this.actors.get(a.id);
      if (!actor) {
        if (a.status === "offline") continue;
        actor = new Actor(this.world, a);
        this.actors.set(a.id, actor);
        if (this.first) actor.teleportToGoal();
        else this.world.door();
      } else actor.setAgent(a);
    }
    this.counts = counts;
    // agents that vanished from the snapshot leave the office
    for (const [id, actor] of this.actors) if (!ids.has(id) && actor.status !== "offline") actor.setStatus("offline");
    if (list.length > 0) this.first = false;

    // events
    const events = Array.isArray(snap?.events) ? snap.events : [];
    for (const e of events) {
      if (!e || (e.kind !== "msg" && e.kind !== "shelf") || !Number.isFinite(e.ago_ms)) continue;
      const stamp = now - e.ago_ms;
      const key = `${e.kind}|${e.from}|${e.to ?? ""}|${stamp}`;
      if (this.seen.has(key)) continue;
      this.seen.set(key, stamp);
      if (e.ago_ms >= 5000) continue;
      const sender = this.actors.get(e.from);
      if (!sender) continue;
      if (e.kind === "msg") sender.enqueue("msg", e.to);
      else sender.enqueue("shelf", null);
    }
    for (const [k, st] of this.seen) if (now - st > 10 * 60_000) this.seen.delete(k);
  }

  // ------------------------------------------------------------ loop

  private start(): void {
    cancelAnimationFrame(this.raf);
    this.last = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  private onVis = (): void => {
    if (this.destroyed) return;
    if (document.hidden) cancelAnimationFrame(this.raf);
    else this.start();
  };

  private frame = (ts: number): void => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (document.hidden) return;
    try {
      let dt = this.last ? (ts - this.last) / 1000 : 0;
      this.last = ts;
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      if (dt > 0.25) dt = 0.05;
      dt = Math.min(dt, 0.1);
      this.step(dt);
      this.render();
    } catch (e) {
      this.warn(e);
    }
  };

  private warn(e: unknown): void {
    if (this.errCount++ < 5) console.warn("[office2d]", e);
  }

  private step(dt: number): void {
    this.t += dt;
    if (this.doorHold > 0) this.doorHold -= dt;
    const target = this.doorHold > 0 ? 1 : 0;
    const dd = target - this.doorOpen;
    this.doorOpen += Math.sign(dd) * Math.min(Math.abs(dd), 3 * dt);
    for (const a of [...this.actors.values()]) {
      try {
        a.update(dt);
      } catch (e) {
        this.warn(e);
        a.goal = null;
        a.path = [];
        a.intr = null;
      }
      if (a.gone) {
        this.actors.delete(a.id);
        this.sofa.delete(a.id);
        if (this.hover === a.id) this.hover = null;
      }
    }
  }

  // ------------------------------------------------------------ render

  private hour(): number {
    if (this.hourOverride !== null) return ((this.hourOverride % 24) + 24) % 24;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  }

  private render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (cw < 2 || ch < 2) return;
    const o = this.octx;
    const t = this.t;
    const hour = this.hour();
    const nf = nightFactor(hour);

    // ---- scene
    drawSky(o, hour, t);
    o.drawImage(this.statics, 0, 0);

    drawClock(o, new Date());
    drawElevator(o, this.doorOpen, t);
    let brewing = false;
    for (const a of this.actors.values()) if (a.brewing) brewing = true;
    drawPantryDynamic(o, t, brewing);
    drawTV(o, t);
    drawRack(o, t);
    drawBoardDots(o, this.counts);

    // desks
    const owners = new Map<number, string>();
    for (const [id, i] of this.deskOf) owners.set(i, id);
    const views: DeskView[] = LAYOUT.desks.map((desk) => {
      const id = owners.get(desk.idx) ?? null;
      const ag = id ? this.agents.get(id) : undefined;
      const actor = id ? this.actors.get(id) : undefined;
      let mode: DeskView["mode"] = "off";
      const offline = !!id && (!ag || ag.status === "offline" || !actor);
      if (id && !offline) {
        const seated = actor?.seatedDesk;
        if (seated && seated.idx === desk.idx) {
          const k = actor!.goal?.kind;
          mode = k === "work" ? "busy" : k === "deskIdle" ? "idle" : "standby";
        } else mode = "standby";
      }
      return {
        desk,
        owner: id,
        ownerHex: ag ? (actor?.hex ?? hexOf(ag)) : null,
        ownerOffline: offline,
        mode,
      };
    });
    for (const v of views) {
      drawDeskDynamic(o, v, t);
      if (v.ownerOffline) drawDeskDim(o, v.desk);
    }

    // actors
    const labels: Label[] = [];
    const list = [...this.actors.values()].filter((a) => !a.gone);
    list.sort((a, b) => a.y - b.y || (a.id < b.id ? -1 : 1));
    for (const a of list) this.drawActor(o, a, t, labels);
    // flying envelopes between chatting agents
    for (const a of list) {
      const pid = a.partnerId;
      if (!pid) continue;
      const b = this.actors.get(pid);
      if (!b) continue;
      const p = (a.anim * 0.8) % 2;
      const q = p < 1 ? p : 2 - p;
      const ex = a.x + (b.x - a.x) * q;
      const ey = a.y - 14 + (b.y - a.y) * q - Math.sin(q * Math.PI) * 7;
      drawEnvelope(o, ex - 3, ey - 2);
    }

    // lighting
    if (nf > 0.02) {
      o.globalAlpha = 0.34 * nf;
      o.fillStyle = "#0a1038";
      o.fillRect(0, 0, W, H);
      o.globalAlpha = 1;
      for (const v of views) if (v.mode === "busy" || v.mode === "idle") drawDeskGlow(o, v, 0.6 + 0.4 * nf);
    } else {
      for (const v of views) if (v.mode === "busy") drawDeskGlow(o, v, 0.5);
    }

    // ---- blit
    let s = Math.min(cw / W, ch / H);
    const si = Math.floor(s);
    if (si >= 1 && s / si <= 1.2) s = si;
    const ox = Math.floor((cw - W * s) / 2);
    const oy = Math.floor((ch - H * s) / 2);
    this.view = { s, ox, oy };
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(this.off, 0, 0, W, H, ox, oy, Math.round(W * s), Math.round(H * s));

    this.drawText(ctx, labels, v2(this.view), t);
  }

  private drawActor(o: CanvasRenderingContext2D, a: Actor, t: number, labels: Label[]): void {
    const pose = a.pose;
    let dir = a.dir;
    if (a.alertT > 0 && !a.moving && a.alertFrom && pose === "stand") {
      const f = this.actors.get(a.alertFrom);
      if (f) {
        const dx = f.x - a.x;
        const dy = f.y - a.y;
        dir = Math.abs(dx) >= Math.abs(dy) * 0.6 ? (dx >= 0 ? "r" : "l") : dy > 0 ? "d" : "u";
      }
    }
    const seated = a.seatedDesk;
    const ground = pose === "stand" || pose === "walk" || pose === "drink";
    const sel = this.selected === a.id;
    const hov = this.hover === a.id;
    if (a.fade < 1) o.globalAlpha = a.fade;
    if (ground || a.onSofa) {
      if (sel || hov) this.ring(o, a.x, a.y + (a.onSofa ? 4 : 0), sel);
      if (ground) {
        o.fillStyle = "rgba(0,0,0,0.28)";
        o.fillRect(Math.round(a.x) - 3, Math.round(a.y), 7, 1);
        o.fillStyle = "rgba(0,0,0,0.14)";
        o.fillRect(Math.round(a.x) - 2, Math.round(a.y) + 1, 5, 1);
      }
    } else if (sel || hov) this.ring(o, a.x, a.y + 4, sel);
    const dim = a.status === "offline" ? 0.5 : 1;
    const raised = pose === "drink" && (a.anim * 0.45) % 1 < 0.5;
    drawChar(o, a.x, a.y, a.look, {
      dir,
      pose,
      frame: a.frame,
      t: a.anim,
      item: a.item,
      raised,
      alpha: dim,
    });
    if (seated) drawChair(o, seated.cx, seated.ry, false);
    o.globalAlpha = 1;

    // head top (logical y) per pose
    let headTop = a.y - 12;
    if (pose === "type" || pose === "sitIdle" || pose === "sleepDesk") headTop = a.y - 10;
    else if (pose === "sleepSofa") headTop = a.y - 7;
    if (a.look.style === 2) headTop -= 1;
    let cur = headTop - 2;
    if (a.sleeping) drawZs(o, a.x, headTop, t);
    const bub = a.bubble;
    if (bub) {
      drawBubble(o, a.x, cur + 1, bub, a.anim);
      cur -= bub === "bang" ? 11 : 9;
    }
    if (a.browsing) {
      drawBook(o, a.x, cur - 7, a.anim);
      cur -= 10;
    }
    if (a.carryingMail) {
      drawEnvelope(o, a.x - 3, cur - 5 + Math.sin(a.anim * 8));
      cur -= 8;
    }
    drawChip(o, a.x, cur - 9, a.status, a.anim);
    if (a.unread > 0) drawEnvelope(o, a.x + 6, cur - 7);
    cur -= 10;
    labels.push({ id: a.id, x: a.x, top: cur, hex: a.hex });
  }

  private ring(o: CanvasRenderingContext2D, x: number, y: number, selected: boolean): void {
    const rx = selected ? 8 : 7;
    const ry = selected ? 3 : 2.5;
    o.fillStyle = selected ? "#ffffff" : "rgba(255,255,255,0.55)";
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2;
      o.fillRect(Math.round(x + Math.cos(ang) * rx), Math.round(y + Math.sin(ang) * ry), 1, 1);
    }
    if (selected) {
      o.fillStyle = "rgba(255,255,255,0.18)";
      o.fillRect(Math.round(x) - 6, Math.round(y) - 1, 13, 3);
    }
  }

  private drawText(ctx: CanvasRenderingContext2D, labels: Label[], v: View, t: number): void {
    const { s, ox, oy } = v;
    const dpr = window.devicePixelRatio || 1;
    const fs = Math.max(8 * dpr, Math.min(13 * dpr, Math.round(s * 3.2)));
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.font = `bold ${fs}px ui-monospace, Menlo, Consolas, monospace`;
    const cw = this.canvas.width;
    const outline = (txt: string, x: number, y: number, color: string): void => {
      ctx.lineWidth = Math.max(2, fs * 0.28);
      ctx.strokeStyle = "rgba(8,10,18,0.9)";
      ctx.lineJoin = "round";
      ctx.strokeText(txt, x, y);
      ctx.fillStyle = color;
      ctx.fillText(txt, x, y);
    };

    // board numbers + labels
    const names = ["busy", "chill", "zzz"];
    const vals = [this.counts.busy, this.counts.chilling, this.counts.sleeping];
    const small = Math.max(7 * dpr, fs * 0.78);
    for (let i = 0; i < 3; i++) {
      const c = BOARD_CELLS[i]!;
      ctx.font = `bold ${fs}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textAlign = "left";
      outline(String(vals[i]), ox + (c.x + 7) * s, oy + (c.y + 2.6) * s, "#ffffff");
      ctx.font = `${small}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.fillStyle = "#8b99b5";
      ctx.fillText(names[i]!, ox + (c.x - 1) * s, oy + (BOARD.y + 15.5) * s);
    }
    ctx.textAlign = "center";
    ctx.font = `bold ${small}px ui-monospace, Menlo, Consolas, monospace`;
    outline(`SKILLS ${this.skills}`, ox + (SHELF.x + SHELF.w / 2) * s, oy + (SHELF.y + 3.5) * s, "#f6e7b4");

    // name tags
    ctx.font = `bold ${fs}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = "center";
    const order = labels.slice().sort((a, b) => Number(a.id === this.selected) - Number(b.id === this.selected));
    for (const l of order) {
      const sel = l.id === this.selected;
      const hov = l.id === this.hover;
      const w = ctx.measureText(l.id).width + fs * 0.8;
      const h = fs * 1.35;
      let cx = ox + l.x * s;
      cx = Math.max(w / 2 + 1, Math.min(cw - w / 2 - 1, cx));
      const cy = Math.max(h / 2 + 1, oy + l.top * s - h * 0.6);
      ctx.fillStyle = sel ? "rgba(255,255,255,0.95)" : "rgba(12,16,26,0.82)";
      roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h * 0.3);
      ctx.fill();
      ctx.lineWidth = Math.max(1, dpr);
      ctx.strokeStyle = sel ? l.hex : hov ? "#ffffff" : l.hex;
      ctx.stroke();
      ctx.fillStyle = sel ? "#0c101a" : "#f1f5ff";
      ctx.fillText(l.id, cx, cy + 0.5);
    }
    void t;
  }

  // ------------------------------------------------------------ pointer

  private toLogical(ev: PointerEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const px = ((ev.clientX - r.left) * this.canvas.width) / Math.max(1, r.width);
    const py = ((ev.clientY - r.top) * this.canvas.height) / Math.max(1, r.height);
    return { x: (px - this.view.ox) / this.view.s, y: (py - this.view.oy) / this.view.s };
  }

  private pick(x: number, y: number): string | null {
    let best: Actor | null = null;
    let bd = Infinity;
    for (const a of this.actors.values()) {
      if (a.gone) continue;
      const d = Math.hypot(a.x - x, a.y - 6 - y);
      if (d > 9) continue;
      if (!best || a.y > best.y + 0.5 || (Math.abs(a.y - best.y) <= 0.5 && d < bd)) {
        best = a;
        bd = d;
      }
    }
    return best ? best.id : null;
  }

  private onMove = (ev: PointerEvent): void => {
    try {
      const p = this.toLogical(ev);
      this.hover = this.pick(p.x, p.y);
      this.canvas.style.cursor = this.hover ? "pointer" : "";
    } catch (e) {
      this.warn(e);
    }
  };

  private onDown = (ev: PointerEvent): void => {
    try {
      const p = this.toLogical(ev);
      const id = this.pick(p.x, p.y);
      this.selected = id;
      this.opts.onSelect(id);
    } catch (e) {
      this.warn(e);
    }
  };

  private onLeave = (): void => {
    this.hover = null;
    this.canvas.style.cursor = "";
  };
}

function v2(v: View): View {
  return v;
}

function hexOf(a: SnapshotAgent): string {
  const map: Record<string, string> = {
    red: "#e5484d",
    orange: "#f08c3a",
    yellow: "#f2c230",
    green: "#3fb950",
    blue: "#3b82f6",
    indigo: "#6366f1",
    purple: "#a855f7",
    gray: "#8b949e",
  };
  return map[a.color] ?? "#8b949e";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export type { Desk };
