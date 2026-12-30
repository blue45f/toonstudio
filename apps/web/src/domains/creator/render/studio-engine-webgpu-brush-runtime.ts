import {
  adaptLoweredStudioCanonicalBrushWebGpuDabs,
  convertLegacyStudioGpuDabPlanToWebGpuDiagnosticOracle,
  createWebGpuBrushRuntimeResources,
  fingerprintStudioEngineWebGpuBrushPlan,
  packStudioEngineWebGpuBrushDabs,
  positiveSafeInteger,
  validateStudioEngineWebGpuBrushPlan,
  type WebGpuBrushRuntimeResources,
} from "./studio-webgpu-brush-plan-shaders";
import {
  STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL,
  STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_DABS,
  STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_IN_FLIGHT_SUBMISSIONS,
  STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_SURFACE_PIXELS,
  STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING,
  STUDIO_ENGINE_WEBGPU_BRUSH_INSTANCE_BYTES,
  STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE,
  STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION,
  STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT,
  STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE,
  type StudioEngineWebGpuBrushCreationResult,
  type StudioEngineWebGpuBrushExecutionResult,
  type StudioEngineWebGpuBrushFrame,
  type StudioEngineWebGpuBrushRasterRect,
  type StudioEngineWebGpuBrushReceipt,
  type StudioEngineWebGpuBrushResizeResult,
  type StudioEngineWebGpuBrushRuntimeOptions,
  type StudioEngineWebGpuBrushStats,
  type StudioEngineWebGpuBrushSurface,
} from "./studio-webgpu-brush-runtime-types";
import {
  acquireStudioWebGpuSpectralKmLut,
  disposeStudioWebGpuSpectralKmLut,
  probeStudioWebGpuShaderF16Capabilities,
  type StudioWebGpuSpectralKmLutResource,
} from "./studio-webgpu-spectral-lut-resource";
import { selectSpectralKm7BrushShader, type SpectralKm7ShaderSelection } from "./webgpu-subgroups/webgpu-runtime-bridge";
import {
  createWebGpuTimestampQuerySet,
  createWebGpuTimestampReadback,
  safeDestroyBuffer,
  safeDestroyQuerySet,
  type WebGpuTimestampReadback,
} from "./studio-webgpu-timestamp-readback";
import {
  STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER,
  WEBGPU_TILE_KM_CORE_DIM,
  WEBGPU_TILE_KM_HALO_PX,
  WEBGPU_TILE_KM_PADDED_DIM,
  WEBGPU_TILE_KM_WORKGROUP_DIM,
  adaptDisplayP3PlanOklabSoftGamut,
  createStudioWebGpuTileKmComputePipeline,
  createWebGpuZeroAllocHotpathScratch,
  validatePackAndFingerprintWebGpuFrameZeroAlloc,
  type WebGpuZeroAllocHotpathScratch,
  type ZeroAllocFramePackResult,
} from "./studio-webgpu-brush-zero-alloc-pack";

export {
  STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL,
  STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_DABS,
  STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_IN_FLIGHT_SUBMISSIONS,
  STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_SURFACE_PIXELS,
  STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING,
  STUDIO_ENGINE_WEBGPU_BRUSH_INSTANCE_BYTES,
  STUDIO_ENGINE_WEBGPU_BRUSH_INSTANCE_FLOATS,
  STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE,
  STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION,
  STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT,
  STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE,
} from "./studio-webgpu-brush-runtime-types";
export type {
  AdaptLoweredWebGpuDabsOptions,
  StudioEngineWebGpuBrushCreationResult,
  StudioEngineWebGpuBrushDeviceBoundary,
  StudioEngineWebGpuBrushExecutionRejection,
  StudioEngineWebGpuBrushExecutionResult,
  StudioEngineWebGpuBrushFrame,
  StudioEngineWebGpuBrushPlan,
  StudioEngineWebGpuBrushPlanAdaptationResult,
  StudioEngineWebGpuBrushRasterRect,
  StudioEngineWebGpuBrushReceipt,
  StudioEngineWebGpuBrushResizeResult,
  StudioEngineWebGpuBrushRuntimeOptions,
  StudioEngineWebGpuBrushStats,
  StudioEngineWebGpuBrushSurface,
  StudioEngineWebGpuBrushUnsupportedReason,
  StudioEngineWebGpuLegacyDiagnosticOracle,
} from "./studio-webgpu-brush-runtime-types";
export {
  STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER,
  WEBGPU_TILE_KM_CORE_DIM,
  WEBGPU_TILE_KM_HALO_PX,
  WEBGPU_TILE_KM_PADDED_DIM,
  WEBGPU_TILE_KM_WORKGROUP_DIM,
  adaptDisplayP3PlanOklabSoftGamut,
  adaptLoweredStudioCanonicalBrushWebGpuDabs,
  convertLegacyStudioGpuDabPlanToWebGpuDiagnosticOracle,
  createStudioWebGpuTileKmComputePipeline,
  fingerprintStudioEngineWebGpuBrushPlan,
  packStudioEngineWebGpuBrushDabs,
  validateStudioEngineWebGpuBrushPlan,
};

