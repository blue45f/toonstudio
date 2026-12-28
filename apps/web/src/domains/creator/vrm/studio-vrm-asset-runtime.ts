import * as THREE from "three";

import {
  applyStudioBg3dRuntimeAssetQuality,
  type StudioBg3dRuntimeAssetQualityInput,
} from "../bg3d/studio-bg3d-runtime-asset-quality";

import {
  inspectStudioVrmLicenseAuthority,
  type StudioVrmLicenseAuthority,
} from "./studio-vrm-license-product-gate";
import { prepareStudioVrmPleatFold } from "./studio-vrm-pleat-fold";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { identifyStudioVrmAttachment } from "./studio-vrm-portrait-source";
import { prepareStudioVrmBoneGaze, prepareStudioVrmExpressionContours } from "./studio-vrm-expression-contours";
import { stampStudioVrmTexturePaintMaterialLocator } from "./studio-vrm-texture-paint-binding";
import { isUsableVrmAssetResponse } from "./vrm-library";

import type { StudioVrmGltfCodecRenderer } from "./studio-vrm-gltf-codec-runtime";
import type { VRM } from "@pixiv/three-vrm";

import { resolveAssetUrl } from "@/shared/catalog/catalog-static";

export const STUDIO_VRM_BASE_ROTATION_Y_KEY = "studioVrmBaseRotationY";
export const STUDIO_VRM_HTML_FALLBACK_ERROR =
  "VRM 파일 대신 웹 페이지가 응답했어요. 배포에 해당 .vrm 파일이 포함되어 있는지 확인해 주세요.";

export const STUDIO_VRM_DATA_MISSING_ERROR = "VRM 데이터를 찾지 못했어요.";

/** 서버에 모델 파일이 없을 때. 화면은 `status`로 고른 언어의 안내를 만든다. */
export class StudioVrmAssetMissingError extends Error {
  constructor(readonly status: number) {
    super(`VRM 파일을 찾지 못했어요. (${status})`);
    this.name = "StudioVrmAssetMissingError";
  }
}

/**
 * Which MToon implementation the loaded VRM carries.
 *
 * MToon ships two materials for the same specification. `"webgl-shader"` is `MToonMaterial`, a
 * `ShaderMaterial` that only `WebGLRenderer` can compile. `"webgpu-node"` is `MToonNodeMaterial`,
 * the TSL node port, which only a `WebGPURenderer` can build. There is no material that works on
 * both, so the choice belongs to whoever owns the renderer — never to a default in here.
 */
export type StudioVrmMaterialVariant = "webgl-shader" | "webgpu-node";

export interface StudioVrmAssetLoadOptions {
  /**
   * MToon material class the loader must instantiate. Omitted means MToon's WebGL `ShaderMaterial`.
   *
   * The class is passed in rather than imported here on purpose. `MToonNodeMaterial` lives in
   * `@pixiv/three-vrm/nodes`, which statically imports Three's WebGPU build, and this module is a
   * leaf shared with the VRM poser — importing it from here would put the poser's chunk on the
   * WebGPU graph for a material it never asks for. The caller that owns a WebGPU renderer supplies
   * the class from the approved lazy entry instead.
   */
  readonly mtoonMaterialType?: typeof THREE.Material;
  /**
   * KTX2(BasisU) 텍스처 GPU 트랜스코딩에 사용할 활성 렌더러. 생략 시 Meshopt만 활성화하고
   * KTX2는 안전하게 건너뛴다.
   */
  readonly renderer?: StudioVrmGltfCodecRenderer | null;
  /** 프리셋 전환·언마운트 시 진행 중인 preflight HEAD 요청을 즉시 중단한다. */
  readonly signal?: AbortSignal;
}

export type StudioVrmAssetRuntime = {
  load: (url: string, options?: StudioVrmAssetLoadOptions) => Promise<VRM>;
  dispose: (vrm: VRM) => void;
};

