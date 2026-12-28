import { attachStudioVrmBlazerUnderarm } from "./studio-vrm-blazer-underarm";
import { measureSpineInHips, studioVrmGarmentPartMatrix } from "./studio-vrm-garment-part-frame";
import { createPortal, useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { measureLimbProfiles, measureTorsoSilhouette } from "./studio-vrm-wardrobe-surface";
import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";
import {
  attachStudioVrmGarmentOutlineMesh, createStudioVrmGarmentMToonMaterial,
  createStudioVrmGarmentWeaveNormalTexture, disposeStudioVrmGarmentOwnedMatcap,
  sampleStudioVrmBodyMtoonProfile, syncStudioVrmCustomPartToActiveVrm,
  type StudioVrmBodyMtoonProfile,
} from "./studio-vrm-custom-part-material";
import { PHYSICS_PREVIEW_MAX_DELTA } from "./studio-vrm-physics";
import { refineVrmGripFingerWrap } from "./studio-vrm-poser-utils";
import {
  acquireStudioVrmPropAsset,
  applyStudioVrmPropRendererQuality,
  type StudioVrmPropAssetLease,
  type StudioVrmPropQualityRenderer,
} from "./studio-vrm-prop-asset-runtime";
import { applyVrmTwoBoneGrip, createVrmTwoBoneGripState, releaseVrmTwoBoneGripState } from "./studio-vrm-prop-ik";
import { createStudioVrmSmartPropPose } from "./studio-vrm-smart-prop-pose";
import { applyStudioVrmPropTint } from "./studio-vrm-prop-material";
import {
  resolvePropAttachment,
  resolveSecondaryHandConstraint,
  resolveSecondaryPropTarget,
  type ResolvedPropAttachment,
  type VrmPropRigMetrics,
} from "./studio-vrm-prop-rig";
import { buildPropObject, propDefById, type PropInstance } from "./studio-vrm-props";
import {
  buildStudioVrmGarmentGeometry,
  buildStudioVrmSkinnedGarment,
  type StudioVrmGarmentSkinBone,
  type StudioVrmSkinnedGarmentReceipt,
} from "./studio-vrm-skinned-garment";
import { useStudioVrmBackpackStraps } from "./useStudioVrmBackpackStraps";
import { measureStudioVrmGarmentPoseRig } from "./studio-vrm-garment-directions";
import { paintStudioVrmGarmentSeams } from "./studio-vrm-garment-seams";
import { useStudioVrmWardrobeHair } from "./useStudioVrmWardrobeHair";
import type { StudioVrmGarmentFitReport } from "./studio-vrm-garment-fit";
import { useStudioVrmGarmentRegionMaterials } from "./useStudioVrmGarmentRegionMaterials";
import {
  buildGarmentParts, sanitizeWardrobeMetrics, wardrobeItemById, type GarmentPart,
  type LimbMetric, type SideMetric, type WardrobeBone, type WardrobeEquip,
  type WardrobeMetrics, type WardrobeSlot,
} from "./studio-vrm-wardrobe";
import {
  StudioVrmXpbdSkirtAttachment,
  type StudioVrmXpbdSkirtCaptureSync,
} from "./StudioVrmXpbdSkirtAttachment";
import type { StudioVrmXpbdSkirtSurfaceReceipt } from "./studio-vrm-xpbd-skirt-surface";

import type { MToonMaterial, VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

const pendingPropDisposals = new WeakMap<THREE.Object3D, object>();

function disposePropObject(object: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    meshMaterials.forEach((material) => {
      materials.add(material);
      for (const value of Object.values(material)) {
        if ((value as THREE.Texture | null)?.isTexture === true) textures.add(value as THREE.Texture);
      }
    });
  });
  textures.forEach((texture) => texture.dispose());
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}

/** StrictMode의 setup→cleanup→setup 재생에서는 두 번째 setup이 같은 object의 폐기를 취소한다. */
function cancelScheduledPropDisposal(object: THREE.Object3D) {
  pendingPropDisposals.delete(object);
}

function schedulePropDisposal(object: THREE.Object3D) {
  const token = {};
  pendingPropDisposals.set(object, token);
  queueMicrotask(() => {
    if (pendingPropDisposals.get(object) !== token) return;
    pendingPropDisposals.delete(object);
    disposePropObject(object);
  });
}

const VRM_FRAME_PROP_PRIORITY = -2;
const VRM_FRAME_COMMIT_PRIORITY = -1;

/**
 * 자동그립 손가락이 접점까지 실제로 닿도록 컬을 증폭한다(items/metrics 변경 시 1회).
 * 프레임마다 돌리면 트래킹·IK와 경합하므로 상태 변경 시점에만 정렬한다.
 */
