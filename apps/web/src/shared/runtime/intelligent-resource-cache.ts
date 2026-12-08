/**
 * 지능형 통합 리소스 캐싱 풀 (`intelligent-resource-cache`).
 *
 * - 이미지/썸네일 비트맵, 3D GLB/포즈 메타데이터, 에디터 템플릿(말풍선·아트보드·SFX·필터 레이어)을
 *   단일 바이트 예산 기반 LRU 풀로 관리한다.
 * - 동시 동일 키 요청 병합(In-flight Request Deduplication), 메모리·연산 압력(`compute-pressure`) 인식 축출,
 *   네트워크 상태(`navigator.connection`) 및 유휴 시간(`requestIdleCallback`) 백그라운드 워밍업,
 *   화면/라우트 이탈 시 스코프 단위 안전 해제를 지원한다.
 */

import { getLatestComputePressure } from "@/shared/lib/compute-pressure";

export type ResourceKind =
  | "image-bitmap"
  | "mesh-glb"
  | "pose-meta"
  | "editor-preset"
  | "filtered-layer"
  | "route-meta";

export type ResourcePriority = "critical" | "high" | "normal" | "low";
export type MemoryPressureLevel = "nominal" | "fair" | "serious" | "critical";

export interface NetworkConnectionLike {
  readonly effectiveType?: string;
  readonly saveData?: boolean;
}

export interface ResourceCacheEntryOptions {
  readonly kind: ResourceKind;
  readonly byteSize?: number;
  readonly scopeId?: string;
  readonly ttlMs?: number;
  readonly priority?: ResourcePriority;
  readonly dispose?: (value: unknown) => void;
}

interface CacheRecord<T = unknown> {
  readonly key: string;
  readonly value: T;
  readonly kind: ResourceKind;
  readonly byteSize: number;
  readonly scopeId: string | null;
  readonly priority: ResourcePriority;
  readonly createdAtMs: number;
  readonly expiresAtMs: number | null;
  lastAccessAtMs: number;
  readonly dispose?: (value: unknown) => void;
}

export interface BackgroundWarmupTask {
  readonly key: string;
  readonly kind: ResourceKind;
  readonly byteSize?: number;
  readonly scopeId?: string;
  readonly run: () => Promise<unknown> | unknown;
}

export interface IntelligentResourceCacheOptions {
  readonly maxBytes?: number;
  readonly maxEntries?: number;
  readonly nowMs?: () => number;
  readonly getConnection?: () => NetworkConnectionLike | null;
  readonly getMemoryPressure?: () => MemoryPressureLevel;
}

export interface IntelligentResourceCacheStats {
  readonly entryCount: number;
  readonly usedBytes: number;
  readonly maxBytes: number;
  readonly effectiveMaxBytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly inflightDedupCount: number;
  readonly evictions: number;
  readonly scopeReleases: number;
  readonly pressureLevel: MemoryPressureLevel;
  readonly hitRate: number;
}

const DEFAULT_MAX_BYTES = 96 * 1024 * 1024; // 96 MiB
const DEFAULT_MAX_ENTRIES = 360;

interface PerformanceWithMemory {
  readonly memory?: {
    readonly usedJSHeapSize: number;
    readonly jsHeapSizeLimit: number;
  };
}

function defaultGetConnection(): NetworkConnectionLike | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & { connection?: NetworkConnectionLike };
  return nav.connection ?? null;
}

function defaultGetMemoryPressure(): MemoryPressureLevel {
  const compute = getLatestComputePressure();
  if (compute?.state === "critical") return "critical";
  if (compute?.state === "serious") return "serious";

  if (typeof performance !== "undefined") {
    const perfMem = (performance as Performance & PerformanceWithMemory).memory;
    if (perfMem && perfMem.jsHeapSizeLimit > 0) {
      const ratio = perfMem.usedJSHeapSize / perfMem.jsHeapSizeLimit;
      if (ratio >= 0.88) return "critical";
      if (ratio >= 0.74) return "serious";
      if (ratio >= 0.58) return "fair";
    }
  }

  return compute?.state === "fair" ? "fair" : "nominal";
}

function defaultEstimateByteSize(value: unknown): number {
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (typeof value === "string") return Math.max(64, value.length * 2);
  if (
    typeof value === "object" &&
    value !== null &&
    "width" in value &&
    "height" in value &&
    typeof (value as { width: unknown }).width === "number" &&
    typeof (value as { height: unknown }).height === "number"
  ) {
    const { width, height } = value as { width: number; height: number };
    return Math.max(256, Math.round(width * height * 4));
  }
  return 1024;
}

function safeDispose(record: CacheRecord): void {
  try {
    if (record.dispose) {
      record.dispose(record.value);
      return;
    }
    if (
      typeof ImageBitmap !== "undefined" &&
      record.value instanceof ImageBitmap
    ) {
      record.value.close();
    }
  } catch {
    // 해제 훅 예외가 캐시 축출 흐름을 끊지 않도록 격리한다.
  }
}

