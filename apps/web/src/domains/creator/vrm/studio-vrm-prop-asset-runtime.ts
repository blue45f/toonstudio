import * as THREE from "three";

import {
  applyStudioBg3dRuntimeAssetQuality,
  type StudioBg3dRuntimeAssetQualityInput,
} from "../bg3d/studio-bg3d-runtime-asset-quality";

import { STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS } from "./studio-vrm-painted-prop-revisions";
import { STUDIO_VRM_HAIR_CLIPS } from "./studio-vrm-hair-clips";
import { STUDIO_VRM_PROP_ASSET_REVISIONS } from "./studio-vrm-prop-asset-revisions";
import { STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS } from "./studio-vrm-tripo-prop-revisions";

import { prepareCatalogPropSurface } from "../bg3d/studio-catalog-prop-surface";
import type { PropGltfGeometrySource } from "./studio-vrm-props";

export interface StudioVrmPropAssetAcquireOptions {
  readonly renderer?: StudioBg3dRuntimeAssetQualityInput["renderer"];
  /** 획득 대기만 취소한다. 이미 받은 복제본은 소유자가 release로 해제한다. */
  readonly signal?: AbortSignal;
}

export interface StudioVrmPropAssetLease {
  readonly object: THREE.Object3D;
  readonly released: boolean;
  readonly source: PropGltfGeometrySource;
  /** Idempotent. Detaches this structural clone and releases its cache reservation. */
  release(): void;
}

export interface StudioVrmPropAssetRuntime {
  acquire(
    propId: string,
    source: PropGltfGeometrySource,
    options?: StudioVrmPropAssetAcquireOptions,
  ): Promise<StudioVrmPropAssetLease>;
}

export interface StudioVrmPropAssetRuntimeDependencies {
  loadRoot(url: string, signal: AbortSignal): Promise<THREE.Object3D>;
  cloneRoot(root: THREE.Object3D): Promise<THREE.Object3D>;
  disposeRoot(root: THREE.Object3D): void;
  scheduleCleanup(callback: () => void): void;
}

interface PropAssetCacheEntry {
  readonly url: string;
  readonly controller: AbortController;
  readonly rootPromise: Promise<THREE.Object3D>;
  root: THREE.Object3D | null;
  reservations: number;
  cleanupToken: object | null;
}

// 팩 폴더는 번들에 실제로 넣은 것만 이름으로 허용한다(임의 하위 경로·질의·외부 출처 거부).
const FIRST_PARTY_PROP_GLTF_URL = /^\/assets\/3d\/(?:(?:refined-v8|meshy-painted-v1)\/)?[a-z0-9_-]+\.glb$/u;

function assertFirstPartyPropUrl(url: string): void {
  if (!FIRST_PARTY_PROP_GLTF_URL.test(url)) {
    throw new TypeError(`Unsupported VRM prop GLTF URL: ${url}`);
  }
}

const FITTED_PROP_ASSET_REVISIONS: Readonly<Record<string, string>> = Object.freeze({
  "/assets/3d/everyday_backpack.glb": "c2947da9a8919eb0ca19685a8518ae9abf9324ec5f198d8ebdc904ff81e1d702",
});

const MESHY_PROP_ASSET_REVISIONS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(STUDIO_VRM_HAIR_CLIPS.map(clip => [clip.assetUrl, clip.sha256])),
);

/** Canonical catalogue/cache keys stay stable; the browser request is content-addressed. */
export function studioVrmPropAssetRequestUrl(url: string): string {
  const revision = STUDIO_VRM_PROP_ASSET_REVISIONS[url] ?? STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS[url]
    ?? FITTED_PROP_ASSET_REVISIONS[url] ?? STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS[url] ?? MESHY_PROP_ASSET_REVISIONS[url];
  return revision ? `${url}?v=${revision}` : url;
}

export type StudioVrmPropQualityRenderer = StudioBg3dRuntimeAssetQualityInput["renderer"];

export function applyStudioVrmPropRendererQuality(
  object: THREE.Object3D,
  renderer?: StudioVrmPropQualityRenderer,
): void {
  if (!renderer) return;
  applyStudioBg3dRuntimeAssetQuality(object, { castShadow: true, receiveShadow: true, renderer });
}

function preparePropClone(
  object: THREE.Object3D,
  propId: string,
  renderer?: StudioBg3dRuntimeAssetQualityInput["renderer"],
): void {
  object.name = `prop:${propId}`;
  object.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    if (mesh.geometry && !mesh.geometry.getAttribute("normal")) {
      mesh.geometry.computeVertexNormals();
    }
    // 자세 보정용 복제본도 화면에 표시된 소품과 텍스처를 공유한다.
    // 렌더러가 없으면 복제본의 그림자만 설정하고 공유 텍스처의 필터링은 유지한다.
    if (!renderer) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  applyStudioVrmPropRendererQuality(object, renderer);
}

