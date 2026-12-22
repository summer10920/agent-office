// An agent walking around the office: goals, routine per status, message/shelf interruptions.

import type { SnapshotAgent } from "@agent-office/shared";
import { COLOR_HEX } from "@agent-office/shared";
import {
  CHAT_SPOTS,
  ELEV_DOOR_POS,
  ELEV_NODE,
  LAYOUT,
  OVERFLOW_NODES,
  PUNCH_NODE,
  nid,
  SPOTS,
  WANDER_NODES,
  nodePos,
  type Desk,
  type Dir,
  type Vec,
} from "./layout";
import { nearestNode, route } from "./path";
import { hash, lookFor, type Look, type Pose } from "./sprite";

export type Status = "busy" | "chilling" | "sleeping" | "offline";

export type ActKind =
  | "work"
  | "stand"
  | "sleep"
  | "sleepStand"
  | "coffee"
  | "snack"
  | "look"
  | "wander"
  | "chat"
  | "tv"
  | "deskIdle"
  | "mail"
  | "punch"
  | "leave";

export interface Goal {
  kind: ActKind;
  node: string;
  dest: Vec;
  face: Dir;
  dur: number;
  desk?: Desk;
  sleep?: number;
}

export interface World {
  actors: Map<string, Actor>;
  rand(): number;
  deskOf(id: string): Desk | null;
  /** index of the claimed lounge spot or -1 when every spot is taken */
  claimSleep(id: string, user: string, x: number, y: number): number;
  releaseSleep(id: string): void;
  door(): void;
}

interface Intr {
  kind: "msg" | "shelf";
  target: string | null;
  phase: "walk" | "talk" | "browse";
  t: number;
  age: number;
  replan: number;
  started: boolean;
  node: string;
}

const SPEED = 28;

export class Actor {
  id: string;
  user: string;
  n: number;
  colorName: string;
  hex: string;
  look: Look;
  status: Status = "chilling";
  unread = 0;

  x = ELEV_DOOR_POS.x;
  y = ELEV_DOOR_POS.y;
  dir: Dir = "d";
  path: Vec[] = [];
  goal: Goal | null = null;
  atGoal = false;
  goalT = 0;
  sub = "";
  subT = 0;
  lookT = 0;
  item: "cup" | "snack" | null = null;
  lastAct: ActKind | null = null;

  anim = 0;
  frame = 0;
  private frameT = 0;
  private speed: number;

  intr: Intr | null = null;
  queue: Intr[] = [];
  alertT = 0;
  waitT = 0;
  stretchT = 0;
  alertFrom: string | null = null;

  leaving = false;
  /** seconds to wait inside the elevator for the doors to open */
  holdT = 0;
  /** walk to the punch clock before the next routine goal (arrival / departure) */
  needPunch = false;
  /** mail arrived: go to the own desk and read it */
  mailWant = false;
  mailT = 0;
  gone = false;
  /** 0..1 fade while stepping into the elevator */
  fade = 1;
  hover = false;

  constructor(private world: World, a: SnapshotAgent) {
    this.id = a.id;
    this.user = a.user;
    this.n = a.n;
    this.colorName = a.color;
    this.hex = COLOR_HEX[a.color] ?? COLOR_HEX["gray"]!;
    this.look = lookFor(a.user, this.hex);
    this.speed = SPEED * (0.94 + (hash(a.id) % 13) / 100);
    this.status = a.status;
    this.unread = a.unread;
  }

  get moving(): boolean {
    return this.path.length > 0;
  }

  /** desk index when seated at a desk right now */
  get seatedDesk(): Desk | null {
    const g = this.goal;
    if (!g || !g.desk || this.moving || !this.atGoal || this.intr) return null;
    if (g.kind === "work" || g.kind === "deskIdle" || g.kind === "mail") return g.desk;
    return null;
  }

  get onSofa(): boolean {
    const g = this.goal;
    return !!g && g.kind === "sleep" && this.atGoal && !this.moving;
  }

  get sleeping(): boolean {
    const g = this.goal;
    return !!g && (g.kind === "sleep" || g.kind === "sleepStand") && this.atGoal && !this.moving && !this.intr && this.stretchT <= 0;
  }

  get punching(): boolean {
    return !!this.goal && this.goal.kind === "punch" && this.atGoal && !this.moving;
  }

  /** reading mail at the own desk (or a waiting envelope while seated) */
  get mailing(): boolean {
    const d = this.seatedDesk;
    return !!d && (this.unread > 0 || this.mailWant) && this.status !== "sleeping";
  }

  get sipping(): boolean {
    return !!this.goal && this.goal.kind === "coffee" && this.sub === "drink" && this.atGoal && !this.moving && !this.intr;
  }

