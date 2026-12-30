import type * as THREE from "three";

import type { VrmBoneSmoother } from "./studio-vrm-bone-smoother";
import { bakeStudioVrmRuntimeBoneRotation, turnStudioVrmRotationAround } from "./studio-vrm-pose-bake";
import type {
  BodyScale,
  FingerRotationMap,
  PoseBoneMap,
  VrmMaterialFx,
} from "./studio-vrm-poser-utils";
import type { AutoGripFingerOverrides } from "./studio-vrm-prop-rig";
import type { StudioVrmPoseTranslations } from "./studio-vrm-scene-document";
import type { StudioVrmSurfacePaintToolSnapshot } from "./studio-vrm-surface-paint-tool";
import type { StudioVrmTexturePaintRuntime } from "./studio-vrm-texture-paint-runtime";
import type { VrmTrackingData } from "./studio-vrm-webcam-tracking";
import {
  LOOK_EXPRESSION_NAMES,
  WEBCAM_FADE_HALF_LIFE,
} from "./StudioVrmPoserTypes";
import type { StudioVrmTexturePaintPanelSettings } from "./StudioVrmTexturePaintPanel";
import {
  applyLookAtToVrm,
  type readVrmWebcamRest,
} from "./StudioVrmViewportUtils";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export interface StudioVrmActorProps {
  bodyRotation: number;
  customBones: PoseBoneMap;
  customYOffset: number;
  poseTranslations: StudioVrmPoseTranslations;
  expressionWeights: Record<string, number>;
  vrm: VRM;
  customColors: Record<string, string>;
  materialFx: VrmMaterialFx;
  webcamActive: boolean;
  trackingDataRef: React.RefObject<VrmTrackingData | null>;
  idleAnimation: boolean;
  /** Freeze the displayed pose without resetting webcam smoothing or authored pose state. */
  capturePaused?: boolean;
  fingerEdits: FingerRotationMap;
  authoredFingerEdits?: FingerRotationMap;
  authoredLocks?: readonly VRMHumanBoneName[];
  autoGripFingerOverrides?: AutoGripFingerOverrides;
  lockedPoseBones?: readonly VRMHumanBoneName[];
  documentLockedBonesRef?: React.RefObject<readonly string[]>;
  bodyScale: BodyScale;
  rigRevision: number;
  texturePaintEnabled: boolean;
  texturePaintMutationBlockedRef: React.RefObject<boolean>;
  texturePaintRuntime: StudioVrmTexturePaintRuntime | null;
  texturePaintSettings: StudioVrmTexturePaintPanelSettings;
  texturePaintEyedropperActive: boolean;
  onTexturePaintColorSampled: (color: string) => void;
  onTexturePaintEyedropperComplete: () => void;
  onTexturePaintSurfaceStateChange: (
    snapshot: StudioVrmSurfacePaintToolSnapshot | null,
  ) => void;
}

type TrackedBoneTuple = readonly [string, THREE.Object3D];
type TrackedExpressionTuple = readonly [string, boolean];
type IdleExpressionTuple = readonly [string, number];

const ZERO_ROTATION: readonly [number, number, number] = Object.freeze([0, 0, 0]);

/** `useFrame` 핫루프에서 `Object.entries` 재할당을 제거하기 위한 VRM 프레임 캐시. */
export interface StudioVrmActorFrameCache {
  humanoid: VRM["humanoid"] | null;
  chestBone: THREE.Object3D | null;
  spineBone: THREE.Object3D | null;
  boneNodes: Map<string, THREE.Object3D | null>;
  trackBonesRef: VrmTrackingData["bones"] | null;
  trackBoneEntries: TrackedBoneTuple[];
  trackExprManager: VRM["expressionManager"] | null;
  trackExprRef: VrmTrackingData["expressions"] | null;
  trackExprEntries: TrackedExpressionTuple[];
  idleExprManager: VRM["expressionManager"] | null;
  idleExprRef: Record<string, number> | null;
  idleExprEntries: IdleExpressionTuple[];
}

export function createStudioVrmActorFrameCache(): StudioVrmActorFrameCache {
  return {
    humanoid: null,
    chestBone: null,
    spineBone: null,
    boneNodes: new Map(),
    trackBonesRef: null,
    trackBoneEntries: [],
    trackExprManager: null,
    trackExprRef: null,
    trackExprEntries: [],
    idleExprManager: null,
    idleExprRef: null,
    idleExprEntries: [],
  };
}