export function StudioVrmGripContactRefine({
  vrm,
  items,
  metrics,
  rigRevision,
}: {
  vrm: VRM;
  items: PropInstance[];
  metrics: VrmPropRigMetrics;
  /** Re-resolves normalized bone identities after a humanoid rebuild. */
  rigRevision?: number;
}) {
  const targets = useMemo(() => {
    void rigRevision;
    return items
      .filter((item) => item.rig?.autoFingerPose === true)
      .map((item) => {
        const def = propDefById(item.propId);
        const side: "left" | "right" | null = item.bone === "leftHand"
          ? "left"
          : item.bone === "rightHand" ? "right" : null;
        if (!def?.grip || !side || !vrm.humanoid) return null;
        let resolved: ResolvedPropAttachment;
        try {
          resolved = resolvePropAttachment(def, item, metrics);
        } catch {
          return null;
        }
        if (!resolved.usesSmartRig) return null;
        return {
          bone: item.bone,
          side,
          socketLocal: [...resolved.socketPosition] as [number, number, number],
          gripRadius: def.grip.radius,
          // flat/support는 감싸지 않고 받치는 소품이라 목표를 느슨하게 한다.
          goalBias: def.grip.kind === "flat" || def.grip.kind === "support" ? 0.012 : 0,
        };
      })
      .filter((target): target is NonNullable<typeof target> => target !== null);
  }, [items, metrics, rigRevision, vrm]);

  useEffect(() => {
    if (targets.length === 0) return;
    const refined: Array<{
      side: "left" | "right";
      socketWorldPoint: THREE.Vector3;
      gripRadius: number;
      goalBias?: number;
    }> = [];
    for (const target of targets) {
      const node = vrm.humanoid?.getNormalizedBoneNode(target.bone);
      if (!node) continue;
      node.updateWorldMatrix(true, false);
      const socketWorldPoint = new THREE.Vector3(...target.socketLocal);
      node.localToWorld(socketWorldPoint);
      refined.push({
      side: target.side,
      socketWorldPoint,
      gripRadius: target.gripRadius,
      goalBias: target.goalBias,
    });
    }
    if (refined.length > 0) refineVrmGripFingerWrap(vrm, refined);
  }, [targets, vrm]);

  return null;
}
/**
 * 보조 손 목표 수렴 속도(초 단위 지수 감쇠). 이전 고정 lerp 0.35/프레임(@60fps)과 동등한
 * 지연 시간을 프레임률과 무관하게 유지한다 — 고정 계수는 고주사 모니터에서 아이템이
 * 빨리 끌려오고 저주사에서 늦게 따라와 접촉점이 들썩였다.
 */
const STUDIO_VRM_SECONDARY_HAND_SMOOTH_RATE = 25.8;
/** 초당 최대 이동 거리 클램프(순간 이동·리바인드 급증만 잘라낸다). 이전 0.12/프레임(@60fps). */
const STUDIO_VRM_SECONDARY_HAND_MAX_STEP_PER_SECOND = 7.2;
/** 프레임 스파이크·탭 복귀 시 스무딩이 폭주하지 않도록 자르는 단일 프레임 상한. */
const STUDIO_VRM_PROP_MAX_FRAME_DELTA = 0.1;
const STUDIO_VRM_PROP_GEOMETRY_QUALITY = Object.freeze({
  roundedBox: (width: number, height: number, depth: number, radius: number) => (
    new RoundedBoxGeometry(width, height, depth, 5, radius)
  ),
});

export type StudioVrmProjectionAttachmentStatus = "ready" | "unavailable" | "detached";
export type StudioVrmWardrobeSurfaceReceipt =
  | StudioVrmSkinnedGarmentReceipt
  | StudioVrmXpbdSkirtSurfaceReceipt;
export type StudioVrmWardrobeCaptureSync = StudioVrmXpbdSkirtCaptureSync;

/**
 * V1은 기존 본 포털 좌표를 그대로 보존한다. V2는 본의 world 위치·회전만 추종하는 rigid follower로
 * 렌더해 body/head 비균일 스케일의 shear를 피하고, 실제 geometry anchor를 측정된 소켓에 맞춘다.
 */
