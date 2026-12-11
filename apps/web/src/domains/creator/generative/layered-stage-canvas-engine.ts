import type {
  GenerationQualityTier,
  LayeredDrawingStage,
  LayeredStageCommercialRights,
  LayeredStageGeneratedAsset,
} from "@toonstudio/contracts/layered-stage-pipeline";
import { LAYERED_PSD_LIMITS, type LayeredPsdBlendMode } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";
import type { LayerComfyRecipeMap } from "./layered-stage-comfy-recipe-store";

export interface RegionRectBounds {
  readonly kind: "rect";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface WorkbenchLayerBase {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly stage: LayeredDrawingStage;
  readonly visible: boolean;
  readonly opacity: number;
  readonly blendMode: LayeredPsdBlendMode;
}

export interface WorkbenchRasterLayer extends WorkbenchLayerBase {
  readonly kind: "raster";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly characterId: string | null;
  /** 생성 시 서버가 확정한 값만 저장한다. 수작업·가져온 원고의 권리는 추정하지 않는다. */
  readonly commercialRights: LayeredStageCommercialRights | null;
  readonly sourceAssetId?: string;
}

export interface WorkbenchLayerFolder extends WorkbenchLayerBase {
  readonly kind: "folder";
}

export type WorkbenchLayer = WorkbenchRasterLayer | WorkbenchLayerFolder;

export interface RegisteredCharacterSheetEntry {
  readonly characterId: string;
  readonly name: string;
  readonly brief: string;
  readonly assets: readonly LayeredStageGeneratedAsset[];
  readonly commercialRights: LayeredStageCommercialRights;
  readonly feedbackRevision: number;
}

export interface WorkbenchDocumentState {
  readonly easyComicOrigin?: {
    readonly handoffId: string; readonly projectId: string;
    readonly panelId: string; readonly projectRevision: string;
  };
  readonly documentId: string;
  readonly storageRevision?: string;
  /** 전체 스냅샷에서 함께 보존한 provenance다. 별도 레시피와 충돌하면 자동 덮어쓰지 않는다. */
  readonly layerRecipes?: LayerComfyRecipeMap;
  readonly title: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly activeStage: LayeredDrawingStage;
  readonly activeLayerId: string;
  /** 폴더를 포함한 위→아래 전위 순서. parentId와 함께 원래 계층을 보존한다. */
  readonly layers: readonly WorkbenchLayer[];
  readonly characters: readonly RegisteredCharacterSheetEntry[];
  readonly selectedCharacterId: string | null;
  readonly storedQuality: GenerationQualityTier;
  readonly lastSavedAtIso: string | null;
}

export const STAGE_METADATA: Readonly<Record<LayeredDrawingStage, {
  readonly indexLabel: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly folderNameKo: string;
  readonly defaultBlend: LayeredPsdBlendMode;
}>> = Object.freeze({
  sketch: { indexLabel: "01", labelKo: "스케치", labelEn: "Sketch", folderNameKo: "01 스케치", defaultBlend: "multiply" },
  lineart: { indexLabel: "02", labelKo: "선화", labelEn: "Line art", folderNameKo: "02 선화", defaultBlend: "multiply" },
  coloring: { indexLabel: "03", labelKo: "채색", labelEn: "Color", folderNameKo: "03 채색", defaultBlend: "normal" },
  background: { indexLabel: "04", labelKo: "배경", labelEn: "Background", folderNameKo: "04 배경", defaultBlend: "normal" },
});

export const MOOD_LIGHTING_PALETTES = [
  { id: "sunlit-station", labelKo: "맑은 낮 · 따뜻한 빛", labelEn: "Clear daylight · warm light" },
  { id: "moonlit-rooftop", labelKo: "달빛 · 차가운 밤", labelEn: "Moonlight · cool night" },
  { id: "neon-street", labelKo: "네온 거리 · 강한 대비", labelEn: "Neon street · high contrast" },
] as const;
export type MoodLightingId = (typeof MOOD_LIGHTING_PALETTES)[number]["id"];

export const MAX_WORKBENCH_PIXELS = LAYERED_PSD_LIMITS.maxCanvasPixels;
export const MAX_WORKBENCH_LAYER_PIXELS = LAYERED_PSD_LIMITS.maxRasterPixels;
export const MAX_WORKBENCH_NODES = LAYERED_PSD_LIMITS.maxNodes;

export function validateWorkbenchDimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 1 || height < 1 || width > 16_384 || height > 16_384
    || width * height > MAX_WORKBENCH_PIXELS) {
    throw new Error("작업대는 한 변 16,384px, 전체 16,777,216픽셀 이내의 원고를 지원해요.");
  }
}

