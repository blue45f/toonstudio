/**
 * 생성 VRM **치마 리그** — 허리 둘레에 다는 흔들림 체인과 치마 정점 배분.
 *
 * 체인은 10개이고 모두 `hips` 의 직계 자식이다. 앞·뒤 체인 넷은 각 허벅지 축 위에(치마 가운데 행이 고관절 x 를
 * 지나는 각도), 옆 체인 둘은 정옆에, 나머지 넷은 그 사이에 둔다. VRoid Studio CC0 출력도 앞 체인을 허벅지 위에
 * 둔다. 다만 그 출력처럼 체인 뿌리를 허벅지에 달면, 앉을 때 짧은 치마의 마디가 고관절 둘레로 돌아 배 안으로
 * 들어갔다(앉기 16~39mm). 그래서 뿌리는 모두 엉덩이에 둔다.
 *
 * 체인마다 흔들리는 마디 셋(조인트 넷)을 천 두께 가운데 면에 심는다. 첫 조인트는 엉덩이 아래 뿌리 링에 있고,
 * 그 링의 정점은 three-vrm 이 회전시키는 첫 조인트가 아니라 `hips` 가 받는다(헤어 리그의 앵커와 같은 이유).
 * 조인트는 비휴머노이드 노드이고 IBM 은 rest 월드 위치의 역이동만 담는다.
 *
 * 포저의 체형 슬라이더가 고관절 간격을 바꾸면 체인 뿌리는 같은 쪽 고관절을 따라 옮겨진다
 * (studio-vrm-proportion-skirt-roots). 뿌리 링 정점이 `hips` 몫이라 그래도 허리선은 그대로다.
 */

import {
  resolveStudioVrmSkirtParam,
  sanitizeStudioVrmOutfitAuthoring,
  STUDIO_VRM_SKIRT_BONES,
  studioVrmSkirtJointName,
  type StudioVrmSkirtAuthoring,
} from "./studio-vrm-generate-outfit";
import { studioVrmBottomsShellProfiles, STUDIO_VRM_BOTTOMS_THICKNESS } from "./studio-vrm-humanoid-bottoms";
import { studioVrmBodyUnit, studioVrmTorsoAnchors } from "./studio-vrm-humanoid-body-frame";
import {
  loftRingPoint,
  meshClamp,
  meshLerp,
  verticalRing,
  type MeshSkinBinding,
  type MeshVec3,
} from "./studio-vrm-humanoid-mesh-geometry";
import { buildStudioVrmRig, type StudioVrmRig } from "./studio-vrm-humanoid-rig";

import type { AvatarForgeState } from "./studio-vrm-avatar-forge";

/** 체인 id — θ 오름차순(θ 0 = 캐릭터 왼쪽 +X, π/2 = 정면 +Z). */
export const STUDIO_VRM_SKIRT_CHAIN_IDS = [
  "L_side",
  "L_frontSide",
  "L_front",
  "R_front",
  "R_frontSide",
  "R_side",
  "R_backSide",
  "R_back",
  "L_back",
  "L_backSide",
] as const;

/**
 * 마디 길이 1m 당 stiffness. three-vrm 은 꼬리를 stiffness·dt 만큼 옮긴 뒤 뼈 길이로 투영하므로 각도 응답은
 * stiffness / 뼈 길이에 비례한다. 그래서 길이에 비례해 키워 짧은 치마와 긴 치마가 같은 각도로 흔들리게 한다.
 * CC0 출력의 Skirt 값(stiffness 0.5, drag 0.05)은 three-vrm 에서 60프레임 안에 가라앉지 않았다(설계서 9절).
 */
const SKIRT_STIFFNESS_PER_METER = 23.7;

/** 밑단 퍼짐(세로 1 에 대한 가로 증가). 0.45 아래면 긴 다리에서 보폭 45° 에 허벅지가 밑단을 뚫었다. */
const SKIRT_FLARE_TAN_MIN = 0.45;
const SKIRT_FLARE_TAN_RANGE = 0.17;

