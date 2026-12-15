/**
 * Zero-Copy 링버퍼 프레임 스케줄러, GPU/NPU 백엔드 우선순위 선택기 및 지연 시간 히스토그램.
 *
 * `crates/studio-native-gpu-npu-bridge/src/scheduler.rs`와 1:1 규칙으로 동작해
 * 데스크톱 네이티브 브릿지와 브라우저 WebGPU 폴백 경로 모두에서 일관된 프레임 예산을 보장한다.
 */

import { type SharedMemoryHandleMeta } from "./native-bridge-ipc-protocol";
import {
  negotiateNativeBridgeSession,
  type GraphicsBackend,
  type HostHardwareProbe,
  type NpuBackend,
  type ZeroCopyTransport,
} from "./vendor-session-negotiator";

export const HISTOGRAM_BUCKET_UPPER_US: readonly number[] = [
  250, 500, 1_000, 2_000, 4_000, 6_000, 8_333, 11_111, 16_667, 25_000, 33_333, 50_000, 75_000,
  100_000, 250_000,
];

export type ThermalPressureTier = "nominal" | "fair" | "serious" | "critical";
export type RingSlotState = "free" | "reserved" | "in-flight-gpu" | "completed";
export type RingAcquireRejectReason =
  | "backpressure-ring-full"
  | "invalid-sequence-regression"
  | "invalid-shared-memory";

export interface RingSlot {
  readonly index: number;
  state: RingSlotState;
  generation: number;
  sequence: number;
  shm: SharedMemoryHandleMeta;
  submitTimestampUs: number;
  deadlineUs: number;
  completedTimestampUs: number;
}

export interface RingSchedulerStats {
  readonly capacity: number;
  readonly freeSlots: number;
  readonly reservedSlots: number;
  readonly inFlightSlots: number;
  readonly completedSlots: number;
  readonly totalAcquired: number;
  readonly totalCompleted: number;
  readonly totalDroppedDeadline: number;
  readonly totalBackpressureRejects: number;
}

export interface LatencyHistogramSnapshot {
  readonly sampleCount: number;
  readonly overrunCount: number;
  readonly overrunRatioPpm: number;
  readonly minUs: number;
  readonly maxUs: number;
  readonly meanUs: number;
  readonly p50Us: number;
  readonly p95Us: number;
  readonly p99Us: number;
  readonly buckets: readonly number[];
}

export class LatencyHistogram {
  private readonly buckets: number[] = new Array<number>(16).fill(0);
  private sampleCount = 0;
  private overrunCount = 0;
  private minUs = Number.POSITIVE_INFINITY;
  private maxUs = 0;
  private sumUs = 0;

  record(latencyUs: number, frameBudgetUs: number): void {
    const safeLatency = Math.max(0, Math.round(latencyUs));
    let bucketIdx = HISTOGRAM_BUCKET_UPPER_US.length;
    for (let i = 0; i < HISTOGRAM_BUCKET_UPPER_US.length; i += 1) {
      if (safeLatency <= HISTOGRAM_BUCKET_UPPER_US[i]!) {
        bucketIdx = i;
        break;
      }
    }
    this.buckets[bucketIdx] += 1;
    this.sampleCount += 1;
    if (safeLatency > Math.max(1, frameBudgetUs)) {
      this.overrunCount += 1;
    }
    if (safeLatency < this.minUs) this.minUs = safeLatency;
    if (safeLatency > this.maxUs) this.maxUs = safeLatency;
    this.sumUs += safeLatency;
  }

  percentileUs(permille: number): number {
    if (this.sampleCount === 0) return 0;
    const clamped = Math.max(1, Math.min(1000, Math.round(permille)));
    const targetRank = Math.ceil((this.sampleCount * clamped) / 1000);
    let cumulative = 0;
    for (let idx = 0; idx < this.buckets.length; idx += 1) {
      cumulative += this.buckets[idx]!;
      if (cumulative >= targetRank) {
        return idx < HISTOGRAM_BUCKET_UPPER_US.length
          ? Math.max(HISTOGRAM_BUCKET_UPPER_US[idx]!, 0)
          : this.maxUs;
      }
    }
    return this.maxUs;
  }

  snapshot(): LatencyHistogramSnapshot {
    return {
      sampleCount: this.sampleCount,
      overrunCount: this.overrunCount,
      overrunRatioPpm:
        this.sampleCount === 0
          ? 0
          : Math.floor((this.overrunCount * 1_000_000) / this.sampleCount),
      minUs: this.sampleCount === 0 ? 0 : this.minUs,
      maxUs: this.maxUs,
      meanUs: this.sampleCount === 0 ? 0 : Math.floor(this.sumUs / this.sampleCount),
      p50Us: this.percentileUs(500),
      p95Us: this.percentileUs(950),
      p99Us: this.percentileUs(990),
      buckets: [...this.buckets],
    };
  }

