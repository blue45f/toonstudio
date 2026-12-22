/**
 * 영속 WebGPU 디바이스 컴퓨트 풀(`StudioWebGpuDeviceComputePool`).
 *
 * - `WeakMap<object, StudioWebGpuDeviceComputePool>`으로 `GPUDevice`별 셰이더 모듈·컴퓨트 파이프라인 캐시,
 *   2의 거듭제곱 버킷형 재사용 버퍼 풀(최소 256B, 버킷·총 유휴 VRAM 상한), 영속 출력 슬롯,
 *   `device.lost` 단일 부착 자동 정리(resolve/reject 처리, 미처리 rejection 0건) 및 손실 디바이스 fail-closed 격리를 제공한다.
 */

export const STUDIO_WEBGPU_BUFFER_USAGE = Object.freeze({
  MAP_READ: 0x0001, MAP_WRITE: 0x0002, COPY_SRC: 0x0004, COPY_DST: 0x0008,
  INDEX: 0x0010, VERTEX: 0x0020, UNIFORM: 0x0040, STORAGE: 0x0080, INDIRECT: 0x0100, QUERY_RESOLVE: 0x0200,
} as const);
export const STUDIO_WEBGPU_MAP_MODE = Object.freeze({ READ: 0x0001, WRITE: 0x0002 } as const);
export const STUDIO_WEBGPU_POOL_MIN_BUCKET_BYTES = 256 as const;
export const STUDIO_WEBGPU_POOL_DEFAULT_MAX_BUFFERS_PER_BUCKET = 12 as const;
export const STUDIO_WEBGPU_POOL_DEFAULT_MAX_IDLE_BYTES = 128 * 1024 * 1024;

export interface StudioWebGpuResolvedBufferUsage {
  readonly MAP_READ: number; readonly COPY_SRC: number; readonly COPY_DST: number;
  readonly UNIFORM: number; readonly STORAGE: number; readonly INDIRECT: number; readonly MAP_MODE_READ: number;
}
export interface StudioWebGpuPoolLimitsLike {
  readonly maxBufferSize?: number; readonly maxStorageBufferBindingSize?: number; readonly maxStorageBuffersPerShaderStage?: number;
  readonly maxComputeWorkgroupSizeX?: number; readonly maxComputeWorkgroupSizeY?: number;
  readonly maxComputeInvocationsPerWorkgroup?: number; readonly maxComputeWorkgroupsPerDimension?: number;
}
export interface StudioWebGpuPoolBufferLike {
  readonly size?: number; readonly usage?: number;
  mapAsync?: (mode: number, offset?: number, size?: number) => Promise<void>;
  getMappedRange?: (offset?: number, size?: number) => ArrayBuffer; unmap?: () => void; destroy: () => void;
}
export interface StudioWebGpuPoolPipelineLike { readonly label?: string; getBindGroupLayout: (index: number) => unknown; }
export interface StudioWebGpuComputePipelineDeviceLike<TModule = unknown, TPipeline extends StudioWebGpuPoolPipelineLike = StudioWebGpuPoolPipelineLike, TEntryPoint extends string = string> {
  readonly lost?: Promise<unknown>; readonly limits?: StudioWebGpuPoolLimitsLike;
  createShaderModule: (descriptor: { readonly label?: string; readonly code: string }) => TModule;
  createComputePipeline?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: TModule; readonly entryPoint: TEntryPoint } }) => TPipeline;
  createComputePipelineAsync?: (descriptor: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: TModule; readonly entryPoint: TEntryPoint } }) => Promise<TPipeline>;
}
export interface StudioWebGpuBufferDeviceLike<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> {
  readonly lost?: Promise<unknown>; readonly limits?: StudioWebGpuPoolLimitsLike;
  createBuffer: (descriptor: { readonly label: string; readonly size: number; readonly usage: number }) => TBuffer;
}
export interface StudioWebGpuQueueWriteLike<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> {
  writeBuffer: (buffer: TBuffer, bufferOffset: number, data: ArrayBuffer | ArrayBufferView<ArrayBuffer>) => void;
}
export interface StudioWebGpuDevicePoolConfig {
  readonly minBucketBytes?: number; readonly maxBuffersPerBucket?: number; readonly maxIdleBytes?: number; readonly onDeviceLost?: (reason: unknown) => void;
}
export interface StudioWebGpuCachedPipelineDescriptor<TEntryPoint extends string = string> { readonly wgsl: string; readonly entryPoint: TEntryPoint; readonly label?: string; readonly shaderKey?: string; }
export interface StudioWebGpuCachedPipelineResult<TPipeline extends StudioWebGpuPoolPipelineLike = StudioWebGpuPoolPipelineLike, TModule = unknown> { readonly pipeline: TPipeline; readonly shaderModule: TModule; readonly warmPipelineHit: boolean; readonly shaderModuleHit: boolean; }
export interface StudioWebGpuPooledBufferLease<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> { readonly buffer: TBuffer; readonly bucketBytes: number; readonly requestedBytes: number; readonly usage: number; readonly reused: boolean; release(discard?: boolean): void; }
export interface StudioWebGpuPersistentOutputResult<TBuffer extends StudioWebGpuPoolBufferLike = StudioWebGpuPoolBufferLike> { readonly buffer: TBuffer; readonly bucketBytes: number; readonly requestedBytes: number; readonly usage: number; readonly reused: boolean; readonly slotKey: string; }
export interface StudioWebGpuDevicePoolStats {
  readonly pipelineHits: number; readonly pipelineMisses: number; readonly shaderModuleHits: number; readonly shaderModuleMisses: number;
  readonly bufferHits: number; readonly bufferMisses: number; readonly bufferEvictions: number; readonly bufferDiscards: number;
  readonly activeBuffers: number; readonly idleBuffers: number; readonly activeBytes: number; readonly idleBytes: number;
  readonly peakPooledBytes: number; readonly peakIdleBytes: number; readonly persistentSlotCount: number; readonly persistentBytes: number;
  readonly deviceLostDisposals: number; readonly disposed: boolean;
}

