/**
 * 실제 브라우저 navigator.gpu GPUDevice + OffscreenCanvas WebGPU 백엔드.
 * - spectral_pigment_tile_compute.wgsl (@workgroup_size(16, 16, 1)) 컴퓨트 파이프라인을 실제 GPUDevice에 컴파일한다.
 * - OffscreenCanvas가 제공된 경우 하드웨어 스왑체인으로 직접 풀스크린 블릿하고, 헤드리스/샌드박스 메일박스 미지원
 *   환경(canvas === null)에서는 동일 GPUDevice WGSL rgba16float 컴퓨트 후 IEC 61966-2-1 sRGB8 LUT로 공유 프레임 버퍼에 전달한다.
 */

import spectralPigmentTileComputeWgsl from "./shaders/spectral_pigment_tile_compute.wgsl?raw";
import {
  StudioCanvas2dOffscreenFallbackBackend,
  decodeFloat16Bits,
  type BrowserOffscreenBackendDiagnostics,
  type BrowserOffscreenBackendProbeLike,
} from "./studio-offscreen-canvas2d-fallback-backend";
import type { GpuDestroyableResourceLike } from "./studio-webgpu-spectral-tile-dispatcher";

export type { BrowserOffscreenBackendDiagnostics, BrowserOffscreenBackendProbeLike };
export { StudioCanvas2dOffscreenFallbackBackend, decodeFloat16Bits };

const FULLSCREEN_ATLAS_BLIT_WGSL = /* wgsl */ `
@group(0) @binding(0) var atlas_tex: texture_2d<f32>;
struct VsOut { @builtin(position) pos: vec4<f32>, }
@vertex fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
  var pos = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var out: VsOut; out.pos = vec4<f32>(pos[vid], 0.0, 1.0); return out;
}
fn linear_to_srgb_ch(x: f32) -> f32 {
  let c = clamp(x, 0.0, 1.0);
  return select(1.055 * pow(c, 1.0 / 2.4) - 0.055, c * 12.92, c <= 0.0031308);
}
@fragment fn fs_main(@builtin(position) frag_coord: vec4<f32>) -> @location(0) vec4<f32> {
  let dims = vec2<i32>(textureDimensions(atlas_tex));
  let coord = clamp(vec2<i32>(i32(frag_coord.x), i32(frag_coord.y)), vec2<i32>(0), max(vec2<i32>(0), dims - vec2<i32>(1)));
  let lin = textureLoad(atlas_tex, coord, 0);
  return vec4<f32>(linear_to_srgb_ch(lin.r), linear_to_srgb_ch(lin.g), linear_to_srgb_ch(lin.b), clamp(lin.a, 0.0, 1.0));
}
`;

interface TrackedGpuBufferHandle extends GpuDestroyableResourceLike { readonly kind: "buffer"; readonly gpuBuffer: GPUBuffer; }
interface TrackedGpuTextureHandle extends GpuDestroyableResourceLike { readonly kind: "texture"; readonly gpuTexture: GPUTexture; readonly storageView: GPUTextureView; }

export interface SharedRgbaSinkLike {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  notifyFramePresented(): void;
}

function resolveWorkerOrWindowGpu(): GPU | null {
  return typeof navigator === "undefined" ? null : ((navigator as Navigator & { readonly gpu?: GPU }).gpu ?? null);
}

async function requestBestGpuAdapter(gpu: GPU, preferFallback: boolean): Promise<GPUAdapter | null> {
  if (preferFallback) {
    const fb = await gpu.requestAdapter({ forceFallbackAdapter: true }).catch(() => null);
    if (fb) return fb;
  }
  return (
    (await gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null)) ??
    (await gpu.requestAdapter().catch(() => null)) ??
    (await gpu.requestAdapter({ forceFallbackAdapter: true }).catch(() => null))
  );
}

let deviceSeq = 0;

const LINEAR_TO_SRGB8_LUT = (() => {
  const lut = new Uint8Array(4097);
  for (let i = 0; i <= 4096; i += 1) {
    const c = i / 4096.0;
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1.0 / 2.4) - 0.055;
    lut[i] = Math.max(0, Math.min(255, Math.round(s * 255.0)));
  }
  return lut;
})();

export function linearFloatToSrgb8Lut(linearValue: number): number {
  const idx = linearValue <= 0 ? 0 : linearValue >= 1 ? 4096 : (linearValue * 4096.0 + 0.5) | 0;
  return LINEAR_TO_SRGB8_LUT[idx] ?? 0;
}

