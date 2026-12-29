import type { BrushStudioV6MaterialMark } from "./brush-studio-material-engine";

const TAU = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;
const THREE_HALF_PI = Math.PI * 1.5;
const MAX_BATCH_BOXES = 128;

const SOLID_HEX_COLOR_RE = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{6}ff)$/iu;

function isOpaqueColor(color: string): boolean {
  return SOLID_HEX_COLOR_RE.test(color);
}

// 모듈 단위 스크래치 — 배치마다 Float64Array 할당을 피한다.
const batchBoxes = new Float64Array(MAX_BATCH_BOXES * 4);

export function canBatchBrushStudioV6MaterialContext(context: CanvasRenderingContext2D): boolean {
  return typeof context.setTransform === "function"
    && typeof context.getTransform === "function"
    && typeof context.moveTo === "function"
    && typeof context.lineTo === "function"
    && typeof context.arc === "function"
    && typeof context.ellipse === "function"
    && typeof context.rect === "function"
    && typeof context.closePath === "function";
}

function traceTransformedMarkPath(
  context: CanvasRenderingContext2D,
  mark: BrushStudioV6MaterialMark,
  cos: number,
  sin: number,
): void {
  const { x, y, radiusX: rx, radiusY: ry, angle, shape } = mark;
  if (shape === "rect") {
    const ux = cos * rx;
    const uy = sin * rx;
    const vx = -sin * ry;
    const vy = cos * ry;
    context.moveTo(x - ux - vx, y - uy - vy);
    context.lineTo(x + ux - vx, y + uy - vy);
    context.lineTo(x + ux + vx, y + uy + vy);
    context.lineTo(x - ux + vx, y - uy + vy);
    context.closePath();
    return;
  }
  if (shape === "capsule") {
    if (Math.abs(rx - ry) <= 1e-6) {
      context.moveTo(x + cos * rx, y + sin * rx);
      context.ellipse(x, y, rx, ry, angle, 0, TAU);
      context.closePath();
      return;
    }
    if (rx > ry) {
      const r = ry;
      const d = rx - ry;
      const dx = cos * d;
      const dy = sin * d;
      const c1x = x + dx;
      const c1y = y + dy;
      context.moveTo(c1x + sin * r, c1y - cos * r);
      context.arc(c1x, c1y, r, angle - HALF_PI, angle + HALF_PI);
      context.arc(x - dx, y - dy, r, angle + HALF_PI, angle + THREE_HALF_PI);
      context.closePath();
      return;
    }
    const r = rx;
    const d = ry - rx;
    const dx = -sin * d;
    const dy = cos * d;
    const c1x = x + dx;
    const c1y = y + dy;
    context.moveTo(c1x + cos * r, c1y + sin * r);
    context.arc(c1x, c1y, r, angle, angle + Math.PI);
    context.arc(x - dx, y - dy, r, angle + Math.PI, angle + TAU);
    context.closePath();
    return;
  }
  context.moveTo(x + cos * rx, y + sin * rx);
  context.ellipse(x, y, rx, ry, angle, 0, TAU);
  context.closePath();
}

/**
 * 연속된 동일 색·투명도 마크를 `beginPath -> ... -> fill()/stroke()` 한 번으로 묶고
 * 마크별 `save()/restore()` 호출을 제거한다.
 * 반투명 마크는 보수적 AABB가 겹치면 즉시 플러시해 중첩 알파 누적과 픽셀 동일성을 유지한다.
 */