const GPU_TEXTURE_COPY_SRC = 0x01;
const GPU_TEXTURE_COPY_DST = 0x02;
const GPU_TEXTURE_BINDING = 0x04;
const GPU_TEXTURE_RENDER_ATTACHMENT = 0x10;
const GPU_BUFFER_COPY_DST = 0x08;
const GPU_BUFFER_VERTEX = 0x20;
const DEFAULT_MAX_TEXTURE_DIMENSION = 8_192;
const ZERO_CLEAR_COLOR: GPUColorDict = Object.freeze({ r: 0, g: 0, b: 0, a: 0 });

function sameRasterRectCoords(
  left: StudioEngineWebGpuBrushRasterRect | null,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  return (
    left !== null &&
    Object.is(left.x, x) &&
    Object.is(left.y, y) &&
    Object.is(left.width, width) &&
    Object.is(left.height, height)
  );
}

function nextCapacity(required: number, maximum: number): number {
  if (required <= 0) return 0;
  let capacity = Math.min(256, maximum);
  while (capacity < required && capacity < maximum) {
    capacity = Math.min(maximum, capacity * 2);
  }
  return capacity;
}

function surfaceByteLength(width: number, height: number): number {
  return width * height * 8;
}

function buildFrozenBrushPassPair(
  view: GPUTextureView,
  labelPrefix: string,
  timestampSet: GPUQuerySet | null,
): {
  readonly clearDesc: GPURenderPassDescriptor;
  readonly loadDesc: GPURenderPassDescriptor;
} {
  const timestampWrites = timestampSet
    ? Object.freeze({
        querySet: timestampSet,
        beginningOfPassWriteIndex: 0,
        endOfPassWriteIndex: 1,
      })
    : undefined;
  const clearDesc: GPURenderPassDescriptor = {
    label: `${labelPrefix} (clear)`,
    colorAttachments: [
      {
        view,
        clearValue: ZERO_CLEAR_COLOR,
        loadOp: "clear",
        storeOp: "store",
      },
    ],
    ...(timestampWrites ? { timestampWrites } : {}),
  };
  const loadDesc: GPURenderPassDescriptor = {
    label: `${labelPrefix} (load)`,
    colorAttachments: [
      {
        view,
        clearValue: ZERO_CLEAR_COLOR,
        loadOp: "load",
        storeOp: "store",
      },
    ],
    ...(timestampWrites ? { timestampWrites } : {}),
  };
  return { clearDesc, loadDesc };
}

function tryRecordPresentationRenderBundle(
  device: GPUDevice,
  canvasFormat: GPUTextureFormat,
  pipeline: GPURenderPipeline,
  bindGroup: GPUBindGroup,
  label: string,
): GPURenderBundle | null {
  const maybeCreate = (
    device as Partial<Pick<GPUDevice, "createRenderBundleEncoder">>
  ).createRenderBundleEncoder;
  if (typeof maybeCreate !== "function") return null;
  try {
    const bundleEncoder = maybeCreate.call(device, {
      label,
      colorFormats: [canvasFormat],
    });
    bundleEncoder.setPipeline(pipeline);
    bundleEncoder.setBindGroup(0, bindGroup);
    bundleEncoder.draw(3, 1, 0, 0);
    return bundleEncoder.finish({ label });
  } catch {
    return null;
  }
}

function safeDestroyTexture(texture: GPUTexture | null): void {
  try { texture?.destroy(); } catch { /* Lost device already retired the resource. */ }
}

function safeDestroyDevice(device: GPUDevice, owned: boolean): void {
  if (!owned) return;
  try { device.destroy(); } catch { /* Best-effort release for a dedicated device. */ }
}

function safeUnconfigure(context: GPUCanvasContext): void {
  try { context.unconfigure(); } catch { /* Detached/lost implementations may already be unconfigured. */ }
}

function ambientGpu(explicit: GPU | null | undefined, supplied: boolean): GPU | null {
  if (supplied) return explicit ?? null;
  if (typeof navigator === "undefined") return null;
  return navigator.gpu ?? null;
}

