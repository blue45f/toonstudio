import { getStudioVrmJointLimit } from "./studio-vrm-joint-limits";
import { STUDIO_VRM_FINGER_BONE_PREFIX, STUDIO_VRM_FINGER_NAMES, readStudioVrmFingerCurlDegrees } from "./studio-vrm-finger-curl";
import {
  STUDIO_VRM_HAND_DIP_PIP_RATIO,
  refineStudioVrmHandPose15Dof,
  resolveStudioVrmAdjacentFingerSpread,
} from "./studio-vrm-hair-hand-equip-refiner";

/**
 * Shared, normalized-VRM hand poses. Degrees are authored per joint, not copied
 * to all three phalanges. The runtime and shelf glyphs consume this same table.
 * These are pose presets, not a claim of mesh-level collision-free contact.
 */
export type StudioVrmHandSide = "left" | "right";
export type StudioVrmHandPoseType =
  | "fist" | "open" | "point" | "peace" | "thumbsUp" | "holding"
  | "phoneGrip" | "penGrip" | "fingerHeart" | "cupGrip"
  | "rockRoll" | "okSign" | "relaxed" | "claw" | "callMe" | "pinch";
export type StudioVrmHandFinger = "thumb" | "index" | "middle" | "ring" | "little";
export type StudioVrmHandRotations = Record<string, [number, number, number]>;
type Triple = readonly [number, number, number];
type FingerJoints = readonly [Triple, Triple, Triple, Triple];
interface HandPoseDefinition {
  /** Index → little; MCP / PIP / DIP flexion in degrees. */
  readonly fingers: FingerJoints;
  /** Lateral spread is applied only to the proximal joint. */
  readonly spread: readonly [number, number, number, number];
  /** Metacarpal / proximal / distal XYZ rotations for the right hand. */
  readonly thumb: readonly [Triple, Triple, Triple];
}
const CURL_GAIN = { Thumb: 1, Index: 1, Middle: 1.04, Ring: 1.08, Little: 1.12 } as const;

/** 검지를 고정해도 전체 조절기는 움직이는 손가락의 입력 각도를 표시한다. */
export function readStudioVrmHandCurlDegrees(
  edits: Readonly<Record<string, readonly number[] | undefined>>,
  side: StudioVrmHandSide,
  free: readonly StudioVrmHandFinger[],
): number | null {
  const finger = free.includes("index") ? "index" : free[0];
  if (!finger) return null;
  const key = finger === "thumb" ? "Thumb" : STUDIO_VRM_FINGER_BONE_PREFIX[finger];
  return Math.round(readStudioVrmFingerCurlDegrees(edits, side, finger) / CURL_GAIN[key]);
}

