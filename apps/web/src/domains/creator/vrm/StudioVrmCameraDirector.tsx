import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { classifyMeshName } from "./studio-vrm-costume";
import {
  resolveStudioVrmInspectionBounds,
  STUDIO_VRM_FINGER_BASES,
  STUDIO_VRM_FINGER_DISTALS,
  type StudioVrmInspectionLandmarks,
} from "./studio-vrm-inspection-framing";
import { isStudioVrmHairView, resolveStudioVrmPortraitBounds } from "./studio-vrm-portrait-framing";
import { findCameraPreset, findPoseById } from "./studio-vrm-poser-helpers";
import { fitStudioVrmPreviewCamera } from "./studio-vrm-preview-framing";
import { applyCameraPreset, type OrbitLike } from "./StudioVrmPoserTypes";
import { normalizeCameraPresetForVrmForward } from "./vrm-forward-axis-normalizer";

import type { CameraPreset } from "./studio-vrm-poser-catalogs";
import type { VRM } from "@pixiv/three-vrm";

/** One-shot measurement after pose commit, ignoring hidden/off-camera meshes. */
function visibleCharacterBounds(scene: THREE.Object3D, camera: THREE.Camera, hairBounds?: THREE.Box3): THREE.Box3 {
  const bounds = new THREE.Box3();
  const transformed = new THREE.Box3();
  scene.updateWorldMatrix(true, true);
  scene.traverseVisible((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || !camera.layers.test(mesh.layers)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.some((material) => material?.visible && !(material.transparent && material.opacity <= 0))) return;
    if (!mesh.matrixWorld.elements.every(Number.isFinite)) return;
    try {
      const skinned = mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh) {
        skinned.computeBoundingBox();
        if (!skinned.boundingBox) return;
        transformed.copy(skinned.boundingBox).applyMatrix4(mesh.matrixWorld);
      } else {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (!mesh.geometry.boundingBox) return;
        transformed.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      }
      if (transformed.isEmpty() || ![...transformed.min.toArray(), ...transformed.max.toArray()].every(Number.isFinite)) return;
      bounds.union(transformed);
      if (hairBounds && (mesh.userData.toonstudioComponent === "hair" || classifyMeshName(mesh.name).protected === "hair"
        || materials.every(material => material && classifyMeshName(material.name).protected === "hair"))) {
        hairBounds.union(transformed);
      }
    } catch {
      // A malformed imported primitive must not take down the entire preview.
    }
  });
  return bounds;
}

function inspectionHand(presetId: string): "left" | "right" | null {
  return presetId === "inspectLeftHand" ? "left" : presetId === "inspectRightHand" ? "right" : null;
}

function portraitLandmarks(vrm: VRM, presetId: string): StudioVrmInspectionLandmarks {
  const points: Partial<Record<keyof StudioVrmInspectionLandmarks, readonly [number, number, number]>> = {};
  const bones = ["head", "neck", "leftEye", "rightEye", "chest", "leftUpperArm", "rightUpperArm", "hips", "spine", "leftHand", "rightHand", "leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot", "leftToes", "rightToes"] as const;
  const hand = inspectionHand(presetId);
  const joints = hand ? (["LowerArm", ...STUDIO_VRM_FINGER_BASES, ...STUDIO_VRM_FINGER_DISTALS] as const)
    .map((joint) => `${hand}${joint}` as const) : [];
  const position = new THREE.Vector3();
  for (const name of [...bones, ...joints]) {
    // 스킨을 구동하는 실제 본이 체형 조절과 리타기팅 결과를 반영한다.
    const node = vrm.humanoid?.getRawBoneNode(name) ?? vrm.humanoid?.getNormalizedBoneNode(name);
    if (!node) continue;
    node.getWorldPosition(position);
    if (Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z)) {
      points[name] = [position.x, position.y, position.z];
    }
  }
  return points;
}