export async function createStudioEngineWebGpuBrushRuntime(
  options: StudioEngineWebGpuBrushRuntimeOptions,
): Promise<StudioEngineWebGpuBrushCreationResult> {
  const maxDabs = options.maxDabs ?? STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_DABS;
  const maxSurfacePixels =
    options.maxSurfacePixels ?? STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_SURFACE_PIXELS;
  const maxInFlightSubmissions =
    options.maxInFlightSubmissions ?? STUDIO_ENGINE_WEBGPU_BRUSH_DEFAULT_MAX_IN_FLIGHT_SUBMISSIONS;
  if (
    !positiveSafeInteger(maxDabs) ||
    !positiveSafeInteger(maxSurfacePixels) ||
    !positiveSafeInteger(maxInFlightSubmissions)
  )
    return { status: "failed", reason: "invalid-configuration" };

  let device: GPUDevice;
  let context: GPUCanvasContext;
  let canvasFormat: GPUTextureFormat;
  let ownsDevice: boolean;
  const wantTimestamps = options.enableTimestampQuery === true;

  if (options.boundary !== undefined) {
    if (!options.boundary) return { status: "unsupported", reason: "invalid-boundary" };
    device = options.boundary.device;
    context = options.boundary.context;
    canvasFormat = options.boundary.canvasFormat;
    ownsDevice = options.boundary.ownsDevice === true;
    if (!device || !context || !canvasFormat) {
      return { status: "unsupported", reason: "invalid-boundary" };
    }
  } else {
    const gpu = ambientGpu(options.gpu, Object.prototype.hasOwnProperty.call(options, "gpu"));
    if (!gpu) return { status: "unsupported", reason: "webgpu-unavailable" };
    let adapter: GPUAdapter | null;
    try {
      adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    } catch {
      return { status: "unsupported", reason: "adapter-unavailable" };
    }
    if (!adapter) return { status: "unsupported", reason: "adapter-unavailable" };
    try {
      const canTimestamp =
        wantTimestamps &&
        typeof adapter.features?.has === "function" &&
        adapter.features.has("timestamp-query");
      device = await adapter.requestDevice(
        canTimestamp ? { requiredFeatures: ["timestamp-query"] } : undefined,
      );
    } catch {
      return { status: "unsupported", reason: "device-unavailable" };
    }
    const acquiredContext = options.surface.getContext("webgpu");
    if (!acquiredContext) {
      safeDestroyDevice(device, true);
      return { status: "unsupported", reason: "context-unavailable" };
    }
    context = acquiredContext;
    canvasFormat = gpu.getPreferredCanvasFormat();
    ownsDevice = true;
  }

  try {
    const resources = createWebGpuBrushRuntimeResources(device, canvasFormat);
    const runtime = new StudioEngineWebGpuBrushRuntime({
      surface: options.surface,
      device,
      context,
      canvasFormat,
      ownsDevice,
      resources,
      maxDabs,
      maxSurfacePixels,
      maxInFlightSubmissions,
      enableTimestampQuery: wantTimestamps,
      onDeviceLost: options.onDeviceLost,
    });
    const initialResize = runtime.resize({
      width: options.surface.width,
      height: options.surface.height,
      resizeEpoch: options.initialResizeEpoch ?? 1,
    });
    if (initialResize.status !== "ready") {
      runtime.dispose();
      return { status: "failed", reason: "invalid-surface" };
    }
    return { status: "ready", runtime };
  } catch {
    safeUnconfigure(context);
    safeDestroyDevice(device, ownsDevice);
    return { status: "failed", reason: "initialization-failed" };
  }
}

interface RuntimeConstructorOptions {
  readonly surface: StudioEngineWebGpuBrushSurface;
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly canvasFormat: GPUTextureFormat;
  readonly ownsDevice: boolean;
  readonly resources: WebGpuBrushRuntimeResources;
  readonly maxDabs: number;
  readonly maxSurfacePixels: number;
  readonly maxInFlightSubmissions: number;
  readonly enableTimestampQuery: boolean;
  readonly onDeviceLost?: (info: GPUDeviceLostInfo) => void;
}

interface ScratchSurfaceCache {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly bindGroup: GPUBindGroup;
  readonly clearDesc: GPURenderPassDescriptor;
  readonly loadDesc: GPURenderPassDescriptor;
  readonly bundleTuple: readonly [GPURenderBundle] | null;
}

export class StudioEngineWebGpuBrushRuntime {
  private readonly surface: StudioEngineWebGpuBrushSurface;
  private readonly device: GPUDevice;
  private readonly context: GPUCanvasContext;
  private readonly canvasFormat: GPUTextureFormat;
  private readonly ownsDevice: boolean;
  private readonly resources: WebGpuBrushRuntimeResources;
  private readonly maxDabs: number;
  private readonly maxSurfacePixels: number;
  private readonly maxInFlightSubmissions: number;
  private readonly onDeviceLost: ((info: GPUDeviceLostInfo) => void) | undefined;
  private readonly zeroAllocScratch: WebGpuZeroAllocHotpathScratch =
    createWebGpuZeroAllocHotpathScratch();
  private readonly spectralKm7Selection: SpectralKm7ShaderSelection;
  private timestampQuerySet: GPUQuerySet | null;
  private timestampReadback: WebGpuTimestampReadback | null;