interface CachedPipelineEntry { readonly wgsl: string; readonly entryPoint: string; readonly shaderModule: unknown; readonly pipeline: StudioWebGpuPoolPipelineLike; }
interface TrackedBufferMeta { readonly bucketKey: string; readonly usage: number; readonly bucketBytes: number; active: boolean; destroyed: boolean; }
interface IdleBufferNode { readonly buffer: StudioWebGpuPoolBufferLike; readonly meta: TrackedBufferMeta; lastUsedSeq: number; }
interface PersistentSlotEntry { readonly buffer: StudioWebGpuPoolBufferLike; readonly usage: number; readonly bucketBytes: number; }

/** 호스트 `GPUBufferUsage`/`GPUMapMode` 또는 WebGPU 표준 비트마스크를 해석한다. */
export function resolveStudioWebGpuBufferUsage(): StudioWebGpuResolvedBufferUsage {
  const host = globalThis as unknown as {
    readonly GPUBufferUsage?: Partial<Record<keyof typeof STUDIO_WEBGPU_BUFFER_USAGE, number>>;
    readonly GPUMapMode?: { readonly READ?: number };
  };
  const g = host.GPUBufferUsage; const u = STUDIO_WEBGPU_BUFFER_USAGE;
  return Object.freeze({
    MAP_READ: g?.MAP_READ ?? u.MAP_READ, COPY_SRC: g?.COPY_SRC ?? u.COPY_SRC, COPY_DST: g?.COPY_DST ?? u.COPY_DST,
    UNIFORM: g?.UNIFORM ?? u.UNIFORM, STORAGE: g?.STORAGE ?? u.STORAGE, INDIRECT: g?.INDIRECT ?? u.INDIRECT,
    MAP_MODE_READ: host.GPUMapMode?.READ ?? STUDIO_WEBGPU_MAP_MODE.READ,
  });
}

/** WebGPU `writeBuffer`/`copyBufferToBuffer`/`mapAsync` 요구사항에 맞춰 4바이트 배수로 올림한다. */
export const alignWebGpuBufferBytes = (bytes: number): number => (!Number.isFinite(bytes) || bytes <= 4 ? 4 : Math.ceil(bytes / 4) * 4);

