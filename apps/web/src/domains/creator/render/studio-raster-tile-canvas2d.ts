import type {
  StudioRasterTilePresentationPlan,
} from "./studio-raster-tile-presenter";

function safeCanvas2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext("2d");
  } catch {
    return null;
  }
}

/**
 * Rasterizes visible tile buffers onto the fallback 2D canvas.
 *
 * Non-integer zoom/pan/DPR with `imageSmoothingEnabled = false` rounds each tile's
 * affine CTM edges independently and can open a 1px transparent horizontal seam between
 * adjacent tile rows. Snapping shared boundaries in identity pixel space eliminates gaps.
 */
export function renderStudioRasterTilesToCanvas2d(
  targetCanvas: HTMLCanvasElement,
  plan: StudioRasterTilePresentationPlan
): boolean {
  const context = safeCanvas2dContext(targetCanvas);
  const ownerDocument = targetCanvas.ownerDocument;
  if (!context || !ownerDocument?.createElement) return false;
  const scratch = ownerDocument.createElement("canvas");
  const scratchContext = safeCanvas2dContext(scratch);
  if (!scratchContext) return false;

  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, plan.physicalWidth, plan.physicalHeight);
  context.restore();

  const pixelScaleX = plan.physicalWidth / plan.surface.width;
  const pixelScaleY = plan.physicalHeight / plan.surface.height;
  const transformA = pixelScaleX * plan.viewport.scaleX * (plan.viewport.flipX ? -1 : 1);
  const transformD = pixelScaleY * plan.viewport.scaleY;
  const transformE = pixelScaleX * (
    plan.viewport.offsetX + (
      plan.viewport.flipX ? plan.surface.width * plan.viewport.scaleX : 0
    )
  );
  const transformF = pixelScaleY * plan.viewport.offsetY;
  const isExactIntegerTransform =
    Number.isInteger(transformA) &&
    Number.isInteger(transformD) &&
    Number.isInteger(transformE) &&
    Number.isInteger(transformF);

  context.save();
  context.imageSmoothingEnabled = false;
  context.globalCompositeOperation = "source-over";
  if (isExactIntegerTransform) {
    context.setTransform(transformA, 0, 0, transformD, transformE, transformF);
    for (const tile of plan.tiles) {
      if (scratch.width !== tile.width) scratch.width = tile.width;
      if (scratch.height !== tile.height) scratch.height = tile.height;
      const pixels = scratchContext.createImageData(tile.width, tile.height);
      pixels.data.set(tile.copyRgba());
      scratchContext.putImageData(pixels, 0, 0);
      context.drawImage(scratch, tile.documentX, tile.documentY, tile.width, tile.height);
    }
  } else {
    const flippedX = plan.viewport.flipX;
    context.setTransform(flippedX ? -1 : 1, 0, 0, 1, 0, 0);
    for (const tile of plan.tiles) {
      const rawX0 = transformA * tile.documentX + transformE;
      const rawX1 = transformA * (tile.documentX + tile.width) + transformE;
      const rawY0 = transformD * tile.documentY + transformF;
      const rawY1 = transformD * (tile.documentY + tile.height) + transformF;
      const left = Math.round(Math.min(rawX0, rawX1));
      const right = Math.round(Math.max(rawX0, rawX1));
      const top = Math.round(Math.min(rawY0, rawY1));
      const destWidth = right - left;
      const destHeight = Math.round(Math.max(rawY0, rawY1)) - top;
      if (destWidth <= 0 || destHeight <= 0) continue;

      if (scratch.width !== tile.width) scratch.width = tile.width;
      if (scratch.height !== tile.height) scratch.height = tile.height;
      const pixels = scratchContext.createImageData(tile.width, tile.height);
      pixels.data.set(tile.copyRgba());
      scratchContext.putImageData(pixels, 0, 0);
      context.drawImage(
        scratch,
        0,
        0,
        tile.width,
        tile.height,
        flippedX ? -right : left,
        top,
        destWidth,
        destHeight
      );
    }
  }
  context.restore();
  return true;
}
