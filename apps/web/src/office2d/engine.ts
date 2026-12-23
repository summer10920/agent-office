import type { Snapshot, SnapshotAgent } from "@agent-office/shared";
import { Actor, type World } from "./actor";
import {
  BOARD_CELLS,
  drawBoardDots,
  drawLamps,
  drawSeatOverlay,
  drawSofaBack,
  drawClock,
  drawDeskDynamic,
  drawDeskGlow,
  drawElevatorBack,
  drawElevatorDoors,
  drawPantryDynamic,
  drawRack,
  drawSky,
  drawTV,
  drawTVGlow,
  drawFanShadows,
  drawStringLights,
  nightFactor,
  renderStatic,
  type DeskView,
} from "./art";
import { RES, refine, snap } from "./fine";
import { placeLabels, type Block } from "./labels";
import { BOARD, H, LAYOUT, PUNCH_CLOCK, RACK, SHELF, SOFA_A, W, nodePos, type Desk } from "./layout";
import { drawBook, drawBubble, drawChar, drawChip, drawEnvelope, drawNote, drawUnread, drawZs } from "./sprite";
import { hash as hashStr } from "./sprite";
import { Cat, Vacuum, type PetWorld } from "./pets";

// CONTRACT between the React app and the 2D engine; class name, constructor and these four methods are stable.

export type HotspotId = "shelf" | "kiosk" | "server" | "meeting" | "printer" | "archive";
export interface HotspotState {
  label: string;
  enabled: boolean;
  badge?: number;
}

export interface Office2DOptions {
  /** Called when the user clicks an agent (id like "loki#1") or empty space (null). */
  onSelect(agentId: string | null): void;
  /** Called when an enabled in-world hotspot (shelf, punch clock, server rack, team board, printer, filing cabinets) is clicked. */
  onHotspot?(id: HotspotId): void;
}

