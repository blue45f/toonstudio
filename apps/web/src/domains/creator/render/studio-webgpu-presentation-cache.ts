/**
 * WebGPU 프레젠테이션 서피스 설정 가드, 증분 스크래치 버퍼 풀, GPURenderBundle 캐시.
 *
 * 패닝·줌·깨끗한 카메라 프레임에서 중복 context.configure() 호출과
 * 프레임당 createBuffer/destroy, 반복 렌더 패스 인코딩 오버헤드를 제거한다.
 */

const GPU_BUFFER_COPY_DST = 0x08;

export interface StudioWebGpuConfiguredSurfaceState {
  context: GPUCanvasContext | null;
  device: GPUDevice | null;
  format: GPUTextureFormat | null;
  width: number;
  height: number;
}

export function createConfiguredSurfaceState(): StudioWebGpuConfiguredSurfaceState {
  return {
    context: null,
    device: null,
    format: null,
    width: 0,
    height: 0,
  };
}

export function resetConfiguredSurfaceState(state: StudioWebGpuConfiguredSurfaceState): void {
  state.context = null;
  state.device = null;
  state.format = null;
  state.width = 0;
  state.height = 0;
}

export function recordConfiguredSurfaceState(
  state: StudioWebGpuConfiguredSurfaceState,
  context: GPUCanvasContext,
  device: GPUDevice,
  format: GPUTextureFormat,
  width: number,
  height: number
): void {
  state.context = context;
  state.device = device;
  state.format = format;
  state.width = width;
  state.height = height;
}

export function ensureCanvasContextConfigured(
  state: StudioWebGpuConfiguredSurfaceState,
  context: GPUCanvasContext,
  configuration: GPUCanvasConfiguration,
  width: number,
  height: number
): boolean {
  if (
    state.context === context
    && state.device === configuration.device
    && state.format === configuration.format
    && state.width === width
    && state.height === height
  ) {
    return false;
  }
  context.configure(configuration);
  recordConfiguredSurfaceState(
    state,
    context,
    configuration.device,
    configuration.format,
    width,
    height
  );
  return true;
}

export interface StudioWebGpuScratchBufferSlot {
  buffer: GPUBuffer | null;
  byteCapacity: number;
}

export function createScratchBufferSlot(): StudioWebGpuScratchBufferSlot {
  return { buffer: null, byteCapacity: 0 };
}

export function safeDestroyGpuBuffer(buffer: GPUBuffer | null): void {
  if (!buffer) return;
  try {
    buffer.destroy();
  } catch {
    // A lost device may already have invalidated this buffer.
  }
}

export function safeDestroyGpuTexture(texture: GPUTexture | null): void {
  if (!texture) return;
  try {
    texture.destroy();
  } catch {
    // Lost-device and already-retired textures are both fully released states.
  }
}

export function safeDestroyGpuDevice(device: GPUDevice | null): void {
  if (!device) return;
  try {
    device.destroy();
  } catch {
    // A lost/already-destroyed device is already released.
  }
}

export function safeUnconfigureCanvasContext(context: GPUCanvasContext | null): void {
  if (!context || typeof context.unconfigure !== "function") return;
  try {
    context.unconfigure();
  } catch {
    // Some implementations throw after device loss; cleanup remains complete without this call.
  }
}

export function releaseScratchBufferSlot(slot: StudioWebGpuScratchBufferSlot): void {
  const buffer = slot.buffer;
  slot.buffer = null;
  slot.byteCapacity = 0;
  safeDestroyGpuBuffer(buffer);
}

function nextPowerOfTwoAtLeast(required: number, minimum: number): number {
  let capacity = Math.max(4, minimum);
  while (capacity < required) capacity *= 2;
  return capacity;
}

export interface StudioWebGpuBufferUploadResult {
  readonly buffer: GPUBuffer;
  readonly pooled: boolean;
}

