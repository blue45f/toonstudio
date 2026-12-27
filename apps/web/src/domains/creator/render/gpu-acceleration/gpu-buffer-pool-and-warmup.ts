/**
 * WebGPU 버퍼 오브젝트 풀 & 비동기 셰이더 파이프라인 프리웜업 통합 진입점.
 *
 * - 2의 거듭제곱(Power-of-Two) 버킷으로 `GPUBuffer` 및 CPU 업로드용 `Float32Array`를 재사용해
 *   프레임당 할당/GC 스파이크를 차단한다.
 * - `Math.clz32` 기반 O(1) 버킷 계산, 문자열 키 할당 없는 2단 Map, 침입형 이중 연결 LRU 리스트 및
 *   버킷 내 O(1) swap-remove로 대여·반납·퇴거를 모두 상수 시간에 처리한다.
 * - 메모리 상한(`maxPooledGpuBytes`, `maxPooledFloat32Bytes`) 초과 시 전역 LRU 순서로
 *   유휴 버퍼를 회수하고 즉시 `destroy()`를 호출해 VRAM 누수를 0으로 유지한다.
 * - 유휴 시간 `createComputePipelineAsync` 순차 프리웜업 큐(`GpuPipelineWarmupQueue`)를 함께 제공한다.
 */

export {
  DEFAULT_GPU_NEXT_WARMUP_TASKS,
  GpuPipelineWarmupQueue,
  type GpuNextComputePipelineLike,
  type GpuNextPipelineDeviceLike,
  type GpuNextShaderModuleLike,
  type GpuPipelineWarmupMetrics,
  type GpuPipelineWarmupQueueOptions,
  type GpuPipelineWarmupTaskSpec,
  type GpuWarmupIdleDeadline,
  type GpuWarmupIdleScheduler,
  type GpuWarmupTaskStatus,
} from "./gpu-pipeline-warmup-queue";

/** WebGPU 명세 고정 GPUBufferUsage 비트 플래그(Node/Vitest에서도 안전하게 사용). */
export const GPU_NEXT_BUFFER_USAGE = Object.freeze({
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
} as const);

export interface GpuNextBufferLike {
  readonly size: number;
  readonly usage?: number;
  readonly label?: string;
  destroy(): void;
}

export interface GpuNextBufferDeviceLike {
  createBuffer(descriptor: {
    readonly size: number;
    readonly usage: number;
    readonly mappedAtCreation?: boolean;
    readonly label?: string;
  }): GpuNextBufferLike;
}

export interface GpuBufferPoolOptions {
  /** 유휴 GPU 버퍼 총 바이트 상한(기본 64 MiB). */
  readonly maxPooledGpuBytes?: number;
  /** 유휴 Float32Array 총 바이트 상한(기본 32 MiB). */
  readonly maxPooledFloat32Bytes?: number;
  /** 동일 (usage, bucketBytes) 버킷당 최대 보관 개수(기본 8). */
  readonly maxBuffersPerBucket?: number;
  /** GPU 버퍼 최소 버킷 크기(4의 배수이자 2의 거듭제곱, 기본 256 bytes). */
  readonly minGpuBucketBytes?: number;
  /** Float32Array 최소 버킷 원소 수(2의 거듭제곱, 기본 64 floats = 256 bytes). */
  readonly minFloat32BucketLength?: number;
  /** 단조 시각 공급자(테스트 주입용). */
  readonly now?: () => number;
}

export interface PooledGpuBufferHandle<TBuffer extends GpuNextBufferLike = GpuNextBufferLike> {
  readonly buffer: TBuffer;
  readonly bucketBytes: number;
  readonly requestedBytes: number;
  readonly usage: number;
  readonly reused: boolean;
  release(): void;
}

export interface PooledFloat32Handle {
  readonly array: Float32Array;
  readonly bucketLength: number;
  readonly requestedLength: number;
  readonly reused: boolean;
  release(): void;
}

export interface GpuBufferPoolMetrics {
  readonly disposed: boolean;
  readonly gpuAcquires: number;
  readonly gpuHits: number;
  readonly gpuMisses: number;
  readonly gpuHitRate: number;
  readonly gpuCreated: number;
  readonly gpuDestroyed: number;
  readonly leakedGpuBuffers: number;
  readonly gpuEvictions: number;
  readonly gpuActiveCount: number;
  readonly gpuIdleCount: number;
  readonly gpuActiveBytes: number;
  readonly gpuIdleBytes: number;
  readonly gpuPeakBytes: number;
  readonly maxPooledGpuBytes: number;
  readonly float32Acquires: number;
  readonly float32Hits: number;
  readonly float32Misses: number;
  readonly float32HitRate: number;
  readonly float32Evictions: number;
  readonly float32ActiveCount: number;
  readonly float32IdleCount: number;
  readonly float32IdleBytes: number;
  readonly maxPooledFloat32Bytes: number;
}

