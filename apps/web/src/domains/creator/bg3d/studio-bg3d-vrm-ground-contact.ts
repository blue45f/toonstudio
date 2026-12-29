import * as THREE from "three";

import {
  resolveStudioBg3dSharedCharacterGrounding,
  type StudioBg3dSharedCharacterGroundAnchor,
  type StudioBg3dSharedCharacterGroundingResult,
  type StudioBg3dSharedCharacterSurfaceHit,
} from "./studio-bg3d-shared-character-grounding";
import { measureStudioBg3dVrmSoles, type StudioBg3dVrmSoleTarget } from "./studio-bg3d-vrm-sole";

import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";

const DOWN = new THREE.Vector3(0, -1, 0);
const SURFACE_NORMAL = new THREE.Vector3();
const SURFACE_NORMAL_MATRIX = new THREE.Matrix3();
const SURFACE_INSTANCE_MATRIX = new THREE.Matrix4();
const SURFACE_WORLD_MATRIX = new THREE.Matrix4();
const WORLD_POINT = new THREE.Vector3();
const MAX_SURFACE_ABOVE_SUPPORT_METERS = 0.15;
const GROUND_RAY_DISTANCE_METERS = 1.4;

function finiteVector(point: THREE.Vector3): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

export function measureStudioBg3dSharedCharacterGroundAnchors(
  vrm: StudioBg3dVrmSoleTarget,
  includeProjectedShoes: boolean,
): StudioBg3dSharedCharacterGroundAnchor[] {
  return measureStudioBg3dSharedCharacterGroundContact(vrm, includeProjectedShoes).anchors;
}

export function measureStudioBg3dSharedCharacterGroundContact(vrm: StudioBg3dVrmSoleTarget, includeProjectedShoes: boolean) {
  const soles = measureStudioBg3dVrmSoles(vrm, includeProjectedShoes);
  const { bounds } = soles;
  const measuredSkin = new Set<StudioBg3dSharedCharacterGroundAnchor["point"]>();
  const boundsValid = !bounds.isEmpty() && finiteVector(bounds.min) && finiteVector(bounds.max);
  const characterHeight = boundsValid ? Math.max(0.1, bounds.max.y - bounds.min.y) : 1.7;
  const anchors: StudioBg3dSharedCharacterGroundAnchor[] = [];

  const addFoot = (side: "left" | "right") => {
    const sole = soles[side];
    if (sole) {
      const point = sole.point.toArray();
      if (!sole.projected) measuredSkin.add(point);
      anchors.push({ kind: `${side}-foot`, point });
      return;
    }
    const foot = vrm.humanoid?.getRawBoneNode(`${side}Foot`);
    if (!foot) return;
    const footPoint = foot.getWorldPosition(new THREE.Vector3());
    const toes = vrm.humanoid?.getRawBoneNode(`${side}Toes`);
    const toesPoint = toes?.getWorldPosition(new THREE.Vector3()) ?? null;
    const supportPoint = toesPoint && finiteVector(toesPoint) && toesPoint.y < footPoint.y
      ? toesPoint
      : footPoint;
    if (!finiteVector(supportPoint)) return;
    // 발끝 본이 없으면 발목 높이에서 키에 비례한 밑창 두께를 뺀다.
    const soleOffset = toesPoint
      ? THREE.MathUtils.clamp(characterHeight * 0.008, 0.006, 0.025)
      : THREE.MathUtils.clamp(characterHeight * 0.028, 0.02, 0.065);
    anchors.push({
      kind: `${side}-foot`,
      point: [supportPoint.x, supportPoint.y - soleOffset, supportPoint.z],
    });
  };

  addFoot("left");
  addFoot("right");
  if (boundsValid && anchors.length < 3) {
    anchors.push({
      kind: "lower-bound",
      point: [
        (bounds.min.x + bounds.max.x) / 2,
        bounds.min.y,
        (bounds.min.z + bounds.max.z) / 2,
      ],
    });
  }
  if (anchors.length === 0) {
    const rootPoint = vrm.scene.getWorldPosition(new THREE.Vector3());
    anchors.push({ kind: "lower-bound", point: [rootPoint.x, rootPoint.y, rootPoint.z] });
  }
  const supportPoint = selectStudioBg3dSharedCharacterSupportPoint(anchors);
  // 원본의 변형된 밑창은 표면 자체가 기준이다. 덧신과 본 추정값에는 기존 이격을 유지한다.
  return { anchors, supportPoint, soleClearanceMeters: measuredSkin.has(supportPoint) ? 0 : 0.006 };
}

export function selectStudioBg3dSharedCharacterSupportPoint(
  anchors: readonly StudioBg3dSharedCharacterGroundAnchor[],
): StudioBg3dSharedCharacterGroundAnchor["point"] {
  const feet = anchors.filter(({ kind }) => kind !== "lower-bound");
  const candidates = feet.length > 0 ? feet : anchors;
  return [...candidates].sort((left, right) => (
    left.point[1] - right.point[1]
      || (left.kind === "left-foot" ? -1 : right.kind === "left-foot" ? 1 : 0)
  ))[0]!.point;
}