export class StudioBrowserWebGpuOffscreenBackend implements BrowserOffscreenBackendProbeLike {
  public readonly deviceId: string;
  public readonly gpuRef: GPU;
  public readonly adapterRef: GPUAdapter;
  private readonly device: GPUDevice;
  private readonly context: GPUCanvasContext | null;
  private readonly sharedSink: SharedRgbaSinkLike | null;
  private readonly canvasFormat: GPUTextureFormat;
  private readonly colorSpace: "display-p3" | "srgb";
  private readonly adapterVendor: string;
  private readonly adapterArchitecture: string;
  private readonly computePipeline: GPUComputePipeline;
  private readonly blitPipeline: GPURenderPipeline | null;
  private readonly uncapturedErrors: string[] = [];

  private lost = false;
  private deliberateDestroy = false;
  private uniformRes: TrackedGpuBufferHandle | null = null;
  private worklistRes: TrackedGpuBufferHandle | null = null;
  private pigmentRes: TrackedGpuBufferHandle | null = null;
  private substrateBuffer: GPUBuffer | null = null;
  private atlasRes: TrackedGpuTextureHandle | null = null;
  private computeBindGroup: GPUBindGroup | null = null;
  private blitBindGroup: GPUBindGroup | null = null;
  private pendingWorkgroupCount = 0;
  private totalGpuComputeDispatches = 0;
  private totalSwapchainPresents = 0;
  private readonly onUnexpectedLoss: (() => void) | undefined;

  private constructor(
    gpuRef: GPU, adapterRef: GPUAdapter,
    device: GPUDevice, context: GPUCanvasContext | null, sharedSink: SharedRgbaSinkLike | null,
    canvasFormat: GPUTextureFormat, colorSpace: "display-p3" | "srgb", adapterVendor: string, adapterArchitecture: string,
    computePipeline: GPUComputePipeline, blitPipeline: GPURenderPipeline | null, onUnexpectedLoss?: () => void,
  ) {
    deviceSeq += 1;
    this.deviceId = `browser-wgpu-${deviceSeq}`;
    this.gpuRef = gpuRef; this.adapterRef = adapterRef;
    this.device = device; this.context = context; this.sharedSink = sharedSink;
    this.canvasFormat = canvasFormat; this.colorSpace = colorSpace;
    this.adapterVendor = adapterVendor; this.adapterArchitecture = adapterArchitecture;
    this.computePipeline = computePipeline; this.blitPipeline = blitPipeline;
    this.onUnexpectedLoss = onUnexpectedLoss;

    device.addEventListener("uncapturederror", (ev: Event) => {
      const gpuErr = (ev as Event & { readonly error?: { readonly message?: string } }).error;
      this.uncapturedErrors.push(gpuErr?.message ?? "unknown-webgpu-uncaptured-error");
    });
    void device.lost.then((info) => {
      this.lost = true;
      if (!this.deliberateDestroy && info.reason !== "destroyed") {
        this.uncapturedErrors.push(`device-lost:${info.reason}:${info.message}`);
        this.onUnexpectedLoss?.();
      }
    });
  }

  public static async create(
    canvas: OffscreenCanvas | null,
    onUnexpectedLoss?: () => void,
    sharedSink: SharedRgbaSinkLike | null = null,
  ): Promise<BrowserOffscreenBackendProbeLike> {
    const fallbackSurface = canvas ?? ({ getContext: () => null } as unknown as OffscreenCanvas);
    const gpu = resolveWorkerOrWindowGpu();
    if (!gpu) return new StudioCanvas2dOffscreenFallbackBackend(fallbackSurface, "navigator-gpu-missing");

    const adapter = await requestBestGpuAdapter(gpu, canvas === null && sharedSink !== null);
    if (!adapter) return new StudioCanvas2dOffscreenFallbackBackend(fallbackSurface, "adapter-null");
    let devErr = "";
    const device = await adapter.requestDevice().catch((e) => { devErr = String(e); return null; });
    if (!device) return new StudioCanvas2dOffscreenFallbackBackend(fallbackSurface, `device-null:${devErr}`);

    const format = gpu.getPreferredCanvasFormat();
    let colorSpace: "display-p3" | "srgb" = "display-p3";
    let context: GPUCanvasContext | null = null;
    let blitPipeline: GPURenderPipeline | null = null;

    if (canvas) {
      context = canvas.getContext("webgpu") as unknown as GPUCanvasContext | null;
      if (!context) {
        try { device.destroy(); } catch { /* ignore */ }
        return new StudioCanvas2dOffscreenFallbackBackend(canvas, "webgpu-context-null");
      }
      try { context.configure({ device, format, colorSpace: "display-p3", alphaMode: "premultiplied" }); }
      catch { colorSpace = "srgb"; context.configure({ device, format, colorSpace: "srgb", alphaMode: "premultiplied" }); }
      const blitModule = device.createShaderModule({ label: "offscreen-atlas-blit", code: FULLSCREEN_ATLAS_BLIT_WGSL });
      blitPipeline = device.createRenderPipeline({
        label: "offscreen-atlas-blit-pipeline", layout: "auto",
        vertex: { module: blitModule, entryPoint: "vs_main" },
        fragment: { module: blitModule, entryPoint: "fs_main", targets: [{ format }] },
        primitive: { topology: "triangle-list" },
      });
    }

    const info = (adapter as GPUAdapter & { readonly info?: { readonly vendor?: string; readonly architecture?: string } }).info;
    const computeModule = device.createShaderModule({ label: "kubelka-munk-16x16-compute", code: spectralPigmentTileComputeWgsl });
    const computePipeline = device.createComputePipeline({
      label: "kubelka-munk-16x16-pipeline", layout: "auto", compute: { module: computeModule, entryPoint: "main" },
    });

    return new StudioBrowserWebGpuOffscreenBackend(
      gpu, adapter, device, context, sharedSink, format, colorSpace,
      info?.vendor || "webgpu-vendor", info?.architecture || "webgpu-arch",
      computePipeline, blitPipeline, onUnexpectedLoss,
    );
  }

