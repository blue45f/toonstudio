import * as THREE from "three";

import { STUDIO_HUMANOID_BONE_NAMES } from "./humanoid-bones";
import {
  LIMB_BONE_ORDER,
  aimBoneToWorldDirection,
  normalizeDirection,
  solveStudioVrmFacingFront,
} from "./studio-vrm-limb-aim";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";
import { canAutoOrientStudioVrmWrist } from "./studio-vrm-pose-bake";
import {
  EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
  normalizeStudioVrmPoseTranslations,
} from "./studio-vrm-pose-translations";
import {
  FINGER_ROTATION_BONE_ORDER,
  FINGER_ROTATION_BONE_SET,
  applyEulerRotation,
  applyFingerRotations,
  measurePalmNormalFromBones,
  type FingerRotationMap,
} from "./poser-utils/finger-controls";
import {
  applyBodyScale,
  stripFingerBones,
  type BodyScale,
} from "./poser-utils/full-state-serialization";

import type { StudioVrmPoseTranslations } from "./studio-vrm-scene-document";
import type { PoseBone, PoseBoneMap, Vec3 } from "./studio-vrm-pose-preset";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export type { DirectionTarget, PoseBone, PoseBoneMap, PosePreset, SideAwareDirection, Vec3 } from "./studio-vrm-pose-preset";
export { d, POSE_PRESETS } from "./poser-utils/pose-presets";
export {
  STUDIO_VRM_MANNEQUIN_COLOR_HEX,
  isVrmMannequinPaintColor,
  isVrmNearBlackLitColor,
  classifyVrmCustomColorPart,
  classifyVrmCustomColorPartForMaterial,
  scrubVrmMannequinColorCaches,
  repairVrmTexturedNearBlackLitFactors,
  applyVrmCustomColors,
  type VrmMaterialFx,
  DEFAULT_VRM_MATERIAL_FX,
  hasVrmMToonMaterial,
  applyVrmMaterialFx,
} from "./poser-utils/custom-colors-and-materials";
export {
  estimateVrmPalmNormal,
  type FingerRotationMap,
  type FingerAxes,
  resolveFingerAxes,
  STUDIO_VRM_FINGER_CURL_POLARITY_MARGIN,
  STUDIO_VRM_FINGER_ADDUCT_POLARITY_MARGIN,
  invalidateVrmFingerCurlPolarityCache,
  applyFingerRotations,
  type VrmGripContactTarget,
  refineVrmGripFingerWrap,
} from "./poser-utils/finger-controls";
export {
  type BodyScale,
  applyBodyScale,
  type LightingParams,
  computeLightingUniforms,
  type EnvVariant,
  type FullVrmState,
  type FullVrmStateInput,
  normalizeVrmBodyRotation,
  normalizeFullVrmModelId,
  canRestoreFullVrmHistoryState,
  serializeFullVrmState,
  deserializeFullVrmState,
  applyFullState,
  stripFingerBones,
  planFullStateRestore,
  buildVrmPoseDataUrlMetadata,
  buildFullVrmStateFromSharedDataUrl,
  readStudioVrmSharedPoseForPlayback,
  createFullStateLoadHandlers,
} from "./poser-utils/full-state-serialization";

/**
 * Runtime pose application is deliberately derived from the same semantic allowlist used by the
 * portable pose-material boundary. Arbitrary object keys can therefore never address scene nodes,
 * while optional VRM bones (eyes, jaw, upper chest and toes included) are no longer dropped.
 */
export const STUDIO_VRM_APPLIED_HUMANOID_BONES = STUDIO_HUMANOID_BONE_NAMES;
const LIMB_BONE_SET = new Set<VRMHumanBoneName>(LIMB_BONE_ORDER);
const POST_DIRECTION_ROTATION_BONE_SET = new Set<VRMHumanBoneName>([
  "leftHand", "rightHand", "leftFoot", "leftToes", "rightFoot", "rightToes",
  ...FINGER_ROTATION_BONE_ORDER,
]);
const PRE_DIRECTION_ROTATION_BONE_ORDER = STUDIO_VRM_APPLIED_HUMANOID_BONES.filter(
  (boneName) =>
    !LIMB_BONE_SET.has(boneName) && !POST_DIRECTION_ROTATION_BONE_SET.has(boneName)
);
const POST_DIRECTION_ROTATION_BONE_ORDER = STUDIO_VRM_APPLIED_HUMANOID_BONES.filter(
  (boneName) => POST_DIRECTION_ROTATION_BONE_SET.has(boneName)
);
export const ZERO_ROTATION: Vec3 = [0, 0, 0];

