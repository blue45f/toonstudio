import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "../../src/domains/creator/vrm/studio-vrm-asset-runtime";
import { studioVrmPoseHeightOnFloor } from "../../src/domains/creator/vrm/studio-vrm-pose-floor";
import { mergeStudioVrmFingerRotationsIntoBones, resolveStudioVrmPresetFingers } from "../../src/domains/creator/vrm/studio-vrm-poser-helpers";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "../../src/domains/creator/vrm/studio-vrm-preset-retarget";

import type { PoseBoneMap, PosePreset } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 실제 캐릭터 기준으로 자세와 높이를 구해, 촬영 검증도 편집기에서 고를 때와 같이 손을 몸에 대고 바닥에 놓는다. */
export function prepareStudioVrmHarnessPreset(
  vrm: VRM,
  preset: Pick<PosePreset, "bones" | "bodyOnFloor" | "handsTogether" | "handsOnBody" | "handsInLap" | "handsRest" | "handStyles" | "clearanceM">,
  sourceBones: PoseBoneMap = preset.bones,
): { bones: PoseBoneMap; yOffset: number } {
  // 앱은 캐릭터를 불러올 때 정면을 적어 둔다. 도구는 몸을 돌리지 않으므로 지금 방향이 정면이다. 적지 않으면 반 바퀴 돌려 세운
  // VRM 0.x를 뒤로 돌려 둔 몸으로 보아 팔다리를 거꾸로 꺾는다.
  vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY] ??= vrm.scene.rotation.y;
  // 촬영 도구에 직접 준 관절과 손동작은 그대로 두고 포즈 카드에만 편집기와 같은 손을 적용한다.
  const pose = sourceBones === preset.bones && preset.handStyles
    ? mergeStudioVrmFingerRotationsIntoBones(sourceBones, resolveStudioVrmPresetFingers(vrm, preset)) : sourceBones;
  const bones = fitStudioVrmPresetToBody(vrm, preset, { bones: retargetStudioVrmPresetPose(vrm, pose) });
  return { bones, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }, { clearanceM: preset.clearanceM }) };
}