function syncHumanoidCache(
  cache: StudioVrmActorFrameCache,
  humanoid: VRM["humanoid"],
): void {
  if (cache.humanoid === humanoid) return;
  cache.humanoid = humanoid;
  cache.boneNodes.clear();
  cache.chestBone = humanoid.getNormalizedBoneNode("chest");
  cache.spineBone = humanoid.getNormalizedBoneNode("spine");
  cache.trackBonesRef = null;
  cache.trackBoneEntries = [];
}

function getCachedBoneNode(
  cache: StudioVrmActorFrameCache,
  humanoid: VRM["humanoid"],
  boneName: string,
): THREE.Object3D | null {
  let node = cache.boneNodes.get(boneName);
  if (node === undefined) {
    node = humanoid.getNormalizedBoneNode(boneName as VRMHumanBoneName);
    cache.boneNodes.set(boneName, node);
  }
  return node;
}

export function stepStudioVrmActorFrame(params: {
  readonly cache: StudioVrmActorFrameCache;
  readonly vrm: VRM;
  readonly elapsedTime: number;
  readonly deltaSeconds: number;
  readonly webcamActive: boolean;
  readonly trackingData: VrmTrackingData | null;
  readonly idleAnimation: boolean;
  readonly customBones: PoseBoneMap;
  readonly expressionWeights: Record<string, number>;
  readonly facesBack: boolean;
  readonly webcamRest: ReturnType<typeof readVrmWebcamRest>;
  readonly boneSmoother: VrmBoneSmoother;
  readonly headSmoother: VrmBoneSmoother;
  readonly previewHands: (
    fingers: NonNullable<VrmTrackingData["fingers"]>,
    smoother: VrmBoneSmoother,
    dt: number,
  ) => VrmTrackingData["displayedFingers"];
}): void {
  const {
    cache,
    vrm,
    elapsedTime,
    deltaSeconds,
    webcamActive,
    trackingData,
    idleAnimation,
    customBones,
    expressionWeights,
    facesBack,
    webcamRest,
    boneSmoother,
    headSmoother,
    previewHands,
  } = params;
  const humanoid = vrm.humanoid;
  const expressionManager = vrm.expressionManager;

  if (webcamActive && trackingData) {
    const displayedBones: VrmTrackingData["bones"] = {};
    let displayedFingers: VrmTrackingData["displayedFingers"];
    if (humanoid) {
      // 웹캠을 켠 채 모델을 바꾸면 이전 캐릭터 축의 회전과 새 회전을 섞지 않는다.
      if (cache.humanoid && cache.humanoid !== humanoid) {
        boneSmoother.reset();
        headSmoother.reset();
      }
      syncHumanoidCache(cache, humanoid);
      const bonesMap = trackingData.bones;
      if (cache.trackBonesRef !== bonesMap) {
        cache.trackBonesRef = bonesMap;
        const entries: TrackedBoneTuple[] = [];
        for (const boneName in bonesMap) {
          if (!Object.prototype.hasOwnProperty.call(bonesMap, boneName)) continue;
          const node = getCachedBoneNode(cache, humanoid, boneName);
          if (node) entries.push([boneName, node]);
        }
        cache.trackBoneEntries = entries;
      }

      const boneEntries = cache.trackBoneEntries;
      for (let i = 0; i < boneEntries.length; i += 1) {
        const entry = boneEntries[i]!;
        const boneName = entry[0];
        const bone = entry[1];
        const seen = bonesMap[boneName];
        if (!seen) continue;
        const rot = facesBack ? turnStudioVrmRotationAround(seen) : seen;
        // 몸 관절은 quaternion 슬러프로 스무딩(떨림 제거).
        // head/neck 은 One-Euro 채널 필터 위에 본 레벨 스무딩을 한 겹 더 적용한다.
        if (webcamRest.has(boneName)) {
          bone.quaternion.copy(boneSmoother.smooth(boneName, rot, deltaSeconds));
        } else if (boneName === "head" || boneName === "neck") {
          bone.quaternion.copy(headSmoother.smooth(boneName, rot, deltaSeconds));
        } else {
          bone.rotation.set(rot[0], rot[1], rot[2], "XYZ");
        }
        // 팔과 손목의 제어축 순서가 달라도 실제 그린 회전을 기준으로 고정한다.
        const displayed = bakeStudioVrmRuntimeBoneRotation(bone);
        if (displayed) displayedBones[boneName] = displayed;
      }

      // 추적이 끊긴 몸 관절은 얼어붙지 않고 사용자 포즈로 부드럽게 복귀.
      for (const [boneName, rest] of webcamRest) {
        if (bonesMap[boneName]) continue;
        const faded = boneSmoother.fadeToward(boneName, rest, deltaSeconds, WEBCAM_FADE_HALF_LIFE);
        if (faded) getCachedBoneNode(cache, humanoid, boneName)?.quaternion.copy(faded);
      }

      if (trackingData.fingers) {
        displayedFingers = previewHands(trackingData.fingers, boneSmoother, deltaSeconds);
      }
    }

    if (expressionManager) {
      expressionManager.resetValues();
      const exprMap = trackingData.expressions;
      if (cache.trackExprManager !== expressionManager || cache.trackExprRef !== exprMap) {
        cache.trackExprManager = expressionManager;
        cache.trackExprRef = exprMap;
        const entries: TrackedExpressionTuple[] = [];
        for (const name in exprMap) {
          if (!Object.prototype.hasOwnProperty.call(exprMap, name)) continue;
          if (expressionManager.getExpression(name)) {
            entries.push([name, LOOK_EXPRESSION_NAMES.has(name)]);
          }
        }
        cache.trackExprEntries = entries;
      }
      // vrm.lookAt 이 있으면 시선은 lookAt 으로 직접 구동 — look* 표정과 이중 적용 방지.
      const useLookAt = !!vrm.lookAt && !!trackingData.lookAt;
      const exprEntries = cache.trackExprEntries;
      for (let i = 0; i < exprEntries.length; i += 1) {
        const entry = exprEntries[i]!;
        if (useLookAt && entry[1]) continue;
        const weight = exprMap[entry[0]];
        if (weight !== undefined) expressionManager.setValue(entry[0], weight);
      }
      expressionManager.update();
    }
    if (vrm.lookAt && trackingData.lookAt) {
      applyLookAtToVrm(vrm, trackingData.lookAt);
    }
    trackingData.displayedModel = vrm.scene.uuid;
    trackingData.displayedBones = displayedBones;
    trackingData.displayedFingers = displayedFingers;
    trackingData.awaitingDisplay = undefined;
    return;
  }

  if (idleAnimation && humanoid) {
    syncHumanoidCache(cache, humanoid);
    // Breathing animation: chest and spine sine modulation
    const breath = Math.sin(elapsedTime * 1.8) * 0.015;
    const breathSpine = Math.sin(elapsedTime * 1.8 - 0.2) * 0.008;

    const chestBone = cache.chestBone;
    if (chestBone) {
      const baseRot = customBones.chest?.rotation ?? ZERO_ROTATION;
      chestBone.rotation.set(baseRot[0] + breath, baseRot[1], baseRot[2]);
    }
    const spineBone = cache.spineBone;
    if (spineBone) {
      const baseRot = customBones.spine?.rotation ?? ZERO_ROTATION;
      spineBone.rotation.set(baseRot[0] + breathSpine, baseRot[1], baseRot[2]);
    }

    // Auto-blink: 200ms blink duration every 4.5 seconds
    const cycle = elapsedTime % 4.5;
    let blinkWeight = 0;
    if (cycle > 4.3) {
      const progress = (cycle - 4.3) / 0.2;
      blinkWeight = Math.sin(progress * Math.PI);
    }

    if (expressionManager) {
      expressionManager.resetValues();
      if (cache.idleExprManager !== expressionManager || cache.idleExprRef !== expressionWeights) {
        cache.idleExprManager = expressionManager;
        cache.idleExprRef = expressionWeights;
        const entries: IdleExpressionTuple[] = [];
        for (const name in expressionWeights) {
          if (!Object.prototype.hasOwnProperty.call(expressionWeights, name)) continue;
          if (expressionManager.getExpression(name)) {
            entries.push([name, expressionWeights[name]!]);
          }
        }
        cache.idleExprEntries = entries;
      }
      const idleEntries = cache.idleExprEntries;
      for (let i = 0; i < idleEntries.length; i += 1) {
        const entry = idleEntries[i]!;
        expressionManager.setValue(entry[0], entry[1]);
      }

      if (blinkWeight > 0) {
        expressionManager.setValue("blinkLeft", Math.max(blinkWeight, expressionWeights.blinkLeft || 0));
        expressionManager.setValue("blinkRight", Math.max(blinkWeight, expressionWeights.blinkRight || 0));
      }
      expressionManager.update();
    }
  }
}