export class IntelligentResourceCache {
  private readonly store = new Map<string, CacheRecord>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly warmupQueue: BackgroundWarmupTask[] = [];
  private readonly nowMs: () => number;
  private readonly getConnection: () => NetworkConnectionLike | null;
  private readonly detectPressure: () => MemoryPressureLevel;

  private readonly baseMaxBytes: number;
  private readonly maxEntries: number;
  private manualPressure: MemoryPressureLevel | null = null;
  private usedBytes = 0;
  private hits = 0;
  private misses = 0;
  private inflightDedupCount = 0;
  private evictions = 0;
  private scopeReleases = 0;
  private warmupScheduled = false;

  constructor(options: IntelligentResourceCacheOptions = {}) {
    this.baseMaxBytes = Math.max(256, options.maxBytes ?? DEFAULT_MAX_BYTES);
    this.maxEntries = Math.max(4, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.getConnection = options.getConnection ?? defaultGetConnection;
    this.detectPressure = options.getMemoryPressure ?? defaultGetMemoryPressure;
  }

  getCurrentPressure(): MemoryPressureLevel {
    return this.manualPressure ?? this.detectPressure();
  }

  getEffectiveByteBudget(): number {
    const pressure = this.getCurrentPressure();
    switch (pressure) {
      case "critical":
        return Math.max(256, Math.floor(this.baseMaxBytes * 0.2));
      case "serious":
        return Math.max(256, Math.floor(this.baseMaxBytes * 0.5));
      case "fair":
        return Math.max(256, Math.floor(this.baseMaxBytes * 0.78));
      case "nominal":
      default:
        return this.baseMaxBytes;
    }
  }

  shouldAllowBackgroundWarmup(): boolean {
    const pressure = this.getCurrentPressure();
    if (pressure === "serious" || pressure === "critical") {
      return false;
    }
    const conn = this.getConnection();
    if (conn?.saveData) {
      return false;
    }
    if (conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g") {
      return false;
    }
    return true;
  }

  get<T>(key: string): T | undefined {
    const existing = this.store.get(key);
    if (!existing) {
      this.misses += 1;
      return undefined;
    }
    const now = this.nowMs();
    if (existing.expiresAtMs !== null && now > existing.expiresAtMs) {
      this.deleteRecord(existing);
      this.misses += 1;
      return undefined;
    }
    // MRU 승격: Map 맨 뒤로 재삽입
    this.store.delete(key);
    existing.lastAccessAtMs = now;
    this.store.set(key, existing);
    this.hits += 1;
    return existing.value as T;
  }

  has(key: string): boolean {
    const existing = this.store.get(key);
    if (!existing) return false;
    if (existing.expiresAtMs !== null && this.nowMs() > existing.expiresAtMs) {
      this.deleteRecord(existing);
      return false;
    }
    return true;
  }

  set<T>(key: string, value: T, options: ResourceCacheEntryOptions): T {
    const now = this.nowMs();
    const byteSize = Math.max(1, Math.round(options.byteSize ?? defaultEstimateByteSize(value)));
    const prev = this.store.get(key);
    if (prev) {
      this.deleteRecord(prev);
    }

    const record: CacheRecord<T> = {
      key,
      value,
      kind: options.kind,
      byteSize,
      scopeId: options.scopeId ?? null,
      priority: options.priority ?? "normal",
      createdAtMs: now,
      expiresAtMs: options.ttlMs ? now + Math.max(1, options.ttlMs) : null,
      lastAccessAtMs: now,
      dispose: options.dispose,
    };

    const budget = this.getEffectiveByteBudget();
    if (byteSize <= budget) {
      this.store.set(key, record);
      this.usedBytes += byteSize;
      this.evictToFit();
    } else {
      // 단일 항목이 현재 허용 예산을 초과하면 저장하지 않고 즉시 정리 안전성 유지
      safeDispose(record);
    }

    return value;
  }

  async acquireOrLoad<T>(
    key: string,
    loader: (signal: AbortSignal) => Promise<T> | T,
    options: ResourceCacheEntryOptions & { readonly signal?: AbortSignal },
  ): Promise<T> {
    const cached = this.get<T>(key);
    if (cached !== undefined) {
      return cached;
    }

    const existingFlight = this.inflight.get(key);
    if (existingFlight) {
      this.inflightDedupCount += 1;
      return existingFlight as Promise<T>;
    }

    const controller = new AbortController();
    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort();
      } else {
        options.signal.addEventListener("abort", () => controller.abort(), { once: true });
      }
    }

    const flight = Promise.resolve()
      .then(() => loader(controller.signal))
      .then((value) => {
        this.set(key, value, options);
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, flight);
    return flight;
  }