export function getPoseBoneRotation(poseBone: PoseBone | undefined) {
  return poseBone?.rotation ?? ZERO_ROTATION;
}

const _poserScratch = STUDIO_VRM_MATH_SCRATCH_LANES.poserUtils;

/**
 * Limb aiming uses setFromUnitVectors, which leaves an uncontrolled twist around the bone axis.
 * Most bundled VRoids then show palms facing outward or camera-back after natural idle aims.
 * Lumi happened to residual-twist into a readable pose; others did not.
 *
 * For relaxed / hanging arms, twist each hand so the palm faces:
 *   medial (toward midline) + slightly down + slightly character-forward (+Z).
 * Raised arms (wave, fist) are skipped so expressive poses stay intact.
 *
 * Returns how many hands were corrected.
 */
export function correctVrmHangingHandPalmTwist(vrm: VRM, bones?: PoseBoneMap): number {
  const humanoid = vrm.humanoid;
  if (!humanoid) return 0;

  const corrected = solveStudioVrmFacingFront(vrm.scene, () => (["left", "right"] as const).filter((side) => (
    canAutoOrientStudioVrmWrist(bones, side) && orientRelaxedHandPalm(humanoid, side)
  )).length);
  if (corrected > 0) {
    // 트위스트는 normalized 손 본 quaternion을 직접 쓰므로 raw 스키튼에 즉시 동기화한다.
    // 이후 vrm.update()가 없는 경로(테스트·bg3d·저장 직전 스냅샷)에서도 결과가 보이게 한다.
    humanoid.update();
    vrm.scene.updateMatrixWorld(true);
  }
  return corrected;
}

/** Max forearm twist per pass (larger snaps read as a spun wrist). */
export const STUDIO_VRM_HANGING_PALM_TWIST_MAX_RAD = THREE.MathUtils.degToRad(34);
/** Fraction of remaining twist error applied each pass. */
export const STUDIO_VRM_HANGING_PALM_TWIST_BLEND = 0.62;
/** Max extra pitch used only to kill obvious palm-up residuals. */
export const STUDIO_VRM_HANGING_PALM_PITCH_MAX_RAD = THREE.MathUtils.degToRad(10);
/**
 * If palm already faces this far toward the body midline, skip forearm twist.
 * Natural idle with side-aware winding is often already ≥0.75 — twisting then
 * looks like the wrist was wrenched the wrong way.
 */
export const STUDIO_VRM_HANGING_PALM_ALREADY_MEDIAL = 0.34;

/** 척추에서 4 cm 이내라면 손의 좌우를 따른다. 경계에서는 두 위치를 뺄 때의 반올림 오차를 허용한다. */
function relaxedHandSide(side: "left" | "right", offset: number): number {
  return Math.abs(offset) > 0.04 + 1e-9 ? Math.sign(offset) : side === "left" ? 1 : -1;
}

/**
 * Desired palm normal for a relaxed hand on a standing character facing +Z.
 * Pure "toward hips" pulls palms camera-back when hands sit in front of the torso.
 * Keep the target mild so the wrist only needs a small twist from limb-aim residual.
 */
export function desiredRelaxedPalmNormal(
  side: "left" | "right",
  handWorldPos: THREE.Vector3,
  spineWorldPos: THREE.Vector3,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const sideSign = relaxedHandSide(side, handWorldPos.x - spineWorldPos.x);

  // Soft pull toward the torso (spine/chest) without letting a forward hand force -Z palms.
  out.subVectors(spineWorldPos, handWorldPos);
  if (normalizeDirection(out)) {
    out.x *= 0.4;
    out.y = Math.min(0, out.y) * 0.4;
    out.z = Math.max(0, out.z) * 0.12;
  } else {
    out.set(0, 0, 0);
  }

  // Mild down + mild forward — extreme targets force 100°+ twists that look like spun wrists.
  out.x += -sideSign * 0.72;
  out.y -= 0.38;
  out.z += 0.32;
  if (!normalizeDirection(out)) {
    return out.set(-sideSign, -0.38, 0.32).normalize();
  }
  return out;
}