  get brewing(): boolean {
    return !!this.goal && this.goal.kind === "coffee" && this.atGoal && this.sub === "brew" && !this.moving;
  }

  get pose(): Pose {
    if (this.stretchT > 0) return "stretch";
    if (this.moving) return "walk";
    const g = this.goal;
    if (!g || !this.atGoal || this.intr) return "stand";
    switch (g.kind) {
      case "work":
        return g.desk ? "type" : "stand";
      case "deskIdle":
        return "sitIdle";
      case "mail":
        return g.desk ? "type" : "stand";
      case "sleep": {
        const sp = g.sleep !== undefined ? LAYOUT.sleepSpots[g.sleep] : undefined;
        if (!sp) return "sleepStand";
        return sp.pose === "back" ? "sleepBack" : sp.pose === "side" ? "sleepSide" : sp.pose === "lie" ? "sleepLie" : sp.pose === "front" ? "sleepSofa" : "sleepStand";
      }
      case "sleepStand":
        return "sleepStand";
      case "coffee":
        return this.sub === "drink" ? "drink" : "stand";
      case "snack":
        return this.sub === "eat" ? "drink" : "stand";
      default:
        return "stand";
    }
  }

  /** talking bubble type shown over the head */
  get bubble(): "dots" | "bang" | "think" | null {
    if (this.alertT > 0) return "bang";
    if (this.waitT > 0 && !this.intr) return "think";
    if (this.intr && this.intr.kind === "msg" && this.intr.phase === "talk") return "dots";
    if (this.goal && this.goal.kind === "chat" && this.atGoal && !this.moving && !this.intr && Math.floor(this.anim * 0.7) % 3 !== 2) return "dots";
    return null;
  }

  get browsing(): boolean {
    return !!this.intr && this.intr.kind === "shelf" && this.intr.phase === "browse";
  }

  get carryingMail(): boolean {
    return !!this.intr && this.intr.kind === "msg" && this.intr.phase === "walk";
  }

  get partnerId(): string | null {
    return this.intr && this.intr.kind === "msg" && this.intr.phase === "talk" ? this.intr.target : null;
  }

  // ------------------------------------------------------------ lifecycle

  setAgent(a: SnapshotAgent): void {
    const prevUnread = this.unread;
    this.unread = a.unread;
    this.user = a.user;
    this.n = a.n;
    if (a.status !== this.status) this.setStatus(a.status);
    else if (a.unread > 0 && prevUnread === 0) this.receiveMail();
  }

  /** a mail arrived: awake agents hurry to their own desk and read it; sleepers do not wake up */
  receiveMail(): void {
    if (this.leaving || this.gone) return;
    if (this.status !== "busy" && this.status !== "chilling") return;
    if (!this.world.deskOf(this.id)) return;
    this.alertT = Math.max(this.alertT, 1.2);
    this.alertFrom = null;
    this.mailWant = true;
    this.mailT = 0;
    if (this.intr || this.status === "busy") return;
    const g = this.goal;
    if (g && g.kind === "mail") return;
    this.pickMail();
  }

  private pickMail(): void {
    const desk = this.world.deskOf(this.id);
    if (!desk) return;
    this.item = null;
    this.setGoal({ kind: "mail", node: desk.seatNode, dest: desk.seat, face: desk.face, dur: Infinity, desk });
  }

  setStatus(s: Status): void {
    const prev = this.status;
    this.status = s;
    if (prev === "sleeping" && s !== "sleeping") {
      if (s !== "offline" && this.atGoal && !this.moving && !this.intr) {
        this.stretchT = 1.1;
        this.alertT = 1.1;
        this.alertFrom = null;
      }
      this.world.releaseSleep(this.id);
    }
    if (s === "offline") {
      this.beginLeave();
      return;
    }
    if (this.leaving) this.leaving = false;
    this.goal = null;
    this.atGoal = false;
    this.item = null;
    this.sub = "";
    if (s === "sleeping") this.mailWant = false;
  }

  private beginLeave(): void {
    this.leaving = true;
    this.intr = null;
    this.queue = [];
    this.alertT = 0;
    this.world.releaseSleep(this.id);
    this.goal = null;
    this.atGoal = false;
    this.item = null;
    this.needPunch = true;
    this.mailWant = false;
  }

  /** place directly at the destination (first snapshot): no elevator parade */
  teleportToGoal(): void {
    if (this.status === "offline") return;
    this.pickGoal();
    const g = this.goal;
    if (!g) return;
    this.x = g.dest.x;
    this.y = g.dest.y;
    this.path = [];
    this.dir = g.face;
    this.atGoal = true;
    this.onArrive();
    if (isFinite(g.dur)) this.goalT = g.dur * (0.2 + this.world.rand() * 0.8);
  }