const NAMES = ["Index", "Middle", "Ring", "Little"] as const;
const SEGMENTS = ["Proximal", "Intermediate", "Distal"] as const;
const FOLDED: FingerJoints = [[62, 88, 59], [68, 94, 63], [72, 96, 64], [74, 92, 62]];
const FOLDED_THUMB: HandPoseDefinition["thumb"] = [[16, 32, 18], [8, 34, 34], [0, 4, 24]];
const STRAIGHT: Triple = [0, 0, 0];
const DEG = Math.PI / 180;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const DEFINITIONS: Readonly<Record<StudioVrmHandPoseType, HandPoseDefinition>> = {
  fist: { fingers: FOLDED, spread: [0, 0, 0, 0], thumb: FOLDED_THUMB },
  open: {
    fingers: [STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT], spread: [10, 3, -4, -10],
    thumb: [[10, -20, -12], [4, -10, -2], STRAIGHT],
  },
  point: {
    fingers: [[2, 4, 3], FOLDED[1], FOLDED[2], FOLDED[3]], spread: [3, 0, 0, 0],
    thumb: [[14, 26, 12], [6, 26, 24], [0, 3, 16]],
  },
  peace: {
    fingers: [[2, 4, 3], [2, 4, 3], FOLDED[2], FOLDED[3]], spread: [12, -2, -3, -4],
    thumb: FOLDED_THUMB,
  },
  thumbsUp: {
    fingers: FOLDED, spread: [0, 0, 0, 0],
    thumb: [[12, -22, -16], [4, -6, -2], STRAIGHT],
  },
  holding: {
    fingers: [[50, 74, 50], [54, 80, 54], [58, 82, 55], [60, 78, 52]], spread: [0, 0, 0, 0],
    thumb: [[16, 32, 16], [7, 32, 28], [0, 3, 20]],
  },
  phoneGrip: {
    fingers: [[18, 34, 23], [38, 60, 40], [44, 64, 43], [52, 62, 41]], spread: [3, 0, -2, -4],
    thumb: [[14, 24, 10], [5, 22, 18], [0, 2, 12]],
  },
  penGrip: {
    fingers: [[34, 60, 40], [40, 65, 44], [50, 72, 48], [56, 76, 51]], spread: [3, 0, -2, -3],
    thumb: [[18, 34, 16], [7, 32, 26], [0, 3, 18]],
  },
  fingerHeart: {
    fingers: [[61, 29, 19], [79, 97, 64], [81, 96, 64], [81, 92, 62]], spread: [16, 0, -1, -2],
    thumb: [[9, 18, 6], [3, 7, 4], [0, 2, 3]],
  },
  cupGrip: {
    fingers: [[32, 52, 35], [36, 56, 38], [40, 58, 39], [44, 56, 38]], spread: [2, 0, -2, -3],
    thumb: [[15, 28, 13], [6, 24, 22], [0, 2, 14]],
  },
  rockRoll: {
    fingers: [[2, 4, 3], FOLDED[1], FOLDED[2], [2, 4, 3]], spread: [10, 0, 0, -12],
    thumb: FOLDED_THUMB,
  },
  okSign: {
    // 원을 만드는 검지와 달리 중지는 살짝만 굽힌다. glyph 보정 없이 실제 관절도 같은 자세다.
    fingers: [[45, 66, 44], [6, 9, 6], [10, 14, 9], [14, 18, 12]], spread: [4, 2, -4, -10],
    thumb: [[18, 36, 18], [7, 34, 27], [0, 3, 18]],
  },
  relaxed: {
    fingers: [[8, 14, 9], [12, 20, 13], [18, 26, 17], [24, 32, 21]], spread: [4, 1, -2, -5],
    thumb: [[10, 16, 7], [4, 14, 9], [0, 2, 6]],
  },
  claw: {
    fingers: [[38, 72, 48], [42, 76, 51], [44, 78, 52], [46, 74, 50]], spread: [7, 2, -3, -7],
    thumb: [[14, 22, 12], [6, 22, 20], [0, 3, 14]],
  },
  callMe: {
    fingers: [FOLDED[0], FOLDED[1], FOLDED[2], STRAIGHT], spread: [0, 0, 0, -12],
    thumb: [[12, -24, -18], [4, -6, -2], STRAIGHT],
  },
  pinch: {
    fingers: [[40, 52, 35], [30, 44, 29], [55, 78, 52], [60, 80, 54]], spread: [2, 0, -2, -3],
    thumb: [[18, 36, 18], [7, 36, 28], [0, 4, 20]],
  },
};

// 새 인물과 ‘기본’ 손 카드에서만 쓴다. 전신 포즈와 저장한 동작의 relaxed 값은 유지한다.
const RESTING_HAND: HandPoseDefinition = {
  fingers: [[10, 16, 10], [13, 21, 13], [16, 25, 16], [19, 28, 18]],
  spread: [4, 1, -2, -7.5],
  thumb: [[10, 16, 7], [4, 14, 9], [0, 2, 9]],
};

export function createRestingHand(side: StudioVrmHandSide): StudioVrmHandRotations {
  return handRotations(side, RESTING_HAND);
}

export const STUDIO_VRM_HAND_POSE_TYPES: readonly StudioVrmHandPoseType[] = Object.freeze(
  Object.keys(DEFINITIONS) as StudioVrmHandPoseType[],
);

function definitionFor(pose: StudioVrmHandPoseType): HandPoseDefinition {
  return Object.hasOwn(DEFINITIONS, pose) ? DEFINITIONS[pose] : DEFINITIONS.relaxed;
}

function mirroredRadians(rotation: Triple, side: StudioVrmHandSide): [number, number, number] {
  const sign = side === "left" ? -1 : 1;
  return [rotation[0] * DEG, rotation[1] * sign * DEG, rotation[2] * sign * DEG];
}

/** Complete replacement for just one hand: no stale thumb opposition or finger spread. */
export function createStudioVrmHandPose(
  side: StudioVrmHandSide,
  pose: StudioVrmHandPoseType,
  source?: "card",
): StudioVrmHandRotations {
  if (source === "card" && pose === "relaxed") return createRestingHand(side);
  return handRotations(side, definitionFor(pose));
}

