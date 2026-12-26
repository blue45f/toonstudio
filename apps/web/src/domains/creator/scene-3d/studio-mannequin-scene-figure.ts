/**
 * Studio 3D 데생 인형 — 인형 한 체의 Three.js 그래프(v5 연속 3본 스키닝 몸통 + 에코르셰 해부학 통합).
 *
 * 스펙(관절 계층 + 프리미티브 + 연속 스키닝 몸통 `THREE.SkinnedMesh` + 에코르셰 근육·능동 굴곡 팽창)으로
 * 관절 그룹·몸 메시·윤곽선·IK 핸들을 만들고, 포즈 적용·읽기·선택 틴트·배치(루트 위치·요)를 담당한다.
 */

import * as THREE from "three";

import { createStudioMannequinJointScaleProjection } from "./perspective/studio-mannequin-joint-scale-projection";
import { readStudioMannequinHandBounds } from "./perspective/studio-mannequin-hand-bounds";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

import { resolveStudioMannequinImportedSkinPickedJoint } from "./imported-rig/studio-mannequin-imported-skin-picking";
import type { QuickExpressionPresetId } from "./studio-3d-tactile-pose-controls";
import { createStudioMannequinFace } from "./studio-mannequin-face";
import {
  buildSplayedHandDigitPrimitives,
  buildStudioMannequinEcorchePrimitives,
  buildStudioMannequinLoftTubes,
  buildStudioMannequinSkinnedTorsoSpec,
  computeStudioMannequinFlexionBulge,
  resolveStudioMannequinSurfaceMode,
  shouldSkipLegacyCoreBodyPrimitive,
  type StudioMannequinFingerSplayMap,
  type StudioMannequinHandState,
  type StudioMannequinSurfaceMode,
} from "./studio-mannequin-ecorche-anatomy";
import {
  STUDIO_MANNEQUIN_CHAIN_IDS,
  clampStudioMannequinFingerPose,
  clampStudioMannequinJointRotation,
  isStudioMannequinJointId,
  type StudioMannequinChainId,
  type StudioMannequinFingerPose,
  type StudioMannequinJointId,
  type StudioMannequinPrimitiveMaterialRole,
  type StudioMannequinSpec,
  type StudioMannequinVec3,
} from "./studio-mannequin-model";
import { buildStudioMannequinPalmLoft } from "./studio-mannequin-hand-geometry";
import { haveSameStudioMannequinBodyParams, normalizeStudioMannequinPose, type StudioMannequinPose } from "./studio-mannequin-poses";
import {
  buildStudioMannequinLoftGeometry,
  buildStudioMannequinSkinnedTorsoGeometry,
} from "./studio-mannequin-overlays";

import type { StudioMannequinMaterialPalette } from "./studio-mannequin-scene-materials";

export type StudioMannequinFigureId = "lead" | "partner";

export interface StudioMannequinEffectorHandleUserData {
  studioMannequinChainId: StudioMannequinChainId;
  studioMannequinFigureId: StudioMannequinFigureId;
}

export interface StudioMannequinBodyMeshUserData {
  studioMannequinJointId: StudioMannequinJointId;
  studioMannequinMaterialRole: StudioMannequinPrimitiveMaterialRole;
  studioMannequinFigureId: StudioMannequinFigureId;
  studioMannequinDynamicBulge?: "leftBicep" | "rightBicep" | "leftCalf" | "rightCalf" | "leftGlute" | "rightGlute";
  studioMannequinRestScale?: StudioMannequinVec3;
  studioMannequinTorsoSkinned?: boolean;
}

export interface StudioMannequinFigureEcorcheState {
  readonly expression?: QuickExpressionPresetId;
  readonly surfaceMode: StudioMannequinSurfaceMode;
  readonly pectoralVolume: number;
  readonly muscleDefinition: number;
  readonly fingerPose?: StudioMannequinFingerPose;
  readonly leftSplayDeg?: Partial<StudioMannequinFingerSplayMap>;
  readonly rightSplayDeg?: Partial<StudioMannequinFingerSplayMap>;
}

export interface StudioMannequinFigureMaterials {
  readonly palette: () => StudioMannequinMaterialPalette;
  readonly selected: THREE.Material;
  readonly handle: THREE.Material;
  readonly handleGeometry: THREE.BufferGeometry;
  readonly outline: THREE.Material;
  readonly outlineVisible: (role: StudioMannequinPrimitiveMaterialRole) => boolean;
}