interface LruLinkedNode<TNode> {
  lruPrev: TNode | null;
  lruNext: TNode | null;
  bucketIndex: number;
}

interface TrackedGpuEntry<TBuffer extends GpuNextBufferLike> extends LruLinkedNode<TrackedGpuEntry<TBuffer>> {
  readonly buffer: TBuffer;
  readonly bucketBytes: number;
  readonly usage: number;
  inUse: boolean;
  destroyed: boolean;
  lastUsedSeq: number;
  lastReleasedAtMs: number;
}

interface TrackedFloat32Entry extends LruLinkedNode<TrackedFloat32Entry> {
  readonly array: Float32Array;
  readonly bucketLength: number;
  readonly byteLength: number;
  inUse: boolean;
  lastUsedSeq: number;
  lastReleasedAtMs: number;
}

interface IntrusiveLruList<TNode extends LruLinkedNode<TNode>> {
  head: TNode | null;
  tail: TNode | null;
}

const DEFAULT_MAX_POOLED_GPU_BYTES = 64 * 1024 * 1024;
const DEFAULT_MAX_POOLED_FLOAT32_BYTES = 32 * 1024 * 1024;
const DEFAULT_MAX_BUFFERS_PER_BUCKET = 8;
const DEFAULT_MIN_GPU_BUCKET_BYTES = 256;
const DEFAULT_MIN_FLOAT32_BUCKET_LENGTH = 64;
const MAX_SAFE_POWER_OF_TWO = 1 << 30;

function defaultNowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function lruAppendTail<TNode extends LruLinkedNode<TNode>>(list: IntrusiveLruList<TNode>, node: TNode): void {
  node.lruPrev = list.tail;
  node.lruNext = null;
  if (list.tail) {
    list.tail.lruNext = node;
  } else {
    list.head = node;
  }
  list.tail = node;
}

function lruRemoveNode<TNode extends LruLinkedNode<TNode>>(list: IntrusiveLruList<TNode>, node: TNode): void {
  const prev = node.lruPrev;
  const next = node.lruNext;
  if (prev) {
    prev.lruNext = next;
  } else if (list.head === node) {
    list.head = next;
  }
  if (next) {
    next.lruPrev = prev;
  } else if (list.tail === node) {
    list.tail = prev;
  }
  node.lruPrev = null;
  node.lruNext = null;
}

function swapRemoveFromBucket<TNode extends LruLinkedNode<TNode>>(bucket: TNode[], node: TNode): void {
  const idx = node.bucketIndex;
  if (idx < 0 || idx >= bucket.length || bucket[idx] !== node) return;
  const lastIdx = bucket.length - 1;
  if (idx !== lastIdx) {
    const moved = bucket[lastIdx]!;
    bucket[idx] = moved;
    moved.bucketIndex = idx;
  }
  bucket.pop();
  node.bucketIndex = -1;
}

function nextPowerOfTwo32(positiveInt: number): number {
  if (positiveInt <= 4) return 4;
  if (positiveInt >= MAX_SAFE_POWER_OF_TWO) return MAX_SAFE_POWER_OF_TWO;
  return 1 << (32 - Math.clz32(positiveInt - 1));
}

/**
 * 요청 크기를 최소 단위 이상의 가장 가까운 2의 거듭제곱 버킷으로 O(1) 올림한다.
 * WebGPU 버퍼는 최소 4바이트 정렬이 필요하므로 `minBucket >= 4`를 유지한다.
 */
export function computePowerOfTwoBucket(requestedSize: number, minBucket: number): number {
  const safeMin = Math.max(4, Number.isFinite(minBucket) ? Math.floor(minBucket) : 256);
  const floorPow2 = nextPowerOfTwo32(safeMin);
  if (!Number.isFinite(requestedSize) || requestedSize <= floorPow2) {
    return floorPow2;
  }
  const ceiled = Math.ceil(requestedSize);
  if (ceiled >= MAX_SAFE_POWER_OF_TWO) {
    return Math.ceil(ceiled / 4) * 4;
  }
  const bucket = nextPowerOfTwo32(ceiled);
  return bucket < floorPow2 ? floorPow2 : bucket;
}