/** 최소 버킷 크기(기본 256B) 이상인 가장 작은 2의 거듭제곱 버킷 크기를 계산한다. */
export function computePowerOfTwoBucketBytes(minBytes: number, minBucketBytes: number = STUDIO_WEBGPU_POOL_MIN_BUCKET_BYTES): number {
  const aligned = Math.max(Math.max(4, alignWebGpuBufferBytes(minBucketBytes)), alignWebGpuBufferBytes(minBytes));
  let bucket = 1; while (bucket < aligned) bucket *= 2; return bucket;
}
function safeDestroyBuffer(buffer: StudioWebGpuPoolBufferLike): void {
  try { buffer.destroy(); } catch { /* 이미 해제되거나 device.lost 상태인 버퍼 정리는 무시한다. */ }
}
/** `queue.writeBuffer`에 4바이트 배수 정렬된 페이로드를 기록한다(정렬된 `ArrayBuffer` 입력은 무복사). */
export function writeAlignedWebGpuBuffer<TBuffer extends StudioWebGpuPoolBufferLike>(
  queue: StudioWebGpuQueueWriteLike<TBuffer>, buffer: TBuffer, data: ArrayBuffer | ArrayBufferView, bufferOffset = 0,
): number {
  const alignedOffset = Math.max(0, Math.floor(bufferOffset / 4) * 4);
  if (data instanceof ArrayBuffer && data.byteLength % 4 === 0) { queue.writeBuffer(buffer, alignedOffset, data); return data.byteLength; }
  if (!(data instanceof ArrayBuffer) && data.buffer instanceof ArrayBuffer && data.byteLength % 4 === 0) {
    queue.writeBuffer(buffer, alignedOffset, new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); return data.byteLength;
  }
  const src = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const padded = new Uint8Array(alignWebGpuBufferBytes(src.byteLength));
  padded.set(src); queue.writeBuffer(buffer, alignedOffset, padded); return padded.byteLength;
}
/** `MAP_READ | COPY_DST` 스테이징 버퍼를 안전하게 `mapAsync` → 복사 → `unmap()` 한다. */
export async function readbackWebGpuBufferBytes(
  stagingBuffer: StudioWebGpuPoolBufferLike, byteLength: number, mapModeRead: number = resolveStudioWebGpuBufferUsage().MAP_MODE_READ,
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof stagingBuffer.mapAsync !== "function" || typeof stagingBuffer.getMappedRange !== "function") {
    throw new Error("스테이징 버퍼에 mapAsync/getMappedRange가 구현되어 있지 않습니다.");
  }
  if (byteLength <= 0) return new Uint8Array(0);
  const alignedBytes = alignWebGpuBufferBytes(byteLength);
  await stagingBuffer.mapAsync(mapModeRead, 0, alignedBytes);
  try { const out = new Uint8Array(byteLength); out.set(new Uint8Array(stagingBuffer.getMappedRange(0, alignedBytes), 0, byteLength)); return out; }
  finally { stagingBuffer.unmap?.(); }
}
async function compileComputePipeline<TModule, TPipeline extends StudioWebGpuPoolPipelineLike, TEntryPoint extends string>(
  device: StudioWebGpuComputePipelineDeviceLike<TModule, TPipeline, TEntryPoint>, shaderModule: TModule, label: string, entryPoint: TEntryPoint,
): Promise<TPipeline> {
  const desc = { label, layout: "auto" as const, compute: { module: shaderModule, entryPoint } };
  const pipeline = device.createComputePipelineAsync ? await device.createComputePipelineAsync(desc) : device.createComputePipeline ? device.createComputePipeline(desc) : null;
  if (!pipeline) throw new Error("WebGPU 장치에 createComputePipeline(Async) API가 없습니다.");
  return pipeline;
}

/** 단일 `GPUDevice` 인스턴스에 귀속되는 영속 컴퓨트 파이프라인·버퍼 링 풀. */
export class StudioWebGpuDeviceComputePool {
  private minBucketBytes: number; private maxBuffersPerBucket: number; private maxIdleBytes: number;
  private disposed = false; private lruClock = 0; private deviceLostDisposals = 0;
  private readonly shaderModules = new Map<string, unknown>();
  private readonly pipelines = new Map<string, CachedPipelineEntry>();
  private readonly pendingPipelines = new Map<string, Promise<CachedPipelineEntry>>();
  private readonly idleBuckets = new Map<string, IdleBufferNode[]>();
  private readonly activeBufferSet = new Set<StudioWebGpuPoolBufferLike>();
  private readonly bufferMeta = new WeakMap<StudioWebGpuPoolBufferLike, TrackedBufferMeta>();
  private readonly persistentSlots = new Map<string, PersistentSlotEntry>();
  private pipelineHits = 0; private pipelineMisses = 0; private shaderModuleHits = 0; private shaderModuleMisses = 0;
  private bufferHits = 0; private bufferMisses = 0; private bufferEvictions = 0; private bufferDiscards = 0;
  private activeBuffers = 0; private idleBuffers = 0; private activeBytes = 0; private idleBytes = 0;
  private peakPooledBytes = 0; private peakIdleBytes = 0; private persistentBytes = 0;

