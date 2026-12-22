import { restStudioVrmBodyOnFloor } from "../../vrm/studio-vrm-body-on-floor";
import { createStudioVrmPoseEvaluationRig } from "../../vrm/studio-vrm-pose-evaluation-rig";
import { mirrorStudioVrmPoseBones } from "../../vrm/studio-vrm-pose-editing";
import { findPoseById } from "../../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm } from "../../vrm/studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "../../vrm/studio-vrm-preset-retarget";
import { captureCharacterPoseRuntimeV3, characterPoseFingerBones } from "../pose-document/character-pose-runtime-adapter";
import { validateCharacterPoseDocumentV3 } from "../pose-document/character-pose";
import { placeCharacterPoseAtHeight } from "./character-pose-floor";

import type { VRM } from "@pixiv/three-vrm";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

export function createCharacterPoseEvaluationVrm(source: VRM | null | undefined, previous: CharacterPoseDocumentV3): VRM {
  return createStudioVrmPoseEvaluationRig(source, previous.root);
}

/** 원본 VRM은 읽기만 하고 메시 없는 rest 뼈대에서 기존 방향·Euler 실행기를 재사용한다. */
export function resolveCharacterPosePresetDocument(
  source: VRM | null | undefined,
  presetId: string,
  previous: CharacterPoseDocumentV3,
  mirror = false,
): CharacterPoseDocumentV3 {
  const preset = findPoseById(presetId);
  if (!preset) throw new Error("포즈 프리셋을 찾을 수 없어요.");
  const isolated = createCharacterPoseEvaluationVrm(source, previous);
  // 방향 목표와 Euler 회전을 함께 뒤집은 뒤 현재 체형의 격리 뼈대에서 한 번만 푼다.
  const turned = retargetStudioVrmPresetPose(source, mirror ? mirrorStudioVrmPoseBones(preset.bones, "all") : preset.bones);
  const bones = preset.bodyOnFloor ? restStudioVrmBodyOnFloor(source, { bones: turned }) : turned;
  if (!source || !applyPoseToVrm(isolated, bones, 0)) {
    throw new Error("현재 VRM 뼈대에서 포즈를 계산하지 못했어요.");
  }
  const captured = captureCharacterPoseRuntimeV3({
    source: isolated, poseId: presetId, generationId: previous.generationId + 1,
  });
  return validateCharacterPoseDocumentV3(placeCharacterPoseAtHeight(source, {
    ...captured, bones: { ...characterPoseFingerBones(previous), ...captured.bones },
    source: "preset", stylization: previous.stylization,
  }, preset.clearanceM ?? 0));
}
