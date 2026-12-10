/**
 * 의존 흐름 배치(순수 함수). 최장 경로로 층을 나누고, 층 안 순서는 레인·앞 노드 무게중심·입력 순서로 정한다.
 * 가로로 다 들어가지 않으면 세로(층 = 줄)로 바꾸고, 화살표는 노드 상자를 피해 직교로 꺾는다.
 * 순환 의존은 입력 순서상 뒤로 가는 간선을 끊어(brokenEdges) 그림이 멈추지 않게 한다.
 * 시작일은 받지 않는다 — 기간 막대(간트)를 그릴 재료가 없다.
 */

export interface FlowLayoutInput {
  readonly id: string;
  readonly deps: readonly string[];
  readonly lane?: number;
}

export interface FlowLayoutOptions {
  /** 그릴 수 있는 너비(px). */
  readonly width: number;
  readonly nodeWidth?: number;
  readonly nodeHeight?: number;
  /** 층 사이 간격(가로 배치의 x 간격). */
  readonly gapMain?: number;
  /** 층 안 간격(가로 배치의 y 간격 — 마감 꼬리표 자리를 포함). */
  readonly gapCross?: number;
  /** 세로 배치에서 노드 최소 너비. 이보다 좁아지면 열을 줄이지 않고 이 너비를 지킨다. */
  readonly minNodeWidth?: number;
}

export interface PlacedNode {
  readonly id: string;
  readonly rank: number;
  readonly order: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type FlowPoint = readonly [number, number];

export interface PlacedEdge {
  readonly from: string;
  readonly to: string;
  readonly points: readonly FlowPoint[];
}

export interface FlowLayout {
  readonly orientation: "horizontal" | "vertical";
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly PlacedEdge[];
  /** 순환을 끊으려고 그리지 않은 간선(from → to). */
  readonly brokenEdges: readonly { readonly from: string; readonly to: string }[];
  readonly rankCount: number;
}

const DEFAULTS = { nodeWidth: 136, nodeHeight: 68, gapMain: 44, gapCross: 34, minNodeWidth: 92 } as const;
/** 가로 배치에서 노드를 줄일 수 있는 하한 — 한글 이름표 두 줄(6~7자)이 남는 폭. */
const HORIZONTAL_MIN_NODE_WIDTH = 104;
/** 위쪽 여백: 첫 줄 노드의 마감 꼬리표가 들어갈 자리. */
const TOP_PAD = 18;

/** 알 수 없는 id·자기 참조·중복을 걷어 낸 간선 목록과, 순환을 끊은 간선 목록. */
export function acyclicEdges(nodes: readonly FlowLayoutInput[]): {
  readonly edges: readonly { readonly from: string; readonly to: string }[];
  readonly broken: readonly { readonly from: string; readonly to: string }[];
} {
  const known = new Set(nodes.map((node) => node.id));
  const deps = new Map(nodes.map((node) => [node.id, [...new Set(node.deps)].filter((dep) => dep !== node.id && known.has(dep))]));
  const state = new Map<string, 0 | 1 | 2>();
  const keep: { from: string; to: string }[] = [];
  const broken: { from: string; to: string }[] = [];
  // 입력 순서대로 깊이 우선: 방문 중(1)인 노드로 되돌아가는 의존은 순환 → 끊는다.
  const visit = (id: string) => {
    state.set(id, 1);
    for (const dep of deps.get(id) ?? []) {
      const seen = state.get(dep) ?? 0;
      if (seen === 1) { broken.push({ from: dep, to: id }); continue; }
      keep.push({ from: dep, to: id });
      if (seen === 0) visit(dep);
    }
    state.set(id, 2);
  };
  for (const node of nodes) if ((state.get(node.id) ?? 0) === 0) visit(node.id);
  return { edges: keep, broken };
}

/** 최장 경로 층: 의존이 없으면 0, 있으면 가장 깊은 앞 노드 + 1. */
export function longestPathRanks(nodes: readonly FlowLayoutInput[], edges: readonly { readonly from: string; readonly to: string }[]): Map<string, number> {
  const incoming = new Map(nodes.map((node) => [node.id, [] as string[]]));
  for (const edge of edges) incoming.get(edge.to)?.push(edge.from);
  const rank = new Map<string, number>();
  const resolve = (id: string): number => {
    const known = rank.get(id);
    if (known !== undefined) return known;
    const from = incoming.get(id) ?? [];
    const value = from.length === 0 ? 0 : Math.max(...from.map(resolve)) + 1;
    rank.set(id, value);
    return value;
  };
  for (const node of nodes) resolve(node.id);
  return rank;
}

type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

function segmentHitsBox(a: FlowPoint, b: FlowPoint, box: Box, pad = 3): boolean {
  const minX = Math.min(a[0], b[0]);
  const maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxY = Math.max(a[1], b[1]);
  return maxX > box.x + pad && minX < box.x + box.w - pad && maxY > box.y + pad && minY < box.y + box.h - pad;
}

function pathIsClear(points: readonly FlowPoint[], boxes: readonly Box[]): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    if (boxes.some((box) => segmentHitsBox(a, b, box))) return false;
  }
  return true;
}

