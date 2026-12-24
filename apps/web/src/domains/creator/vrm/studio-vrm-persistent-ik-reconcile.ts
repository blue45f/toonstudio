import * as THREE from "three";

import { parseAvatarForgeState } from "./studio-vrm-avatar-forge";
import {
  cloneStudioVrmIkConstraints,
  studioVrmSceneLocalPointToWorld,
} from "./studio-vrm-ik-constraints";
import { buildStudioVrmPersistentIkSignature } from "./studio-vrm-persistent-ik-signature";
import { cloneStudioVrmPoseTranslations } from "./studio-vrm-pose-translations";
import {
  stripFingerBones,
  type BodyScale,
  type FingerRotationMap,
  type FullVrmState,
  type PoseBoneMap,
} from "./studio-vrm-poser-utils";
import type {
  StudioVrmIkConstraint,
  StudioVrmPoseTranslations,
} from "./studio-vrm-scene-document";
import { STUDIO_VRM_USER_IK_CHAINS } from "./studio-vrm-user-ik";
import type { StudioVrmIkEffectorBone } from "./StudioVrmJointHandles";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

export interface ResolvedWorldIkTarget {
  readonly effector: StudioVrmIkEffectorBone;
  readonly targetWorld: THREE.Vector3;
  readonly poleWorld?: THREE.Vector3;
}

export interface PersistentIkRollbackPayload {
  readonly bones: PoseBoneMap;
  readonly fingers: FingerRotationMap;
  readonly translations: StudioVrmPoseTranslations;
  readonly constraints: StudioVrmIkConstraint[];
  readonly resolvedSignature: string;
}

export function hasLockedBoneConflictWithIkConstraints(
  lockedConstraints: readonly StudioVrmIkConstraint[],
  lockedPoseBones: readonly VRMHumanBoneName[],
): boolean {
  for (const constraint of lockedConstraints) {
    if (!(constraint.effector in STUDIO_VRM_USER_IK_CHAINS)) continue;
    const chain = STUDIO_VRM_USER_IK_CHAINS[constraint.effector];
    if ([chain.upper, chain.lower, chain.end].some((bone) => lockedPoseBones.includes(bone))) {
      return true;
    }
  }
  return false;
}

export function resolveLockedConstraintsToWorldTargets(
  coordinateScene: THREE.Object3D,
  lockedConstraints: readonly StudioVrmIkConstraint[],
): readonly ResolvedWorldIkTarget[] | null {
  const resolved: ResolvedWorldIkTarget[] = [];
  for (const constraint of lockedConstraints) {
    const target = studioVrmSceneLocalPointToWorld(coordinateScene, constraint.target);
    const pole = constraint.pole
      ? studioVrmSceneLocalPointToWorld(coordinateScene, constraint.pole)
      : null;
    if (!target || (constraint.pole && !pole)) return null;
    resolved.push({
      effector: constraint.effector,
      targetWorld: new THREE.Vector3(target[0], target[1], target[2]),
      poleWorld: pole ? new THREE.Vector3(pole[0], pole[1], pole[2]) : undefined,
    });
  }
  return resolved;
}

export function buildPersistentIkRollbackPayload(params: {
  readonly before: FullVrmState;
  readonly activeModelId: string;
  readonly fallbackBodyScale: BodyScale;
  readonly lockedPoseBones: readonly VRMHumanBoneName[];
  readonly rigJointProfile: Parameters<typeof buildStudioVrmPersistentIkSignature>[0]["jointProfile"];
  readonly fullBodyIkEnabled: boolean;
  readonly footPlantEnabled: boolean;
  readonly rigFloorHeight: number;
}): PersistentIkRollbackPayload {
  const bones = stripFingerBones(params.before.bones);
  const fingers = params.before.fingerOverrides ?? {};
  const translations = cloneStudioVrmPoseTranslations(params.before.poseTranslations);
  const constraints = cloneStudioVrmIkConstraints(params.before.ikConstraints);
  const resolvedSignature = buildStudioVrmPersistentIkSignature({
    modelId: params.activeModelId,
    bones,
    fingerEdits: fingers,
    yOffset: params.before.yOffset,
    translations,
    bodyRotation: params.before.bodyRotation,
    bodyScale: params.before.bodyScale ?? params.fallbackBodyScale,
    proportions: parseAvatarForgeState(params.before.avatarForge).proportions,
    constraints,
    lockedPoseBones: params.lockedPoseBones,
    jointProfile: params.rigJointProfile,
    fullBodyIk: params.fullBodyIkEnabled,
    footPlant: params.footPlantEnabled,
    floorHeight: params.rigFloorHeight,
  });
  return { bones, fingers, translations, constraints, resolvedSignature };
}