// 손가락을 구부려도 유지되는 손등의 평면을 실제 월드 관절에서 읽는다.
function handInspectionPreset(preset: CameraPreset, body: THREE.Box3, landmarks: StudioVrmInspectionLandmarks): CameraPreset {
  const side = inspectionHand(preset.id);
  if (!side) return preset;
  const hand = landmarks[`${side}Hand`];
  if (!hand) return preset;
  const wrist = new THREE.Vector3(...hand);
  const size = Math.max(...body.getSize(new THREE.Vector3()).toArray());
  const limits = body.clone().expandByScalar(size * 0.05);
  const bases = STUDIO_VRM_FINGER_BASES.flatMap((joint) => {
    const point = landmarks[`${side}${joint}`];
    if (!point) return [];
    const offset = new THREE.Vector3(...point);
    if (!limits.containsPoint(offset)) return [];
    offset.sub(wrist);
    const length = offset.length();
    return length > size * 0.005 && length < size * 0.12 ? [offset.normalize()] : [];
  });
  if (bases.length < 2) return preset;
  const normal = new THREE.Vector3().crossVectors(bases[0], bases[bases.length - 1]);
  if (normal.lengthSq() < 0.01) return preset;
  normal.normalize();

  // 양면 중 몸통·머리와 팔꿈치가 가리지 않는 쪽을 택한다. 동률이면 모델의 정면을 따른다.
  const front = new THREE.Vector3(...preset.position).sub(new THREE.Vector3(...preset.target)).normalize();
  const outward = front.clone().multiplyScalar(0.2);
  let nearest: THREE.Vector3 | undefined;
  for (const point of [landmarks.hips, landmarks.spine, landmarks.chest, landmarks.neck, landmarks.head]) {
    if (!point) continue;
    const center = new THREE.Vector3(...point);
    if (!limits.containsPoint(center)) continue;
    const away = wrist.clone().sub(center);
    if (!nearest || away.lengthSq() < nearest.lengthSq()) nearest = away;
  }
  if (nearest) outward.add(nearest.normalize());
  const elbow = landmarks[`${side}LowerArm`];
  if (elbow) {
    const joint = new THREE.Vector3(...elbow);
    if (limits.containsPoint(joint)) outward.addScaledVector(wrist.clone().sub(joint).normalize(), 0.5);
  }
  if (normal.dot(outward) < 0) normal.negate();
  // 손바닥이 수평일 때도 월드 수직축과 시선이 겹치지 않게 한다.
  if (Math.abs(normal.y) > 0.99) normal.addScaledVector(front, 0.3);
  return { ...preset, position: normal.toArray(), target: [0, 0, 0] };
}

// 회전·팬·확대·렌즈 조절은 활성 프리셋 이름을 그대로 두므로 실제 구도를 비교한다.
function readCameraFrame(camera: THREE.Camera, orbit: OrbitLike) {
  if (!(camera instanceof THREE.PerspectiveCamera) || !orbit?.target) return null;
  return [
    ...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray(),
    ...orbit.target.toArray(), camera.fov, camera.zoom,
  ];
}