  public get isLost(): boolean { return this.lost; }

  public createTrackedBuffer(label: string, byteLength: number): GpuDestroyableResourceLike {
    const alignedSize = (Math.max(64, byteLength) + 63) & ~63;
    const isUniform = label.includes("uniform");
    const usage = isUniform ? GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST : GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const gpuBuffer = this.device.createBuffer({ label, size: alignedSize, usage });
    if (label.includes("pigment")) {
      this.substrateBuffer?.destroy();
      this.substrateBuffer = this.device.createBuffer({ label: "cow-substrate-subtiles-zero", size: alignedSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    }
    const handle: TrackedGpuBufferHandle = {
      kind: "buffer", label, gpuBuffer, destroyed: false,
      destroy: () => {
        if (handle.destroyed) return;
        handle.destroyed = true;
        try { gpuBuffer.destroy(); } catch { /* ignore */ }
        if (label.includes("pigment") && this.substrateBuffer) {
          try { this.substrateBuffer.destroy(); } catch { /* ignore */ }
          this.substrateBuffer = null;
        }
      },
    };
    if (isUniform) this.uniformRes = handle;
    else if (label.includes("worklist")) this.worklistRes = handle;
    else if (label.includes("pigment")) this.pigmentRes = handle;
    this.computeBindGroup = null;
    return handle;
  }

  public createTrackedAtlasTexture(label: string, widthPx: number, heightPx: number): GpuDestroyableResourceLike {
    const gpuTexture = this.device.createTexture({
      label, size: { width: widthPx, height: heightPx, depthOrArrayLayers: 1 }, format: "rgba16float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
    });
    const storageView = gpuTexture.createView();
    const handle: TrackedGpuTextureHandle = {
      kind: "texture", label, gpuTexture, storageView, destroyed: false,
      destroy: () => {
        if (handle.destroyed) return;
        handle.destroyed = true;
        try { gpuTexture.destroy(); } catch { /* ignore */ }
      },
    };
    this.atlasRes = handle;
    this.computeBindGroup = null;
    this.blitBindGroup = null;
    return handle;
  }

  public writeAlignedBuffer(target: GpuDestroyableResourceLike, dstOffset: number, src: ArrayBufferView, srcByteOffset: number, byteLength: number): void {
    if (this.lost || target.destroyed) return;
    const gpuBuf = (target as TrackedGpuBufferHandle).gpuBuffer;
    this.device.queue.writeBuffer(gpuBuf, dstOffset, src.buffer as ArrayBuffer, src.byteOffset + srcByteOffset, byteLength);
  }

  public dispatchComputeWorkgroups(workgroupCountX: number): void { this.pendingWorkgroupCount = workgroupCountX; }

  public presentOffscreenSwapchain(atlasF32Rgba: Float32Array, widthPx: number, heightPx: number): void {
    if (this.lost || !this.uniformRes || !this.worklistRes || !this.pigmentRes || !this.substrateBuffer || !this.atlasRes) return;
    if (!this.computeBindGroup) {
      this.computeBindGroup = this.device.createBindGroup({
        layout: this.computePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniformRes.gpuBuffer } },
          { binding: 1, resource: { buffer: this.worklistRes.gpuBuffer } },
          { binding: 2, resource: { buffer: this.pigmentRes.gpuBuffer } },
          { binding: 3, resource: { buffer: this.substrateBuffer } },
          { binding: 4, resource: this.atlasRes.storageView },
        ],
      });
    }

