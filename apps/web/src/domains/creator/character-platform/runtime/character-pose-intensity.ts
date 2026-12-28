import { Euler, Quaternion } from "three";

import {
  getStudioHumanoidBoneDescriptor,
  isStudioHumanoidBoneName,
  studioHumanoidBoneAncestors,
} from "../../vrm/humanoid-bones";
import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "../../vrm/studio-vrm-asset-runtime";
import { isStudioVrmBoneInMirrorScope, studioVrmMirroredBoneName } from "../../vrm/studio-vrm-pose-editing";
import { findPoseById } from "../../vrm/studio-vrm-poser-helpers";
import { vrmBonesFaceBack } from "../../vrm/vrm-forward-axis-normalizer";
import { slerpCharacterQuaternion, type CharacterQuaternion } from "../pose/character-pose";
import { raisedHandBones } from "./character-raised-hand";
import { assertCharacterPoseConstraintAdmission } from "./character-pose-constraint-admission";
import { lowestCharacterPoseHeight, placeCharacterPoseAtHeight } from "./character-pose-floor";
import { characterPosePresetHands, resolveCharacterPosePresetDocument, type PresetHandContext } from "./character-pose-preset-document";

import type { CharacterPoseEdit } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { VRM } from "@pixiv/three-vrm";
import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";

type Pose = CharacterPoseDocumentV3;
interface Adjustment {
  readonly original: Pose;
  readonly applied: Pose;
  readonly percent: number;
  readonly locks: string;
}

/** 위치를 고정한 관절은 자신을 움직이는 상위 관절까지 보존한다. */
export function heldCharacterPoseBones(pose: Pose, locks: readonly string[] = []) {
  const held = new Set(locks);
  const holdPosition = (bone: string) => {
    if (isStudioHumanoidBoneName(bone)) {
      for (const parent of studioHumanoidBoneAncestors(bone)) held.add(parent);
    }
  };
  for (const controller of pose.fixedControllers) {
    if (controller.lockRotation) held.add(controller.bone);
    if (controller.lockPosition) holdPosition(controller.bone);
  }
  for (const contact of pose.contacts) {
    if (contact.mode === "hard-pin" && contact.weight > 0) holdPosition(contact.bone);
  }
  for (const effector of pose.effectors) {
    if (!effector.pinned) continue;
    holdPosition(effector.bone);
    if (effector.rotation) held.add(effector.bone);
  }
  return held;
}

function editable(name: string, held: ReadonlySet<string>) {
  if (!isStudioHumanoidBoneName(name) || held.has(name)) return false;
  const { region } = getStudioHumanoidBoneDescriptor(name);
  return region !== "finger" && region !== "hand" && region !== "face";
}

/** 손가락이 한쪽에만 있거나 잠겨 있으면 양손의 조형·선택 정보를 모두 유지한다. */
function mirrorBody(
  base: CharacterDocumentV3, model: VRM, held: ReadonlySet<string>, scope: "arms" | "legs" | "all",
  context: PresetHandContext,
) {
  const source = base.pose.bones;
  const bones = { ...source };
  const fingers = (name: string) => isStudioHumanoidBoneName(name) && getStudioHumanoidBoneDescriptor(name).region === "finger";
  const protectedPair = scope !== "legs" && characterPosePresetHands(model, base.pose, {
    ...context, lockedBones: [...held],
  }).protectHands;
  const mirrorHands = scope === "all" && !protectedPair && ![...held].some(fingers)
    && Object.keys(source).every(name => !fingers(name)
      || (isStudioHumanoidBoneName(name) && model.humanoid.getNormalizedBoneNode(studioVrmMirroredBoneName(name))));
  for (const [name, rotation] of Object.entries(source)) {
    if (!isStudioHumanoidBoneName(name) || !isStudioVrmBoneInMirrorScope(name, scope)) continue;
    if (fingers(name) && !mirrorHands) continue;
    if (protectedPair && (name === "leftHand" || name === "rightHand")) continue;
    const target = studioVrmMirroredBoneName(name);
    if (held.has(name) || held.has(target) || !model.humanoid.getNormalizedBoneNode(target)) continue;
    if (!(target in source)) delete bones[name];
    // X축 대칭은 회전축의 Y·Z 부호만 바꾸므로 Euler 왕복과 반대쪽 관절의 반올림을 피한다.
    bones[target] = [rotation[0], -rotation[1], -rotation[2], rotation[3]];
  }
  const hands = base.recipe.handPose;
  const recipe = mirrorHands ? { ...base.recipe, handPose: {
    ...(hands.right ? { left: hands.right } : {}), ...(hands.left ? { right: hands.left } : {}),
  } } : base.recipe;
  const presetHands = base.pose.presetHands;
  const mirroredHands = mirrorHands && presetHands
    ? (["left", "right"] as const).filter(side => presetHands.includes(side === "left" ? "right" : "left"))
    : presetHands;
  return { bones, recipe, presetHands: mirroredHands };
}

