/**
 * Deterministic Fixed-Timestep Loop Engine (60Hz accumulator + priority lanes).
 *
 * - 고정 16.666ms(60Hz) 시뮬레이션 스텝과 상한 클램프(catch-up clamp)로 일시 정지·탭 복귀 시
 *   spiral-of-death를 막고, 결정적 물리·ECS·렌더·HUD 동기화 순서를 보장한다.
 * - 사전 할당된 링 버퍼(`Float64Array`)로 매 프레임 힙 할당 0회를 유지하며 p50/p95/long-task/drop-rate를 집계한다.
 * - `prefers-reduced-motion` 및 백그라운드 탭(`visibilityState === "hidden"`) 시 케이던스를 자동 감속한다.
 */

export type StudioLoopLane = "physics" | "ecs" | "render" | "hud-sync";

export const STUDIO_LOOP_LANE_ORDER: readonly StudioLoopLane[] = Object.freeze([
  "physics",
  "ecs",
  "render",
  "hud-sync",
]);

export const STUDIO_FIXED_TIMESTEP_MS = 1000 / 60;
export const STUDIO_DEFAULT_MAX_CATCHUP_DELTA_MS = 100;
export const STUDIO_DEFAULT_MAX_SUBSTEPS = 5;
export const STUDIO_LONG_TASK_THRESHOLD_MS = 50;
export const STUDIO_DEFAULT_REDUCED_MOTION_INTERVAL_MS = 1000 / 30;
export const STUDIO_DEFAULT_BACKGROUND_INTERVAL_MS = 1000;

export type StudioLoopCadenceMode = "normal" | "reduced-motion" | "background";

export interface StudioLoopStepContext {
  readonly fixedStepMs: number;
  readonly dtSec: number;
  readonly subStepIndex: number;
  readonly totalSteps: number;
  readonly elapsedSimMs: number;
  readonly frameIndex: number;
  readonly cadence: StudioLoopCadenceMode;
}

export interface StudioLoopSystem {
  readonly id: string;
  readonly lane: StudioLoopLane;
  /** 낮을수록 같은 레인 안에서 먼저 실행된다(기본 0). */
  readonly priority?: number;
  readonly step: (context: StudioLoopStepContext) => void;
}

export interface StudioLoopMetricsSnapshot {
  readonly sampleCount: number;
  readonly capacity: number;
  readonly totalFrames: number;
  readonly totalSteps: number;
  readonly droppedFrames: number;
  readonly dropRate: number;
  readonly longTaskCount: number;
  readonly longTaskRate: number;
  readonly avgFrameMs: number;
  readonly p50FrameMs: number;
  readonly p95FrameMs: number;
  readonly maxFrameMs: number;
  readonly lastDeltaMs: number;
  readonly cadence: StudioLoopCadenceMode;
}

export interface StudioLoopTickResult {
  readonly executed: boolean;
  readonly cadence: StudioLoopCadenceMode;
  readonly rawDeltaMs: number;
  readonly clampedDeltaMs: number;
  readonly subStepsExecuted: number;
  readonly renderExecuted: boolean;
  readonly hudSyncExecuted: boolean;
  readonly dropped: boolean;
  readonly elapsedSimMs: number;
}

export interface StudioLoopEngineOptions {
  readonly fixedStepMs?: number;
  readonly maxCatchupDeltaMs?: number;
  readonly maxSubSteps?: number;
  readonly metricsCapacity?: number;
  readonly reducedMotion?: boolean;
  readonly pageHidden?: boolean;
  readonly reducedMotionIntervalMs?: number;
  readonly backgroundIntervalMs?: number;
  readonly hudSyncMinIntervalMs?: number;
  readonly longTaskThresholdMs?: number;
}

export interface FrameTimingRingBuffer {
  record(frameDeltaMs: number, dropped: boolean, subStepsExecuted: number): void;
  snapshot(cadence?: StudioLoopCadenceMode): StudioLoopMetricsSnapshot;
  reset(): void;
}

interface InternalSystemEntry {
  readonly id: string;
  readonly lane: StudioLoopLane;
  readonly laneOrder: number;
  readonly priority: number;
  readonly sequence: number;
  readonly step: (context: StudioLoopStepContext) => void;
}

const LANE_INDEX: Readonly<Record<StudioLoopLane, number>> = {
  physics: 0,
  ecs: 1,
  render: 2,
  "hud-sync": 3,
};

