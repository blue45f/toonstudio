import * as THREE from "three";

import { recomputeAreaWeightedNormalsInto } from "../mesh-topology/editable-mesh-fast-normals";
import {
  attachStudioVrmGarmentOutlineMesh,
  createStudioVrmGarmentMToonMaterial, createStudioVrmGarmentWeaveNormalTexture,
  disposeStudioVrmGarmentOwnedMatcap,
  syncStudioVrmGarmentOutlineColor,
  type StudioVrmBodyMtoonProfile,
} from "./studio-vrm-custom-part-material";
import { applyGarmentRegionMaterial } from "./studio-vrm-garment-region-material";
import type { WardrobeEquip } from "./studio-vrm-wardrobe";
import {
  STUDIO_VRM_XPBD_SKIRT_SELF_COLLISION_ENABLED,
  STUDIO_VRM_XPBD_SKIRT_VERSION,
  type StudioVrmXpbdSkirtKind,
  type StudioVrmXpbdSkirtTopology,
} from "./studio-vrm-xpbd-skirt";
import type { StudioVrmXpbdSkirtDevicePlan, StudioVrmXpbdSkirtDeviceTier } from "./studio-vrm-xpbd-skirt-device";

import type { MToonMaterial } from "@pixiv/three-vrm";

export interface StudioVrmXpbdSkirtSurfaceReceipt {
  readonly kind: "studio-vrm-xpbd-skirt-surface-receipt";
  readonly version: typeof STUDIO_VRM_XPBD_SKIRT_VERSION;
  readonly mode: "xpbd-skirt-v1";
  readonly signature: string;
  readonly garmentKind: StudioVrmXpbdSkirtKind;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly solverIterations: number;
  readonly restToPoseSteps: number;
  readonly deviceTier: StudioVrmXpbdSkirtDeviceTier;
  readonly selfCollisionEnabled: false;
}

type SkirtAppearance = Pick<WardrobeEquip, "color" | "fabricId" | "regions">;

export interface StudioVrmXpbdSkirtSurface {
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, MToonMaterial>;
  readonly geometry: THREE.BufferGeometry;
  readonly material: MToonMaterial;
  readonly skeleton: THREE.Skeleton;
  readonly receipt: StudioVrmXpbdSkirtSurfaceReceipt;
  readonly disposed: boolean;
  readonly retain: () => boolean;
  readonly release: () => void;
  readonly updateMaterial: (equip: SkirtAppearance, onImageReady?: () => void) => void;
  readonly updateTopologyReceipt: (topology: StudioVrmXpbdSkirtTopology) => void;
}

function applySurfaceMaterial(
  mesh: StudioVrmXpbdSkirtSurface["mesh"],
  equip: SkirtAppearance,
  onImageReady?: () => void,
) {
  const { material, geometry } = mesh;
  const previous = material.normalMap;
  const weave = material.userData.studioVrmGarmentFabricId === equip.fabricId
    ? previous as THREE.DataTexture | null
    : createStudioVrmGarmentWeaveNormalTexture(equip.fabricId);
  applyGarmentRegionMaterial({ material, geometry }, equip, weave, onImageReady ? { onImageReady } : {});
  syncStudioVrmGarmentOutlineColor(mesh, material);
  if (previous && previous !== material.normalMap) previous.dispose();
  if (weave && weave !== previous && weave !== material.normalMap) weave.dispose();
}