  public constructor(config: StudioWebGpuDevicePoolConfig = {}) {
    this.minBucketBytes = Math.max(4, alignWebGpuBufferBytes(config.minBucketBytes ?? STUDIO_WEBGPU_POOL_MIN_BUCKET_BYTES));
    this.maxBuffersPerBucket = Math.max(0, Math.floor(config.maxBuffersPerBucket ?? STUDIO_WEBGPU_POOL_DEFAULT_MAX_BUFFERS_PER_BUCKET));
    this.maxIdleBytes = Math.max(0, Math.floor(config.maxIdleBytes ?? STUDIO_WEBGPU_POOL_DEFAULT_MAX_IDLE_BYTES));
  }
  public isDisposed(): boolean { return this.disposed; }
  public recordDeviceLostDisposal(): void { this.deviceLostDisposals += 1; }
  private assertActive(op: string): void { if (this.disposed) throw new Error(`해제된 WebGPU 디바이스 풀에서 ${op}할 수 없습니다.`); }
  private recordPeaks(): void {
    const totalPooled = this.activeBytes + this.idleBytes + this.persistentBytes;
    if (totalPooled > this.peakPooledBytes) this.peakPooledBytes = totalPooled;
    if (this.idleBytes > this.peakIdleBytes) this.peakIdleBytes = this.idleBytes;
  }
  public configure(config: StudioWebGpuDevicePoolConfig): void {
    this.assertActive("설정을 변경");
    if (config.minBucketBytes !== undefined) this.minBucketBytes = Math.max(4, alignWebGpuBufferBytes(config.minBucketBytes));
    if (config.maxBuffersPerBucket !== undefined) this.maxBuffersPerBucket = Math.max(0, Math.floor(config.maxBuffersPerBucket));
    if (config.maxIdleBytes !== undefined) this.maxIdleBytes = Math.max(0, Math.floor(config.maxIdleBytes));
    this.enforceIdleCaps(); this.recordPeaks();
  }

  public async acquirePipeline<TModule, TPipeline extends StudioWebGpuPoolPipelineLike, TEntryPoint extends string>(
    device: StudioWebGpuComputePipelineDeviceLike<TModule, TPipeline, TEntryPoint>,
    cacheKey: string, descriptor: StudioWebGpuCachedPipelineDescriptor<TEntryPoint>,
  ): Promise<StudioWebGpuCachedPipelineResult<TPipeline, TModule>> {
    this.assertActive("파이프라인을 요청");
    const existing = this.pipelines.get(cacheKey);
    if (existing && existing.wgsl === descriptor.wgsl && existing.entryPoint === descriptor.entryPoint) {
      this.pipelineHits += 1;
      return { pipeline: existing.pipeline as TPipeline, shaderModule: existing.shaderModule as TModule, warmPipelineHit: true, shaderModuleHit: true };
    }
    const pendingKey = `${cacheKey}::${descriptor.entryPoint}`;
    const inFlight = this.pendingPipelines.get(pendingKey);
    if (inFlight) {
      const resolved = await inFlight; this.assertActive("파이프라인을 요청"); this.pipelineHits += 1;
      return { pipeline: resolved.pipeline as TPipeline, shaderModule: resolved.shaderModule as TModule, warmPipelineHit: true, shaderModuleHit: true };
    }
    this.pipelineMisses += 1;
    const shaderKey = descriptor.shaderKey ?? descriptor.wgsl;
    let shaderModule = this.shaderModules.get(shaderKey);
    const shaderModuleHit = shaderModule !== undefined;
    if (!shaderModuleHit) {
      this.shaderModuleMisses += 1;
      shaderModule = device.createShaderModule({ label: `${descriptor.label ?? cacheKey}:shader`, code: descriptor.wgsl });
      this.shaderModules.set(shaderKey, shaderModule);
    } else this.shaderModuleHits += 1;
    const buildPromise = (async (): Promise<CachedPipelineEntry> => {
      const pipeline = await compileComputePipeline(device, shaderModule as TModule, descriptor.label ?? cacheKey, descriptor.entryPoint);
      const entry: CachedPipelineEntry = { wgsl: descriptor.wgsl, entryPoint: descriptor.entryPoint, shaderModule, pipeline };
      if (!this.disposed) this.pipelines.set(cacheKey, entry);
      return entry;
    })();
    this.pendingPipelines.set(pendingKey, buildPromise);
    try {
      const built = await buildPromise; this.assertActive("파이프라인을 요청");
      return { pipeline: built.pipeline as TPipeline, shaderModule: built.shaderModule as TModule, warmPipelineHit: false, shaderModuleHit };
    } finally { this.pendingPipelines.delete(pendingKey); }
  }

