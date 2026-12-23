
import {
  STUDIO_VRM_HAND_15DOF_LIMITS,
  refineStudioVrmHandPose15Dof,
} from "./studio-vrm-hair-hand-equip-refiner";

// MediaPipe HandLandmarker(손 21개 랜드마크) → VRM 손가락 본 회전(Euler) 솔버.
//
// 각 관절의 굽힘(curl) 각도를 인접 분절 사이 각으로 구해, 스튜디오의 기존 손가락 컬 규약과
// 동일하게 [0, 0, sign*각도](Z축 회전, sign=좌-1/우+1)로 매핑한다. 엄지는 Y·Z 복합.
// → 수동 "주먹" 프리셋과 같은 축이라 손가락이 올바른 방향으로 말린다.
//
// 순수 함수라 단위 테스트가 가능하다(MediaPipe 의존 없음).

export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

export type FingerEulerMap = Record<string, readonly [number, number, number]>;

export type HandSide = "left" | "right";

/** MediaPipe Hand 랜드마크 인덱스. */
export const HAND_LM = {
  wrist: 0,
  thumbCmc: 1,
  thumbMcp: 2,
  thumbIp: 3,
  thumbTip: 4,
  indexMcp: 5,
  indexPip: 6,
  indexDip: 7,
  indexTip: 8,
  middleMcp: 9,
  middlePip: 10,
  middleDip: 11,
  middleTip: 12,
  ringMcp: 13,
  ringPip: 14,
  ringDip: 15,
  ringTip: 16,
  littleMcp: 17,
  littlePip: 18,
  littleDip: 19,
  littleTip: 20,
} as const;

const FINGERS = [
  { name: "Index", mcp: 5, pip: 6, dip: 7, tip: 8 },
  { name: "Middle", mcp: 9, pip: 10, dip: 11, tip: 12 },
  { name: "Ring", mcp: 13, pip: 14, dip: 15, tip: 16 },
  { name: "Little", mcp: 17, pip: 18, dip: 19, tip: 20 },
] as const;

const SEGMENTS = ["Proximal", "Intermediate", "Distal"] as const;

/** 마디별 해부학 최대 컬(rad): MCP 90° · PIP 105° · DIP 75°. */
const SEGMENT_MAX_CURL = [
  STUDIO_VRM_HAND_15DOF_LIMITS.mcpFlexMaxDeg * Math.PI / 180,
  STUDIO_VRM_HAND_15DOF_LIMITS.pipFlexMaxDeg * Math.PI / 180,
  STUDIO_VRM_HAND_15DOF_LIMITS.dipFlexMaxDeg * Math.PI / 180,
] as const;
/** 엄지 IP 최대 컬(rad). */
const MAX_THUMB_CURL = STUDIO_VRM_HAND_15DOF_LIMITS.thumbIpZ[1] * Math.PI / 180;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Vec3 = readonly [number, number, number];

function between(a: HandLandmark, b: HandLandmark): Vec3 {
  return [b.x - a.x, b.y - a.y, b.z - a.z];
}

function normalize(v: Vec3): Vec3 | null {
  const length = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(length) || length < 1e-8) return null;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function projectedOnPlane(v: Vec3, normal: Vec3): Vec3 | null {
  const alongNormal = dot(v, normal);
  return normalize([
    v[0] - normal[0] * alongNormal,
    v[1] - normal[1] * alongNormal,
    v[2] - normal[2] * alongNormal,
  ]);
}

function angleBetween(a: Vec3, b: Vec3): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  return Math.acos(clamp(dot(na, nb), -1, 1));
}

type PalmFrame = Readonly<{ forward: Vec3; across: Vec3; normal: Vec3 }>;

/** Stable palm plane. It lets MCP flexion/spread be separated instead of treating both as curl. */
function buildPalmFrame(lm: readonly HandLandmark[]): PalmFrame | null {
  const forward = normalize(between(lm[HAND_LM.wrist], lm[HAND_LM.middleMcp]));
  const across = normalize(between(lm[HAND_LM.littleMcp], lm[HAND_LM.indexMcp]));
  if (!forward || !across) return null;
  const normal = normalize(cross(across, forward));
  if (!normal) return null;
  const orthogonalAcross = normalize(cross(forward, normal));
  if (!orthogonalAcross) return null;
  return { forward, across: orthogonalAcross, normal };
}