export function createStudioVrmXpbdSkirtSurface(
  topology: StudioVrmXpbdSkirtTopology,
  color: string,
  fabricId: WardrobeEquip["fabricId"],
  devicePlan: StudioVrmXpbdSkirtDevicePlan,
  profile?: StudioVrmBodyMtoonProfile,
): StudioVrmXpbdSkirtSurface {
  const geometry = new THREE.BufferGeometry();
  const positionArray = new Float32Array(topology.restPositions);
  const indexArray = new Uint32Array(topology.triangleIndices);
  const normalArray = new Float32Array(positionArray.length);
  geometry.setAttribute("position", new THREE.BufferAttribute(positionArray, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(topology.uvs), 2));
  geometry.setIndex(new THREE.BufferAttribute(indexArray, 1));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normalArray, 3));
  const skinIndex = new Uint16Array(topology.particleCount * 4);
  const skinWeight = new Float32Array(topology.particleCount * 4);
  for (let particle = 0; particle < topology.particleCount; particle += 1) {
    skinWeight[particle * 4] = 1;
  }
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  if (!recomputeAreaWeightedNormalsInto(positionArray, indexArray, normalArray)) {
    geometry.computeVertexNormals();
  }

  const weaveNormal = createStudioVrmGarmentWeaveNormalTexture(fabricId);
  const material = createStudioVrmGarmentMToonMaterial(null, color, fabricId, weaveNormal, profile);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  const rootBone = new THREE.Bone();
  rootBone.name = `wardrobe-xpbd:${topology.kind}:surface-root`;
  mesh.add(rootBone);
  const skeleton = new THREE.Skeleton([rootBone]);
  mesh.bind(skeleton);
  mesh.name = `wardrobe:bottom:${topology.kind}:xpbd`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // 자세가 바뀌면 정지 상태의 경계 상자를 벗어날 수 있다.
  mesh.frustumCulled = false;
  mesh.userData.studioVrmXpbdSkirtTopologySha256 = topology.topologySha256;
  const outlineMesh = profile ? attachStudioVrmGarmentOutlineMesh(mesh, material, profile) : null;

  const restToPoseSteps = topology.kind === "pleated"
    ? devicePlan.pleatedRestToPoseSteps
    : devicePlan.longSkirtRestToPoseSteps;
  let receipt: StudioVrmXpbdSkirtSurfaceReceipt = Object.freeze({
    kind: "studio-vrm-xpbd-skirt-surface-receipt",
    version: STUDIO_VRM_XPBD_SKIRT_VERSION,
    mode: "xpbd-skirt-v1",
    signature: `xpbd-skirt-v1:${topology.topologySha256}`,
    garmentKind: topology.kind,
    vertexCount: topology.particleCount,
    triangleCount: topology.triangleCount,
    solverIterations: devicePlan.solverIterations,
    restToPoseSteps,
    deviceTier: devicePlan.tier,
    selfCollisionEnabled: STUDIO_VRM_XPBD_SKIRT_SELF_COLLISION_ENABLED,
  });

  let retainCount = 0;
  let disposalGeneration = 0;
  let disposed = false;
  const disposeNow = () => {
    if (disposed) return;
    disposed = true;
    if (outlineMesh) {
      outlineMesh.removeFromParent();
      const outlineMat = outlineMesh.material as THREE.Material;
      outlineMat.dispose();
    }
    const normalMap = material.normalMap;
    material.normalMap = null;
    normalMap?.dispose();
    disposeStudioVrmGarmentOwnedMatcap(material);
    skeleton.dispose();
    geometry.dispose();
    material.dispose();
  };
  const surface: StudioVrmXpbdSkirtSurface = {
    mesh,
    geometry,
    material,
    skeleton,
    get receipt() { return receipt; },
    updateTopologyReceipt(nextTopology) {
      if (disposed) return;
      receipt = Object.freeze({ ...receipt, signature: `xpbd-skirt-v1:${nextTopology.topologySha256}` });
      mesh.userData.studioVrmXpbdSkirtTopologySha256 = nextTopology.topologySha256;
    },
    get disposed() {
      return disposed;
    },
    retain() {
      if (disposed) return false;
      retainCount += 1;
      disposalGeneration += 1;
      return true;
    },
    release() {
      retainCount = Math.max(0, retainCount - 1);
      if (retainCount > 0 || disposed) return;
      const expectedGeneration = ++disposalGeneration;
      queueMicrotask(() => {
        if (disposed || retainCount > 0 || disposalGeneration !== expectedGeneration) return;
        disposeNow();
      });
    },
    updateMaterial(equip, onImageReady) {
      if (!disposed) applySurfaceMaterial(mesh, equip, onImageReady);
    },
  };
  return surface;
}