  reset(): void {
    this.buckets.fill(0);
    this.sampleCount = 0;
    this.overrunCount = 0;
    this.minUs = Number.POSITIVE_INFINITY;
    this.maxUs = 0;
    this.sumUs = 0;
  }
}

export class ZeroCopyRingScheduler {
  private readonly slots: RingSlot[];
  private nextCursor = 0;
  private lastSequence = 0;
  private totalAcquired = 0;
  private totalCompleted = 0;
  private totalDroppedDeadline = 0;
  private totalBackpressureRejects = 0;

  constructor(capacity = 4) {
    const cap = Math.max(2, Math.min(64, Math.round(capacity)));
    const zeroBigInt = BigInt(0);
    this.slots = Array.from({ length: cap }, (_, index) => ({
      index,
      state: "free" as RingSlotState,
      generation: 0,
      sequence: 0,
      shm: { handleId: zeroBigInt, byteOffset: 0, byteLength: 0 },
      submitTimestampUs: 0,
      deadlineUs: 0,
      completedTimestampUs: 0,
    }));
  }

  sweepExpired(nowUs: number): number {
    let dropped = 0;
    for (const slot of this.slots) {
      if (
        (slot.state === "reserved" || slot.state === "in-flight-gpu") &&
        slot.deadlineUs > 0 &&
        nowUs > slot.deadlineUs
      ) {
        slot.state = "free";
        slot.generation += 1;
        dropped += 1;
        this.totalDroppedDeadline += 1;
      }
    }
    return dropped;
  }

  tryAcquireSlot(
    sequence: number,
    shm: SharedMemoryHandleMeta,
    nowUs: number,
    frameBudgetUs: number,
  ): { readonly ok: true; readonly slotIndex: number } | { readonly ok: false; readonly reason: RingAcquireRejectReason } {
    if (sequence <= 0 || sequence <= this.lastSequence) {
      return { ok: false, reason: "invalid-sequence-regression" };
    }
    if (shm.handleId <= BigInt(0) || shm.byteLength <= 0 || shm.byteOffset < 0) {
      return { ok: false, reason: "invalid-shared-memory" };
    }

    this.sweepExpired(nowUs);
    const cap = this.slots.length;
    for (let offset = 0; offset < cap; offset += 1) {
      const idx = (this.nextCursor + offset) % cap;
      const slot = this.slots[idx]!;
      if (slot.state === "free") {
        const budget = Math.max(100, frameBudgetUs);
        slot.state = "reserved";
        slot.generation += 1;
        slot.sequence = sequence;
        slot.shm = shm;
        slot.submitTimestampUs = nowUs;
        slot.deadlineUs = nowUs + budget;
        slot.completedTimestampUs = 0;
        this.lastSequence = sequence;
        this.nextCursor = (idx + 1) % cap;
        this.totalAcquired += 1;
        return { ok: true, slotIndex: idx };
      }
    }

    this.totalBackpressureRejects += 1;
    return { ok: false, reason: "backpressure-ring-full" };
  }

  markSubmittedGpu(slotIndex: number, sequence: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot || slot.state !== "reserved" || slot.sequence !== sequence) {
      return false;
    }
    slot.state = "in-flight-gpu";
    return true;
  }

  completeSlot(
    slotIndex: number,
    sequence: number,
    nowUs: number,
    budgetUs: number,
    histogram: LatencyHistogram,
  ): { readonly slotIndex: number; readonly sequence: number; readonly latencyUs: number; readonly missedDeadline: boolean } | null {
    const slot = this.slots[slotIndex];
    if (
      !slot ||
      (slot.state !== "reserved" && slot.state !== "in-flight-gpu") ||
      slot.sequence !== sequence
    ) {
      return null;
    }
    const latencyUs = Math.max(0, Math.round(nowUs - slot.submitTimestampUs));
    const missedDeadline = slot.deadlineUs > 0 && nowUs > slot.deadlineUs;
    slot.state = "completed";
    slot.completedTimestampUs = nowUs;
    this.totalCompleted += 1;
    histogram.record(latencyUs, Math.max(1, budgetUs));
    return { slotIndex, sequence, latencyUs, missedDeadline };
  }

  reclaimPresentedSlot(slotIndex: number, sequence: number): boolean {
    const slot = this.slots[slotIndex];
    if (!slot || slot.state !== "completed" || slot.sequence !== sequence) {
      return false;
    }
    slot.state = "free";
    slot.generation += 1;
    return true;
  }

  getStats(): RingSchedulerStats {
    let freeSlots = 0;
    let reservedSlots = 0;
    let inFlightSlots = 0;
    let completedSlots = 0;
    for (const slot of this.slots) {
      if (slot.state === "free") freeSlots += 1;
      else if (slot.state === "reserved") reservedSlots += 1;
      else if (slot.state === "in-flight-gpu") inFlightSlots += 1;
      else completedSlots += 1;
    }
    return {
      capacity: this.slots.length,
      freeSlots,
      reservedSlots,
      inFlightSlots,
      completedSlots,
      totalAcquired: this.totalAcquired,
      totalCompleted: this.totalCompleted,
      totalDroppedDeadline: this.totalDroppedDeadline,
      totalBackpressureRejects: this.totalBackpressureRejects,
    };
  }
}