export type StudioVrmAssetRuntimeDependencies = {
  resolveUrl: (url: string) => string;
  preflight: (resolvedUrl: string, signal?: AbortSignal) => Promise<void>;
  loadResolved: (
    resolvedUrl: string,
    mtoonMaterialType: typeof THREE.Material | undefined,
    renderer?: StudioVrmGltfCodecRenderer | null,
  ) => Promise<VRM>;
  prepare: (vrm: VRM, options?: StudioVrmAssetLoadOptions) => void;
  deepDispose: (scene: THREE.Object3D) => Promise<void>;
  fallbackDispose: (scene: THREE.Object3D) => void;
};

type StudioVrmGltfAssociation = Readonly<{
  materials?: number;
}>;

const studioVrmLicenseAuthorityByAsset = new WeakMap<VRM, StudioVrmLicenseAuthority>();

/**
 * Binds the bounded, immutable license receipt to the loaded VRM object. Keeping the authority in
 * a WeakMap avoids trusting mutable scene userData and releases it automatically with the asset.
 */
export function stampStudioVrmAssetLicenseAuthority(
  vrm: VRM,
  gltfJson: unknown,
): StudioVrmLicenseAuthority {
  const authority = inspectStudioVrmLicenseAuthority(gltfJson);
  studioVrmLicenseAuthorityByAsset.set(vrm, authority);
  return authority;
}

export function readStudioVrmAssetLicenseAuthority(
  vrm: VRM | null | undefined,
): StudioVrmLicenseAuthority | null {
  return vrm ? studioVrmLicenseAuthorityByAsset.get(vrm) ?? null : null;
}

const studioVrmMaterialVariantByAsset = new WeakMap<VRM, StudioVrmMaterialVariant>();

/**
 * Records which MToon implementation an asset was built with. A VRM loaded for one renderer can
 * never be shown on the other, so callers that cache or hand assets around need to be able to ask
 * rather than guess from the material class.
 */
export function stampStudioVrmMaterialVariant(
  vrm: VRM,
  variant: StudioVrmMaterialVariant,
): void {
  studioVrmMaterialVariantByAsset.set(vrm, variant);
}

export function readStudioVrmMaterialVariant(
  vrm: VRM | null | undefined,
): StudioVrmMaterialVariant | null {
  return vrm ? studioVrmMaterialVariantByAsset.get(vrm) ?? null : null;
}

/**
 * Keeps GLTFLoader's stable material index after the parser is released. Runtime UUIDs and model
 * names are deliberately not used because neither survives a project round trip reliably.
 */
export function stampStudioVrmGltfMaterialAssociations(
  associations: ReadonlyMap<unknown, StudioVrmGltfAssociation> | null | undefined,
): number {
  if (!associations) return 0;
  let stamped = 0;
  for (const [candidate, association] of associations) {
    const material = candidate as THREE.Material & { readonly isMaterial?: unknown };
    const materialIndex = association?.materials;
    if (
      material?.isMaterial !== true
      || !Number.isSafeInteger(materialIndex)
      || (materialIndex ?? -1) < 0
    ) {
      continue;
    }
    if (stampStudioVrmTexturePaintMaterialLocator(material, materialIndex as number)) {
      stamped += 1;
    }
  }
  return stamped;
}

export function createStudioVrmAssetRuntime(
  dependencies: StudioVrmAssetRuntimeDependencies,
): StudioVrmAssetRuntime {
  return {
    async load(url, options) {
      const resolvedUrl = dependencies.resolveUrl(url);
      if (options?.signal !== undefined) {
        await dependencies.preflight(resolvedUrl, options.signal);
      } else {
        await dependencies.preflight(resolvedUrl);
      }
      const vrm = options?.renderer !== undefined
        ? await dependencies.loadResolved(resolvedUrl, options?.mtoonMaterialType, options.renderer)
        : await dependencies.loadResolved(resolvedUrl, options?.mtoonMaterialType);
      if (options?.renderer !== undefined) {
        dependencies.prepare(vrm, options);
      } else {
        dependencies.prepare(vrm);
      }
      stampStudioVrmMaterialVariant(
        vrm,
        options?.mtoonMaterialType ? "webgpu-node" : "webgl-shader",
      );
      return vrm;
    },
    dispose(vrm) {
      vrm.scene.parent?.remove(vrm.scene);
      void dependencies.deepDispose(vrm.scene).catch(() => {
        dependencies.fallbackDispose(vrm.scene);
      });
    },
  };
}