/**
 * 채색 팩 GLB의 노드·재질 이름(`painted_flower_hairpin` 등)은 파일을 가리키는 내보내기 이름이다. 소품은 캐릭터
 * 장면(`vrm.scene`) 안의 본에 붙고, 사용자 색·헤어 교체·원본 의상 수집·눈 하이라이트는 그 장면의 메시를 이름으로
 * 읽는다. 이름을 남기면 머리핀이 헤어로, 안대가 홍채로, 고양이 귀가 피부로 읽힌다. 캐시 원본에서 한 번 지워
 * 절차형 원본과 같은 이름 없는 그래프로 만든다(구조 복제본은 노드 이름을 복사하고 재질을 공유한다).
 */
function clearPaintedPropExportNames(root: THREE.Object3D): void {
  root.traverse((node) => {
    node.name = "";
    const material = (node as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const entry of Array.isArray(material) ? material : [material]) {
      if (entry) entry.name = "";
    }
  });
}

/** Static GLBs use a structural clone; skinned future props retain independent skeleton bindings. */
export async function cloneStudioVrmPropAssetRoot(root: THREE.Object3D): Promise<THREE.Object3D> {
  let hasSkinnedContent = false;
  root.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh === true) hasSkinnedContent = true;
  });
  if (!hasSkinnedContent) return root.clone(true);
  const { clone } = await import("three/examples/jsm/utils/SkeletonUtils.js");
  return clone(root);
}

function collectMaterialTextures(material: THREE.Material, textures: Set<THREE.Texture>): void {
  for (const value of Object.values(material)) {
    if ((value as THREE.Texture | null)?.isTexture === true) textures.add(value as THREE.Texture);
  }
  const uniforms = (material as THREE.ShaderMaterial).uniforms;
  if (!uniforms) return;
  for (const uniform of Object.values(uniforms)) {
    const value = uniform?.value as THREE.Texture | null | undefined;
    if (value?.isTexture === true) textures.add(value);
  }
}

/** Disposes only the cache-owned source graph after its final structural-clone lease is released. */
export function disposeStudioVrmPropAssetRoot(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.removeFromParent();
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry?.isBufferGeometry === true) geometries.add(mesh.geometry);
    const meshMaterials = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const material of meshMaterials) {
      materials.add(material);
      collectMaterialTextures(material, textures);
    }
    const boneTexture = (mesh as THREE.SkinnedMesh).skeleton?.boneTexture;
    if (boneTexture) textures.add(boneTexture);
  });

  for (const texture of textures) {
    try { texture.dispose(); } catch { /* 다른 GPU 자원도 계속 정리한다. */ }
  }
  for (const material of materials) {
    try { material.dispose(); } catch { /* 다른 GPU 자원도 계속 정리한다. */ }
  }
  for (const geometry of geometries) {
    try { geometry.dispose(); } catch { /* 다른 GPU 자원도 계속 정리한다. */ }
  }
}