  private resolveBucketBytes(device: StudioWebGpuBufferDeviceLike, usage: number, minBytes: number): number {
    const alignedMin = alignWebGpuBufferBytes(minBytes);
    let bucketBytes = computePowerOfTwoBucketBytes(alignedMin, this.minBucketBytes);
    const clampTo = (limit: number | undefined) => {
      if (typeof limit === "number" && Number.isFinite(limit) && alignedMin <= limit && bucketBytes > limit) bucketBytes = Math.max(alignedMin, Math.floor(limit / 4) * 4);
    };
    clampTo(device.limits?.maxBufferSize);
    if ((usage & STUDIO_WEBGPU_BUFFER_USAGE.STORAGE) !== 0) clampTo(device.limits?.maxStorageBufferBindingSize);
    return bucketBytes;
  }
  private popIdleBuffer(bucketKey: string): IdleBufferNode | null {
    const bucket = this.idleBuckets.get(bucketKey); const node = bucket?.pop();
    if (!node) return null;
    if (bucket && bucket.length === 0) this.idleBuckets.delete(bucketKey);
    this.idleBuffers -= 1; this.idleBytes -= node.meta.bucketBytes; return node;
  }
  private evictNode(node: IdleBufferNode): void {
    node.meta.destroyed = true; this.idleBuffers -= 1; this.idleBytes -= node.meta.bucketBytes; this.bufferEvictions += 1; safeDestroyBuffer(node.buffer);
  }

  public acquireBuffer<TBuffer extends StudioWebGpuPoolBufferLike>(
    device: StudioWebGpuBufferDeviceLike<TBuffer>, usage: number, minBytes: number, label = "studio-webgpu-pooled-buffer",
  ): StudioWebGpuPooledBufferLease<TBuffer> {
    this.assertActive("버퍼를 할당");
    const bucketBytes = this.resolveBucketBytes(device, usage, minBytes);
    const bucketKey = `${usage}:${bucketBytes}`;
    const idleNode = this.popIdleBuffer(bucketKey);
    let buffer: TBuffer; let meta: TrackedBufferMeta; let reused = false;
    if (idleNode) { buffer = idleNode.buffer as TBuffer; meta = idleNode.meta; meta.active = true; reused = true; this.bufferHits += 1; }
    else {
      buffer = device.createBuffer({ label, size: bucketBytes, usage });
      meta = { bucketKey, usage, bucketBytes, active: true, destroyed: false };
      this.bufferMeta.set(buffer, meta); this.bufferMisses += 1;
    }
    this.activeBufferSet.add(buffer); this.activeBuffers += 1; this.activeBytes += meta.bucketBytes; this.recordPeaks();
    return Object.freeze({
      buffer, bucketBytes: meta.bucketBytes, requestedBytes: alignWebGpuBufferBytes(minBytes), usage, reused,
      release: (discard = false) => { this.releaseBuffer(buffer, discard); },
    });
  }

  public releaseBuffer(buffer: StudioWebGpuPoolBufferLike, discard = false): void {
    const meta = this.bufferMeta.get(buffer);
    if (!meta || !meta.active || meta.destroyed) return;
    meta.active = false; this.activeBufferSet.delete(buffer);
    this.activeBuffers = Math.max(0, this.activeBuffers - 1); this.activeBytes = Math.max(0, this.activeBytes - meta.bucketBytes);
    if (this.disposed || discard || this.maxBuffersPerBucket === 0 || this.maxIdleBytes === 0 || meta.bucketBytes > this.maxIdleBytes) {
      meta.destroyed = true; this.bufferDiscards += 1; safeDestroyBuffer(buffer); return;
    }
    let bucket = this.idleBuckets.get(meta.bucketKey);
    if (!bucket) { bucket = []; this.idleBuckets.set(meta.bucketKey, bucket); }
    if (bucket.length >= this.maxBuffersPerBucket) { const oldest = bucket.shift(); if (oldest) this.evictNode(oldest); }
    this.lruClock += 1; bucket.push({ buffer, meta, lastUsedSeq: this.lruClock });
    this.idleBuffers += 1; this.idleBytes += meta.bucketBytes;
    this.enforceIdleCaps(); this.recordPeaks();
  }

