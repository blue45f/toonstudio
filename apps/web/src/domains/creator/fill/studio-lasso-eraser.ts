import type { El, ImageEl } from "../studio-element-model";
import { rasterizeStudioLassoFillMask, type StudioLassoFillPoint } from "../studio-lasso-fill";
import { canvasPointToNormalized } from "../studio-selection-tools";
import { toKonvaSkewAttrs } from "../workspace/skew";
import { flipNormalizedPoint } from "../studio-magic-wand";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { studioLinked3dPassDestructiveEditReason } from "../workspace/linked-3d-raster-edit-policy";
import { studioWorkAssetDestructiveEditReason } from "../project/work-asset-edit-guard";
import type { AdvancedFillImageDataLike } from "./advanced-fill";
import { encodeStudioAdvancedFillPixels } from "./advanced-fill-browser";

type RasterLayer = Extract<El, ImageEl>;
export type StudioLassoEraserScope = "erase-current" | "erase-visible";

export function isStudioLassoErasableRaster(
  element: El, groups: LayerGroup[], locallyHidden: ReadonlySet<string>,
): element is RasterLayer {
  return element.type === "image"
    && element.width > 0 && element.height > 0
    && !element.fillReference && element.layerRole !== "reference" && !element.alphaLocked
    && !element.adjustmentLayer && !element.isAnimatedGif && !element.frames?.length
    && !element.hokusaiLiveReceipt && !element.livingInkReceipt && !element.bg3dLtBundleReference
    && (element.opacity ?? 1) > 0
    && !isEffectivelyHidden(element, groups) && !isEffectivelyLocked(element, groups)
    && !locallyHidden.has(element.id)
    && !studioLinked3dPassDestructiveEditReason(element) && !studioWorkAssetDestructiveEditReason(element);
}

export function lassoPathInRaster(layer: RasterLayer, path: readonly StudioLassoFillPoint[]) {
  const { skewX, skewY } = toKonvaSkewAttrs(layer);
  const determinant = 1 - skewX * skewY;
  if (Math.abs(determinant) < 1e-8) return [];
  const points = path.map(({ x, y }) => {
    const point = canvasPointToNormalized(x, y, layer);
    const unskewed = {
      x: (point.x - skewX * point.y * layer.height / layer.width) / determinant,
      y: (point.y - skewY * point.x * layer.width / layer.height) / determinant,
    };
    return flipNormalizedPoint(unskewed, !!layer.flipped, !!layer.flippedY);
  });
  if (points.every((p) => p.x <= 0) || points.every((p) => p.x >= 1)
    || points.every((p) => p.y <= 0) || points.every((p) => p.y >= 1)) return [];
  return points;
}

/** 입력 버퍼는 디코더가 이번 작업에서 새로 만든 사본이다. */
export function eraseLassoPixels(pixels: AdvancedFillImageDataLike, path: readonly StudioLassoFillPoint[]): boolean {
  const { width, height, data } = pixels;
  const mask = rasterizeStudioLassoFillMask(path.map((p) => ({ x: p.x * width, y: p.y * height })), width, height);
  let changed = false;
  for (let i = 0; i < mask.length; ++i) {
    const alpha = i * 4 + 3;
    if (mask[i] && data[alpha]) {
      data[alpha] = 0;
      changed = true;
    }
  }
  return changed;
}

export async function prepareStudioLassoErasure(input: {
  elements: El[];
  groups: LayerGroup[];
  locallyHidden: ReadonlySet<string>;
  selectedId: string;
  scope: StudioLassoEraserScope;
  path: readonly StudioLassoFillPoint[];
  signal: AbortSignal;
}, editRaster = async (layer: RasterLayer, path: readonly StudioLassoFillPoint[], signal: AbortSignal) => {
  const { loadLassoPixels } = await import("../selection/lasso-fill-browser");
  signal?.throwIfAborted();
  const pixels = await loadLassoPixels(layer.src, undefined, signal);
  return eraseLassoPixels(pixels, path) ? encodeStudioAdvancedFillPixels(pixels, signal) : null;
}): Promise<El[] | null> {
  const replacements = new Map<string, string>();
  for (const el of input.elements) {
    if (input.scope === "erase-current" && el.id !== input.selectedId) continue;
    if (!isStudioLassoErasableRaster(el, input.groups, input.locallyHidden)) continue;
    const points = lassoPathInRaster(el, input.path);
    if (points.length < 3) continue;
    input.signal.throwIfAborted();
    const src = await editRaster(el, points, input.signal);
    if (src !== null) replacements.set(el.id, src);
  }
  input.signal.throwIfAborted();
  if (replacements.size === 0) return null;
  return input.elements.map((el) => {
    const src = replacements.get(el.id);
    return el.type === "image" && src !== undefined ? { ...el, src } : el;
  });
}