  private status: StudioEngineWebGpuBrushStats["status"] = "ready";
  private targetTexture: GPUTexture | null = null;
  private targetTextureView: GPUTextureView | null = null;
  private canonicalClearPassDesc: GPURenderPassDescriptor | null = null;
  private canonicalLoadPassDesc: GPURenderPassDescriptor | null = null;
  private presentationBindGroup: GPUBindGroup | null = null;
  private presentationBundleTuple: readonly [GPURenderBundle] | null = null;
  private predictedScratchCache: ScratchSurfaceCache | null = null;
  private predictedScratchActive = false;
  private instanceBuffer: GPUBuffer | null = null;
  private resizeEpoch = 0;
  private deviceEpoch = 1;
  private width = 0;
  private height = 0;
  private instanceCapacity = 0;
  private instanceBufferAllocations = 0;
  private surfaceTextureAllocations = 0;
  private cachedViewReuses = 0;
  private pipelineSwitchesSaved = 0;
  private submissions = 0;
  private completedSubmissionSequence = 0;
  private lastPresentedRequestSequence = 0;
  private retainedRasterRect: StudioEngineWebGpuBrushRasterRect | null = null;
  private hasRetainedBase = false;
  private fencePending = false;

  public constructor(options: RuntimeConstructorOptions) {
    this.surface = options.surface;
    this.device = options.device;
    this.context = options.context;
    this.canvasFormat = options.canvasFormat;
    this.ownsDevice = options.ownsDevice;
    this.resources = options.resources;
    this.maxDabs = options.maxDabs;
    this.maxSurfacePixels = options.maxSurfacePixels;
    this.maxInFlightSubmissions = options.maxInFlightSubmissions;
    this.onDeviceLost = options.onDeviceLost;
    this.spectralKm7Selection = selectSpectralKm7BrushShader(
      probeStudioWebGpuShaderF16Capabilities(this.device),
      { preferredPrecision: "auto" },
    );
    this.timestampQuerySet = createWebGpuTimestampQuerySet(this.device, options.enableTimestampQuery);
    this.timestampReadback = createWebGpuTimestampReadback(this.device, this.timestampQuerySet);
    void this.device.lost.then((info) => this.handleDeviceLost(info));
  }

  public stats(): StudioEngineWebGpuBrushStats {
    return Object.freeze({
      status: this.status,
      deviceEpoch: this.deviceEpoch,
      resizeEpoch: this.resizeEpoch,
      lastPresentedRequestSequence: this.lastPresentedRequestSequence,
      width: this.width,
      height: this.height,
      surfaceBytes: surfaceByteLength(this.width, this.height),
      instanceCapacity: this.instanceCapacity,
      instanceBufferAllocations: this.instanceBufferAllocations,
      surfaceTextureAllocations: this.surfaceTextureAllocations,
      submissions: this.submissions,
      completedSubmissionSequence: this.completedSubmissionSequence,
      inFlightSubmissions: this.submissions - this.completedSubmissionSequence,
      maxInFlightSubmissions: this.maxInFlightSubmissions,
      renderBundleActive: this.presentationBundleTuple !== null,
      timestampQueryActive: this.timestampQuerySet !== null,
      ...(this.timestampReadback?.isActive
        ? {
            lastBrushPassMs: this.timestampReadback.lastBrushPassMs,
            lastPresentPassMs: this.timestampReadback.lastPresentPassMs,
          }
        : {}),
      cachedViewReuses: this.cachedViewReuses,
      pipelineSwitchesSaved: this.pipelineSwitchesSaved,
    });
  }

  public isPredictedScratchActive(): boolean {
    return this.predictedScratchActive;
  }

  public getSpectralKm7ShaderSelection(): SpectralKm7ShaderSelection {
    return this.spectralKm7Selection;
  }

  public acquireSpectralKmLut(): StudioWebGpuSpectralKmLutResource {
    return acquireStudioWebGpuSpectralKmLut(this.device, {
      capabilities: { shaderF16: this.spectralKm7Selection.requiresF16Feature },
      deviceEpoch: this.deviceEpoch,
    });
  }

