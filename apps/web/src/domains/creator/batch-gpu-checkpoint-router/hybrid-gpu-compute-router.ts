/**
 * 균형형 온디바이스 WebGPU × 예산 상한 서버 GPU 하이브리드 컴퓨트 라우터 & 2단계 정수 KRW 원장.
 *
 * - 일상 창작 작업은 로컬 WebGPU 최우선, 미지원/디바이스 로스트 시 결정론적 WASM64/CPU 폴백
 * - 고부하 배치만 사용자 명시 승인 + 단가/월간 상한 가드 통과 시 서버 GPU 라우팅
 * - 정수 KRW 원장: NaN/음수/Infinity/소수 거부, `settledJobIds` 리플레이 이중 차감 차단,
 *   초기 미매칭 `reservedKrw > 0` 거부, `hardCapEnforced: false` 소프트캡 경고/명시 초과 승인 구분
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export const HYBRID_GPU_WORKLOAD_KINDS = [
  "realtime-brush-stroke",
  "tile-composite-2d",
  "bg3d-npr-line-extract",
  "color-assist-flat",
  "heavy-4k-upscale-batch",
  "video-animatic-transcode",
] as const;

export type HybridGpuWorkloadKind = (typeof HYBRID_GPU_WORKLOAD_KINDS)[number];

export type DeviceThermalState = "nominal" | "fair" | "serious" | "critical";

export type HybridComputeRouteTarget =
  | "on-device-webgpu"
  | "on-device-wasm-cpu"
  | "server-gpu-capped"
  | "queued-offpeak-or-local-downgrade";

export type HybridRouteBlockReasonCode =
  | "none"
  | "server-approval-required"
  | "per-job-cap-exceeded"
  | "monthly-hard-cap-reached"
  | "soft-cap-overrun-approval-required"
  | "duplicate-job-id"
  | "concurrent-budget-race-guarded";

export interface WorkloadDescriptor {
  readonly kind: HybridGpuWorkloadKind;
  readonly labelKo: string;
  readonly interactive: boolean;
  readonly baseServerUnitCostKrw: number;
  readonly minVramGbForLocalWebGpu: number;
  readonly heavyLocalThresholdUnits: number;
}

export const HYBRID_WORKLOAD_CATALOG: Readonly<
  Record<HybridGpuWorkloadKind, WorkloadDescriptor>
> = Object.freeze({
  "realtime-brush-stroke": Object.freeze({
    kind: "realtime-brush-stroke",
    labelKo: "실시간 브러시 스트로크",
    interactive: true,
    baseServerUnitCostKrw: 0,
    minVramGbForLocalWebGpu: 1,
    heavyLocalThresholdUnits: 999,
  }),
  "tile-composite-2d": Object.freeze({
    kind: "tile-composite-2d",
    labelKo: "2D 타일 레이어 합성",
    interactive: true,
    baseServerUnitCostKrw: 0,
    minVramGbForLocalWebGpu: 1,
    heavyLocalThresholdUnits: 999,
  }),
  "bg3d-npr-line-extract": Object.freeze({
    kind: "bg3d-npr-line-extract",
    labelKo: "3D 배경 NPR 선화 추출",
    interactive: true,
    baseServerUnitCostKrw: 0,
    minVramGbForLocalWebGpu: 2,
    heavyLocalThresholdUnits: 999,
  }),
  "color-assist-flat": Object.freeze({
    kind: "color-assist-flat",
    labelKo: "밑색·채색 보조",
    interactive: true,
    baseServerUnitCostKrw: 0,
    minVramGbForLocalWebGpu: 2,
    heavyLocalThresholdUnits: 999,
  }),
  "heavy-4k-upscale-batch": Object.freeze({
    kind: "heavy-4k-upscale-batch",
    labelKo: "4K 일괄 업스케일 배치",
    interactive: false,
    baseServerUnitCostKrw: 450,
    minVramGbForLocalWebGpu: 8,
    heavyLocalThresholdUnits: 4,
  }),
  "video-animatic-transcode": Object.freeze({
    kind: "video-animatic-transcode",
    labelKo: "애니매틱 장편 영상 트랜스코딩",
    interactive: false,
    baseServerUnitCostKrw: 600,
    minVramGbForLocalWebGpu: 8,
    heavyLocalThresholdUnits: 3,
  }),
});

export interface DeviceComputeProfile {
  readonly webgpuAvailable: boolean;
  readonly webgpuDeviceLost?: boolean;
  readonly vramTierGb: number;
  readonly thermalState: DeviceThermalState;
  readonly batteryPct: number;
  readonly isOnAcPower: boolean;
  readonly prefersLowPower: boolean;
}

export interface ServerGpuBudgetPolicy {
  readonly monthlyBudgetKrw: number;
  readonly spentKrw: number;
  readonly reservedKrw?: number;
  readonly hardCapEnforced: boolean;
  readonly perJobMaxKrw: number;
}

export interface HybridComputeJobRequest {
  readonly jobId: string;
  readonly workload: HybridGpuWorkloadKind;
  readonly complexityUnits: number;
  readonly userExplicitlyApprovedServerGpu: boolean;
  readonly preferServerWhenEligible?: boolean;
  /** `hardCapEnforced: false`(소프트캡)일 때만 월간 예산 초과분 명시 승인 허용. */
  readonly allowSoftCapOverrun?: boolean;
}

