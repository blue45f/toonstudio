import { resolveStudioDocumentPaperSurface } from "../brush/studio-paper-granulation-runtime";
import { getStudioRebelleEnvironment } from "../brush/studio-rebelle-physics-store";
import { getStudioTactileReliefMode } from "../brush/studio-tactile-physical-relief-runtime";
import { getStudioWasmDrawingToolsTelemetry } from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";

type ReliefRect = Readonly<{ x: number; y: number; width: number; height: number }>;

export function studioLiveReliefPreviewKey(opacity: number, brushId: string): string {
  const { lightAzimuthDeg, lightElevationDeg, metallicPigment } = getStudioRebelleEnvironment();
  const surface = resolveStudioDocumentPaperSurface();
  const wasm = getStudioWasmDrawingToolsTelemetry();
  return JSON.stringify([opacity, brushId, getStudioTactileReliefMode(), surface.kind, surface.seed,
    lightAzimuthDeg, lightElevationDeg, metallicPigment, wasm.enabled, wasm.wasmReady, wasm.resolvedUrl]);
}

export function studioClipReliefPreviewTile(tile: ReliefRect, coverage: ReliefRect): ReliefRect | null {
  const x = Math.max(tile.x, coverage.x), y = Math.max(tile.y, coverage.y);
  const width = Math.min(tile.x + tile.width, coverage.x + coverage.width) - x;
  const height = Math.min(tile.y + tile.height, coverage.y + coverage.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function studioCopyExactReliefPreview(
  destination: CanvasRenderingContext2D, preview: HTMLCanvasElement, crop: ReliefRect,
): void {
  destination.save();
  try {
    destination.setTransform(1, 0, 0, 1, 0, 0);
    destination.globalCompositeOperation = "source-over";
    destination.globalAlpha = 1;
    destination.drawImage(preview, crop.x, crop.y, crop.width, crop.height, crop.x, crop.y, crop.width, crop.height);
  } finally {
    destination.restore();
  }
}

export function recordStudioReliefTiles(tiles: Map<string, ReliefRect>, rect: ReliefRect, maxW: number, maxH: number): void {
  const T = 256, tx0 = Math.floor(rect.x / T), ty0 = Math.floor(rect.y / T);
  const tx1 = Math.floor(Math.max(rect.x, rect.x + rect.width - 1) / T), ty1 = Math.floor(Math.max(rect.y, rect.y + rect.height - 1) / T);
  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      const x = Math.max(0, tx * T), y = Math.max(0, ty * T);
      const w = Math.min(maxW - x, (tx + 1) * T - x), h = Math.min(maxH - y, (ty + 1) * T - y);
      if (w > 0 && h > 0) tiles.set(`${tx}:${ty}`, { x, y, width: w, height: h });
    }
  }
}
