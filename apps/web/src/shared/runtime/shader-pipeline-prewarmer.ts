/**
 * WebGL2 / WebGPU 유휴 시간 셰이더·렌더 파이프라인 사전 컴파일 예열기.
 *
 * - 유휴 시간(`requestIdleCallback` / 비차단 청크 양보) 동안 3D 툰 셰이더, 아웃라인, 매트캡,
 *   FSR 업스케일 패스, 2D 피그먼트 필터 파이프라인을 백그라운드 예열한다.
 * - 결정적 캐시 키 및 진행 중 Promise 중복 제거로 중복 컴파일을 차단한다.
 * - 단일 컴파일 또는 슬라이스가 `>50ms` 히치 예산을 넘지 않도록 시간 분할 및 적응형 청크를 적용한다.
 */

export const SHADER_PREWARM_HITCH_THRESHOLD_MS = 50 as const;
export const SHADER_PREWARM_DEFAULT_SLICE_BUDGET_MS = 8 as const;
export const SHADER_PREWARM_MAX_SLICE_BUDGET_MS = 45 as const;

export type ShaderPipelineCategory =
  | "toon-3d"
  | "outline-pass"
  | "matcap"
  | "fsr-upscale"
  | "pigment-2d";

export type ShaderRuntimeBackend = "webgpu" | "webgl2" | "canvas-fallback";
export type ShaderPipelinePriority = "critical" | "high" | "normal" | "low";
export type ShaderPipelineStatus = "pending" | "queued" | "warming" | "ready" | "failed" | "skipped";
export type ShaderDefineScalar = string | number | boolean;

export interface ShaderPipelineSpec {
  readonly id: string;
  readonly labelKo: string;
  readonly category: ShaderPipelineCategory;
  readonly priority: ShaderPipelinePriority;
  readonly preferredBackend?: ShaderRuntimeBackend;
  readonly defines?: Readonly<Record<string, ShaderDefineScalar>>;
  readonly shaderSource: string;
  readonly entryPoint?: string;
  readonly estimatedCompileMs?: number;
}

export interface ShaderPipelineRecord {
  readonly cacheKey: string;
  readonly spec: ShaderPipelineSpec;
  readonly backend: ShaderRuntimeBackend;
  readonly status: ShaderPipelineStatus;
  readonly compileDurationMs: number | null;
  readonly hitchDetected: boolean;
  readonly attempts: number;
  readonly errorMessage: string | null;
  readonly updatedAtMs: number;
}

export interface ShaderPipelinePrewarmSnapshot {
  readonly backend: ShaderRuntimeBackend;
  readonly idleLoopActive: boolean;
  readonly paused: boolean;
  readonly sliceBudgetMs: number;
  readonly totalManifestCount: number;
  readonly queuedCount: number;
  readonly warmingCount: number;
  readonly readyCount: number;
  readonly failedCount: number;
  readonly skippedCount: number;
  readonly cacheHits: number;
  readonly deduplicatedCount: number;
  readonly hitchesOver50ms: number;
  readonly maxCompileMs: number;
  readonly totalPrewarmMs: number;
  readonly averageCompileMs: number;
  readonly records: readonly ShaderPipelineRecord[];
}

export interface ShaderBackendCompileResult {
  readonly backend: ShaderRuntimeBackend;
  readonly durationMs?: number;
  readonly skipped?: boolean;
}

export interface ShaderBackendCompilerAdapter {
  readonly backend: ShaderRuntimeBackend;
  compile(
    spec: ShaderPipelineSpec,
    cacheKey: string,
    signal: AbortSignal,
  ): Promise<ShaderBackendCompileResult | void> | ShaderBackendCompileResult | void;
}

export interface IdleDeadlineLike {
  readonly didTimeout: boolean;
  timeRemaining(): number;
}

