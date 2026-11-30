/**
 * 생성 휴머노이드의 **몸 틀** — 스킨 가중치 도우미, 몸 단위, 몸통 높이 앵커, 다리 단면표.
 *
 * 휴머노이드 메시(studio-vrm-humanoid-mesh)와 그 위에 입히는 생성 의상(하의 셸, 치마)이 같은 값을
 * 써야 옷이 몸을 따라간다. 메시 파일은 크기 래칫에 기록된 파일이라 의상 코드가 거기 늘지 않도록 몸 틀을
 * 여기 둔다.
 */

import { meshClamp, meshLerp, type MeshSkinBinding } from "./studio-vrm-humanoid-mesh-geometry";
import { STUDIO_VRM_RIG_NEUTRAL_HEIGHT, type StudioVrmRig, type StudioVrmRigBone } from "./studio-vrm-humanoid-rig";

/** 몸통·몸통 위 옷의 둘레 분할 수. */
export const STUDIO_VRM_TORSO_SEGMENTS = 24;

/* -------------------------------------------------------------------------- */
/* 스킨 바인딩                                                                 */
/* -------------------------------------------------------------------------- */

export function studioVrmSkinOnly(rig: StudioVrmRig, bone: StudioVrmRigBone): MeshSkinBinding {
  return [[rig.jointIndex[bone], 1]];
}

export function studioVrmSkinMix(
  rig: StudioVrmRig,
  from: StudioVrmRigBone,
  to: StudioVrmRigBone,
  t: number,
): MeshSkinBinding {
  const weight = meshClamp(t, 0, 1);
  return [
    [rig.jointIndex[from], 1 - weight],
    [rig.jointIndex[to], weight],
  ];
}

/** 0→1 로 부드럽게 오르는 전이 곡선. 관절 주변 가중치가 각지지 않게 한다. */
export function studioVrmSmoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const t = meshClamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * 몸통 높이 y 에 대한 hips→spine→head 가중치.
 * 허리는 넉넉한 구간에서 섞어야 척추를 숙일 때 배가 접히지 않는다.
 */
export function studioVrmTorsoSkin(rig: StudioVrmRig, y: number, h: number): MeshSkinBinding {
  const hipsY = rig.worldRest.hips[1];
  const spineY = rig.worldRest.spine[1];
  const { neckBaseY, neckTopY } = studioVrmTorsoAnchors(rig);

  if (y >= neckBaseY) {
    return studioVrmSkinMix(rig, "spine", "head", studioVrmSmoothstep(neckBaseY, neckTopY, y));
  }
  return studioVrmSkinMix(rig, "hips", "spine", studioVrmSmoothstep(hipsY - 0.03 * h, spineY + 0.11 * h, y));
}

/* -------------------------------------------------------------------------- */
/* 몸 단위·높이 앵커                                                           */
/* -------------------------------------------------------------------------- */

/**
 * 중립 대비 선형 배율(중립에서 정확히 1). 세로 오프셋도 이 값을 쓴다.
 *
 * 리그가 직접 주는 값을 쓴다. 골반 높이에서 유추하면 안 된다 — 다리를 늘려도 발바닥이
 * 지면에 남도록 골반이 보정되므로 `legLength` 가 배율에 새어 든다.
 */
export function studioVrmHeightScale(rig: StudioVrmRig): number {
  return rig.heightScale;
}

/**
 * 실루엣 상수는 전부 **중립 신장에 대한 비율**이다(중립 신장 = 1).
 *
 * 값은 상용 VRM 아바타를 실측해 캘리브레이션했다 — 겨드랑이 아래 구간의 몸통 단면과 무릎
 * 아래 다리 단면처럼 T 포즈 팔에 오염되지 않는 구간만 골라 잰 실루엣 프로파일이다.
 * (첫 구현은 몸통이 30~45% 좁고 종아리가 50% 굵어 "빨대 몸통에 통다리"로 보였다.)
 *
 * 비율로 적어 두면 `overallHeight` 로 키를 바꿔도 굵기가 함께 따라오고, 상수만 읽어도
 * 어떤 체형을 노린 것인지 바로 보인다.
 */
export function studioVrmBodyUnit(rig: StudioVrmRig): number {
  return studioVrmHeightScale(rig) * STUDIO_VRM_RIG_NEUTRAL_HEIGHT;
}

/** 몸통 단면 계획 — [높이, 좌우 반지름 비율, 앞뒤 반지름 비율, 초타원 지수]. */
export type StudioVrmTorsoProfile = readonly [y: number, radiusX: number, radiusZ: number, exponent: number];

/**
 * 몸통·상의가 공유하는 높이 앵커.
 *
 * 목 구간은 어깨(사다리꼴근 꼭대기)에서 **위로만** 쌓는다. 예전에는 목 단면을 머리 관절
 * 기준 고정 오프셋(`headY − 0.085h` …)으로 잡았는데, 머리 관절과 어깨 관절의 간격이
 * `0.1088·neckLength − 0.0188·torsoLength` 배(키 기준)라서 목을 짧게 잡으면 그 높이가
 * 어깨 위 단면보다 **아래로** 내려갔다(중립에서도 1.315 < 1.34, 몸통 1.35·목 0.3 에서는
 * 1.358 < 1.466). 로프트 단면이 역행하면 표면이 가슴 쪽으로 되접혀 목 밑동에 뒤집힌 깔때기가
 * 생긴다. 여기서 단조 증가를 구조적으로 보장한다.
 */