  enqueue(kind: "msg" | "shelf", target: string | null): void {
    if (this.leaving || this.gone || this.status === "offline") return;
    if (this.queue.length >= 3) return;
    this.queue.push({ kind, target, phase: "walk", t: 0, age: 0, replan: 0, started: false, node: "" });
  }

  // ------------------------------------------------------------ goals

  private reserve(node: string, offs: number[] = [0, -9, 9, -18, 18, -27, 27, -36, 36]): Vec {
    const base = nodePos(node);
    for (const o of offs) {
      const px = Math.max(6, Math.min(314, base.x + o));
      let clash = false;
      for (const other of this.world.actors.values()) {
        if (other === this || other.gone) continue;
        const p = other.goal && !other.moving ? other.goal.dest : other.goal ? other.goal.dest : { x: other.x, y: other.y };
        if (Math.abs(p.x - px) < 7 && Math.abs(p.y - base.y) < 5) {
          clash = true;
          break;
        }
      }
      if (!clash) return { x: px, y: base.y };
    }
    return base;
  }

  private mkGoal(kind: ActKind, node: string, face: Dir, dur: number, shared: boolean, extra: Partial<Goal> = {}): Goal {
    const dest = shared ? this.reserve(node) : nodePos(node);
    return { kind, node, dest, face, dur, ...extra };
  }

  private setGoal(g: Goal): void {
    this.goal = g;
    this.atGoal = false;
    this.goalT = g.dur;
    this.sub = "";
    this.subT = 0;
    const p = route(LAYOUT.graph, { x: this.x, y: this.y }, g.node);
    const np = nodePos(g.node);
    if (g.dest.x !== np.x || g.dest.y !== np.y) p.push({ x: g.dest.x, y: g.dest.y });
    // drop waypoints that coincide with where we already stand
    while (p.length > 0 && Math.hypot(p[0]!.x - this.x, p[0]!.y - this.y) < 0.3) p.shift();
    this.path = p;
  }

  private rnd(a: number, b: number): number {
    return a + this.world.rand() * (b - a);
  }

  private pickGoal(): void {
    const w = this.world;
    if (this.needPunch) {
      this.needPunch = false;
      const g = this.mkGoal("punch", PUNCH_NODE, "u", 1.4, false);
      // queue in a short line to the left of the clock instead of stacking
      g.dest = this.reserve(PUNCH_NODE, [0, -8, -16, -24, -32]);
      this.setGoal(g);
      return;
    }
    if (this.leaving) {
      this.setGoal({ kind: "leave", node: ELEV_NODE, dest: nodePos(ELEV_NODE), face: "u", dur: 0 });
      this.path.push({ x: ELEV_DOOR_POS.x, y: ELEV_DOOR_POS.y - 2 });
      return;
    }
    const desk = w.deskOf(this.id);
    switch (this.status) {
      case "busy": {
        if (desk) this.setGoal({ kind: "work", node: desk.seatNode, dest: desk.seat, face: desk.face, dur: Infinity, desk });
        else {
          const node = OVERFLOW_NODES[hash(this.id) % OVERFLOW_NODES.length]!;
          this.setGoal(this.mkGoal("stand", node, "u", Infinity, true));
        }
        return;
      }
      case "sleeping": {
        const idx = w.claimSleep(this.id, this.user, this.x, this.y);
        const sp = idx >= 0 ? LAYOUT.sleepSpots[idx] : undefined;
        if (sp) {
          this.setGoal({ kind: "sleep", node: sp.node, dest: sp.pos, face: sp.face, dur: Infinity, sleep: idx });
        } else {
          this.setGoal(this.mkGoal("sleepStand", nid(250, 129), "d", Infinity, true));
        }
        return;
      }
      default:
        this.pickChill(desk);
    }
  }

