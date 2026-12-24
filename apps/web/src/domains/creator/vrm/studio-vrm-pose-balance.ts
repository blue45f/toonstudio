import {
  buildCharacterSupportPolygon,
  characterCenterOfMass,
  characterSupportMargin,
  type CharacterPoint2,
} from "../character-platform/pose-document/character-support-polygon";
import type { CharacterPoseContactV3 } from "../character-platform/pose-document/character-pose";
import type { CharacterVector3 } from "../character-platform/pose/character-pose";

/**
 * 수동 포징 루프용 균형·접지 실시간 판정 — 셰이퍼 구조 개선 3단계(mannequin §5.4-3·P3).
 *
 * pose-v3의 접점(ground/prop/self)·지지 다각형·무게중심 체계는 사진/가져오기 경로의
 * 솔버(`solveCharacterPoseRuntimeV3`)에만 닿아 있었고, 사용자가 직접 포즈를 만드는
 * 셰이퍼 기본 화면에서는 FK/IK 핸들 수준으로만 닿았다. 이 모듈은 뷰포트가 매 프레임
 * 읽을 수 있는 본 월드 위치 스냅샷을 pose-v3 원시 함수(지지 다각형·무게중심·마진)로
 * 판정해, 포즈 제작 중 균형·접지 경고를 실시간으로 표시할 수 있게 한다.
 *
 * 판정은 표시 전용이다 — 포즈를 고치거나 막지 않는다. 솔버가 실제로 루트를 보정하는
 * 경로는 기존 pose-v3 런타임 어댑터가 그대로 담당한다.
 *
 * 이 판정은 스타일화된 드로잉 보조용 근사이며, 실제 사람의 균형·안전을 판단하는
 * 기능이 아니다(리그 프로파일·관절 리밋 모듈과 같은 목적 선언을 따른다).
 */

export type StudioVrmPoseBalanceSeverity =
  | "stable"
  | "marginal"
  | "unstable"
  | "airborne"
  | "unknown";

/** 경고의 까닭. 문구는 화면이 고른 언어로 붙인다(`studio-vrm-pose-balance-i18n.ts`). */
export type StudioVrmPoseBalanceWarning =
  | "buried"
  | "airborne"
  | "offSupport"
  | "nearEdge"
  | "footLifted"
  | "handBuried";

export interface StudioVrmPoseBalanceContact {
  readonly kind: CharacterPoseContactV3["kind"];
  readonly bone: string;
  /** 접점 월드 위치. */
  readonly position: CharacterVector3;
  /** 지면 접점인 경우 지면 아래로 파고든 깊이(m). 그 외에는 0. */
  readonly penetration: number;
}

export interface StudioVrmPoseBalanceReport {
  readonly severity: StudioVrmPoseBalanceSeverity;
  /** 검출된 접점 전체(ground/prop/self). */
  readonly contacts: readonly StudioVrmPoseBalanceContact[];
  /** 지면에 닿은 본 이름들. */
  readonly groundedBones: readonly string[];
  /** 지면 아래로 파고든 본 이름들. */
  readonly penetratingBones: readonly string[];
  /** 지지 다각형(지면 투영, 발바닥 풋프린트 확장 포함). 의자에 앉은 자세는 앉은 자리도 넣는다. 접점이 없으면 빈 배열. */
  readonly supportPolygon: readonly CharacterPoint2[];
  /** 무게중심 월드 위치. 질량 세그먼트가 없으면 null. */
  readonly centerOfMass: CharacterVector3 | null;
  /** 무게중심 지면 투영이 지지 다각형 경계에서 떨어진 거리(m). 음수면 범위 밖. */
  readonly supportMargin: number | null;
  /** 사용자에게 알릴 경고(심각한 순). stable이면 빈 배열. */
  readonly warnings: readonly StudioVrmPoseBalanceWarning[];
}

/** 몸 겉면의 점. three의 벡터를 그대로 넘길 수 있다. */
export interface StudioVrmPoseBalancePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface StudioVrmPoseBalancePropAnchor {
  readonly id: string;
  readonly position: CharacterVector3;
}

