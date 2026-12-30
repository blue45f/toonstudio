import type { SelPoint, SelectionPolygonSubpath, SelectionSubpath } from "./studio-selection-tools";

/** 반전 마스크의 바깥 경계를 네 개의 순서 있는 덮어쓰기 폴리곤으로 표현한다. */
export function selectionEdgeStrips(inset: number): SelectionPolygonSubpath[] {
  const rect = (x1: number, y1: number, x2: number, y2: number): SelectionPolygonSubpath => ({
    mode: "add",
    points: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }],
  });
  return [rect(0, 0, inset, 1), rect(1 - inset, 0, 1, 1),
    rect(0, 0, 1, inset), rect(0, 1 - inset, 1, 1)];
}

/** 좌우/상하 반전과 직각 회전 후에도 같은 사각형의 순환·역순 꼭짓점을 인식한다. */
function sameEdgeRectangle(actual: SelectionSubpath, expected: SelectionPolygonSubpath): boolean {
  if (actual.kind === "brush" || actual.mode !== "add" || actual.points.length !== 4) return false;
  const near = (a: SelPoint, b: SelPoint) => Math.abs(a.x - b.x) <= 1e-8 && Math.abs(a.y - b.y) <= 1e-8;
  return [0, 1, 2, 3].some((start) => [1, -1].some((direction) =>
    expected.points.every((point, i) => {
      const candidate = actual.points[(start + direction * i + 4) % 4];
      return candidate !== undefined && near(candidate, point);
    }),
  ));
}

/** 네 방향 띠 전체가 동일한 두께의 사각형일 때만 경계로 인식한다. */
export function readSelectionEdgeInset(paths: readonly SelectionSubpath[], start: number): number | null {
  const group = paths.slice(start, start + 4);
  const first = group[0];
  if (group.length !== 4 || !first || first.kind === "brush" || first.points.length !== 4) return null;
  const xs = first.points.map((point) => point.x);
  const ys = first.points.map((point) => point.y);
  const inset = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (!Number.isFinite(inset) || inset <= 0 || inset > 0.45 + 1e-8) return null;
  const expected = selectionEdgeStrips(Math.min(0.45, inset));
  const matched = new Set<number>();
  for (const actual of group) {
    const index = expected.findIndex((strip, i) => !matched.has(i) && sameEdgeRectangle(actual, strip));
    if (index < 0) return null;
    matched.add(index);
  }
  return Math.min(0.45, inset);
}

/** 일반 폴리곤의 방사형 확장·축소. 축소 중 중심을 넘는 경로는 폐기한다. */
export function resizeSelectionPolygon(
  points: readonly SelPoint[], delta: number, sanitize: (point: SelPoint) => SelPoint
): SelPoint[] | null {
  const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const cy = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const scaled: SelPoint[] = [];
  for (const point of points) {
    const dx = point.x - cx;
    const dy = point.y - cy;
    const len = Math.hypot(dx, dy) || 1e-6;
    const newLen = len + delta;
    if (newLen <= 1e-6) return null;
    const scale = newLen / len;
    scaled.push(sanitize({ x: cx + dx * scale, y: cy + dy * scale }));
  }
  return scaled;
}