export interface HybridComputeRouteDecision {
  readonly jobId: string;
  readonly workload: HybridGpuWorkloadKind;
  readonly route: HybridComputeRouteTarget;
  readonly estimatedServerCostKrw: number;
  readonly requiresBudgetReservation: boolean;
  readonly softCapOverrunWarning: boolean;
  readonly localThrottleMode: "full" | "eco-half-rate" | "chunked-low-power";
  readonly blockReasonCode: HybridRouteBlockReasonCode;
  readonly explanationKo: string;
}

export interface ServerGpuBudgetLedgerSnapshot {
  readonly monthlyBudgetKrw: number;
  readonly spentKrw: number;
  readonly reservedKrw: number;
  readonly remainingKrw: number;
  readonly utilizationPct: number;
  readonly activeReservationCount: number;
  readonly settledJobCount: number;
  readonly hardCapEnforced: boolean;
  readonly perJobMaxKrw: number;
}

export interface BudgetReserveOptions {
  readonly allowSoftCapOverrun?: boolean;
}

export type BudgetReserveResult =
  | Readonly<{
      ok: true;
      jobId: string;
      reservedAmountKrw: number;
      remainingKrw: number;
      softCapOverrun: boolean;
    }>
  | Readonly<{
      ok: false;
      jobId: string;
      reasonCode:
        | "per-job-cap-exceeded"
        | "hard-cap-exceeded"
        | "soft-cap-overrun-approval-required"
        | "duplicate-job-id";
      remainingKrw: number;
    }>;

export type BudgetSettleResult =
  | Readonly<{
      ok: true;
      jobId: string;
      settledAmountKrw: number;
      refundedKrw: number;
      remainingKrw: number;
    }>
  | Readonly<{
      ok: false;
      jobId: string;
      reasonCode: "reservation-not-found" | "commit-exceeds-reservation";
      remainingKrw: number;
    }>;

export interface ServerGpuBudgetLedger {
  reserve(jobId: string, amountKrw: number, options?: BudgetReserveOptions): BudgetReserveResult;
  commit(jobId: string, actualCostKrw?: number): BudgetSettleResult;
  release(jobId: string): BudgetSettleResult;
  setHardCapEnforced(enforced: boolean): void;
  getSnapshot(): ServerGpuBudgetLedgerSnapshot;
}