export function writeGrowableGpuScratchBuffer(
  slot: StudioWebGpuScratchBufferSlot,
  device: GPUDevice,
  options: {
    readonly label: string;
    readonly baseUsage: number;
    readonly minBytes: number;
    readonly data: ArrayBufferView;
    readonly byteLength?: number;
  }
): StudioWebGpuBufferUploadResult {
  const byteLength = options.byteLength ?? options.data.byteLength;
  const writeBuffer = (device.queue as { readonly writeBuffer?: GPUQueue["writeBuffer"] })
    .writeBuffer;
  if (typeof writeBuffer === "function") {
    if (!slot.buffer || slot.byteCapacity < byteLength) {
      const nextCapacity = nextPowerOfTwoAtLeast(byteLength, options.minBytes);
      const nextBuffer = device.createBuffer({
        label: options.label,
        size: nextCapacity,
        usage: options.baseUsage | GPU_BUFFER_COPY_DST,
      });
      safeDestroyGpuBuffer(slot.buffer);
      slot.buffer = nextBuffer;
      slot.byteCapacity = nextCapacity;
    }
    writeBuffer.call(
      device.queue,
      slot.buffer,
      0,
      options.data.buffer,
      options.data.byteOffset,
      byteLength
    );
    return { buffer: slot.buffer, pooled: true };
  }

  const ephemeral = device.createBuffer({
    label: options.label,
    size: byteLength,
    usage: options.baseUsage,
    mappedAtCreation: true,
  });
  new Uint8Array(ephemeral.getMappedRange()).set(
    new Uint8Array(options.data.buffer, options.data.byteOffset, byteLength)
  );
  ephemeral.unmap();
  return { buffer: ephemeral, pooled: false };
}

export interface StudioWebGpuPresentationBundleDraw {
  readonly bindGroup: GPUBindGroup;
  readonly texture: GPUTexture;
  readonly firstVertex: number;
  readonly vertexCount: number;
  readonly textureIndex?: number;
}

interface CachedPresentationBundleEntry {
  readonly device: GPUDevice;
  readonly pipeline: GPURenderPipeline;
  readonly format: GPUTextureFormat;
  readonly vertexBuffer: GPUBuffer;
  readonly draws: readonly StudioWebGpuPresentationBundleDraw[];
  readonly bundle: GPURenderBundle;
}

function samePresentationBundleDraws(
  left: readonly StudioWebGpuPresentationBundleDraw[],
  right: readonly StudioWebGpuPresentationBundleDraw[]
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (
      a.bindGroup !== b.bindGroup
      || a.texture !== b.texture
      || a.firstVertex !== b.firstVertex
      || a.vertexCount !== b.vertexCount
      || a.textureIndex !== b.textureIndex
    ) {
      return false;
    }
  }
  return true;
}

export class StudioWebGpuPresentationBundleCache {
  private cached: CachedPresentationBundleEntry | null = null;

  public clear(): void {
    this.cached = null;
  }

  public encodePass(input: {
    readonly pass: GPURenderPassEncoder;
    readonly device: GPUDevice;
    readonly pipeline: GPURenderPipeline;
    readonly format: GPUTextureFormat;
    readonly vertexBuffer: GPUBuffer | null;
    readonly draws: readonly StudioWebGpuPresentationBundleDraw[];
    readonly bundleLabel: string;
  }): void {
    const { pass, device, pipeline, format, vertexBuffer, draws, bundleLabel } = input;
    if (!vertexBuffer || draws.length === 0) return;
    const createBundleEncoder = (
      device as { readonly createRenderBundleEncoder?: GPUDevice["createRenderBundleEncoder"] }
    ).createRenderBundleEncoder;
    const executeBundles = (
      pass as { readonly executeBundles?: GPURenderPassEncoder["executeBundles"] }
    ).executeBundles;
    if (typeof createBundleEncoder === "function" && typeof executeBundles === "function") {
      if (
        !this.cached
        || this.cached.device !== device
        || this.cached.pipeline !== pipeline
        || this.cached.format !== format
        || this.cached.vertexBuffer !== vertexBuffer
        || !samePresentationBundleDraws(this.cached.draws, draws)
      ) {
        const encoder = createBundleEncoder.call(device, {
          label: bundleLabel,
          colorFormats: [format],
        });
        encoder.setPipeline(pipeline);
        encoder.setVertexBuffer(0, vertexBuffer);
        for (const draw of draws) {
          encoder.setBindGroup(0, draw.bindGroup);
          encoder.draw(draw.vertexCount, 1, draw.firstVertex, 0);
        }
        const bundle = encoder.finish({ label: bundleLabel });
        this.cached = {
          device,
          pipeline,
          format,
          vertexBuffer,
          draws: draws.map((draw) => ({ ...draw })),
          bundle,
        };
      }
      executeBundles.call(pass, [this.cached.bundle]);
      return;
    }

    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0, vertexBuffer);
    for (const draw of draws) {
      pass.setBindGroup(0, draw.bindGroup);
      pass.draw(draw.vertexCount, 1, draw.firstVertex, 0);
    }
  }
}
