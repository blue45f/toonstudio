import { computePolygonArea, extractFrameGlobalVertices } from "../comic/studio-frame-polygon-author";
import type { StudioShownBox } from "../page/studio-page-layout";
import type { FrameEl } from "../studio-element-model";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

type Side = (y: number) => number;
interface Span { readonly left: Side; readonly right: Side }

interface Edge {
  readonly top: number;
  readonly bottom: number;
  readonly x: Side;
  readonly direction: number;
}
export interface StudioBg3dCutArea extends StudioShownBox {
  readonly edges?: readonly Edge[];
}

/** 원고 좌표로 한 번만 바꿔 둔다. 사선 끝이 저장된 사각형 밖으로 나간 컷도 있다. */
export function studioBg3dCutArea(frame: FrameEl): StudioBg3dCutArea | null {
  const size = studioBg3dTargetCut(frame);
  if (!size || size.width <= 0 || size.height <= 0) return null;
  const box = { left: size.x, top: size.y, right: size.x + size.width, bottom: size.y + size.height };
  if (!frame.points?.length) return box;
  const vertices = extractFrameGlobalVertices(frame);
  if (!computePolygonArea(vertices)) return null;
  const edges: Edge[] = [];
  for (const [index, a] of vertices.entries()) {
    const b = vertices[(index + 1) % vertices.length];
    if (!b || a.y === b.y) continue;
    const from = a.y < b.y ? a : b, to = a.y < b.y ? b : a;
    const slope = (to.x - from.x) / (to.y - from.y);
    edges.push({
      top: from.y, bottom: to.y, direction: Math.sign(b.y - a.y),
      x: y => y === to.y ? to.x : from.x + (y - from.y) * slope,
    });
  }
  return { ...box, edges: edges.sort((a, b) => a.top - b.top) };
}

/** 위에서 아래로 훑으며 지금 높이에 걸친 변만 읽는다. 오목한 컷은 한 줄에 여러 구간이 생긴다. */
function sections(area: StudioBg3dCutArea): (y: number) => readonly Span[] {
  const { edges } = area;
  if (!edges) {
    const rectangle = [{ left: () => area.left, right: () => area.right }];
    return () => rectangle;
  }
  let cursor = 0;
  const active: Edge[] = [];
  return (y: number) => {
    while (cursor < edges.length) {
      const edge = edges[cursor];
      if (!edge || edge.top > y) break;
      active.push(edge);
      cursor++;
    }
    for (let i = active.length - 1; i >= 0; i--) {
      const edge = active[i];
      if (edge && edge.bottom <= y) active.splice(i, 1);
    }
    active.sort((a, b) => a.x(y) - b.x(y));
    const spans: Span[] = [];
    let winding = 0, left: Side | undefined;
    for (const edge of active) {
      if (winding === 0) left = edge.x;
      winding += edge.direction;
      if (winding === 0 && left) spans.push({ left, right: edge.x });
    }
    return spans;
  };
}

/** 경계만 맞닿으면 빈 컷이다. 두 사선 컷이 같은 사각형 일부를 공유해도 실제로 겹칠 때만 막는다. */
export function studioBg3dCutsOverlap(a: StudioBg3dCutArea, b: StudioBg3dCutArea): boolean {
  const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom);
  if (top >= bottom || a.right <= b.left || b.right <= a.left) return false;
  if (!a.edges && !b.edges) return true;
  const levels = new Set([bottom]);
  for (const edges of [a.edges, b.edges]) {
    if (!edges) continue;
    for (const edge of edges) {
      if (edge.top > top && edge.top < bottom) levels.add(edge.top);
      if (edge.bottom > top && edge.bottom < bottom) levels.add(edge.bottom);
    }
  }
  const readA = sections(a), readB = sections(b);
  let start = top;
  for (const end of [...levels].sort((x, y) => x - y)) {
    const middle = (start + end) / 2;
    const left = readA(middle), right = readB(middle);
    // 꼭짓점 사이의 변은 직선이다. 양 끝에서 모두 한쪽이 왼편이어야 그 사이에서도 떨어져 있다.
    for (const first of left) {
      for (const second of right) {
        if (first.right(start) <= second.left(start) && first.right(end) <= second.left(end)) continue;
        if (second.right(start) <= first.left(start) && second.right(end) <= first.left(end)) continue;
        return true;
      }
    }
    start = end;
  }
  return false;
}
