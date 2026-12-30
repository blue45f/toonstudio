import * as THREE from "three";

import { readStudioBg3dArtworkPropMesh } from "./studio-bg3d-artwork-prop";
import type { StudioBg3dGlbMetrics } from "./studio-bg3d-glb-validation";
import { repairStagePatisserieSurface } from "./studio-stage-patisserie-surface";

const STUDIO_BG3D_RUNTIME_MAX_ANISOTROPY = 16;
const INTERVIEW_ROOM_HASH = "sha256:b1de51174701a866d9cfeca6f06607098bac3f8795c73736d460117ba2d2bb8d";

// 세 배포본의 두 아틀라스는 8비트 normal/ORM의 모든 텍셀이 0 또는 1로 잘렸다.
const DAMAGED_HERO_ATLAS_HASHES = new Map([
  ["ts-bg3d-hero-v2-kr_modern_office_suite-desktop", "sha256:93a8f17c88d3a8f16b2356a30f4f402de115f7bd811e61ef63f3e82f40439203"],
  ["ts-bg3d-hero-v2-kr_hospital_ward_corridor-desktop", "sha256:f8f93f67e62b52d89af2623fe884e736a2b1fd42fda845be2322a545864aab6b"],
  ["ts-bg3d-hero-v2-kr_seoul_subway_train_platform-desktop", "sha256:528fa4fe3b59dbb4614d2495696d7cf7bc0438b02c33b88c3784ac1c826a1f88"],
]);

export interface StudioBg3dRuntimeAssetQualityInput {
  readonly verifiedModel?: {
    readonly id: string;
    readonly contentHash: string;
    readonly validatorMetrics?: Pick<StudioBg3dGlbMetrics, "nodes" | "meshes" | "meshPrimitives" | "materials" | "animations" | "skins">;
  };
  castShadow: boolean;
  receiveShadow: boolean;
  /**
   * Renderer that will draw the asset, used only to read the device anisotropy ceiling.
   *
   * WebGL exposes it under `capabilities`; WebGPU exposes it on the renderer itself. Naming one
   * type would silently fall back to the constant on the other, so both shapes are accepted.
   */
  readonly renderer?:
    | (Partial<THREE.WebGLRenderer> & { getMaxAnisotropy?: () => number })
    | null;
  /** qualityBudget lowers anisotropy only; mesh lighting/casting is still controlled by flags. */
  readonly qualityBudget?: number;
}

function clampQualityBudget(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.max(0.2, Math.min(1, value));
}

function collectMaterialTextures(material: THREE.Material): THREE.Texture[] {
  const textures: THREE.Texture[] = [];

  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) {
      textures.push(value);
    }
  }

  if ((material as THREE.ShaderMaterial).isShaderMaterial === true) {
    const shaderUniforms = (material as THREE.ShaderMaterial).uniforms;
    if (shaderUniforms) {
      for (const uniform of Object.values(shaderUniforms)) {
        const candidate = uniform?.value;
        if (candidate instanceof THREE.Texture) {
          textures.push(candidate);
        }
      }
    }
  }

  return textures;
}

/** 원본의 색 공간·보간·밉맵은 유지하고, 나중에 만든 재질까지 같은 기기 기준을 적용한다. */
export function applyStudioRuntimeTextureSampling(
  textures: Iterable<THREE.Texture>,
  renderer: StudioBg3dRuntimeAssetQualityInput["renderer"],
  qualityBudget?: number,
): void {
  const deviceMax = renderer?.capabilities?.getMaxAnisotropy?.() ?? renderer?.getMaxAnisotropy?.() ?? 1;
  const limit = Number.isFinite(deviceMax) ? Math.min(STUDIO_BG3D_RUNTIME_MAX_ANISOTROPY, deviceMax) : 1;
  const effective = Math.max(1, Math.floor(limit * clampQualityBudget(qualityBudget)));
  for (const texture of textures) {
    if (texture.anisotropy === effective) continue;
    texture.anisotropy = effective;
    texture.needsUpdate = true;
  }
}

export function applyStudioBg3dRuntimeAssetQuality(
  root: THREE.Object3D,
  quality: StudioBg3dRuntimeAssetQualityInput
): void {
  repairStagePatisserieSurface(root, quality.verifiedModel?.contentHash);
  // GLTFLoader는 KHR_materials_unlit도 기본 노출 보정을 켜 둔다. 원화 소품의 단일 무조명 표면만 미리보기와 맞춘다.
  const metrics = quality.verifiedModel?.validatorMetrics;
  if (metrics?.nodes === 1 && metrics.meshes === 1 && metrics.meshPrimitives === 1
    && metrics.materials === 1 && metrics.animations === 0 && metrics.skins === 0) {
    const material = readStudioBg3dArtworkPropMesh(root, "source")?.material;
    if (material instanceof THREE.MeshBasicMaterial && material.map && material.alphaTest > 0 && material.toneMapped) {
      material.toneMapped = false;
      material.needsUpdate = true;
    }
  }
  const repairAtlases = quality.verifiedModel !== undefined
    && DAMAGED_HERO_ATLAS_HASHES.get(quality.verifiedModel.id) === quality.verifiedModel.contentHash;
  const visitedTextures = new Set<THREE.Texture>();

  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if ((mesh as THREE.Mesh).isMesh === true) {
      mesh.castShadow = quality.castShadow;
      mesh.receiveShadow = quality.receiveShadow;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!(material instanceof THREE.Material)) continue;
        // 이 원본은 책상과 벽까지 표면 중앙값이 금속도 0.93·거칠기 0.11이다.
        // 실내 확산광에서도 경계가 보이도록 첫 로드에만 조정하고 원색과 노멀, 사용자가 바꾼 값은 유지한다.
        if (quality.verifiedModel?.contentHash === INTERVIEW_ROOM_HASH && material instanceof THREE.MeshStandardMaterial
          && material.metalness === 1 && material.roughness === 1 && material.map
          && material.roughnessMap && material.roughnessMap === material.metalnessMap) {
          material.metalness = 0.16;
          material.roughnessMap = null;
          material.roughness = 0.72;
          material.needsUpdate = true;
        }
        if (repairAtlases && material instanceof THREE.MeshStandardMaterial
          && (material.name === "01_Arch_Trim_Atlas" || material.name === "02_Wood_Fabric_Atlas")) {
          // 정점 노멀과 원래 색/정점색은 유효하다. 손상된 데이터 맵만 빼고 비금속 무광 표면으로 그린다.
          material.normalMap = null;
          material.aoMap = null;
          material.roughnessMap = null;
          material.metalnessMap = null;
          material.roughness = 1;
          material.metalness = 0;
        }
        for (const texture of collectMaterialTextures(material)) visitedTextures.add(texture);
      }
    }
  });
  applyStudioRuntimeTextureSampling(visitedTextures, quality.renderer, quality.qualityBudget);
}
