import type { PoseLandmark } from "./studio-vrm-pose-solver";

/** VRM 캐릭터에 적용할 뼈 회전 + 표정 가중치. */
export interface VrmTrackingData {
  bones: Record<string, readonly [number, number, number]>;
  /** VRM 표정 이름 → 0-1 가중치. */
  expressions: Record<string, number>;
  /** 현재 프레임의 얼굴 검출 여부. 얼굴을 잃고 중립으로 감쇠하는 프레임은 false다. */
  faceDetected?: boolean;
  /** 두 다리가 다 보여 캐릭터를 바닥에 세울 수 있는지. */
  standing?: boolean;
  /** 검출 손가락의 저작 축 Euler와 화면에 스무딩을 적용한 실제 값. */
  fingers?: Record<string, readonly [number, number, number]>;
  displayedFingers?: VrmTrackingData["fingers"];
  /** 미러가 반영된 도 단위 시선. lookAt 미지원 모델은 look* 표정을 사용한다. */
  lookAt?: { yawDeg: number; pitchDeg: number };
}

/** MediaPipe Pose가 매기는 번호로 적은 [무릎, 발목]. */
const LEGS = [[25, 27], [26, 28]] as const;
const CLEARLY_SEEN = 0.5;
const insideView = (value: number) => value >= 0 && value <= 1;

/**
 * 웹캠 앞의 사람이 바닥을 딛고 선 것으로 볼지 가른다. `standing`은 앞 프레임의 답이다.
 *
 * 인식기는 화면 밖으로 잘린 다리도 그럴듯한 자리에 짐작해 둔다. 그 다리로 높이를 정하면 책상 앞에 앉은 사람의
 * 캐릭터가 오르내리므로, 화면 안에서 또렷이 본 다리만 센다. 옆으로 돌아서 한쪽이 가려지는 동안은 하던 대로 둔다.
 */
export function standsInWebcamView(
  landmarks: readonly Pick<PoseLandmark, "x" | "y" | "visibility">[] | undefined, standing: boolean,
): boolean {
  const seen = LEGS.filter((leg) => leg.every((index) => {
    const joint = landmarks?.[index];
    return joint && (joint.visibility ?? 1) >= CLEARLY_SEEN && insideView(joint.x) && insideView(joint.y);
  })).length;
  return seen === LEGS.length || (standing && seen > 0);
}

/** 잠근 관절은 웹캠이 읽어도 넘기지 않는다. 화면 밖으로 나간 관절처럼 웹캠을 켜기 전 자세로 남는다. */
export function withoutLockedBones<T>(rotations: Readonly<Record<string, T>>, locked: readonly string[]): Record<string, T> {
  return Object.fromEntries(Object.entries(rotations).filter(([name]) => !locked.includes(name)));
}