export function renderBrushStudioV6MaterialMarksBatched(
  context: CanvasRenderingContext2D,
  marks: readonly BrushStudioV6MaterialMark[],
): void {
  if (marks.length === 0) return;
  context.save();
  try {
    const inheritedAlpha = context.globalAlpha;
    let pendingMode: "fill" | "stroke" | null = null;
    let pendingColor = "";
    let pendingAlphaKey = -1;
    let pendingAlpha = 1;
    let pendingLineWidth = -1;
    let pendingOpaque = false;
    let lastFillStyle = "";
    let lastStrokeStyle = "";
    let lastAlpha = inheritedAlpha;
    let lastLineWidth = -1;
    let batchCount = 0;
    let batchMinX = Infinity;
    let batchMinY = Infinity;
    let batchMaxX = -Infinity;
    let batchMaxY = -Infinity;

    const flush = (): void => {
      if (pendingMode === null) return;
      if (lastAlpha !== pendingAlpha) {
        context.globalAlpha = pendingAlpha;
        lastAlpha = pendingAlpha;
      }
      if (pendingMode === "fill") {
        if (lastFillStyle !== pendingColor) {
          context.fillStyle = pendingColor;
          lastFillStyle = pendingColor;
        }
        context.fill();
      } else {
        if (lastStrokeStyle !== pendingColor) {
          context.strokeStyle = pendingColor;
          lastStrokeStyle = pendingColor;
        }
        if (lastLineWidth !== pendingLineWidth) {
          context.lineWidth = pendingLineWidth;
          lastLineWidth = pendingLineWidth;
        }
        context.stroke();
      }
      pendingMode = null;
      batchCount = 0;
      batchMinX = Infinity;
      batchMinY = Infinity;
      batchMaxX = -Infinity;
      batchMaxY = -Infinity;
    };

    const overlapsPending = (minX: number, minY: number, maxX: number, maxY: number): boolean => {
      if (batchCount === 0) return false;
      if (batchCount >= MAX_BATCH_BOXES) return true;
      if (minX > batchMaxX || maxX < batchMinX || minY > batchMaxY || maxY < batchMinY) return false;
      for (let i = 0; i < batchCount; i += 1) {
        const off = i * 4;
        if (
          minX <= batchBoxes[off + 2]!
          && maxX >= batchBoxes[off]!
          && minY <= batchBoxes[off + 3]!
          && maxY >= batchBoxes[off + 1]!
        ) {
          return true;
        }
      }
      return false;
    };

    for (let i = 0; i < marks.length; i += 1) {
      const mark = marks[i]!;
      const mode: "fill" | "stroke" = mark.shape === "ring" ? "stroke" : "fill";
      const alpha = inheritedAlpha * mark.opacity;
      const alphaKey = Math.round(alpha * 1024);
      const lineWidth = mode === "stroke" ? Math.max(0.3, Math.min(mark.radiusX, mark.radiusY) * 0.2) : -1;
      const cos = Math.cos(mark.angle);
      const sin = Math.sin(mark.angle);
      const halfStroke = mode === "stroke" ? lineWidth * 0.5 : 0;
      const ex = Math.abs(cos) * mark.radiusX + Math.abs(sin) * mark.radiusY + halfStroke;
      const ey = Math.abs(sin) * mark.radiusX + Math.abs(cos) * mark.radiusY + halfStroke;
      const minX = mark.x - ex;
      const minY = mark.y - ey;
      const maxX = mark.x + ex;
      const maxY = mark.y + ey;
      const opaque = alpha >= 0.999 && isOpaqueColor(mark.color);

      const compatible = pendingMode === mode
        && pendingColor === mark.color
        && pendingAlphaKey === alphaKey
        && pendingLineWidth === lineWidth
        && pendingOpaque === opaque
        && (opaque || !overlapsPending(minX, minY, maxX, maxY));

      if (!compatible) {
        flush();
        context.beginPath();
        pendingMode = mode;
        pendingColor = mark.color;
        pendingAlphaKey = alphaKey;
        pendingAlpha = alpha;
        pendingLineWidth = lineWidth;
        pendingOpaque = opaque;
      }

      traceTransformedMarkPath(context, mark, cos, sin);

      if (!opaque && batchCount < MAX_BATCH_BOXES) {
        const off = batchCount * 4;
        batchBoxes[off] = minX;
        batchBoxes[off + 1] = minY;
        batchBoxes[off + 2] = maxX;
        batchBoxes[off + 3] = maxY;
        batchCount += 1;
        if (minX < batchMinX) batchMinX = minX;
        if (minY < batchMinY) batchMinY = minY;
        if (maxX > batchMaxX) batchMaxX = maxX;
        if (maxY > batchMaxY) batchMaxY = maxY;
      }
    }
    flush();
  } finally {
    context.restore();
  }
}