/** 관절 p1 에서 분절 (p0→p1)과 (p1→p2) 사이 각(rad). 곧게 펴면 0. */
function jointAngle(lm: readonly HandLandmark[], i0: number, i1: number, i2: number): number {
  return angleBetween(between(lm[i0], lm[i1]), between(lm[i1], lm[i2]));
}

function mcpFlexion(lm: readonly HandLandmark[], mcp: number, pip: number, palm: PalmFrame | null): number {
  if (!palm) return jointAngle(lm, HAND_LM.wrist, mcp, pip);
  const direction = normalize(between(lm[mcp], lm[pip]));
  if (!direction) return 0;
  // Flexion is the component leaving the palm plane. This avoids interpreting natural finger
  // fan/spread as a bent knuckle.
  return Math.asin(clamp(Math.abs(dot(direction, palm.normal)), 0, 1));
}

const MAX_SPREAD = 25 * Math.PI / 180;

function fingerSpread(
  lm: readonly HandLandmark[],
  fingerIndex: number,
  mcp: number,
  pip: number,
  palm: PalmFrame | null,
): number {
  if (!palm || fingerIndex === 1) return 0;
  const direction = projectedOnPlane(between(lm[mcp], lm[pip]), palm.normal);
  const middle = projectedOnPlane(
    between(lm[HAND_LM.middleMcp], lm[HAND_LM.middlePip]),
    palm.normal,
  );
  if (!direction || !middle) return 0;
  const magnitude = clamp(angleBetween(middle, direction), 0, MAX_SPREAD);
  // VRM hand-pose convention: index fans positive, ring/little negative. Geometry decides how
  // much; anatomy decides the sign so noisy landmark depth cannot flip a finger across its neighbour.
  return magnitude * (fingerIndex === 0 ? 1 : -1);
}

/**
 * 한 손의 21개 랜드마크 → 지정한 아바타 측(left/right)의 VRM 손가락 본 Euler 맵.
 * sign 은 아바타 측에서 결정되므로, 미러는 호출부가 avatarSide 를 스왑하는 것으로 처리된다.
 * landmarkSide 는 이 점들이 어느 손의 모양인지다. 거울 따라하기에서는 avatarSide 와 다르다.
 */
export function solveHandToFingerBones(
  landmarks: readonly HandLandmark[] | undefined,
  avatarSide: HandSide,
  landmarkSide: HandSide = avatarSide,
): FingerEulerMap {
  const out: Record<string, readonly [number, number, number]> = {};
  if (!landmarks || landmarks.length < 21) return out;
  const sign = avatarSide === "left" ? -1 : 1;
  const palm = buildPalmFrame(landmarks);

  FINGERS.forEach((f, fingerIndex) => {
    const curls = [
      mcpFlexion(landmarks, f.mcp, f.pip, palm),
      jointAngle(landmarks, f.mcp, f.pip, f.dip),
      jointAngle(landmarks, f.pip, f.dip, f.tip),
    ];
    const spread = fingerSpread(landmarks, fingerIndex, f.mcp, f.pip, palm);
    SEGMENTS.forEach((seg, i) => {
      const c = clamp(curls[i], 0, SEGMENT_MAX_CURL[i]!);
      out[`${avatarSide}${f.name}${seg}`] = [0, i === 0 ? sign * spread : 0, sign * c];
    });
  });

  // 엄지는 CMC(opposition)를 반드시 출력한다. 이전 솔버는 metacarpal을 건드리지 않아 사진의
  // 엄지가 손바닥 옆에 납작하게 붙은 채 MCP/IP만 꺾이는 "집게발" 형태가 됐다.
  const thumbProx = clamp(jointAngle(landmarks, HAND_LM.thumbCmc, HAND_LM.thumbMcp, HAND_LM.thumbIp), 0, MAX_THUMB_CURL);
  const thumbDist = clamp(jointAngle(landmarks, HAND_LM.thumbMcp, HAND_LM.thumbIp, HAND_LM.thumbTip), 0, MAX_THUMB_CURL);
  const thumbDirection = normalize(between(landmarks[HAND_LM.thumbCmc], landmarks[HAND_LM.thumbMcp]));
  let thumbOpposition = 0;
  let thumbOutOfPlane = 0;
  if (palm && thumbDirection) {
    const projected = projectedOnPlane(thumbDirection, palm.normal);
    if (projected) {
      // Thumb naturally starts lateral to the palm; measure only the useful opposition toward the
      // palm-forward direction and keep it inside conservative VRM limits.
      const angle = angleBetween(projected, palm.forward);
      thumbOpposition = clamp((Math.PI / 2 - angle) * 0.85, -0.7, 0.7);
    }
    // palm.normal 은 오른손이면 손바닥 쪽, 왼손이면 손등 쪽을 본다. 본에서는 어느 손이든 +X 가 손바닥 쪽이다.
    const towardPalm = dot(thumbDirection, palm.normal) * (landmarkSide === "left" ? -1 : 1);
    thumbOutOfPlane = clamp(Math.asin(clamp(towardPalm, -1, 1)), -0.45, 0.45);
  }
  out[`${avatarSide}ThumbMetacarpal`] = [
    thumbOutOfPlane * 0.72,
    sign * (0.28 + thumbOpposition),
    sign * thumbProx * 0.14,
  ];
  out[`${avatarSide}ThumbProximal`] = [0, sign * thumbProx * 0.48, sign * thumbProx * 0.58];
  out[`${avatarSide}ThumbDistal`] = [0, 0, sign * thumbDist];

  return refineStudioVrmHandPose15Dof(avatarSide, out, {
    coupleDipToPip: true,
    enforceNonCrossingSpread: true,
    strengthenThumbCmc: false,
  });
}