function applyWorldTwistToHand(
  hand: THREE.Object3D,
  worldAxis: THREE.Vector3,
  angle: number,
): void {
  if (!hand.parent || !Number.isFinite(angle) || Math.abs(angle) < THREE.MathUtils.degToRad(1)) {
    return;
  }
  const parentInverseWorldQ = _poserScratch.quat[0]!;
  hand.parent.getWorldQuaternion(parentInverseWorldQ).invert();
  const handWorldQ = _poserScratch.quat[1]!;
  hand.getWorldQuaternion(handWorldQ);
  const twist = _poserScratch.quat[2]!.setFromAxisAngle(worldAxis, angle);
  hand.quaternion.copy(twist).multiply(handWorldQ).premultiply(parentInverseWorldQ);
  hand.updateMatrixWorld(true);
}

function orientRelaxedHandPalm(
  humanoid: NonNullable<VRM["humanoid"]>,
  side: "left" | "right",
): boolean {
  const hand = humanoid.getNormalizedBoneNode(`${side}Hand`);
  const lowerArm = humanoid.getNormalizedBoneNode(`${side}LowerArm`);
  const middle = humanoid.getNormalizedBoneNode(`${side}MiddleProximal`);
  const thumb =
    humanoid.getNormalizedBoneNode(`${side}ThumbProximal`)
    ?? humanoid.getNormalizedBoneNode(`${side}ThumbMetacarpal`);
  const spine =
    humanoid.getNormalizedBoneNode("chest")
    ?? humanoid.getNormalizedBoneNode("spine")
    ?? humanoid.getNormalizedBoneNode("hips");
  if (!hand || !lowerArm || !middle || !spine || !hand.parent) return false;

  const handPos = _poserScratch.vec3[0]!;
  const lowerPos = _poserScratch.vec3[1]!;
  hand.getWorldPosition(handPos);
  lowerArm.getWorldPosition(lowerPos);

  // Twist axis = forearm (lower arm → hand).
  const forearmAxis = _poserScratch.vec3[2]!.copy(handPos).sub(lowerPos);
  if (!normalizeDirection(forearmAxis) || forearmAxis.y > -0.15) return false;

  const palm = measurePalmNormalFromBones(hand, middle, thumb, side, _poserScratch.vec3[3]!);
  if (!palm) return false;

  hand.getWorldPosition(handPos);
  const spinePos = _poserScratch.vec3[1]!;
  spine.getWorldPosition(spinePos);
  const desired = desiredRelaxedPalmNormal(side, handPos, spinePos, _poserScratch.vec3[4]!);

  // 이미 몸 안쪽을 향하는 손은 더 비틀지 않는다.
  const medialSign = relaxedHandSide(side, handPos.x - spinePos.x);
  const medialScore = -medialSign * palm.x;
  let changed = false;

  if (medialScore < STUDIO_VRM_HANGING_PALM_ALREADY_MEDIAL || palm.z < -0.42) {
    // Pass 1 — small partial forearm twist only when clearly non-medial.
    const palmProj = _poserScratch.vec3[0]!.copy(palm).addScaledVector(forearmAxis, -palm.dot(forearmAxis));
    const desiredProj = _poserScratch.vec3[1]!.copy(desired).addScaledVector(forearmAxis, -desired.dot(forearmAxis));
    if (normalizeDirection(palmProj) && normalizeDirection(desiredProj)) {
      const cos = palmProj.dot(desiredProj);
      const sin = forearmAxis.dot(palmProj.cross(desiredProj));
      let angle = Math.atan2(sin, cos);
      if (Number.isFinite(angle)) {
        angle = THREE.MathUtils.clamp(
          angle * STUDIO_VRM_HANGING_PALM_TWIST_BLEND,
          -STUDIO_VRM_HANGING_PALM_TWIST_MAX_RAD,
          STUDIO_VRM_HANGING_PALM_TWIST_MAX_RAD,
        );
        if (Math.abs(angle) >= THREE.MathUtils.degToRad(1.5)) {
          applyWorldTwistToHand(hand, forearmAxis, angle);
          changed = true;
        }
      }
    }
  }

  // Pass 2 — only kill obvious palm-up (never chase deep thigh targets).
  const palmAfter = measurePalmNormalFromBones(hand, middle, thumb, side, _poserScratch.vec3[3]!);
  if (!palmAfter) return changed;
  if (palmAfter.y > 0.18) {
    // cross(forearmAxis, [0, -1, 0]) = (forearmAxis.z, 0, -forearmAxis.x)
    const pitchAxis = _poserScratch.vec3[2]!.set(forearmAxis.z, 0, -forearmAxis.x);
    if (normalizeDirection(pitchAxis)) {
      const magnitude = THREE.MathUtils.clamp(
        (palmAfter.y - 0.08) * 0.85,
        THREE.MathUtils.degToRad(2),
        STUDIO_VRM_HANGING_PALM_PITCH_MAX_RAD,
      );
      const parentInverseWorldQ = _poserScratch.quat[0]!;
      hand.parent!.getWorldQuaternion(parentInverseWorldQ).invert();
      const baseLocal = _poserScratch.quat[3]!.copy(hand.quaternion);
      const handWorldQ = _poserScratch.quat[1]!;
      hand.getWorldQuaternion(handWorldQ);
      const baseMedial = -medialSign * palmAfter.x;
      let bestAngle = 0;
      let bestY = palmAfter.y;
      for (const sign of [1, -1] as const) {
        const trial = magnitude * sign;
        const twist = _poserScratch.quat[2]!.setFromAxisAngle(pitchAxis, trial);
        hand.quaternion.copy(twist).multiply(handWorldQ).premultiply(parentInverseWorldQ);
        hand.updateMatrixWorld(true);
        const trialPalm = measurePalmNormalFromBones(hand, middle, thumb, side, _poserScratch.vec3[4]!);
        const trialY = trialPalm?.y ?? Number.POSITIVE_INFINITY;
        const trialMedial = trialPalm ? -medialSign * trialPalm.x : -1;
        if (trialY < bestY - 0.02 && trialMedial > baseMedial - 0.12) {
          bestY = trialY;
          bestAngle = trial;
        }
        hand.quaternion.copy(baseLocal);
        hand.updateMatrixWorld(true);
      }
      if (bestAngle !== 0 && bestY < palmAfter.y - 0.02) {
        applyWorldTwistToHand(hand, pitchAxis, bestAngle);
        changed = true;
      }
    }
  }

  return changed;
}