function safeDestroyGpuBuffer(buffer: GpuNextBufferLike): void {
  try {
    buffer.destroy();
  } catch {
    // 이미 소실(device-lost)된 버퍼의 destroy 예외는 정리 경로에서 안전하게 삼킨다.
  }
}

export class GpuBufferPool<TBuffer extends GpuNextBufferLike = GpuNextBufferLike> {
  private readonly maxPooledGpuBytes: number;
  private readonly maxPooledFloat32Bytes: number;
  private readonly maxBuffersPerBucket: number;
  private readonly minGpuBucketBytes: number;
  private readonly minFloat32BucketLength: number;
  private readonly now: () => number;

  // usage -> (bucketBytes -> idle LIFO stack) 2단 Map으로 문자열 키 할당을 제거한다.
  private readonly gpuBucketsByUsage = new Map<number, Map<number, TrackedGpuEntry<TBuffer>[]>>();
  private readonly gpuEntries = new Map<TBuffer, TrackedGpuEntry<TBuffer>>();
  private readonly gpuLru: IntrusiveLruList<TrackedGpuEntry<TBuffer>> = { head: null, tail: null };

  private readonly float32Buckets = new Map<number, TrackedFloat32Entry[]>();
  private readonly float32Entries = new Map<Float32Array, TrackedFloat32Entry>();
  private readonly float32Lru: IntrusiveLruList<TrackedFloat32Entry> = { head: null, tail: null };

  private seq = 0;
  private disposed = false;

  private gpuAcquires = 0;
  private gpuHits = 0;
  private gpuMisses = 0;
  private gpuCreated = 0;
  private gpuDestroyed = 0;
  private gpuEvictions = 0;
  private gpuActiveCount = 0;
  private gpuIdleCount = 0;
  private gpuActiveBytes = 0;
  private gpuIdleBytes = 0;
  private gpuPeakBytes = 0;

  private float32Acquires = 0;
  private float32Hits = 0;
  private float32Misses = 0;
  private float32Evictions = 0;
  private float32ActiveCount = 0;
  private float32IdleCount = 0;
  private float32IdleBytes = 0;

  constructor(options: GpuBufferPoolOptions = {}) {
    this.maxPooledGpuBytes = Math.max(
      256,
      Math.floor(options.maxPooledGpuBytes ?? DEFAULT_MAX_POOLED_GPU_BYTES),
    );
    this.maxPooledFloat32Bytes = Math.max(
      256,
      Math.floor(options.maxPooledFloat32Bytes ?? DEFAULT_MAX_POOLED_FLOAT32_BYTES),
    );
    this.maxBuffersPerBucket = Math.max(
      1,
      Math.floor(options.maxBuffersPerBucket ?? DEFAULT_MAX_BUFFERS_PER_BUCKET),
    );
    this.minGpuBucketBytes = computePowerOfTwoBucket(
      options.minGpuBucketBytes ?? DEFAULT_MIN_GPU_BUCKET_BYTES,
      4,
    );
    this.minFloat32BucketLength = computePowerOfTwoBucket(
      options.minFloat32BucketLength ?? DEFAULT_MIN_FLOAT32_BUCKET_LENGTH,
      4,
    );
    this.now = options.now ?? defaultNowMs;
  }

