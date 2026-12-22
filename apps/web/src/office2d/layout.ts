// Static geometry of the office (logical 320x200 pixels) and the walkable waypoint graph.

export const W = 320;
export const H = 200;

export interface Vec {
  x: number;
  y: number;
}

export type Dir = "l" | "r" | "u" | "d";

export interface Desk {
  idx: number;
  col: number;
  row: number;
  cx: number;
  ry: number;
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

export const DESK_COLS = [30, 62, 94, 126, 158];
export const DESK_ROWS = [58, 98, 138];

export const SOFA = { x: 214, y: 156, w: 56, h: 18 };
export const SOFA_SEAT_X = [222, 238, 254, 266];
export const SOFA_SEAT_Y = 164;

export const ELEVATOR = { x: 176, w: 28, top: 10, bottom: 46 };
export const ELEV_NODE = "190,50";
export const ELEV_DOOR_POS: Vec = { x: 190, y: 46 };

export const BOARD = { x: 214, y: 6, w: 86, h: 20 };
export const SHELF = { x: 112, y: 12, w: 56, h: 36 };
export const CLOCK = { x: 100, y: 20, r: 8 };
export const WINDOWS = [
  { x: 8, y: 8, w: 36, h: 26 },
  { x: 52, y: 8, w: 36, h: 26 },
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
  window1: spot(26, 50, "u"),
  window2: spot(70, 50, "u"),
  clock: spot(100, 50, "u"),
  shelf: spot(142, 50, "u"),
  tv: spot(238, 150, "d"),
};

export const CHAT_SPOTS: Spot[] = [spot(240, 76, "d"), spot(206, 150, "d"), spot(62, 169, "u"), spot(284, 150, "l")];

/** nodes a wandering agent may stroll to */
export const WANDER_NODES: string[] = [
  nid(8, 89),
  nid(8, 129),
  nid(62, 129),
  nid(126, 129),
  nid(94, 169),
  nid(158, 169),
  nid(190, 129),
  nid(240, 76),
  nid(206, 150),
  nid(284, 150),
  nid(100, 50),
  nid(170, 50),
];

/** standing spots for busy/sleeping agents that have no desk or sofa seat */
export const OVERFLOW_NODES: string[] = [nid(94, 169), nid(126, 169), nid(158, 169), nid(62, 169), nid(190, 129), nid(8, 129)];

export interface Layout {
  graph: Graph;
  desks: Desk[];
  sofaSeatNodes: string[];
  sofaSeats: Vec[];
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

  hline(50, [8, 26, 70, 100, 142, 170, 190]);
  for (const y of [89, 129, 169]) hline(y, [8, ...DESK_COLS, 190]);
  vline(8, [50, 89, 129, 169]);
  vline(190, [50, 76, 89, 129, 150, 169]);
  hline(76, [190, 214, 240, 265, 281, 298]);
  hline(150, [190, 206, 222, 238, 254, 266, 284]);

  const desks: Desk[] = [];
  DESK_ROWS.forEach((ry, row) => {
    DESK_COLS.forEach((cx, col) => {
      const accessNode = nid(cx, ry + 31);
      const seatNode = addNode(cx, ry + 14, true);
      link(seatNode, accessNode);
      desks.push({
        idx: row * DESK_COLS.length + col,
        col,
        row,
        cx,
        ry,
        seat: { x: cx, y: ry + 14 },
        seatNode,
        accessNode,
      });
    });
  });

  const sofaSeatNodes: string[] = [];
  const sofaSeats: Vec[] = [];
  for (const sx of SOFA_SEAT_X) {
    const n = addNode(sx, SOFA_SEAT_Y, true);
    link(n, nid(sx, 150));
    sofaSeatNodes.push(n);
    sofaSeats.push({ x: sx, y: SOFA_SEAT_Y });
  }
  return { graph: { nodes, adj }, desks, sofaSeatNodes, sofaSeats };
}

export const LAYOUT: Layout = buildLayout();

export function nodePos(id: string): Vec {
  const n = LAYOUT.graph.nodes.get(id);
  return n ? { x: n.x, y: n.y } : { x: 190, y: 50 };
}