export interface StudioVrmPoseBalanceOptions {
  /** 지면 높이(월드 Y). 기본 0. */
  readonly groundY?: number;
  /** 이 높이 이하로 지면에 가까우면 접지로 본다(m). 기본 0.03. */
  readonly contactTolerance?: number;
  /** 지면 아래 이 깊이 이상 파고들면 관통으로 본다(m). 기본 0.015. */
  readonly penetrationTolerance?: number;
  /** 지지 마진이 이 값 미만이면 "가장자리" 경고(m). 기본 0.04. */
  readonly marginalMargin?: number;
  /** 연출상 기울어짐을 허용하면 unstable/marginal 경고를 억제한다(pose-v3 dramaticImbalance 대응). */
  readonly allowImbalance?: boolean;
  /** 소품 앵커(월드 위치). 손이 닿으면 prop 접점으로 기록한다. */
  readonly propAnchors?: readonly StudioVrmPoseBalancePropAnchor[];
  /**
   * 부위마다 몸 겉면의 점(월드 위치). 발목은 밑창보다 7~10cm 위라서, 겉면이 있으면 관절 대신 겉면으로
   * 접지를 가린다. 없으면(메시를 읽지 못한 리그) 관절 자리로 어림한다.
   */
  readonly surface?: ReadonlyMap<string, readonly StudioVrmPoseBalancePoint[]>;
}

/** 겉면을 모를 때 접지로 인정하는 본 — 발·발끝·손(엎드린 포즈)·무릎(아래다리). */
const GROUND_CONTACT_BONES: readonly string[] = [
  "leftFoot", "rightFoot", "leftToes", "rightToes",
  "leftHand", "rightHand", "leftLowerLeg", "rightLowerLeg",
];

/** 발 접점은 발바닥 풋프린트만큼 지지점을 넓힌다(발 길이 근사, 반경 m). */
const FOOTPRINT_RADIUS: Readonly<Partial<Record<string, number>>> = {
  leftFoot: 0.09, rightFoot: 0.09, leftToes: 0.05, rightToes: 0.05,
  leftHand: 0.05, rightHand: 0.05, leftLowerLeg: 0.06, rightLowerLeg: 0.06,
};

/** 손이 반대쪽 다리·골반에 이 거리 안이면 self 접점(m). */
const SELF_CONTACT_DISTANCE = 0.14;
/** 손이 몸에 이 거리보다 가까우면 파묻힘으로 경고한다(m). */
const SELF_PENETRATION_DISTANCE = 0.05;
const SELF_CONTACT_TARGETS: Readonly<Record<string, readonly string[]>> = {
  leftHand: ["rightUpperLeg", "rightLowerLeg", "rightFoot", "hips"],
  rightHand: ["leftUpperLeg", "leftLowerLeg", "leftFoot", "hips"],
};

/** 소품 앵커에 손이 이 거리 안이면 prop 접점(m). */
const PROP_CONTACT_DISTANCE = 0.12;

/**
 * 바닥에 닿은 점에서 이 기울기(약 14°)보다 완만하게 이어지는 겉면은 함께 몸을 받친다. 발이 몇 도 기울면
 * 뒤꿈치나 발끝이 3cm 넘게 뜨지만, 까치발처럼 뒤꿈치를 든 발과는 다르다.
 */
const SUPPORT_SLOPE = 0.25;

/**
 * 무게중심은 관절 자리로 어림한 값이라 앞뒤로 몇 cm 어긋난다. 실제 발바닥 넓이로 견줄 때는 그만큼 봐준다(m).
 * 관절로 어림할 때는 `FOOTPRINT_RADIUS`가 이미 발보다 넓다.
 */
const CENTER_OF_MASS_ERROR = 0.04;

/** 의자에 얹히는 부위. 바닥에 닿아 있으면 바닥에 앉은 자세다. */
const SEATED_PARTS = ["hips", "leftUpperLeg", "rightUpperLeg"] as const;
/** 두 허벅지가 수평에서 이만큼(사인, 30°) 안으로 눕고 정강이가 이보다 가파르게 내려가면 앉은 다리로 본다. */
const SEATED_LEG_SLOPE = 0.5;
/** 발을 무릎보다 이만큼(사인, 34°) 넘게 뒤로 당기면 의자 없이 웅크린 다리로 본다. */
const SEATED_FOOT_TUCK = 0.56;
/** 겉면을 모를 때 관절 둘레로 넓히는 엉덩이 반경(m). */
const SEAT_RADIUS = 0.1;

/** 한쪽 발만 접지인데 다른 발이 이 높이 안에 있으면 "살짝 뜸" 경고(m). */
const FLOATING_FOOT_MAX = 0.08;