  /**
   * 2의 거듭제곱 버킷에서 `GPUBuffer`를 O(1) 대여한다.
   * 유휴 버퍼가 있으면 즉시 재사용(hit)하고, 없으면 `device.createBuffer`로 생성한다.
   */
  acquireGpuBuffer(
    device: GpuNextBufferDeviceLike,
    requestedBytes: number,
    usage: number,
    label?: string,
  ): PooledGpuBufferHandle<TBuffer> {
    if (this.disposed) {
      throw new Error("이미 폐기(dispose)된 GpuBufferPool에서 버퍼를 대여할 수 없어요.");
    }
    if (!Number.isFinite(requestedBytes) || requestedBytes <= 0) {
      throw new RangeError(`GPUBuffer 요청 바이트는 양수여야 해요: ${String(requestedBytes)}`);
    }
    const normalizedUsage = usage >>> 0;
    const bucketBytes = computePowerOfTwoBucket(requestedBytes, this.minGpuBucketBytes);

    this.gpuAcquires += 1;
    this.seq += 1;

    const usageMap = this.gpuBucketsByUsage.get(normalizedUsage);
    const bucket = usageMap?.get(bucketBytes);
    let entry: TrackedGpuEntry<TBuffer> | undefined;
    let reused = false;

    if (bucket && bucket.length > 0) {
      while (bucket.length > 0) {
        const candidate = bucket.pop()!;
        candidate.bucketIndex = -1;
        lruRemoveNode(this.gpuLru, candidate);
        if (!candidate.destroyed) {
          entry = candidate;
          reused = true;
          this.gpuHits += 1;
          this.gpuIdleCount -= 1;
          this.gpuIdleBytes -= entry.bucketBytes;
          break;
        }
      }
      if (bucket.length === 0) {
        usageMap!.delete(bucketBytes);
        if (usageMap!.size === 0) {
          this.gpuBucketsByUsage.delete(normalizedUsage);
        }
      }
    }

    if (!entry) {
      this.gpuMisses += 1;
      const created = device.createBuffer({
        size: bucketBytes,
        usage: normalizedUsage,
        label: label ?? `gpu-next-pool:${normalizedUsage}:${bucketBytes}`,
      }) as TBuffer;
      this.gpuCreated += 1;
      entry = {
        buffer: created,
        bucketBytes,
        usage: normalizedUsage,
        inUse: true,
        destroyed: false,
        lastUsedSeq: this.seq,
        lastReleasedAtMs: 0,
        lruPrev: null,
        lruNext: null,
        bucketIndex: -1,
      };
      this.gpuEntries.set(created, entry);
    } else {
      entry.inUse = true;
      entry.lastUsedSeq = this.seq;
    }

    this.gpuActiveCount += 1;
    this.gpuActiveBytes += entry.bucketBytes;
    const totalLiveBytes = this.gpuActiveBytes + this.gpuIdleBytes;
    if (totalLiveBytes > this.gpuPeakBytes) {
      this.gpuPeakBytes = totalLiveBytes;
    }

    const ownedBuffer = entry.buffer;
    return {
      buffer: ownedBuffer,
      bucketBytes: entry.bucketBytes,
      requestedBytes,
      usage: normalizedUsage,
      reused,
      release: () => {
        this.releaseGpuBuffer(ownedBuffer);
      },
    };
  }

  /** 대여한 `GPUBuffer`를 O(1)로 풀에 반납한다(이중 반납은 안전하게 무시된다). */
  releaseGpuBuffer(buffer: TBuffer): boolean {
    const entry = this.gpuEntries.get(buffer);
    if (!entry || !entry.inUse || entry.destroyed) {
      return false;
    }

    entry.inUse = false;
    this.gpuActiveCount -= 1;
    this.gpuActiveBytes -= entry.bucketBytes;

    if (this.disposed || entry.bucketBytes > this.maxPooledGpuBytes) {
      this.destroyGpuEntry(entry, false);
      return true;
    }

    let usageMap = this.gpuBucketsByUsage.get(entry.usage);
    const existingBucket = usageMap?.get(entry.bucketBytes);
    if (existingBucket && existingBucket.length >= this.maxBuffersPerBucket) {
      this.destroyGpuEntry(entry, true);
      return true;
    }

    this.seq += 1;
    entry.lastUsedSeq = this.seq;
    entry.lastReleasedAtMs = this.now();

    if (existingBucket) {
      entry.bucketIndex = existingBucket.length;
      existingBucket.push(entry);
    } else {
      if (!usageMap) {
        usageMap = new Map<number, TrackedGpuEntry<TBuffer>[]>();
        this.gpuBucketsByUsage.set(entry.usage, usageMap);
      }
      entry.bucketIndex = 0;
      usageMap.set(entry.bucketBytes, [entry]);
    }
    lruAppendTail(this.gpuLru, entry);
    this.gpuIdleCount += 1;
    this.gpuIdleBytes += entry.bucketBytes;

    this.trimGpuPoolToBytes(this.maxPooledGpuBytes);
    return true;
  }

  /** 유휴 GPU 버퍼 총량이 `targetBytes` 이하가 될 때까지 전역 LRU 순으로 O(1)씩 `destroy()`한다. */
  trimGpuPoolToBytes(targetBytes: number): number {
    const safeTarget = Math.max(0, Math.floor(targetBytes));
    let evicted = 0;

    while (this.gpuIdleBytes > safeTarget && this.gpuLru.head !== null) {
      const victim = this.gpuLru.head;
      lruRemoveNode(this.gpuLru, victim);
      this.removeFromGpuBucket(victim);
      this.gpuIdleCount -= 1;
      this.gpuIdleBytes -= victim.bucketBytes;
      this.destroyGpuEntry(victim, true);
      evicted += 1;
    }

    return evicted;
  }