/** 금액(KRW)을 음수가 아닌 안전 정수로 엄격 검증한다. */
export function assertSafeNonNegativeKrw(value: number, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${fieldName} 값은 0 이상의 안전 정수(KRW)여야 합니다.`);
  }
  return value;
}

/** 작업 종류와 복잡도 단위에 따른 결정론적 서버 GPU 단가(정수 KRW)를 계산한다. */
export function estimateServerGpuCostKrw(
  workload: HybridGpuWorkloadKind,
  complexityUnits: number,
): number {
  const descriptor = HYBRID_WORKLOAD_CATALOG[workload];
  if (descriptor.interactive || descriptor.baseServerUnitCostKrw === 0) {
    return 0;
  }
  if (!Number.isFinite(complexityUnits) || complexityUnits <= 0) {
    throw new RangeError("complexityUnits는 0보다 큰 유한한 수여야 합니다.");
  }
  const units = Math.max(1, Math.ceil(complexityUnits));
  const raw = Math.trunc(descriptor.baseServerUnitCostKrw * units);
  return assertSafeNonNegativeKrw(raw, "estimatedServerCostKrw");
}

function sanitizeDeviceProfile(device: DeviceComputeProfile): DeviceComputeProfile {
  const vram = Number.isFinite(device.vramTierGb) ? Math.max(0, device.vramTierGb) : 0;
  const battery = Number.isFinite(device.batteryPct)
    ? Math.max(0, Math.min(100, Math.round(device.batteryPct)))
    : 0;
  return {
    webgpuAvailable: Boolean(device.webgpuAvailable),
    webgpuDeviceLost: Boolean(device.webgpuDeviceLost),
    vramTierGb: vram,
    thermalState: device.thermalState,
    batteryPct: battery,
    isOnAcPower: Boolean(device.isOnAcPower),
    prefersLowPower: Boolean(device.prefersLowPower),
  };
}

/**
 * 2단계(reserve → commit / release) 정수 KRW 예산 원장을 생성한다.
 * - `settledJobIds` 집합으로 확정된 작업의 리플레이 이중 차감을 차단한다.
 * - 활성 예약 맵 없이 0보다 큰 초기 `reservedKrw` 주입을 거부해 고착 누수를 방지한다.
 */
export function createServerGpuBudgetLedger(
  initialPolicy: ServerGpuBudgetPolicy,
): ServerGpuBudgetLedger {
  const monthlyBudgetKrw = assertSafeNonNegativeKrw(
    initialPolicy.monthlyBudgetKrw,
    "monthlyBudgetKrw",
  );
  let spentKrw = assertSafeNonNegativeKrw(initialPolicy.spentKrw, "spentKrw");
  const initialReserved = assertSafeNonNegativeKrw(
    initialPolicy.reservedKrw ?? 0,
    "reservedKrw",
  );
  if (initialReserved > 0) {
    throw new RangeError("초기 원장 생성 시 활성 예약 맵 없이 0보다 큰 reservedKrw를 지정할 수 없습니다.");
  }
  const perJobMaxKrw = assertSafeNonNegativeKrw(initialPolicy.perJobMaxKrw, "perJobMaxKrw");
  let hardCapEnforced = Boolean(initialPolicy.hardCapEnforced);

  const activeReservations = new Map<string, number>();
  const settledJobIds = new Set<string>();
  let reservedKrw = 0;

  function remainingKrw(): number {
    return Math.max(0, monthlyBudgetKrw - spentKrw - reservedKrw);
  }

  function reserve(
    jobId: string,
    amountKrw: number,
    options: BudgetReserveOptions = {},
  ): BudgetReserveResult {
    const cleanId = jobId.trim();
    if (!cleanId) {
      throw new RangeError("jobId는 비워 둘 수 없습니다.");
    }
    const cost = assertSafeNonNegativeKrw(amountKrw, "amountKrw");
    if (activeReservations.has(cleanId) || settledJobIds.has(cleanId)) {
      return Object.freeze({
        ok: false,
        jobId: cleanId,
        reasonCode: "duplicate-job-id",
        remainingKrw: remainingKrw(),
      });
    }
    if (cost > perJobMaxKrw) {
      return Object.freeze({
        ok: false,
        jobId: cleanId,
        reasonCode: "per-job-cap-exceeded",
        remainingKrw: remainingKrw(),
      });
    }

    const wouldExceedMonthly = spentKrw + reservedKrw + cost > monthlyBudgetKrw;
    if (wouldExceedMonthly) {
      if (hardCapEnforced) {
        return Object.freeze({
          ok: false,
          jobId: cleanId,
          reasonCode: "hard-cap-exceeded",
          remainingKrw: remainingKrw(),
        });
      }
      if (!options.allowSoftCapOverrun) {
        return Object.freeze({
          ok: false,
          jobId: cleanId,
          reasonCode: "soft-cap-overrun-approval-required",
          remainingKrw: remainingKrw(),
        });
      }
    }

    activeReservations.set(cleanId, cost);
    reservedKrw += cost;
    return Object.freeze({
      ok: true,
      jobId: cleanId,
      reservedAmountKrw: cost,
      remainingKrw: remainingKrw(),
      softCapOverrun: wouldExceedMonthly,
    });
  }

  function commit(jobId: string, actualCostKrw?: number): BudgetSettleResult {
    const cleanId = jobId.trim();
    const reserved = activeReservations.get(cleanId);
    if (reserved === undefined) {
      return Object.freeze({
        ok: false,
        jobId: cleanId,
        reasonCode: "reservation-not-found",
        remainingKrw: remainingKrw(),
      });
    }
    const actual =
      actualCostKrw === undefined
        ? reserved
        : assertSafeNonNegativeKrw(actualCostKrw, "actualCostKrw");
    if (actual > reserved) {
      return Object.freeze({
        ok: false,
        jobId: cleanId,
        reasonCode: "commit-exceeds-reservation",
        remainingKrw: remainingKrw(),
      });
    }
    activeReservations.delete(cleanId);
    settledJobIds.add(cleanId);
    reservedKrw -= reserved;
    spentKrw += actual;
    return Object.freeze({
      ok: true,
      jobId: cleanId,
      settledAmountKrw: actual,
      refundedKrw: reserved - actual,
      remainingKrw: remainingKrw(),
    });
  }

  function release(jobId: string): BudgetSettleResult {
    const cleanId = jobId.trim();
    const reserved = activeReservations.get(cleanId);
    if (reserved === undefined) {
      return Object.freeze({
        ok: false,
        jobId: cleanId,
        reasonCode: "reservation-not-found",
        remainingKrw: remainingKrw(),
      });
    }
    activeReservations.delete(cleanId);
    reservedKrw -= reserved;
    return Object.freeze({
      ok: true,
      jobId: cleanId,
      settledAmountKrw: 0,
      refundedKrw: reserved,
      remainingKrw: remainingKrw(),
    });
  }

  function setHardCapEnforced(enforced: boolean): void {
    hardCapEnforced = Boolean(enforced);
  }

  function getSnapshot(): ServerGpuBudgetLedgerSnapshot {
    const committedAndReserved = spentKrw + reservedKrw;
    const utilizationPct =
      monthlyBudgetKrw > 0
        ? Math.min(100, Math.round((committedAndReserved / monthlyBudgetKrw) * 1000) / 10)
        : 100;
    return Object.freeze({
      monthlyBudgetKrw,
      spentKrw,
      reservedKrw,
      remainingKrw: remainingKrw(),
      utilizationPct,
      activeReservationCount: activeReservations.size,
      settledJobCount: settledJobIds.size,
      hardCapEnforced,
      perJobMaxKrw,
    });
  }

  return {
    reserve,
    commit,
    release,
    setHardCapEnforced,
    getSnapshot,
  };
}

/** 작업 특성·기기 열/배터리/VRAM·월간 서버 GPU 예산 정책을 종합해 결정론적으로 실행 경로를 결정한다. */
export function routeHybridGpuComputeJob(
  job: HybridComputeJobRequest,
  rawDevice: DeviceComputeProfile,
  budget: ServerGpuBudgetPolicy,
): HybridComputeRouteDecision {
  const cleanJobId = job.jobId.trim();
  if (!cleanJobId) {
    throw new RangeError("jobId는 비워 둘 수 없습니다.");
  }
  const monthlyBudgetKrw = assertSafeNonNegativeKrw(budget.monthlyBudgetKrw, "monthlyBudgetKrw");
  const spentKrw = assertSafeNonNegativeKrw(budget.spentKrw, "spentKrw");
  const reservedKrw = assertSafeNonNegativeKrw(budget.reservedKrw ?? 0, "reservedKrw");
  const perJobMaxKrw = assertSafeNonNegativeKrw(budget.perJobMaxKrw, "perJobMaxKrw");

  const device = sanitizeDeviceProfile(rawDevice);
  const descriptor = HYBRID_WORKLOAD_CATALOG[job.workload];
  const webgpuUsable = device.webgpuAvailable && !device.webgpuDeviceLost;
  const lowBatteryUnplugged = !device.isOnAcPower && device.batteryPct <= 20;
  const thermalStrained = device.thermalState === "serious" || device.thermalState === "critical";

  // 1. 실시간/일상 창작 작업: 온디바이스 최우선
  if (descriptor.interactive) {
    if (!webgpuUsable) {
      return Object.freeze({
        jobId: cleanJobId,
        workload: job.workload,
        route: "on-device-wasm-cpu",
        estimatedServerCostKrw: 0,
        requiresBudgetReservation: false,
        softCapOverrunWarning: false,
        localThrottleMode: thermalStrained || lowBatteryUnplugged ? "eco-half-rate" : "full",
        blockReasonCode: "none",
        explanationKo: device.webgpuDeviceLost
          ? "WebGPU 디바이스 로스트가 감지되어 로컬 WASM64/CPU 안전 폴백으로 전환했습니다."
          : "WebGPU를 사용할 수 없어 로컬 WASM64/CPU 결정론 경로로 실행합니다.",
      });
    }
    if (device.vramTierGb < descriptor.minVramGbForLocalWebGpu) {
      return Object.freeze({
        jobId: cleanJobId,
        workload: job.workload,
        route: "on-device-wasm-cpu",
        estimatedServerCostKrw: 0,
        requiresBudgetReservation: false,
        softCapOverrunWarning: false,
        localThrottleMode: "chunked-low-power",
        blockReasonCode: "none",
        explanationKo: `가용 VRAM(${device.vramTierGb}GB)이 ${descriptor.labelKo} 권장 기준(${descriptor.minVramGbForLocalWebGpu}GB)보다 낮아 로컬 WASM64/CPU로 분할 처리합니다.`,
      });
    }
    const throttle =
      device.thermalState === "critical" || lowBatteryUnplugged || device.prefersLowPower
        ? "eco-half-rate"
        : "full";
    return Object.freeze({
      jobId: cleanJobId,
      workload: job.workload,
      route: "on-device-webgpu",
      estimatedServerCostKrw: 0,
      requiresBudgetReservation: false,
      softCapOverrunWarning: false,
      localThrottleMode: throttle,
      blockReasonCode: "none",
      explanationKo:
        throttle === "eco-half-rate"
          ? resolveJosa(`${descriptor.labelKo}을(를) 로컬 WebGPU 저전력 리듬으로 우선 실행합니다.`)
          : resolveJosa(`${descriptor.labelKo}을(를) 로컬 WebGPU 파이프라인에서 즉시 실행합니다.`),
    });
  }

  // 2. 고부하 배치 작업
  const estimatedCostKrw = estimateServerGpuCostKrw(job.workload, job.complexityUnits);
  const localCanHandleComfortably =
    webgpuUsable &&
    device.vramTierGb >= descriptor.minVramGbForLocalWebGpu &&
    device.thermalState === "nominal" &&
    (device.isOnAcPower || device.batteryPct >= 50) &&
    !device.prefersLowPower &&
    job.complexityUnits <= descriptor.heavyLocalThresholdUnits;

  if (localCanHandleComfortably && !job.preferServerWhenEligible) {
    return Object.freeze({
      jobId: cleanJobId,
      workload: job.workload,
      route: "on-device-webgpu",
      estimatedServerCostKrw: 0,
      requiresBudgetReservation: false,
      softCapOverrunWarning: false,
      localThrottleMode: "full",
      blockReasonCode: "none",
      explanationKo: resolveJosa(`로컬 WebGPU 여유 자원이 충분해 서버 비용 없이 ${descriptor.labelKo}을(를) 온디바이스에서 처리합니다.`),
    });
  }

  if (!job.userExplicitlyApprovedServerGpu) {
    return Object.freeze({
      jobId: cleanJobId,
      workload: job.workload,
      route: "queued-offpeak-or-local-downgrade",
      estimatedServerCostKrw: 0,
      requiresBudgetReservation: false,
      softCapOverrunWarning: false,
      localThrottleMode: "chunked-low-power",
      blockReasonCode: "server-approval-required",
      explanationKo: `서버 GPU 보조(예상 ${estimatedCostKrw.toLocaleString("ko-KR")}원)는 사용자 명시 승인 후에만 실행됩니다. 승인 전까지 로컬 저부하 분할 처리로 대기합니다.`,
    });
  }

  if (estimatedCostKrw > perJobMaxKrw) {
    return Object.freeze({
      jobId: cleanJobId,
      workload: job.workload,
      route: "queued-offpeak-or-local-downgrade",
      estimatedServerCostKrw: 0,
      requiresBudgetReservation: false,
      softCapOverrunWarning: false,
      localThrottleMode: "chunked-low-power",
      blockReasonCode: "per-job-cap-exceeded",
      explanationKo: `예상 단가(${estimatedCostKrw.toLocaleString("ko-KR")}원)가 작업당 상한(${perJobMaxKrw.toLocaleString("ko-KR")}원)을 넘어 초과 과금을 차단하고 로컬 저부하 분할로 전환했습니다.`,
    });
  }

  const remaining = Math.max(0, monthlyBudgetKrw - spentKrw - reservedKrw);
  const wouldExceedMonthly = spentKrw + reservedKrw + estimatedCostKrw > monthlyBudgetKrw;
  if (wouldExceedMonthly) {
    if (budget.hardCapEnforced) {
      return Object.freeze({
        jobId: cleanJobId,
        workload: job.workload,
        route: "queued-offpeak-or-local-downgrade",
        estimatedServerCostKrw: 0,
        requiresBudgetReservation: false,
        softCapOverrunWarning: false,
        localThrottleMode: "chunked-low-power",
        blockReasonCode: "monthly-hard-cap-reached",
        explanationKo: `월간 서버 GPU 하드캡(잔여 ${remaining.toLocaleString("ko-KR")}원)에 도달해 자동 차단했습니다. 추가 과금 없이 로컬 분할 처리로 전환합니다.`,
      });
    }
    if (!job.allowSoftCapOverrun) {
      return Object.freeze({
        jobId: cleanJobId,
        workload: job.workload,
        route: "queued-offpeak-or-local-downgrade",
        estimatedServerCostKrw: 0,
        requiresBudgetReservation: false,
        softCapOverrunWarning: true,
        localThrottleMode: "chunked-low-power",
        blockReasonCode: "soft-cap-overrun-approval-required",
        explanationKo: `소프트캡 모드: 월간 예산 잔여(${remaining.toLocaleString("ko-KR")}원) 초과분(${(estimatedCostKrw - remaining).toLocaleString("ko-KR")}원)에 대한 별도 초과 승인이 필요합니다.`,
      });
    }
    return Object.freeze({
      jobId: cleanJobId,
      workload: job.workload,
      route: "server-gpu-capped",
      estimatedServerCostKrw: estimatedCostKrw,
      requiresBudgetReservation: true,
      softCapOverrunWarning: true,
      localThrottleMode: "full",
      blockReasonCode: "none",
      explanationKo: `소프트캡 경고 승인 통과: 월간 예산 초과분(${(estimatedCostKrw - remaining).toLocaleString("ko-KR")}원)을 명시 승인해 단가 상한 내 서버 GPU로 실행합니다.`,
    });
  }

  return Object.freeze({
    jobId: cleanJobId,
    workload: job.workload,
    route: "server-gpu-capped",
    estimatedServerCostKrw: estimatedCostKrw,
    requiresBudgetReservation: true,
    softCapOverrunWarning: false,
    localThrottleMode: "full",
    blockReasonCode: "none",
    explanationKo: `예산 상한 가드 통과(예약 예정 ${estimatedCostKrw.toLocaleString("ko-KR")}원 · 잔여 ${(remaining - estimatedCostKrw).toLocaleString("ko-KR")}원). 서버 GPU 보조 큐로 라우팅합니다.`,
  });
}

/** 라우팅 판정과 2단계 예산 원장 예약(reserve)을 원자적으로 결합한다. */
export function dispatchHybridGpuJobWithLedger(
  job: HybridComputeJobRequest,
  device: DeviceComputeProfile,
  ledger: ServerGpuBudgetLedger,
): {
  readonly decision: HybridComputeRouteDecision;
  readonly reservation: BudgetReserveResult | null;
} {
  const snapshot = ledger.getSnapshot();
  const initialDecision = routeHybridGpuComputeJob(job, device, {
    monthlyBudgetKrw: snapshot.monthlyBudgetKrw,
    spentKrw: snapshot.spentKrw,
    reservedKrw: snapshot.reservedKrw,
    hardCapEnforced: snapshot.hardCapEnforced,
    perJobMaxKrw: snapshot.perJobMaxKrw,
  });

  if (initialDecision.route !== "server-gpu-capped") {
    return Object.freeze({ decision: initialDecision, reservation: null });
  }

  const reservation = ledger.reserve(initialDecision.jobId, initialDecision.estimatedServerCostKrw, {
    allowSoftCapOverrun: job.allowSoftCapOverrun,
  });
  if (reservation.ok) {
    return Object.freeze({ decision: initialDecision, reservation });
  }

  const mappedBlockReason: HybridRouteBlockReasonCode =
    reservation.reasonCode === "duplicate-job-id"
      ? "duplicate-job-id"
      : reservation.reasonCode === "per-job-cap-exceeded"
        ? "per-job-cap-exceeded"
        : reservation.reasonCode === "soft-cap-overrun-approval-required"
          ? "soft-cap-overrun-approval-required"
          : "concurrent-budget-race-guarded";

  const guardedDecision: HybridComputeRouteDecision = Object.freeze({
    ...initialDecision,
    route: "queued-offpeak-or-local-downgrade",
    estimatedServerCostKrw: 0,
    requiresBudgetReservation: false,
    localThrottleMode: "chunked-low-power",
    blockReasonCode: mappedBlockReason,
    explanationKo: `원장 예약 검증에서 상한/중복 보호(${reservation.reasonCode})가 작동해 초과 과금을 차단하고 로컬 분할 처리로 전환했습니다.`,
  });
  return Object.freeze({ decision: guardedDecision, reservation });
}
