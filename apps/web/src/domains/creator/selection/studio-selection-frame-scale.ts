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
  type MaskImageSource,
  type PixelSelection,
  type SelectionCanvasFactory,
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
  if (!sel || !isSelectionUsable(sel)) return null;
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

/**
 * 선택으로 오린 그림을 상자 각도의 가로·세로로 늘려 원본 위에 다시 그린다.
 * 알파는 마스크로 남기고, 상자 밖은 지운 뒤 변형본을 얹는다.
 */
export function applySelectionFrameScaleToCanvas(
  source: MaskImageSource,
  width: number,
  height: number,
  mask: MaskImageSource,
  scaleX: number,
  scaleY: number,
  angleDeg: number,
  createCanvas: SelectionCanvasFactory,
  boundsPx?: { x: number; y: number; w: number; h: number },
): (MaskImageSource & { width: number; height: number }) | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const sx = Number.isFinite(scaleX) ? Math.min(8, Math.max(0.05, scaleX)) : 1;
  const sy = Number.isFinite(scaleY) ? Math.min(8, Math.max(0.05, scaleY)) : 1;
  if (sx === 1 && sy === 1) return null;
  const piece = createCanvas(width, height);
  const out = createCanvas(width, height);
  if (!piece || !out) return null;
  const ctx = out.ctx;
  if (!ctx.save || !ctx.restore || !ctx.translate || !ctx.rotate || !ctx.scale) return null;
  piece.ctx.drawImage(source, 0, 0);
  piece.ctx.globalCompositeOperation = "destination-in";
  piece.ctx.drawImage(mask, 0, 0);
  piece.ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(mask, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  let cx = width / 2;
  let cy = height / 2;
  if (boundsPx && boundsPx.w > 0 && boundsPx.h > 0) {
    cx = boundsPx.x + boundsPx.w / 2;
    cy = boundsPx.y + boundsPx.h / 2;
  }
  const angle = ((Number.isFinite(angleDeg) ? angleDeg : 0) * Math.PI) / 180;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.scale(sx, sy);
  ctx.rotate(-angle);
  ctx.translate(-cx, -cy);
  ctx.drawImage(piece.canvas, 0, 0);
  ctx.restore();
  return out.canvas;
}