  public resize(input: {
    readonly width: number;
    readonly height: number;
    readonly resizeEpoch: number;
  }): StudioEngineWebGpuBrushResizeResult {
    if (this.status === "disposed") return { status: "rejected", reason: "disposed" };
    if (this.status === "device-lost") return { status: "rejected", reason: "device-lost" };
    if (this.status !== "ready") return { status: "rejected", reason: "runtime-failed" };
    if (
      !positiveSafeInteger(input.width) ||
      !positiveSafeInteger(input.height) ||
      !positiveSafeInteger(input.resizeEpoch) ||
      input.width * input.height > this.maxSurfacePixels ||
      input.width >
        Number(this.device.limits.maxTextureDimension2D ?? DEFAULT_MAX_TEXTURE_DIMENSION) ||
      input.height >
        Number(this.device.limits.maxTextureDimension2D ?? DEFAULT_MAX_TEXTURE_DIMENSION)
    )
      return { status: "rejected", reason: "invalid-resize" };
    if (input.resizeEpoch <= this.resizeEpoch) {
      return { status: "rejected", reason: "stale-resize-epoch" };
    }
    if (this.submissions !== this.completedSubmissionSequence) {
      return { status: "rejected", reason: "gpu-backpressure" };
    }

    let replacement: GPUTexture | null = null;
    try {
      replacement = this.device.createTexture({
        label: `Studio Engine Worker RGBA16F brush surface epoch ${input.resizeEpoch}`,
        size: {
          width: input.width,
          height: input.height,
          depthOrArrayLayers: 1,
        },
        format: STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT,
        usage: GPU_TEXTURE_RENDER_ATTACHMENT | GPU_TEXTURE_BINDING | GPU_TEXTURE_COPY_SRC,
      });
      const cachedView = replacement.createView();
      const replacementBindGroup = this.device.createBindGroup({
        label: `Studio Engine Worker brush presentation bindings epoch ${input.resizeEpoch}`,
        layout: this.resources.presentationBindGroupLayout,
        entries: [{ binding: 0, resource: cachedView }],
      });
      const passPair = buildFrozenBrushPassPair(
        cachedView,
        `Studio Engine Worker RGBA16F brush surface epoch ${input.resizeEpoch}`,
        this.timestampQuerySet,
      );
      const bundle = tryRecordPresentationRenderBundle(
        this.device,
        this.canvasFormat,
        this.resources.presentationPipeline,
        replacementBindGroup,
        `Studio Engine Worker presentation bundle epoch ${input.resizeEpoch}`,
      );
      this.surface.width = input.width;
      this.surface.height = input.height;
      this.context.configure({
        device: this.device,
        format: this.canvasFormat,
        alphaMode: "premultiplied",
        colorSpace: STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE,
        usage: GPU_TEXTURE_RENDER_ATTACHMENT,
      });
      safeDestroyTexture(this.targetTexture);
      safeDestroyTexture(this.predictedScratchCache?.texture ?? null);
      this.targetTexture = replacement;
      replacement = null;
      this.targetTextureView = cachedView;
      this.canonicalClearPassDesc = passPair.clearDesc;
      this.canonicalLoadPassDesc = passPair.loadDesc;
      this.presentationBindGroup = replacementBindGroup;
      this.presentationBundleTuple = bundle ? Object.freeze([bundle] as const) : null;
      this.predictedScratchCache = null;
      this.predictedScratchActive = false;
      this.width = input.width;
      this.height = input.height;
      this.resizeEpoch = input.resizeEpoch;
      this.surfaceTextureAllocations += 1;
      this.hasRetainedBase = false;
      this.retainedRasterRect = null;
      return {
        status: "ready",
        resizeEpoch: this.resizeEpoch,
        width: this.width,
        height: this.height,
      };
    } catch {
      safeDestroyTexture(replacement);
      this.failClosed();
      return { status: "rejected", reason: "runtime-failed" };
    }
  }

  private preflightFrame(
    input: StudioEngineWebGpuBrushFrame,
  ): ZeroAllocFramePackResult | Extract<StudioEngineWebGpuBrushExecutionResult, { readonly status: "rejected" }> {
    if (this.status === "disposed") return { status: "rejected", reason: "disposed" };
    if (this.status === "device-lost") return { status: "rejected", reason: "device-lost" };
    if (this.status !== "ready") return { status: "rejected", reason: "runtime-failed" };
    if (this.submissions - this.completedSubmissionSequence >= this.maxInFlightSubmissions) {
      return { status: "rejected", reason: "gpu-backpressure" };
    }
    return validatePackAndFingerprintWebGpuFrameZeroAlloc(
      input, this.maxDabs, this.width, this.height, this.zeroAllocScratch,
    );
  }

  public execute(
    input: StudioEngineWebGpuBrushFrame,
  ): Promise<StudioEngineWebGpuBrushExecutionResult> {
    const packed = this.preflightFrame(input);
    if (packed.status === "rejected") return Promise.resolve(packed);
    return Promise.resolve(this.executePackedCanonical(packed));
  }

  public executePredictedScratch(
    input: StudioEngineWebGpuBrushFrame,
  ): Promise<StudioEngineWebGpuBrushExecutionResult> {
    const packed = this.preflightFrame(input);
    if (packed.status === "rejected") return Promise.resolve(packed);
    return Promise.resolve(this.executePackedPredictedScratch(packed));
  }

  public discardPredictedScratch(): boolean {
    if (!this.predictedScratchActive) return false;
    this.predictedScratchActive = false;
    if (
      this.status !== "ready" ||
      !this.targetTexture ||
      !this.presentationBindGroup ||
      this.submissions - this.completedSubmissionSequence >= this.maxInFlightSubmissions
    ) {
      return false;
    }
    try {
      const encoder = this.device.createCommandEncoder({
        label: "Studio Engine Worker discard predicted scratch presentation",
      });
      this.encodePresentationPass(
        encoder,
        "Studio Engine Worker canonical restore presentation",
        this.presentationBindGroup,
        this.presentationBundleTuple,
      );
      this.timestampReadback?.encodeResolve(encoder, false);
      this.device.queue.submit([encoder.finish()]);
      this.timestampReadback?.scheduleReadback();
      this.submissions += 1;
      this.scheduleFence();
      return true;
    } catch {
      this.failClosed();
      return false;
    }
  }