export function StudioVrmPropAttachment({
  vrm, instance, metrics, rigRevision, capturePaused = false, renderer, onAttachmentStatus, onProjectionMount,
}: {
  vrm: VRM;
  instance: PropInstance;
  metrics: VrmPropRigMetrics;
  /** Re-resolves normalized bone identities after a humanoid rebuild. */
  rigRevision?: number;
  capturePaused?: boolean;
  renderer?: StudioVrmPropQualityRenderer;
  onProjectionMount?: (uid: string, object: THREE.Object3D, follower: THREE.Group | null) => void | (() => void);
  onAttachmentStatus?: (uid: string, propId: string, status: StudioVrmProjectionAttachmentStatus, detail?: "asset-load-failed") => void;
}) {
  const boneNode = useMemo(() => {
    void rigRevision;
    return vrm.humanoid?.getNormalizedBoneNode(instance.bone) ?? null;
  }, [instance.bone, rigRevision, vrm]);
  const smartGroupRef = useRef<THREE.Group | null>(null);
  const secondaryWorldTargetRef = useRef(new THREE.Vector3());
  const secondaryTargetQuaternionRef = useRef(new THREE.Quaternion());
  const secondaryTargetSmoothedRef = useRef(new THREE.Vector3());
  const secondaryTargetQuaternionSmoothedRef = useRef(new THREE.Quaternion());
  const secondaryTargetInitializedRef = useRef(false);
  const smoothingScratchRef = useRef(new THREE.Vector3());
  const groupWorldPositionRef = useRef(new THREE.Vector3());
  const groupWorldQuaternionRef = useRef(new THREE.Quaternion());
  const groupWorldScaleRef = useRef(new THREE.Vector3());
  const handWorldScaleRef = useRef(new THREE.Vector3());
  const attachmentStatusRef = useRef<StudioVrmProjectionAttachmentStatus | null>(null);
  const [secondaryGripState] = useState(createVrmTwoBoneGripState);
  const [loadedGltfProp, setLoadedGltfProp] = useState<{
    readonly propId: string;
    readonly url: string;
    readonly lease: StudioVrmPropAssetLease | null;
  } | null>(null);
  const definition = propDefById(instance.propId);
  const proceduralObject = useMemo(() => {
    if (!definition || definition.geometrySource.kind !== "procedural") return null;
    return buildPropObject(
      THREE as unknown as Parameters<typeof buildPropObject>[0],
      definition,
      instance.color,
      STUDIO_VRM_PROP_GEOMETRY_QUALITY,
    ) as unknown as THREE.Object3D;
  }, [definition, instance.color]);
  const gltfUrl = definition?.geometrySource.kind === "gltf" ? definition.geometrySource.url : null;
  const currentAsset = loadedGltfProp?.propId === instance.propId && loadedGltfProp.url === gltfUrl;
  const gltfObject = currentAsset && loadedGltfProp.lease && !loadedGltfProp.lease.released
    ? loadedGltfProp.lease.object : null;
  const loadFailed = currentAsset && loadedGltfProp.lease === null;
  const waitingForAsset = Boolean(boneNode && gltfUrl && !currentAsset);
  const object = proceduralObject ?? gltfObject;
  const resolved = definition ? resolvePropAttachment(definition, instance, metrics) : null;
  const placeSmartProp = useMemo(() => boneNode && definition && instance.rig
    ? createStudioVrmSmartPropPose(vrm.scene, boneNode, gltfObject, definition, instance, metrics) : null,
    [vrm.scene, boneNode, gltfObject, definition, instance, metrics]);
  const secondary = definition ? resolveSecondaryPropTarget(definition, instance) : null;
  const secondaryActive = Boolean(secondary && secondary.influence > 0);
  const secondaryBone = secondary?.bone ?? null;

  useLayoutEffect(() => {
    if (!object) return;
    applyStudioVrmPropRendererQuality(object, renderer);
    const restoreTint = gltfObject && instance.color !== null
      ? applyStudioVrmPropTint(gltfObject, instance.propId, instance.color)
      : null;
    const releaseProjection = onProjectionMount?.(instance.uid, object, smartGroupRef.current);
    const restoreHarmonize = harmonizeStudioVrmPropObject(object, vrm, { propId: instance.propId, includeOutlines: instance.propId !== "pencil" });
    return () => {
      releaseProjection?.();
      restoreHarmonize();
      restoreTint?.();
    };
  }, [gltfObject, instance.uid, instance.color, instance.propId, object, onProjectionMount, renderer, vrm]);
  useStudioVrmBackpackStraps(vrm, gltfObject, instance, resolved?.socketSource, capturePaused, renderer, onProjectionMount);

  function reportAttachmentStatus(status: StudioVrmProjectionAttachmentStatus) {
    if (attachmentStatusRef.current === status) return;
    attachmentStatusRef.current = status;
    onAttachmentStatus?.(instance.uid, instance.propId, status);
  }

  useEffect(() => {
    const source = definition?.geometrySource;
    if (!source || source.kind !== "gltf") return;
    const loading = new AbortController();
    let lease: StudioVrmPropAssetLease | null = null;

    void acquireStudioVrmPropAsset(instance.propId, source, { signal: loading.signal })
      .then((loadedLease) => {
        if (loading.signal.aborted) {
          loadedLease.release();
          return;
        }
        lease = loadedLease;
        setLoadedGltfProp({ propId: instance.propId, url: source.url, lease: loadedLease });
      })
      .catch(() => {
        if (!loading.signal.aborted) setLoadedGltfProp({ propId: instance.propId, url: source.url, lease: null });
      });

    return () => {
      loading.abort();
      lease?.release();
    };
  }, [definition, instance.propId]);

  useLayoutEffect(() => {
    if (!onAttachmentStatus || waitingForAsset) return;
    const primaryReady = boneNode && object && (!instance.rig || resolved?.usesSmartRig);
    // Smart followers report only after the actual socket transform and any two-hand constraint.
    const initialStatus = !primaryReady ? "unavailable" : instance.rig ? null : "ready";
    if (initialStatus && attachmentStatusRef.current !== initialStatus) {
      attachmentStatusRef.current = initialStatus;
      onAttachmentStatus(instance.uid, instance.propId, initialStatus, loadFailed ? "asset-load-failed" : undefined);
    }
    return () => {
      onAttachmentStatus(instance.uid, instance.propId, "detached");
      attachmentStatusRef.current = null;
    };
  }, [boneNode, instance.propId, instance.rig, instance.uid, object, onAttachmentStatus,
    resolved?.usesSmartRig, loadFailed, waitingForAsset]);
  // 주 손의 첫 ready 프레임 전에 직전 보조 IK가 아직 소유한 회전만 돌려놓는다.
  useLayoutEffect(() => {
    if (!secondaryActive) {
      releaseVrmTwoBoneGripState(secondaryGripState);
      secondaryTargetInitializedRef.current = false;
      return;
    }
    return () => {
      releaseVrmTwoBoneGripState(secondaryGripState);
      vrm.scene.updateMatrixWorld(true);
    };
  }, [secondaryActive, secondaryBone, secondaryGripState, vrm]);

  useLayoutEffect(() => {
    if (!object) return;
    if (instance.rig) {
      object.position.set(0, 0, 0);
      object.rotation.set(0, 0, 0);
      object.scale.setScalar(1);
    } else {
      object.position.set(instance.position[0], instance.position[1], instance.position[2]);
      object.rotation.set(
        THREE.MathUtils.degToRad(instance.rotationDeg[0]),
        THREE.MathUtils.degToRad(instance.rotationDeg[1]),
        THREE.MathUtils.degToRad(instance.rotationDeg[2])
      );
      object.scale.setScalar(instance.scale);
    }
  }, [object, instance.position, instance.rig, instance.rotationDeg, instance.scale]);

  useEffect(() => {
    if (!proceduralObject) return;
    cancelScheduledPropDisposal(proceduralObject);
    return () => schedulePropDisposal(proceduralObject);
  }, [proceduralObject]);

  useFrame((_, rawDelta) => {
    if (capturePaused || waitingForAsset) return;
    const group = smartGroupRef.current;
    if (!group?.parent || object?.parent !== group || !boneNode || !resolved?.usesSmartRig || !placeSmartProp) {
      if (instance.rig) reportAttachmentStatus("unavailable");
      return;
    }
    // 프레임 스파이크에서 스무딩·클램프가 폭주하지 않도록 델타를 먼저 정규화한다.
    const frameDelta = THREE.MathUtils.clamp(rawDelta, 1e-4, STUDIO_VRM_PROP_MAX_FRAME_DELTA);

    placeSmartProp(group, resolved);
    group.updateMatrixWorld(true);

    if (secondary && secondary.influence > 0) {
      const secondaryHandNode = vrm.humanoid?.getNormalizedBoneNode(secondary.bone) ?? null;
      if (!secondaryHandNode) {
        releaseVrmTwoBoneGripState(secondaryGripState);
        reportAttachmentStatus("unavailable");
        return;
      }
      secondaryHandNode.updateWorldMatrix(true, false);
      const groupWorldPosition = group.getWorldPosition(groupWorldPositionRef.current);
      const groupWorldQuaternion = group.getWorldQuaternion(groupWorldQuaternionRef.current);
      const groupWorldScale = group.getWorldScale(groupWorldScaleRef.current);
      const handWorldScale = secondaryHandNode.getWorldScale(handWorldScaleRef.current);
      const constraint = resolveSecondaryHandConstraint(
        secondary.anchor,
        [groupWorldPosition.x, groupWorldPosition.y, groupWorldPosition.z],
        [groupWorldQuaternion.x, groupWorldQuaternion.y, groupWorldQuaternion.z, groupWorldQuaternion.w],
        groupWorldScale.x,
        metrics.handSockets[secondary.bone],
        [handWorldScale.x, handWorldScale.y, handWorldScale.z]
      );
      if (!constraint) {
        releaseVrmTwoBoneGripState(secondaryGripState);
        reportAttachmentStatus("unavailable");
        return;
      }
      const rawTarget = secondaryWorldTargetRef.current.set(...constraint.wristWorldPosition);
      const rawTargetQuaternion = secondaryTargetQuaternionRef.current.set(...constraint.targetHandWorldQuaternion);
      if (
        !Number.isFinite(rawTarget.x)
        || !Number.isFinite(rawTarget.y)
        || !Number.isFinite(rawTarget.z)
        || !Number.isFinite(rawTargetQuaternion.x)
        || !Number.isFinite(rawTargetQuaternion.y)
        || !Number.isFinite(rawTargetQuaternion.z)
        || !Number.isFinite(rawTargetQuaternion.w)
      ) {
        secondaryTargetInitializedRef.current = false;
        reportAttachmentStatus("unavailable");
        releaseVrmTwoBoneGripState(secondaryGripState);
        return;
      }

      if (!secondaryTargetInitializedRef.current) {
        secondaryTargetSmoothedRef.current.copy(rawTarget);
        secondaryTargetQuaternionSmoothedRef.current.copy(rawTargetQuaternion);
        secondaryTargetInitializedRef.current = true;
      } else {
        // 프레임률 무관 지수 감쇠 + 초당 최대 이동 클램프. 매 프레임 clone 대신 스크래치 벡터를
        // 재사용해 GC 러시로 인한 미세 프레임 드랍도 제거한다.
        const blend = 1 - Math.exp(-STUDIO_VRM_SECONDARY_HAND_SMOOTH_RATE * frameDelta);
        const maxStep = STUDIO_VRM_SECONDARY_HAND_MAX_STEP_PER_SECOND * frameDelta;
        const next = smoothingScratchRef.current
          .copy(secondaryTargetSmoothedRef.current)
          .lerp(rawTarget, blend);
        const jump = next.distanceTo(secondaryTargetSmoothedRef.current);
        if (jump > maxStep) {
          next.sub(secondaryTargetSmoothedRef.current).setLength(maxStep).add(secondaryTargetSmoothedRef.current);
        }
        secondaryTargetSmoothedRef.current.copy(next);
        secondaryTargetQuaternionSmoothedRef.current.slerp(rawTargetQuaternion, blend);
      }
      const target = secondaryTargetSmoothedRef.current;
      const targetQuaternion = secondaryTargetQuaternionSmoothedRef.current;
      const applied = applyVrmTwoBoneGrip(
        vrm,
        secondary.bone === "leftHand" ? "left" : "right",
        target,
        Math.max(0, Math.min(1, secondary.influence)),
        secondary.elbowHint,
        { targetQuaternion, state: secondaryGripState, fadeBeyondReach: resolved.anchorId === "cover-grip" }
      );
      reportAttachmentStatus(applied ? "ready" : "unavailable");
    } else {
      reportAttachmentStatus("ready");
    }
  }, VRM_FRAME_PROP_PRIORITY);

  if (!boneNode || !object) return null;
  if (resolved?.usesSmartRig) {
    return (
      <group ref={smartGroupRef}>
        <primitive object={object} />
      </group>
    );
  }
  return createPortal(<primitive object={object} />, boneNode);
}

