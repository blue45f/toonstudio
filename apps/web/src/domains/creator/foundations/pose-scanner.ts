/**
 * 포즈 스캐너 기반 모델 (골격).
 *
 * 카메라 캡처와 포즈 추정 실행은 이 파일에 없다.
 * 캡처 → 추정 → 확정 흐름의 상태와 한계 고지, 관절 좌표 검증만 다룬다.
 */

export type PoseScanState =
  | "idle"
  | "capturing"
  | "estimating"
  | "preview"
  | "confirmed"
  | "rejected"
  | "failed";

/** 진입점에서 그대로 보여 주는 한계 고지. 숨기지 않는다. */
export const POSE_SCAN_LIMITS = [
  "largest-person-only",
  "fingers-not-tracked",
  "server-upload-required",
  "preview-feature",
] as const;
export type PoseScanLimit = (typeof POSE_SCAN_LIMITS)[number];

export interface PoseLandmark {
  readonly joint: string;
  /** 0..1 정규화 좌표. */
  readonly x: number;
  readonly y: number;
  /** 0..1 신뢰도. */
  readonly confidence: number;
}

export interface PoseScanDraft {
  readonly landmarks: readonly PoseLandmark[];
  /** 캡처 원본을 서버로 보냈는지. 고지와 실제 동작이 어긋나지 않게 기록한다. */
  readonly uploadedToServer: boolean;
  readonly capturedAt: string;
}

export const POSE_SCAN_MIN_CONFIDENCE = 0.5;
export const POSE_SCAN_CORE_JOINTS = [
  "neck",
  "left-shoulder",
  "right-shoulder",
  "left-hip",
  "right-hip",
] as const;

export interface PoseScanValidation {
  readonly usable: boolean;
  readonly missingCoreJoints: readonly string[];
  readonly lowConfidenceJoints: readonly string[];
  readonly outOfRangeJoints: readonly string[];
}

export function validatePoseScanDraft(draft: PoseScanDraft): PoseScanValidation {
  const byJoint = new Map(draft.landmarks.map((landmark) => [landmark.joint, landmark]));
  const missingCoreJoints = POSE_SCAN_CORE_JOINTS.filter((joint) => !byJoint.has(joint));
  const lowConfidenceJoints = draft.landmarks
    .filter((landmark) => landmark.confidence < POSE_SCAN_MIN_CONFIDENCE)
    .map((landmark) => landmark.joint);
  const outOfRangeJoints = draft.landmarks
    .filter(
      (landmark) =>
        !Number.isFinite(landmark.x) ||
        !Number.isFinite(landmark.y) ||
        landmark.x < 0 ||
        landmark.x > 1 ||
        landmark.y < 0 ||
        landmark.y > 1,
    )
    .map((landmark) => landmark.joint);
  return {
    usable: missingCoreJoints.length === 0 && outOfRangeJoints.length === 0,
    missingCoreJoints,
    lowConfidenceJoints,
    outOfRangeJoints,
  };
}

const TRANSITIONS: Readonly<Record<PoseScanState, readonly PoseScanState[]>> = {
  idle: ["capturing"],
  capturing: ["estimating", "idle", "failed"],
  estimating: ["preview", "failed"],
  preview: ["confirmed", "rejected", "capturing"],
  confirmed: ["idle"],
  rejected: ["capturing", "idle"],
  failed: ["capturing", "idle"],
};

export function canTransitionPoseScan(from: PoseScanState, to: PoseScanState): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * 확정 게이트: 미리보기 상태에서 검증 가능한 초안만 포즈로 확정한다.
 * 손 스캔은 한 손씩이므로 side가 없으면 확정하지 않는다.
 */
export function poseScanConfirmGate(input: {
  readonly state: PoseScanState;
  readonly draft: PoseScanDraft | null;
  readonly kind: "body" | "hand";
  readonly side?: "left" | "right";
}): { readonly confirmable: boolean; readonly reason: string | null } {
  if (input.state !== "preview") return { confirmable: false, reason: "not-in-preview" };
  if (!input.draft) return { confirmable: false, reason: "missing-draft" };
  if (input.kind === "hand" && !input.side) return { confirmable: false, reason: "hand-side-required" };
  const validation = validatePoseScanDraft(input.draft);
  if (!validation.usable) return { confirmable: false, reason: "draft-not-usable" };
  return { confirmable: true, reason: null };
}
