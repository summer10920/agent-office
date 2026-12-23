// Static geometry of the office (logical 320x200 pixels) and the walkable waypoint graph.
//
// ZONE MAP
//  TOP wall      : windows | server rack (top-left, against the wall) | taller bookshelf | elevator + punch clock | clock top-right
//  TOP-RIGHT     : pantry (coffee, microwave, vending, fridge) on tiles, team board above
//  TOP-RIGHT wall: black team board (counts + recent facts) is also the interactive "team" hotspot (id "meeting")
//  CENTER        : work zone, four big six-seat tables on a 2x2 grid (px 22/102, py 56/116), 14px aisles between them
//  LEFT strip    : open walkway (aisle x=12)
//  BOTTOM-LEFT   : supply corner along the bottom wall (water cooler, printer, filing cabinets, recycling bin);
//                  the printer and the cabinets are also hotspots (ids "printer" and "archive")
//  BOTTOM-MIDDLE: lounge bench, floor lamp and one plant; three plants in total (elevator, bottom wall, lounge)
//  BOTTOM / RIGHT: lounge with the L-sofa in the bottom-right corner

export const W = 320;
export const H = 200;

export interface Vec {
  x: number;
  y: number;
}

export type Dir = "l" | "r" | "u" | "d";

export interface Desk {
  idx: number;
  /** centre x of the seat */
  cx: number;
  /** top of the desk surface (u: monitor stands above it, d: agent sits above it) */
  ry: number;
  /** u = agent sits below the monitor with the back to the viewer, d = agent above the desk facing the viewer */
  face: Dir;
  w: number;
  /** where the seated agent is placed (feet) */
  seat: Vec;
  seatNode: string;
  accessNode: string;
}

export interface GNode {
  id: string;
  x: number;
  y: number;
  seat: boolean;
}

export interface Graph {
  nodes: Map<string, GNode>;
  adj: Map<string, string[]>;
}

export interface Pod {
  px: number;
  py: number;
  cols: number;
  /** aisle above / below the pod (y) */
  topAcc: number;
  botAcc: number;
}
/** four big six-seat tables (3 seats per side) on a 2x2 grid; lower tables first so the first agents settle there */
export const PODS: Pod[] = [
  { px: 22, py: 116, cols: 3, topAcc: 104, botAcc: 159 },
  { px: 102, py: 116, cols: 3, topAcc: 104, botAcc: 159 },
  { px: 22, py: 56, cols: 3, topAcc: 50, botAcc: 104 },
  { px: 102, py: 56, cols: 3, topAcc: 50, botAcc: 104 },
];
/** L-shaped sectional: long side facing the TV, short return on the right */
export const SOFA_A = { x: 226, feet: 182, w: 84 };
export const SOFA_SEAT_X = [236, 250, 264, 280];
export const RACK = { x: 8, y: 16, w: 20, h: 32 };

export const ELEVATOR = { x: 162, w: 28, top: 10, bottom: 46 };
export const ELEV_NODE = "176,50";
export const ELEV_DOOR_POS: Vec = { x: 176, y: 46 };
export const PUNCH_NODE = "198,50";
export const PUNCH_CLOCK = { x: 194, y: 14, w: 11, h: 33 };

export const BOARD = { x: 212, y: 4, w: 78, h: 22 };
export const SHELF = { x: 114, y: 14, w: 36, h: 34 };
export const CLOCK = { x: 305, y: 12, r: 8 };
export const WINDOWS = [
  { x: 38, y: 8, w: 26, h: 26 },
  { x: 76, y: 8, w: 26, h: 26 },
];

export const nid = (x: number, y: number): string => `${x},${y}`;

export interface Spot {
  node: string;
  face: Dir;
}

function spot(x: number, y: number, face: Dir): Spot {
  return { node: nid(x, y), face };
}

export const SPOTS = {
  coffee: spot(214, 76, "u"),
  vend1: spot(265, 76, "u"),
  vend2: spot(281, 76, "u"),
  fridge: spot(298, 76, "u"),
  clock: spot(106, 50, "u"),
  window1: spot(44, 50, "u"),
  window2: spot(88, 50, "u"),
  shelf: spot(132, 50, "u"),
  punch: spot(198, 50, "u"),
  tv: spot(280, 129, "u"),
};

export const CHAT_SPOTS: Spot[] = [spot(240, 76, "d"), spot(206, 129, "d"), spot(62, 169, "u"), spot(280, 159, "l"), spot(95, 104, "u")];

/** nodes a wandering agent may stroll to */
export const WANDER_NODES: string[] = [
  nid(12, 104),
  nid(12, 159),
  nid(66, 104),
  nid(118, 159),
  nid(94, 169),
  nid(158, 169),
  nid(190, 129),
  nid(240, 76),
  nid(250, 129),
  nid(280, 159),
  nid(106, 50),
  nid(88, 50),
  nid(95, 104),
];

/** standing spots for busy/sleeping agents that have no desk or sofa seat */
export const OVERFLOW_NODES: string[] = [nid(94, 169), nid(126, 169), nid(158, 169), nid(62, 169), nid(190, 129), nid(118, 159)];

export type SleepKind = "sofa" | "chair" | "bean" | "cushion" | "stand";
export type SleepPose = "back" | "side" | "front" | "lie" | "stand";

