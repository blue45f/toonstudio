import { CANVAS_W } from "../studio-assets";
import type { DrawEl, ImageEl } from "../studio-element-model";
import { loadStudioHistogramImageData } from "../workspace/histogram";
import { loadStudioBrushLibrarySqliteRepository } from "../project/page-editor-runtime-loaders";
import { selectionToMask } from "../workspace/quick-mask";
import { isSelectionUsable, type PixelSelection } from "../studio-selection-tools";
import { createBrush, DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioSavedBrush } from "./studio-brush-library";
import { normalizeStudioBrushDynamicsSettings } from "./studio-brush-dynamics-normalize";
import { encodeStudioBrushTipAlphaMapBase64, STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE } from "./studio-brush-tip-stamp";
import { registerCustomPatternTipFromPixels, type CustomPatternSourcePixels, type CustomPatternTipMode } from "./studio-custom-pattern-tip-registrar";

/** 등록기는 직사각 리본을 만들고 획 엔진은 정사각 R8을 읽는다. 여백까지 포함해 종횡비와 반복 간격을 보존한다. */
export function createStudioSelectionBrush(source: CustomPatternSourcePixels, name: string, mode: CustomPatternTipMode, color: string): StudioSavedBrush {
  const size = STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE;
  let useSourceAlpha = false;
  for (let i = 3; i < source.rgba.length; i += 4) {
    if (source.rgba[i] !== 255) { useSourceAlpha = true; break; }
  }
  const tip = registerCustomPatternTipFromPixels(source, { name, mode, targetSize: size, useSourceAlpha });
  let alphaMapBase64 = tip.alphaMapBase64;
  const longest = Math.max(tip.width, tip.height);
  const drawW = Math.max(1, Math.round(size * tip.width / longest));
  const drawH = Math.max(1, Math.round(size * tip.height / longest));
  if (tip.width !== size || tip.height !== size) {
    // 등록기 맵은 256×64까지 허용한다. 실행용 디코더의 64² 제한은 정사각으로 축소한 뒤 적용한다.
    const input = atob(tip.alphaMapBase64);
    const square = new Uint8Array(size * size);
    const left = Math.floor((size - drawW) / 2);
    const top = Math.floor((size - drawH) / 2);
    for (let y = 0; y < drawH; y++) {
      const sy = Math.floor((y + 0.5) * tip.height / drawH);
      for (let x = 0; x < drawW; x++) {
        const sx = Math.floor((x + 0.5) * tip.width / drawW);
        square[(top + y) * size + left + x] = input.charCodeAt(sy * tip.width + sx);
      }
    }
    alphaMapBase64 = encodeStudioBrushTipAlphaMapBase64(square);
  }
  return createBrush(tip.name, {
    ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
    brushId: "ink-particle",
    color,
    strokeWidth: 32,
    sourcePresetName: tip.name,
    brushDynamics: normalizeStudioBrushDynamicsSettings({
      tip: { shape: "round", softness: 0, alphaMapBase64, alphaMapSize: size },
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