export function studioVrmTorsoAnchors(rig: StudioVrmRig) {
  const h = studioVrmHeightScale(rig);
  const hipsY = rig.worldRest.hips[1];
  const shoulderY = rig.worldRest.leftUpperArm[1];
  const headY = rig.worldRest.head[1];
  /** 사다리꼴근 꼭대기 — 몸통 로프트의 마지막 "어깨" 단면. */
  const trapY = shoulderY + 0.03 * h;
  /**
   * 목 단면의 위 끝. 두개골(중심 `headY + 0.088h`, 세로 반경 `0.115h`) 안쪽에 묻히므로
   * 최소 구간을 확보하려고 위로 밀어도 실루엣에는 나타나지 않는다.
   */
  const neckTopY = Math.max(headY + 0.03 * h, trapY + 0.05 * h);
  const neckSpan = neckTopY - trapY;
  return {
    h,
    hipsY,
    shoulderY,
    headY,
    trapY,
    neckTopY,
    /** 목 밑동 — 어깨 단면 바로 위. */
    neckBaseY: trapY + 0.12 * neckSpan,
    neckMidY: trapY + 0.55 * neckSpan,
    crotchY: hipsY - 0.075 * h,
    waistY: hipsY + 0.13 * h,
    chestY: shoulderY - 0.06 * h,
  };
}

/**
 * 몸통 단면의 **모양** 계획 — [좌우 반지름 비율, 앞뒤 반지름 비율, 초타원 지수].
 * 높이는 {@link studioVrmTorsoSectionHeights} 가 준다. 두 배열의 길이는 같아야 한다.
 */
export const STUDIO_VRM_TORSO_SECTION_SHAPES: readonly (readonly [rx: number, rz: number, exponent: number])[] =
  Object.freeze([
    [0.085, 0.068, 2.2],
    [0.094, 0.076, 2.3],
    [0.096, 0.077, 2.3],
    [0.078, 0.066, 2.3],
    [0.09, 0.07, 2.3],
    [0.106, 0.076, 2.4],
    [0.116, 0.073, 2.5],
    [0.098, 0.062, 2.4],
    [0.036, 0.034, 2.1],
    [0.03, 0.03, 2],
    [0.029, 0.029, 2],
  ] as const);

/**
 * 몸통 로프트가 실제로 쓰는 단면 높이(아래 → 위).
 *
 * **반드시 순증가한다.** 역행하면 로프트가 같은 구간을 두 번 지나 표면이 되접히고, 목 밑동에
 * 아래를 보는 깔때기가 생긴다. 체형 파라미터 전 구간에서 이 불변식이 유지되는지 회귀
 * 테스트가 이 배열을 직접 본다.
 */
export function studioVrmTorsoSectionHeights(rig: StudioVrmRig): readonly number[] {
  const { h, hipsY, shoulderY, crotchY, waistY, chestY, trapY, neckBaseY, neckMidY, neckTopY } =
    studioVrmTorsoAnchors(rig);
  return [
    crotchY,
    hipsY - 0.035 * h,
    hipsY + 0.025 * h,
    waistY,
    meshLerp(waistY, chestY, 0.55),
    chestY,
    shoulderY - 0.012 * h,
    trapY,
    neckBaseY,
    neckMidY,
    neckTopY,
  ];
}

/* -------------------------------------------------------------------------- */
/* 다리 단면                                                                    */
/* -------------------------------------------------------------------------- */

/** 다리 단면 하나 — [높이, 좌우 반지름 비율, 앞뒤 반지름 비율, 스킨]. 중심 x 는 그 쪽 고관절이다. */
export type StudioVrmLegStop = readonly [y: number, rx: number, rz: number, skin: MeshSkinBinding];

/**
 * 다리 한쪽의 단면표(고관절 위 → 발목). 반지름은 몸 단위 비율이다. 다리 메시가 이 표로 로프트를 만들고,
 * 다리를 감싸는 옷(치마)과 그 시험이 같은 표로 다리 굵기를 잰다.
 */
export function studioVrmLegStops(rig: StudioVrmRig, side: 1 | -1): readonly StudioVrmLegStop[] {
  const h = studioVrmHeightScale(rig);
  const upper = side > 0 ? "leftUpperLeg" : "rightUpperLeg";
  const lower = side > 0 ? "leftLowerLeg" : "rightLowerLeg";
  const foot = side > 0 ? "leftFoot" : "rightFoot";
  const hipY = rig.worldRest[upper][1];
  const kneeY = rig.worldRest[lower][1];
  const ankleY = rig.worldRest[foot][1];
  return [
    [hipY + 0.05 * h, 0.045, 0.05, studioVrmSkinMix(rig, "hips", upper, 0.35)],
    [hipY - 0.04 * h, 0.043, 0.048, studioVrmSkinMix(rig, "hips", upper, 0.85)],
    [meshLerp(hipY, kneeY, 0.5), 0.036, 0.041, studioVrmSkinOnly(rig, upper)],
    [kneeY + 0.03 * h, 0.026, 0.031, studioVrmSkinMix(rig, upper, lower, 0.35)],
    [kneeY, 0.023, 0.029, studioVrmSkinMix(rig, upper, lower, 0.55)],
    [meshLerp(kneeY, ankleY, 0.32), 0.026, 0.032, studioVrmSkinOnly(rig, lower)],
    [meshLerp(kneeY, ankleY, 0.72), 0.018, 0.023, studioVrmSkinOnly(rig, lower)],
    [ankleY, 0.0145, 0.019, studioVrmSkinMix(rig, lower, foot, 0.4)],
  ];
}
