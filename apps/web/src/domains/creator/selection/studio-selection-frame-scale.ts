/**
 * 선택 상자를 기울인 뒤 그 가로·세로로만 늘린다.
 * 픽셀은 건드리지 않고 선택 경계만 바꾼다.
 */
import {
  isSelectionUsable,
  polygonAreaNorm,
  rotateSelection,
  selectionCentroidNorm,
  MIN_SELECTION_SUBPATH_AREA,
  type PixelSelection,
  type SelectionSubpath,
} from "../studio-selection-tools";

const POINT_MIN = -0.25;
const POINT_MAX = 1.25;

function clampPoint(x: number, y: number): { x: number; y: number } {
  const cx = Number.isFinite(x) ? Math.min(POINT_MAX, Math.max(POINT_MIN, x)) : 0;
  const cy = Number.isFinite(y) ? Math.min(POINT_MAX, Math.max(POINT_MIN, y)) : 0;
  return { x: cx, y: cy };
}

function scaleAxisAligned(
  sel: PixelSelection,
  scaleX: number,
  scaleY: number,
  aspect: number,
): PixelSelection | null {
  const center = selectionCentroidNorm(sel);
  if (!center) return sel;
  const nextSubs: SelectionSubpath[] = [];
  for (const subpath of sel.subpaths) {
    const points = subpath.points.map((point) => {
      const sx = (point.x - center.x) * scaleX;
      const sy = (point.y - center.y) * aspect * scaleY;
      return clampPoint(center.x + sx, center.y + sy / aspect);
    });
    if (subpath.kind === "brush") {
      if (points.length > 0) nextSubs.push({ ...subpath, points });
      continue;
    }
    if (points.length >= 3 && polygonAreaNorm(points) >= MIN_SELECTION_SUBPATH_AREA) {
      nextSubs.push({ mode: subpath.mode, points });
    }
  }
  if (nextSubs.length === 0 && !sel.invert) return null;
  return { ...sel, subpaths: nextSubs };
}

/** 상자 각도(도)의 가로·세로로 선택을 늘린다. 각도가 0이면 화면 가로·세로나 늘어난다. */
export function scaleSelectionAlongFrame(
  sel: PixelSelection | null,
  scaleX: number,
  scaleY: number,
  angleDeg: number,
  opts?: { aspect?: number },
): PixelSelection | null {
  if (!isSelectionUsable(sel)) return null;
  const sx = Number.isFinite(scaleX) ? Math.min(8, Math.max(0.05, scaleX)) : 1;
  const sy = Number.isFinite(scaleY) ? Math.min(8, Math.max(0.05, scaleY)) : 1;
  if (sx === 1 && sy === 1) return sel;
  const aspect = opts?.aspect ?? 1;
  const angle = Number.isFinite(angleDeg) ? angleDeg : 0;
  if (angle === 0) return scaleAxisAligned(sel, sx, sy, aspect);
  const turned = rotateSelection(sel, -angle, { aspect });
  const scaled = turned ? scaleAxisAligned(turned, sx, sy, aspect) : null;
  return scaled ? rotateSelection(scaled, angle, { aspect }) : null;
}
