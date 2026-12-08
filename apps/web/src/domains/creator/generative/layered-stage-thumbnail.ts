import type { WorkbenchRasterLayer } from "./layered-stage-canvas-engine";

export function sampleLayerThumbnail(layer: WorkbenchRasterLayer, maxSide = 48) {
  const scale = Math.min(1, maxSide / Math.max(layer.width, layer.height));
  const width = Math.max(1, Math.round(layer.width * scale));
  const height = Math.max(1, Math.round(layer.height * scale));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(layer.width - 1, Math.floor((x + 0.5) * layer.width / width));
      const sourceY = Math.min(layer.height - 1, Math.floor((y + 0.5) * layer.height / height));
      const offset = (sourceY * layer.width + sourceX) * 4;
      rgba.set(layer.rgba.subarray(offset, offset + 4), (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

