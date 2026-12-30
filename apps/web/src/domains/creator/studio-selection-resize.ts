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

/** 생성된 네 띠 전체가 같은 순서와 좌표일 때만 경계로 인식한다. */
export function readSelectionEdgeInset(paths: readonly SelectionSubpath[], start: number): number | null {
  const inset = paths[start]?.points[1]?.x;
  if (inset === undefined || inset <= 0 || inset > 0.45 || start + 4 > paths.length) return null;
  const expected = selectionEdgeStrips(inset);
  return expected.every((strip, offset) => {
    const actual = paths[start + offset];
    return actual?.kind !== "brush" && actual?.mode === "add" && actual.points.length === 4 &&
      strip.points.every((point, i) => point.x === actual.points[i]?.x && point.y === actual.points[i]?.y);
  }) ? inset : null;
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