/**
 * 부위별 상대 질량(인체 비율 근사). pose-v3 런타임 어댑터가 몸통에 큰 질량을 주는
 * 관례를 세분화한 값으로, 합이 아니라 비율만 의미가 있다.
 */
const SEGMENT_MASS: Readonly<Partial<Record<string, number>>> = {
  hips: 11, spine: 9, chest: 12, upperChest: 6, neck: 1.5, head: 5,
  leftShoulder: 1, rightShoulder: 1,
  leftUpperArm: 2, rightUpperArm: 2, leftLowerArm: 1.4, rightLowerArm: 1.4,
  leftHand: 0.5, rightHand: 0.5,
  leftUpperLeg: 6.5, rightUpperLeg: 6.5, leftLowerLeg: 3, rightLowerLeg: 3,
  leftFoot: 0.9, rightFoot: 0.9, leftToes: 0.2, rightToes: 0.2,
};

/** 척추를 옮길 때 함께 움직이는 부위가 온몸 무게에서 차지하는 몫. 무게중심은 척추를 옮긴 거리의 이만큼만 따라온다. */
export const STUDIO_VRM_UPPER_BODY_MASS_SHARE = (() => {
  const mass = (moves: (bone: string) => boolean) => Object.entries(SEGMENT_MASS)
    .reduce((sum, [bone, value]) => sum + (moves(bone) ? value! : 0), 0);
  return mass((bone) => !/hips|Leg|Foot|Toes/u.test(bone)) / mass(() => true);
})();

/** 무게중심이 지지 범위 가장자리에서 이만큼 안쪽이면 안정된 자세로 본다(m). */
export const STUDIO_VRM_STABLE_SUPPORT_MARGIN = 0.04;