/* ── 실장착 워드로브(studio-vrm-wardrobe) — 측정·조립·본 부착 ────────── */

/**
 * 실제 스킨을 움직이는 raw 휴머노이드에서 본 로컬 치수를 잰다.
 * Avatar Forge가 raw 체형을 바꾼 뒤에도 같은 좌표계를 사용하므로 의상과 몸이 갈라지지 않는다.
 */
// eslint-disable-next-line react-refresh/only-export-components -- Shared Stage and Poser must measure the same pristine VRM rig.
export function measureStudioVrmWardrobeMetrics(vrm: VRM): WardrobeMetrics {
  const humanoid = vrm.humanoid;
  const fallback = sanitizeWardrobeMetrics(null);
  if (!humanoid) return fallback;
  vrm.scene.updateMatrixWorld(true);

  const node = (name: VRMHumanBoneName) => humanoid.getRawBoneNode(name);
  const world = (name: VRMHumanBoneName): THREE.Vector3 | null => {
    const n = node(name);
    return n ? n.getWorldPosition(new THREE.Vector3()) : null;
  };
  // 부착 본의 로컬 공간에서 목표 관절까지의 벡터. raw 본 스케일을 다시 곱하지 않도록
  // world 길이가 아니라 이 로컬 길이로 geometry를 만든다.
  const localVector = (from: VRMHumanBoneName, toWorld: THREE.Vector3): THREE.Vector3 | null => {
    const n = node(from);
    if (!n) return null;
    const vector = n.worldToLocal(toWorld.clone());
    return Number.isFinite(vector.x) && vector.lengthSq() > 1e-8 ? vector : null;
  };
  const toVec3 = (v: THREE.Vector3 | null): [number, number, number] | null => (v ? [v.x, v.y, v.z] : null);
  const localDistanceBetween = (
    anchor: VRMHumanBoneName,
    a: THREE.Vector3 | null,
    b: THREE.Vector3 | null,
  ): number | undefined => {
    const anchorNode = node(anchor);
    if (!anchorNode || !a || !b) return undefined;
    return anchorNode.worldToLocal(a.clone()).distanceTo(anchorNode.worldToLocal(b.clone()));
  };

  const hips = world("hips");
  const spine = world("spine");
  const neckW = world("neck") ?? world("head");
  const limb = (from: VRMHumanBoneName, to: VRMHumanBoneName, fb: LimbMetric): LimbMetric => {
    const b = world(to);
    const vector = b ? localVector(from, b) : null;
    if (!vector) return fb;
    const len = vector.length();
    const axis = vector.normalize();
    return { len, axis: toVec3(axis) ?? fb.axis };
  };

  const lUpArm = world("leftUpperArm");
  const rUpArm = world("rightUpperArm");
  const lUpLeg = world("leftUpperLeg");
  const rUpLeg = world("rightUpperLeg");
  const lFoot = world("leftFoot");
  const rFoot = world("rightFoot");
  const rigSource: WardrobeMetrics["source"] = ([
    "hips", "spine", "leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm",
    "leftHand", "rightHand", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg",
    "leftFoot", "rightFoot",
  ] as const).every((boneName) => node(boneName)) && neckW
    ? "raw-rig"
    : "partial-rig";

  // 몸통 위 방향(spine 로컬) + 발 앞 방향(해부학: 왼쪽×위 = 앞).
  const upVector = spine && neckW ? localVector("spine", neckW) : null;
  const upLocal = upVector?.normalize() ?? null;
  let footForward = fallback.footForward;
  if (lUpLeg && rUpLeg && hips && neckW && lFoot && rFoot) {
    const leftWorld = lUpLeg.clone().sub(rUpLeg).normalize();
    const upWorld = neckW.clone().sub(hips).normalize();
    const fwdWorld = leftWorld.clone().cross(upWorld).normalize();
    const footLocalDir = (name: VRMHumanBoneName, at: THREE.Vector3): [number, number, number] | null => {
      const n = node(name);
      if (!n) return null;
      const origin = n.worldToLocal(at.clone());
      const tip = n.worldToLocal(at.clone().add(fwdWorld));
      const dir = tip.sub(origin).normalize();
      return Number.isFinite(dir.x) && dir.lengthSq() > 1e-8 ? [dir.x, dir.y, dir.z] : null;
    };
    footForward = {
      left: footLocalDir("leftFoot", lFoot) ?? fallback.footForward.left,
      right: footLocalDir("rightFoot", rFoot) ?? fallback.footForward.right,
    };
  }

  const upperArm: SideMetric = {
    left: limb("leftUpperArm", "leftLowerArm", fallback.upperArm.left),
    right: limb("rightUpperArm", "rightLowerArm", fallback.upperArm.right),
  };
  const lowerArm: SideMetric = {
    left: limb("leftLowerArm", "leftHand", fallback.lowerArm.left),
    right: limb("rightLowerArm", "rightHand", fallback.lowerArm.right),
  };
  const upperLeg: SideMetric = {
    left: limb("leftUpperLeg", "leftLowerLeg", fallback.upperLeg.left),
    right: limb("rightUpperLeg", "rightLowerLeg", fallback.upperLeg.right),
  };
  const lowerLeg: SideMetric = {
    left: limb("leftLowerLeg", "leftFoot", fallback.lowerLeg.left),
    right: limb("rightLowerLeg", "rightFoot", fallback.lowerLeg.right),
  };

  const torso = measureTorsoSilhouette(vrm, { spine: node("spine"), up: upLocal, hips, neck: neckW, leftUpperArm: lUpArm, rightUpperArm: rUpArm });
  const measured = sanitizeWardrobeMetrics({
    spineInHips: measureSpineInHips(node("hips"), node("spine"), upLocal, torso?.forward),
    source: rigSource, torso: torso?.silhouette, torsoForward: torso?.forward,
    shoulderW: localDistanceBetween("spine", lUpArm, rUpArm),
    hipW: localDistanceBetween("hips", lUpLeg, rUpLeg),
    hipsToSpine: spine ? localVector("hips", spine)?.length() : undefined,
    spineToNeck: neckW ? localVector("spine", neckW)?.length() : undefined,
    // Ground height is not represented by a humanoid bone. A lower-leg-relative value remains
    // stable under overall character scale and avoids measuring posed world Y as local geometry.
    ankleH: Math.max(
      0.02,
      (limb("leftLowerLeg", "leftFoot", fallback.lowerLeg.left).len
        + limb("rightLowerLeg", "rightFoot", fallback.lowerLeg.right).len) * 0.1,
    ),
    up: upLocal ? (toVec3(upLocal) ?? undefined) : undefined,
    footForward,
    upperArm,
    lowerArm,
    upperLeg,
    lowerLeg,
    // 팔다리 둘레 실측 — 같은 표면 패스에서 재므로 비율·모프 커밋으로 리그가 재생성될 때마다
    // 함께 다시 재어지고, 새 metrics 객체가 워드로브 재생성(첨부 useMemo)을 그대로 트리거한다.
    limbs: measureLimbProfiles(vrm, { upperArm, lowerArm, upperLeg, lowerLeg }),
  });
  return { ...measured, poseRig: measureStudioVrmGarmentPoseRig(vrm), knitUnderlay: torso?.knitUnderlay };
}