function manualPose(pose: Pose, bones: Pose["bones"]): Pose {
  const generationId = pose.generationId + 1;
  return { ...pose, poseId: `manual:${generationId}`, generationId, source: "manual", bones, solveReceipt: null };
}

interface IntensityCursor {
  last: Adjustment | null;
  movedHand: "left" | "right" | null;
}

/** 실행 취소 이력에 모델·카메라를 붙잡지 않고 포즈와 다시 맞출 손만 둔다. */
function editIntensity(cursor: IntensityCursor, next: Adjustment | null, side: IntensityCursor["movedHand"] = null): CharacterAuthoringSessionEdit {
  const before = cursor.last;
  return {
    apply: () => { cursor.last = next; cursor.movedHand = side; },
    undo: () => { cursor.last = before; cursor.movedHand = side; },
  };
}

function canTurnBody(pose: Pose) {
  return !pose.fixedControllers.some(item => item.lockPosition)
    && !pose.contacts.some(item => item.mode === "hard-pin" && item.weight > 0)
    && !pose.effectors.some(item => item.pinned);
}

/** 드래그마다 직전 프레임을 다시 줄이지 않고 한 원본에서 절대 세기를 계산한다. */
export function createCharacterPoseIntensitySession(model: VRM) {
  const cursor: IntensityCursor = { last: null, movedHand: null };
  const takeMovedHand = () => {
    const hand = cursor.movedHand;
    cursor.movedHand = null;
    return hand;
  };
  return (pose: Pose, lockedBones: readonly string[]) => {
    const { last } = cursor;
    const locks = JSON.stringify(lockedBones);
    // 원고 검증 과정에서 객체가 다시 만들어진다. 포즈나 잠금이 달라졌다면 과거의 원본을 쓰지 않는다.
    const current = last?.locks === locks && JSON.stringify(last.applied) === JSON.stringify(pose) ? last : null;
    const original = current?.original ?? pose;
    const held = heldCharacterPoseBones(original, lockedBones);
    const percent = current?.percent ?? 100;
    const canTurn = canTurnBody(pose);
    const available = Object.keys(original.bones).some(name => editable(name, held));
    const clearance = original.source === "preset" ? findPoseById(original.poseId)?.clearanceM ?? 0 : 0;
    // VRM 0.x는 왼팔이 -X로 뻗어 있어, 팔을 내리는 방향이 반대다.
    const lowerLeft = vrmBonesFaceBack(model) ? 0.63 : -0.63;
    let neutral: Pose | undefined;
    let lowest: number | undefined;

    const scaledBones = (value: number | "a-pose" | "t-pose" | "reset") => {
      const bones: Record<string, CharacterQuaternion> = { ...original.bones };
      // 방향으로 지정된 팔·다리도 원본과 같은 체형의 분리 뼈대에서 푼 뒤 최단 회전으로 잇는다.
      if (typeof value === "number" || value === "reset") {
        // 보간 기준은 자유 자세에서 구한다. 고정 관절은 아래에서 제외하고, 완성한 자세의 접점을 검사한다.
        neutral ??= resolveCharacterPosePresetDocument(model, "default", { ...original, fixedControllers: [], contacts: [] });
      }
      for (const [name, rotation] of Object.entries(original.bones)) {
        if (!editable(name, held)) continue;
        if (typeof value === "number" || value === "reset") {
          const rest = neutral?.bones[name];
          if (rest) bones[name] = value === "reset" ? rest : slerpCharacterQuaternion(rest, rotation, value / 100);
        } else {
          const lower = name === "leftUpperArm" ? lowerLeft : name === "rightUpperArm" ? -lowerLeft : 0;
          bones[name] = new Quaternion().setFromEuler(new Euler(0, 0, value === "a-pose" ? lower : 0)).toArray();
        }
      }
      return bones;
    };

    const adjust = (base: CharacterDocumentV3, value: CharacterPoseEdit, context: PresetHandContext = {}) => {
      if (base.pose !== pose) throw new Error("포즈가 바뀌었어요. 새 자세에서 다시 조절해 주세요.");
      let applied: Pose;
      let recipe = base.recipe;
      let next: Adjustment | null = null;
      if (typeof value === "object") {
        if (!canTurn || !Number.isFinite(value.degrees) || Math.abs(value.degrees) > 180) return base;
        const offset: unknown = model.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY];
        const yaw = value.degrees * Math.PI / 180 + (typeof offset === "number" && Number.isFinite(offset) ? offset : 0);
        const rotation = new Quaternion().setFromEuler(new Euler(0, yaw, 0)).toArray();
        applied = { ...pose, root: { ...pose.root, rotation } };
        if (current) next = { ...current, applied, original: { ...original, root: { ...original.root, rotation } } };
      } else if (value === "mirror-arms" || value === "mirror-legs" || value === "mirror-all") {
        const scope = value === "mirror-arms" ? "arms" : value === "mirror-legs" ? "legs" : "all";
        const mirrored = mirrorBody(base, model, held, scope, context);
        recipe = mirrored.recipe;
        applied = manualPose(mirrored.presetHands ? { ...pose, presetHands: mirrored.presetHands } : pose, mirrored.bones);
      } else {
        if (!available || value === percent) return base;
        if (typeof value === "number" && (!Number.isInteger(value) || value < 0 || value > 100)) {
          throw new Error("포즈 강도는 0~100%로 조절할 수 있어요.");
        }
        applied = value === 100 || (value === "reset" && current)
          ? original : manualPose(pose, scaledBones(value));
        if (applied !== original && canTurn && !held.has("hips")) {
          // 앉은 자세가 펴져도 몸과 바닥 사이는 그대로다. 작가가 직접 띄운 높이는 남고 뛰는 자세의 높이만 함께 준다.
          lowest ??= lowestCharacterPoseHeight(model, original);
          const factor = typeof value === "number" ? value / 100 : 0;
          applied = placeCharacterPoseAtHeight(model, applied, lowest - clearance * (1 - factor));
        }
        if (typeof value === "number" && value !== 100) next = { original, applied, percent: value, locks };
      }
      assertCharacterPoseConstraintAdmission(model, pose, applied);
      return { document: { ...base, recipe, pose: applied }, sessionEdit: editIntensity(cursor, next) };
    };
    const raiseHand = (side: "left" | "right") => {
      const joints = [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`];
      if (joints.some(name => held.has(name)) || held.has(`${side}Shoulder`)) return "locked";
      if (pose.contacts.some(contact => contact.weight > 0 && (contact.kind === "prop" || contact.mode === "support")
        && isStudioHumanoidBoneName(contact.bone) && (joints.includes(contact.bone)
          || studioHumanoidBoneAncestors(contact.bone).some(name => joints.includes(name))))) return "held";
      const bones = raisedHandBones(model, pose, side);
      if (joints.every(name => pose.bones[name] && new Quaternion(...pose.bones[name]).angleTo(new Quaternion(...bones[name])) < 1e-6)) return "unchanged";
      const applied = manualPose(pose, bones);
      assertCharacterPoseConstraintAdmission(model, pose, applied);
      return { pose: applied, sessionEdit: editIntensity(cursor, null, side) };
    };
    return { percent, adjust, available, canTurn, raiseHand, takeMovedHand };
  };
}