export interface StudioMannequinSceneFigure {
  readonly id: StudioMannequinFigureId;
  readonly root: THREE.Group;
  readonly spec: () => StudioMannequinSpec;
  readonly joints: () => ReadonlyMap<StudioMannequinJointId, THREE.Group>;
  readonly bodyMeshes: () => readonly THREE.Mesh[];
  readonly effectorHandles: () => readonly THREE.Mesh[];
  rebuild(spec: StudioMannequinSpec, pose: StudioMannequinPose): void;
  setFingerSpec(spec: StudioMannequinSpec): void;
  /** 상대의 체형이 같으면 관절 그래프와 카메라를 유지하고 손 메시만 바꾼다. */
  applyPartnerPose(spec: StudioMannequinSpec, pose: StudioMannequinPose, hands?: StudioMannequinHandState): void;
  /** 관절 그래프까지 다시 만들었을 때 true를 돌려준다. */
  setEcorcheState(next: Partial<StudioMannequinFigureEcorcheState>, pose: StudioMannequinPose): boolean;
  getEcorcheState(): StudioMannequinFigureEcorcheState;
  setPerspectiveScales?(gains: ReadonlyMap<StudioMannequinJointId, number>): void;
  getHandCaptureBounds?(side: "left" | "right"): THREE.Box3 | null;
  applyPose(pose: StudioMannequinPose): void;
  readPose(): StudioMannequinPose;
  setSelection(jointId: StudioMannequinJointId | null): void;
  refreshMaterials(): void;
  refreshOutlines(): void;
  setHandlesVisible(visible: boolean): void;
  setPlacement(offset: StudioMannequinVec3, yawRad: number): void;
  dispose(): void;
}

/** 연속 몸통은 삼각형 안에서 보간한 스키닝 가중치로 잡은 부위의 관절을 고른다. */
export function resolveStudioMannequinPickedJoint(hit?: THREE.Intersection): StudioMannequinJointId | null {
  if (!hit) return null;
  const importedJoint = resolveStudioMannequinImportedSkinPickedJoint(hit);
  if (importedJoint !== undefined) return importedJoint;
  const { object, face, barycoord } = hit;
  const joint = object.userData.studioMannequinJointId;
  if (object.userData.studioMannequinTorsoSkinned === true && object instanceof THREE.SkinnedMesh && face && barycoord) {
    // 몸통 빌더의 skinIndex는 모든 정점에서 골반·척추·가슴 순서다.
    const weights = object.geometry.getAttribute("skinWeight");
    const influence = THREE.Triangle.getInterpolatedAttribute(weights, face.a, face.b, face.c, barycoord, new THREE.Vector4());
    if (influence.x >= influence.y && influence.x >= influence.z) return "pelvis";
    return influence.y >= influence.z ? "spine" : "chest";
  }
  return isStudioMannequinJointId(joint) ? joint : null;
}

function toVec3(value: StudioMannequinVec3): THREE.Vector3 {
  return new THREE.Vector3(value[0], value[1], value[2]);
}

const SPLIT_TORSO_TUBE_IDS = new Set(["loft-pelvis-basin", "loft-spine-waist", "loft-chest-ribcage"]);

const LIMB_SOCKET_INTERPENETRATION_JOINTS: ReadonlySet<StudioMannequinJointId> = new Set([
  "spine",
  "neck",
  "leftUpperArm",
  "rightUpperArm",
  "leftLowerArm",
  "rightLowerArm",
  "leftUpperLeg",
  "rightUpperLeg",
  "leftLowerLeg",
  "rightLowerLeg",
]);

function resolveSubdCircumferentialSegments(relativeRadius: number): number {
  const radialSegments = relativeRadius < 0.055 ? 12 : relativeRadius < 0.11 ? 20 : 28;
  return radialSegments < 20 ? 18 : radialSegments < 28 ? 26 : 32;
}

export function resolveStudioMannequinEffectorHandleRadius(spec: StudioMannequinSpec): number {
  return Math.min(spec.headUnit * 0.16, spec.heightM * 0.023);
}