function handRotations(side: StudioVrmHandSide, definition: HandPoseDefinition): StudioVrmHandRotations {
  if (side !== "left" && side !== "right") return {};
  const safeSpread = resolveStudioVrmAdjacentFingerSpread(
    definition.spread,
    [
      definition.fingers[0][0],
      definition.fingers[1][0],
      definition.fingers[2][0],
      definition.fingers[3][0],
    ],
  );
  const result: StudioVrmHandRotations = {};
  NAMES.forEach((name, finger) => {
    SEGMENTS.forEach((segment, joint) => {
      result[`${side}${name}${segment}`] = mirroredRadians(
        [0, joint === 0 ? safeSpread[finger] : 0, definition.fingers[finger][joint]], side,
      );
    });
  });
  (["Metacarpal", "Proximal", "Distal"] as const).forEach((segment, joint) => {
    result[`${side}Thumb${segment}`] = mirroredRadians(definition.thumb[joint], side);
  });
  return refineStudioVrmHandPose15Dof(side, result, {
    coupleDipToPip: true,
    enforceNonCrossingSpread: true,
    strengthenThumbCmc: false,
  });
}

/**
 * Curl control remains in MCP degrees, preserving the existing slider readback.
 * The middle joint leads the distal joint (`DIP ≈ 0.67 × PIP`); thumb opposition
 * is distributed over the thumb chain. Non-finite input is ignored.
 */
export function createStudioVrmFingerCurlPose(
  side: StudioVrmHandSide,
  degrees: number,
  finger?: StudioVrmHandFinger,
): StudioVrmHandRotations {
  if (!Number.isFinite(degrees) || (side !== "left" && side !== "right")) return {};
  const curl = clamp(degrees, 0, 90);
  const result: StudioVrmHandRotations = {};
  NAMES.forEach(name => {
    if (finger && finger !== name.toLowerCase()) return;
    // 손 전체를 쥘 때만 새끼손가락 쪽으로 더 굽힌다. 하나씩 조절할 때는 입력한 각도와 표시값을 맞춘다.
    const gain = finger ? 1 : CURL_GAIN[name];
    const mcp = Math.min(90, curl * gain);
    const pip = Math.min(100, curl * 1.15 * gain);
    const dip = Math.min(72, pip * STUDIO_VRM_HAND_DIP_PIP_RATIO);
    const joints = [mcp, pip, dip];
    SEGMENTS.forEach((segment, joint) => {
      result[`${side}${name}${segment}`] = mirroredRadians([0, 0, joints[joint]], side);
    });
  });
  if (!finger || finger === "thumb") {
    // CMC opposition is part of a curl, not an optional extra. Distributing it over all three
    // thumb bones avoids the flat "robot thumb" that only hinges at MCP/IP.
    result[`${side}ThumbMetacarpal`] = mirroredRadians(
      [curl * 0.16, curl * 0.34, curl * 0.18], side,
    );
    result[`${side}ThumbProximal`] = mirroredRadians(
      [curl * 0.08, curl * 0.6, curl * 0.38], side,
    );
    result[`${side}ThumbDistal`] = mirroredRadians([0, curl * 0.08, curl * 0.38], side);
  }
  return result;
}

type FingerAngles = Readonly<Record<string, Triple | undefined>>;

/** 굽힘을 바꿔도 손가락을 비튼 각도, 벌림과 마디별 수동 보정량은 남긴다. */
export function mergeStudioVrmFingerCurl(previous: FingerAngles, patch: FingerAngles): StudioVrmHandRotations {
  const result: StudioVrmHandRotations = {};
  for (const [key, target] of Object.entries(patch)) {
    if (!target) continue;
    const before = previous[key];
    if (!before || !before.every(Number.isFinite)) {
      result[key] = [...target];
      continue;
    }
    const thumb = key.includes("Thumb");
    const proximal = key.endsWith("Proximal");
    const root = key.replace(/(Intermediate|Distal|Metacarpal)$/u, "Proximal");
    const base = previous[root];
    const sign = key.startsWith("left") ? -1 : 1;
    let bend = target[2];
    // 굽힘 기준 마디가 잠겼을 때는 상대량을 누적하지 않는다.
    if ((thumb || !proximal) && patch[root] && base?.every(Number.isFinite)) {
      const priorCurl = thumb ? clamp(base[1] * sign / 0.6, 0, 90 * DEG) : Math.abs(base[2]);
      const pip = Math.min(100 * DEG, priorCurl * 1.15);
      const nominal = thumb ? priorCurl * (key.endsWith("Metacarpal") ? 0.18 : 0.38)
        : key.endsWith("Intermediate") ? pip : pip * STUDIO_VRM_HAND_DIP_PIP_RATIO;
      // 로컬 Z축이 반전된 모델에서는 문서의 굽힘 방향을 먼저 저작 축에 맞춘다.
      const priorSign = priorCurl > 0 && base[2] !== 0 ? Math.sign(base[2]) : sign;
      const offset = before[2] * priorSign - nominal;
      const limit = getStudioVrmJointLimit(key).z;
      bend = clamp(target[2] + sign * offset, limit.hardMin, limit.hardMax);
    }
    // 엄지 굽힘은 근위 마디 Y축으로 읽으며, 벌림에는 뿌리 마디 Y축을 사용한다.
    result[key] = [before[0], thumb && proximal ? target[1] : before[1], bend];
  }
  return result;
}