  private encodeBrushBatchesDedup(
    brushPass: GPURenderPassEncoder,
    instanceBuffer: GPUBuffer | null,
    batchTriples: Int32Array,
    batchCount: number,
  ): void {
    if (!instanceBuffer) return;
    brushPass.setVertexBuffer(0, instanceBuffer);
    let boundKind = -1;
    for (let b = 0; b < batchCount; b += 1) {
      const base = b * 3;
      const kind = batchTriples[base]!;
      if (kind !== boundKind) {
        boundKind = kind;
        brushPass.setPipeline(
          kind === 1 ? this.resources.erasePipeline : this.resources.normalPipeline,
        );
      } else {
        this.pipelineSwitchesSaved += 1;
      }
      brushPass.draw(6, batchTriples[base + 2]!, 0, batchTriples[base + 1]!);
    }
  }

  private encodePresentationPass(
    encoder: GPUCommandEncoder,
    label: string,
    bindGroup: GPUBindGroup,
    bundleTuple: readonly [GPURenderBundle] | null,
  ): void {
    const timestampWrites = this.timestampQuerySet
      ? {
          querySet: this.timestampQuerySet,
          beginningOfPassWriteIndex: 2,
          endOfPassWriteIndex: 3,
        }
      : undefined;
    const presentationPass = encoder.beginRenderPass({
      label,
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: ZERO_CLEAR_COLOR,
          loadOp: "clear",
          storeOp: "store",
        },
      ],
      ...(timestampWrites ? { timestampWrites } : {}),
    });
    const maybeExecBundles = (
      presentationPass as Partial<Pick<GPURenderPassEncoder, "executeBundles">>
    ).executeBundles;
    if (bundleTuple !== null && typeof maybeExecBundles === "function") {
      maybeExecBundles.call(presentationPass, bundleTuple);
    } else {
      presentationPass.setPipeline(this.resources.presentationPipeline);
      presentationPass.setBindGroup(0, bindGroup);
      presentationPass.draw(3, 1, 0, 0);
    }
    presentationPass.end();
  }

  private executePackedCanonical(
    packed: Extract<ZeroAllocFramePackResult, { readonly status: "ready" }>,
  ): StudioEngineWebGpuBrushExecutionResult {
    if (!positiveSafeInteger(packed.requestSequence)) {
      return { status: "rejected", reason: "invalid-request-sequence" };
    }
    if (packed.requestSequence <= this.lastPresentedRequestSequence) {
      return { status: "rejected", reason: "stale-request-sequence" };
    }
    if (packed.resizeEpoch !== this.resizeEpoch) {
      return { status: "rejected", reason: "resize-epoch-mismatch" };
    }
    if (
      packed.mode === "append" &&
      (!this.hasRetainedBase ||
        !sameRasterRectCoords(
          this.retainedRasterRect,
          packed.rectX,
          packed.rectY,
          packed.rectWidth,
          packed.rectHeight,
        ))
    )
      return { status: "rejected", reason: "append-without-base" };
    if (
      !this.targetTexture ||
      !this.targetTextureView ||
      !this.canonicalClearPassDesc ||
      !this.canonicalLoadPassDesc ||
      !this.presentationBindGroup
    ) {
      this.failClosed();
      return { status: "rejected", reason: "runtime-failed" };
    }

    try {
      const instanceBuffer = this.ensureInstanceBuffer(packed.dabCount);
      if (packed.dabCount > 0 && !instanceBuffer) {
        throw new Error("WebGPU brush instance allocation failed");
      }
      const floats = packed.packedInstances;
      if (instanceBuffer && floats.byteLength > 0) {
        this.device.queue.writeBuffer(
          instanceBuffer,
          0,
          floats.buffer,
          floats.byteOffset,
          floats.byteLength,
        );
      }

      const encoder = this.device.createCommandEncoder({
        label: `Studio Engine Worker brush request ${packed.requestSequence}`,
      });
      this.cachedViewReuses += 1;
      const brushPass = encoder.beginRenderPass(
        packed.mode === "rebuild" ? this.canonicalClearPassDesc : this.canonicalLoadPassDesc,
      );
      this.encodeBrushBatchesDedup(
        brushPass,
        instanceBuffer,
        packed.batchTriples,
        packed.batchCount,
      );
      brushPass.end();

      this.encodePresentationPass(
        encoder,
        `Studio Engine Worker brush presentation ${packed.requestSequence}`,
        this.presentationBindGroup,
        this.presentationBundleTuple,
      );

      this.timestampReadback?.encodeResolve(encoder, true);
      this.device.queue.submit([encoder.finish()]);
      this.timestampReadback?.scheduleReadback();
      this.submissions += 1;
      this.scheduleFence();
      this.predictedScratchActive = false;
      this.hasRetainedBase = true;
      if (
        !sameRasterRectCoords(
          this.retainedRasterRect,
          packed.rectX,
          packed.rectY,
          packed.rectWidth,
          packed.rectHeight,
        )
      ) {
        this.retainedRasterRect = Object.freeze({
          x: packed.rectX,
          y: packed.rectY,
          width: packed.rectWidth,
          height: packed.rectHeight,
        });
      }
      this.lastPresentedRequestSequence = packed.requestSequence;
      return { status: "presented", receipt: this.buildReceipt(packed) };
    } catch {
      this.failClosed();
      return { status: "rejected", reason: "submission-failed" };
    }
  }

  private executePackedPredictedScratch(
    packed: Extract<ZeroAllocFramePackResult, { readonly status: "ready" }>,
  ): StudioEngineWebGpuBrushExecutionResult {
    if (!positiveSafeInteger(packed.requestSequence)) {
      return { status: "rejected", reason: "invalid-request-sequence" };
    }
    if (packed.resizeEpoch !== this.resizeEpoch) {
      return { status: "rejected", reason: "resize-epoch-mismatch" };
    }
    if (
      packed.mode === "append" &&
      (!this.hasRetainedBase ||
        !sameRasterRectCoords(
          this.retainedRasterRect,
          packed.rectX,
          packed.rectY,
          packed.rectWidth,
          packed.rectHeight,
        ))
    )
      return { status: "rejected", reason: "append-without-base" };
    if (!this.targetTexture) {
      this.failClosed();
      return { status: "rejected", reason: "runtime-failed" };
    }

    try {
      const scratchSurface = this.ensurePredictedScratchSurface();
      const instanceBuffer = this.ensureInstanceBuffer(packed.dabCount);
      if (packed.dabCount > 0 && !instanceBuffer) {
        throw new Error("WebGPU brush instance allocation failed");
      }
      const floats = packed.packedInstances;
      if (instanceBuffer && floats.byteLength > 0) {
        this.device.queue.writeBuffer(
          instanceBuffer,
          0,
          floats.buffer,
          floats.byteOffset,
          floats.byteLength,
        );
      }

      const encoder = this.device.createCommandEncoder({
        label: `Studio Engine Worker predicted scratch ${packed.requestSequence}`,
      });
      if (
        packed.mode === "append" &&
        typeof (encoder as Partial<GPUCommandEncoder>).copyTextureToTexture === "function"
      ) {
        encoder.copyTextureToTexture(
          { texture: this.targetTexture },
          { texture: scratchSurface.texture },
          { width: this.width, height: this.height, depthOrArrayLayers: 1 },
        );
      }

      this.cachedViewReuses += 1;
      const brushPass = encoder.beginRenderPass(
        packed.mode === "rebuild" ? scratchSurface.clearDesc : scratchSurface.loadDesc,
      );
      this.encodeBrushBatchesDedup(
        brushPass,
        instanceBuffer,
        packed.batchTriples,
        packed.batchCount,
      );
      brushPass.end();

      this.encodePresentationPass(
        encoder,
        `Studio Engine Worker predicted scratch presentation ${packed.requestSequence}`,
        scratchSurface.bindGroup,
        scratchSurface.bundleTuple,
      );

      this.timestampReadback?.encodeResolve(encoder, true);
      this.device.queue.submit([encoder.finish()]);
      this.timestampReadback?.scheduleReadback();
      this.submissions += 1;
      this.scheduleFence();
      this.predictedScratchActive = true;
      return { status: "presented", receipt: this.buildReceipt(packed) };
    } catch {
      this.failClosed();
      return { status: "rejected", reason: "submission-failed" };
    }
  }

  private buildReceipt(
    packed: Extract<ZeroAllocFramePackResult, { readonly status: "ready" }>,
  ): StudioEngineWebGpuBrushReceipt {
    return Object.freeze({
      kind: "studio-engine-webgpu-brush-receipt",
      revision: STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION,
      backend: "webgpu",
      requestSequence: packed.requestSequence,
      resizeEpoch: this.resizeEpoch,
      deviceEpoch: this.deviceEpoch,
      width: this.width,
      height: this.height,
      textureFormat: STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT,
      colorModel: STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL,
      workingColorSpace: STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE,
      inputColorEncoding: STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING,
      presentationColorSpace: STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE,
      mode: packed.mode,
      strokeId: packed.strokeId,
      loweringVersion: packed.loweringVersion,
      dabCount: packed.dabCount,
      batchCount: packed.batchCount,
      batchOrder: packed.batchOrder,
      planFingerprint: packed.planFingerprint,
      queueState: "submitted",
      complete: true,
    });
  }

  private ensurePredictedScratchSurface(): ScratchSurfaceCache {
    if (this.predictedScratchCache) return this.predictedScratchCache;
    const texture = this.device.createTexture({
      label: `Studio Engine Worker RGBA16F predicted scratch epoch ${this.resizeEpoch}`,
      size: { width: this.width, height: this.height, depthOrArrayLayers: 1 },
      format: STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT,
      usage:
        GPU_TEXTURE_RENDER_ATTACHMENT |
        GPU_TEXTURE_BINDING |
        GPU_TEXTURE_COPY_SRC |
        GPU_TEXTURE_COPY_DST,
    });
    const view = texture.createView();
    const bindGroup = this.device.createBindGroup({
      label: `Studio Engine Worker predicted scratch presentation bindings epoch ${this.resizeEpoch}`,
      layout: this.resources.presentationBindGroupLayout,
      entries: [{ binding: 0, resource: view }],
    });
    const passPair = buildFrozenBrushPassPair(
      view,
      `Studio Engine Worker RGBA16F predicted scratch epoch ${this.resizeEpoch}`,
      this.timestampQuerySet,
    );
    const bundle = tryRecordPresentationRenderBundle(
      this.device,
      this.canvasFormat,
      this.resources.presentationPipeline,
      bindGroup,
      `Studio Engine Worker predicted scratch bundle epoch ${this.resizeEpoch}`,
    );
    const cache: ScratchSurfaceCache = {
      texture,
      view,
      bindGroup,
      clearDesc: passPair.clearDesc,
      loadDesc: passPair.loadDesc,
      bundleTuple: bundle ? Object.freeze([bundle] as const) : null,
    };
    this.predictedScratchCache = cache;
    return cache;
  }

  public dispose(): void {
    if (this.status === "disposed") return;
    this.status = "disposed";
    this.releaseResources();
    safeUnconfigure(this.context);
    safeDestroyDevice(this.device, this.ownsDevice);
  }

  private ensureInstanceBuffer(required: number): GPUBuffer | null {
    if (required === 0) return null;
    if (this.instanceBuffer && this.instanceCapacity >= required) return this.instanceBuffer;
    const capacity = nextCapacity(required, this.maxDabs);
    const replacement = this.device.createBuffer({
      label: `Studio Engine Worker rich brush instances ${capacity}`,
      size: capacity * STUDIO_ENGINE_WEBGPU_BRUSH_INSTANCE_BYTES,
      usage: GPU_BUFFER_VERTEX | GPU_BUFFER_COPY_DST,
    });
    safeDestroyBuffer(this.instanceBuffer);
    this.instanceBuffer = replacement;
    this.instanceCapacity = capacity;
    this.instanceBufferAllocations += 1;
    return replacement;
  }

  private scheduleFence(): void {
    if (this.fencePending || this.status !== "ready") return;
    this.fencePending = true;
    const targetSubmission = this.submissions;
    void this.device.queue.onSubmittedWorkDone().then(
      () => {
        this.fencePending = false;
        if (this.status !== "ready") return;
        this.completedSubmissionSequence = Math.max(
          this.completedSubmissionSequence,
          targetSubmission,
        );
        if (this.completedSubmissionSequence < this.submissions) this.scheduleFence();
      },
      () => {
        this.fencePending = false;
        this.failClosed();
      },
    );
  }

  private handleDeviceLost(info: GPUDeviceLostInfo): void {
    if (this.status === "disposed" || this.status === "device-lost") return;
    this.status = "device-lost";
    if (this.deviceEpoch < Number.MAX_SAFE_INTEGER) this.deviceEpoch += 1;
    this.releaseResources();
    safeUnconfigure(this.context);
    this.onDeviceLost?.(info);
  }

  private failClosed(): void {
    if (this.status !== "ready") return;
    this.status = "failed";
    this.releaseResources();
    safeUnconfigure(this.context);
  }

  private releaseResources(): void {
    if (this.ownsDevice) disposeStudioWebGpuSpectralKmLut(this.device);
    safeDestroyBuffer(this.instanceBuffer);
    safeDestroyTexture(this.targetTexture);
    safeDestroyTexture(this.predictedScratchCache?.texture ?? null);
    this.timestampReadback?.destroy();
    safeDestroyQuerySet(this.timestampQuerySet);
    this.timestampReadback = null;
    this.timestampQuerySet = null;
    this.instanceBuffer = null;
    this.targetTexture = null;
    this.targetTextureView = null;
    this.canonicalClearPassDesc = null;
    this.canonicalLoadPassDesc = null;
    this.presentationBindGroup = null;
    this.presentationBundleTuple = null;
    this.predictedScratchCache = null;
    this.predictedScratchActive = false;
    this.instanceCapacity = 0;
    this.hasRetainedBase = false;
    this.retainedRasterRect = null;
  }
}