export type StudioVrmSkirtPlan = {
  /** 흔들림이 시작하는 링(엉덩이 아래). 체인 뿌리가 놓이고, 그 위는 몸통처럼 hips·spine 에 묶인다. */
  readonly rootY: number;
  readonly hemY: number;
  /** 길이 0·1 의 밑단 높이. 다리가 짧은 체형에서는 둘이 같아 길이를 바꿀 수 없다. */
  readonly shortY: number;
  readonly longY: number;
  readonly adjustable: boolean;
  /** 깊이 1 에 대한 가로 반경 증가(앞뒤는 0.8 배). */
  readonly flareTan: number;
  /** 흔들리는 마디 하나의 세로 길이. */
  readonly boneLength: number;
  readonly stiffness: number;
};

/**
 * 이 체형에서 치마의 세로 계획. 밑단은 길이 0 이면 기본 하의 밑단(엉덩이 아래), 1 이면 허벅지 가운데지만,
 * 무릎 위 0.115 몸 단위보다 내려가지 않는다 — 무릎 아래로 내려가면 무릎을 굽힐 때 정강이가 밑단을 지난다.
 */
export function resolveStudioVrmSkirtPlan(rig: StudioVrmRig, bottoms: StudioVrmSkirtAuthoring): StudioVrmSkirtPlan {
  const { h, hipsY, crotchY } = studioVrmTorsoAnchors(rig);
  const unit = studioVrmBodyUnit(rig);
  const kneeY = (rig.worldRest.leftLowerLeg[1] + rig.worldRest.rightLowerLeg[1]) / 2;
  const rootY = hipsY - 0.045 * h;
  const shortY = hipsY - 0.118 * h;
  const longY = Math.min(shortY, Math.max(meshLerp(crotchY, kneeY, 0.5), kneeY + 0.115 * unit));
  const hemY = meshLerp(shortY, longY, resolveStudioVrmSkirtParam(bottoms, "length"));
  const boneLength = (rootY - hemY) / STUDIO_VRM_SKIRT_BONES;
  return {
    rootY,
    hemY,
    shortY,
    longY,
    adjustable: shortY - longY > 0.005 * h,
    flareTan: SKIRT_FLARE_TAN_MIN + SKIRT_FLARE_TAN_RANGE * resolveStudioVrmSkirtParam(bottoms, "flare"),
    boneLength,
    stiffness: SKIRT_STIFFNESS_PER_METER * boneLength,
  };
}

/**
 * 이 조형 상태로 만든 VRM 의 치마 계획. 치마를 아직 고르지 않았으면 기본 치마로 잰다 — 편집 UI 가 이 체형에서
 * 치마 길이를 바꿀 수 있는지(`adjustable`) 미리 알려 준다.
 */
export function resolveStudioVrmGenerateSkirtPlan(
  state: Pick<AvatarForgeState, "proportions" | "face" | "authoring">,
): StudioVrmSkirtPlan {
  const rig = buildStudioVrmRig({ proportions: state.proportions, face: state.face });
  return resolveStudioVrmSkirtPlan(rig, sanitizeStudioVrmOutfitAuthoring(state.authoring?.outfit)?.bottoms ?? { style: "skirt" });
}

/** 천 두께(몸 단위). 바깥면과 안쪽면 사이이고, 조인트는 그 가운데 면에 있다. */
export const STUDIO_VRM_SKIRT_CLOTH = 0.004;

export type StudioVrmSkirtSection = {
  readonly y: number;
  readonly rx: number;
  readonly rz: number;
  readonly exponent: number;
};

export type StudioVrmSkirtJoint = {
  readonly name: string;
  /** 부모 기준 로컬 이동. 첫 조인트의 부모는 `hips`, 그 뒤는 앞 조인트다. */
  readonly localTranslation: MeshVec3;
  readonly worldRest: MeshVec3;
};

export type StudioVrmSkirtChain = {
  readonly id: (typeof STUDIO_VRM_SKIRT_CHAIN_IDS)[number];
  readonly angle: number;
  readonly joints: readonly StudioVrmSkirtJoint[];
  /** 펼친 치마 조인트 목록에서 이 체인의 첫 조인트 위치. */
  readonly jointOffset: number;
};

