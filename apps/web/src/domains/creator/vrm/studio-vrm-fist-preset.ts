import { SkinnedMesh } from "three";

import { isStudioHumanoidBoneName } from "../studio-humanoid-bones";
import { resolveStudioVrmAdaptiveFaceSourceGeometry } from "./studio-vrm-adaptive-face-deformer";
import { studioVrmFistRig } from "./studio-vrm-fist-rig";
import { refineStudioVrmHandPose15Dof } from "./studio-vrm-hair-hand-equip-refiner";
import { createStudioVrmHandPose, type StudioVrmHandSide } from "./studio-vrm-hand-poses";

import type { VRM } from "@pixiv/three-vrm";
import type { FingerRotationMap, Vec3 } from "./studio-vrm-poser-utils";

// 스키닝한 양손에서 엄지는 굽힌 검지 끝마디와 중지 중간마디의 바깥을 지난다.
// 손바닥 길이에 비해 폭이 넓은 모찌는 검지를 더 접고 엄지가 중지 쪽으로 더 가야 한다.
const FIST = {
  regular: { thumb: [[28, 5, 34], [16, 55, 27], [0, 14, 0]], index: [57, 94, 66] },
  chibi: { thumb: [[28, 15, 32], [18, 55, 35], [0, 14, 0]], index: [52, 102, 66] },
} as const;

/** 선택한 쪽의 기본 주먹 15마디가 모두 있을 때만 그 손의 저작 각도를 돌려준다. */
export function resolveStudioVrmFistPreset(
  source: VRM, side: StudioVrmHandSide, authored: FingerRotationMap,
): FingerRotationMap | undefined {
  if (!authored[`${side}ThumbMetacarpal`]) return undefined;
  const body = source.scene.getObjectByName("TS_Body");
  if (!(body instanceof SkinnedMesh)) return undefined;
  const kind = studioVrmFistRig(resolveStudioVrmAdaptiveFaceSourceGeometry(body.geometry));
  if (!kind) return undefined;
  const hand = createStudioVrmHandPose(side, "fist");
  for (const [name, expected] of Object.entries(hand)) {
    if (!isStudioHumanoidBoneName(name) || !source.humanoid.getNormalizedBoneNode(name)) return undefined;
    const actual = authored[name];
    if (!actual || actual.length !== 3 || expected.some((angle, axis) => angle !== actual[axis])) return undefined;
  }

  // 오른손 저작 각도다. 모델별 엄지 내전·굽힘 극성은 applyFingerRotations에서만 처리한다.
  const radians = Math.PI / 180;
  const signed = side === "left" ? -radians : radians;
  const mirror = ([x, y, z]: Vec3) => [x * radians, y * signed, z * signed] as const;
  const { thumb, index } = FIST[kind];
  const fitted = refineStudioVrmHandPose15Dof(side, {
    [`${side}ThumbMetacarpal`]: mirror(thumb[0]),
    [`${side}ThumbProximal`]: mirror(thumb[1]),
    [`${side}ThumbDistal`]: mirror(thumb[2]),
    [`${side}IndexProximal`]: mirror([0, 0, index[0]]),
    [`${side}IndexIntermediate`]: mirror([0, 0, index[1]]),
    [`${side}IndexDistal`]: mirror([0, 0, index[2]]),
  }, { strengthenThumbCmc: false });
  return { ...hand, ...fitted };
}