function createGarmentWeaveTexture(fabricId: WardrobeEquip["fabricId"]): THREE.DataTexture | null {
  return createStudioVrmGarmentWeaveNormalTexture(fabricId);
}

function createGarmentMaterial(
  part: GarmentPart,
  itemColor: string,
  fabricId: WardrobeEquip["fabricId"],
  weaveTexture: THREE.DataTexture | null,
  profile: StudioVrmBodyMtoonProfile,
): MToonMaterial {
  return createStudioVrmGarmentMToonMaterial(part, itemColor, fabricId, weaveTexture, profile);
}

function disposeGarmentMaterials(materials: readonly THREE.Material[]) {
  const textures = new Set<THREE.Texture>();
  for (const material of materials) {
    const mtoon = material as MToonMaterial;
    if (mtoon.normalMap) textures.add(mtoon.normalMap);
    disposeStudioVrmGarmentOwnedMatcap(material);
    material.dispose();
  }
  textures.forEach((texture) => texture.dispose());
}

/** 파츠 스펙 목록을 본별 three 그룹으로 조립한다. */
function assembleGarmentGroups(
  parts: GarmentPart[],
  itemColor: string,
  fabricId: WardrobeEquip["fabricId"],
  name: string,
  vrm: VRM,
): Map<WardrobeBone, THREE.Group> {
  const groups = new Map<WardrobeBone, THREE.Group>();
  const profile = sampleStudioVrmBodyMtoonProfile(vrm);
  const weaveTexture = createGarmentWeaveTexture(fabricId);
  for (const part of parts) {
    let group = groups.get(part.bone);
    if (!group) {
      group = new THREE.Group();
      group.name = `${name}:${part.bone}`;
      groups.set(part.bone, group);
    }
    const material = createGarmentMaterial(part, itemColor, fabricId, weaveTexture, profile);
    const geometry = buildStudioVrmGarmentGeometry(part.shape);
    // Preserve analytic seam normals; UV duplicates are not separate cloth surfaces.
    if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    studioVrmGarmentPartMatrix(part).decompose(mesh.position, mesh.quaternion, mesh.scale);
    attachStudioVrmGarmentOutlineMesh(mesh, material, profile);
    group.add(mesh);
  }
  groups.forEach((group) => syncStudioVrmCustomPartToActiveVrm(group, vrm));
  return groups;
}