const translatedBoneBasePositions = new WeakMap<THREE.Object3D, THREE.Vector3>();

function restoreTranslatedBoneBase(node: THREE.Object3D | null): void {
  if (!node) return;
  const existing = translatedBoneBasePositions.get(node);
  if (existing) {
    node.position.copy(existing);
    return;
  }
  translatedBoneBasePositions.set(node, node.position.clone());
}

function sceneLocalTranslationToBoneLocal(
  scene: THREE.Object3D,
  node: THREE.Object3D,
  translation: Vec3,
): THREE.Vector3 | null {
  const parent = node.parent;
  if (!parent) return null;
  scene.updateMatrixWorld(true);
  parent.updateMatrixWorld(true);
  const sceneOriginWorld = _poserScratch.vec3[0]!.set(0, 0, 0).applyMatrix4(scene.matrixWorld);
  const worldDelta = _poserScratch.vec3[1]!.set(...translation).applyMatrix4(scene.matrixWorld).sub(sceneOriginWorld);
  const parentInverse = _poserScratch.mat4[0]!.copy(parent.matrixWorld).invert();
  const parentOrigin = _poserScratch.vec3[0]!.set(0, 0, 0).applyMatrix4(parentInverse);
  const result = _poserScratch.vec3[2]!.copy(worldDelta).applyMatrix4(parentInverse).sub(parentOrigin);
  return [result.x, result.y, result.z].every(Number.isFinite) ? result : null;
}

function applyPoseTranslations(
  vrm: VRM,
  translations: StudioVrmPoseTranslations,
): boolean {
  const humanoid = vrm.humanoid;
  if (!humanoid) return false;
  const hips = humanoid.getNormalizedBoneNode("hips");
  const spine = humanoid.getNormalizedBoneNode("spine");
  const hasHipsTranslation = translations.hips.some((coordinate) => coordinate !== 0);
  const hasSpineTranslation = translations.spine.some((coordinate) => coordinate !== 0);
  if (hasHipsTranslation) {
    if (!hips) return false;
    const hipsLocal = sceneLocalTranslationToBoneLocal(vrm.scene, hips, translations.hips);
    if (!hipsLocal) return false;
    hips.position.add(hipsLocal);
    vrm.scene.updateMatrixWorld(true);
  }
  if (hasSpineTranslation) {
    if (!spine) return false;
    const spineLocal = sceneLocalTranslationToBoneLocal(vrm.scene, spine, translations.spine);
    if (!spineLocal) return false;
    spine.position.add(spineLocal);
    vrm.scene.updateMatrixWorld(true);
  }
  return true;
}

