export type StudioVrmXpbdSkirtDeviceTier = "desktop" | "mobile";

export interface StudioVrmXpbdSkirtDeviceSignals {
  readonly hardwareConcurrency?: number;
  readonly deviceMemoryGb?: number;
  readonly mobileUserAgent?: boolean;
}

export interface StudioVrmXpbdSkirtDevicePlan {
  readonly tier: StudioVrmXpbdSkirtDeviceTier;
  readonly segmentCount: number;
  readonly pleatedRingCount: number;
  readonly longSkirtRingCount: number;
  readonly solverIterations: number;
  readonly pleatedRestToPoseSteps: number;
  readonly longSkirtRestToPoseSteps: number;
  /** 포즈는 매 프레임 읽고, 해시를 만드는 의상 계산만 이 주기로 제한한다. */
  readonly maxSolveHz: number;
}

const DESKTOP_DEVICE_PLAN: StudioVrmXpbdSkirtDevicePlan = Object.freeze({
  tier: "desktop",
  segmentCount: 48,
  pleatedRingCount: 7,
  longSkirtRingCount: 10,
  solverIterations: 6,
  pleatedRestToPoseSteps: 8,
  longSkirtRestToPoseSteps: 12,
  maxSolveHz: 20,
});

const MOBILE_DEVICE_PLAN: StudioVrmXpbdSkirtDevicePlan = Object.freeze({
  tier: "mobile",
  segmentCount: 24,
  pleatedRingCount: 5,
  longSkirtRingCount: 7,
  solverIterations: 4,
  pleatedRestToPoseSteps: 4,
  longSkirtRestToPoseSteps: 6,
  maxSolveHz: 10,
});

export function planStudioVrmXpbdSkirtDeviceTier(
  signals: StudioVrmXpbdSkirtDeviceSignals,
): StudioVrmXpbdSkirtDevicePlan {
  const constrained = signals.mobileUserAgent === true
    || (Number.isFinite(signals.hardwareConcurrency) && (signals.hardwareConcurrency ?? 0) <= 4)
    || (Number.isFinite(signals.deviceMemoryGb) && (signals.deviceMemoryGb ?? 0) <= 4);
  return constrained ? MOBILE_DEVICE_PLAN : DESKTOP_DEVICE_PLAN;
}

export interface StudioVrmXpbdSkirtSolveCadence {
  readonly shouldSolve: (
    deltaSeconds: number,
    poseSignature: string,
    captureActive: boolean,
  ) => boolean;
  readonly markSolved: (poseSignature: string) => void;
}

export function createStudioVrmXpbdSkirtSolveCadence(
  maxSolveHz: number,
): StudioVrmXpbdSkirtSolveCadence {
  const safeMaxSolveHz = Number.isFinite(maxSolveHz) ? Math.min(60, Math.max(1, maxSolveHz)) : 1;
  let elapsedSeconds = 0;
  let lastSolvedPoseSignature: string | null = null;
  let captureWasActive = false;
  return {
    shouldSolve(deltaSeconds, poseSignature, captureActive) {
      elapsedSeconds = Math.min(
        elapsedSeconds + Math.min(Math.max(deltaSeconds, 0), 0.25),
        1,
      );
      const captureEdge = captureActive && !captureWasActive;
      captureWasActive = captureActive;
      const initialSolve = lastSolvedPoseSignature === null;
      const poseChanged = poseSignature !== lastSolvedPoseSignature;
      const cadenceReady = elapsedSeconds >= 1 / safeMaxSolveHz;
      return initialSolve || captureEdge || (poseChanged && cadenceReady);
    },
    markSolved(poseSignature) {
      elapsedSeconds = 0;
      lastSolvedPoseSignature = poseSignature;
    },
  };
}

export function readStudioVrmXpbdSkirtDeviceSignals(): StudioVrmXpbdSkirtDeviceSignals {
  if (typeof navigator === "undefined") return {};
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return {
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemoryGb: deviceMemory,
    mobileUserAgent: /Android|iPad|iPhone|iPod|Mobile/iu.test(navigator.userAgent),
  };
}