/** 손을 바꿔도 양수는 바깥쪽이다. 중지의 양수는 검지 쪽을 뜻한다. */
export function studioVrmFingerSpreadControl(side: StudioVrmHandSide, finger: StudioVrmHandFinger) {
  const thumb = finger === "thumb";
  const joint = thumb ? "ThumbMetacarpal" : STUDIO_VRM_FINGER_BONE_PREFIX[finger] + "Proximal";
  const bone = side + joint;
  const sign = (side === "left" ? -1 : 1) * (thumb || finger === "ring" || finger === "little" ? -1 : 1);
  const limit = getStudioVrmJointLimit(bone).y;
  const bounds = [limit.hardMin * sign / DEG, limit.hardMax * sign / DEG];
  return { bone, sign, min: Math.round(Math.min(...bounds)), max: Math.round(Math.max(...bounds)) };
}

export function readStudioVrmFingerSpreadDegrees(previous: FingerAngles, side: StudioVrmHandSide, finger: StudioVrmHandFinger) {
  const control = studioVrmFingerSpreadControl(side, finger);
  const angle = previous[control.bone]?.[1] ?? 0;
  return Number.isFinite(angle) ? Math.round(angle * control.sign / DEG) || 0 : 0;
}

/** 벌림은 첫 마디의 한 축만 바꾼다. 프리셋 접촉 보정이나 다른 손가락 굽힘을 재계산하지 않는다. */
export function createStudioVrmFingerSpreadPose(
  previous: FingerAngles, side: StudioVrmHandSide, finger: StudioVrmHandFinger, degrees: number,
): StudioVrmHandRotations {
  if (!Number.isFinite(degrees) || (side !== "left" && side !== "right") || !STUDIO_VRM_FINGER_NAMES.includes(finger)) return {};
  const { bone, sign, min, max } = studioVrmFingerSpreadControl(side, finger);
  const rotation = previous[bone] ?? STRAIGHT;
  if (!rotation.every(Number.isFinite)) return {};
  return { [bone]: [rotation[0], clamp(degrees, min, max) * DEG * sign, rotation[2]] };
}

/** Thumbnail curl values are computed from the actual normalized preset, not a second angle table. */
export function studioVrmHandPoseGlyphCurls(
  pose: StudioVrmHandPoseType,
): readonly [number, number, number, number, number] {
  const hand = createStudioVrmHandPose("right", pose, "card");
  const folded = createStudioVrmHandPose("right", "fist");
  const fingerCurls = NAMES.map((name) => {
    const sum = SEGMENTS.reduce((total, segment) => total + Math.max(0, hand[`right${name}${segment}`]?.[2] ?? 0), 0);
    const max = SEGMENTS.reduce((total, segment) => total + Math.max(0, folded[`right${name}${segment}`]?.[2] ?? 0), 0);
    return clamp(max > 0 ? sum / max : 0, 0, 1);
  });
  const thumbSumDeg = (["Metacarpal", "Proximal", "Distal"] as const).reduce(
    (sum, segment) => sum + Math.max(0, (hand[`rightThumb${segment}`]?.[2] ?? 0) / DEG),
    0,
  );
  const thumbCurl = clamp(thumbSumDeg / 56, 0, 1);
  return [thumbCurl, fingerCurls[0], fingerCurls[1], fingerCurls[2], fingerCurls[3]];
}