function clampPositive(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function clampNonNegative(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function percentileFromSorted(sorted: Float64Array, length: number, quantile: number): number {
  if (length <= 0) return 0;
  const clampedQ = Math.min(1, Math.max(0, quantile));
  const index = Math.min(length - 1, Math.max(0, Math.ceil(length * clampedQ) - 1));
  return sorted[index] ?? 0;
}

/**
 * 60Hz 핫패스에서 매 프레임 배열이나 객체를 새로 만들지 않는 고정 용량 링 버퍼.
 * 정렬은 `snapshot()`을 실제로 읽을 때만 사전 할당된 스크래치 버퍼에 복사해 수행한다.
 */
export function createFrameTimingRingBuffer(
  requestedCapacity = 120,
  longTaskThresholdMs = STUDIO_LONG_TASK_THRESHOLD_MS,
): FrameTimingRingBuffer {
  const capacity = Math.max(4, Math.floor(clampPositive(requestedCapacity, 120)));
  const threshold = clampPositive(longTaskThresholdMs, STUDIO_LONG_TASK_THRESHOLD_MS);
  const samples = new Float64Array(capacity);
  const scratch = new Float64Array(capacity);

  let head = 0;
  let sampleCount = 0;
  let totalFrames = 0;
  let totalSteps = 0;
  let droppedFrames = 0;
  let longTaskCount = 0;
  let maxFrameMs = 0;
  let lastDeltaMs = 0;

  return {
    record(frameDeltaMs: number, dropped: boolean, subStepsExecuted: number): void {
      const safeDelta = Number.isFinite(frameDeltaMs) && frameDeltaMs >= 0 ? frameDeltaMs : 0;
      samples[head] = safeDelta;
      head = (head + 1) % capacity;
      if (sampleCount < capacity) sampleCount += 1;

      totalFrames += 1;
      totalSteps += Math.max(0, Math.floor(subStepsExecuted));
      if (dropped) droppedFrames += 1;
      if (safeDelta > threshold) longTaskCount += 1;
      if (safeDelta > maxFrameMs) maxFrameMs = safeDelta;
      lastDeltaMs = safeDelta;
    },

    snapshot(cadence: StudioLoopCadenceMode = "normal"): StudioLoopMetricsSnapshot {
      let sum = 0;
      for (let i = 0; i < sampleCount; i += 1) {
        const value = samples[i] ?? 0;
        scratch[i] = value;
        sum += value;
      }
      if (sampleCount > 1) {
        scratch.subarray(0, sampleCount).sort();
      }
      const avgFrameMs = sampleCount > 0 ? sum / sampleCount : 0;
      const p50FrameMs = percentileFromSorted(scratch, sampleCount, 0.5);
      const p95FrameMs = percentileFromSorted(scratch, sampleCount, 0.95);

      return {
        sampleCount,
        capacity,
        totalFrames,
        totalSteps,
        droppedFrames,
        dropRate: totalFrames > 0 ? droppedFrames / totalFrames : 0,
        longTaskCount,
        longTaskRate: totalFrames > 0 ? longTaskCount / totalFrames : 0,
        avgFrameMs,
        p50FrameMs,
        p95FrameMs,
        maxFrameMs,
        lastDeltaMs,
        cadence,
      };
    },

    reset(): void {
      samples.fill(0);
      scratch.fill(0);
      head = 0;
      sampleCount = 0;
      totalFrames = 0;
      totalSteps = 0;
      droppedFrames = 0;
      longTaskCount = 0;
      maxFrameMs = 0;
      lastDeltaMs = 0;
    },
  };
}

export interface StudioLoopEngine {
  registerSystem(system: StudioLoopSystem): () => void;
  unregisterSystem(id: string): boolean;
  listSystemIds(): readonly string[];
  step(timestampMs: number): StudioLoopTickResult;
  setReducedMotion(enabled: boolean): void;
  setPageHidden(hidden: boolean): void;
  getCadenceMode(): StudioLoopCadenceMode;
  getMetrics(): StudioLoopMetricsSnapshot;
  reset(): void;
  start(): () => void;
  stop(): void;
  isRunning(): boolean;
}

export function createStudioLoopEngine(
  options: StudioLoopEngineOptions = {},
): StudioLoopEngine {
  const fixedStepMs = clampPositive(options.fixedStepMs, STUDIO_FIXED_TIMESTEP_MS);
  const maxCatchupDeltaMs = clampPositive(
    options.maxCatchupDeltaMs,
    STUDIO_DEFAULT_MAX_CATCHUP_DELTA_MS,
  );
  const maxSubSteps = Math.max(1, Math.floor(clampPositive(options.maxSubSteps, STUDIO_DEFAULT_MAX_SUBSTEPS)));
  const reducedMotionIntervalMs = clampPositive(
    options.reducedMotionIntervalMs,
    STUDIO_DEFAULT_REDUCED_MOTION_INTERVAL_MS,
  );
  const backgroundIntervalMs = clampPositive(
    options.backgroundIntervalMs,
    STUDIO_DEFAULT_BACKGROUND_INTERVAL_MS,
  );
  const hudSyncMinIntervalMs = clampNonNegative(options.hudSyncMinIntervalMs, 0);

  const ring = createFrameTimingRingBuffer(
    options.metricsCapacity ?? 120,
    options.longTaskThresholdMs ?? STUDIO_LONG_TASK_THRESHOLD_MS,
  );

  let reducedMotion = Boolean(options.reducedMotion);
  let pageHidden = Boolean(options.pageHidden);
  let nextSequence = 0;
  let systems: InternalSystemEntry[] = [];
  let physicsSystems: InternalSystemEntry[] = [];
  let ecsSystems: InternalSystemEntry[] = [];
  let renderSystems: InternalSystemEntry[] = [];
  let hudSyncSystems: InternalSystemEntry[] = [];

  let lastTimestampMs: number | null = null;
  let lastCadenceTickMs: number | null = null;
  let lastHudSyncMs: number | null = null;
  let accumulatorMs = 0;
  let elapsedSimMs = 0;
  let frameIndex = 0;
  let rafId: number | null = null;
  let running = false;
  let cleanupListeners: (() => void) | null = null;

  function rebuildLaneBuckets(): void {
    const sorted = [...systems].sort((a, b) => {
      if (a.laneOrder !== b.laneOrder) return a.laneOrder - b.laneOrder;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.sequence - b.sequence;
    });
    systems = sorted;
    physicsSystems = sorted.filter((entry) => entry.lane === "physics");
    ecsSystems = sorted.filter((entry) => entry.lane === "ecs");
    renderSystems = sorted.filter((entry) => entry.lane === "render");
    hudSyncSystems = sorted.filter((entry) => entry.lane === "hud-sync");
  }

  function getCadenceMode(): StudioLoopCadenceMode {
    if (pageHidden) return "background";
    if (reducedMotion) return "reduced-motion";
    return "normal";
  }

  function minFrameIntervalForCadence(cadence: StudioLoopCadenceMode): number {
    if (cadence === "background") return backgroundIntervalMs;
    if (cadence === "reduced-motion") return reducedMotionIntervalMs;
    return 0;
  }

  function runBucket(bucket: readonly InternalSystemEntry[], context: StudioLoopStepContext): void {
    for (let i = 0; i < bucket.length; i += 1) {
      bucket[i]!.step(context);
    }
  }

  function step(timestampMs: number): StudioLoopTickResult {
    const safeNow = Number.isFinite(timestampMs) ? timestampMs : 0;
    const cadence = getCadenceMode();

    if (lastTimestampMs === null) {
      lastTimestampMs = safeNow;
      lastCadenceTickMs = safeNow;
      return {
        executed: false,
        cadence,
        rawDeltaMs: 0,
        clampedDeltaMs: 0,
        subStepsExecuted: 0,
        renderExecuted: false,
        hudSyncExecuted: false,
        dropped: false,
        elapsedSimMs,
      };
    }

    const rawDeltaMs = Math.max(0, safeNow - lastTimestampMs);
    lastTimestampMs = safeNow;

    const cadenceInterval = minFrameIntervalForCadence(cadence);
    if (cadenceInterval > 0 && lastCadenceTickMs !== null && safeNow - lastCadenceTickMs < cadenceInterval) {
      return {
        executed: false,
        cadence,
        rawDeltaMs,
        clampedDeltaMs: 0,
        subStepsExecuted: 0,
        renderExecuted: false,
        hudSyncExecuted: false,
        dropped: false,
        elapsedSimMs,
      };
    }

    const sinceCadenceMs = lastCadenceTickMs !== null ? Math.max(0, safeNow - lastCadenceTickMs) : rawDeltaMs;
    lastCadenceTickMs = safeNow;

    const deltaForAccumulator = cadenceInterval > 0 ? sinceCadenceMs : rawDeltaMs;
    const clampedDeltaMs = Math.min(deltaForAccumulator, maxCatchupDeltaMs);
    const wasClamped = deltaForAccumulator > maxCatchupDeltaMs;
    accumulatorMs += clampedDeltaMs;

    let subStepsExecuted = 0;
    const stepEpsilonMs = 1e-6;
    const maxBudget = fixedStepMs * maxSubSteps;
    if (accumulatorMs > maxBudget) {
      accumulatorMs = maxBudget;
    }

    const plannedSteps = Math.min(maxSubSteps, Math.floor((accumulatorMs + stepEpsilonMs) / fixedStepMs));
    const dtSec = fixedStepMs / 1000;

    while (subStepsExecuted < plannedSteps && accumulatorMs + stepEpsilonMs >= fixedStepMs) {
      elapsedSimMs += fixedStepMs;
      const subContext: StudioLoopStepContext = {
        fixedStepMs,
        dtSec,
        subStepIndex: subStepsExecuted,
        totalSteps: plannedSteps,
        elapsedSimMs,
        frameIndex,
        cadence,
      };
      runBucket(physicsSystems, subContext);
      runBucket(ecsSystems, subContext);
      accumulatorMs = Math.max(0, accumulatorMs - fixedStepMs);
      subStepsExecuted += 1;
    }

    const dropped = wasClamped || rawDeltaMs > fixedStepMs * 1.5;
    ring.record(rawDeltaMs, dropped, subStepsExecuted);

    let renderExecuted = false;
    if (cadence !== "background" && renderSystems.length > 0) {
      const renderContext: StudioLoopStepContext = {
        fixedStepMs,
        dtSec: clampedDeltaMs / 1000,
        subStepIndex: 0,
        totalSteps: subStepsExecuted,
        elapsedSimMs,
        frameIndex,
        cadence,
      };
      runBucket(renderSystems, renderContext);
      renderExecuted = true;
    }

    let hudSyncExecuted = false;
    const hudDue =
      hudSyncSystems.length > 0
      && (hudSyncMinIntervalMs === 0 || lastHudSyncMs === null || safeNow - lastHudSyncMs >= hudSyncMinIntervalMs);

    if (hudDue) {
      lastHudSyncMs = safeNow;
      const hudContext: StudioLoopStepContext = {
        fixedStepMs,
        dtSec: clampedDeltaMs / 1000,
        subStepIndex: 0,
        totalSteps: subStepsExecuted,
        elapsedSimMs,
        frameIndex,
        cadence,
      };
      runBucket(hudSyncSystems, hudContext);
      hudSyncExecuted = true;
    }

    frameIndex += 1;
    return {
      executed: true,
      cadence,
      rawDeltaMs,
      clampedDeltaMs,
      subStepsExecuted,
      renderExecuted,
      hudSyncExecuted,
      dropped,
      elapsedSimMs,
    };
  }

  function stop(): void {
    running = false;
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    cleanupListeners?.();
    cleanupListeners = null;
  }

  function start(): () => void {
    if (running) return stop;
    if (typeof requestAnimationFrame !== "function") {
      return stop;
    }
    running = true;

    const detachCallbacks: Array<() => void> = [];
    if (typeof document !== "undefined") {
      pageHidden = document.visibilityState === "hidden";
      const onVisibility = () => {
        pageHidden = document.visibilityState === "hidden";
      };
      document.addEventListener("visibilitychange", onVisibility);
      detachCallbacks.push(() => document.removeEventListener("visibilitychange", onVisibility));
    }
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
      reducedMotion = mql.matches;
      const onMotionChange = (event: MediaQueryListEvent) => {
        reducedMotion = event.matches;
      };
      mql.addEventListener("change", onMotionChange);
      detachCallbacks.push(() => mql.removeEventListener("change", onMotionChange));
    }
    cleanupListeners = () => {
      for (const fn of detachCallbacks) fn();
    };

    const tick = (nowMs: number) => {
      if (!running) return;
      step(nowMs);
      if (running) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return stop;
  }

  return {
    registerSystem(system: StudioLoopSystem): () => void {
      const existingIndex = systems.findIndex((entry) => entry.id === system.id);
      if (existingIndex >= 0) {
        systems.splice(existingIndex, 1);
      }
      systems.push({
        id: system.id,
        lane: system.lane,
        laneOrder: LANE_INDEX[system.lane],
        priority: system.priority ?? 0,
        sequence: nextSequence,
        step: system.step,
      });
      nextSequence += 1;
      rebuildLaneBuckets();
      return () => {
        this.unregisterSystem(system.id);
      };
    },

    unregisterSystem(id: string): boolean {
      const before = systems.length;
      systems = systems.filter((entry) => entry.id !== id);
      if (systems.length !== before) {
        rebuildLaneBuckets();
        return true;
      }
      return false;
    },

    listSystemIds(): readonly string[] {
      return systems.map((entry) => entry.id);
    },

    step,

    setReducedMotion(enabled: boolean): void {
      reducedMotion = Boolean(enabled);
    },

    setPageHidden(hidden: boolean): void {
      pageHidden = Boolean(hidden);
    },

    getCadenceMode,

    getMetrics(): StudioLoopMetricsSnapshot {
      return ring.snapshot(getCadenceMode());
    },

    reset(): void {
      lastTimestampMs = null;
      lastCadenceTickMs = null;
      lastHudSyncMs = null;
      accumulatorMs = 0;
      elapsedSimMs = 0;
      frameIndex = 0;
      ring.reset();
    },

    start,
    stop,
    isRunning(): boolean {
      return running;
    },
  };
}