/** 직교 경로 후보: 도착 앞에서 꺾기 → 출발 뒤에서 꺾기 → 줄 사이 통로로 돌아가기. */
function routeEdge(source: PlacedNode, target: PlacedNode, others: readonly Box[], gutters: readonly number[], vertical: boolean, gap: number): FlowPoint[] {
  // 가로 배치 좌표로 계산하고, 세로면 축을 바꿔 돌려준다.
  const swap = (point: FlowPoint): FlowPoint => (vertical ? [point[1], point[0]] : point);
  const s = vertical ? { x: source.y, y: source.x, w: source.h, h: source.w } : source;
  const t = vertical ? { x: target.y, y: target.x, w: target.h, h: target.w } : target;
  const boxes = vertical ? others.map((box) => ({ x: box.y, y: box.x, w: box.h, h: box.w })) : others;
  const sx = s.x + s.w;
  const sy = s.y + s.h / 2;
  const tx = t.x;
  const ty = t.y + t.h / 2;
  const nearTarget = tx - gap / 2;
  const nearSource = sx + gap / 2;
  const candidates: FlowPoint[][] = Math.abs(sy - ty) < 0.5
    ? [[[sx, sy], [tx, ty]]]
    : [
      [[sx, sy], [nearTarget, sy], [nearTarget, ty], [tx, ty]],
      [[sx, sy], [nearSource, sy], [nearSource, ty], [tx, ty]],
    ];
  const byDistance = [...gutters].sort((a, b) => Math.abs(a - sy) - Math.abs(b - sy));
  for (const lane of byDistance) candidates.push([[sx, sy], [nearSource, sy], [nearSource, lane], [nearTarget, lane], [nearTarget, ty], [tx, ty]]);
  const clear = candidates.find((points) => pathIsClear(points, boxes)) ?? candidates[0]!;
  return clear.map(swap);
}