  /** 지정한 유휴 시간(`maxIdleMs`)을 넘긴 미사용 GPU 버퍼를 회수해 VRAM 점유를 낮춘다. */
  evictIdleGpuBuffersOlderThan(maxIdleMs: number, nowMs: number = this.now()): number {
    if (!Number.isFinite(maxIdleMs) || maxIdleMs < 0) return 0;
    const cutoff = nowMs - maxIdleMs;
    let evicted = 0;

    let cursor = this.gpuLru.head;
    while (cursor !== null) {
      const next = cursor.lruNext;
      if (cursor.lastReleasedAtMs <= cutoff) {
        lruRemoveNode(this.gpuLru, cursor);
        this.removeFromGpuBucket(cursor);
        this.gpuIdleCount -= 1;
        this.gpuIdleBytes -= cursor.bucketBytes;
        this.destroyGpuEntry(cursor, true);
        evicted += 1;
      }
      cursor = next;
    }

    return evicted;
  }

  /**
   * 2의 거듭제곱 원소 버킷에서 CPU 업로드용 `Float32Array`를 O(1) 대여한다.
   * 반환된 배열은 최소 `requestedLength` 길이를 보장한다.
   */
  acquireFloat32Array(requestedLength: number, zeroFill = false): PooledFloat32Handle {
    if (this.disposed) {
      throw new Error("이미 폐기(dispose)된 GpuBufferPool에서 Float32Array를 대여할 수 없어요.");
    }
    if (!Number.isFinite(requestedLength) || requestedLength <= 0) {
      throw new RangeError(`Float32Array 요청 길이는 양수여야 해요: ${String(requestedLength)}`);
    }

    const bucketLength = computePowerOfTwoBucket(requestedLength, this.minFloat32BucketLength);
    this.float32Acquires += 1;
    this.seq += 1;

    const bucket = this.float32Buckets.get(bucketLength);
    let entry: TrackedFloat32Entry | undefined;
    let reused = false;

    if (bucket && bucket.length > 0) {
      entry = bucket.pop()!;
      entry.bucketIndex = -1;
      lruRemoveNode(this.float32Lru, entry);
      if (bucket.length === 0) {
        this.float32Buckets.delete(bucketLength);
      }
      reused = true;
      this.float32Hits += 1;
      this.float32IdleCount -= 1;
      this.float32IdleBytes -= entry.byteLength;
      if (zeroFill) {
        entry.array.fill(0, 0, Math.min(requestedLength, entry.array.length));
      }
    }

    if (!entry) {
      this.float32Misses += 1;
      const array = new Float32Array(bucketLength);
      entry = {
        array,
        bucketLength,
        byteLength: array.byteLength,
        inUse: true,
        lastUsedSeq: this.seq,
        lastReleasedAtMs: 0,
        lruPrev: null,
        lruNext: null,
        bucketIndex: -1,
      };
      this.float32Entries.set(array, entry);
    } else {
      entry.inUse = true;
      entry.lastUsedSeq = this.seq;
    }

    this.float32ActiveCount += 1;
    const ownedArray = entry.array;

    return {
      array: ownedArray,
      bucketLength: entry.bucketLength,
      requestedLength,
      reused,
      release: () => {
        this.releaseFloat32Array(ownedArray);
      },
    };
  }

  /** 대여한 `Float32Array`를 O(1)로 풀에 반납한다(이중 반납 안전). */
  releaseFloat32Array(array: Float32Array): boolean {
    const entry = this.float32Entries.get(array);
    if (!entry || !entry.inUse) {
      return false;
    }

    entry.inUse = false;
    this.float32ActiveCount -= 1;

    if (this.disposed || entry.byteLength > this.maxPooledFloat32Bytes) {
      this.float32Entries.delete(array);
      return true;
    }

    const existing = this.float32Buckets.get(entry.bucketLength);
    if (existing && existing.length >= this.maxBuffersPerBucket) {
      this.float32Entries.delete(array);
      this.float32Evictions += 1;
      return true;
    }

    this.seq += 1;
    entry.lastUsedSeq = this.seq;
    entry.lastReleasedAtMs = this.now();

    if (existing) {
      entry.bucketIndex = existing.length;
      existing.push(entry);
    } else {
      entry.bucketIndex = 0;
      this.float32Buckets.set(entry.bucketLength, [entry]);
    }
    lruAppendTail(this.float32Lru, entry);
    this.float32IdleCount += 1;
    this.float32IdleBytes += entry.byteLength;

    this.trimFloat32PoolToBytes(this.maxPooledFloat32Bytes);
    return true;
  }

