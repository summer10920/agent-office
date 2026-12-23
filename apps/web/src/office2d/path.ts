// Waypoint routing: Dijkstra from the target node, start chosen from the closest edge endpoints.

import type { Graph, Vec } from "./layout";

const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

function segDist(p: Vec, a: Vec, b: Vec): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

export function nearestNode(g: Graph, p: Vec, includeSeats = true): string {
  let best = "";
  let bd = Infinity;
  for (const n of g.nodes.values()) {
    if (!includeSeats && n.seat) continue;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < bd) {
      bd = d;
      best = n.id;
    }
  }
  return best;
}

/** Route from an arbitrary position to graph node `to`. Returns waypoints (excluding the start). */
export function route(g: Graph, from: Vec, to: string): Vec[] {
  const target = g.nodes.get(to);
  if (!target) return [];
  // Dijkstra from the target
  const d = new Map<string, number>();
  const next = new Map<string, string>(); // next hop towards target
  const done = new Set<string>();
  for (const id of g.nodes.keys()) d.set(id, Infinity);
  d.set(to, 0);
  for (;;) {
    let cur = "";
    let cd = Infinity;
    for (const [id, v] of d) {
      if (!done.has(id) && v < cd) {
        cd = v;
        cur = id;
      }
    }
    if (!cur) break;
    done.add(cur);
    const cn = g.nodes.get(cur)!;
    for (const nb of g.adj.get(cur) ?? []) {
      const nn = g.nodes.get(nb)!;
      const nd = cd + Math.hypot(nn.x - cn.x, nn.y - cn.y);
      if (nd < (d.get(nb) ?? Infinity)) {
        d.set(nb, nd);
        next.set(nb, cur);
      }
    }
  }
  // candidate start nodes: the endpoints of the edge we stand on. The nearest node is only for positions off the
  // graph: from the middle of an aisle it can be a seat, and walking straight there cuts through the furniture.
  const cands = new Set<string>();
  let be = Infinity;
  let ea = "";
  let eb = "";
  for (const [a, list] of g.adj) {
    const na = g.nodes.get(a)!;
    for (const b of list) {
      if (a >= b) continue;
      const nb = g.nodes.get(b)!;
      const sd = segDist(from, na, nb);
      if (sd < be) {
        be = sd;
        ea = a;
        eb = b;
      }
    }
  }
  if (be < 4 && ea) {
    cands.add(ea);
    cands.add(eb);
  } else cands.add(nearestNode(g, from));
  let start = "";
  let sc = Infinity;
  for (const c of cands) {
    const cn = g.nodes.get(c);
    if (!cn) continue;
    const cost = dist(from, cn) + (d.get(c) ?? Infinity);
    if (cost < sc) {
      sc = cost;
      start = c;
    }
  }
  if (!start || !isFinite(sc)) return [{ x: target.x, y: target.y }];
  const out: Vec[] = [];
  let cur = start;
  let guard = 0;
  for (;;) {
    const n = g.nodes.get(cur)!;
    out.push({ x: n.x, y: n.y });
    if (cur === to || guard++ > 200) break;
    const nx = next.get(cur);
    if (!nx) break;
    cur = nx;
  }
  // drop a first waypoint that lies "behind" us on a straight segment (tiny backtrack)
  if (out.length >= 2) {
    const a = out[0]!;
    const b = out[1]!;
    const onSeg = segDist(from, a, b) < 1.5 && dist(from, b) < dist(a, b);
    if (onSeg) out.shift();
  }
  return out;
}
