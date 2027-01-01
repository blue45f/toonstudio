import { studioFreeLayerEditPixelLimit } from "../ai/studio-free-image-layer-edit-target";
import { createPixelEditCanvas, loadPixelEditImage, studioCanvasDecodedPixelLimit } from "../canvas/studio-canvas-image-io";
import type { StudioImageDataLike } from "../filter/filters";
import type { ImageEl } from "../studio-element-model";
import { encodeStudioPixelEditCanvasPng, yieldStudioMainThread } from "../workspace/pixel-edit-async";
import { STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION } from "../workspace/offscreen-raster-worker-protocol";
import { warpImagePixels, WarpSizeError, type WarpGeometry, type WarpedLayer } from "./studio-layer-warp";

function surface(width: number, height: number) {
  if (Math.max(width, height) > STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION) throw new WarpSizeError();
  const target = createPixelEditCanvas(width, height);
  if (!target) throw new Error("2D 캔버스를 열 수 없어요.");
  return target;
}

async function readImage(layer: ImageEl, signal: AbortSignal, limit: number) {
  const image = await loadPixelEditImage(layer.src, signal);
  signal.throwIfAborted();
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (width < 2 || height < 2 || width * height > limit) throw new WarpSizeError();
  return { image, width, height };
}

export async function readWarpPreview(
  layers: readonly ImageEl[], bounds: WarpGeometry["bounds"], signal: AbortSignal,
): Promise<ImageData> {
  const scale = 320 / Math.max(bounds.width, bounds.height);
  const width = Math.max(2, Math.round(bounds.width * scale));
  const height = Math.max(2, Math.round(bounds.height * scale));
  const { canvas, ctx } = surface(width, height);
  const limit = studioFreeLayerEditPixelLimit(studioCanvasDecodedPixelLimit());
  try {
    for (const layer of layers) {
      const { image } = await readImage(layer, signal, limit);
      ctx.globalAlpha = layer.opacity ?? 1;
      ctx.drawImage(image, (layer.x - bounds.x) * width / bounds.width, (layer.y - bounds.y) * height / bounds.height,
        layer.width * width / bounds.width, layer.height * height / bounds.height);
    }
    return ctx.getImageData(0, 0, width, height);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export function paintWarpPreview(
  canvas: HTMLCanvasElement, source: ImageData, geometry: WarpGeometry, changed: boolean,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("미리보기를 열 수 없어요.");
  const { image, padding } = changed
    ? warpImagePixels(source, geometry.bounds, geometry, 1024 * 1024)
    : { image: source, padding: { left: 0, top: 0 } };
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.style.width = `${100 * image.width / source.width}%`;
  canvas.style.height = `${100 * image.height / source.height}%`;
  canvas.style.left = `${-100 * padding.left / source.width}%`;
  canvas.style.top = `${-100 * padding.top / source.height}%`;
  const preview = ctx.createImageData(image.width, image.height);
  preview.data.set(image.data);
  ctx.putImageData(preview, 0, 0);
}

/** 빈 여백만 달라진 경우에는 원본과 이력을 건드리지 않는다. */
function pixelsChanged(source: ImageData, image: StudioImageDataLike, left: number, top: number) {
  let changed = false;
  let visible = false;
  for (let y = 0; y < image.height; y++) {
    const start = ((y - top) * source.width - left) * 4;
    for (let x = 0; x < image.width; x++) {
      const to = (y * image.width + x) * 4;
      const from = start + x * 4;
      const inside = x >= left && x < left + source.width && y >= top && y < top + source.height;
      const alpha = image.data[to + 3];
      if (alpha) visible = true;
      if (alpha !== (inside ? source.data[from + 3] : 0) || (alpha && (
        image.data[to] !== source.data[from] || image.data[to + 1] !== source.data[from + 1]
        || image.data[to + 2] !== source.data[from + 2]
      ))) changed = true;
      if (visible && changed) return true;
    }
  }
  if (changed && !visible) throw new Error("레이어의 모든 픽셀이 사라지는 변형이에요.");
  return false;
}

/** 원본 크기 처리는 한 장씩 끝낸다. 중간 결과는 원고나 실행 취소 기록에 쓰지 않는다. */
export async function renderWarpEdits(
  layers: readonly ImageEl[], geometry: WarpGeometry, signal: AbortSignal,
): Promise<WarpedLayer[]> {
  const limit = studioFreeLayerEditPixelLimit(studioCanvasDecodedPixelLimit());
  const edits: WarpedLayer[] = [];
  for (const original of layers) {
    await yieldStudioMainThread();
    signal.throwIfAborted();
    const { image: input, width, height } = await readImage(original, signal, limit);
    const { canvas, ctx } = surface(width, height);
    try {
      ctx.drawImage(input, 0, 0);
      const source = ctx.getImageData(0, 0, width, height);
      const { image, padding } = warpImagePixels(source, original, geometry, limit);
      if (!pixelsChanged(source, image, padding.left, padding.top)) continue;
      canvas.width = image.width;
      canvas.height = image.height;
      const output = ctx.createImageData(image.width, image.height);
      output.data.set(image.data);
      ctx.putImageData(output, 0, 0);
      const nextSrc = await encodeStudioPixelEditCanvasPng(canvas, { signal });
      signal.throwIfAborted();
      edits.push({ original, nextSrc, natural: { width, height }, padding });
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  return edits;
}