/** PoseLandmarker 의 손목 번호. */
const BODY_WRIST = { left: 15, right: 16 } as const;
/** 한쪽 손목까지의 거리가 반대쪽의 이 비율보다 짧아야 그 팔의 손으로 본다. */
const CLEARLY_NEARER = 0.5;

/**
 * 인식된 손이 사람의 어느 손인지 정한다.
 *
 * HandLandmarker 의 라벨은 그림에 보이는 사람의 실제 손이다. 거울처럼 뒤집힌 라벨이 아니다.
 * 다만 그림체가 강한 그림에서는 셋 중 하나꼴로 틀린다. 그래서 몸 인식기가 찾은 손목 하나가
 * 뚜렷하게 가까우면 그 팔의 손으로 보고, 두 손목이 비슷하게 멀거나 몸을 못 찾았을 때만 라벨을 따른다.
 * wrist 와 bodyLandmarks 는 같은 그림의 정규화 좌표다.
 */
export function bodySideOfHand(
  handedness: string,
  wrist: Readonly<{ x: number; y: number }> | undefined,
  bodyLandmarks: readonly Readonly<{ x: number; y: number }>[] | undefined,
): HandSide {
  const [left, right] = [bodyLandmarks?.[BODY_WRIST.left], bodyLandmarks?.[BODY_WRIST.right]];
  if (wrist && left && right) {
    const toLeft = Math.hypot(wrist.x - left.x, wrist.y - left.y);
    const toRight = Math.hypot(wrist.x - right.x, wrist.y - right.y);
    if (toLeft < toRight * CLEARLY_NEARER) return "left";
    if (toRight < toLeft * CLEARLY_NEARER) return "right";
  }
  return handSideOfLabel(handedness);
}

/** HandLandmarker 라벨("Left"/"Right")이 가리키는 손. 인식된 점들도 이 손의 모양이다. */
export function handSideOfLabel(handedness: string): HandSide {
  return handedness.toLowerCase().startsWith("l") ? "left" : "right";
}

/**
 * 사람의 손을 따라 움직일 아바타의 손. 팔을 푸는 pose 솔버와 같은 쪽이어야 손가락이 제 팔에 붙는다.
 * 사진은 본 그대로 옮기고, 거울 따라하기는 왼손을 아바타의 오른손이 따라간다.
 */
export function avatarSideForHand(handedness: string, mirror: boolean): HandSide {
  const side = handSideOfLabel(handedness);
  if (!mirror) return side;
  return side === "left" ? "right" : "left";
}