  private pickChill(desk: Desk | null): void {
    if (desk && (this.unread > 0 || this.mailWant)) {
      this.pickMail();
      return;
    }
    const opts: [ActKind, number][] = [
      ["coffee", 3],
      ["snack", 1.3],
      ["look", 1.7],
      ["wander", 2],
      ["chat", 1.6],
      ["tv", 1],
      ["deskIdle", desk ? 1.6 : 0],
    ];
    let total = 0;
    for (const [k, wgt] of opts) if (k !== this.lastAct) total += wgt;
    let r = this.world.rand() * total;
    let kind: ActKind = "wander";
    for (const [k, wgt] of opts) {
      if (k === this.lastAct) continue;
      r -= wgt;
      if (r <= 0) {
        kind = k;
        break;
      }
    }
    this.lastAct = kind;
    const pick = <T>(arr: T[]): T => arr[Math.floor(this.world.rand() * arr.length)]!;
    switch (kind) {
      case "coffee":
        this.setGoal(this.mkGoal("coffee", SPOTS.coffee.node, "u", this.rnd(6, 12), true));
        break;
      case "snack":
        this.setGoal(this.mkGoal("snack", pick([SPOTS.vend1, SPOTS.vend2, SPOTS.fridge]).node, "u", this.rnd(3.5, 5.5), true));
        break;
      case "look":
        this.setGoal(this.mkGoal("look", pick([SPOTS.window1, SPOTS.window2, SPOTS.clock]).node, "u", this.rnd(3, 6), true));
        break;
      case "chat": {
        const s = pick(CHAT_SPOTS);
        this.setGoal(this.mkGoal("chat", s.node, s.face, this.rnd(4, 7), true));
        break;
      }
      case "tv":
        this.setGoal(this.mkGoal("tv", SPOTS.tv.node, "d", this.rnd(4, 7), true));
        break;
      case "deskIdle":
        if (desk) this.setGoal({ kind: "deskIdle", node: desk.seatNode, dest: desk.seat, face: desk.face, dur: this.rnd(4, 8), desk });
        break;
      default:
        this.setGoal(this.mkGoal("wander", pick(WANDER_NODES), pick<Dir>(["l", "r", "d"]), this.rnd(3, 6), true));
    }
  }

  private onArrive(): void {
    const g = this.goal;
    if (!g) return;
    this.dir = g.face;
    if (g.kind !== "coffee" && g.kind !== "snack") {
      // carried cup is put away on arrival unless we are about to drink
      this.item = null;
    }
    this.lookT = this.rnd(1, 2);
    switch (g.kind) {
      case "coffee":
        this.sub = "brew";
        this.subT = 1.6;
        this.item = null;
        break;
      case "snack":
        this.sub = "pick";
        this.subT = 1.2;
        this.item = null;
        break;
      case "mail":
        this.mailT = 0;
        break;
      case "leave":
        this.gone = true;
        this.world.door();
        break;
      default:
        this.sub = "";
    }
  }

  // ------------------------------------------------------------ update

  update(dt: number): void {
    this.anim += dt;
    if (this.holdT > 0) {
      this.holdT -= dt;
      return;
    }
    if (this.alertT > 0) this.alertT -= dt;
    if (this.waitT > 0) this.waitT -= dt;
    if (!this.intr && this.queue.length > 0 && !this.leaving) {
      const nx = this.queue.shift()!;
      this.beginIntr(nx);
    }
    if (this.intr) this.updateIntr(dt);
    else this.updateGoal(dt);
    this.move(dt);
    if (this.moving) {
      this.frameT += dt;
      if (this.frameT > 0.17) {
        this.frameT = 0;
        this.frame ^= 1;
      }
    } else this.frameT = 0;
  }

  private updateGoal(dt: number): void {
    if (this.stretchT > 0) {
      this.stretchT -= dt;
      return;
    }
    if (!this.goal) {
      this.pickGoal();
      if (!this.goal) return;
    }
    const g = this.goal;
    if (this.moving) return;
    if (!this.atGoal) {
      this.atGoal = true;
      this.onArrive();
      if (this.gone) return;
    }
    if (g.kind === "mail") {
      this.mailT += dt;
      if (this.mailT >= 6 && this.unread === 0) {
        this.mailWant = false;
        this.goal = null;
        this.atGoal = false;
        this.pickGoal();
      }
      return;
    }
    // sub phases
    if (g.kind === "coffee" && this.sub === "brew") {
      this.subT -= dt;
      if (this.subT <= 0) {
        this.sub = "drink";
        this.dir = "d";
        this.item = "cup";
      }
    } else if (g.kind === "snack" && this.sub === "pick") {
      this.subT -= dt;
      if (this.subT <= 0) {
        this.sub = "eat";
        this.dir = "d";
        this.item = "snack";
      }
    } else if (g.kind === "wander" || g.kind === "look") {
      this.lookT -= dt;
      if (this.lookT <= 0) {
        this.lookT = this.rnd(1, 2.2);
        if (g.kind === "wander") this.dir = (["l", "r", "d", "l", "r"] as Dir[])[Math.floor(this.world.rand() * 5)]!;
        else this.dir = this.world.rand() < 0.3 ? (this.world.rand() < 0.5 ? "l" : "r") : "u";
      }
    } else if (g.kind === "chat") {
      this.lookT -= dt;
      if (this.lookT <= 0) {
        this.lookT = this.rnd(1.2, 2.5);
        this.dir = (["l", "r", "d"] as Dir[])[Math.floor(this.world.rand() * 3)]!;
      }
    }
    if (isFinite(this.goalT)) {
      this.goalT -= dt;
      if (this.goalT <= 0) {
        if (g.kind === "coffee" && this.world.rand() < 0.55) {
          this.item = "cup";
          this.pendingCarry = true;
        } else this.pendingCarry = false;
        this.goal = null;
        this.atGoal = false;
        this.pickGoal();
        if (this.pendingCarry && this.goal) this.item = "cup";
      }
    }
  }
  private pendingCarry = false;

