import { restStudioVrmBodyOnFloor } from "../../src/domains/creator/vrm/studio-vrm-body-on-floor";
import { studioVrmPoseHeightOnFloor } from "../../src/domains/creator/vrm/studio-vrm-pose-floor";
import { retargetStudioVrmPresetPose } from "../../src/domains/creator/vrm/studio-vrm-preset-retarget";

import type { PoseBoneMap, PosePreset } from "../../src/domains/creator/vrm/studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

/** 실제 캐릭터 기준으로 자세와 높이를 구해 촬영 검증도 편집기와 같은 바닥 규칙을 쓴다. */
export function prepareStudioVrmHarnessPreset(
  vrm: VRM,
  preset: Pick<PosePreset, "bones" | "bodyOnFloor" | "clearanceM">,
  sourceBones: PoseBoneMap = preset.bones,
): { bones: PoseBoneMap; yOffset: number } {
  let bones = retargetStudioVrmPresetPose(vrm, sourceBones);
  if (preset.bodyOnFloor) bones = restStudioVrmBodyOnFloor(vrm, { bones });
  return { bones, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }, { clearanceM: preset.clearanceM }) };
}