  applyMemoryPressure(level: MemoryPressureLevel | null): number {
    this.manualPressure = level;
    return this.evictToFit();
  }

  evictToFit(): number {
    const maxBytes = this.getEffectiveByteBudget();
    let evicted = 0;

    // 1패스: 만료 항목 우선 정리
    const now = this.nowMs();
    for (const record of Array.from(this.store.values())) {
      if (record.expiresAtMs !== null && now > record.expiresAtMs) {
        this.deleteRecord(record);
        evicted += 1;
        this.evictions += 1;
      }
    }

    // 2패스: 비필수(critical 제외) LRU 우선 축출
    while (this.usedBytes > maxBytes || this.store.size > this.maxEntries) {
      let victim: CacheRecord | undefined;
      for (const candidate of this.store.values()) {
        if (candidate.priority !== "critical") {
          victim = candidate;
          break;
        }
      }
      if (!victim) {
        victim = this.store.values().next().value;
      }
      if (!victim) break;
      this.deleteRecord(victim);
      evicted += 1;
      this.evictions += 1;
    }

    return evicted;
  }

  /** 라우트·패널 이탈 시 특정 스코프에 묶인 리소스(비트맵·GLB 등)를 즉시 해제한다. */
  releaseScope(scopeId: string): number {
    let released = 0;
    for (const record of Array.from(this.store.values())) {
      if (record.scopeId === scopeId) {
        this.deleteRecord(record);
        released += 1;
      }
    }
    this.scopeReleases += released;
    return released;
  }

  clear(): void {
    for (const record of this.store.values()) {
      safeDispose(record);
    }
    this.store.clear();
    this.usedBytes = 0;
  }

  enqueueBackgroundWarmup(tasks: readonly BackgroundWarmupTask[]): void {
    if (!this.shouldAllowBackgroundWarmup()) return;
    for (const task of tasks) {
      if (this.has(task.key) || this.inflight.has(task.key)) continue;
      if (this.warmupQueue.some((queued) => queued.key === task.key)) continue;
      this.warmupQueue.push(task);
    }
    this.scheduleIdleDrain();
  }

  private scheduleIdleDrain(): void {
    if (this.warmupScheduled || this.warmupQueue.length === 0) return;
    this.warmupScheduled = true;

    const runSlice = async (hasBudget: () => boolean) => {
      this.warmupScheduled = false;
      while (this.warmupQueue.length > 0 && hasBudget() && this.shouldAllowBackgroundWarmup()) {
        const task = this.warmupQueue.shift()!;
        if (this.has(task.key) || this.inflight.has(task.key)) continue;
        try {
          await this.acquireOrLoad(task.key, () => task.run(), {
            kind: task.kind,
            byteSize: task.byteSize,
            scopeId: task.scopeId,
            priority: "low",
          });
        } catch {
          // 백그라운드 워밍업 실패는 사용자 동작을 방해하지 않고 조용히 넘긴다.
        }
      }
      if (this.warmupQueue.length > 0 && this.shouldAllowBackgroundWarmup()) {
        this.scheduleIdleDrain();
      }
    };

    const g = globalThis as typeof globalThis & {
      requestIdleCallback?: (cb: (deadline: { timeRemaining: () => number }) => void, opts?: { timeout: number }) => number;
    };
    if (typeof g.requestIdleCallback === "function") {
      g.requestIdleCallback((deadline) => {
        void runSlice(() => deadline.timeRemaining() > 3);
      }, { timeout: 600 });
    } else {
      setTimeout(() => {
        let count = 0;
        void runSlice(() => {
          count += 1;
          return count <= 4;
        });
      }, 16);
    }
  }

  getStats(): IntelligentResourceCacheStats {
    const total = this.hits + this.misses;
    return {
      entryCount: this.store.size,
      usedBytes: this.usedBytes,
      maxBytes: this.baseMaxBytes,
      effectiveMaxBytes: this.getEffectiveByteBudget(),
      hits: this.hits,
      misses: this.misses,
      inflightDedupCount: this.inflightDedupCount,
      evictions: this.evictions,
      scopeReleases: this.scopeReleases,
      pressureLevel: this.getCurrentPressure(),
      hitRate: total === 0 ? 0 : this.hits / total,
    };
  }

  private deleteRecord(record: CacheRecord): void {
    this.store.delete(record.key);
    this.usedBytes = Math.max(0, this.usedBytes - record.byteSize);
    safeDispose(record);
  }
}

let sharedCache: IntelligentResourceCache | null = null;

export function getSharedResourceCache(): IntelligentResourceCache {
  sharedCache ??= new IntelligentResourceCache();
  return sharedCache;
}

export function resetSharedResourceCacheForTest(): void {
  sharedCache?.clear();
  sharedCache = null;
}