export function validateWorkbenchLayers(layers: readonly WorkbenchLayer[]): void {
  if (layers.length === 0 || layers.length > MAX_WORKBENCH_NODES) {
    throw new Error("작업대 레이어·폴더는 1~512개여야 해요.");
  }
  let pixels = 0;
  const seen = new Map<string, WorkbenchLayer>();
  const stack: string[] = [];
  for (const layer of layers) {
    if (seen.has(layer.id) || layer.id.length === 0 || layer.id.length > 200) {
      throw new Error("레이어 식별자가 비어 있거나 중복되었어요.");
    }
    if (layer.name.length > LAYERED_PSD_LIMITS.maxNameCodeUnits || layer.name.includes("\0")) throw new Error("레이어 이름이 너무 길거나 올바르지 않아요.");
    if (!Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1) {
      throw new Error("레이어 불투명도가 올바르지 않아요.");
    }
    if (layer.parentId === null) stack.length = 0;
    else {
      while (stack.length > 0 && stack.at(-1) !== layer.parentId) stack.pop();
      if (stack.at(-1) !== layer.parentId || seen.get(layer.parentId)?.kind !== "folder") {
        throw new Error("레이어 폴더 순서 또는 부모 관계가 올바르지 않아요.");
      }
    }
    if (layer.kind === "folder") {
      stack.push(layer.id);
      if (stack.length > 32) throw new Error("폴더 깊이는 32단계까지 지원해요.");
    } else {
      validateWorkbenchDimensions(layer.width, layer.height);
      if (!Number.isSafeInteger(layer.x) || !Number.isSafeInteger(layer.y)
        || Math.abs(layer.x) > 300_000 || Math.abs(layer.y) > 300_000
        || layer.rgba.byteLength !== layer.width * layer.height * 4) {
        throw new Error("레이어의 픽셀 크기 또는 위치가 올바르지 않아요.");
      }
      pixels += layer.width * layer.height;
      if (pixels > MAX_WORKBENCH_LAYER_PIXELS) {
        throw new Error("편집 중인 전체 레이어의 픽셀 수가 안전 한도를 넘었어요.");
      }
    }
    seen.set(layer.id, layer);
  }
}

export function createInitialWorkbenchState(width = 512, height = 512): WorkbenchDocumentState {
  validateWorkbenchDimensions(width, height);
  if (width * height * 4 > MAX_WORKBENCH_LAYER_PIXELS) throw new Error("초기 4개 레이어의 전체 픽셀 한도를 넘었어요.");
  const order: readonly LayeredDrawingStage[] = ["lineart", "sketch", "coloring", "background"];
  const layers: WorkbenchRasterLayer[] = order.map((stage) => ({
    kind: "raster", id: "layer-" + stage, parentId: null,
    name: STAGE_METADATA[stage].labelKo, stage, visible: true, opacity: 1,
    blendMode: STAGE_METADATA[stage].defaultBlend,
    x: 0, y: 0, width, height, rgba: new Uint8Array(width * height * 4),
    characterId: null, commercialRights: null,
  }));
  return {
    documentId: "local-layered-document",
    title: "새 원고", canvasWidth: width, canvasHeight: height,
    activeStage: "sketch", activeLayerId: "layer-sketch", layers,
    characters: [], selectedCharacterId: null, storedQuality: "high", lastSavedAtIso: null,
  };
}