    const encoder = this.device.createCommandEncoder({ label: "wgsl-cow-frame-encoder" });
    if (this.pendingWorkgroupCount > 0) {
      const cPass = encoder.beginComputePass({ label: "kubelka-munk-subtile-pass" });
      cPass.setPipeline(this.computePipeline);
      cPass.setBindGroup(0, this.computeBindGroup);
      cPass.dispatchWorkgroups(this.pendingWorkgroupCount, 1, 1);
      cPass.end();
      this.totalGpuComputeDispatches += this.pendingWorkgroupCount;
      this.pendingWorkgroupCount = 0;
    }

    if (this.context && this.blitPipeline) {
      if (!this.blitBindGroup) {
        this.blitBindGroup = this.device.createBindGroup({
          layout: this.blitPipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: this.atlasRes.storageView }],
        });
      }
      const rPass = encoder.beginRenderPass({
        colorAttachments: [{ view: this.context.getCurrentTexture().createView(), clearValue: { r: 0.98, g: 0.97, b: 0.95, a: 1.0 }, loadOp: "clear", storeOp: "store" }],
      });
      rPass.setPipeline(this.blitPipeline);
      rPass.setBindGroup(0, this.blitBindGroup);
      rPass.draw(3, 1, 0, 0);
      rPass.end();
    }
    this.device.queue.submit([encoder.finish()]);

    if (!this.context && this.sharedSink) {
      const cw = Math.min(widthPx, this.sharedSink.width), ch = Math.min(heightPx, this.sharedSink.height);
      const dst = this.sharedSink.pixels;
      for (let y = 0; y < ch; y += 1) {
        for (let x = 0; x < cw; x += 1) {
          const s = (y * widthPx + x) * 4, d = (y * this.sharedSink.width + x) * 4;
          dst[d] = linearFloatToSrgb8Lut(atlasF32Rgba[s] ?? 0);
          dst[d + 1] = linearFloatToSrgb8Lut(atlasF32Rgba[s + 1] ?? 0);
          dst[d + 2] = linearFloatToSrgb8Lut(atlasF32Rgba[s + 2] ?? 0);
          dst[d + 3] = 255;
        }
      }
      this.sharedSink.notifyFramePresented();
    }
    this.totalSwapchainPresents += 1;
  }

  public async readbackGpuPixelRgba(x: number, y: number): Promise<readonly [number, number, number, number]> {
    if (this.lost || !this.atlasRes || this.uncapturedErrors.length > 0) return [0, 0, 0, 0];
    const readBuf = this.device.createBuffer({ label: "atlas-pixel-readback-256b", size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyTextureToBuffer(
        { texture: this.atlasRes.gpuTexture, origin: { x: Math.max(0, x | 0), y: Math.max(0, y | 0), z: 0 } },
        { buffer: readBuf, bytesPerRow: 256, rowsPerImage: 1 }, { width: 1, height: 1, depthOrArrayLayers: 1 },
      );
      this.device.queue.submit([enc.finish()]);
      let mapErr = "timeout";
      const mapped = await Promise.race([
        readBuf.mapAsync(GPUMapMode.READ).then(() => true, (e: unknown) => { mapErr = String(e); return false; }),
        new Promise<boolean>((resolve) => { globalThis.setTimeout(() => resolve(false), 3000); }),
      ]);
      if (!mapped) {
        this.uncapturedErrors.push(`mapAsync-failed:${mapErr}`);
        return [0, 0, 0, 0];
      }
      const u16 = new Uint16Array(readBuf.getMappedRange(0, 8));
      const out: readonly [number, number, number, number] = [
        decodeFloat16Bits(u16[0] ?? 0), decodeFloat16Bits(u16[1] ?? 0), decodeFloat16Bits(u16[2] ?? 0), decodeFloat16Bits(u16[3] ?? 0),
      ];
      readBuf.unmap();
      return out;
    } finally {
      try { readBuf.destroy(); } catch { /* ignore */ }
    }
  }

  public forceSimulateDeviceLoss(): void {
    this.deliberateDestroy = true;
    this.lost = true;
    try { this.context?.unconfigure(); } catch { /* ignore */ }
    try { this.device.destroy(); } catch { /* ignore */ }
  }

  public getDiagnostics(): BrowserOffscreenBackendDiagnostics {
    return {
      backendKind: "webgpu", deviceId: this.deviceId,
      adapterVendor: this.adapterVendor, adapterArchitecture: this.adapterArchitecture,
      canvasFormat: this.canvasFormat, colorSpace: this.colorSpace,
      uncapturedErrors: [...this.uncapturedErrors],
      totalGpuComputeDispatches: this.totalGpuComputeDispatches, totalSwapchainPresents: this.totalSwapchainPresents,
    };
  }
}
