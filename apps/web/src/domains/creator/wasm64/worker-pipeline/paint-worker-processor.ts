/**
 * Paint Worker Processor: executes brush dab rasterization, bounded scanline flood fill,
 * separable blur filter, and dirty-tile compositing off the main thread.
 */

import {
  DirtyFrameClock,
  compositeDirtyTilesIntegerCpu,
  type DirtyTileCompositorBackend,
  type DirtyTileRect,
} from "./dirty-tile-compositor";
import {
  SabCommandRing,
  SabRingOp,
  SabRingStatus,
  unpackStrokeSample,
  type StrokeSampleRecord,
} from "./sab-command-ring";

export interface BrushStampParams {
  readonly cx: number;
  readonly cy: number;
  readonly radiusPx: number;
  readonly colorRgba: number;
  readonly hardness: number;
}

export interface FloodFillParams {
  readonly seedX: number;
  readonly seedY: number;
  readonly fillColorRgba: number;
  readonly tolerance: number;
}

export function stampBrushDabRgba(
  targetRgba: Uint8Array,
  width: number,
  height: number,
  stamp: BrushStampParams,
): DirtyTileRect {
  const radius = Math.max(0.5, Math.min(256, stamp.radiusPx));
  const hardness = Math.max(0, Math.min(1, stamp.hardness));
  const minX = Math.max(0, Math.floor(stamp.cx - radius - 1));
  const minY = Math.max(0, Math.floor(stamp.cy - radius - 1));
  const maxX = Math.min(width - 1, Math.ceil(stamp.cx + radius + 1));
  const maxY = Math.min(height - 1, Math.ceil(stamp.cy + radius + 1));

  const sr = stamp.colorRgba & 0xff;
  const sg = (stamp.colorRgba >>> 8) & 0xff;
  const sb = (stamp.colorRgba >>> 16) & 0xff;
  const saBase = (stamp.colorRgba >>> 24) & 0xff;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dist = Math.hypot(x - stamp.cx, y - stamp.cy);
      if (dist > radius) continue;
      const falloff = dist <= radius * hardness
        ? 1
        : Math.max(0, 1 - (dist - radius * hardness) / Math.max(0.001, radius * (1 - hardness)));
      const sa = Math.round(saBase * falloff);
      if (sa <= 0) continue;
      const off = (y * width + x) * 4;
      const inv = 255 - sa;
      targetRgba[off] = ((sr * sa + (targetRgba[off] ?? 0) * inv + 127) / 255) | 0;
      targetRgba[off + 1] = ((sg * sa + (targetRgba[off + 1] ?? 0) * inv + 127) / 255) | 0;
      targetRgba[off + 2] = ((sb * sa + (targetRgba[off + 2] ?? 0) * inv + 127) / 255) | 0;
      targetRgba[off + 3] = Math.min(255, sa + ((((targetRgba[off + 3] ?? 0) * inv + 127) / 255) | 0));
    }
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX + 1),
    height: Math.max(0, maxY - minY + 1),
  };
}

export function scanlineFloodFillRgba(
  targetRgba: Uint8Array,
  width: number,
  height: number,
  params: FloodFillParams,
  observer?: { readonly onPush?: (x: number, y: number) => void },
): { readonly filledPixels: number; readonly dirtyRect: DirtyTileRect } {
  const sx = Math.floor(params.seedX);
  const sy = Math.floor(params.seedY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) {
    return { filledPixels: 0, dirtyRect: { x: 0, y: 0, width: 0, height: 0 } };
  }
  const seedOff = (sy * width + sx) * 4;
  const seedR = targetRgba[seedOff] ?? 0;
  const seedG = targetRgba[seedOff + 1] ?? 0;
  const seedB = targetRgba[seedOff + 2] ?? 0;
  const seedA = targetRgba[seedOff + 3] ?? 0;

  const fr = params.fillColorRgba & 0xff;
  const fg = (params.fillColorRgba >>> 8) & 0xff;
  const fb = (params.fillColorRgba >>> 16) & 0xff;
  const fa = (params.fillColorRgba >>> 24) & 0xff;
  if (seedR === fr && seedG === fg && seedB === fb && seedA === fa) {
    return { filledPixels: 0, dirtyRect: { x: sx, y: sy, width: 0, height: 0 } };
  }

  const tol = Math.max(0, Math.min(255, params.tolerance));
  const visited = new Uint8Array(width * height);
  const stack: number[] = [sx, sy];
  let filled = 0;
  let minX = sx;
  let minY = sy;
  let maxX = sx;
  let maxY = sy;

  const matchesSeed = (pxIdx: number): boolean => {
    const off = pxIdx * 4;
    return (
      Math.abs((targetRgba[off] ?? 0) - seedR) <= tol
      && Math.abs((targetRgba[off + 1] ?? 0) - seedG) <= tol
      && Math.abs((targetRgba[off + 2] ?? 0) - seedB) <= tol
      && Math.abs((targetRgba[off + 3] ?? 0) - seedA) <= tol
    );
  };

  const tryPush = (nx: number, ny: number): void => {
    const nIdx = ny * width + nx;
    if (visited[nIdx] || !matchesSeed(nIdx)) return;
    visited[nIdx] = 1;
    observer?.onPush?.(nx, ny);
    stack.push(nx, ny);
  };

  visited[sy * width + sx] = 1;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const idx = y * width + x;
    if (!matchesSeed(idx)) continue;

    const off = idx * 4;
    targetRgba[off] = fr;
    targetRgba[off + 1] = fg;
    targetRgba[off + 2] = fb;
    targetRgba[off + 3] = fa;
    filled += 1;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;

    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < width) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < height) tryPush(x, y + 1);
  }

  return {
    filledPixels: filled,
    dirtyRect: { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
  };
}

