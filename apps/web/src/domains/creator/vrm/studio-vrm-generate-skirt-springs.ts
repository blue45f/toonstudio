/**
 * 생성 VRM 치마의 **스프링과 다리 콜라이더**.
 *
 * 콜라이더는 허벅지마다 캡슐 하나(고관절 → 무릎, 반경 0.045 몸 단위)다. VRoid Studio CC0 출력도 치마는 허벅지
 * 콜라이더만 받는다. 밑단이 무릎 위 0.115 몸 단위에서 멈추므로 정강이 캡슐은 두지 않는다. 캡슐은 줄이지 않는다 —
 * 정지 상태에서 캡슐 안에서 시작하는 마디가 있으면 그 체인에서만 그 다리 그룹을 빼고, 마디 굵기는 정지 여유까지만
 * 쓴다(헤어 콜라이더의 몸 그룹 빼기·굵기 자르기와 같은 규칙). 그래야 가만히 있는 치마가 첫 프레임에 튀지 않는다.
 *
 * 흔들림 값: stiffness 는 마디 길이에 비례(studio-vrm-generate-outfit), gravityPower 0(CC0 Skirt 와 같고 rest 가
 * 곧 평형이라 정지 컷이 바로 가라앉는다), dragForce 0.4(three-vrm 기본값).
 */

import { studioVrmBodyUnit, studioVrmTorsoAnchors } from "./studio-vrm-humanoid-body-frame";
import { meshClamp } from "./studio-vrm-humanoid-mesh-geometry";

import type {
  StudioVrmExportCapsuleCollider,
  StudioVrmExportColliderGroup,
  StudioVrmExportSpring,
  StudioVrmExportSpringBoneConfig,
} from "./studio-vrm-export-vrm-extension";
import type { StudioVrmColliderRadiusFactor } from "./studio-vrm-generate-hair-colliders";
import type { StudioVrmRig, StudioVrmRigBone } from "./studio-vrm-humanoid-rig";
import type { StudioVrmSkirtRig } from "./studio-vrm-generate-skirt-rig";

/** 허벅지 캡슐 반경(몸 단위). 다리 앞뒤 반지름(고관절 아래 0.048, 허벅지 가운데 0.041) 사이다. */
export const STUDIO_VRM_SKIRT_LEG_RADIUS = 0.045;
/** 치마 마디 굵기(몸 단위, 1.6m 에서 2cm). */
export const STUDIO_VRM_SKIRT_HIT_RADIUS = 0.0125;
export const STUDIO_VRM_SKIRT_DRAG = 0.4;

type LegCapsule = {
  readonly name: "LeftLeg" | "RightLeg";
  readonly bone: "leftUpperLeg" | "rightUpperLeg";
  readonly start: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly radius: number;
};

/** 허벅지 캡슐. `factor` 는 구운 둘레의 콜라이더 배율(허벅지 굵기를 따른다, studio-vrm-body-shape-bake). */
function legCapsules(rig: StudioVrmRig, factor?: StudioVrmColliderRadiusFactor): readonly LegCapsule[] {
  const radius = STUDIO_VRM_SKIRT_LEG_RADIUS * studioVrmBodyUnit(rig);
  return (["leftUpperLeg", "rightUpperLeg"] as const).map((bone) => {
    const start = rig.worldRest[bone];
    const end = rig.worldRest[bone === "leftUpperLeg" ? "leftLowerLeg" : "rightLowerLeg"];
    const middle: [number, number, number] = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, (start[2] + end[2]) / 2];
    return { name: bone === "leftUpperLeg" ? "LeftLeg" : "RightLeg", bone, start, end, radius: radius * (factor?.(bone, middle) ?? 1) };
  });
}

/** 점에서 캡슐 겉면까지의 거리(안이면 음수). three-vrm 의 캡슐 판정과 같은 식이다. */
function capsuleGap(point: readonly [number, number, number], capsule: LegCapsule): number {
  const axis = [capsule.end[0] - capsule.start[0], capsule.end[1] - capsule.start[1], capsule.end[2] - capsule.start[2]];
  const rel = [point[0] - capsule.start[0], point[1] - capsule.start[1], point[2] - capsule.start[2]];
  const lengthSq = axis[0]! * axis[0]! + axis[1]! * axis[1]! + axis[2]! * axis[2]!;
  const t = lengthSq === 0 ? 0 : meshClamp((rel[0]! * axis[0]! + rel[1]! * axis[1]! + rel[2]! * axis[2]!) / lengthSq, 0, 1);
  return Math.hypot(rel[0]! - axis[0]! * t, rel[1]! - axis[1]! * t, rel[2]! - axis[2]! * t) - capsule.radius;
}

