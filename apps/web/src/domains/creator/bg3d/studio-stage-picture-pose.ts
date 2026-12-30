import { Euler, Quaternion } from "three";

import { extractStagePictureBodies, type StagePictureBody, type StagePosePicture } from "../reverse-kit/stage-picture-pose";
import type { StudioBg3dJointPoseOverride, StudioBg3dQuaternion } from "./studio-bg3d-scene-document-types";
import { buildStageMotionPose } from "./studio-stage-motion-pose";
import { sketchStageMotion } from "./studio-stage-motion-preview";
import { resolveStageHumanoidJointMap, type StageJointDescriptorLike } from "./studio-stage-pose-presets";

type PoseConfidenceGroupId = keyof StagePictureBody["confidence"]["groups"];
const body = {
  torso: ["hips", "spine", "chest", "upperChest", "neck", "head"],
  leftArm: ["leftShoulder", "leftUpperArm", "leftLowerArm"],
  rightArm: ["rightShoulder", "rightUpperArm", "rightLowerArm"],
  leftLeg: ["leftUpperLeg", "leftLowerLeg", "leftFoot"],
  rightLeg: ["rightUpperLeg", "rightLowerLeg", "rightFoot"],
} satisfies Record<PoseConfidenceGroupId, string[]>;

/** 사진 솔버의 XYZ 회전은 이미 인물 자신의 좌우 기준이다. 손목·손가락과 몸의 이동은 가져오지 않는다. */
export function stagePictureBodyTurns(result: StagePictureBody) {
  const rotations = new Map<string, StudioBg3dQuaternion>();
  for (const [group, joints] of Object.entries(body)) {
    const confidence = result.confidence.groups[group as PoseConfidenceGroupId];
    if (!Number.isFinite(confidence) || confidence < 0.5) continue;
    for (const name of joints) {
      const angles = result.bones[name];
      if (!angles || angles.length !== 3 || !angles.every(Number.isFinite)) continue;
      const rotation = new Quaternion().setFromEuler(new Euler(...angles, "XYZ"));
      rotations.set(name, [rotation.x, rotation.y, rotation.z, rotation.w]);
    }
  }
  return rotations;
}

function movesLegs(joints: readonly StageJointDescriptorLike[], changes: readonly StudioBg3dJointPoseOverride[]) {
  // 원본에 다리가 있어도 상반신 모델에서 발 높이를 초기화하면 안 된다.
  return [...resolveStageHumanoidJointMap(joints)].some(([slot, joint]) =>
    /Leg$|Foot$/u.test(slot) && changes.some(change => change.jointKey === joint.key));
}

export async function readStagePicturePoses(
  picture: StagePosePicture, image: HTMLImageElement, confirmed: boolean, signal: AbortSignal,
) {
  const people = await extractStagePictureBodies(picture, image, confirmed, signal);
  signal.throwIfAborted();
  return people.map(person => ({
    x: person.x,
    y: person.y,
    rotations: stagePictureBodyTurns(person),
    partial: person.confidence.lowConfidenceGroups.length > 0,
    build: buildStageMotionPose,
    sketch: sketchStageMotion,
    movesLegs,
  }));
}