/** 개별 장착을 취소해도 같은 파일을 기다리는 다른 손이나 자세 보정은 계속 진행한다. */
function waitForPropRoot(root: Promise<THREE.Object3D>, signal?: AbortSignal) {
  if (!signal) return root;
  return new Promise<THREE.Object3D>((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    void root.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

/**
 * URL마다 cache-owned 원본은 하나만 decode하고, 장면에는 공유 GPU 자원을 가리키는 독립
 * Object3D clone만 넘긴다. 마지막 lease 정리는 microtask로 미뤄 React StrictMode의
 * setup→cleanup→setup 재생이 같은 decode를 재사용할 수 있게 한다.
 */
export function createStudioVrmPropAssetRuntime(
  dependencies: StudioVrmPropAssetRuntimeDependencies,
): StudioVrmPropAssetRuntime {
  const cache = new Map<string, PropAssetCacheEntry>();

  function createEntry(url: string): PropAssetCacheEntry {
    const controller = new AbortController();
    const entry: PropAssetCacheEntry = {
      url,
      controller,
      root: null,
      reservations: 0,
      cleanupToken: null,
      rootPromise: Promise.resolve().then(() => dependencies.loadRoot(url, controller.signal)).then(root => {
        if (root?.isObject3D !== true) throw new TypeError(`Invalid VRM prop GLTF root: ${url}`);
        // 이미 디코딩이 시작됐거나 로더가 중단을 지원하지 않으면 뒤늦게 원본이 도착할 수 있다.
        if (controller.signal.aborted) {
          if (cache.get(url)?.root !== root) dependencies.disposeRoot(root);
          throw controller.signal.reason;
        }
        root.removeFromParent();
        if (Object.hasOwn(STUDIO_VRM_PAINTED_PROP_ASSET_REVISIONS, url)
          || Object.hasOwn(STUDIO_VRM_TRIPO_PROP_ASSET_REVISIONS, url) || Object.hasOwn(MESHY_PROP_ASSET_REVISIONS, url)) clearPaintedPropExportNames(root);
        entry.root = root;
        return root;
      }),
    };
    cache.set(url, entry);
    return entry;
  }

  function scheduleEntryCleanup(entry: PropAssetCacheEntry): void {
    if (entry.reservations !== 0 || entry.cleanupToken) return;
    const token = {};
    entry.cleanupToken = token;
    dependencies.scheduleCleanup(() => {
      if (
        entry.cleanupToken !== token
        || entry.reservations !== 0
        || cache.get(entry.url) !== entry
      ) return;
      entry.cleanupToken = null;
      cache.delete(entry.url);
      if (entry.root) dependencies.disposeRoot(entry.root);
      else entry.controller.abort();
    });
  }

  function releaseReservation(entry: PropAssetCacheEntry): void {
    entry.reservations = Math.max(0, entry.reservations - 1);
    scheduleEntryCleanup(entry);
  }

  return {
    async acquire(propId, source, options) {
      assertFirstPartyPropUrl(source.url);
      const signal = options?.signal;
      signal?.throwIfAborted();
      const entry = cache.get(source.url) ?? createEntry(source.url);
      entry.cleanupToken = null;
      entry.reservations += 1;

      let object: THREE.Object3D;
      try {
        const root = await waitForPropRoot(entry.rootPromise, signal);
        signal?.throwIfAborted();
        object = await dependencies.cloneRoot(root);
        signal?.throwIfAborted();
        if (object?.isObject3D !== true || object === root) {
          throw new TypeError(`Invalid VRM prop GLTF clone: ${source.url}`);
        }
        preparePropClone(object, propId, options?.renderer);
      } catch (error) {
        releaseReservation(entry);
        throw error;
      }

      let released = false;
      return Object.freeze({
        object,
        get released() {
          return released;
        },
        source,
        release() {
          if (released) return;
          released = true;
          object.removeFromParent();
          releaseReservation(entry);
        },
      });
    },
  };
}

let propLoadSequence = 0;

async function loadStudioVrmPropAssetRoot(url: string, signal: AbortSignal): Promise<THREE.Object3D> {
  const [{ GLTFLoader }, { withStudioVrmGltfLoaderCodecs }] = await Promise.all([
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    import("./studio-vrm-gltf-codec-runtime"),
  ]);
  signal.throwIfAborted();
  const manager = new THREE.LoadingManager();
  const request = studioVrmPropAssetRequestUrl(url);
  // Three FileLoader는 닫는 중인 요청까지 URL로 합친다. 서버에 전송되지 않는 조각으로 요청 세대를 나눈다.
  const key = `${request}#prop-${++propLoadSequence}`;
  manager.setURLModifier(candidate => candidate === request ? key : candidate);
  const loader = new GLTFLoader(manager);
  const abort = () => manager.abort();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const gltf = await withStudioVrmGltfLoaderCodecs(loader, { signal }, () => {
      signal.throwIfAborted();
      return loader.loadAsync(request);
    });
    const preparing = prepareCatalogPropSurface(gltf.scene, { catalogAssetUrl: url });
    if (preparing) await preparing;
    if (gltf.animations?.length) gltf.scene.animations = gltf.animations;
    return gltf.scene;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

const defaultStudioVrmPropAssetRuntime = createStudioVrmPropAssetRuntime({
  loadRoot: loadStudioVrmPropAssetRoot,
  cloneRoot: cloneStudioVrmPropAssetRoot,
  disposeRoot: disposeStudioVrmPropAssetRoot,
  // Window.queueMicrotask is receiver-sensitive in Chromium. Keep the host call bound to
  // globalThis instead of storing the native function and invoking it as a dependency method.
  scheduleCleanup: (callback) => globalThis.queueMicrotask(callback),
});

export function acquireStudioVrmPropAsset(
  propId: string,
  source: PropGltfGeometrySource,
  options?: StudioVrmPropAssetAcquireOptions,
): Promise<StudioVrmPropAssetLease> {
  return defaultStudioVrmPropAssetRuntime.acquire(propId, source, options);
}
