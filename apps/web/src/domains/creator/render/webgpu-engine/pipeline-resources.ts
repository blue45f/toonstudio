import { buildStudioGpuTilePresentationShader } from "../studio-webgpu-fsr-upscaler";
import { STUDIO_GPU_DUAL_ENVELOPE_AA_BRUSH_SHADER } from "../studio-webgpu-km-wgsl";
import {
  ensureCanvasContextConfigured,
  resetConfiguredSurfaceState,
  safeDestroyGpuDevice,
  safeUnconfigureCanvasContext,
  StudioWebGpuPresentationBundleCache,
  type StudioWebGpuConfiguredSurfaceState,
} from "../studio-webgpu-presentation-cache";
import { isFallbackStudioGpuAdapter } from "../studio-webgpu-readback";
import type { StudioGpuPerformanceMetrics } from "../studio-webgpu-frame-contract";
import {
  STUDIO_GPU_DAB_VERTEX_ATTRIBUTES,
  STUDIO_GPU_PRESENTATION_VERTEX_ATTRIBUTES,
} from "../studio-webgpu-tile-compositor";
import {
  bufferUsage,
  incrementBoundedMetric,
  INSTANCE_BYTES,
  PRESENTATION_VERTEX_BYTES,
  presentationTextureUsage,
  STUDIO_GPU_TILE_TEXTURE_FORMAT,
} from "./engine-contracts";

const STUDIO_GPU_BRUSH_SHADER = STUDIO_GPU_DUAL_ENVELOPE_AA_BRUSH_SHADER;

const STUDIO_GPU_TILE_PRESENTATION_SHADER = buildStudioGpuTilePresentationShader({
  rcasSharpness: 0.72,
});

export interface StudioGpuPipelineResources {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly format: GPUTextureFormat;
  readonly normalPipeline: GPURenderPipeline;
  readonly erasePipeline: GPURenderPipeline;
  readonly presentationPipeline: GPURenderPipeline;
  readonly presentationSampler: GPUSampler;
  readonly presentationBindGroupLayout: GPUBindGroupLayout;
}

export async function initializeStudioWebGpuPipelineResources(params: {
  readonly gpu: GPU;
  readonly hasGpuOverride: boolean;
  readonly existingContext: GPUCanvasContext | null;
  readonly canvas: HTMLCanvasElement;
  readonly retainReadbackSnapshot: boolean;
  readonly isStale: () => boolean;
  readonly onInitFailure: () => void;
}): Promise<StudioGpuPipelineResources | null> {
  let device: GPUDevice | null = null;
  let context: GPUCanvasContext | null = null;
  try {
    // Prefer high-performance hardware adapter; reject software fallback unless gpu override is injected.
    const adapter = await params.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || params.isStale()) return null;
    if (!params.hasGpuOverride && isFallbackStudioGpuAdapter(adapter as object)) return null;
    device = await adapter.requestDevice();
    if (params.isStale()) {
      safeDestroyGpuDevice(device);
      return null;
    }

    const candidate = params.existingContext ?? params.canvas.getContext("webgpu");
    context = candidate && "configure" in candidate
      ? candidate as GPUCanvasContext
      : null;
    if (!context) {
      safeDestroyGpuDevice(device);
      return null;
    }
    const format = params.gpu.getPreferredCanvasFormat();
    const shaderModule = device.createShaderModule({
      label: "Studio round-dab brush shader",
      code: STUDIO_GPU_BRUSH_SHADER,
    });
    const vertex: GPUVertexState = {
      module: shaderModule,
      entryPoint: "vs_main",
      buffers: [
        {
          arrayStride: INSTANCE_BYTES,
          stepMode: "instance",
          attributes: [...STUDIO_GPU_DAB_VERTEX_ATTRIBUTES],
        },
      ],
    };
    const basePipeline: Omit<GPURenderPipelineDescriptor, "fragment"> = {
      label: "Studio round-dab brush pipeline",
      layout: "auto",
      vertex,
      primitive: { topology: "triangle-list" },
    };
    const normalPipeline = device.createRenderPipeline({
      ...basePipeline,
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [
          {
            format: STUDIO_GPU_TILE_TEXTURE_FORMAT,
            blend: {
              color: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          },
        ],
      },
    });
    const erasePipeline = device.createRenderPipeline({
      ...basePipeline,
      label: "Studio destination-out round-dab pipeline",
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [
          {
            format: STUDIO_GPU_TILE_TEXTURE_FORMAT,
            blend: {
              color: { srcFactor: "zero", dstFactor: "one-minus-src-alpha", operation: "add" },
              alpha: { srcFactor: "zero", dstFactor: "one-minus-src-alpha", operation: "add" },
            },
          },
        ],
      },
    });
    const presentationModule = device.createShaderModule({
      label: "Studio retained tile presentation shader",
      code: STUDIO_GPU_TILE_PRESENTATION_SHADER,
    });
    const presentationPipeline = device.createRenderPipeline({
      label: "Studio retained tile presentation pipeline",
      layout: "auto",
      vertex: {
        module: presentationModule,
        entryPoint: "vs_main",
        buffers: [{
          arrayStride: PRESENTATION_VERTEX_BYTES,
          stepMode: "vertex",
          attributes: [...STUDIO_GPU_PRESENTATION_VERTEX_ATTRIBUTES],
        }],
      },
      fragment: {
        module: presentationModule,
        entryPoint: "fs_main",
        targets: [{ format }],
      },
      primitive: { topology: "triangle-list" },
    });
    const presentationSampler = device.createSampler({
      label: "Studio retained tile linear sampler",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
      magFilter: "linear",
      minFilter: "linear",
    });
    const presentationBindGroupLayout = presentationPipeline.getBindGroupLayout(0);
    context.configure({
      device,
      format,
      alphaMode: "premultiplied",
      usage: presentationTextureUsage(params.retainReadbackSnapshot),
    });
    if (params.isStale()) {
      safeUnconfigureCanvasContext(context);
      safeDestroyGpuDevice(device);
      return null;
    }

    return {
      device,
      context,
      format,
      normalPipeline,
      erasePipeline,
      presentationPipeline,
      presentationSampler,
      presentationBindGroupLayout,
    };
  } catch {
    safeUnconfigureCanvasContext(context);
    params.onInitFailure();
    safeDestroyGpuDevice(device);
    return null;
  }
}

