import type { SelPoint, SelectionPolygonSubpath, SelectionSubpath } from "../studio-selection-tools";

type EdgeFrame = {
  inset: number;
  scale: number;
  imageAligned: boolean;
  map: (point: SelPoint) => SelPoint;
};

const near = (a: SelPoint, b: SelPoint) => Math.abs(a.x - b.x) <= 1e-8 && Math.abs(a.y - b.y) <= 1e-8;
const subtract = (a: SelPoint, b: SelPoint): SelPoint => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: SelPoint, b: SelPoint): number => a.x * b.y - a.y * b.x;

/** 네 띠를 같은 이미지 경계 또는 변환된 프레임의 로컬 좌표로 만든다. */
export function selectionEdgeStrips(
  inset: number, map: (point: SelPoint) => SelPoint = (point) => point,
): SelectionPolygonSubpath[] {
  const rect = (x1: number, y1: number, x2: number, y2: number): SelectionPolygonSubpath => ({
    mode: "add",
    points: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }].map(map),
  });
  return [rect(0, 0, inset, 1), rect(1 - inset, 0, 1, 1),
    rect(0, 0, 1, inset), rect(0, 1 - inset, 1, 1)];
}

/**
 * 이동·스케일·회전·반전은 꼭짓점의 순서를 보존한다. 네 띠 전부를 같은
 * 아핀 프레임으로 복원할 수 있을 때만 경계로 취급한다.
 */
export function readSelectionEdgeFrame(paths: readonly SelectionSubpath[], start: number): EdgeFrame | null {
  const group = paths.slice(start, start + 4);
  if (group.length !== 4 || group.some((sp) => sp.kind === "brush" || sp.mode !== "add" || sp.points.length !== 4)) return null;
  const first = group[0], second = group[1];
  const origin = first?.points[0], inner = first?.points[1], bottom = first?.points[3], right = second?.points[1];
  if (!origin || !inner || !bottom || !right) return null;
  const u = subtract(right, origin), v = subtract(bottom, origin);
  const determinant = cross(u, v);
  if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-8) return null;
  const inset = cross(subtract(inner, origin), v) / determinant;
  if (!Number.isFinite(inset) || inset <= 0 || inset > 0.45 + 1e-8) return null;
  const map = (p: SelPoint): SelPoint => ({
    x: origin.x + p.x * u.x + p.y * v.x,
    y: origin.y + p.x * u.y + p.y * v.y,
  });
  const expected = selectionEdgeStrips(inset, map);
  if (!expected.every((strip, i) => strip.points.every((point, j) => {
    const actual = group[i]?.points[j];
    return actual !== undefined && near(point, actual);
  }))) return null;
  const corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  return {
    inset: Math.min(0.45, inset),
    // 균일 스케일은 면적의 제곱근으로 복원한다. 종횡비 보정 회전·반전은 면적을 유지한다.
    scale: Math.sqrt(Math.abs(determinant)),
    imageAligned: corners.every((corner) => corners.some((candidate) => near(map(corner), candidate))),
    map,
  };
}

/** 이미지에서 분리된 띠와 반전 해제한 경계의 축소는 양쪽을 같은 거리로 오프셋한다. */
export function resizeSelectionEdgeFrame(frame: EdgeFrame, delta: number, inverted: boolean): SelectionPolygonSubpath[] {
  if (frame.imageAligned && (inverted || delta >= 0)) {
    const inset = Math.min(0.45, frame.inset + delta / frame.scale);
    return inset > 1e-6 ? selectionEdgeStrips(inset, frame.map) : [];
  }
  const outerScale = frame.scale + 2 * delta;
  const thickness = frame.inset * frame.scale + 2 * delta;
  if (outerScale <= 1e-6 || thickness <= 1e-6) return [];
  const factor = outerScale / frame.scale;
  return selectionEdgeStrips(Math.min(0.45, thickness / outerScale), (point) => frame.map({
    x: 0.5 + (point.x - 0.5) * factor,
    y: 0.5 + (point.y - 0.5) * factor,
  }));
}

/** 가장 최근 사용자가 그린 경로를 찾고 내부 프레임은 한 덩어리로 건너뛴다. */
export function lastDrawnSelectionPathIndex(paths: readonly SelectionSubpath[]): number {
  let last = -1;
  for (let i = 0; i < paths.length; i++) {
    if (readSelectionEdgeFrame(paths, i)) i += 3;
    else last = i;
  }
  return last;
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