export function clampRegion(rect: RegionRectBounds, width: number, height: number): RegionRectBounds {
  const finite = (value: number, fallback: number) => Number.isFinite(value) ? Math.trunc(value) : fallback;
  const x = Math.min(width - 1, Math.max(0, finite(rect.x, 0)));
  const y = Math.min(height - 1, Math.max(0, finite(rect.y, 0)));
  return {
    kind: "rect", x, y,
    width: Math.min(width - x, Math.max(1, finite(rect.width, 1))),
    height: Math.min(height - y, Math.max(1, finite(rect.height, 1))),
  };
}

export function paintStrokeOnLayer(
  layer: WorkbenchRasterLayer,
  points: readonly { readonly x: number; readonly y: number; readonly widthPx: number }[],
  options: {
    readonly tool: "ink-pen" | "eraser";
    readonly colorHex: string;
    readonly opacityPercent: number;
  },
): WorkbenchRasterLayer {
  const opacity = Number.isFinite(options.opacityPercent)
    ? Math.min(1, Math.max(0, options.opacityPercent / 100)) : 1;
  if (points.length === 0 || opacity === 0) return layer;
  validateWorkbenchDimensions(layer.width, layer.height);
  if (layer.rgba.byteLength !== layer.width * layer.height * 4) throw new Error("레이어 픽셀 크기가 올바르지 않아요.");
  const hex = /^#[0-9a-f]{6}$/iu.test(options.colorHex) ? options.colorHex.slice(1) : "232128";
  const color = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  const clean = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)
    && Number.isFinite(point.widthPx) && point.widthPx > 0).slice(-10_000);
  if (clean.length === 0) return layer;
  // 한 번의 획에서 겹친 브러시 자국은 최대 피복률을 사용해 설정한 불투명도를 보존한다.
  const coverage = new Uint8Array(layer.width * layer.height);
  let left = layer.width, right = -1, top = layer.height, bottom = -1;
  let work = 0;
  const stamp = (cx: number, cy: number, radius: number) => {
    const r = Math.min(128, Math.max(0.5, radius));
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(layer.width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(layer.height - 1, Math.ceil(cy + r));
    if (x1 < x0 || y1 < y0) return;
    work += (x1 - x0 + 1) * (y1 - y0 + 1);
    if (work > 64 * 1024 * 1024) throw new Error("한 번의 획이 너무 길어요. 나누어 그려 주세요.");
    left = Math.min(left, x0); right = Math.max(right, x1);
    top = Math.min(top, y0); bottom = Math.max(bottom, y1);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const amount = Math.round(Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy))) * 255);
        const offset = y * layer.width + x;
        coverage[offset] = Math.max(coverage[offset] ?? 0, amount);
      }
    }
  };
  for (const [index, current] of clean.entries()) {
    const previous = clean[index - 1];
    if (!previous) { stamp(current.x - layer.x, current.y - layer.y, current.widthPx * 0.5); continue; }
    const distance = Math.hypot(current.x - previous.x, current.y - previous.y);
    const steps = Math.min(32_768, Math.max(1, Math.ceil(distance / Math.max(0.75,
      Math.min(current.widthPx, previous.widthPx) * 0.25))));
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      stamp(previous.x + (current.x - previous.x) * t - layer.x,
        previous.y + (current.y - previous.y) * t - layer.y,
        (previous.widthPx + (current.widthPx - previous.widthPx) * t) * 0.5);
    }
  }
  if (right < left || bottom < top) return layer;
  const next = layer.rgba.slice();
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const pixel = y * layer.width + x;
      const alpha = opacity * (coverage[pixel] ?? 0) / 255;
      if (alpha === 0) continue;
      const offset = pixel * 4;
      const oldAlpha = (next[offset + 3] ?? 0) / 255;
      if (options.tool === "eraser") { next[offset + 3] = Math.round(oldAlpha * (1 - alpha) * 255); continue; }
      const outAlpha = alpha + oldAlpha * (1 - alpha);
      for (let channel = 0; channel < 3; channel += 1) {
        next[offset + channel] = Math.round(((color[channel] ?? 0) * alpha
          + (next[offset + channel] ?? 0) * oldAlpha * (1 - alpha)) / outAlpha);
      }
      next[offset + 3] = Math.round(outAlpha * 255);
    }
  }
  return { ...layer, rgba: next };
}