function collectVrmSourceSkeletonBones(vrm: VRM): Set<THREE.Bone> {
  const bones = new Set<THREE.Bone>();
  vrm.scene.traverse((object) => {
    const skinned = object as THREE.SkinnedMesh;
    if (!skinned.isSkinnedMesh) return;
    skinned.skeleton.bones.forEach((bone) => bones.add(bone));
  });
  return bones;
}

function assembleSkinnedGarment(
  vrm: VRM,
  parts: readonly GarmentPart[],
  itemColor: string,
  fabricId: WardrobeEquip["fabricId"],
  name: string,
) {
  const profile = sampleStudioVrmBodyMtoonProfile(vrm);
  const weaveTexture = createGarmentWeaveTexture(fabricId);
  const materials = parts.map((part) => createGarmentMaterial(part, itemColor, fabricId, weaveTexture, profile));
  const sourceBones = collectVrmSourceSkeletonBones(vrm);
  const built = buildStudioVrmSkinnedGarment({
    name,
    root: vrm.scene,
    parts,
    materials,
    resolveBone: (boneName: StudioVrmGarmentSkinBone) => {
      const node = vrm.humanoid?.getRawBoneNode(boneName as VRMHumanBoneName) ?? null;
      return node && sourceBones.has(node as THREE.Bone) ? node : null;
    },
  });
  if (!built.surface) {
    disposeGarmentMaterials(materials);
  } else {
    paintStudioVrmGarmentSeams(built.surface.mesh.geometry, parts, materials);
    if (materials[0]) attachStudioVrmGarmentOutlineMesh(built.surface.mesh, materials[0], profile);
    if (name === "wardrobe:outer:blazer" && materials[0]) attachStudioVrmBlazerUnderarm(vrm, built.surface.mesh, materials[0]);
    syncStudioVrmCustomPartToActiveVrm(built.surface.mesh, vrm);
  }
  return built;
}