  // ------------------------------------------------------------ interruptions

  private beginIntr(i: Intr): void {
    this.intr = i;
    this.goal = null;
    this.atGoal = false;
    this.path = [];
    this.item = null;
  }

  private endIntr(): void {
    if (this.intr && this.intr.kind === "msg" && this.intr.phase === "talk") this.waitT = 7;
    this.intr = null;
    this.goal = null;
    this.atGoal = false;
  }

  private faceToward(px: number, py: number): void {
    const dx = px - this.x;
    const dy = py - this.y;
    this.dir = Math.abs(dx) >= Math.abs(dy) * 0.6 ? (dx >= 0 ? "r" : "l") : dy > 0 ? "d" : "u";
  }

  private updateIntr(dt: number): void {
    const it = this.intr!;
    it.age += dt;
    if (it.age > 40) {
      this.endIntr();
      return;
    }
    if (it.kind === "shelf") {
      if (it.phase === "walk") {
        if (!it.started) {
          it.started = true;
          const dest = this.reserve(SPOTS.shelf.node);
          const p = route(LAYOUT.graph, { x: this.x, y: this.y }, SPOTS.shelf.node);
          const np = nodePos(SPOTS.shelf.node);
          if (dest.x !== np.x) p.push(dest);
          this.path = p;
        } else if (!this.moving) {
          it.phase = "browse";
          it.t = 3;
          this.dir = "u";
        }
      } else {
        it.t -= dt;
        if (it.t <= 0) this.endIntr();
      }
      return;
    }
    // msg
    const tgt = it.target ? this.world.actors.get(it.target) : undefined;
    if (!tgt || tgt === this || tgt.leaving || tgt.gone) {
      this.endIntr();
      return;
    }
    const d = Math.hypot(tgt.x - this.x, tgt.y - this.y);
    if (it.phase === "walk") {
      if (d <= 11 || (it.started && !this.moving && d <= 26)) {
        it.phase = "talk";
        it.t = 0;
        this.path = [];
        tgt.alertT = 3.4;
        tgt.alertFrom = this.id;
        this.faceToward(tgt.x, tgt.y);
        return;
      }
      it.replan -= dt;
      const tn = nearestNode(LAYOUT.graph, { x: tgt.x, y: tgt.y }, false);
      if (!it.started || it.replan <= 0) {
        it.replan = 0.5;
        if (!it.started || tn !== it.node || !this.moving) {
          it.started = true;
          it.node = tn;
          const p = route(LAYOUT.graph, { x: this.x, y: this.y }, tn);
          const np = nodePos(tn);
          if (Math.abs(tgt.y - np.y) < 3 && !tgt.seatedDesk && !tgt.onSofa) {
            const side = this.x < tgt.x ? -1 : 1;
            p.push({ x: Math.max(6, Math.min(314, tgt.x + side * 10)), y: np.y });
          }
          this.path = p;
        }
      }
    } else {
      this.faceToward(tgt.x, tgt.y);
      if (d > 26) {
        it.phase = "walk";
        it.started = false;
        it.replan = 0;
        return;
      }
      it.t += dt;
      // keep the recipient's "!" alive while we talk, and make it face us
      if (tgt.alertT < 1) tgt.alertT = 1;
      if (it.t >= 3.2) this.endIntr();
    }
  }

  private move(dt: number): void {
    let budget = this.speed * dt;
    let guard = 0;
    while (budget > 0 && this.path.length > 0 && guard++ < 20) {
      const p = this.path[0]!;
      const dx = p.x - this.x;
      const dy = p.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01) this.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : dy > 0 ? "d" : "u";
      if (d <= budget) {
        this.x = p.x;
        this.y = p.y;
        budget -= d;
        this.path.shift();
      } else {
        this.x += (dx / d) * budget;
        this.y += (dy / d) * budget;
        budget = 0;
      }
    }
  }
}