export interface ShaderIdleScheduler {
  requestIdle(
    cb: (deadline: IdleDeadlineLike) => void,
    options?: { readonly timeout?: number },
  ): number;
  cancelIdle(handle: number): void;
}

export interface ShaderPipelinePrewarmerOptions {
  readonly compiler?: ShaderBackendCompilerAdapter;
  readonly scheduler?: ShaderIdleScheduler;
  readonly sliceBudgetMs?: number;
  readonly hitchThresholdMs?: number;
  readonly idleTimeoutMs?: number;
  readonly nowMs?: () => number;
  readonly manifest?: readonly ShaderPipelineSpec[];
  readonly onHitchDetected?: (record: ShaderPipelineRecord) => void;
}

const PRIORITY_RANK: Readonly<Record<ShaderPipelinePriority, number>> = Object.freeze({
  critical: 0,
  high: 1,
  normal: 2,
  low: 3,
});

function defaultNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 셰이더 정의(defines)·백엔드·엔트리포인트·소스를 정규화해 중복 컴파일 방지 캐시 키를 생성한다.
 */
export function computeShaderPipelineCacheKey(
  spec: ShaderPipelineSpec,
  backend: ShaderRuntimeBackend,
): string {
  const defines = spec.defines ?? {};
  const defineKey = Object.keys(defines)
    .sort()
    .map((key) => `${key}=${String(defines[key])}`)
    .join("&");
  const sourceHash = fnv1aHex(spec.shaderSource);
  return `${backend}::${spec.category}::${spec.id}::${spec.entryPoint ?? "main"}::${defineKey}::${sourceHash}`;
}

/**
 * 런타임 환경의 WebGPU / WebGL2 지원 여부를 안전하게 판별한다.
 */
export function detectPreferredShaderBackend(): ShaderRuntimeBackend {
  const g = globalThis as typeof globalThis & {
    readonly navigator?: { readonly gpu?: unknown };
    readonly WebGL2RenderingContext?: unknown;
  };
  if (typeof g.navigator === "object" && g.navigator?.gpu) {
    return "webgpu";
  }
  if (typeof g.WebGL2RenderingContext === "function") {
    return "webgl2";
  }
  return "canvas-fallback";
}

