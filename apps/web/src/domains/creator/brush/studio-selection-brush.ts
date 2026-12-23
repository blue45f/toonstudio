import { CANVAS_W } from "../studio-assets";
import type { DrawEl, ImageEl } from "../studio-element-model";
import { loadStudioHistogramImageData } from "../workspace/histogram";
import { loadStudioBrushLibrarySqliteRepository } from "../project/page-editor-runtime-loaders";
import { selectionToMask } from "../workspace/quick-mask";
import { isSelectionUsable, type PixelSelection } from "../studio-selection-tools";
import { createBrush, DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioSavedBrush } from "./studio-brush-library";
import { normalizeStudioBrushDynamicsSettings } from "./studio-brush-dynamics-normalize";
import { resampleStudioAbrR8Alpha } from "./studio-brush-pack-abr-helpers";
import { encodeStudioBrushTip } from "./studio-brush-tip-picture-encoder";
import { computeSelectionContentBounds, registerCustomPatternTipFromPixels, type CustomPatternSourcePixels, type CustomPatternTipMode } from "./studio-custom-pattern-tip-registrar";

/** 등록기가 받는 칸 수 가운데 `length`를 담는 가장 작은 값. 작은 선택을 늘려 흐리게 만들지 않는다. */
function cellsFor(length: number): 64 | 128 | 256 {
  return length <= 64 ? 64 : length <= 128 ? 128 : 256;
}

/** 등록기는 직사각 리본을 만들고 획 엔진은 정사각 R8을 읽는다. 여백까지 포함해 종횡비와 반복 간격을 보존한다. */
export function createStudioSelectionBrush(source: CustomPatternSourcePixels, name: string, mode: CustomPatternTipMode, color: string): StudioSavedBrush {
  let useSourceAlpha = false;
  for (let i = 3; i < source.rgba.length; i += 4) {
    if (source.rgba[i] !== 255) { useSourceAlpha = true; break; }
  }
  const { width, height } = computeSelectionContentBounds(source) ?? { width: 1, height: 1 };
  const size = cellsFor(Math.max(width, height)), ribbon = mode === "ribbon";
  // 도장은 등록기가 정사각 가운데에 놓는다. 리본은 등록기의 비율 한도(0.5~4)와 상관없이 선택의 비율로 되돌린다.
  const drawW = ribbon ? Math.max(1, Math.round(size * Math.min(1, width / height))) : size;
  const drawH = ribbon ? Math.max(1, Math.round(size * Math.min(1, height / width))) : size;
  const tip = registerCustomPatternTipFromPixels(source, {
    name, mode, targetSize: ribbon ? cellsFor(drawH) : size, useSourceAlpha, ribbonSeamlessOverlapPx: 6 * size / 64,
  });
  const cells = Uint8Array.from(atob(tip.alphaMapBase64), (cell) => cell.charCodeAt(0));
  const drawn = resampleStudioAbrR8Alpha(cells, tip.width, tip.height, drawW, drawH), square = new Uint8Array(size * size);
  const left = Math.floor((size - drawW) / 2), top = Math.floor((size - drawH) / 2);
  for (let y = 0; y < drawH; y++) square.set(drawn.subarray(y * drawW, (y + 1) * drawW), (top + y) * size + left);
  return createBrush(tip.name, {
    ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
    brushId: "ink-particle",
    color,
    strokeWidth: 32,
    sourcePresetName: tip.name,
    brushDynamics: normalizeStudioBrushDynamicsSettings({
      tip: { shape: "round", softness: 0, ...encodeStudioBrushTip(square, size) },
      width: { base: 32, mappings: [] },
      spacingRatio: mode === "ribbon" ? drawW / size : 1,
      angle: mode === "stamp" ? { base: 0, mappings: [] } : undefined,
    }),
  });
}

export interface StudioPatternSelectionRequest {
  element: DrawEl | ImageEl;
  readableSrc: string | null;
  selection: PixelSelection | null;
  canvasHeight: number;
}

export async function readStudioPatternSelection(request: StudioPatternSelectionRequest, signal: AbortSignal): Promise<CustomPatternSourcePixels> {
  const { element, readableSrc, selection, canvasHeight } = request;
  let src = readableSrc;
  if (element.type === "draw") {
    const { renderStudioVectorReference } = await import("../drawing/vector-fill-reference");
    const rendered = await renderStudioVectorReference({
      width: CANVAS_W, height: canvasHeight, elements: [{ ...element, noClip: true }], transparentBg: true,
    }, { signal });
    src = rendered.dataUrl;
  }
  if (!src) throw new Error("선택한 그림의 픽셀을 읽을 수 없어요.");
  const { data, width, height } = await loadStudioHistogramImageData(src, { signal, maxDimension: 2048 });
  if (element.type !== "image") return { width, height, rgba: data };
  const mask = isSelectionUsable(selection)
    ? selectionToMask(selection, width, height, { featherScale: width / Math.max(1, element.width) })
    : undefined;
  let rgba = data;
  if (element.flipped || element.flippedY) {
    rgba = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y++) {
      const sy = element.flippedY ? height - 1 - y : y;
      for (let x = 0; x < width; x++) {
        const sx = element.flipped ? width - 1 - x : x;
        const offset = (sy * width + sx) * 4;
        rgba.set(data.subarray(offset, offset + 4), (y * width + x) * 4);
      }
    }
  }
  return { width, height, rgba, selectionMask: mask ? new Uint8Array(mask.buffer, mask.byteOffset, mask.byteLength) : undefined };
}

export async function saveStudioPatternSelectionBrush(brush: StudioSavedBrush, signal: AbortSignal) {
  const { openProductBrushLibraryRepository, notifyStudioBrushLibraryChanged } = await loadStudioBrushLibrarySqliteRepository();
  const product = await openProductBrushLibraryRepository();
  signal.throwIfAborted();
  const stored = await product.repository.put(brush);
  notifyStudioBrushLibraryChanged();
  return { stored, authority: product.authority };
}