export interface BackendPriorityPolicy {
  readonly thermalPressure?: ThermalPressureTier;
  readonly batterySaver?: boolean;
  readonly preferNpuOffload?: boolean;
}

export interface ScoredGpuBackend {
  readonly backend: GraphicsBackend;
  readonly score: number;
}

export interface ScoredNpuBackend {
  readonly backend: NpuBackend;
  readonly score: number;
}

export interface BackendPriorityPlan {
  readonly orderedGpuBackends: readonly ScoredGpuBackend[];
  readonly orderedNpuBackends: readonly ScoredNpuBackend[];
  readonly selectedGpu: GraphicsBackend;
  readonly selectedNpu: NpuBackend;
  readonly selectedZeroCopy: ZeroCopyTransport;
  readonly fallbackReason: string | null;
}

export function selectBackendPriorityPlan(
  probe: HostHardwareProbe,
  policy: BackendPriorityPolicy = {},
): BackendPriorityPlan {
  const thermal = policy.thermalPressure ?? "nominal";
  const batterySaver = policy.batterySaver ?? false;
  const preferNpuOffload = policy.preferNpuOffload ?? true;
  const session = negotiateNativeBridgeSession(probe);

  const gpuCandidates: { backend: GraphicsBackend; score: number }[] = [];
  if (probe.os === "browser-sandbox") {
    gpuCandidates.push({ backend: "webgpu-wgsl", score: 100 });
  } else if (probe.os === "macos" || probe.os === "ios") {
    if (probe.supportsMetal3) {
      gpuCandidates.push({ backend: "metal3", score: probe.unifiedMemory ? 100 : 94 });
    }
    gpuCandidates.push({ backend: "webgpu-wgsl", score: 72 });
  } else if (probe.os === "windows") {
    gpuCandidates.push({ backend: "directx12", score: 96 });
    gpuCandidates.push({ backend: "vulkan13", score: 90 });
    gpuCandidates.push({ backend: "webgpu-wgsl", score: 70 });
  } else {
    gpuCandidates.push({ backend: "vulkan13", score: 96 });
    gpuCandidates.push({ backend: "webgpu-wgsl", score: 72 });
  }

  let fallbackReason = session.fallbackReason;
  if (thermal === "critical") {
    for (const item of gpuCandidates) {
      item.score = item.backend === "webgpu-wgsl" ? item.score + 40 : Math.max(0, item.score - 35);
    }
    fallbackReason ??= "열 압력(Critical) 감지로 WebGPU 저전력 폴백을 최우선으로 전환했어요.";
  } else if (batterySaver && thermal === "serious") {
    fallbackReason ??= "절전·고발열 상태여서 경량 프레임 스케줄링 모드로 낮춰 유지해요.";
  }
  gpuCandidates.sort((a, b) => b.score - a.score);

  const npuCandidates: { backend: NpuBackend; score: number }[] = [];
  if (preferNpuOffload && session.npuBackend !== "webgpu-compute-fallback") {
    const score =
      thermal === "nominal" ? 98 : thermal === "fair" ? 92 : thermal === "serious" ? 84 : 55;
    npuCandidates.push({ backend: session.npuBackend, score });
  }
  npuCandidates.push({
    backend: "webgpu-compute-fallback",
    score: thermal === "critical" ? 85 : 64,
  });
  npuCandidates.sort((a, b) => b.score - a.score);

  const selectedGpu = gpuCandidates[0]!.backend;
  const selectedNpu = npuCandidates[0]!.backend;
  const selectedZeroCopy: ZeroCopyTransport =
    selectedGpu === "webgpu-wgsl" && probe.os === "browser-sandbox"
      ? "browser-arraybuffer-copy"
      : session.transport;

  return {
    orderedGpuBackends: gpuCandidates,
    orderedNpuBackends: npuCandidates,
    selectedGpu,
    selectedNpu,
    selectedZeroCopy,
    fallbackReason,
  };
}