function finitePoint(value: CharacterVector3 | undefined): value is CharacterVector3 {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

function distance(a: CharacterVector3, b: CharacterVector3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

interface GroundReading {
  readonly bone: string;
  /** 부위에서 가장 낮은 점. */
  readonly position: CharacterVector3;
  /** 바닥에 닿았을 때 몸을 받치는 넓이의 꼭짓점. */
  readonly support: readonly CharacterPoint2[];
}

/** 부위마다 가장 낮은 점과, 그 점이 `reach` 높이까지 내려왔을 때 몸을 받칠 점을 읽는다. */
function readGround(
  bones: Readonly<Partial<Record<string, CharacterVector3>>>,
  surface: StudioVrmPoseBalanceOptions["surface"],
  reach: number,
): GroundReading[] {
  if (surface && surface.size > 0) {
    return [...surface].flatMap(([bone, points]) => {
      const lowest = points.reduce<StudioVrmPoseBalancePoint | null>(
        (low, point) => (Number.isFinite(point.y) && (!low || point.y < low.y) ? point : low), null,
      );
      if (!lowest) return [];
      return [{
        bone,
        position: [lowest.x, lowest.y, lowest.z],
        support: points
          .filter((point) => point.y <= Math.max(
            reach, lowest.y + SUPPORT_SLOPE * Math.hypot(point.x - lowest.x, point.z - lowest.z),
          ))
          .map((point): CharacterPoint2 => [point.x, point.z]),
      }];
    });
  }
  return GROUND_CONTACT_BONES.flatMap((bone) => {
    const position = bones[bone];
    if (!finitePoint(position)) return [];
    const radius = FOOTPRINT_RADIUS[bone] ?? 0.05;
    const [x, , z] = position;
    return [{
      bone,
      position,
      support: [[x - radius, z - radius], [x + radius, z - radius], [x + radius, z + radius], [x - radius, z + radius]],
    }];
  });
}

/** `from`에서 `to`로 내려가는 가파르기. 곧장 아래면 1, 수평이면 0, 위로 향하면 음수다. */
function descent(from: CharacterVector3, to: CharacterVector3): number {
  const length = distance(from, to);
  return length > 0 ? (from[1] - to[1]) / length : 0;
}

/**
 * 의자가 받치는 엉덩이 자리. 장면은 의자가 있는지 모르므로 다리 모양으로 가린다. 두 허벅지를 눕히고 정강이를 세운 채
 * 무게를 발보다 엉덩이 쪽에 두고 엉덩이는 바닥에서 떠 있으면, 의자 없이는 뒤로 주저앉는 자세다.
 * 웅크리면 무게를 발 위에 두려고 발을 엉덩이 쪽으로 당기고, 서 있으면 허벅지가 선다.
 */
function readSeat(
  bones: Readonly<Partial<Record<string, CharacterVector3>>>,
  surface: StudioVrmPoseBalanceOptions["surface"],
  centerOfMass: CharacterVector3,
  groundedBones: readonly string[],
  feet: readonly CharacterPoint2[],
): readonly CharacterPoint2[] {
  if (feet.length === 0 || SEATED_PARTS.some((part) => groundedBones.includes(part))) return [];
  const forward: [number, number] = [0, 0];
  let restsOnFoot = false;
  for (const side of ["left", "right"]) {
    const [hip, knee, ankle] = [bones[`${side}UpperLeg`], bones[`${side}LowerLeg`], bones[`${side}Foot`]];
    if (!finitePoint(hip) || !finitePoint(knee) || !finitePoint(ankle)) return [];
    if (Math.abs(descent(hip, knee)) > SEATED_LEG_SLOPE) return [];
    const thigh = [knee[0] - hip[0], knee[2] - hip[2]] as const;
    const tuck = ((knee[0] - ankle[0]) * thigh[0] + (knee[2] - ankle[2]) * thigh[1]) / (Math.hypot(...thigh) * distance(knee, ankle));
    // 다리를 꼬거나 한쪽 다리를 뻗어도 나머지 한쪽은 바닥을 딛는다.
    if (descent(knee, ankle) > SEATED_LEG_SLOPE && tuck < SEATED_FOOT_TUCK) restsOnFoot = true;
    forward[0] += thigh[0];
    forward[1] += thigh[1];
  }
  const ahead = ([x, z]: CharacterPoint2) => x * forward[0] + z * forward[1];
  if (!restsOnFoot || ahead([centerOfMass[0], centerOfMass[2]]) >= Math.min(...feet.map(ahead))) return [];
  const buttocks = surface?.get("hips");
  if (buttocks) return buttocks.map(({ x, z }) => [x, z]);
  if (!finitePoint(bones.hips)) return [];
  const [x, , z] = bones.hips;
  return [[x - SEAT_RADIUS, z - SEAT_RADIUS], [x + SEAT_RADIUS, z - SEAT_RADIUS], [x + SEAT_RADIUS, z + SEAT_RADIUS], [x - SEAT_RADIUS, z + SEAT_RADIUS]];
}

const UNKNOWN_REPORT: StudioVrmPoseBalanceReport = Object.freeze({
  severity: "unknown",
  contacts: Object.freeze([]),
  groundedBones: Object.freeze([]),
  penetratingBones: Object.freeze([]),
  supportPolygon: Object.freeze([]),
  centerOfMass: null,
  supportMargin: null,
  warnings: Object.freeze([]),
});

/**
 * 본 월드 위치 스냅샷으로 균형·접지 판정을 만든다.
 * 위치가 전혀 없거나 무게중심을 만들 세그먼트가 없으면 severity "unknown"(경고 없음).
 */
export function evaluateStudioVrmPoseBalance(
  bones: Readonly<Partial<Record<string, CharacterVector3>>>,
  options: StudioVrmPoseBalanceOptions = {},
): StudioVrmPoseBalanceReport {
  const groundY = Number.isFinite(options.groundY) ? options.groundY! : 0;
  const contactTolerance = Math.max(0, options.contactTolerance ?? 0.03);
  const penetrationTolerance = Math.max(0, options.penetrationTolerance ?? 0.015);
  const marginalMargin = Math.max(0, options.marginalMargin ?? STUDIO_VRM_STABLE_SUPPORT_MARGIN);

  const segments = Object.entries(bones)
    .filter((entry): entry is [string, CharacterVector3] => finitePoint(entry[1]))
    .map(([id, position]) => ({ id, position, mass: SEGMENT_MASS[id] ?? 1 }));
  if (segments.length === 0) return UNKNOWN_REPORT;
  let centerOfMass: CharacterVector3;
  try {
    centerOfMass = characterCenterOfMass(segments);
  } catch {
    return UNKNOWN_REPORT;
  }

  const contacts: StudioVrmPoseBalanceContact[] = [];
  const groundedBones: string[] = [];
  const penetratingBones: string[] = [];
  const supportPoints: CharacterPoint2[] = [];

  const ground = readGround(bones, options.surface, groundY + contactTolerance);
  for (const { bone, position, support } of ground) {
    if (position[1] - groundY > contactTolerance) continue;
    const depth = groundY - position[1];
    const penetration = depth > penetrationTolerance ? depth : 0;
    if (penetration > 0) penetratingBones.push(bone);
    contacts.push({ kind: "ground", bone, position, penetration });
    groundedBones.push(bone);
    supportPoints.push(...support);
  }
  const seat = readSeat(bones, options.surface, centerOfMass, groundedBones, supportPoints);
  supportPoints.push(...seat);

  for (const [hand, targets] of Object.entries(SELF_CONTACT_TARGETS)) {
    const handPosition = bones[hand];
    if (!finitePoint(handPosition)) continue;
    for (const target of targets) {
      const targetPosition = bones[target];
      if (!finitePoint(targetPosition)) continue;
      if (distance(handPosition, targetPosition) <= SELF_CONTACT_DISTANCE) {
        contacts.push({ kind: "self", bone: hand, position: handPosition, penetration: 0 });
        break;
      }
    }
  }

  for (const anchor of options.propAnchors ?? []) {
    if (!finitePoint(anchor.position)) continue;
    for (const hand of ["leftHand", "rightHand"] as const) {
      const handPosition = bones[hand];
      if (finitePoint(handPosition) && distance(handPosition, anchor.position) <= PROP_CONTACT_DISTANCE) {
        contacts.push({ kind: "prop", bone: hand, position: handPosition, penetration: 0 });
      }
    }
  }

  const supportPolygon = buildCharacterSupportPolygon(supportPoints);
  const projected: CharacterPoint2 = [centerOfMass[0], centerOfMass[2]];
  const supportMargin = groundedBones.length > 0
    ? characterSupportMargin(projected, supportPolygon) + (options.surface?.size ? CENTER_OF_MASS_ERROR : 0)
    : null;

  const warnings: StudioVrmPoseBalanceWarning[] = [];
  let severity: StudioVrmPoseBalanceSeverity;

  if (penetratingBones.length > 0) {
    warnings.push("buried");
  }

  if (groundedBones.length === 0) {
    severity = "airborne";
    warnings.push("airborne");
  } else if (supportMargin !== null && supportMargin < 0) {
    severity = "unstable";
    if (!options.allowImbalance) {
      warnings.push("offSupport");
    }
  } else if (supportMargin !== null && supportMargin < marginalMargin) {
    severity = "marginal";
    if (!options.allowImbalance) {
      warnings.push("nearEdge");
    }
  } else {
    severity = "stable";
  }
  if (penetratingBones.length > 0 && severity === "stable") severity = "marginal";

  // 한쪽만 접지인데 다른 발이 애매하게 떠 있으면 접지 누락일 가능성이 높다. 의자에 앉으면 발에 무게가 없어 떠 있어도 된다.
  const leftGrounded = groundedBones.some((bone) => bone.startsWith("left") && bone.includes("Foot") || bone === "leftToes");
  const rightGrounded = groundedBones.some((bone) => bone.startsWith("right") && bone.includes("Foot") || bone === "rightToes");
  if (leftGrounded !== rightGrounded && seat.length === 0) {
    const floating = leftGrounded ? ["rightFoot", "rightToes"] : ["leftFoot", "leftToes"];
    const height = Math.min(...ground.filter(({ bone }) => floating.includes(bone)).map(({ position }) => position[1])) - groundY;
    if (height > contactTolerance && height <= FLOATING_FOOT_MAX) {
      warnings.push("footLifted");
      if (severity === "stable") severity = "marginal";
    }
  }

  for (const contact of contacts) {
    if (contact.kind !== "self") continue;
    const targets = SELF_CONTACT_TARGETS[contact.bone] ?? [];
    const buried = targets.some((target) => {
      const targetPosition = bones[target];
      return finitePoint(targetPosition) && distance(contact.position, targetPosition) <= SELF_PENETRATION_DISTANCE;
    });
    if (buried) warnings.push("handBuried");
  }

  return Object.freeze({
    severity,
    contacts: Object.freeze(contacts),
    groundedBones: Object.freeze(groundedBones),
    penetratingBones: Object.freeze(penetratingBones),
    supportPolygon,
    centerOfMass,
    supportMargin,
    warnings: Object.freeze(warnings),
  });
}

/** 배너 표시용 서명 — 같은 판정이 반복 보고돼 리렌더가 폭증하지 않게 비교에 쓴다. */
export function studioVrmPoseBalanceSignature(report: StudioVrmPoseBalanceReport): string {
  return `${report.severity}|${report.warnings.join("|")}|${report.groundedBones.join(",")}`;
}