function disposeGarmentObject(group: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const skeletons = new Set<THREE.Skeleton>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh && (mesh as THREE.SkinnedMesh).skeleton) {
      skeletons.add((mesh as THREE.SkinnedMesh).skeleton);
    }
    if (mesh.geometry) geometries.add(mesh.geometry);
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    meshMaterials.forEach((m) => {
      if (!m) return;
      materials.add(m);
      const mtoon = m as MToonMaterial;
      if (mtoon.normalMap) textures.add(mtoon.normalMap);
      disposeStudioVrmGarmentOwnedMatcap(m);
    });
  });
  skeletons.forEach((skeleton) => skeleton.dispose());
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => texture.dispose());
}

const pendingGarmentDisposals = new WeakMap<THREE.Object3D, object>();

function cancelScheduledGarmentDisposal(group: THREE.Object3D) {
  pendingGarmentDisposals.delete(group);
}

function scheduleGarmentDisposal(group: THREE.Object3D) {
  const token = {};
  pendingGarmentDisposals.set(group, token);
  queueMicrotask(() => {
    if (pendingGarmentDisposals.get(group) !== token) return;
    pendingGarmentDisposals.delete(group);
    disposeGarmentObject(group);
  });
}

export interface StudioVrmWardrobeAttachmentProps {
  readonly vrm: VRM;
  readonly slot: WardrobeSlot;
  readonly equip: WardrobeEquip;
  readonly metrics: WardrobeMetrics;
  readonly effectiveFit: number;
  readonly outfit: StudioVrmGarmentFitReport["slots"];
  readonly rigRevision?: number;
  readonly onSurfaceReceipt: (
    slot: WardrobeSlot,
    receipt: StudioVrmWardrobeSurfaceReceipt | null,
  ) => void;
  readonly onAttachmentStatus?: (
    slot: WardrobeSlot,
    itemId: string,
    status: StudioVrmProjectionAttachmentStatus,
  ) => void;
  readonly capturePaused?: boolean;
  readonly onXpbdCaptureSyncChange?: (
    slot: WardrobeSlot,
    sync: StudioVrmWardrobeCaptureSync,
    active: boolean,
  ) => void;
}

/** Selects exactly one authored garment provider before the attachment operation starts. */
export function StudioVrmWardrobeAttachment(props: StudioVrmWardrobeAttachmentProps) {
  const def = wardrobeItemById(props.equip.itemId);
  if (def?.geometrySource === "xpbd-skirt-v1") {
    return (
      <StudioVrmXpbdSkirtAttachment
        vrm={props.vrm}
        slot={props.slot}
        equip={props.equip}
        metrics={props.metrics}
        effectiveFit={props.effectiveFit}
        topologyGeneration={props.rigRevision}
        capturePaused={props.capturePaused}
        onSurfaceReceipt={props.onSurfaceReceipt}
        onAttachmentStatus={props.onAttachmentStatus}
        onCaptureSyncChange={props.onXpbdCaptureSyncChange}
      />
    );
  }
  if (def?.geometrySource === "skinned-procedural-v1") {
    return <StudioVrmSelectedWardrobeAttachment {...props} mode="skinned-procedural-v1" />;
  }
  if (def?.geometrySource === "rigid-procedural") {
    return <StudioVrmSelectedWardrobeAttachment {...props} mode="rigid-procedural" />;
  }
  return null;
}