export function createStudioMannequinSceneFigure(input: {
  readonly id: StudioMannequinFigureId;
  readonly spec: StudioMannequinSpec;
  readonly pose: StudioMannequinPose;
  readonly materials: StudioMannequinFigureMaterials;
  readonly initialEcorcheState?: Partial<StudioMannequinFigureEcorcheState>;
}): StudioMannequinSceneFigure {
  const { id, materials } = input;
  const root = new THREE.Group();
  root.name = `studio-mannequin-figure:${id}`;
  let spec = input.spec;
  let ecorcheState: StudioMannequinFigureEcorcheState = {
    expression: id === "lead" ? input.initialEcorcheState?.expression ?? "calm" : "calm",
    surfaceMode: resolveStudioMannequinSurfaceMode(input.initialEcorcheState?.surfaceMode ?? "ecorche"),
    pectoralVolume: input.initialEcorcheState?.pectoralVolume ?? 1,
    muscleDefinition: input.initialEcorcheState?.muscleDefinition ?? 1,
    fingerPose: input.initialEcorcheState?.fingerPose,
    leftSplayDeg: input.initialEcorcheState?.leftSplayDeg,
    rightSplayDeg: input.initialEcorcheState?.rightSplayDeg,
  };
  let joints = new Map<StudioMannequinJointId, THREE.Group>();
  let jointScaleProjection = createStudioMannequinJointScaleProjection(joints);
  let bodyMeshes: THREE.Mesh[] = [];
  let face: ReturnType<typeof createStudioMannequinFace> | null = null;
  const digits = new Map<"left" | "right", { key: string; meshes: Set<THREE.Mesh> }>();
  let outlineMeshes: THREE.Mesh[] = [];
  let effectorHandles: THREE.Mesh[] = [];
  let torsoBones: [THREE.Bone, THREE.Bone, THREE.Bone] | null = null;
  let torsoMesh: THREE.SkinnedMesh | null = null;
  let torsoSkeleton: THREE.Skeleton | null = null;
  let torsoOutlineOwnGeometry: THREE.BufferGeometry | null = null;
  let pelvisRestOffset = new THREE.Vector3();
  let selectedJointId: StudioMannequinJointId | null = null;

  function disposeGraph(): void {
    face = null;
    digits.clear();
    for (const outline of outlineMeshes) outline.removeFromParent();
    outlineMeshes = [];
    if (torsoOutlineOwnGeometry) {
      torsoOutlineOwnGeometry.dispose();
      torsoOutlineOwnGeometry = null;
    }
    if (torsoSkeleton) {
      torsoSkeleton.dispose();
      torsoSkeleton = null;
    }
    torsoBones = null;
    torsoMesh = null;
    for (const mesh of bodyMeshes) {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    for (const handle of effectorHandles) handle.removeFromParent();
    bodyMeshes = [];
    effectorHandles = [];
    for (const group of joints.values()) group.removeFromParent();
    joints = new Map();
    root.clear();
  }

  function syncTorsoBones(): void {
    if (!torsoBones) return;
    const pelvisGroup = joints.get("pelvis");
    const spineGroup = joints.get("spine");
    const chestGroup = joints.get("chest");
    if (pelvisGroup) {
      torsoBones[0].position.copy(pelvisGroup.position);
      torsoBones[0].rotation.copy(pelvisGroup.rotation);
      torsoBones[0].scale.copy(pelvisGroup.scale);
    }
    if (spineGroup) { torsoBones[1].rotation.copy(spineGroup.rotation); torsoBones[1].scale.copy(spineGroup.scale); }
    if (chestGroup) { torsoBones[2].rotation.copy(chestGroup.rotation); torsoBones[2].scale.copy(chestGroup.scale); }
    torsoBones[0].updateWorldMatrix(true, true);
    if (torsoMesh && (torsoMesh.boundingSphere || torsoMesh.boundingBox)) {
      // 피킹이나 프레이밍에서 이미 읽은 경계만 갱신한다. 경계 상자로부터 경계구를 구하면 정점을 다시 순회할 필요가 없다.
      torsoMesh.updateMatrixWorld(true);
      if (torsoMesh.boundingBox) {
        torsoMesh.computeBoundingBox();
        if (torsoMesh.boundingSphere) torsoMesh.boundingBox.getBoundingSphere(torsoMesh.boundingSphere);
      } else torsoMesh.computeBoundingSphere();
    }
  }

  function attachBodyMesh(
    jointGroup: THREE.Group,
    mesh: THREE.Mesh,
    jointId: StudioMannequinJointId,
    materialRole: StudioMannequinPrimitiveMaterialRole,
    dynamicBulge?: StudioMannequinBodyMeshUserData["studioMannequinDynamicBulge"],
  ): THREE.Mesh {
    const restScale: StudioMannequinVec3 = [mesh.scale.x, mesh.scale.y, mesh.scale.z];
    Object.assign(mesh.userData as StudioMannequinBodyMeshUserData, {
      studioMannequinJointId: jointId,
      studioMannequinMaterialRole: materialRole,
      studioMannequinFigureId: id,
      ...(dynamicBulge ? { studioMannequinDynamicBulge: dynamicBulge, studioMannequinRestScale: restScale } : {}),
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    jointGroup.add(mesh);
    bodyMeshes.push(mesh);

    const outline = new THREE.Mesh(mesh.geometry, materials.outline);
    outline.position.copy(mesh.position);
    outline.quaternion.copy(mesh.quaternion);
    outline.scale.copy(mesh.scale).multiplyScalar(1.026);
    Object.assign(outline.userData as StudioMannequinBodyMeshUserData, {
      studioMannequinJointId: jointId,
      studioMannequinMaterialRole: materialRole,
      studioMannequinFigureId: id,
      ...(dynamicBulge ? { studioMannequinDynamicBulge: dynamicBulge, studioMannequinRestScale: [outline.scale.x, outline.scale.y, outline.scale.z] } : {}),
    });
    outline.visible = materials.outlineVisible(materialRole);
    outline.castShadow = false;
    outline.receiveShadow = false;
    outline.renderOrder = -1;
    jointGroup.add(outline);
    outlineMeshes.push(outline);
    return outline;
  }

  function buildPrimitiveMesh(primitive: StudioMannequinSpec["primitives"][number]): THREE.Mesh {
    const role = primitive.materialRole ?? "body";
    const material = materials.palette()[role];
    let mesh: THREE.Mesh;
    if (primitive.kind === "sphere" && primitive.handPart === "palm") {
      const geometry = buildStudioMannequinLoftGeometry(buildStudioMannequinPalmLoft(primitive.jointId, primitive.radius / 0.34));
      mesh = new THREE.Mesh(geometry, material);
    } else if (primitive.kind === "sphere") {
      const relativeRadius = primitive.radius / Math.max(0.001, spec.headUnit);
      const widthSegments = relativeRadius < 0.055 ? 20 : relativeRadius < 0.11 ? 28 : 40;
      const heightSegments = relativeRadius < 0.055 ? 16 : relativeRadius < 0.11 ? 20 : 28;
      mesh = new THREE.Mesh(
        new THREE.SphereGeometry(primitive.radius, widthSegments, heightSegments),
        material,
      );
      mesh.position.copy(toVec3(primitive.center));
      if (primitive.scale) mesh.scale.copy(toVec3(primitive.scale));
    } else if (primitive.kind === "box") {
      const minimumSize = Math.min(...primitive.size);
      const radius = Math.min(minimumSize * 0.24, spec.headUnit * 0.08);
      mesh = new THREE.Mesh(
        new RoundedBoxGeometry(
          primitive.size[0],
          primitive.size[1],
          primitive.size[2],
          5,
          Math.max(0.001, radius),
        ),
        material,
      );
      mesh.position.copy(toVec3(primitive.center));
    } else {
      const from = toVec3(primitive.from);
      const to = toVec3(primitive.to);
      const segment = new THREE.Vector3().subVectors(to, from);
      const segmentLength = segment.length();
      const endRadius = primitive.endRadius;
      const hasAnatomicalTaper = typeof endRadius === "number"
        && Number.isFinite(endRadius)
        && endRadius > 0
        && Math.abs(endRadius - primitive.radius) > 1e-6;
      const relativeRadius = primitive.radius / Math.max(0.001, spec.headUnit);
      const radialSegments = resolveSubdCircumferentialSegments(relativeRadius);
      const middleLength = Math.max(0.001, segmentLength - primitive.radius * 2);
      const minTaperRadius = hasAnatomicalTaper ? Math.min(primitive.radius, endRadius) : primitive.radius;
      const interpenetration =
        hasAnatomicalTaper
        && role === "body"
        && LIMB_SOCKET_INTERPENETRATION_JOINTS.has(primitive.jointId)
          ? Math.min(segmentLength * 0.08, minTaperRadius * 0.24, 0.01)
          : 0;
      const geometry = hasAnatomicalTaper
        ? new THREE.CylinderGeometry(
            endRadius,
            primitive.radius,
            Math.max(0.001, segmentLength + interpenetration * 2),
            radialSegments,
            6,
            false,
          )
        : new THREE.CapsuleGeometry(
            primitive.radius,
            middleLength,
            relativeRadius < 0.055 ? 6 : 10,
            radialSegments,
          );
      if (primitive.handPart === "fingertip" && geometry instanceof THREE.CylinderGeometry && endRadius) {
        // 말단의 마지막 단면을 둥글게 좁혀 잘린 원통처럼 보이지 않게 한다.
        const position = geometry.getAttribute("position");
        for (let i = 0; i < position.count; i += 1) {
          const distanceToTip = segmentLength * 0.5 - position.getY(i);
          if (distanceToTip >= endRadius) continue;
          const t = Math.max(0, distanceToTip / endRadius);
          const scale = Math.sqrt(t * (2 - t));
          position.setXYZ(i, position.getX(i) * scale, position.getY(i), position.getZ(i) * scale);
        }
        geometry.computeVertexNormals();
      }
      mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(from).addScaledVector(segment, 0.5);
      if (segmentLength > 1e-9) {
        mesh.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          segment.clone().normalize(),
        );
      }
    }
    mesh.name = `studio-mannequin-part:${primitive.jointId}:${role}`;
    return mesh;
  }

  function applyDynamicBulgeScales(pose: StudioMannequinPose): void {
    if (ecorcheState.surfaceMode === "standard") return;
    const bulge = computeStudioMannequinFlexionBulge(pose, ecorcheState.muscleDefinition);
    const applyToList = (list: THREE.Mesh[]) => {
      for (const mesh of list) {
        const ud = mesh.userData as StudioMannequinBodyMeshUserData;
        if (!ud.studioMannequinDynamicBulge || !ud.studioMannequinRestScale) continue;
        const factor =
          ud.studioMannequinDynamicBulge === "leftBicep"
            ? bulge.leftBicepScale
            : ud.studioMannequinDynamicBulge === "rightBicep"
              ? bulge.rightBicepScale
              : ud.studioMannequinDynamicBulge === "leftCalf"
                ? bulge.leftCalfScale
                : ud.studioMannequinDynamicBulge === "rightCalf"
                  ? bulge.rightCalfScale
                  : ud.studioMannequinDynamicBulge === "leftGlute"
                    ? bulge.leftGluteScale
                    : bulge.rightGluteScale;
        mesh.scale.set(
          ud.studioMannequinRestScale[0] * Math.sqrt(factor),
          ud.studioMannequinRestScale[1],
          ud.studioMannequinRestScale[2] * factor,
        );
      }
    };
    applyToList(bodyMeshes);
    applyToList(outlineMeshes);
  }

  function applySelectionTint(): void {
    const palette = materials.palette();
    for (const mesh of bodyMeshes) {
      const userData = mesh.userData as StudioMannequinBodyMeshUserData;
      const isTorsoMatch =
        userData.studioMannequinTorsoSkinned === true &&
        (selectedJointId === "pelvis" || selectedJointId === "spine" || selectedJointId === "chest");
      mesh.material =
        isTorsoMatch || (userData.studioMannequinJointId === selectedJointId && userData.studioMannequinMaterialRole !== "eye")
          ? materials.selected
          : palette[userData.studioMannequinMaterialRole];
    }
  }

  function applyOutlineVisibility(): void {
    for (const outline of outlineMeshes) {
      const role = (outline.userData as StudioMannequinBodyMeshUserData).studioMannequinMaterialRole;
      outline.visible = materials.outlineVisible(role);
    }
  }

  function applyPose(pose: StudioMannequinPose): void {
    for (const jointSpec of spec.joints) {
      const group = joints.get(jointSpec.id);
      if (!group) continue;
      const rotation = clampStudioMannequinJointRotation(
        jointSpec.id,
        pose.joints[jointSpec.id] ?? [0, 0, 0],
      );
      group.rotation.set(rotation[0], rotation[1], rotation[2]);
    }
    joints.get("pelvis")?.position.set(
      pelvisRestOffset.x + pose.pelvisOffset[0],
      pelvisRestOffset.y + pose.pelvisOffset[1],
      pelvisRestOffset.z + pose.pelvisOffset[2],
    );
    syncTorsoBones();
    applyDynamicBulgeScales(pose);
  }

  function readPose(): StudioMannequinPose {
    const jointRotations: Partial<Record<StudioMannequinJointId, StudioMannequinVec3>> = {};
    for (const jointSpec of spec.joints) {
      const group = joints.get(jointSpec.id);
      if (!group) continue;
      jointRotations[jointSpec.id] = [group.rotation.x, group.rotation.y, group.rotation.z];
    }
    const pelvis = joints.get("pelvis");
    const pelvisOffset: StudioMannequinVec3 = pelvis
      ? [
          pelvis.position.x - pelvisRestOffset.x,
          pelvis.position.y - pelvisRestOffset.y,
          pelvis.position.z - pelvisRestOffset.z,
        ]
      : [0, 0, 0];
    return normalizeStudioMannequinPose({ joints: jointRotations, pelvisOffset });
  }

  function detectDynamicBulgeTag(
    primitive: StudioMannequinSpec["primitives"][number],
  ): StudioMannequinBodyMeshUserData["studioMannequinDynamicBulge"] | undefined {
    if (primitive.kind !== "sphere" || primitive.materialRole !== "body") return undefined;
    if (primitive.jointId === "leftUpperArm" && primitive.center[2] > 0.01) return "leftBicep";
    if (primitive.jointId === "rightUpperArm" && primitive.center[2] > 0.01) return "rightBicep";
    if (primitive.jointId === "leftLowerLeg" && primitive.center[2] < -0.01) return "leftCalf";
    if (primitive.jointId === "rightLowerLeg" && primitive.center[2] < -0.01) return "rightCalf";
    if (primitive.jointId === "pelvis" && primitive.center[2] < -0.05) {
      return primitive.center[0] >= 0 ? "leftGlute" : "rightGlute";
    }
    return undefined;
  }

  function mountContinuousSkinnedTorso(): void {
    const torsoSpec = buildStudioMannequinSkinnedTorsoSpec(spec, {
      surfaceMode: ecorcheState.surfaceMode,
      pectoralVolume: ecorcheState.pectoralVolume,
      muscleDefinition: ecorcheState.muscleDefinition,
    });
    if (!torsoSpec) return;

    const bPelvis = new THREE.Bone();
    const bSpine = new THREE.Bone();
    const bChest = new THREE.Bone();
    bPelvis.position.copy(toVec3(torsoSpec.boneOffsets[0]));
    bSpine.position.copy(toVec3(torsoSpec.boneOffsets[1]));
    bChest.position.copy(toVec3(torsoSpec.boneOffsets[2]));
    bPelvis.add(bSpine);
    bSpine.add(bChest);
    root.add(bPelvis);

    const y0 = torsoSpec.boneOffsets[0][1];
    const y1 = y0 + torsoSpec.boneOffsets[1][1];
    const y2 = y1 + torsoSpec.boneOffsets[2][1];
    const boneInverses = [
      new THREE.Matrix4().makeTranslation(0, -y0, 0),
      new THREE.Matrix4().makeTranslation(0, -y1, 0),
      new THREE.Matrix4().makeTranslation(0, -y2, 0),
    ];
    torsoBones = [bPelvis, bSpine, bChest];
    torsoSkeleton = new THREE.Skeleton(torsoBones, boneInverses);

    const bodyGeom = buildStudioMannequinSkinnedTorsoGeometry(torsoSpec, 0);
    const skinnedMesh = new THREE.SkinnedMesh(bodyGeom, materials.palette()[torsoSpec.materialRole]);
    skinnedMesh.name = `studio-mannequin-loft:${torsoSpec.id}`;
    skinnedMesh.frustumCulled = false;
    skinnedMesh.castShadow = true;
    skinnedMesh.receiveShadow = true;
    skinnedMesh.bind(torsoSkeleton, new THREE.Matrix4());
    Object.assign(skinnedMesh.userData as StudioMannequinBodyMeshUserData, {
      studioMannequinJointId: "chest",
      studioMannequinMaterialRole: torsoSpec.materialRole,
      studioMannequinFigureId: id,
      studioMannequinTorsoSkinned: true,
    });
    torsoMesh = skinnedMesh;
    root.add(skinnedMesh);
    bodyMeshes.push(skinnedMesh);

    torsoOutlineOwnGeometry = buildStudioMannequinSkinnedTorsoGeometry(torsoSpec, 0.0055 * spec.headUnit);
    const skinnedOutline = new THREE.SkinnedMesh(torsoOutlineOwnGeometry, materials.outline);
    skinnedOutline.frustumCulled = false;
    skinnedOutline.castShadow = false;
    skinnedOutline.receiveShadow = false;
    skinnedOutline.renderOrder = -1;
    skinnedOutline.bind(torsoSkeleton, new THREE.Matrix4());
    Object.assign(skinnedOutline.userData as StudioMannequinBodyMeshUserData, {
      studioMannequinJointId: "chest",
      studioMannequinMaterialRole: torsoSpec.materialRole,
      studioMannequinFigureId: id,
      studioMannequinTorsoSkinned: true,
    });
    const role = torsoSpec.materialRole;
    skinnedOutline.visible = materials.outlineVisible(role);
    root.add(skinnedOutline);
    outlineMeshes.push(skinnedOutline);
  }

  function syncDigits(): void {
    const resolved = clampStudioMannequinFingerPose(ecorcheState.fingerPose ?? spec.fingerPose);
    const length = 0.085 * spec.heightM * spec.params.armLength * (spec.params.handScale ?? 1);
    for (const side of ["left", "right"] as const) {
      const jointId = side === "left" ? "leftHand" : "rightHand";
      const group = joints.get(jointId);
      if (!group) continue;
      const spread = side === "left" ? ecorcheState.leftSplayDeg : ecorcheState.rightSplayDeg;
      const key = JSON.stringify([length, resolved[side], spread]);
      const previous = digits.get(side);
      if (previous?.key === key) continue;
      if (previous) {
        bodyMeshes = bodyMeshes.filter((mesh) => {
          if (!previous.meshes.has(mesh)) return true;
          mesh.geometry.dispose();
          return false;
        });
        outlineMeshes = outlineMeshes.filter((mesh) => !previous.meshes.has(mesh));
        for (const mesh of previous.meshes) mesh.removeFromParent();
      }
      const meshes = new Set<THREE.Mesh>();
      for (const part of buildSplayedHandDigitPrimitives(jointId, length, side === "left" ? 1 : -1, resolved[side], spread)) {
        const mesh = buildPrimitiveMesh(part);
        meshes.add(mesh);
        meshes.add(attachBodyMesh(group, mesh, jointId, part.materialRole ?? "body"));
      }
      digits.set(side, { key, meshes });
    }
  }

  function rebuild(nextSpec: StudioMannequinSpec, pose: StudioMannequinPose): void {
    spec = nextSpec;
    disposeGraph();
    for (const jointSpec of spec.joints) {
      const group = new THREE.Group();
      group.name = `studio-mannequin-joint:${jointSpec.id}`;
      group.position.copy(toVec3(jointSpec.offset));
      const parent = jointSpec.parentId ? joints.get(jointSpec.parentId) : null;
      (parent ?? root).add(group);
      joints.set(jointSpec.id, group);
      if (jointSpec.id === "pelvis") pelvisRestOffset = toVec3(jointSpec.offset);
    }
    jointScaleProjection = createStudioMannequinJointScaleProjection(joints);

    let hasEyeGuides = false;
    for (const primitive of spec.primitives) {
      // 눈의 기준점은 포즈 추출용 스펙에 남기고, 화면과 장면 전송에는 실제 표면에 붙은 얼굴만 쓴다.
      if (primitive.jointId === "head" && primitive.materialRole === "eye") {
        hasEyeGuides = true;
        continue;
      }
      if (primitive.handPart === "digit" || primitive.handPart === "fingertip"
        || shouldSkipLegacyCoreBodyPrimitive(primitive, ecorcheState.surfaceMode)) continue;
      const jointGroup = joints.get(primitive.jointId);
      if (!jointGroup) continue;
      const mesh = buildPrimitiveMesh(primitive);
      attachBodyMesh(jointGroup, mesh, primitive.jointId, primitive.materialRole ?? "body");
    }

    syncDigits();

    if (ecorcheState.surfaceMode !== "standard") {
      mountContinuousSkinnedTorso();

      const loftTubes = buildStudioMannequinLoftTubes(spec, {
        surfaceMode: ecorcheState.surfaceMode,
        pectoralVolume: ecorcheState.pectoralVolume,
        muscleDefinition: ecorcheState.muscleDefinition,
      });
      for (const tube of loftTubes) {
        if (SPLIT_TORSO_TUBE_IDS.has(tube.id)) continue;
        const jointGroup = joints.get(tube.jointId);
        if (!jointGroup) continue;
        const geometry = buildStudioMannequinLoftGeometry(tube);
        const mesh = new THREE.Mesh(geometry, materials.palette()[tube.materialRole]);
        mesh.name = `studio-mannequin-loft:${tube.id}`;
        attachBodyMesh(jointGroup, mesh, tube.jointId, tube.materialRole);
      }

      const ecorchePrimitives = buildStudioMannequinEcorchePrimitives(spec, {
        surfaceMode: ecorcheState.surfaceMode,
        pectoralVolume: ecorcheState.pectoralVolume,
        muscleDefinition: ecorcheState.muscleDefinition,
      });
      for (const prim of ecorchePrimitives) {
        const jointGroup = joints.get(prim.jointId);
        if (!jointGroup) continue;
        const mesh = buildPrimitiveMesh(prim);
        attachBodyMesh(
          jointGroup,
          mesh,
          prim.jointId,
          prim.materialRole ?? "body",
          detectDynamicBulgeTag(prim),
        );
      }
    }

    const head = joints.get("head");
    const shell = bodyMeshes.find(mesh => mesh.parent === head && mesh.userData.studioMannequinMaterialRole === "body");
    if (hasEyeGuides && head && shell) {
      face = createStudioMannequinFace(shell, spec);
      face.apply(ecorcheState.expression ?? "calm");
      const mesh = new THREE.Mesh(face.geometry, materials.palette().eye);
      mesh.name = "studio-mannequin-face";
      attachBodyMesh(head, mesh, "head", "eye");
      mesh.castShadow = false;
    }

    const handleRadius = resolveStudioMannequinEffectorHandleRadius(spec);
    for (const chainId of STUDIO_MANNEQUIN_CHAIN_IDS) {
      const chain = spec.chains[chainId];
      const effectorGroup = joints.get(chain.effectorJointId);
      if (!effectorGroup) continue;
      const handle = new THREE.Mesh(materials.handleGeometry, materials.handle);
      handle.scale.setScalar(handleRadius);
      handle.renderOrder = 10;
      Object.assign(handle.userData as StudioMannequinEffectorHandleUserData, {
        studioMannequinChainId: chainId,
        studioMannequinFigureId: id,
      });
      effectorGroup.add(handle);
      effectorHandles.push(handle);
    }

    applyPose(pose);
    applySelectionTint();
  }

  rebuild(input.spec, input.pose);

  return {
    id,
    root,
    spec: () => spec,
    joints: () => joints,
    bodyMeshes: () => bodyMeshes,
    effectorHandles: () => effectorHandles,
    rebuild,
    setFingerSpec(nextSpec) {
      spec = nextSpec;
      ecorcheState = { ...ecorcheState, fingerPose: nextSpec.fingerPose };
      syncDigits();
      applySelectionTint();
    },
    applyPartnerPose(nextSpec, pose, hands) {
      if (spec !== nextSpec) {
        ecorcheState = {
          ...ecorcheState, fingerPose: nextSpec.fingerPose,
          leftSplayDeg: hands?.leftSplayDeg, rightSplayDeg: hands?.rightSplayDeg,
        };
        if (!haveSameStudioMannequinBodyParams(spec.params, nextSpec.params)) {
          rebuild(nextSpec, pose);
          return;
        }
        spec = nextSpec;
        syncDigits();
      }
      applyPose(pose);
    },
    setEcorcheState(next, pose) {
      const previous = ecorcheState;
      ecorcheState = {
        ...ecorcheState,
        ...next,
        surfaceMode: resolveStudioMannequinSurfaceMode(next.surfaceMode ?? ecorcheState.surfaceMode),
      };
      if (previous.surfaceMode === ecorcheState.surfaceMode && previous.pectoralVolume === ecorcheState.pectoralVolume
        && previous.muscleDefinition === ecorcheState.muscleDefinition) {
        if (previous.expression !== ecorcheState.expression) {
          face?.apply(ecorcheState.expression ?? "calm");
          if (previous.fingerPose === ecorcheState.fingerPose && previous.leftSplayDeg === ecorcheState.leftSplayDeg
            && previous.rightSplayDeg === ecorcheState.rightSplayDeg) return false;
        }
        syncDigits();
        applySelectionTint();
        return false;
      }
      rebuild(spec, pose);
      return true;
    },
    getEcorcheState: () => ecorcheState,
    getHandCaptureBounds: side => readStudioMannequinHandBounds(bodyMeshes, joints.get(side === "left" ? "leftHand" : "rightHand")),
    setPerspectiveScales(gains) {
      jointScaleProjection.apply(gains);
      syncTorsoBones(); root.updateMatrixWorld(true); torsoSkeleton?.update();
    },
    applyPose,
    readPose,
    setSelection(jointId) {
      selectedJointId = jointId;
      applySelectionTint();
    },
    refreshMaterials: applySelectionTint,
    refreshOutlines: applyOutlineVisibility,
    setHandlesVisible(visible) {
      for (const handle of effectorHandles) handle.visible = visible;
    },
    setPlacement(offset, yawRad) {
      root.position.set(offset[0], offset[1], offset[2]);
      root.rotation.set(0, Number.isFinite(yawRad) ? yawRad : 0, 0);
    },
    dispose() {
      disposeGraph();
      root.removeFromParent();
    },
  };
}
