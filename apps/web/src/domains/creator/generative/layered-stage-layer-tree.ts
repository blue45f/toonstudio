import type { LayeredPsdNodeInput } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import {
  validateWorkbenchDimensions,
  validateWorkbenchLayers,
  type WorkbenchLayer,
  type WorkbenchRasterLayer,
} from "./layered-stage-canvas-engine";

export function workbenchLayersToPsdNodes(layers: readonly WorkbenchLayer[]): LayeredPsdNodeInput[] {
  validateWorkbenchLayers(layers);
  const byParent = new Map<string | null, WorkbenchLayer[]>();
  for (const layer of layers) {
    const children = byParent.get(layer.parentId) ?? [];
    children.push(layer);
    byParent.set(layer.parentId, children);
  }
  const childrenOf = (parentId: string | null): LayeredPsdNodeInput[] =>
    (byParent.get(parentId) ?? []).map((layer): LayeredPsdNodeInput => {
      const common = {
        id: layer.id, name: layer.name, visible: layer.visible,
        opacity: layer.opacity, blendMode: layer.blendMode,
      };
      return layer.kind === "folder"
        ? { ...common, kind: "folder", children: childrenOf(layer.id) }
        : { ...common, kind: "raster", x: layer.x, y: layer.y,
            width: layer.width, height: layer.height, rgba: layer.rgba };
    });
  return childrenOf(null);
}

export function layerDepth(layer: WorkbenchLayer, layers: readonly WorkbenchLayer[]): number {
  const parents = new Map(layers.map((item) => [item.id, item]));
  let parentId = layer.parentId;
  let depth = 0;
  while (parentId !== null && depth <= 32) {
    depth += 1;
    parentId = parents.get(parentId)?.parentId ?? null;
  }
  return depth;
}

export function isLayerVisible(layer: WorkbenchLayer, layers: readonly WorkbenchLayer[]): boolean {
  const parents = new Map(layers.map((item) => [item.id, item]));
  let current: WorkbenchLayer | undefined = layer;
  for (let depth = 0; current && depth <= 32; depth += 1) {
    if (!current.visible || current.opacity === 0) return false;
    current = current.parentId === null ? undefined : parents.get(current.parentId);
  }
  return true;
}

function subtreeEnd(layers: readonly WorkbenchLayer[], index: number): number {
  const root = layers[index];
  if (!root || root.kind !== "folder") return index + 1;
  const descendants = new Set([root.id]);
  let end = index + 1;
  while (end < layers.length) {
    const item = layers[end];
    if (!item || item.parentId === null || !descendants.has(item.parentId)) break;
    descendants.add(item.id);
    end += 1;
  }
  return end;
}

export function canMoveWorkbenchLayer(
  layers: readonly WorkbenchLayer[],
  index: number,
  delta: -1 | 1,
): boolean {
  const layer = layers[index];
  if (!layer) return false;
  const siblings = layers.filter((item) => item.parentId === layer.parentId);
  const siblingIndex = siblings.findIndex((item) => item.id === layer.id);
  return siblings[siblingIndex + delta] !== undefined;
}

/** 폴더 전체를 하나의 형제 단위로 이동해 부모 상태나 자식 순서를 잃지 않는다. */
export function moveWorkbenchLayer(
  layers: readonly WorkbenchLayer[],
  index: number,
  delta: -1 | 1,
): readonly WorkbenchLayer[] {
  const layer = layers[index];
  if (!layer || !canMoveWorkbenchLayer(layers, index, delta)) return layers;
  const siblings = layers.filter((item) => item.parentId === layer.parentId);
  const neighbor = siblings[siblings.findIndex((item) => item.id === layer.id) + delta];
  if (!neighbor) return layers;
  const otherIndex = layers.findIndex((item) => item.id === neighbor.id);
  const first = Math.min(index, otherIndex);
  const second = Math.max(index, otherIndex);
  const firstEnd = subtreeEnd(layers, first);
  const secondEnd = subtreeEnd(layers, second);
  const result = [
    ...layers.slice(0, first),
    ...layers.slice(second, secondEnd),
    ...layers.slice(firstEnd, second),
    ...layers.slice(first, firstEnd),
    ...layers.slice(secondEnd),
  ];
  validateWorkbenchLayers(result);
  return result;
}

export function insertGeneratedStageLayers(
  layers: readonly WorkbenchLayer[],
  generated: readonly WorkbenchRasterLayer[],
): readonly WorkbenchLayer[] {
  const result = [...layers];
  for (const layer of generated) {
    if (result.some((existing) => existing.kind === "raster"
      && existing.sourceAssetId === layer.sourceAssetId && layer.sourceAssetId !== undefined)) continue;
    const root = { ...layer, parentId: null };
    let index = 0;
    if (layer.stage === "background") {
      index = result.findIndex((item) => item.parentId === null && item.stage === "background");
      if (index < 0) index = result.length;
    } else if (layer.stage === "coloring") {
      index = result.findIndex((item) => item.parentId === null
        && (item.stage === "coloring" || item.stage === "background"));
      if (index < 0) index = result.length;
    } else if (layer.stage === "sketch") {
      index = result.findIndex((item) => item.parentId === null
        && (item.stage === "sketch" || item.stage === "coloring" || item.stage === "background"));
      if (index < 0) index = result.length;
    }
    result.splice(index, 0, root);
  }
  validateWorkbenchLayers(result);
  return result;
}

/** 가져온 작은 래스터도 새 획이 닿는 부분만 확장하며 기존 픽셀은 그대로 옮긴다. */
export function expandLayerForStroke(
  layer: WorkbenchRasterLayer,
  points: readonly { readonly x: number; readonly y: number; readonly widthPx: number }[],
  canvasWidth: number,
  canvasHeight: number,
): WorkbenchRasterLayer {
  if (points.length === 0) return layer;
  let left = layer.x;
  let top = layer.y;
  let right = layer.x + layer.width;
  let bottom = layer.y + layer.height;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.widthPx)) continue;
    const radius = Math.min(128, Math.max(1, point.widthPx / 2));
    left = Math.min(left, Math.max(0, Math.floor(point.x - radius)));
    top = Math.min(top, Math.max(0, Math.floor(point.y - radius)));
    right = Math.max(right, Math.min(canvasWidth, Math.ceil(point.x + radius + 1)));
    bottom = Math.max(bottom, Math.min(canvasHeight, Math.ceil(point.y + radius + 1)));
  }
  if (left === layer.x && top === layer.y && right === layer.x + layer.width
    && bottom === layer.y + layer.height) return layer;
  const width = right - left;
  const height = bottom - top;
  validateWorkbenchDimensions(width, height);
  const rgba = new Uint8Array(width * height * 4);
  for (let row = 0; row < layer.height; row += 1) {
    rgba.set(layer.rgba.subarray(row * layer.width * 4, (row + 1) * layer.width * 4),
      ((row + layer.y - top) * width + layer.x - left) * 4);
  }
  return { ...layer, x: left, y: top, width, height, rgba };
}
