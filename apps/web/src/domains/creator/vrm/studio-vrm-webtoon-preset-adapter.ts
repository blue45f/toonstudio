/**
 * 웹툰 포즈 프리셋 → VRM 휴머노이드 본 어댑터.
 *
 * 데생 인형이 쓰는 정본 포즈(`studio-webtoon-pose-mannequin-overrides.ts`)를 VRM 규약으로 옮기고, 대상 캐릭터의
 * 정면축과 몸에 맞춘다. 적용은 `handleWebtoonPoseSelect`가 기존 프리셋과 같은 명령으로 한다.
 */

import { Vector3 } from "three";

import { convertWebtoonPresetToMannequinPose, resolveWebtoonPresetGroundSpec } from "../scene-3d/studio-webtoon-pose-mannequin-adapter";
import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { putStudioVrmHandsOnBody } from "./studio-vrm-hand-on-body";
import { restStudioVrmHands } from "./studio-vrm-hand-rest";
import { moveStudioVrmLimbEnd } from "./studio-vrm-limb-end";
import { studioVrmPoseFromMannequin } from "./studio-vrm-mannequin-pose";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { STUDIO_VRM_USER_IK_CHAINS } from "./studio-vrm-user-ik";

import type { StudioVrmHandOnBody } from "./studio-vrm-hand-on-body";
import type { StudioVrmHandRest } from "./studio-vrm-hand-rest";
import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioVrmUserIkEffector } from "./studio-vrm-user-ik";
import type { CharacterFullBodyPosePreset } from "../scene-3d/studio-3d-advanced-poses-library";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 띄울 높이는 데생 인형과 함께 쓰며 등신으로 적혀 있다. 키 160cm · 7등신 캐릭터의 한 등신(m)이다. */
const HEAD_UNIT_M = 0.23;
/** 데생 인형의 어깨너비 절반을 팔(어깨~손목) 길이로 나눈 값. */
const MANNEQUIN_HALF_SHOULDER_PER_ARM = 0.338;

/** 손을 몸에 얹는 포즈. `at`은 적힌 각도로는 손이 몸을 뚫고 지나가 새로 놓을 자리이고, `rests`는 살갗에 꼭 맞출 손이다. */
interface HandsOnBody {
  readonly at?: readonly StudioVrmHandOnBody[];
  readonly rests: readonly StudioVrmHandRest[];
}

const HANDS_ON_BODY: Readonly<Record<string, HandsOnBody>> = {
  // 오른손은 가슴에 얹고, 왼손은 세운 무릎을 덮는다.
  "dramatic-knight-oath": {
    at: [{ hand: "leftHand", spot: "knee", wrist: [0.07, 0.9, -0.2] }],
    rests: [{ hand: "rightHand", on: "chest" }, { hand: "leftHand", on: "knee" }],
  },
  // 숙인 머리를 두 손이 받친다.
  "sitting-desk-slump": { rests: [{ hand: "rightHand", on: "head" }, { hand: "leftHand", on: "head" }] },
};

/** 뛰거나 떠 있는 포즈에서 몸의 가장 낮은 곳과 바닥 사이(m). 나머지 포즈는 0이다. */
export function webtoonPresetClearanceM(preset: Pick<CharacterFullBodyPosePreset, "id">): number {
  return (resolveWebtoonPresetGroundSpec(preset).clearanceHeads ?? 0) * HEAD_UNIT_M;
}

/** 프리셋 → VRM PoseBoneMap(rad). `vrm`을 주면 그 캐릭터의 정면축에 맞춘다. 모르는 관절명은 버린다. */
export function convertWebtoonPresetToVrmPoseBones(preset: CharacterFullBodyPosePreset, vrm?: VRM): PoseBoneMap {
  return retargetStudioVrmPresetPose(vrm, studioVrmPoseFromMannequin(convertWebtoonPresetToMannequinPose(preset).joints));
}

/**
 * 어깨가 좁은 캐릭터는 팔을 같은 각도로 접어도 손이 몸 가운데로 더 들어가, 귀에 댄 전화기가 눈을 가린다.
 * 팔 길이에 견준 어깨너비가 인형과 다른 만큼 두 손을 옆으로 옮긴다.
 */
function placeHandsForShoulders(vrm: VRM, bones: PoseBoneMap, lockedBones: readonly string[]): PoseBoneMap {
  const rig = createStudioVrmPoseEvaluationRig(vrm);
  applyPoserVisualState(rig, { bones, yOffset: 0 });
  const at = (bone: VRMHumanBoneName) => rig.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());
  const outward = at("leftUpperArm").sub(at("rightUpperArm"));
  const halfShoulder = outward.length() / 2;
  let placed = bones;
  for (const [side, sign] of [["left", 1], ["right", -1]] as const) {
    const { upper, lower, end } = STUDIO_VRM_USER_IK_CHAINS[`${side}Hand`];
    if ([upper, lower, end].some((bone) => lockedBones.includes(bone))) continue;
    const arm = at(upper).distanceTo(at(lower)) + at(lower).distanceTo(at(end));
    const missing = MANNEQUIN_HALF_SHOULDER_PER_ARM * arm - halfShoulder;
    const target = at(end).addScaledVector(outward, sign * missing / outward.length());
    placed = { ...placed, ...moveStudioVrmLimbEnd(rig, `${side}Hand`, target) };
  }
  return placed;
}

/** 옮긴 포즈를 캐릭터의 몸에 맞춘다. 바닥에 대기로 적힌 발과 손은 함께 바닥에 붙이고, 몸에 얹는 손은 살갗에 맞춘다. 잠근 관절은 그대로 둔다. */
export function fitWebtoonPoseToStudioVrm(
  vrm: VRM,
  preset: Pick<CharacterFullBodyPosePreset, "id">,
  pose: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  const bones = placeHandsForShoulders(vrm, pose.bones, lockedBones);
  const { support, contacts } = resolveWebtoonPresetGroundSpec(preset);
  const ends = contacts?.filter((region): region is StudioVrmUserIkEffector => Object.hasOwn(STUDIO_VRM_USER_IK_CHAINS, region)) ?? [];
  const grounded = contacts ? restStudioVrmBodyOnFloor(vrm, { ...pose, bones }, lockedBones, {
    // 두 무릎만 적힌 자세도 발등은 바닥에 닿는다.
    ends: ends.length > 0 ? ends : undefined,
    standing: support === "standing" || support === "seated",
  }) : bones;
  const onBody = Object.hasOwn(HANDS_ON_BODY, preset.id) ? HANDS_ON_BODY[preset.id] : undefined;
  if (!onBody) return grounded;
  const placed = onBody.at ? putStudioVrmHandsOnBody(vrm, { ...pose, bones: grounded }, onBody.at, lockedBones) : grounded;
  return restStudioVrmHands(vrm, { ...pose, bones: placed }, onBody.rests, lockedBones);
}