export interface SleepSpot {
  idx: number;
  kind: SleepKind;
  pose: SleepPose;
  pos: Vec;
  node: string;
  face: Dir;
}

export interface Layout {
  graph: Graph;
  desks: Desk[];
  sleepSpots: SleepSpot[];
}

function buildLayout(): Layout {
  const nodes = new Map<string, GNode>();
  const adj = new Map<string, string[]>();
  const addNode = (x: number, y: number, seat = false): string => {
    const id = nid(x, y);
    if (!nodes.has(id)) {
      nodes.set(id, { id, x, y, seat });
      adj.set(id, []);
    }
    return id;
  };
  const link = (a: string, b: string): void => {
    if (a === b) return;
    const la = adj.get(a)!;
    if (!la.includes(b)) la.push(b);
    const lb = adj.get(b)!;
    if (!lb.includes(a)) lb.push(a);
  };
  const hline = (y: number, xs: number[]): void => {
    const sorted = [...xs].sort((a, b) => a - b);
    let prev: string | null = null;
    for (const x of sorted) {
      const id = addNode(x, y);
      if (prev) link(prev, id);
      prev = id;
    }
  };
  const vline = (x: number, ys: number[]): void => {
    const sorted = [...ys].sort((a, b) => a - b);
    let prev: string | null = null;
    for (const y of sorted) {
      const id = addNode(x, y);
      if (prev) link(prev, id);
      prev = id;
    }
  };

  const cxs = (p: Pod): number[] => Array.from({ length: p.cols }, (_, i) => p.px + 11 + i * 22);
  const topX: Record<number, number[]> = { 50: [], 104: [], 159: [] };
  for (const p of PODS) for (const cx of cxs(p)) {
    topX[p.topAcc]!.push(cx);
    topX[p.botAcc]!.push(cx);
  }
  hline(50, [12, 18, 44, 88, 95, 106, 118, 132, 141, 176, 180, 190, 198, ...topX[50]!]);
  hline(104, [12, 95, 180, 190, ...topX[104]!]);
  hline(159, [12, 95, 118, 141, 180, 190, 206, 222, 236, 250, 264, 280, 299, 313, ...topX[159]!]);
  hline(169, [94, 118, 126, 158, 190]);
  hline(129, [190, 206, 222, 236, 250, 264, 280, 299, 313]);
  hline(192, [190, 206, 222, 240, 262, 280, 294, 306, 313]);
  vline(12, [50, 104, 159]);
  vline(95, [50, 104, 159]);
  vline(180, [50, 104, 159]);
  vline(118, [159, 169]);
  vline(190, [50, 76, 104, 129, 159, 169, 192]);
  vline(280, [129, 159, 192]);
  vline(313, [129, 145, 159, 175, 192]);
  hline(76, [190, 214, 240, 265, 281, 298]);
  const desks: Desk[] = [];
  const addDesk = (cx: number, ry: number, face: Dir, seatY: number, accessY: number): void => {
    const accessNode = addNode(cx, accessY);
    const seatNode = addNode(cx, seatY, true);
    link(seatNode, accessNode);
    desks.push({ idx: desks.length, cx, ry, face, w: 22, seat: { x: cx, y: seatY }, seatNode, accessNode });
  };
  for (const p of PODS) {
    for (const cx of cxs(p)) addDesk(cx, p.py + 10, "d", p.py + 12, p.topAcc);
    for (const cx of cxs(p)) addDesk(cx, p.py + 23, "u", p.py + 37, p.botAcc);
  }

  const sleepSpots: SleepSpot[] = [];
  const addSpot = (kind: SleepKind, pose: SleepPose, x: number, y: number, accessY: number, face: Dir, accessX = x): void => {
    let node: string;
    if (kind === "stand") node = addNode(x, y);
    else {
      node = addNode(x, y, true);
      link(node, nid(accessX, accessY));
    }
    sleepSpots.push({ idx: sleepSpots.length, kind, pose, pos: { x, y }, node, face });
  };
  for (const x of SOFA_SEAT_X) addSpot("sofa", "back", x, SOFA_A.feet, 159, "u");
  addSpot("sofa", "side", 301, 145, 145, "l", 313);
  addSpot("sofa", "side", 301, 159, 159, "l", 313);
  addSpot("sofa", "side", 301, 175, 175, "l", 313);
  addSpot("chair", "side", 206, 171, 192, "r"); // from below: its back faces the aisle above
  addSpot("bean", "front", 222, 138, 129, "d");
  addSpot("bean", "front", 222, 153, 159, "d");
  addSpot("cushion", "lie", 236, 168, 159, "r");
  addSpot("cushion", "lie", 206, 150, 159, "r");
  addSpot("cushion", "lie", 250, 168, 159, "l");
  addSpot("stand", "stand", 313, 129, 0, "d");
  addSpot("stand", "stand", 313, 192, 0, "d");
  addSpot("stand", "stand", 206, 192, 0, "d");
  addSpot("stand", "stand", 222, 192, 0, "d");
  return { graph: { nodes, adj }, desks, sleepSpots };
}

export const LAYOUT: Layout = buildLayout();

export function nodePos(id: string): Vec {
  const n = LAYOUT.graph.nodes.get(id);
  return n ? { x: n.x, y: n.y } : { x: 190, y: 50 };
}
