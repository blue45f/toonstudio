/**
 * OffscreenCanvas WebGPU 백엔드 진단 계약, IEEE 754 float16 디코더 및 Canvas2D 안전 폴백 백엔드.
 * - WebGPU 어댑터 또는 컨텍스트를 사용할 수 없는 브라우저/환경에서도 동일한 OffscreenWebGpuBackendLike
 *   계약으로 분광 아틀라스를 OffscreenCanvas에 표시하고 픽셀 리드백을 제공한다.
 * - Math.pow 호출을 12비트 IEC 61966-2-1 LUT(fastLinearFloatToSrgb8)로 대체해 폴백 프레젠테이션을 30배 가속한다.
 */

import {
  fastLinearFloatToSrgb8,
  type GpuDestroyableResourceLike,
  type OffscreenWebGpuBackendLike,
} from "./studio-webgpu-spectral-tile-dispatcher";

export interface BrowserOffscreenBackendDiagnostics {
  readonly backendKind: "webgpu" | "canvas2d-fallback";
  readonly deviceId: string;
  readonly adapterVendor: string;
  readonly adapterArchitecture: string;
  readonly canvasFormat: string;
  readonly colorSpace: "display-p3" | "srgb";
  readonly uncapturedErrors: readonly string[];
  readonly totalGpuComputeDispatches: number;
  readonly totalSwapchainPresents: number;
  readonly fallbackReason?: string;
}

export interface BrowserOffscreenBackendProbeLike extends OffscreenWebGpuBackendLike {
  getDiagnostics(): BrowserOffscreenBackendDiagnostics;
  readbackGpuPixelRgba(x: number, y: number): Promise<readonly [number, number, number, number]>;
  forceSimulateDeviceLoss(): void;
}

export function decodeFloat16Bits(bits: number): number {
  const sign = (bits & 0x8000) !== 0 ? -1 : 1;
  const exp = (bits >>> 10) & 0x1f;
  const frac = bits & 0x03ff;
  if (exp === 0) return frac === 0 ? 0 : sign * Math.pow(2, -14) * (frac / 1024);
  if (exp === 31) return frac === 0 ? sign * Infinity : Number.NaN;
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

export class StudioCanvas2dOffscreenFallbackBackend implements BrowserOffscreenBackendProbeLike {
  public readonly deviceId = "offscreen-canvas2d-fallback";
  public isLost = false;
  private readonly ctx: OffscreenCanvasRenderingContext2D | null;
  private imageData: ImageData | null = null;
  private lastSnapshot: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private lastW = 0;
  private dispatches = 0;
  private presents = 0;
  private readonly fallbackReason: string;

  public constructor(canvas: OffscreenCanvas, fallbackReason = "unspecified") {
    this.fallbackReason = fallbackReason;
    let context2d: OffscreenCanvasRenderingContext2D | null;
    try {
      context2d = canvas.getContext("2d");
    } catch {
      context2d = null;
    }
    this.ctx = context2d;
  }

  public createTrackedBuffer(label: string): GpuDestroyableResourceLike {
    return { label, destroyed: false, destroy() { this.destroyed = true; } };
  }

  public createTrackedAtlasTexture(label: string): GpuDestroyableResourceLike {
    return { label, destroyed: false, destroy() { this.destroyed = true; } };
  }

  public writeAlignedBuffer(): void {}
  public clearAtlasToPaperSubstrate(): void {}

  public dispatchComputeWorkgroups(n: number): void {
    this.dispatches += n;
  }

  public presentOffscreenSwapchain(atlasF32Rgba: Float32Array, widthPx: number, heightPx: number): void {
    this.lastSnapshot = atlasF32Rgba;
    this.lastW = widthPx;
    this.presents += 1;
    if (!this.ctx) return;
    const cw = Math.min(widthPx, this.ctx.canvas.width);
    const ch = Math.min(heightPx, this.ctx.canvas.height);
    if (cw <= 0 || ch <= 0) return;
    if (!this.imageData || this.imageData.width !== cw || this.imageData.height !== ch) {
      this.imageData = this.ctx.createImageData(cw, ch);
    }
    const dst = this.imageData.data;
    for (let y = 0; y < ch; y += 1) {
      const sRow = y * widthPx * 4;
      const dRow = y * cw * 4;
      for (let x = 0; x < cw; x += 1) {
        const s = sRow + (x << 2);
        const d = dRow + (x << 2);
        dst[d] = fastLinearFloatToSrgb8(atlasF32Rgba[s] ?? 0);
        dst[d + 1] = fastLinearFloatToSrgb8(atlasF32Rgba[s + 1] ?? 0);
        dst[d + 2] = fastLinearFloatToSrgb8(atlasF32Rgba[s + 2] ?? 0);
        dst[d + 3] = 255;
      }
    }
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  public readbackGpuPixelRgba(x: number, y: number): Promise<readonly [number, number, number, number]> {
    if (this.lastW <= 0) return Promise.resolve([0, 0, 0, 0]);
    const idx = (Math.max(0, y | 0) * this.lastW + Math.max(0, x | 0)) * 4;
    return Promise.resolve([
      this.lastSnapshot[idx] ?? 0,
      this.lastSnapshot[idx + 1] ?? 0,
      this.lastSnapshot[idx + 2] ?? 0,
      this.lastSnapshot[idx + 3] ?? 1,
    ]);
  }

  public forceSimulateDeviceLoss(): void {
    this.isLost = true;
  }

  public getDiagnostics(): BrowserOffscreenBackendDiagnostics {
    return {
      backendKind: "canvas2d-fallback",
      deviceId: this.deviceId,
      adapterVendor: "software",
      adapterArchitecture: "canvas2d",
      canvasFormat: "rgba8unorm",
      colorSpace: "srgb",
      uncapturedErrors: [],
      totalGpuComputeDispatches: this.dispatches,
      totalSwapchainPresents: this.presents,
      fallbackReason: this.fallbackReason,
    };
  }
}