function surfaceIdentity(object: THREE.Object3D, instanceId?: number):
  | { source: "background-surface"; targetEntityId: string }
  | { source: "stage-plane" }
  | null {
  let current: THREE.Object3D | null = object;
  let identity:
    | { source: "background-surface"; targetEntityId: string }
    | { source: "stage-plane" }
    | null = null;
  while (current) {
    // 숨긴 배경의 자식도 광선에 잡히므로 부모까지 확인해 보이지 않는 바닥을 제외한다.
    if (!current.visible) return null;
    if (
      current.userData.studioBg3dSharedCharacterSelection === true
      || current.userData.studioBg3dRendererOverlay === true
    ) return null;
    if (!identity) {
      const resolveInstanceId = current.userData.studioBg3dResolveInstanceId;
      if (typeof resolveInstanceId === "function" && Number.isSafeInteger(instanceId)) {
        try {
          const resolvedId: unknown = resolveInstanceId(instanceId);
          if (typeof resolvedId === "string" && resolvedId.length > 0) {
            identity = { source: "background-surface", targetEntityId: resolvedId };
          }
        } catch {
          return null;
        }
      }
      const entityId = current.userData.studioBg3dEntityId;
      if (!identity && typeof entityId === "string" && entityId.length > 0) {
        identity = { source: "background-surface", targetEntityId: entityId };
      }
      if (!identity && current.userData.studioBg3dGroundSurfaceId === "stage-plane") {
        identity = { source: "stage-plane" };
      }
    }
    current = current.parent;
  }
  return identity;
}

function intersectionUsesVisibleSurfaceMaterial(intersection: THREE.Intersection): boolean {
  const mesh = intersection.object as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const materials = mesh.material;
  const material = Array.isArray(materials)
    ? materials[intersection.face?.materialIndex ?? -1]
    : materials;
  if (!material || material.visible === false) return false;
  return !(material.transparent === true && material.opacity <= 0);
}

export function raycastStudioBg3dSharedCharacterGroundSurface(
  scene: THREE.Scene,
  supportPoint: StudioBg3dSharedCharacterGroundAnchor["point"],
): StudioBg3dSharedCharacterSurfaceHit {
  // 발밑을 재기 직전에 배경의 마지막 이동을 월드 행렬에 반영한다.
  scene.updateMatrixWorld(true);
  const origin = new THREE.Vector3(
    supportPoint[0],
    supportPoint[1] + MAX_SURFACE_ABOVE_SUPPORT_METERS,
    supportPoint[2],
  );
  const raycaster = new THREE.Raycaster(origin, DOWN, 0, GROUND_RAY_DISTANCE_METERS);
  const intersections = raycaster.intersectObjects(scene.children, true);
  for (const intersection of intersections) {
    const identity = surfaceIdentity(intersection.object, intersection.instanceId);
    if (!identity || !intersection.face || !intersectionUsesVisibleSurfaceMaterial(intersection)) {
      continue;
    }
    const instanced = intersection.object as THREE.InstancedMesh;
    let normalWorldMatrix = intersection.object.matrixWorld;
    if (intersection.instanceId !== undefined && instanced.isInstancedMesh) {
      instanced.getMatrixAt(intersection.instanceId, SURFACE_INSTANCE_MATRIX);
      normalWorldMatrix = SURFACE_WORLD_MATRIX.multiplyMatrices(
        instanced.matrixWorld,
        SURFACE_INSTANCE_MATRIX,
      );
    }
    SURFACE_NORMAL
      .copy(intersection.face.normal)
      .applyNormalMatrix(SURFACE_NORMAL_MATRIX.getNormalMatrix(normalWorldMatrix));
    if (!finiteVector(SURFACE_NORMAL) || SURFACE_NORMAL.y < 0.25) continue;
    WORLD_POINT.copy(intersection.point);
    if (!finiteVector(WORLD_POINT)) continue;
    if (WORLD_POINT.y > supportPoint[1] + MAX_SURFACE_ABOVE_SUPPORT_METERS) continue;
    const point = [WORLD_POINT.x, WORLD_POINT.y, WORLD_POINT.z] as const;
    const normal = [SURFACE_NORMAL.x, SURFACE_NORMAL.y, SURFACE_NORMAL.z] as const;
    return identity.source === "background-surface"
      ? { source: identity.source, targetEntityId: identity.targetEntityId, point, normal }
      : { source: identity.source, point, normal };
  }
  return {
    source: "stage-plane",
    point: [supportPoint[0], 0, supportPoint[2]],
    normal: [0, 1, 0],
  };
}

export type GroundContact = ReturnType<typeof measureStudioBg3dSharedCharacterGroundContact>;

export function resolveCurrentAppearanceGrounding(
  contact: GroundContact,
  source: StudioShared3dCharacterSource,
  threeScene: THREE.Scene,
): StudioBg3dSharedCharacterGroundingResult {
  return resolveStudioBg3dSharedCharacterGrounding({
    identity: {
      ...(source.stageId ? { stageId: source.stageId } : {}),
      elementId: source.elementId,
      modelRuntimeKey: source.modelRuntimeKey,
      placementHash: source.placementHash,
    },
    placementY: source.stageTransform.position[1],
    anchors: contact.anchors,
    surfaceHit: raycastStudioBg3dSharedCharacterGroundSurface(threeScene, contact.supportPoint),
    options: { soleClearanceMeters: contact.soleClearanceMeters },
  });
}