export type StudioVrmSkirtRig = {
  readonly plan: StudioVrmSkirtPlan;
  readonly chains: readonly StudioVrmSkirtChain[];
  /** 체인 순서대로 펼친 조인트. 스킨 `joints` 확장 순서다. */
  readonly joints: readonly StudioVrmSkirtJoint[];
};

/**
 * 흔들리는 구간의 바깥면 단면. `s` 0 = 뿌리 링(기본 하의 셸의 엉덩이 아래 링과 같다), 1 = 밑단. 아래로 갈수록
 * 가로는 `flareTan`, 앞뒤는 그 0.8 배로 퍼지고 단면 지수는 2 로 둥글어진다.
 */
export function studioVrmSkirtOuterSection(rig: StudioVrmRig, plan: StudioVrmSkirtPlan, s: number): StudioVrmSkirtSection {
  const unit = studioVrmBodyUnit(rig);
  const thickness = STUDIO_VRM_BOTTOMS_THICKNESS * unit;
  const [, rx, rz, exponent] = studioVrmBottomsShellProfiles(rig)[2]!;
  const depth = meshClamp(s, 0, 1) * (plan.rootY - plan.hemY);
  return {
    y: plan.rootY - depth,
    rx: rx * unit + thickness + plan.flareTan * depth,
    rz: rz * unit + thickness + 0.8 * plan.flareTan * depth,
    exponent: meshLerp(exponent, 2, meshClamp(s, 0, 1)),
  };
}

/** 단면 위 각도 θ 의 점. 반경을 `inset` 만큼 줄인 면(안쪽면·가운데 면)의 점이다. */
export function studioVrmSkirtSectionPoint(section: StudioVrmSkirtSection, angle: number, inset = 0): MeshVec3 {
  return loftRingPoint(verticalRing([0, section.y, 0], section.rx - inset, section.rz - inset, [], 0, section.exponent), angle);
}

/**
 * 앞·뒤 체인 각을 재는 행. 흔들리는 아홉 구간(마디 셋 × 3행)의 가운데 행(4/9)이다. 가운데(1/2)나 천 가운데 면으로
 * 재면 λ 가 조금 커져 앞 체인이 허벅지 안쪽으로 비켜 나고, 다리 1.55 · 길이 1 의 보폭 45° 관통이 6.6 → 8.3mm 로 는다.
 */
const SKIRT_LAMBDA_ROW = 4 / 9;

/**
 * 체인 각도(오름차순). 앞·뒤 체인 λ 는 치마 바깥면 가운데 행에서 그 열이 고관절 x 를 지나는 각이다 —
 * 초타원 x = rx·|cos θ|^(2/e) 를 풀면 θ = arccos((x/rx)^(e/2)). 중립 체형에서 약 67° 다.
 */
export function studioVrmSkirtChainAngles(rig: StudioVrmRig, plan: StudioVrmSkirtPlan): readonly number[] {
  const middle = studioVrmSkirtOuterSection(rig, plan, SKIRT_LAMBDA_ROW);
  const hipHalf = Math.abs(rig.worldRest.leftUpperLeg[0]);
  const lambda = meshClamp(Math.acos(Math.min(1, hipHalf / middle.rx) ** (middle.exponent / 2)), 0.2, Math.PI / 2 - 0.2);
  const pi = Math.PI;
  return [0, lambda / 2, lambda, pi - lambda, pi - lambda / 2, pi, pi + lambda / 2, pi + lambda, 2 * pi - lambda, 2 * pi - lambda / 2];
}