function isMesh(object: THREE.Object3D): object is THREE.Mesh {
  return (object as THREE.Mesh).isMesh === true;
}

function prepareVrmScene(vrm: VRM, options?: StudioVrmAssetLoadOptions): void {
  vrm.scene.traverse((object) => {
    object.frustumCulled = false;
    if (isMesh(object)) object.receiveShadow = true;
  });
  const renderer = (options?.renderer ?? null) as StudioBg3dRuntimeAssetQualityInput["renderer"];
  applyStudioBg3dRuntimeAssetQuality(vrm.scene, {
    castShadow: true,
    receiveShadow: true,
    ...(renderer ? { renderer } : {}),
    qualityBudget: 1,
  });
  vrm.scene.position.set(0, 0, 0);
  // V3 쿼터니언 복원 후에도 턴테이블의 Y 회전이 루트 기울기와 독립적인 월드 축으로 유지되어야 한다.
  vrm.scene.rotation.reorder("YXZ");
  vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY] = vrm.scene.rotation.y;
}

const VRM_MATERIAL_TEXTURE_SLOTS = [
  "map",
  "normalMap",
  "emissiveMap",
  "bumpMap",
  "roughnessMap",
  "metalnessMap",
  "aoMap",
  "alphaMap",
  "lightMap",
  "envMap",
  "displacementMap",
  "matcap",
  "gradientMap",
  "shadeMultiplyTexture",
  "rimMultiplyTexture",
  "outlineWidthMultiplyTexture",
  "matcapTexture",
  "uvAnimationMaskTexture",
] as const;

function isDisposableTexture(value: unknown): value is THREE.Texture {
  return typeof value === "object"
    && value !== null
    && (value as { readonly isTexture?: unknown }).isTexture === true
    && typeof (value as { readonly dispose?: unknown }).dispose === "function";
}

function collectMaterialTextures(material: THREE.Material, textures: Set<THREE.Texture>): void {
  const record = material as unknown as Record<string, unknown>;
  for (const slot of VRM_MATERIAL_TEXTURE_SLOTS) {
    const candidate = record[slot];
    if (isDisposableTexture(candidate)) textures.add(candidate);
  }
  const uniforms = record.uniforms;
  if (typeof uniforms === "object" && uniforms !== null) {
    for (const uniform of Object.values(uniforms as Record<string, unknown>)) {
      if (typeof uniform === "object" && uniform !== null) {
        const value = (uniform as { readonly value?: unknown }).value;
        if (isDisposableTexture(value)) textures.add(value);
      }
    }
  }
}

/**
 * VRM 씬 그래프의 모든 지오메트리·재질·텍스처(MToon 셰이더 유니폼 포함)를
 * 개별 `try/finally` 격리로 완전 해제한다. 일부 자원 해제가 실패해도 나머지가 누수되지 않는다.
 */
export function disposeStudioVrmSceneGpuResources(scene: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.traverse((object) => {
    if (!isMesh(object)) return;
    if (object.geometry) geometries.add(object.geometry);
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material) continue;
      materials.add(material);
      collectMaterialTextures(material, textures);
    }
  });
  let firstError: unknown = null;
  const disposeSafely = (resource: { dispose: () => void }) => {
    try {
      resource.dispose();
    } catch (error) {
      if (firstError === null) firstError = error;
    }
  };
  try {
    for (const texture of textures) disposeSafely(texture);
  } finally {
    try {
      for (const material of materials) disposeSafely(material);
    } finally {
      for (const geometry of geometries) disposeSafely(geometry);
    }
  }
  if (firstError !== null) throw firstError;
}

function fallbackDisposeVrmScene(scene: THREE.Object3D): void {
  disposeStudioVrmSceneGpuResources(scene);
}

async function preflightVrmUrl(url: string, signal?: AbortSignal): Promise<void> {
  if (typeof globalThis.fetch !== "function" || url.startsWith("blob:") || url.startsWith("data:")) return;
  const response = await globalThis.fetch(
    url,
    signal ? { method: "HEAD", cache: "force-cache", signal } : { method: "HEAD", cache: "force-cache" },
  );
  if (!response.ok) throw new StudioVrmAssetMissingError(response.status);
  if (!isUsableVrmAssetResponse(response)) throw new Error(STUDIO_VRM_HTML_FALLBACK_ERROR);
  // 일부 브라우저는 HEAD에도 빈 스트림을 전달한다. 응답 종료 전에 수거되어 취소되는 일을 막는다.
  if (response.body) await response.arrayBuffer();
}

