import assert from "node:assert/strict";

import { SCALE, W, H } from "./market-preview-geometry.mjs";

const SEP = W + 1, DELTAS = [1, SEP, -1, -SEP];
type Pt = { x: number; y: number };
type Edges = Map<number, number>;

// The right-hand edge rule keeps islands touching at a single vertex separate.
function boundaries(labels: Uint16Array) {
  const groups = new Map<number, Edges>();
  function add(label: number, point: number, dir: number) {
    let edges = groups.get(label);
    if (!edges) { edges = new Map(); groups.set(label, edges); }
    edges.set(point, (edges.get(point) ?? 0) | (1 << dir));
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const index = y * W + x, label = labels[index]!;
    if (!label) continue;
    const point = y * SEP + x;
    const edge = (neighbor: number, start: number, dir: number) => {
      if (neighbor !== label) add(label, start, dir);
      if (!neighbor) add(0, start, dir);
    };
    edge(labels[index - W]!, point, 0);
    edge(labels[index + 1]!, point + 1, 1);
    edge(labels[index + W]!, point + 1 + SEP, 2);
    edge(labels[index - 1]!, point + SEP, 3);
  }
  return groups;
}

function squaredDistance(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return (a.x + t * dx - p.x) ** 2 + (a.y + t * dy - p.y) ** 2;
}

function simplify(points: Pt[]) {
  // Simplify a closed contour by splitting at its most distant point first.
  const result: Pt[] = [], end = points.length;
  points.push(points[0]!);
  function walk(from: number, to: number) {
    let split = -1, max = 1.25 ** 2;
    for (let i = from + 1; i < to; i++) {
      const delta = squaredDistance(points[i]!, points[from]!, points[to]!);
      if (delta > max) { max = delta; split = i; }
    }
    if (split < 0) result.push(points[from]!);
    else { walk(from, split); walk(split, to); }
  }
  walk(0, end);
  return result;
}

function trace(edges: Edges) {
  const paths: string[] = [];
  const coord = (n: number) => String(Math.round(n / SCALE * 10) / 10);
  for (const start of edges.keys()) {
    while (edges.get(start)) {
      let at = start, previous = -1;
      const points: Pt[] = [];
      do {
        const mask = edges.get(at)!;
        assert.ok(mask, "Contour must close before running out of edges");
        const dir = [previous + 1, previous, previous + 3, previous + 2]
          .map(value => value & 3).find(value => mask & (1 << value));
        assert.ok(dir !== undefined);
        if (dir !== previous) points.push({ x: at % SEP, y: Math.floor(at / SEP) });
        edges.set(at, mask & ~(1 << dir));
        previous = dir;
        at += DELTAS[dir]!;
      } while (at !== start);
      const trimmed = simplify(points);
      if (trimmed.length >= 3) paths.push("M" + trimmed.map(p => coord(p.x) + " " + coord(p.y)).join(" ") + "Z");
    }
  }
  return paths.join("");
}

export function vectorize(labels: Uint16Array, colors: string[]) {
  const groups = boundaries(labels);
  const silhouette = trace(groups.get(0)!);
  assert.ok(silhouette);
  groups.delete(0);
  const fills: string[] = [];
  for (const [label, edges] of groups) {
    const d = trace(edges);
    if (!d) continue;
    const c = colors[label]!;
    assert.match(c, /^#[0-9a-f]{6}$/u);
    fills.push('<path fill="' + c + '" stroke="' + c + '" d="' + d + '"/>');
  }
  return { silhouette, fills };
}
