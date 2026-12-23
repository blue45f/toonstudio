import { textUnits, wrapText } from "./engineering-diagram-layout";
import type { Point, Rect, TextResolver } from "./engineering-diagram-layout";
import type { EngineeringDiagramEdge, EngineeringDiagramNode, EngineeringGraphDiagram } from "./engineering-diagram-types";

/** 폰 본문 폭에 거의 1:1로 놓이는 크기. 글자를 줄이지 않으려고 넓은 도식과 따로 잡는다. */
export const NARROW_GRAPH_METRICS = {
  width: 340,
  maxNodeWidth: 146,
  nodeHeight: 54,
  /** 옆 노드로 가는 화살표가 촉만 남지 않을 만큼 벌린다. */
  columnGap: 28,
  nodePad: 4,
  rowGap: 38,
  edgePad: 4,
  font: 14,
  lineHeight: 18,
} as const;

export interface NarrowGraphLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly { readonly node: EngineeringDiagramNode; readonly rect: Rect; readonly labelLines: readonly string[] }[];
  readonly edges: readonly { readonly edge: EngineeringDiagramEdge; readonly points: readonly Point[] }[];
}

const middle = (rect: Rect): number => rect.x + rect.w / 2;

/** 이름을 한 줄 또는 두 줄로. 낱말 가운데를 끊지 않도록 띄어쓰기에서 먼저 나눈다. */
function nameLines(name: string, maxWidth: number): readonly string[] {
  const { font } = NARROW_GRAPH_METRICS;
  const widthOf = (value: string): number => textUnits(value) * font;
  if (widthOf(name) <= maxWidth) return [name];
  const words = name.split(" ");
  const splits = words.slice(1).map((_, index) => [words.slice(0, index + 1).join(" "), words.slice(index + 1).join(" ")]);
  const widest = (lines: readonly string[]): number => Math.max(...lines.map(widthOf));
  const best = splits.sort((a, b) => widest(a) - widest(b))[0];
  return best && widest(best) <= maxWidth ? best : wrapText(name, font, maxWidth, 2);
}

/**
 * 왼쪽에서 오른쪽으로 흐르는 격자를 위에서 아래로 돌려 세운다. 열이 줄이 되고, 같은 열의 노드는 한 줄에 나란히 선다.
 * 한 노드에서 여러 갈래가 나가면 상대가 있는 쪽 순서로 출발점을 나눠 선이 겹치지 않게 한다.
 */
export function layoutNarrowGraph(diagram: EngineeringGraphDiagram, text: TextResolver): NarrowGraphLayout {
  const m = NARROW_GRAPH_METRICS;
  const columns = [...new Set(diagram.nodes.map((node) => node.at[0]))].sort((a, b) => a - b);
  const rows = columns.map((column) => diagram.nodes.filter((node) => node.at[0] === column).sort((a, b) => a.at[1] - b.at[1]));
  const rects = new Map<string, Rect>();
  const rowOf = new Map<string, number>();
  const nodes = rows.flatMap((row, rowIndex) => {
    const w = Math.min(m.maxNodeWidth, (m.width - m.edgePad * 2 - m.columnGap * (row.length - 1)) / row.length);
    const left = (m.width - w * row.length - m.columnGap * (row.length - 1)) / 2;
    return row.map((node, index) => {
      const rect: Rect = { x: left + index * (w + m.columnGap), y: m.edgePad + rowIndex * (m.nodeHeight + m.rowGap), w, h: m.nodeHeight };
      rects.set(node.id, rect);
      rowOf.set(node.id, rowIndex);
      return { node, rect, labelLines: nameLines(text(node.label), w - m.nodePad * 2) };
    });
  });

  /** 노드의 한쪽 면(위·아래)에서 이 간선이 닿는 x. */
  const portX = (nodeId: string, edge: EngineeringDiagramEdge, below: boolean): number => {
    const rect = rects.get(nodeId) as Rect;
    const row = rowOf.get(nodeId) as number;
    const others = diagram.edges
      .filter((item) => item.from === nodeId || item.to === nodeId)
      .map((item) => ({ item, other: item.from === nodeId ? item.to : item.from }))
      .filter(({ other }) => (below ? (rowOf.get(other) ?? row) > row : (rowOf.get(other) ?? row) < row))
      .sort((a, b) => middle(rects.get(a.other) as Rect) - middle(rects.get(b.other) as Rect));
    const index = others.findIndex(({ item }) => item === edge);
    return middle(rect) + (index - (others.length - 1) / 2) * Math.min(48, rect.w / (others.length + 1));
  };

  const edges = diagram.edges.flatMap((edge) => {
    const from = rects.get(edge.from);
    const to = rects.get(edge.to);
    if (!from || !to) return [];
    const fromRow = rowOf.get(edge.from) as number;
    const toRow = rowOf.get(edge.to) as number;
    if (fromRow === toRow) {
      const y = from.y + from.h / 2;
      const points: readonly Point[] = from.x < to.x ? [[from.x + from.w, y], [to.x, y]] : [[from.x, y], [to.x + to.w, y]];
      return [{ edge, points }];
    }
    const down = fromRow < toRow;
    const startX = portX(edge.from, edge, down);
    const endX = portX(edge.to, edge, !down);
    const startY = down ? from.y + from.h : from.y;
    const endY = down ? to.y : to.y + to.h;
    // 거의 같은 자리면 꺾지 않고 곧게 내린다.
    if (Math.abs(startX - endX) < 14) return [{ edge, points: [[endX, startY], [endX, endY]] as readonly Point[] }];
    const turnY = endY + (down ? -1 : 1) * (m.rowGap / 2);
    return [{ edge, points: [[startX, startY], [startX, turnY], [endX, turnY], [endX, endY]] as readonly Point[] }];
  });

  return { width: m.width, height: m.edgePad * 2 + rows.length * m.nodeHeight + (rows.length - 1) * m.rowGap, nodes, edges };
}