/** 앞을 보고 선 캐릭터에 관절 회전, 팔다리 방향, 손끝 회전, 손가락을 차례로 입힌다. */
function applyPoseJoints(vrm: VRM, humanoid: VRM["humanoid"], bones: PoseBoneMap) {
  PRE_DIRECTION_ROTATION_BONE_ORDER.forEach((boneName) => {
    const rotation = bones[boneName]?.rotation;
    if (rotation) {
      applyEulerRotation(humanoid, boneName, rotation);
    }
  });
  vrm.scene.updateMatrixWorld(true);

  LIMB_BONE_ORDER.forEach((boneName) => {
    const poseBone = bones[boneName];
    if (!poseBone) return;

    if (poseBone.direction) {
      aimBoneToWorldDirection(humanoid, boneName, poseBone.direction);
      return;
    }

    if (poseBone.rotation) {
      applyEulerRotation(humanoid, boneName, poseBone.rotation);
    }
  });

  POST_DIRECTION_ROTATION_BONE_ORDER.forEach((boneName) => {
    // Finger curls always go through applyFingerRotations so model-axis polarity can be fixed.
    if (FINGER_ROTATION_BONE_SET.has(boneName)) return;
    const rotation = bones[boneName]?.rotation;
    if (rotation) {
      applyEulerRotation(humanoid, boneName, rotation);
    }
  });

  // Optional finger eulers carried in the pose map (natural idle, extras) — polarity-aware.
  const fingerEdits: Partial<Record<VRMHumanBoneName, Vec3>> = {};
  for (const boneName of FINGER_ROTATION_BONE_ORDER) {
    const rotation = bones[boneName]?.rotation;
    if (rotation) fingerEdits[boneName] = rotation;
  }
  if (Object.keys(fingerEdits).length > 0) {
    applyFingerRotations(vrm, fingerEdits);
  }
}

export function applyPoseToVrm(
  vrm: VRM,
  bones: PoseBoneMap,
  yOffset: number,
  rawTranslations: StudioVrmPoseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
  options: { readonly skipPalmCorrect?: boolean } = {},
) {
  const humanoid = vrm.humanoid;
  if (!humanoid) return false;
  const translations = normalizeStudioVrmPoseTranslations(rawTranslations);
  if (!translations) return false;

  humanoid.resetNormalizedPose();
  const hips = humanoid.getNormalizedBoneNode("hips");
  const spine = humanoid.getNormalizedBoneNode("spine");
  restoreTranslatedBoneBase(hips);
  restoreTranslatedBoneBase(spine);
  vrm.scene.position.set(translations.root[0], yOffset, translations.root[2]);
  solveStudioVrmFacingFront(vrm.scene, () => { applyPoseJoints(vrm, humanoid, bones); });

  // One hanging-palm pass after limbs + hand euler + fingers (unless caller defers).
  // Stacking this with a second call after applyPoserVisualState fingers spun wrists.
  if (!options.skipPalmCorrect) {
    correctVrmHangingHandPalmTwist(vrm, bones);
  }

  humanoid.update();
  if (!applyPoseTranslations(vrm, translations)) return false;
  humanoid.update();
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  return true;
}

export function applyExpressionWeightsToVrm(vrm: VRM, weights: Record<string, number>) {
  const expressionManager = vrm.expressionManager;
  if (!expressionManager) return false;

  expressionManager.resetValues();

  Object.entries(weights).forEach(([name, weight]) => {
    if (expressionManager.getExpression(name)) {
      expressionManager.setValue(name, weight);
    }
  });

  expressionManager.update();
  vrm.update(0);
  return true;
}

export function applyPoserVisualState(
  vrm: VRM,
  state: {
    bones: PoseBoneMap;
    yOffset?: number;
    poseTranslations?: StudioVrmPoseTranslations;
    fingerEdits?: FingerRotationMap;
    bodyScale?: BodyScale;
  }
) {
  const {
    bones,
    yOffset = 0,
    poseTranslations = EMPTY_STUDIO_VRM_POSE_TRANSLATIONS,
    fingerEdits = {},
    bodyScale,
  } = state;
  // Defer palm correct until after finger polarity so we only twist wrists once.
  applyPoseToVrm(vrm, stripFingerBones(bones), yOffset, poseTranslations, {
    skipPalmCorrect: true,
  });
  if (Object.keys(fingerEdits).length) {
    applyFingerRotations(vrm, fingerEdits);
  }
  correctVrmHangingHandPalmTwist(vrm, bones);
  if (bodyScale) {
    applyBodyScale(vrm, bodyScale);
  }
}