/** 노드·간선을 그림 좌표(px)로 놓는다. */
export function layoutFlow(nodes: readonly FlowLayoutInput[], options: FlowLayoutOptions): FlowLayout {
  const { width } = options;
  const nodeWidth = options.nodeWidth ?? DEFAULTS.nodeWidth;
  const nodeHeight = options.nodeHeight ?? DEFAULTS.nodeHeight;
  const gapMain = options.gapMain ?? DEFAULTS.gapMain;
  const gapCross = options.gapCross ?? DEFAULTS.gapCross;
  const minNodeWidth = options.minNodeWidth ?? DEFAULTS.minNodeWidth;
  const { edges, broken } = acyclicEdges(nodes);
  const ranks = longestPathRanks(nodes, edges);
  const rankCount = nodes.length === 0 ? 0 : Math.max(...ranks.values()) + 1;

  // 층 안 순서: 레인 → 앞 노드 순서의 평균 → 입력 순서.
  const inputIndex = new Map(nodes.map((node, index) => [node.id, index]));
  const orderOf = new Map<string, number>();
  const layers: FlowLayoutInput[][] = Array.from({ length: rankCount }, () => []);
  for (const node of nodes) layers[ranks.get(node.id) ?? 0]!.push(node);
  for (const layer of layers) {
    const key = (node: FlowLayoutInput) => {
      if (node.lane !== undefined) return node.lane;
      const from = edges.filter((edge) => edge.to === node.id).map((edge) => orderOf.get(edge.from) ?? 0);
      return from.length > 0 ? from.reduce((sum, value) => sum + value, 0) / from.length : inputIndex.get(node.id) ?? 0;
    };
    const keyed = layer.map((node) => ({ node, key: key(node) }));
    keyed.sort((a, b) => a.key - b.key || (inputIndex.get(a.node.id) ?? 0) - (inputIndex.get(b.node.id) ?? 0));
    keyed.forEach(({ node }, index) => orderOf.set(node.id, index));
    layer.splice(0, layer.length, ...keyed.map(({ node }) => node));
  }
  const crossCount = Math.max(1, ...layers.map((layer) => layer.length));
  // 가로가 넘치면 먼저 노드 폭을 줄여 본다(이름표 두 줄이 읽히는 폭까지). 그래도 넘치면 세로.
  const fitWidth = rankCount > 0 ? Math.floor((width - Math.max(0, rankCount - 1) * gapMain) / rankCount) : nodeWidth;
  const horizontalNodeWidth = Math.min(nodeWidth, fitWidth);
  const vertical = horizontalNodeWidth < Math.min(nodeWidth, HORIZONTAL_MIN_NODE_WIDTH);

  const placed: PlacedNode[] = [];
  let w = horizontalNodeWidth;
  // 세로: 한 층이 너비에 다 안 들어가면 층 안에서 줄을 바꾼다(가로 넘침 0). 줄 사이는 gapCross.
  // 세로 통로(열 사이·양 끝)가 그림 안에 보이도록 양옆에 side 만큼 비운다.
  const gap = 12;
  const side = vertical ? 10 : 0;
  const inner = Math.max(0, width - side * 2);
  const columns = vertical ? Math.max(1, Math.min(crossCount, Math.floor((inner + gap) / (minNodeWidth + gap)))) : crossCount;
  if (vertical) {
    w = Math.max(Math.min(minNodeWidth, inner), Math.min(nodeWidth + 24, Math.floor((inner - gap * (columns - 1)) / columns)));
    let top = TOP_PAD;
    layers.forEach((layer, rank) => {
      layer.forEach((node, order) => placed.push({
        id: node.id, rank, order, w, h: nodeHeight,
        x: side + (order % columns) * (w + gap),
        y: top + Math.floor(order / columns) * (nodeHeight + gapCross),
      }));
      const rows = Math.max(1, Math.ceil(layer.length / columns));
      top += rows * nodeHeight + (rows - 1) * gapCross + gapMain;
    });
  } else {
    layers.forEach((layer, rank) => layer.forEach((node, order) => placed.push({
      id: node.id, rank, order, w, h: nodeHeight,
      x: rank * (w + gapMain),
      y: TOP_PAD + order * (nodeHeight + gapCross),
    })));
  }
  const byId = new Map(placed.map((node) => [node.id, node]));
  // 통로: 가로면 줄 사이 y, 세로면 열 사이 x (그림 좌표 기준, routeEdge 가 축을 맞춘다).
  const gutters = vertical
    ? Array.from({ length: columns + 1 }, (_, index) => side + index * (w + gap) - gap / 2)
    : Array.from({ length: crossCount + 1 }, (_, index) => TOP_PAD + index * (nodeHeight + gapCross) - gapCross / 2);
  const placedEdges: PlacedEdge[] = edges.flatMap((edge) => {
    const source = byId.get(edge.from);
    const target = byId.get(edge.to);
    if (!source || !target) return [];
    const others = placed.filter((node) => node.id !== source.id && node.id !== target.id);
    return [{ from: edge.from, to: edge.to, points: routeEdge(source, target, others, gutters, vertical, gapMain) }];
  });
  const right = Math.max(0, ...placed.map((node) => node.x + node.w)) + side;
  const bottom = Math.max(0, ...placed.map((node) => node.y + node.h));
  return {
    orientation: vertical ? "vertical" : "horizontal",
    width: Math.max(right, 0),
    height: bottom + 6,
    nodes: placed,
    edges: placedEdges,
    brokenEdges: broken,
    rankCount,
  };
}