  /** 유휴 `Float32Array` 총량을 전역 LRU 순으로 O(1)씩 `targetBytes` 이하로 정리한다. */
  trimFloat32PoolToBytes(targetBytes: number): number {
    const safeTarget = Math.max(0, Math.floor(targetBytes));
    let evicted = 0;

    while (this.float32IdleBytes > safeTarget && this.float32Lru.head !== null) {
      const oldest = this.float32Lru.head;
      lruRemoveNode(this.float32Lru, oldest);
      const bucket = this.float32Buckets.get(oldest.bucketLength);
      if (bucket) {
        swapRemoveFromBucket(bucket, oldest);
        if (bucket.length === 0) {
          this.float32Buckets.delete(oldest.bucketLength);
        }
      }
      this.float32IdleCount -= 1;
      this.float32IdleBytes -= oldest.byteLength;
      this.float32Entries.delete(oldest.array);
      this.float32Evictions += 1;
      evicted += 1;
    }

    return evicted;
  }

  /** 모든 유휴·활성 GPU 버퍼에 `destroy()`를 호출해 VRAM 누수를 0으로 정리한다. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const entry of this.gpuEntries.values()) {
      if (!entry.destroyed) {
        this.destroyGpuEntry(entry, false);
      }
    }
    this.gpuBucketsByUsage.clear();
    this.gpuEntries.clear();
    this.gpuLru.head = null;
    this.gpuLru.tail = null;
    this.gpuActiveCount = 0;
    this.gpuIdleCount = 0;
    this.gpuActiveBytes = 0;
    this.gpuIdleBytes = 0;

    this.float32Buckets.clear();
    this.float32Entries.clear();
    this.float32Lru.head = null;
    this.float32Lru.tail = null;
    this.float32ActiveCount = 0;
    this.float32IdleCount = 0;
    this.float32IdleBytes = 0;
  }

  getMetrics(): GpuBufferPoolMetrics {
    return Object.freeze({
      disposed: this.disposed,
      gpuAcquires: this.gpuAcquires,
      gpuHits: this.gpuHits,
      gpuMisses: this.gpuMisses,
      gpuHitRate: this.gpuAcquires > 0 ? this.gpuHits / this.gpuAcquires : 0,
      gpuCreated: this.gpuCreated,
      gpuDestroyed: this.gpuDestroyed,
      leakedGpuBuffers: Math.max(0, this.gpuCreated - this.gpuDestroyed),
      gpuEvictions: this.gpuEvictions,
      gpuActiveCount: this.gpuActiveCount,
      gpuIdleCount: this.gpuIdleCount,
      gpuActiveBytes: this.gpuActiveBytes,
      gpuIdleBytes: this.gpuIdleBytes,
      gpuPeakBytes: this.gpuPeakBytes,
      maxPooledGpuBytes: this.maxPooledGpuBytes,
      float32Acquires: this.float32Acquires,
      float32Hits: this.float32Hits,
      float32Misses: this.float32Misses,
      float32HitRate: this.float32Acquires > 0 ? this.float32Hits / this.float32Acquires : 0,
      float32Evictions: this.float32Evictions,
      float32ActiveCount: this.float32ActiveCount,
      float32IdleCount: this.float32IdleCount,
      float32IdleBytes: this.float32IdleBytes,
      maxPooledFloat32Bytes: this.maxPooledFloat32Bytes,
    });
  }

  private removeFromGpuBucket(entry: TrackedGpuEntry<TBuffer>): void {
    const usageMap = this.gpuBucketsByUsage.get(entry.usage);
    const bucket = usageMap?.get(entry.bucketBytes);
    if (!usageMap || !bucket) return;
    swapRemoveFromBucket(bucket, entry);
    if (bucket.length === 0) {
      usageMap.delete(entry.bucketBytes);
      if (usageMap.size === 0) {
        this.gpuBucketsByUsage.delete(entry.usage);
      }
    }
  }

  private destroyGpuEntry(entry: TrackedGpuEntry<TBuffer>, countAsEviction: boolean): void {
    if (entry.destroyed) return;
    entry.destroyed = true;
    this.gpuEntries.delete(entry.buffer);
    safeDestroyGpuBuffer(entry.buffer);
    this.gpuDestroyed += 1;
    if (countAsEviction) {
      this.gpuEvictions += 1;
    }
  }
}