export class PaintWorkerSession {
  public width: number;
  public height: number;
  public surfaceRgba: Uint8Array;
  public readonly frameClock = new DirtyFrameClock();
  private compositor: DirtyTileCompositorBackend | null = null;
  private offscreen: OffscreenCanvas | null = null;
  private ctx2d: OffscreenCanvasRenderingContext2D | null = null;
  private sabRing: SabCommandRing | null = null;

  public constructor(width = 512, height = 512) {
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.surfaceRgba = new Uint8Array(this.width * this.height * 4);
  }

  public bindOffscreenCanvas(canvas: OffscreenCanvas, compositor?: DirtyTileCompositorBackend): void {
    this.offscreen = canvas;
    this.width = Math.max(1, canvas.width | 0);
    this.height = Math.max(1, canvas.height | 0);
    this.surfaceRgba = new Uint8Array(this.width * this.height * 4);
    this.compositor = compositor ?? this.compositor;
    this.ctx2d = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | null;
  }

  public attachSabRing(buffer: SharedArrayBuffer): void {
    this.sabRing = SabCommandRing.attach(buffer);
  }

  public drainSabCommands(maxCommands = 128): { readonly processed: number; readonly samples: StrokeSampleRecord[] } {
    if (!this.sabRing) return { processed: 0, samples: [] };
    const samples: StrokeSampleRecord[] = [];
    let processed = 0;
    while (processed < maxCommands) {
      const next = this.sabRing.popCommand();
      if (next.status !== SabRingStatus.Ok || !next.command) break;
      processed += 1;
      if (next.command.op === SabRingOp.StrokeDab) {
        const sample = unpackStrokeSample(next.command.bodyBytes);
        samples.push(sample);
        const radius = Math.max(1, Math.min(64, (sample.pressure || 0.4) * 18));
        const dirty = stampBrushDabRgba(this.surfaceRgba, this.width, this.height, {
          cx: sample.x,
          cy: sample.y,
          radiusPx: radius,
          colorRgba: sample.colorRgba || 0xff1e293b,
          hardness: 0.85,
        });
        this.frameClock.enqueueDirtyRect(dirty);
      }
    }
    this.flushOffscreenPresentation();
    return { processed, samples };
  }

  public async compositeLayer(
    layerRgba: Uint8Array,
    dirtyTiles: readonly DirtyTileRect[],
    opacityU8 = 255,
  ): Promise<number> {
    if (this.compositor) {
      const count = await this.compositor.compositeDirtyTiles({
        dstRgba: this.surfaceRgba,
        srcRgba: layerRgba,
        width: this.width,
        height: this.height,
        dirtyTiles,
        opacityU8,
      });
      this.flushOffscreenPresentation();
      return count;
    }
    const count = compositeDirtyTilesIntegerCpu({
      dstRgba: this.surfaceRgba,
      srcRgba: layerRgba,
      width: this.width,
      height: this.height,
      dirtyTiles,
      opacityU8,
    });
    this.flushOffscreenPresentation();
    return count;
  }

  public flushOffscreenPresentation(): boolean {
    if (!this.ctx2d || !this.offscreen) return false;
    const clamped = new Uint8ClampedArray(this.surfaceRgba.buffer, this.surfaceRgba.byteOffset, this.surfaceRgba.byteLength);
    const imgData = new ImageData(clamped as unknown as Uint8ClampedArray<ArrayBuffer>, this.width, this.height);
    this.ctx2d.putImageData(imgData, 0, 0);
    return true;
  }
}