  public acquirePersistentOutput<TBuffer extends StudioWebGpuPoolBufferLike>(
    device: StudioWebGpuBufferDeviceLike<TBuffer>, slotKey: string, usage: number, minBytes: number, label = `studio-webgpu-slot:${slotKey}`,
  ): StudioWebGpuPersistentOutputResult<TBuffer> {
    this.assertActive("영속 슬롯 버퍼를 요청");
    const neededBucket = this.resolveBucketBytes(device, usage, minBytes);
    const existing = this.persistentSlots.get(slotKey);
    if (existing && existing.usage === usage && existing.bucketBytes >= neededBucket && existing.bucketBytes <= Math.max(this.minBucketBytes, neededBucket * 4)) {
      this.bufferHits += 1;
      return Object.freeze({ buffer: existing.buffer as TBuffer, bucketBytes: existing.bucketBytes, requestedBytes: alignWebGpuBufferBytes(minBytes), usage, reused: true, slotKey });
    }
    if (existing) {
      this.persistentSlots.delete(slotKey); this.persistentBytes = Math.max(0, this.persistentBytes - existing.bucketBytes);
      safeDestroyBuffer(existing.buffer); this.bufferEvictions += 1;
    }
    const idleNode = this.popIdleBuffer(`${usage}:${neededBucket}`);
    let buffer: TBuffer; let reused = false;
    if (idleNode) { this.bufferMeta.delete(idleNode.buffer); buffer = idleNode.buffer as TBuffer; reused = true; this.bufferHits += 1; }
    else { buffer = device.createBuffer({ label, size: neededBucket, usage }); this.bufferMisses += 1; }
    this.persistentSlots.set(slotKey, { buffer, usage, bucketBytes: neededBucket });
    this.persistentBytes += neededBucket; this.recordPeaks();
    return Object.freeze({ buffer, bucketBytes: neededBucket, requestedBytes: alignWebGpuBufferBytes(minBytes), usage, reused, slotKey });
  }

  public invalidatePersistentOutput(slotKey: string, destroyBuffer = true): boolean {
    const existing = this.persistentSlots.get(slotKey);
    if (!existing) return false;
    this.persistentSlots.delete(slotKey); this.persistentBytes = Math.max(0, this.persistentBytes - existing.bucketBytes);
    if (destroyBuffer) { safeDestroyBuffer(existing.buffer); this.bufferDiscards += 1; }
    return true;
  }

  private enforceIdleCaps(): void {
    for (const [key, bucket] of this.idleBuckets.entries()) {
      while (bucket.length > this.maxBuffersPerBucket) { const oldest = bucket.shift(); if (oldest) this.evictNode(oldest); }
      if (bucket.length === 0) this.idleBuckets.delete(key);
    }
    while (this.idleBytes > this.maxIdleBytes && this.idleBuffers > 0) {
      let oldestKey: string | null = null; let oldestIdx = -1; let oldestSeq = Infinity;
      for (const [key, nodes] of this.idleBuckets.entries()) {
        for (let i = 0; i < nodes.length; i += 1) {
          const node = nodes[i];
          if (node && node.lastUsedSeq < oldestSeq) { oldestSeq = node.lastUsedSeq; oldestKey = key; oldestIdx = i; }
        }
      }
      if (oldestKey === null || oldestIdx < 0) break;
      const bucket = this.idleBuckets.get(oldestKey); const removed = bucket?.splice(oldestIdx, 1)[0];
      if (bucket && bucket.length === 0) this.idleBuckets.delete(oldestKey);
      if (!removed) break;
      this.evictNode(removed);
    }
  }