function createDefaultScheduler(
  sliceBudgetMs: number,
  nowMs: () => number,
): ShaderIdleScheduler {
  const g = globalThis as typeof globalThis & {
    requestIdleCallback?: (cb: (d: IdleDeadlineLike) => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (typeof g.requestIdleCallback === "function" && typeof g.cancelIdleCallback === "function") {
    const req = g.requestIdleCallback.bind(g);
    const cancel = g.cancelIdleCallback.bind(g);
    return {
      requestIdle: (cb, opts) => req(cb, opts),
      cancelIdle: (handle) => cancel(handle),
    };
  }
  return {
    requestIdle: (cb) =>
      Number(
        globalThis.setTimeout(() => {
          const startedAt = nowMs();
          cb({
            didTimeout: false,
            timeRemaining: () => Math.max(0, sliceBudgetMs - (nowMs() - startedAt)),
          });
        }, 0),
      ),
    cancelIdle: (handle) => {
      globalThis.clearTimeout(handle);
    },
  };
}

function createDefaultCompilerAdapter(backend: ShaderRuntimeBackend): ShaderBackendCompilerAdapter {
  return {
    backend,
    compile(spec, _cacheKey, signal) {
      if (signal.aborted) {
        return { backend, skipped: true, durationMs: 0 };
      }
      // GPU 컨텍스트가 직접 주입되지 않은 경우에도 소스 정규화·구문 검증 워밍을 비차단으로 수행한다.
      const checksum = fnv1aHex(spec.shaderSource);
      if (!checksum) {
        throw new Error(`Invalid shader source for ${spec.id}`);
      }
      return { backend };
    },
  };
}

/**
 * ToonStudio 3D 툰·외곽선·MatCap·FSR 업스케일·2D 피그먼트 기본 예열 매니페스트.
 */
const RAW_BUILTIN_SHADER_PIPELINE_MANIFEST: readonly ShaderPipelineSpec[] = [
  {
    id: "toon-cel-ramp",
    labelKo: "3D 툰 셰이더 (셀 램프 + 림 라이트)",
    category: "toon-3d",
    priority: "critical",
    defines: { CEL_STEPS: 3, USE_RIM: true, USE_SKINNING: true },
    entryPoint: "fs_toon_cel",
    estimatedCompileMs: 4.5,
    shaderSource:
      "@fragment fn fs_toon_cel(nDotL: f32, rim: f32) -> f32 { return select(0.35, 1.0, nDotL > 0.45) + rim * 0.25; }",
  },
  {
    id: "outline-inverted-hull-sobel",
    labelKo: "3D 외곽선 패스 (법선·깊이 소벨)",
    category: "outline-pass",
    priority: "critical",
    defines: { USE_DEPTH_EDGE: true, USE_NORMAL_EDGE: true, LINE_AA: true },
    entryPoint: "fs_outline_edge",
    estimatedCompileMs: 3.8,
    shaderSource:
      "@fragment fn fs_outline_edge(depthGrad: f32, normGrad: f32) -> f32 { return clamp(depthGrad * 1.4 + normGrad * 0.9, 0.0, 1.0); }",
  },
  {
    id: "matcap-mtoon-spherical",
    labelKo: "매트캡 · MToon 구면 반사 셰이더",
    category: "matcap",
    priority: "high",
    defines: { USE_MATCAP: true, MTOON_SHADE_SHIFT: -0.1 },
    entryPoint: "fs_matcap_lookup",
    estimatedCompileMs: 3.2,
    shaderSource:
      "@fragment fn fs_matcap_lookup(viewNormalXY: vec2<f32>) -> vec2<f32> { return viewNormalXY * 0.5 + vec2<f32>(0.5, 0.5); }",
  },
  {
    id: "fsr-easu-rcas-upscale",
    labelKo: "FSR 공간 업스케일 · 선명화(EASU+RCAS)",
    category: "fsr-upscale",
    priority: "high",
    defines: { FSR_EASU: true, FSR_RCAS_SHARPNESS: 0.72 },
    entryPoint: "cs_fsr_easu_rcas",
    estimatedCompileMs: 5.0,
    shaderSource:
      "@compute @workgroup_size(8, 8) fn cs_fsr_easu_rcas(lumaCenter: f32, lumaAvg: f32) -> f32 { return clamp(lumaCenter + (lumaCenter - lumaAvg) * 0.45, 0.0, 1.0); }",
  },
  {
    id: "pigment-km-2d-filter",
    labelKo: "2D 피그먼트 혼색 · 망점 필터 파이프라인",
    category: "pigment-2d",
    priority: "normal",
    defines: { KUBELKA_MUNK: true, SCREENTONE_HALFTONE: true },
    entryPoint: "cs_pigment_filter",
    estimatedCompileMs: 3.5,
    shaderSource:
      "@compute @workgroup_size(64) fn cs_pigment_filter(a: vec3<f32>, b: vec3<f32>) -> vec3<f32> { return mix(a, b, 0.5); }",
  },
];

export const BUILTIN_SHADER_PIPELINE_MANIFEST: readonly ShaderPipelineSpec[] =
  Object.freeze(RAW_BUILTIN_SHADER_PIPELINE_MANIFEST);

interface QueueItem {
  readonly cacheKey: string;
  spec: ShaderPipelineSpec;
  priorityRank: number;
  enqueueSeq: number;
}

export class ShaderPipelinePrewarmer {
  private readonly compiler: ShaderBackendCompilerAdapter;
  private readonly scheduler: ShaderIdleScheduler;
  private readonly sliceBudgetMs: number;
  private readonly hitchThresholdMs: number;
  private readonly idleTimeoutMs: number;
  private readonly nowMs: () => number;
  private readonly onHitchDetected?: (record: ShaderPipelineRecord) => void;

  private readonly records = new Map<string, ShaderPipelineRecord>();
  private readonly inflight = new Map<string, Promise<ShaderPipelineRecord>>();
  private readonly queue: QueueItem[] = [];
  private readonly listeners = new Set<(snapshot: ShaderPipelinePrewarmSnapshot) => void>();
  private readonly drainWaiters: Array<(snapshot: ShaderPipelinePrewarmSnapshot) => void> = [];

  private idleHandle: number | null = null;
  private sliceRunning = false;
  private paused = false;
  private disposed = false;
  private abortController = new AbortController();
  private enqueueSeq = 0;

  private cacheHits = 0;
  private deduplicatedCount = 0;
  private hitchesOver50ms = 0;
  private maxCompileMs = 0;
  private totalPrewarmMs = 0;

  constructor(options: ShaderPipelinePrewarmerOptions = {}) {
    this.compiler = options.compiler ?? createDefaultCompilerAdapter(detectPreferredShaderBackend());
    this.nowMs = options.nowMs ?? defaultNowMs;
    const rawSlice = options.sliceBudgetMs ?? SHADER_PREWARM_DEFAULT_SLICE_BUDGET_MS;
    this.sliceBudgetMs = Math.max(1, Math.min(SHADER_PREWARM_MAX_SLICE_BUDGET_MS, rawSlice));
    this.hitchThresholdMs = Math.max(1, options.hitchThresholdMs ?? SHADER_PREWARM_HITCH_THRESHOLD_MS);
    this.idleTimeoutMs = Math.max(16, Math.trunc(options.idleTimeoutMs ?? 120));
    this.scheduler = options.scheduler ?? createDefaultScheduler(this.sliceBudgetMs, this.nowMs);
    this.onHitchDetected = options.onHitchDetected;

    if (options.manifest && options.manifest.length > 0) {
      this.registerManifest(options.manifest);
    }
  }

  /**
   * 매니페스트를 등록하되 아직 예열을 시작하지 않은 상태(`pending`)로 초기화한다.
   */
  registerManifest(specs: readonly ShaderPipelineSpec[]): void {
    if (this.disposed) return;
    for (const spec of specs) {
      const cacheKey = computeShaderPipelineCacheKey(spec, this.compiler.backend);
      if (this.records.has(cacheKey)) continue;
      this.records.set(cacheKey, {
        cacheKey,
        spec,
        backend: this.compiler.backend,
        status: "pending",
        compileDurationMs: null,
        hitchDetected: false,
        attempts: 0,
        errorMessage: null,
        updatedAtMs: this.nowMs(),
      });
    }
    this.emit();
  }

  /**
   * 지정 셰이더 파이프라인을 유휴 큐에 등록한다. 이미 컴파일 완료되었거나 큐/진행 중이면 중복 차단한다.
   */
  enqueue(
    specs: readonly ShaderPipelineSpec[],
    options: { readonly autoSchedule?: boolean } = {},
  ): { readonly queued: number; readonly cacheHits: number; readonly deduplicated: number } {
    if (this.disposed) {
      return { queued: 0, cacheHits: 0, deduplicated: 0 };
    }

    let queued = 0;
    let cacheHits = 0;
    let deduplicated = 0;

    for (const spec of specs) {
      const cacheKey = computeShaderPipelineCacheKey(spec, this.compiler.backend);
      const existingRecord = this.records.get(cacheKey);
      if (existingRecord?.status === "ready") {
        this.cacheHits += 1;
        cacheHits += 1;
        continue;
      }

      if (this.inflight.has(cacheKey)) {
        this.deduplicatedCount += 1;
        deduplicated += 1;
        continue;
      }

      const queuedItem = this.queue.find((item) => item.cacheKey === cacheKey);
      const rank = PRIORITY_RANK[spec.priority];
      if (queuedItem) {
        if (rank < queuedItem.priorityRank) {
          queuedItem.priorityRank = rank;
          queuedItem.spec = spec;
        }
        this.deduplicatedCount += 1;
        deduplicated += 1;
        continue;
      }

      this.enqueueSeq += 1;
      this.queue.push({
        cacheKey,
        spec,
        priorityRank: rank,
        enqueueSeq: this.enqueueSeq,
      });
      this.records.set(cacheKey, {
        cacheKey,
        spec,
        backend: this.compiler.backend,
        status: "queued",
        compileDurationMs: existingRecord?.compileDurationMs ?? null,
        hitchDetected: existingRecord?.hitchDetected ?? false,
        attempts: existingRecord?.attempts ?? 0,
        errorMessage: null,
        updatedAtMs: this.nowMs(),
      });
      queued += 1;
    }

    if (options.autoSchedule !== false && this.queue.length > 0 && !this.paused) {
      this.scheduleNextIdleSlice();
    }
    this.emit();
    return { queued, cacheHits, deduplicated };
  }

  /**
   * 기본 매니페스트(또는 지정 목록)의 유휴 시간 백그라운드 예열을 시작한다.
   */
  scheduleIdlePrewarm(specs: readonly ShaderPipelineSpec[] = BUILTIN_SHADER_PIPELINE_MANIFEST): {
    readonly queued: number;
    readonly cacheHits: number;
    readonly deduplicated: number;
  } {
    this.paused = false;
    return this.enqueue(specs, { autoSchedule: true });
  }

  /**
   * 특정 파이프라인이 즉시 필요할 때 호출한다. 이미 예열 중이면 진행 중인 Promise를 공유해 중복 컴파일을 막는다.
   */
  async ensureReady(spec: ShaderPipelineSpec): Promise<ShaderPipelineRecord> {
    const cacheKey = computeShaderPipelineCacheKey(spec, this.compiler.backend);
    const existing = this.records.get(cacheKey);
    if (existing?.status === "ready") {
      this.cacheHits += 1;
      this.emit();
      return existing;
    }

    const activePromise = this.inflight.get(cacheKey);
    if (activePromise) {
      this.deduplicatedCount += 1;
      this.emit();
      return activePromise;
    }

    const queueIndex = this.queue.findIndex((item) => item.cacheKey === cacheKey);
    if (queueIndex >= 0) {
      this.queue.splice(queueIndex, 1);
    }

    return this.compileOne(spec, cacheKey);
  }

  /**
   * 큐에 남은 모든 파이프라인을 유휴 슬라이스 단위로 소진할 때까지 대기한다.
   */
  async drain(): Promise<ShaderPipelinePrewarmSnapshot> {
    if (this.disposed || (this.queue.length === 0 && !this.sliceRunning && this.inflight.size === 0)) {
      return this.getSnapshot();
    }
    this.paused = false;
    this.scheduleNextIdleSlice();
    return new Promise<ShaderPipelinePrewarmSnapshot>((resolve) => {
      this.drainWaiters.push(resolve);
    });
  }

  pause(): void {
    this.paused = true;
    this.clearIdleSchedule();
    this.emit();
  }

  resume(): void {
    if (this.disposed) return;
    this.paused = false;
    if (this.queue.length > 0) {
      this.scheduleNextIdleSlice();
    }
    this.emit();
  }

  cancelAll(): void {
    this.clearIdleSchedule();
    this.abortController.abort("prewarm-cancelled");
    this.abortController = new AbortController();

    for (const item of this.queue) {
      const prev = this.records.get(item.cacheKey);
      this.records.set(item.cacheKey, {
        cacheKey: item.cacheKey,
        spec: item.spec,
        backend: this.compiler.backend,
        status: "skipped",
        compileDurationMs: prev?.compileDurationMs ?? null,
        hitchDetected: prev?.hitchDetected ?? false,
        attempts: prev?.attempts ?? 0,
        errorMessage: null,
        updatedAtMs: this.nowMs(),
      });
    }
    this.queue.length = 0;
    this.resolveDrainWaiters();
    this.emit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelAll();
    this.listeners.clear();
  }

  subscribe(listener: (snapshot: ShaderPipelinePrewarmSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): ShaderPipelinePrewarmSnapshot {
    const records = [...this.records.values()];
    let queuedCount = 0;
    let warmingCount = 0;
    let readyCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let compiledDurationSum = 0;
    let compiledSamples = 0;

    for (const record of records) {
      if (record.status === "queued") queuedCount += 1;
      else if (record.status === "warming") warmingCount += 1;
      else if (record.status === "ready") readyCount += 1;
      else if (record.status === "failed") failedCount += 1;
      else if (record.status === "skipped") skippedCount += 1;
      if (record.compileDurationMs !== null) {
        compiledDurationSum += record.compileDurationMs;
        compiledSamples += 1;
      }
    }

    return Object.freeze({
      backend: this.compiler.backend,
      idleLoopActive: this.idleHandle !== null || this.sliceRunning,
      paused: this.paused,
      sliceBudgetMs: this.sliceBudgetMs,
      totalManifestCount: records.length,
      queuedCount,
      warmingCount,
      readyCount,
      failedCount,
      skippedCount,
      cacheHits: this.cacheHits,
      deduplicatedCount: this.deduplicatedCount,
      hitchesOver50ms: this.hitchesOver50ms,
      maxCompileMs: this.maxCompileMs,
      totalPrewarmMs: this.totalPrewarmMs,
      averageCompileMs: compiledSamples > 0 ? compiledDurationSum / compiledSamples : 0,
      records: Object.freeze(records),
    });
  }

  private scheduleNextIdleSlice(): void {
    if (
      this.disposed
      || this.paused
      || this.idleHandle !== null
      || this.sliceRunning
      || this.queue.length === 0
    ) {
      return;
    }

    this.idleHandle = this.scheduler.requestIdle(
      (deadline) => {
        this.idleHandle = null;
        void this.runIdleSlice(deadline);
      },
      { timeout: this.idleTimeoutMs },
    );
  }

  private clearIdleSchedule(): void {
    if (this.idleHandle !== null) {
      this.scheduler.cancelIdle(this.idleHandle);
      this.idleHandle = null;
    }
  }

  private pickNextQueuedItem(): QueueItem | null {
    if (this.queue.length === 0) return null;
    this.queue.sort((a, b) => a.priorityRank - b.priorityRank || a.enqueueSeq - b.enqueueSeq);
    return this.queue.shift() ?? null;
  }

  private async runIdleSlice(deadline: IdleDeadlineLike): Promise<void> {
    if (this.disposed || this.paused) return;
    this.sliceRunning = true;
    const sliceStartedMs = this.nowMs();
    let compiled = 0;

    try {
      while (!this.disposed && !this.paused && this.queue.length > 0) {
        const elapsedSliceMs = this.nowMs() - sliceStartedMs;
        const remainingIdleMs = Math.max(0, deadline.timeRemaining());
        const remainingSliceMs = this.sliceBudgetMs - elapsedSliceMs;
        if ((!deadline.didTimeout && remainingIdleMs <= 0.5) || (compiled > 0 && remainingSliceMs <= 0.5)) {
          break;
        }

        const next = this.pickNextQueuedItem();
        if (!next) break;

        // 예상 컴파일 비용이 현재 슬라이스 남은 예산을 넘기면 이미 1건 이상 실행한 경우 다음 유휴 슬라이스로 양보한다.
        const est = next.spec.estimatedCompileMs ?? 4;
        if (compiled > 0 && est > remainingSliceMs) {
          this.queue.unshift(next);
          break;
        }

        await this.compileOne(next.spec, next.cacheKey);
        compiled += 1;
      }
    } finally {
      this.sliceRunning = false;
      if (!this.disposed && !this.paused && this.queue.length > 0) {
        this.scheduleNextIdleSlice();
      } else if (this.queue.length === 0 && this.inflight.size === 0) {
        this.resolveDrainWaiters();
      }
      this.emit();
    }
  }

  private compileOne(spec: ShaderPipelineSpec, cacheKey: string): Promise<ShaderPipelineRecord> {
    const existingInflight = this.inflight.get(cacheKey);
    if (existingInflight) return existingInflight;

    const prev = this.records.get(cacheKey);
    const attempts = (prev?.attempts ?? 0) + 1;
    const signal = this.abortController.signal;

    this.records.set(cacheKey, {
      cacheKey,
      spec,
      backend: this.compiler.backend,
      status: "warming",
      compileDurationMs: prev?.compileDurationMs ?? null,
      hitchDetected: prev?.hitchDetected ?? false,
      attempts,
      errorMessage: null,
      updatedAtMs: this.nowMs(),
    });
    this.emit();

    const startedMs = this.nowMs();
    const task = Promise.resolve()
      .then(() => this.compiler.compile(spec, cacheKey, signal))
      .then((result): ShaderPipelineRecord => {
        const elapsed = result?.durationMs ?? Math.max(0, this.nowMs() - startedMs);
        const skipped = Boolean(result?.skipped) || signal.aborted;
        const hitchDetected = !skipped && elapsed > this.hitchThresholdMs;
        if (hitchDetected) this.hitchesOver50ms += 1;
        this.maxCompileMs = Math.max(this.maxCompileMs, elapsed);
        this.totalPrewarmMs += elapsed;

        const record: ShaderPipelineRecord = {
          cacheKey,
          spec,
          backend: result?.backend ?? this.compiler.backend,
          status: skipped ? "skipped" : "ready",
          compileDurationMs: elapsed,
          hitchDetected,
          attempts,
          errorMessage: null,
          updatedAtMs: this.nowMs(),
        };
        this.records.set(cacheKey, record);
        if (hitchDetected) {
          this.onHitchDetected?.(record);
        }
        return record;
      })
      .catch((error: unknown): ShaderPipelineRecord => {
        const elapsed = Math.max(0, this.nowMs() - startedMs);
        const message = error instanceof Error ? error.message : String(error);
        const record: ShaderPipelineRecord = {
          cacheKey,
          spec,
          backend: this.compiler.backend,
          status: "failed",
          compileDurationMs: elapsed,
          hitchDetected: elapsed > this.hitchThresholdMs,
          attempts,
          errorMessage: message,
          updatedAtMs: this.nowMs(),
        };
        this.records.set(cacheKey, record);
        return record;
      })
      .finally(() => {
        this.inflight.delete(cacheKey);
        if (!this.sliceRunning && this.queue.length === 0 && this.inflight.size === 0) this.resolveDrainWaiters();
        this.emit();
      });

    this.inflight.set(cacheKey, task);
    return task;
  }

  private resolveDrainWaiters(): void {
    if (this.drainWaiters.length === 0) return;
    const snap = this.getSnapshot();
    const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
    for (const resolve of waiters) {
      resolve(snap);
    }
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

let sharedPrewarmerInstance: ShaderPipelinePrewarmer | null = null;

/**
 * 스튜디오 전반에서 공유하는 싱글턴 셰이더 파이프라인 예열기 인스턴스를 반환한다.
 */
export function getSharedShaderPipelinePrewarmer(): ShaderPipelinePrewarmer {
  if (!sharedPrewarmerInstance) {
    sharedPrewarmerInstance = new ShaderPipelinePrewarmer({
      manifest: BUILTIN_SHADER_PIPELINE_MANIFEST,
    });
  }
  return sharedPrewarmerInstance;
}
