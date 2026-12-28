import { POSER_FINGER_BONES } from "../../studio-pose-presets";
import { isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { createRestingHand } from "../../vrm/studio-vrm-hand-poses";
import { createStudioVrmPoseEvaluationRig } from "../../vrm/studio-vrm-pose-evaluation-rig";
import { mirrorStudioVrmFingerRotations, mirrorStudioVrmPoseBones } from "../../vrm/studio-vrm-pose-editing";
import { extractStudioVrmFingerRotations, findPoseById, mergeStudioVrmFingerRotationsIntoBones } from "../../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm, stripFingerBones, type FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "../../vrm/studio-vrm-preset-retarget";
import {
  captureCharacterPoseRuntimeV3, characterPoseEulerBones, characterPoseFingerBones, isCharacterPoseBodyBone,
} from "../pose-document/character-pose-runtime-adapter";
import { validateCharacterPoseDocumentV3 } from "../pose-document/character-pose";
import { projectCharacterFingerAuthoringEdits } from "./character-finger-authoring-projection";
import { assertCharacterPoseConstraintAdmission } from "./character-pose-constraint-admission";
import { placeCharacterPoseAtHeight } from "./character-pose-floor";

import type { VRM } from "@pixiv/three-vrm";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

export function createCharacterPoseEvaluationVrm(source: VRM | null | undefined, previous: CharacterPoseDocumentV3): VRM {
  return createStudioVrmPoseEvaluationRig(source, previous.root);
}

type Hand = "left" | "right";

interface PresetHandContext {
  readonly lockedBones?: readonly string[];
  readonly selectedHands?: readonly Hand[];
  readonly cutFingers?: FingerRotationMap;
  readonly currentFingers?: FingerRotationMap;
}

const handOf = (bone: string) => bone.startsWith("left") ? "left" : "right";

/** 포즈가 채운 손은 다음 포즈로 교체하고, 잠시 잠근 동안에는 출처와 모양을 모두 유지한다. */
function choosePresetHands(
  previous: CharacterPoseDocumentV3, source: VRM, locked: ReadonlySet<string>, context: PresetHandContext,
) {
  const saved = characterPoseFingerBones(previous);
  const keep = new Set<Hand>();
  const presetHands: Hand[] = [];
  for (const side of ["left", "right"] as const) {
    const wasPreset = previous.presetHands?.includes(side) ?? false;
    const fingers = POSER_FINGER_BONES.filter(name => name.startsWith(side) && source.humanoid.getNormalizedBoneNode(name));
    if (!fingers.length || context.selectedHands?.includes(side)
      || (!wasPreset && fingers.some(name => saved[name] || context.cutFingers?.[name]))) {
      keep.add(side);
      continue;
    }
    const pinned = locked.has(`${side}Hand`) || fingers.some(name => locked.has(name));
    if (pinned) keep.add(side);
    if (!pinned || wasPreset) presetHands.push(side);
  }
  return { saved, keep, presetHands };
}

/** 원본 VRM은 읽기만 하고 메시 없는 rest 뼈대에서 기존 방향·Euler 실행기를 재사용한다. */
export function resolveCharacterPosePresetDocument(
  source: VRM | null | undefined,
  presetId: string,
  previous: CharacterPoseDocumentV3,
  mirror = false,
  context: PresetHandContext = {},
): CharacterPoseDocumentV3 {
  const preset = findPoseById(presetId);
  if (!preset) throw new Error("포즈 프리셋을 찾을 수 없어요.");
  const isolated = createCharacterPoseEvaluationVrm(source, previous);
  // 방향 목표와 Euler 회전을 함께 뒤집은 뒤 현재 체형의 격리 뼈대에서 한 번만 푼다.
  const turned = retargetStudioVrmPresetPose(source, mirror ? mirrorStudioVrmPoseBones(preset.bones, "all") : preset.bones);
  if (!source) throw new Error("현재 VRM 뼈대에서 포즈를 계산하지 못했어요.");
  const locked = new Set([...(context.lockedBones ?? []),
    ...previous.fixedControllers.filter(controller => controller.lockRotation).map(controller => controller.bone)]);
  const { saved, keep, presetHands } = choosePresetHands(previous, source, locked, context);
  const authored = extractStudioVrmFingerRotations(preset.bones, presetId);
  const fingerEdits = mirror ? mirrorStudioVrmFingerRotations(authored, "all") : authored;
  if (keep.size) {
    const held = projectCharacterFingerAuthoringEdits(source, previous, {
      ...createRestingHand("left"), ...createRestingHand("right"), ...context.cutFingers, ...context.currentFingers,
    });
    for (const name of POSER_FINGER_BONES) {
      if (!keep.has(handOf(name))) continue;
      const rotation = held[name];
      if (rotation) fingerEdits[name] = rotation;
      else delete fingerEdits[name];
    }
  }
  // 손을 몸에 대거나 모을 때 최종 손가락 굽힘으로 접촉 거리를 잰다.
  const body = stripFingerBones(turned);
  if (locked.size) {
    const prior = characterPoseEulerBones(previous);
    for (const name of locked) {
      if (isStudioHumanoidBoneName(name) && isCharacterPoseBodyBone(name) && prior[name]) body[name] = { rotation: prior[name] };
    }
  }
  const bones = fitStudioVrmPresetToBody(source, preset, { bones: body, fingerEdits }, { mirrored: mirror, lockedBones: [...locked] });
  if (!applyPoseToVrm(isolated, mergeStudioVrmFingerRotationsIntoBones(bones, fingerEdits), 0)) {
    throw new Error("현재 VRM 뼈대에서 포즈를 계산하지 못했어요.");
  }
  const captured = captureCharacterPoseRuntimeV3({
    source: isolated, poseId: presetId, generationId: previous.generationId + 1, includeFingers: true,
  });
  // 수동 손은 원고의 정확한 쿼터니언을 보존한다. 연결 컷의 별도 손가락 값은 원고로 복제하지 않는다.
  const resolved = { ...captured.bones };
  for (const name of POSER_FINGER_BONES) {
    if (!keep.has(handOf(name))) continue;
    if (saved[name]) resolved[name] = saved[name];
    else delete resolved[name];
  }
  for (const name of locked) if (previous.bones[name]) resolved[name] = previous.bones[name];
  const candidate = validateCharacterPoseDocumentV3(placeCharacterPoseAtHeight(source, {
    ...captured, bones: resolved, ...(presetHands.length ? { presetHands } : {}),
    fixedControllers: previous.fixedControllers,
    contacts: previous.contacts.filter(contact => contact.mode === "hard-pin" && contact.weight > 0),
    source: "preset", stylization: previous.stylization,
  }, preset.clearanceM ?? 0));
  assertCharacterPoseConstraintAdmission(source, previous, candidate);
  return candidate;
}