  public getStats(): StudioWebGpuDevicePoolStats {
    return Object.freeze({
      pipelineHits: this.pipelineHits, pipelineMisses: this.pipelineMisses, shaderModuleHits: this.shaderModuleHits, shaderModuleMisses: this.shaderModuleMisses,
      bufferHits: this.bufferHits, bufferMisses: this.bufferMisses, bufferEvictions: this.bufferEvictions, bufferDiscards: this.bufferDiscards,
      activeBuffers: this.activeBuffers, idleBuffers: this.idleBuffers, activeBytes: this.activeBytes, idleBytes: this.idleBytes,
      peakPooledBytes: this.peakPooledBytes, peakIdleBytes: this.peakIdleBytes, persistentSlotCount: this.persistentSlots.size, persistentBytes: this.persistentBytes,
      deviceLostDisposals: this.deviceLostDisposals, disposed: this.disposed,
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const buf of this.activeBufferSet) {
      const meta = this.bufferMeta.get(buf); if (meta) { meta.active = false; meta.destroyed = true; }
      safeDestroyBuffer(buf);
    }
    this.activeBufferSet.clear(); this.activeBuffers = 0; this.activeBytes = 0;
    for (const bucket of this.idleBuckets.values()) for (const node of bucket) { node.meta.destroyed = true; safeDestroyBuffer(node.buffer); }
    this.idleBuckets.clear(); this.idleBuffers = 0; this.idleBytes = 0;
    for (const slot of this.persistentSlots.values()) safeDestroyBuffer(slot.buffer);
    this.persistentSlots.clear(); this.persistentBytes = 0;
    this.shaderModules.clear(); this.pipelines.clear(); this.pendingPipelines.clear();
  }
}

const deviceComputePools = new WeakMap<object, StudioWebGpuDeviceComputePool>();
const deviceLostHooked = new WeakSet<object>();
const lostDevices = new WeakSet<object>();
const deviceLostCallbacks = new WeakMap<object, Set<(reason: unknown) => void>>();
let totalDeviceLostDisposals = 0;

function attachDeviceLostCleanup(device: object & { readonly lost?: unknown }): void {
  if (deviceLostHooked.has(device)) return;
  let lostThenable: PromiseLike<unknown> | null = null;
  try {
    const lost = device.lost;
    if (lost && (typeof lost === "object" || typeof lost === "function") && typeof (lost as { readonly then?: unknown }).then === "function") lostThenable = lost as PromiseLike<unknown>;
  } catch { return; }
  if (!lostThenable) return;
  deviceLostHooked.add(device);
  const handleLost = (reason: unknown): void => {
    lostDevices.add(device);
    const callbacks = deviceLostCallbacks.get(device); deviceLostCallbacks.delete(device);
    const activePool = deviceComputePools.get(device);
    if (activePool) { totalDeviceLostDisposals += 1; activePool.recordDeviceLostDisposal(); disposeStudioWebGpuDevicePool(device); }
    if (callbacks) for (const cb of callbacks) { try { cb(reason); } catch { /* 콜백 예외를 격리한다. */ } }
  };
  try { void Promise.resolve(lostThenable).then(handleLost, handleLost); } catch { handleLost(undefined); }
}

/** `GPUDevice`별 영속 컴퓨트 풀을 조회·생성하고 `device.lost` 단일 정리를 연결한다. */
export function getStudioWebGpuDeviceComputePool(
  device: object & { readonly lost?: Promise<unknown> }, config?: StudioWebGpuDevicePoolConfig,
): StudioWebGpuDeviceComputePool {
  if (lostDevices.has(device)) throw new Error("손실(device.lost)된 WebGPU 디바이스에서는 컴퓨트 풀을 사용할 수 없습니다. 새 GPUDevice로 교체하세요.");
  let pool = deviceComputePools.get(device);
  if (!pool) { pool = new StudioWebGpuDeviceComputePool(config); deviceComputePools.set(device, pool); attachDeviceLostCleanup(device); }
  else {
    if (pool.isDisposed()) throw new Error("이미 해제된 WebGPU 디바이스 풀에는 추가 요청을 수행할 수 없습니다.");
    if (config) pool.configure(config);
  }
  if (config?.onDeviceLost) {
    let callbacks = deviceLostCallbacks.get(device);
    if (!callbacks) { callbacks = new Set(); deviceLostCallbacks.set(device, callbacks); }
    callbacks.add(config.onDeviceLost);
  }
  return pool;
}

export const getOrCreateStudioWebGpuComputeDevicePool = getStudioWebGpuDeviceComputePool;
export const configureStudioWebGpuDevicePool = getStudioWebGpuDeviceComputePool;
export const acquireCachedComputePipeline = <TModule, TPipeline extends StudioWebGpuPoolPipelineLike, TEntryPoint extends string>(
  device: StudioWebGpuComputePipelineDeviceLike<TModule, TPipeline, TEntryPoint>, cacheKey: string, descriptor: StudioWebGpuCachedPipelineDescriptor<TEntryPoint>,
): Promise<StudioWebGpuCachedPipelineResult<TPipeline, TModule>> => getStudioWebGpuDeviceComputePool(device).acquirePipeline(device, cacheKey, descriptor);
export const acquirePooledBuffer = <TBuffer extends StudioWebGpuPoolBufferLike>(
  device: StudioWebGpuBufferDeviceLike<TBuffer>, usage: number, minBytes: number, label?: string,
): StudioWebGpuPooledBufferLease<TBuffer> => getStudioWebGpuDeviceComputePool(device).acquireBuffer(device, usage, minBytes, label);
export function releasePooledBuffer(device: object, buffer: StudioWebGpuPoolBufferLike, options: { readonly discard?: boolean } = {}): void {
  const pool = deviceComputePools.get(device);
  if (!pool) { if (options.discard) safeDestroyBuffer(buffer); return; }
  pool.releaseBuffer(buffer, options.discard ?? false);
}
export const acquirePersistentOutputBuffer = <TBuffer extends StudioWebGpuPoolBufferLike>(
  device: StudioWebGpuBufferDeviceLike<TBuffer>, slotKey: string, usage: number, minBytes: number, label?: string,
): StudioWebGpuPersistentOutputResult<TBuffer> => getStudioWebGpuDeviceComputePool(device).acquirePersistentOutput(device, slotKey, usage, minBytes, label);
export const invalidatePersistentOutputSlot = (device: object, slotKey: string, destroyBuffer = true): boolean => deviceComputePools.get(device)?.invalidatePersistentOutput(slotKey, destroyBuffer) ?? false;
export const getStudioWebGpuDevicePoolStats = (device: object): StudioWebGpuDevicePoolStats | null => deviceComputePools.get(device)?.getStats() ?? null;
export const getStudioWebGpuDeviceLostDisposalCount = (): number => totalDeviceLostDisposals;
export const isStudioWebGpuDeviceLost = (device: object): boolean => lostDevices.has(device);
export function disposeStudioWebGpuDevicePool(device: object): void {
  deviceLostCallbacks.delete(device);
  const pool = deviceComputePools.get(device);
  if (!pool) return;
  deviceComputePools.delete(device); pool.dispose();
}
export const disposeStudioWebGpuComputeDevicePool = disposeStudioWebGpuDevicePool;

export async function resolveStudioWebGpuComputePipeline<TModule, TPipeline extends StudioWebGpuPoolPipelineLike, TEntryPoint extends string>(
  device: StudioWebGpuComputePipelineDeviceLike<TModule, TPipeline, TEntryPoint>, usePool: boolean, cacheKey: string, descriptor: StudioWebGpuCachedPipelineDescriptor<TEntryPoint>,
): Promise<StudioWebGpuCachedPipelineResult<TPipeline, TModule>> {
  if (usePool) return acquireCachedComputePipeline(device, cacheKey, descriptor);
  const shaderModule = device.createShaderModule({ label: `${descriptor.label ?? cacheKey}:shader`, code: descriptor.wgsl });
  const pipeline = await compileComputePipeline(device, shaderModule, descriptor.label ?? cacheKey, descriptor.entryPoint);
  return { pipeline, shaderModule, warmPipelineHit: false, shaderModuleHit: false };
}

export function createStudioWebGpuDispatchBufferScope<TBuffer extends StudioWebGpuPoolBufferLike>(
  device: StudioWebGpuBufferDeviceLike<TBuffer>, usePool: boolean, label: string,
) {
  const leases: StudioWebGpuPooledBufferLease<TBuffer>[] = []; const rawTemp: TBuffer[] = []; const persistentSlots: string[] = []; const rawOutputs: TBuffer[] = [];
  let reusedCount = 0; let failed = false;
  return {
    temp(usage: number, minBytes: number, suffix: string): TBuffer {
      if (usePool) { const lease = acquirePooledBuffer<TBuffer>(device, usage, minBytes, `${label}:${suffix}`); leases.push(lease); if (lease.reused) reusedCount += 1; return lease.buffer; }
      const buf = device.createBuffer({ label: `${label}:${suffix}`, size: alignWebGpuBufferBytes(minBytes), usage }); rawTemp.push(buf); return buf;
    },
    persistentOutput(slotKey: string, usage: number, minBytes: number, suffix: string): TBuffer {
      if (usePool) { const res = acquirePersistentOutputBuffer<TBuffer>(device, slotKey, usage, minBytes, `${label}:${suffix}`); persistentSlots.push(slotKey); if (res.reused) reusedCount += 1; return res.buffer; }
      const buf = device.createBuffer({ label: `${label}:${suffix}`, size: alignWebGpuBufferBytes(minBytes), usage }); rawOutputs.push(buf); return buf;
    },
    getReusedCount: (): number => reusedCount,
    markFailed(): void { failed = true; if (usePool) { for (const key of persistentSlots) invalidatePersistentOutputSlot(device, key, true); } else { for (const buf of rawOutputs) safeDestroyBuffer(buf); } },
    finish(): void { if (usePool) { for (const lease of leases) lease.release(failed); } else { for (const buf of rawTemp) safeDestroyBuffer(buf); } },
  };
}
