import { lowestStudioVrmBodyHeightInPose } from "../../vrm/studio-vrm-body-surface";
import { createStudioVrmPoseEvaluationRig } from "../../vrm/studio-vrm-pose-evaluation-rig";
import { applyCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";

import type { VRM } from "@pixiv/three-vrm";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

/** 원고 자세를 취한 몸에서 가장 낮은 곳의 높이(m). 메시가 없는 뼈대는 캐릭터가 선 높이로 본다. */
export function lowestCharacterPoseHeight(source: VRM, pose: CharacterPoseDocumentV3): number {
  const isolated = createStudioVrmPoseEvaluationRig(source, pose.root);
  applyCharacterPoseRuntimeV3(isolated, pose);
  return lowestStudioVrmBodyHeightInPose(source, isolated) ?? pose.root.position[1];
}

/** 몸의 가장 낮은 곳이 `height`(m)에 오도록 자세를 통째로 올리거나 내린다. */
export function placeCharacterPoseAtHeight(source: VRM, pose: CharacterPoseDocumentV3, height: number): CharacterPoseDocumentV3 {
  const [x, y, z] = pose.root.position;
  return { ...pose, root: { ...pose.root, position: [x, y + height - lowestCharacterPoseHeight(source, pose), z] } };
}
