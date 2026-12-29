import type { BrushStudioV6MaterialMark } from "./brush-studio-material-engine";

const MAX_BATCH_BOXES = 128;
const SOLID_HEX_COLOR_RE = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{6}ff)$/iu;
const batchBoxes = new Float64Array(MAX_BATCH_BOXES * 4);

/**
 * Only whole-device-pixel, opaque, axis-aligned rects are eligible. Replacing
 * local rotated Canvas paths with world-space ellipses changes rasterization;
 * rounding opacity, or combining overlapping coverage, also changes pixels.
 * Everything else must use the original per-mark Canvas path.
 */
export function canBatchBrushStudioV6MaterialContext(
  context: CanvasRenderingContext2D,
  marks: readonly BrushStudioV6MaterialMark[],
): boolean {
  if (typeof context.getTransform !== "function"
    || typeof context.rect !== "function"
    || context.globalAlpha !== 1
    || context.globalCompositeOperation !== "source-over"
    || context.filter !== "none"
    || !["rgba(0, 0, 0, 0)", "transparent"].includes(context.shadowColor)
    || context.shadowBlur !== 0
    || context.shadowOffsetX !== 0
    || context.shadowOffsetY !== 0) return false;
  const { a, b, c, d, e, f } = context.getTransform();
  if (a !== 1 || b !== 0 || c !== 0 || d !== 1 || e !== 0 || f !== 0) return false;
  return marks.every((mark) => mark.shape === "rect" && mark.angle === 0
    && mark.opacity === 1 && SOLID_HEX_COLOR_RE.test(mark.color)
    && mark.radiusX > 0 && mark.radiusY > 0
    && [mark.x - mark.radiusX, mark.x + mark.radiusX,
      mark.y - mark.radiusY, mark.y + mark.radiusY].every(Number.isSafeInteger));
}

/** Batch only the narrow pixel-exact subset admitted above. Intersecting
 * rectangles are flushed separately, including shared edges, because the
 * caller may have an antialiased clip even under an identity transform. */
export function renderBrushStudioV6MaterialMarksBatched(
  context: CanvasRenderingContext2D,
  marks: readonly BrushStudioV6MaterialMark[],
): void {
  if (marks.length === 0) return;
  context.save();
  try {
    let color = "";
    let count = 0;
    const flush = (): void => {
      if (count === 0) return;
      context.fillStyle = color;
      context.fill();
      count = 0;
    };
    for (const mark of marks) {
      const x0 = mark.x - mark.radiusX, y0 = mark.y - mark.radiusY;
      const x1 = mark.x + mark.radiusX, y1 = mark.y + mark.radiusY;
      let intersects = false;
      for (let i = 0; i < count; i += 1) {
        const j = i * 4;
        if (x0 <= batchBoxes[j + 2]! && x1 >= batchBoxes[j]!
          && y0 <= batchBoxes[j + 3]! && y1 >= batchBoxes[j + 1]!) {
          intersects = true;
          break;
        }
      }
      if (color !== mark.color || count >= MAX_BATCH_BOXES || intersects) flush();
      if (count === 0) {
        context.beginPath();
        color = mark.color;
      }
      context.rect(x0, y0, x1 - x0, y1 - y0);
      const j = count * 4;
      batchBoxes[j] = x0; batchBoxes[j + 1] = y0;
      batchBoxes[j + 2] = x1; batchBoxes[j + 3] = y1;
      count += 1;
    }
    flush();
  } finally {
    context.restore();
  }
}
