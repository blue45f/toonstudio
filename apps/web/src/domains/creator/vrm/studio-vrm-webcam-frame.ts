import type { PoseLandmark } from "./studio-vrm-pose-solver";

/** VRM 캐릭터에 적용할 뼈 회전 + 표정 가중치. */
export interface VrmTrackingData {
  /** 인식한 몸·머리의 XYZ 회전. 캐릭터의 정면 축을 맞추기 전 값이다. */
  bones: Record<string, readonly [number, number, number]>;
  /** 모델의 정면과 관절별 보간을 반영한 정규화 뼈의 XYZ 회전. 빈 맵이면 그린 관절이 없다. */
  displayedBones?: VrmTrackingData["bones"];
  displayedModel?: string;
  /** 다음 관측이 그리기보다 앞섰으면 마지막 표시값 한 장만 참조한다. 첫 표시 전에는 null이다. */
  awaitingDisplay?: Pick<VrmTrackingData, "displayedModel" | "displayedBones" | "displayedFingers" | "expressions"
    | "faceDetected" | "bodyDetected" | "standing"> | null;
  /** VRM 표정 이름 → 0-1 가중치. */
  expressions: Record<string, number>;
  /** 현재 프레임의 얼굴 검출 여부. 얼굴을 잃고 중립으로 감쇠하는 프레임은 false다. */
  faceDetected?: boolean;
  /** 얼굴이 없어도 자세를 고정할 만큼 몸이 또렷이 보이는지. */
  bodyDetected?: boolean;
  /** 두 다리가 다 보여 캐릭터를 바닥에 세울 수 있는지. */
  standing?: boolean;
  /** 검출 손가락의 저작 축 Euler와 화면에 스무딩을 적용한 실제 값. */
  fingers?: Record<string, readonly [number, number, number]>;
  displayedFingers?: VrmTrackingData["fingers"];
  /** 미러가 반영된 도 단위 시선. lookAt 미지원 모델은 look* 표정을 사용한다. */
  lookAt?: { yawDeg: number; pitchDeg: number };
}

/** 관측과 그리기의 주기가 달라도 아직 그리지 않은 관절을 고정하지 않는다. */
export function queueStudioVrmWebcamFrame(previous: VrmTrackingData | null, next: VrmTrackingData): VrmTrackingData {
  if (previous?.displayedBones === undefined) return { ...next, awaitingDisplay: previous?.awaitingDisplay ?? null };
  const { displayedModel, displayedBones, displayedFingers, expressions, faceDetected, bodyDetected, standing } = previous;
  return { ...next, awaitingDisplay: { displayedModel, displayedBones, displayedFingers, expressions, faceDetected, bodyDetected, standing } };
}

type SeenJoints = readonly Pick<PoseLandmark, "x" | "y" | "visibility">[] | undefined;

/** MediaPipe Pose가 매기는 번호로 적은 두 어깨 · 두 골반과 [무릎, 발목]. */
const TORSO = [11, 12, 23, 24] as const;
const LEGS = [[25, 27], [26, 28]] as const;
const CLEARLY_SEEN = 0.5;
const insideView = (value: number) => value >= 0 && value <= 1;

/** 화면 안에서 또렷이 본 관절인지. 인식기는 화면 밖으로 잘린 관절도 그럴듯한 자리에 짐작해 둔다. */
function seesJoint(joints: SeenJoints, index: number): boolean {
  const joint = joints?.[index];
  return Boolean(joint && (joint.visibility ?? 1) >= CLEARLY_SEEN && insideView(joint.x) && insideView(joint.y));
}

/**
 * 얼굴이 없어도 자세를 고정할 만큼 몸이 보이는지 가른다. 다리까지 보이게 물러선 사람은 얼굴이 화면 높이의 1/6보다
 * 작아 인식되지 않는다. 손만 내민 화면에서 짐작한 몸은 대개 어깨나 골반이 화면 밖에 있어 세지 않는다.
 */
export function showsBodyInWebcamView(joints: SeenJoints): boolean {
  return TORSO.every((index) => seesJoint(joints, index));
}

/**
 * 웹캠 앞의 사람이 바닥을 딛고 선 것으로 볼지 가른다. `standing`은 앞 프레임의 답이다.
 *
 * 짐작한 다리로 높이를 정하면 책상 앞에 앉은 사람의 캐릭터가 오르내리므로, 또렷이 본 다리만 센다.
 * 옆으로 돌아서 한쪽이 가려지는 동안은 하던 대로 둔다.
 */
export function standsInWebcamView(joints: SeenJoints, standing: boolean): boolean {
  const seen = LEGS.filter((leg) => leg.every((index) => seesJoint(joints, index))).length;
  return seen === LEGS.length || (standing && seen > 0);
}

/** 잠근 관절은 웹캠이 읽어도 넘기지 않는다. 화면 밖으로 나간 관절처럼 웹캠을 켜기 전 자세로 남는다. */
export function withoutLockedBones<T>(rotations: Readonly<Record<string, T>>, locked: readonly string[]): Record<string, T> {
  return Object.fromEntries(Object.entries(rotations).filter(([name]) => !locked.includes(name)));
}