const HOT_RECT: Record<HotspotId, { x: number; y: number; w: number; h: number }> = {
  shelf: { x: 110, y: 4, w: 44, h: 48 },
  kiosk: { x: 190, y: 6, w: 20, h: 44 },
  server: { x: 5, y: 13, w: 26, h: 38 },
  meeting: { x: 210, y: 2, w: 82, h: 26 },
  printer: { x: 26, y: 174, w: 24, h: 24 },
  archive: { x: 53, y: 181, w: 29, h: 16 },
};
const HOT_IDS: HotspotId[] = ["shelf", "kiosk", "server", "meeting", "printer", "archive"];
const HOT_DEFAULT: Record<HotspotId, HotspotState> = {
  shelf: { label: "書櫃", enabled: true },
  kiosk: { label: "打卡機", enabled: true },
  server: { label: "機房", enabled: true },
  meeting: { label: "團隊（黑板）", enabled: true },
  printer: { label: "影印機（匯出對話紀錄）", enabled: true },
  archive: { label: "檔案櫃（全站匯出）", enabled: true },
};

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
  /** true: scale by the exact canvas size (fills the height, slightly uneven pixels); false: snap to whole-number scales. */
  exactFit = false;

  private ctx: CanvasRenderingContext2D | null;
  private off: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private statics: HTMLCanvasElement;
  private big: HTMLCanvasElement | null = null;
  private actors = new Map<string, Actor>();
  private agents = new Map<string, SnapshotAgent>();
  private deskOf = new Map<string, number>();
  private sleepOf = new Map<string, { idx: number; user: string }>();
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
  private punchGlow = 0;
  private overs: (() => void)[] = [];
  private view: View = { s: 1, ox: 0, oy: 0 };
  private skills = 0;
  private counts = { busy: 0, chilling: 0, sleeping: 0 };
  private errCount = 0;
  private hot: Record<HotspotId, HotspotState> = { ...HOT_DEFAULT };
  private hoverHot: HotspotId | null = null;
  private facts: { text: string; at: number }[] = [];
  private printAt = 8;
  private labelSlots = new Map<string, number>();
  /** badges and bubbles drawn this frame (logical pixels), kept clear of name tags */
  private badges: Block[] = [];
  private cat: Cat;
  private vac = new Vacuum();

  private world: World = {
    actors: this.actors,
    rand: () => Math.random(),
    deskOf: (id) => {
      const i = this.deskOf.get(id);
      return i === undefined ? null : (LAYOUT.desks[i] ?? null);
    },
    claimSleep: (id, user, x, y) => {
      const have = this.sleepOf.get(id);
      if (have) return have.idx;
      const used = new Set<number>();
      for (const v of this.sleepOf.values()) used.add(v.idx);
      let best = -1;
      let bc = Infinity;
      for (const sp of LAYOUT.sleepSpots) {
        if (used.has(sp.idx)) continue;
        let cost = Math.hypot(sp.pos.x - x, sp.pos.y - y) * 0.25 + (sp.kind === "stand" ? 1000 : 0);
        // spread teammates apart
        for (const [oid, v] of this.sleepOf) {
          if (oid === id || v.user !== user) continue;
          const o = LAYOUT.sleepSpots[v.idx]!;
          if (Math.hypot(o.pos.x - sp.pos.x, o.pos.y - sp.pos.y) < 24) cost += 14;
        }
        cost += (sp.idx * 7) % 5;
        if (cost < bc) {
          bc = cost;
          best = sp.idx;
        }
      }
      if (best >= 0) this.sleepOf.set(id, { idx: best, user });
      return best;
    },
    releaseSleep: (id) => {
      this.sleepOf.delete(id);
    },
    door: () => {
      this.doorHold = Math.max(this.doorHold, 1.8);
    },
  };

  constructor(private canvas: HTMLCanvasElement, private opts: Office2DOptions) {
    this.ctx = canvas.getContext("2d");
    this.off = document.createElement("canvas");
    this.off.width = W * RES;
    this.off.height = H * RES;
    this.octx = this.off.getContext("2d")!;
    this.octx.imageSmoothingEnabled = false;
    this.octx.scale(RES, RES); // everything below draws in logical pixels
    this.statics = refine(renderStatic());
    const pw: PetWorld = {
      rand: () => Math.random(),
      agents: () => [...this.actors.values()].filter((a) => !a.gone && !a.leaving).map((a) => ({ id: a.id, x: a.x, y: a.y })),
      freeSpots: () => {
        const used = new Set<number>();
        for (const v of this.sleepOf.values()) used.add(v.idx);
        return LAYOUT.sleepSpots.filter((sp) => sp.kind !== "stand" && !used.has(sp.idx)).map((sp) => ({ idx: sp.idx, x: sp.pos.x, y: sp.pos.y, node: sp.node }));
      },
      spotTaken: (idx) => {
        for (const v of this.sleepOf.values()) if (v.idx === idx) return true;
        return false;
      },
      freeDesks: () => {
        const out: ReturnType<PetWorld["freeDesks"]> = [];
        for (const d of LAYOUT.desks) {
          let taken = false;
          for (const [id, i] of this.deskOf) {
            const ag = this.agents.get(id);
            if (i === d.idx && ag && ag.status !== "offline") taken = true;
          }
          if (taken) continue;
          // climb up between two chairs, not over a chair back
          const gap = d.cx + d.w / 2;
          const y = d.ry + 5;
          out.push({ x: gap - 5, y, node: d.accessNode, via: [{ x: gap, y: nodePos(d.accessNode).y }, { x: gap, y }] });
        }
        return out;
      },
    };
    this.cat = new Cat(pw);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerleave", this.onLeave);
    document.addEventListener("visibilitychange", this.onVis);
    this.start();
  }

  // ------------------------------------------------------------ public API

  /** Feed the newest office snapshot. */
  update(snapshot: Snapshot): void {
    try {
      this.applySnapshot(snapshot);
    } catch (e) {
      this.warn(e);
    }
  }

  /** Labels / enabled flags / badges of the in-world menu objects (Traditional Chinese labels from the app). */
  setHotspots(state: Partial<Record<HotspotId, HotspotState>>): void {
    for (const id of HOT_IDS) {
      const st = state[id];
      if (st) this.hot[id] = { label: st.label, enabled: st.enabled, badge: st.badge };
    }
    if (this.hoverHot && !this.hot[this.hoverHot].enabled) this.hoverHot = null;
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
        else {
          actor.holdT = 0.9;
          actor.needPunch = true;
          this.world.door();
        }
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
      if (e.kind === "msg" && e.to) this.actors.get(e.to)?.receiveMail();
      if (!sender) continue;
      if (e.kind === "msg") sender.enqueue("msg", e.to);
      else sender.enqueue("shelf", null);
      this.facts.push({ text: e.kind === "msg" ? `${e.from} \u2192 ${e.to ?? "?"}` : `${e.from} @ shelf`, at: this.t });
      if (this.facts.length > 12) this.facts.shift();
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
    this.cat.update(dt);
    this.vac.update(dt);
    this.printAt -= dt;
    if (this.printAt < -2.5) this.printAt = 20 + Math.random() * 25;
    this.facts = this.facts.filter((f) => this.t - f.at < 20);
    let punching = false;
    for (const a of this.actors.values()) {
      if (a.punching) punching = true;
      if (a.leaving && a.goal && a.goal.kind === "leave" && Math.hypot(a.x - 176, a.y - 46) < 30) this.doorHold = Math.max(this.doorHold, 0.9);
    }
    if (punching) this.punchGlow = 1.6;
    else if (this.punchGlow > 0) this.punchGlow -= dt;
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
        this.sleepOf.delete(a.id);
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
    o.drawImage(this.statics, 0, 0, W, H);

    drawClock(o, new Date());
    drawElevatorBack(o, this.doorOpen);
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
      const seatedNow = actor?.seatedDesk;
      return {
        mail: !!actor && !offline && !!seatedNow && seatedNow.idx === desk.idx && actor.mailing,
        desk,
        owner: id,
        ownerHex: ag ? (actor?.hex ?? hexOf(ag)) : null,
        ownerOffline: offline,
        mode,
      };
    });
    const frontViews: DeskView[] = [];
    for (const v of views) {
      if (v.desk.face === "u") {
        frontViews.push(v);
        continue;
      }
      drawDeskDynamic(o, v, t);
    }

    drawFanShadows(o, nf, t);
    this.drawAmbient(o, t);
    this.vac.draw(o);
    // depth-sorted scene: actors, cat, sofa backs, elevator doors
    const labels: Label[] = [];
    this.overs = [];
    this.badges = [];
    const items: { y: number; fn: () => void }[] = [];
    for (const a of this.actors.values()) {
      if (a.gone) continue;
      items.push({ y: a.y, fn: () => this.drawActor(o, a, t, labels) });
    }
    // up-facing desks: screens are drawn in front of the far row's monitor backs but behind the seated agent
    for (const v of frontViews) {
      items.push({
        y: v.desk.ry + 5,
        fn: () => drawDeskDynamic(o, v, t),
      });
    }
    items.push({ y: this.cat.y, fn: () => this.cat.draw(o) });
    items.push({ y: SOFA_A.feet + 2, fn: () => drawSofaBack(o) });
    items.push({ y: 48.9, fn: () => drawElevatorDoors(o, this.doorOpen, t) });
    items.sort((p, q) => p.y - q.y);
    for (const it of items) it.fn();
    // lighting
    if (nf > 0.02) {
      o.globalAlpha = 0.34 * nf;
      o.fillStyle = "#0a1038";
      o.fillRect(0, 0, W, H);
      o.globalAlpha = 1;
      drawLamps(o, nf, t);
      drawTVGlow(o, nf, t);
      for (const v of views) if (v.mode === "busy" || v.mode === "idle") drawDeskGlow(o, v, 0.6 + 0.4 * nf);
    } else {
      for (const v of views) if (v.mode === "busy") drawDeskGlow(o, v, 0.5);
    }

    // lights and status badges are not dimmed at night
    drawStringLights(o, nf, t);
    for (const fn of this.overs) fn();
    const list = [...this.actors.values()].filter((a) => !a.gone);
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

    this.drawHotspots(o, t);

    // ---- blit
    let s = Math.min(cw / W, ch / H);
    const si = Math.floor(s);
    if (!this.exactFit && si >= 1 && s / si <= 1.2) s = si;
    const ox = Math.floor((cw - W * s) / 2);
    const oy = Math.floor((ch - H * s) / 2);
    this.view = { s, ox, oy };
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, cw, ch);
    this.blit(ctx, ox, oy, s);

    this.drawText(ctx, labels, v2(this.view), t);
  }

  /**
   * Copies the scene to the page. At small, uneven scales plain nearest-neighbour would make some pixels visibly fatter
   * than others, so it is first enlarged to the next whole scale and then shrunk smoothly.
   */
  private blit(ctx: CanvasRenderingContext2D, ox: number, oy: number, s: number): void {
    const w = Math.round(W * s);
    const h = Math.round(H * s);
    const k = Math.ceil(s / RES - 0.01);
    if (k > 4 || Math.abs(s / RES - k) < 0.02) {
      ctx.drawImage(this.off, ox, oy, w, h);
      return;
    }
    const big = (this.big ??= document.createElement("canvas"));
    if (big.width !== this.off.width * k || big.height !== this.off.height * k) {
      big.width = this.off.width * k;
      big.height = this.off.height * k;
    }
    const bctx = big.getContext("2d")!;
    bctx.imageSmoothingEnabled = false;
    bctx.drawImage(this.off, 0, 0, big.width, big.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "medium";
    ctx.drawImage(big, ox, oy, w, h);
    ctx.imageSmoothingEnabled = false;
  }

  private drawHotspots(o: CanvasRenderingContext2D, t: number): void {
    // punch clock: light, card and flash
    const P = PUNCH_CLOCK;
    const glow = this.punchGlow > 0;
    o.fillStyle = glow ? "#5ee08a" : "#1f5a33";
    o.fillRect(P.x + 7, P.y + 12, 2, 2);
    o.fillStyle = glow ? "#6a2226" : Math.floor(t * 1.2) % 2 ? "#ff5a4a" : "#c0392b";
    o.fillRect(P.x + 2, P.y + 12, 2, 2);
    if (this.punchGlow > 0.9) {
      o.globalAlpha = Math.min(0.5, (this.punchGlow - 0.9) * 0.9);
      o.fillStyle = "#ffffff";
      o.fillRect(P.x, P.y + 3, P.w, 21);
      o.globalAlpha = 1;
    }
    if (this.hot.kiosk.enabled) {
      o.fillStyle = "rgba(94,224,138,0.18)";
      if (glow) o.fillRect(P.x - 2, P.y + 24, P.w + 4, 6);
    }
    // locked server rack
    if (!this.hot.server.enabled) {
      const RX = RACK.x;
      const RY = RACK.y;
      o.fillStyle = "rgba(8,10,20,0.45)";
      o.fillRect(RX, RY, RACK.w, RACK.h);
      o.fillStyle = "#10141c";
      o.fillRect(RX + 5, RY + 11, 10, 10);
      o.fillRect(RX + 6, RY + 6, 8, 1);
      o.fillStyle = "#c9ced8";
      o.fillRect(RX + 7, RY + 7, 6, 1);
      o.fillRect(RX + 6, RY + 8, 1, 4);
      o.fillRect(RX + 13, RY + 8, 1, 4);
      o.fillStyle = "#f2c230";
      o.fillRect(RX + 6, RY + 12, 8, 8);
      o.fillStyle = "#7a5a0a";
      o.fillRect(RX + 9, RY + 15, 2, 2);
    }
    // locked filing cabinets: one small padlock on the middle one
    if (!this.hot.archive.enabled) {
      const AX = HOT_RECT.archive.x + 1;
      const AY = HOT_RECT.archive.y + 1;
      o.fillStyle = "rgba(8,10,20,0.35)";
      o.fillRect(AX, AY, 27, 14);
      o.fillStyle = "#10141c";
      o.fillRect(AX + 10, AY + 6, 7, 6);
      o.fillRect(AX + 11, AY + 2, 5, 1);
      o.fillStyle = "#c9ced8";
      o.fillRect(AX + 12, AY + 3, 3, 1);
      o.fillRect(AX + 11, AY + 4, 1, 3);
      o.fillRect(AX + 15, AY + 4, 1, 3);
      o.fillStyle = "#f2c230";
      o.fillRect(AX + 11, AY + 7, 5, 4);
      o.fillStyle = "#7a5a0a";
      o.fillRect(AX + 13, AY + 8, 1, 2);
    }
    for (const id of HOT_IDS) {
      const st = this.hot[id];
      if (!st.enabled) continue;
      const r = HOT_RECT[id];
      if (this.hoverHot === id) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 6);
        o.globalAlpha = 0.35 + 0.4 * pulse;
        o.fillStyle = "#ffffff";
        o.fillRect(r.x, r.y, r.w, 1);
        o.fillRect(r.x, r.y + r.h - 1, r.w, 1);
        o.fillRect(r.x, r.y, 1, r.h);
        o.fillRect(r.x + r.w - 1, r.y, 1, r.h);
        o.globalAlpha = 0.12 * pulse;
        o.fillRect(r.x, r.y, r.w, r.h);
        o.globalAlpha = 1;
      } else {
        // twinkle every few seconds, staggered per object
        const k = (t + HOT_IDS.indexOf(id) * 1.7) % 5;
        if (k < 0.7) {
          const sx = r.x + 3 + Math.floor(((t * 3) % 7) * (r.w - 6) / 7) ;
          const sy = r.y + 3 + ((Math.floor(t / 5) * 5 + HOT_IDS.indexOf(id) * 3) % Math.max(4, r.h - 6));
          o.fillStyle = "#ffffff";
          const a = k < 0.35 ? 1 : 0;
          o.fillRect(sx, sy, 1, 1);
          o.fillRect(sx - 1 - a, sy, 1, 1);
          o.fillRect(sx + 1 + a, sy, 1, 1);
          o.fillRect(sx, sy - 1 - a, 1, 1);
          o.fillRect(sx, sy + 1 + a, 1, 1);
        }
      }
    }
  }

  private hotAt(x: number, y: number): HotspotId | null {
    for (const id of HOT_IDS) {
      const r = HOT_RECT[id];
      if (this.hot[id].enabled && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return id;
    }
    return null;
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
    if (pose === "stretch" || pose === "sleepStand") dir = "d";
    const seated = a.seatedDesk;
    const ground = pose === "stand" || pose === "walk" || pose === "drink" || pose === "stretch" || pose === "sleepStand";
    const sel = this.selected === a.id;
    const hov = this.hover === a.id;
    if (a.fade < 1) o.globalAlpha = a.fade;
    const inDoor = a.y < 48;
    if (ground || a.onSofa) {
      if (sel || hov) this.ring(o, a.x, a.y + (a.onSofa ? 4 : 0), sel);
      if (ground && !inDoor) {
        o.fillStyle = "rgba(0,0,0,0.16)";
        o.fillRect(snap(a.x) - 5, snap(a.y), 11, 1);
        o.fillStyle = "rgba(0,0,0,0.3)";
        o.fillRect(snap(a.x) - 4, snap(a.y), 9, 1);
        o.fillStyle = "rgba(0,0,0,0.2)";
        o.fillRect(snap(a.x) - 3, snap(a.y) + 1, 7, 1);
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
    if (seated) drawSeatOverlay(o, seated);
    o.globalAlpha = 1;

    this.overs.push(() => {
    // head top (logical y) per pose
    let headTop = a.y - 12;
    if (pose === "type" || pose === "sitIdle") headTop = a.y - (a.seatedDesk && a.seatedDesk.face === "d" ? 10 : 9);
    else if (pose === "sleepBack" || pose === "sleepSide") headTop = a.y - 9;
    else if (pose === "sleepSofa") headTop = a.y - 7;
    else if (pose === "sleepLie") headTop = a.y - 5;
    if (a.look.style === 2) headTop -= 1;
    let cur = headTop - 2;
    const block = (cx: number, top: number, w: number, h: number): void => { this.badges.push({ owner: a.id, x: cx - w / 2, y: top, w, h }); };
    if (a.sleeping) drawZs(o, a.x + (hashStr(a.id) % 3), headTop, t + (hashStr(a.id) % 7), this.counts.sleeping > 5 ? 1 : 3);
    if (a.sipping) drawNote(o, a.x + 6, headTop + 2, a.anim);
    const bub = a.bubble;
    if (bub) {
      drawBubble(o, a.x, cur + 1, bub, a.anim);
      block(a.x, cur - 9, 15, 10);
      cur -= bub === "bang" ? 11 : bub === "think" ? 11 : 9;
    }
    if (a.browsing) {
      drawBook(o, a.x, cur - 7, a.anim);
      cur -= 10;
    }
    if (a.carryingMail) {
      drawEnvelope(o, a.x - 3, cur - 5 + Math.sin(a.anim * 8));
      cur -= 8;
    }
    if (seated && !bub) {
      // seated typists: badges sit beside the head so pods stay readable
      drawChip(o, a.x + 10, headTop, a.status, a.anim, false);
      block(a.x + 10, headTop, 11, 11);
      if (a.unread > 0) {
        // stacked on the status badge, away from the desk: the other side of the head belongs to the next seat's badge
        const top = headTop + (seated.face === "d" ? -11.5 : 11.5);
        drawUnread(o, a.x + 10, top, a.anim, false);
        this.badges.push({ owner: "", x: a.x + 4.5, y: top, w: 11, h: 12 }); // the own name tag moves aside too
      }
    } else if (!(a.sleeping && this.counts.sleeping > 4)) {
      drawChip(o, a.x, cur - 13, a.status, a.anim);
      block(a.x, cur - 13, 11, 13);
      if (a.unread > 0) {
        drawUnread(o, a.x + 11, cur - 13, a.anim);
        block(a.x + 11, cur - 13, 11, 14);
      }
      cur -= 14;
    } else cur -= 2;
    labels.push({ id: a.id, x: a.x, top: cur, hex: a.hex });
    });
  }

  private ring(o: CanvasRenderingContext2D, x: number, y: number, selected: boolean): void {
    const rx = selected ? 8 : 7;
    const ry = selected ? 3 : 2.5;
    o.fillStyle = selected ? "#ffffff" : "rgba(255,255,255,0.55)";
    for (let i = 0; i < 56; i++) {
      const ang = (i / 56) * Math.PI * 2;
      o.fillRect(snap(x + Math.cos(ang) * rx), snap(y + Math.sin(ang) * ry), 1, 1);
    }
    if (selected) {
      o.fillStyle = "rgba(255,255,255,0.18)";
      o.fillRect(snap(x) - 6, snap(y) - 1, 13, 3);
    }
  }

  private drawAmbient(o: CanvasRenderingContext2D, t: number): void {
    // water cooler bubbles
    for (let k = 0; k < 3; k++) {
      const ph = (t * 0.9 + k / 3) % 1;
      o.fillStyle = "rgba(255,255,255,0.85)";
      o.fillRect(14 + k * 3, 184 - Math.round(ph * 6), 1, 1);
    }
    // plant leaves sway
    for (const [px, py] of [[176, 180], [156, 36], [203, 108]] as const) {
      const sw = Math.round(Math.sin(t * 1.6 + px) * 1.5);
      o.fillStyle = "#8be09a";
      o.fillRect(px + sw, py, 1, 1);
      o.fillRect(px - 4 - sw, py + 3, 1, 1);
      o.fillStyle = "#1f7a38";
      o.fillRect(px + 3 + sw, py + 4, 1, 1);
    }
    // printer paper
    if (this.printAt < 0 && this.printAt > -2.5) {
      const p = -this.printAt / 2.5;
      const h = Math.min(5, Math.round(p * 8));
      o.fillStyle = "#ffffff";
      o.fillRect(33, 177 - h, 9, h);
      o.fillStyle = "#8a93a6";
      if (h > 2) o.fillRect(35, 176 - h + 2, 5, 1);
      if (Math.floor(t * 6) % 2) {
        o.fillStyle = "#5ee08a";
        o.fillRect(42, 179, 2, 1);
      }
    }
  }

  private drawText(ctx: CanvasRenderingContext2D, labels: Label[], v: View, t: number): void {
    const { s, ox, oy } = v;
    const dpr = window.devicePixelRatio || 1;
    const fs = Math.max(10 * dpr, Math.min(15 * dpr, Math.round(s * 3.8)));
    const mono = "ui-monospace, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    const cw = this.canvas.width;
    const outline = (txt: string, x: number, y: number, color: string): void => {
      ctx.lineWidth = Math.max(2, fs * 0.28);
      ctx.strokeStyle = "rgba(8,10,18,0.9)";
      ctx.lineJoin = "round";
      ctx.strokeText(txt, x, y);
      ctx.fillStyle = color;
      ctx.fillText(txt, x, y);
    };

    // board: counts
    const names = ["busy", "chill", "zzz"];
    const vals = [this.counts.busy, this.counts.chilling, this.counts.sleeping];
    const small = Math.max(7 * dpr, fs * 0.72);
    ctx.textAlign = "left";
    for (let i = 0; i < 3; i++) {
      const c = BOARD_CELLS[i]!;
      ctx.font = `bold ${fs * 0.9}px ${mono}`;
      outline(String(vals[i]), ox + (c.x + 6.5) * s, oy + (c.y + 2.6) * s, "#ffffff");
      ctx.font = `${small}px ${mono}`;
      ctx.fillStyle = "#8b99b5";
      ctx.fillText(names[i]!, ox + (c.x + 12.5) * s, oy + (c.y + 2.6) * s);
    }
    // board: recent facts (ids only)
    const recent = this.facts.slice(-4);
    ctx.font = `${Math.max(7 * dpr, fs * 0.8)}px ${mono}`;
    recent.forEach((f, i) => {
      const age = t - f.at;
      ctx.globalAlpha = Math.max(0, Math.min(1, (20 - age) / 5));
      ctx.fillStyle = f.text.includes("shelf") ? "#f6e7b4" : "#9ad0ff";
      ctx.fillText(f.text, ox + (BOARD.x + 31) * s, oy + (BOARD.y + 2.8 + i * 4.8) * s);
    });
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.font = `bold ${small}px ${mono}`;
    outline(`SKILLS ${this.skills}`, ox + (SHELF.x + SHELF.w / 2) * s, oy + (SHELF.y + 3.5) * s, "#f6e7b4");

    // hotspot badges
    for (const id of HOT_IDS) {
      const st = this.hot[id];
      const r = HOT_RECT[id];
      if (st.enabled && st.badge && st.badge > 0) {
        const bx = ox + (r.x + r.w - 2) * s;
        const by = oy + (r.y + 3) * s;
        const rad = fs * 0.75;
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1, dpr);
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${fs * 0.85}px ${mono}`;
        ctx.textAlign = "center";
        ctx.fillText(st.badge > 99 ? "99+" : String(st.badge), bx, by + 0.5);
      }
    }

    // punch clock time
    {
      const P = PUNCH_CLOCK;
      const d = new Date();
      const tx = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      ctx.font = `bold ${Math.max(6 * dpr, 3.1 * s)}px ${mono}`;
      ctx.textAlign = "center";
      ctx.fillStyle = "#5ee08a";
      ctx.fillText(Math.floor(t * 1) % 2 ? tx : tx.replace(":", " "), ox + (P.x + 5.5) * s, oy + (P.y + 7.6) * s);
    }
    // name tags: selected/hovered placed first and drawn last
    ctx.font = `bold ${fs}px ${mono}`;
    const h = fs * 1.4;
    const pad = fs * 0.8;
    const prio = (l: Label): number => (l.id === this.selected ? 2 : l.id === this.hover ? 1 : 0);
    // crowd control: in a dense cluster (> 6 agents within a 40x40 logical area) only hovered/selected agents keep their id tag
    const crowded = (l: Label): boolean => {
      if (prio(l) > 0) return false;
      let n = 0;
      for (const o2 of labels) if (Math.abs(o2.x - l.x) <= 20 && Math.abs(o2.top - l.top) <= 20) n++;
      return n > 6;
    };
    const placed = placeLabels(
      labels.filter((l) => !crowded(l)).map((l) => ({ l, id: l.id, w: ctx.measureText(l.id).width + pad, ax: ox + l.x * s, ay: oy + l.top * s, prio: prio(l) })),
      h,
      cw,
      this.labelSlots,
      this.badges.map((b) => ({ owner: b.owner, x: ox + b.x * s, y: oy + b.y * s, w: b.w * s, h: b.h * s })),
    );
    for (const p of placed) {
      if (!p.moved) continue;
      ctx.strokeStyle = "rgba(230,236,255,0.6)";
      ctx.lineWidth = Math.max(1, dpr);
      ctx.beginPath();
      ctx.moveTo(p.cx, p.cy + h / 2);
      ctx.lineTo(p.ax, p.ay);
      ctx.stroke();
    }
    for (const p of placed.slice().reverse()) {
      const sel = p.l.id === this.selected;
      const hov = p.l.id === this.hover;
      ctx.fillStyle = sel ? "rgba(255,255,255,0.97)" : "rgba(12,16,26,0.86)";
      roundRect(ctx, p.cx - p.w / 2, p.cy - h / 2, p.w, h, h * 0.3);
      ctx.fill();
      ctx.lineWidth = Math.max(1, dpr) * (sel ? 2 : 1);
      ctx.strokeStyle = hov && !sel ? "#ffffff" : p.l.hex;
      ctx.stroke();
      ctx.fillStyle = sel ? "#0c101a" : "#f4f7ff";
      ctx.fillText(p.l.id, p.cx, p.cy + 0.5);
    }

    // hotspot hover label chips: above the agent tags
    for (const id of HOT_IDS) {
      const st = this.hot[id];
      const r = HOT_RECT[id];
      if (this.hoverHot === id && st.enabled) {
        ctx.font = `bold ${fs * 1.1}px ui-sans-serif, system-ui, "PingFang TC", "Microsoft JhengHei", sans-serif`;
        ctx.textAlign = "center";
        const w = ctx.measureText(st.label).width + fs * 1.2;
        const h = fs * 1.9;
        const bob = Math.sin(t * 5) * fs * 0.15;
        const cx = Math.max(w / 2 + 2, Math.min(cw - w / 2 - 2, ox + (r.x + r.w / 2) * s));
        let cy = oy + (r.y - 3) * s - h / 2 + bob;
        if (cy < h / 2 + 2) cy = oy + (r.y + r.h + 4) * s + h / 2 + bob;
        ctx.fillStyle = "rgba(255,255,255,0.97)";
        roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h * 0.4);
        ctx.fill();
        ctx.strokeStyle = "#3b82f6";
        ctx.lineWidth = Math.max(1.5, dpr * 1.5);
        ctx.stroke();
        ctx.fillStyle = "#101828";
        ctx.fillText(st.label, cx, cy + 1);
        ctx.font = `bold ${fs}px ${mono}`;
      }
    }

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
      this.hoverHot = this.hover ? null : this.hotAt(p.x, p.y);
      this.canvas.style.cursor = this.hover || this.hoverHot ? "pointer" : "";
    } catch (e) {
      this.warn(e);
    }
  };

  private onDown = (ev: PointerEvent): void => {
    try {
      const p = this.toLogical(ev);
      const id = this.pick(p.x, p.y);
      if (!id) {
        const h = this.hotAt(p.x, p.y);
        if (h) {
          this.opts.onHotspot?.(h);
          return;
        }
      }
      this.selected = id;
      this.opts.onSelect(id);
    } catch (e) {
      this.warn(e);
    }
  };

  private onLeave = (): void => {
    this.hover = null;
    this.hoverHot = null;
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