async function loadResolvedVrm(
  url: string,
  mtoonMaterialType: typeof THREE.Material | undefined,
  renderer?: StudioVrmGltfCodecRenderer | null,
): Promise<VRM> {
  const [
    { GLTFLoader },
    { VRMLoaderPlugin, VRMUtils, MToonMaterialLoaderPlugin },
    { withStudioVrmGltfLoaderCodecs },
    materialType,
  ] = await Promise.all([
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    import("@pixiv/three-vrm"),
    import("./studio-vrm-gltf-codec-runtime"),
    // 타일 출력과 복제에서도 같은 셰이더 보정을 검증할 수 있게 생성 시점부터 등록한다.
    mtoonMaterialType ?? import("../mesh-materials/studio-mtoon-webgl-runtime")
      .then(({ StudioMToonMaterial }) => StudioMToonMaterial),
  ]);
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser, {
    mtoonMaterialPlugin: new MToonMaterialLoaderPlugin(parser, { materialType }),
  }));
  let contentHash: string | undefined;
  const gltf = await withStudioVrmGltfLoaderCodecs(loader, { renderer }, async () => {
    if (!url.startsWith("blob:")) return loader.loadAsync(url);
    // 팀 컷·보관함에서 연 모델도 같은 손목과 눈매를 쓴다. 검증과 파싱에 같은 버퍼를 재사용한다.
    const buffer = await new THREE.FileLoader(loader.manager).setResponseType("arraybuffer").loadAsync(url);
    if (typeof buffer !== "string") contentHash = await identifyStudioVrmAttachment(buffer);
    return loader.parseAsync(buffer, THREE.LoaderUtils.extractUrlBase(url));
  });
  try {
    stampStudioVrmGltfMaterialAssociations(
      (gltf.parser as unknown as {
        readonly associations?: ReadonlyMap<unknown, StudioVrmGltfAssociation>;
      }).associations,
    );
    VRMUtils.combineSkeletons?.(gltf.scene);
    const loadedVrm = gltf.userData.vrm as VRM | undefined;
    if (!loadedVrm) {
      throw new Error(STUDIO_VRM_DATA_MISSING_ERROR);
    }
    stampStudioVrmAssetLicenseAuthority(
      loadedVrm,
      (gltf.parser as unknown as { readonly json?: unknown }).json,
    );
    const source = contentHash ? { contentHash } : { bundledUrl: url };
    prepareStudioVrmPortraitSurface(loadedVrm.scene, source);
    prepareStudioVrmPleatFold(loadedVrm.scene, source, loadedVrm.springBoneManager);
    if (!prepareStudioVrmExpressionContours(loadedVrm)) prepareStudioVrmBoneGaze(loadedVrm);
    if (loadedVrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(loadedVrm);
    return loadedVrm;
  } catch (error) {
    try {
      VRMUtils.deepDispose(gltf.scene);
    } catch {
      try {
        fallbackDisposeVrmScene(gltf.scene);
      } catch {
        // 원 예외를 보존한다.
      }
    }
    throw error;
  }
}

const defaultStudioVrmAssetRuntime = createStudioVrmAssetRuntime({
  resolveUrl: resolveAssetUrl,
  preflight: preflightVrmUrl,
  loadResolved: loadResolvedVrm,
  prepare: prepareVrmScene,
  deepDispose: async (scene) => {
    const { VRMUtils } = await import("@pixiv/three-vrm");
    VRMUtils.deepDispose(scene);
  },
  fallbackDispose: fallbackDisposeVrmScene,
});

export function loadStudioVrmAsset(
  url: string,
  options?: StudioVrmAssetLoadOptions,
): Promise<VRM> {
  return defaultStudioVrmAssetRuntime.load(url, options);
}

export function disposeStudioVrmAsset(vrm: VRM): void {
  defaultStudioVrmAssetRuntime.dispose(vrm);
}