/**
 * 치마 스프링 설정. 그룹 번호는 이 설정 안에서 0 부터다 — 헤어 설정과 합칠 때 {@link mergeStudioVrmSpringBoneConfigs}
 * 가 민다. `boneNode` 는 리그 본의 glTF 노드 번호, `firstSkirtNode` 는 첫 치마 조인트 노드다.
 */
export function buildStudioVrmSkirtSpringBone(
  skirt: StudioVrmSkirtRig,
  rig: StudioVrmRig,
  firstSkirtNode: number,
  boneNode: (bone: StudioVrmRigBone) => number,
  factor?: StudioVrmColliderRadiusFactor,
): StudioVrmExportSpringBoneConfig {
  const capsules = legCapsules(rig, factor);
  const { h } = studioVrmTorsoAnchors(rig);
  const nominal = STUDIO_VRM_SKIRT_HIT_RADIUS * studioVrmBodyUnit(rig);
  const colliders: StudioVrmExportCapsuleCollider[] = capsules.map((capsule) => ({
    node: boneNode(capsule.bone),
    shape: "capsule",
    offset: [0, 0, 0],
    tail: [capsule.end[0] - capsule.start[0], capsule.end[1] - capsule.start[1], capsule.end[2] - capsule.start[2]],
    radius: capsule.radius,
  }));
  const colliderGroups: StudioVrmExportColliderGroup[] = capsules.map((capsule, index) => ({ name: capsule.name, colliders: [index] }));
  const springs: StudioVrmExportSpring[] = skirt.chains.map((chain) => {
    // 정지 상태에서 캡슐 안에서 시작하는 마디가 있으면 그 다리 그룹은 이 체인이 받지 않는다.
    const received = capsules
      .map((capsule, index) => ({ capsule, index }))
      .filter(({ capsule }) => chain.joints.slice(1).every((joint) => capsuleGap(joint.worldRest, capsule) >= 0));
    // three-vrm 은 마디 i 의 굵기로 마디 i+1 위치를 판정한다. 정지 여유보다 굵으면 첫 프레임에 밀려난다.
    const hitRadiusOf = (index: number): number => {
      const next = chain.joints[index + 1];
      if (!next) return nominal;
      const gap = Math.min(Number.POSITIVE_INFINITY, ...received.map(({ capsule }) => capsuleGap(next.worldRest, capsule)));
      return meshClamp(Math.min(nominal, gap - 0.001 * h), 0, nominal);
    };
    return {
      name: `Skirt_${chain.id}`,
      colliderGroups: received.map(({ index }) => index),
      joints: chain.joints.map((_joint, index) => ({
        node: firstSkirtNode + chain.jointOffset + index,
        hitRadius: hitRadiusOf(index),
        stiffness: skirt.plan.stiffness,
        gravityPower: 0,
        dragForce: STUDIO_VRM_SKIRT_DRAG,
      })),
    };
  });
  return { colliders, colliderGroups, springs };
}

/**
 * 두 스프링 설정을 하나로 합친다. 뒤 설정의 콜라이더·그룹 번호를 앞 설정 뒤로 민다 — 헤어 설정의 [0] 몸통·[1] 두개골
 * 순서와 번호가 그대로 남는다.
 */
export function mergeStudioVrmSpringBoneConfigs(
  first: StudioVrmExportSpringBoneConfig | undefined,
  second: StudioVrmExportSpringBoneConfig | undefined,
): StudioVrmExportSpringBoneConfig | undefined {
  if (!first) return second;
  if (!second) return first;
  const colliderBase = first.colliders?.length ?? 0;
  const groupBase = first.colliderGroups?.length ?? 0;
  return {
    colliders: [...(first.colliders ?? []), ...(second.colliders ?? [])],
    colliderGroups: [
      ...(first.colliderGroups ?? []),
      ...(second.colliderGroups ?? []).map((group) => ({ ...group, colliders: group.colliders.map((index) => index + colliderBase) })),
    ],
    springs: [
      ...(first.springs ?? []),
      ...(second.springs ?? []).map((spring) => ({
        ...spring,
        ...(spring.colliderGroups ? { colliderGroups: spring.colliderGroups.map((index) => index + groupBase) } : {}),
      })),
    ],
  };
}