/**
 * Mounts only the mode selected by the catalog before work starts. A failed skinned build stays
 * unavailable; bone-local rigid geometry is constructed only for an explicit rigid selection.
 */
function StudioVrmSelectedWardrobeAttachment({
  vrm,
  slot,
  equip,
  metrics,
  effectiveFit,
  outfit,
  onSurfaceReceipt,
  onAttachmentStatus,
  mode,
}: StudioVrmWardrobeAttachmentProps & {
  readonly mode: "skinned-procedural-v1" | "rigid-procedural";
}) {
  const adjacent = slot === "top" ? outfit.outer : slot === "outer" ? outfit.top : undefined;
  const neighborId = adjacent?.itemId, neighborFit = adjacent?.effectiveFit;
  const renderable = useMemo(() => {
    const def = wardrobeItemById(equip.itemId);
    if (!def || def.geometrySource !== mode) {
      return { entries: [], receipt: null, complete: false };
    }
    const parts = buildGarmentParts(equip.itemId, metrics, effectiveFit,
      neighborId && neighborFit ? { itemId: neighborId, effectiveFit: neighborFit } : undefined);
    const name = `wardrobe:${def.slot}:${def.id}`;
    if (mode === "skinned-procedural-v1") {
      const built = assembleSkinnedGarment(
        vrm,
        parts,
        def.defaultColor,
        def.defaultFabricId,
        name,
      );
      if (built.surface) {
        return {
          entries: [{
            key: `${equip.itemId}:skinned`,
            node: vrm.scene as THREE.Object3D,
            object: built.surface.mesh as THREE.Object3D,
          }],
          receipt: built.receipt,
          complete: true,
        };
      }
      return {
        entries: [],
        receipt: built.receipt,
        // The skinned selection remains unavailable and renders no rigid substitute.
        complete: false,
      };
    }

    const groups = assembleGarmentGroups(
      parts,
      def.defaultColor,
      def.defaultFabricId,
      `wardrobe:${def.slot}:${def.id}`,
      vrm,
    );
    const entries: { key: string; node: THREE.Object3D; object: THREE.Object3D }[] = [];
    for (const [bone, object] of groups) {
      const boneNode = vrm.humanoid?.getRawBoneNode(bone as VRMHumanBoneName) ?? null;
      if (boneNode) entries.push({ key: `${equip.itemId}:${bone}`, node: boneNode, object });
    }
    return {
      entries,
      receipt: null,
      complete: groups.size > 0 && entries.length === groups.size,
    };
  }, [vrm, equip.itemId, effectiveFit, metrics, mode, neighborId, neighborFit]);
  useStudioVrmWardrobeHair(vrm, metrics, slot, outfit, renderable.complete);

  const entries = renderable.entries;

  useLayoutEffect(() => {
    if (!onAttachmentStatus) return;
    onAttachmentStatus(
      slot,
      equip.itemId,
      renderable.complete ? "ready" : "unavailable",
    );
    return () => onAttachmentStatus(slot, equip.itemId, "detached");
  }, [equip.itemId, onAttachmentStatus, renderable.complete, slot]);

  // 색상·원단·부위별 색·무늬만 바뀔 때는 재질만 제자리에서 갱신한다(포즈·핏·스키닝 표면 유지).
  useStudioVrmGarmentRegionMaterials(entries, equip);

  // GPU 버퍼 정리 — StrictMode의 setup→cleanup→setup에서는 같은 object 폐기를 취소하고,
  // 실제 아이템/색/핏 교체나 언마운트에서만 다음 microtask에 해제한다.
  useEffect(() => {
    entries.forEach((entry) => cancelScheduledGarmentDisposal(entry.object));
    return () => entries.forEach((entry) => scheduleGarmentDisposal(entry.object));
  }, [entries]);

  useEffect(() => {
    onSurfaceReceipt(slot, renderable.receipt);
  }, [onSurfaceReceipt, renderable.receipt, slot]);

  return (
    <>
      {entries.map((entry) => (
        <group key={entry.key}>{createPortal(<primitive object={entry.object} />, entry.node)}</group>
      ))}
    </>
  );
}

/** base pose/tracking과 모든 소품 IK가 끝난 뒤 normalized pose를 raw VRM에 한 번만 전달한다. */
export function StudioVrmRuntimeCommit({
  vrm,
  physicsPreview,
  webcamActive,
  capturePaused = false,
  onCommitFrame,
}: {
  vrm: VRM;
  physicsPreview: boolean;
  webcamActive: boolean;
  capturePaused?: boolean;
  onCommitFrame?: (frame: number) => void;
}) {
  const frameRef = useRef(0);
  useFrame((_, delta) => {
    if (capturePaused) return;
    // 흔들림 미리보기·웹캠 트래킹 중에만 스프링본을 전진시키고, 탭 복귀 폭주는 상한 처리한다.
    const springDelta = webcamActive || physicsPreview
      ? Math.min(delta, PHYSICS_PREVIEW_MAX_DELTA)
      : 0;
    vrm.update(springDelta);
    const frame = frameRef.current;
    frameRef.current += 1;
    onCommitFrame?.(frame);
  }, VRM_FRAME_COMMIT_PRIORITY);
  return null;
}