export function CameraDirector({ presetId, poseId, resetNonce, vrm, interactionLocked = false }: {
  presetId: string;
  poseId?: string;
  resetNonce: number;
  vrm?: VRM | null;
  interactionLocked?: boolean;
}) {
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useThree((state) => state.controls) as OrbitLike;
  const pendingRef = useRef<"preset" | "pose" | null>(null);
  const automaticFrame = useRef<number[] | null>(null);
  const preset = findCameraPreset(presetId);
  const wholeBody = presetId === "front" || presetId === "threeQuarter" || presetId === "fullBody";

  useEffect(() => {
    automaticFrame.current = null;
    pendingRef.current = presetId !== "custom" ? "preset" : null;
    if (pendingRef.current) invalidate();
  }, [camera, controls, invalidate, preset, presetId, resetNonce, vrm]);
  useEffect(() => {
    // 모델·시점 전환이나 초기화가 우선이다. 관절·손가락 편집과 추적 프레임은 제외한다.
    if (pendingRef.current === "preset") return;
    pendingRef.current = wholeBody && automaticFrame.current && poseId && findPoseById(poseId) ? "pose" : null;
    if (pendingRef.current) invalidate();
  }, [invalidate, poseId, wholeBody]);
  useEffect(() => {
    if (!interactionLocked && pendingRef.current) invalidate();
  }, [interactionLocked, invalidate]);

  // Measure after base pose (-3), prop IK (-2), grip refinement (-1.5) and raw
  // commit (-1). Resizing a panel or editing a finger is not a framing command.
  // Read mutable Three objects from the current frame, not a useThree snapshot.
  useFrame(({ camera: frameCamera, controls: frameControls, size }) => {
    if (!pendingRef.current || presetId === "custom" || interactionLocked || size.width <= 0 || size.height <= 0) return;
    const reason = pendingRef.current;
    pendingRef.current = null;
    const orbit = frameControls as OrbitLike;
    if (reason === "pose") {
      const previous = automaticFrame.current;
      const current = readCameraFrame(frameCamera, orbit);
      if (!previous || !current?.every((value, i) => Math.abs(value - previous[i]) < 1e-6)) {
        automaticFrame.current = null;
        return;
      }
    }
    // VRM 0.x(+Z)/1.0(-Z) 전방축 보정으로 정면·상반신 카메라 프리셋이 뒤통수를 비추지 않도록 정규화한다.
    const orientedPreset = normalizeCameraPresetForVrmForward(preset, vrm);
    let effectivePreset = orientedPreset;
    let fitDistance: number | null = null;
    let boundsRadius = 0;
    if (vrm?.scene) {
      const hairBox = isStudioVrmHairView(presetId) ? new THREE.Box3() : undefined;
      const box = visibleCharacterBounds(vrm.scene, frameCamera, hairBox);
      const bodyBounds = { min: box.min.toArray() as [number, number, number], max: box.max.toArray() as [number, number, number] };
      const landmarks = portraitLandmarks(vrm, presetId);
      const portrait = resolveStudioVrmInspectionBounds(presetId, bodyBounds, landmarks)
        ?? resolveStudioVrmPortraitBounds(presetId, bodyBounds, landmarks, hairBox && !hairBox.isEmpty()
          ? { min: hairBox.min.toArray(), max: hairBox.max.toArray() } : undefined);
      // 맞춤 거리는 기존 렌즈로 계산한다. 손 관절은 이미 월드 좌표라 전방축 보정을 다시 적용하지 않는다.
      const fitPreset = portrait ? { ...handInspectionPreset(orientedPreset, box, landmarks), id: "fullBody" } : orientedPreset;
      const selectedBounds = portrait ?? bodyBounds;
      const fitted = fitStudioVrmPreviewCamera(fitPreset, selectedBounds, size.width / size.height);
      if (fitted) {
        effectivePreset = { ...orientedPreset, position: fitted.position, target: fitted.target };
        fitDistance = fitted.distance;
        boundsRadius = Math.hypot(...selectedBounds.max.map((value, axis) => value - selectedBounds.min[axis])) / 2;
      } else if (reason === "pose") {
        return;
      } else {
        // Preserve the legacy fallback when the imported rig cannot provide safe landmarks.
        const height = box.max.y - box.min.y;
        if (Number.isFinite(height) && height > 0.3 && height < 10 && Math.abs(height - 1.6) > 0.12) {
          const shift = (height - 1.6) * 0.62;
          const scale = Math.min(1.25, Math.max(0.75, Math.sqrt(height / 1.6)));
          effectivePreset = {
            ...orientedPreset,
            target: [orientedPreset.target[0], Math.max(box.min.y + 0.1, orientedPreset.target[1] + shift), orientedPreset.target[2]],
            position: [orientedPreset.position[0] * scale, Math.max(box.min.y + 0.2, orientedPreset.position[1] + shift), orientedPreset.position[2] * scale],
          };
        }
      }
    }
    const vertical = Math.hypot(effectivePreset.position[0] - effectivePreset.target[0], effectivePreset.position[2] - effectivePreset.target[2]) < 1e-8;
    frameCamera.up.set(0, vertical ? 0 : 1, vertical ? 1 : 0);
    if (frameCamera instanceof THREE.PerspectiveCamera) frameCamera.zoom = 1;
    if (fitDistance !== null) {
      if (orbit) {
        orbit.minDistance = Math.min(orbit.minDistance ?? 1.3, fitDistance * 0.25);
        orbit.maxDistance = Math.max(orbit.maxDistance ?? 5.2, fitDistance * 3);
      }
      if (frameCamera instanceof THREE.PerspectiveCamera) {
        frameCamera.near = Math.min(frameCamera.near, Math.max(0.001, fitDistance * 0.005));
        frameCamera.far = Math.max(frameCamera.far, fitDistance + boundsRadius * 3);
      }
    }
    applyCameraPreset(frameCamera, effectivePreset, invalidate);
    if (orbit?.target) {
      orbit.target.set(...effectivePreset.target);
      orbit.update?.();
    }
    automaticFrame.current = wholeBody && fitDistance !== null ? readCameraFrame(frameCamera, orbit) : null;
  });
  return null;
}