/** 치마 리그를 세운다. 치마를 고르지 않았으면 부르지 않는다. */
export function buildStudioVrmSkirtRig(rig: StudioVrmRig, bottoms: StudioVrmSkirtAuthoring): StudioVrmSkirtRig {
  const plan = resolveStudioVrmSkirtPlan(rig, bottoms);
  const inset = (STUDIO_VRM_SKIRT_CLOTH / 2) * studioVrmBodyUnit(rig);
  const hips = rig.worldRest.hips;
  const joints: StudioVrmSkirtJoint[] = [];
  const chains = studioVrmSkirtChainAngles(rig, plan).map((angle, index): StudioVrmSkirtChain => {
    const id = STUDIO_VRM_SKIRT_CHAIN_IDS[index]!;
    const jointOffset = joints.length;
    let previous: MeshVec3 = hips;
    const chainJoints = Array.from({ length: STUDIO_VRM_SKIRT_BONES + 1 }, (_unused, step): StudioVrmSkirtJoint => {
      const worldRest = studioVrmSkirtSectionPoint(studioVrmSkirtOuterSection(rig, plan, step / STUDIO_VRM_SKIRT_BONES), angle, inset);
      const joint: StudioVrmSkirtJoint = {
        name: studioVrmSkirtJointName(id, step),
        localTranslation: [worldRest[0] - previous[0], worldRest[1] - previous[1], worldRest[2] - previous[2]],
        worldRest,
      };
      previous = worldRest;
      return joint;
    });
    joints.push(...chainJoints);
    return { id, angle, joints: chainJoints, jointOffset };
  });
  return { plan, chains, joints };
}

/** 치마 조인트의 `inverseBindMatrices` — 휴머노이드 리그와 같은 규약(역이동만, 열 우선). */
export function studioVrmSkirtRigInverseBindMatrices(skirt: StudioVrmSkirtRig): number[] {
  return skirt.joints.flatMap(({ worldRest: [x, y, z] }) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]);
}

/**
 * 치마 정점 하나(둘레 각 `angle`, 흔들리는 구간 파라미터 `s`)의 스킨. 둘레로는 이웃한 두 체인 사이 각도 비율로,
 * 세로로는 이웃한 두 마디 사이로 나눠 최대 네 조인트에 싣는다. 마디 0 몫은 체인 뿌리가 아니라 `hips` 가 받는다.
 * 같은 조인트는 합치고 가중치 순으로 준다(정점의 영향은 네 칸이고 같은 조인트가 두 번 나오면 안 된다).
 */
export function studioVrmSkirtSkin(
  skirt: StudioVrmSkirtRig,
  rig: StudioVrmRig,
  jointBase: number,
  angle: number,
  s: number,
): MeshSkinBinding {
  const chains = skirt.chains;
  const turn = Math.PI * 2;
  // 범위 안 각은 그대로 쓴다 — 2π 를 더했다 빼면 끝자리가 틀어져 체인 열에 이웃 체인 몫(1e-16)이 붙는다.
  const theta = angle >= 0 && angle < turn ? angle : ((angle % turn) + turn) % turn;
  let lower = chains.length - 1;
  chains.forEach((chain, index) => {
    if (chain.angle <= theta) lower = index;
  });
  const upper = (lower + 1) % chains.length;
  const from = chains[lower]!.angle;
  const to = chains[upper]!.angle + (upper <= lower ? turn : 0);
  const around = ((theta < from ? theta + turn : theta) - from) / (to - from);
  const q = meshClamp(s, 0, 1) * STUDIO_VRM_SKIRT_BONES;
  const step = Math.min(STUDIO_VRM_SKIRT_BONES - 1, Math.floor(q));
  const down = q - step;
  const jointOf = (chain: number, joint: number): number =>
    joint === 0 ? rig.jointIndex.hips : jointBase + chains[chain]!.jointOffset + joint;
  const weights = new Map<number, number>();
  const add = (chain: number, joint: number, weight: number) => {
    if (weight <= 1e-12) return;
    const key = jointOf(chain, joint);
    weights.set(key, (weights.get(key) ?? 0) + weight);
  };
  add(lower, step, (1 - around) * (1 - down));
  add(lower, step + 1, (1 - around) * down);
  add(upper, step, around * (1 - down));
  add(upper, step + 1, around * down);
  return [...weights].sort((left, right) => right[1] - left[1] || left[0] - right[0]);
}