export class StudioGpuBufferAndBindingCache {
  private readonly presentationBundleCache = new StudioWebGpuPresentationBundleCache();
  private presentationBindGroups = new WeakMap<GPUTexture, GPUBindGroup>();
  private instanceBuffer: GPUBuffer | null = null;
  private instanceCapacity = 0;
  /**
   * Grow-only CPU staging array reused across frames by `packStudioGpuTileDabs`. One render is in
   * flight at a time and `GPUQueue.writeBuffer` copies synchronously, so reuse cannot alias a
   * previous frame's upload. Released on suspend/dispose with the other retained frame resources.
   */
  private instanceStagingScratch: Float32Array | null = null;
  private presentationBuffer: GPUBuffer | null = null;
  private presentationCapacity = 0;
  private instanceBufferAllocations = 0;
  private presentationBufferAllocations = 0;
  private presentationBindGroupAllocations = 0;
  private presentationBindGroupReuses = 0;

  public getPerformanceMetrics(): StudioGpuPerformanceMetrics {
    return Object.freeze({
      instanceBufferAllocations: this.instanceBufferAllocations,
      presentationBufferAllocations: this.presentationBufferAllocations,
      presentationBindGroupAllocations: this.presentationBindGroupAllocations,
      presentationBindGroupReuses: this.presentationBindGroupReuses,
    });
  }

  public getInstanceStagingScratch(): Float32Array | null {
    return this.instanceStagingScratch;
  }

  public retainInstanceStagingScratch(packed: Float32Array): void {
    // Retain a freshly grown staging array so later pointer frames pack without reallocating.
    if (
      this.instanceStagingScratch === null
      || packed.buffer !== this.instanceStagingScratch.buffer
    ) {
      this.instanceStagingScratch = new Float32Array(packed.buffer);
    }
  }

  public releaseInstanceStagingScratch(): void {
    this.instanceStagingScratch = null;
  }

  public resetBuffers(releaseScratch: boolean): void {
    this.instanceBuffer?.destroy();
    this.instanceBuffer = null;
    this.instanceCapacity = 0;
    if (releaseScratch) this.instanceStagingScratch = null;
    this.presentationBuffer?.destroy();
    this.presentationBuffer = null;
    this.presentationCapacity = 0;
  }

  public clearBindGroups(): void {
    // Bind groups retain views into tile textures. Drop the weak index whenever those textures are
    // retired so a future runtime can never reuse a binding for a destroyed resource.
    this.presentationBindGroups = new WeakMap();
    this.presentationBundleCache.clear();
  }

  public resetBindGroupsOnly(): void {
    this.presentationBindGroups = new WeakMap();
  }

  public ensureInstanceBuffer(device: GPUDevice | null, instanceCount: number): GPUBuffer | null {
    if (!device || instanceCount <= 0) return null;
    if (this.instanceBuffer && this.instanceCapacity >= instanceCount) return this.instanceBuffer;
    let capacity = 256;
    while (capacity < instanceCount) capacity *= 2;
    const replacement = device.createBuffer({
      label: "Studio brush dab instances",
      size: capacity * INSTANCE_BYTES,
      usage: bufferUsage(),
    });
    this.instanceBuffer?.destroy();
    this.instanceBuffer = replacement;
    this.instanceCapacity = capacity;
    this.instanceBufferAllocations = incrementBoundedMetric(this.instanceBufferAllocations);
    return replacement;
  }

  public ensurePresentationBuffer(device: GPUDevice | null, vertexCount: number): GPUBuffer | null {
    if (!device || vertexCount <= 0) return null;
    if (this.presentationBuffer && this.presentationCapacity >= vertexCount) {
      return this.presentationBuffer;
    }
    let capacity = 256;
    while (capacity < vertexCount) capacity *= 2;
    const replacement = device.createBuffer({
      label: "Studio retained tile presentation vertices",
      size: capacity * PRESENTATION_VERTEX_BYTES,
      usage: bufferUsage(),
    });
    this.presentationBuffer?.destroy();
    this.presentationBuffer = replacement;
    this.presentationCapacity = capacity;
    this.presentationBufferAllocations = incrementBoundedMetric(
      this.presentationBufferAllocations
    );
    return replacement;
  }

  public presentationBindGroupFor(
    device: GPUDevice | null,
    sampler: GPUSampler | null,
    layout: GPUBindGroupLayout | null,
    texture: GPUTexture,
    tileId: string
  ): GPUBindGroup | null {
    const cached = this.presentationBindGroups.get(texture);
    if (cached) {
      this.presentationBindGroupReuses = incrementBoundedMetric(
        this.presentationBindGroupReuses
      );
      return cached;
    }
    if (!device || !sampler || !layout) return null;
    const created = device.createBindGroup({
      label: `Studio retained tile ${tileId} presentation bindings`,
      layout,
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: texture.createView() },
      ],
    });
    this.presentationBindGroups.set(texture, created);
    this.presentationBindGroupAllocations = incrementBoundedMetric(
      this.presentationBindGroupAllocations
    );
    return created;
  }

  public encodePresentationPass(params: Parameters<StudioWebGpuPresentationBundleCache["encodePass"]>[0]): void {
    this.presentationBundleCache.encodePass(params);
  }
}

export function isConfiguredSurfaceMatching(
  surface: StudioWebGpuConfiguredSurfaceState,
  context: GPUCanvasContext | null,
  resources: StudioGpuPipelineResources | null,
  width: number,
  height: number
): boolean {
  return surface.context === context
    && surface.device === (resources?.device ?? null)
    && surface.format === (resources?.format ?? null)
    && surface.width === width
    && surface.height === height;
}

export function configureWebGpuCanvasContext(
  surface: StudioWebGpuConfiguredSurfaceState,
  context: GPUCanvasContext | null,
  resources: StudioGpuPipelineResources | null,
  retainReadbackSnapshot: boolean,
  width: number,
  height: number
): boolean {
  if (!context || !resources) return false;
  try {
    ensureCanvasContextConfigured(
      surface,
      context,
      {
        device: resources.device,
        format: resources.format,
        alphaMode: "premultiplied",
        usage: presentationTextureUsage(retainReadbackSnapshot),
      },
      width,
      height
    );
    return true;
  } catch {
    resetConfiguredSurfaceState(surface);
    return false;
  }
}

