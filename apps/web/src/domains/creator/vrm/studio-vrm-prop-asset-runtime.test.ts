import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  applyStudioVrmPropRendererQuality,
  cloneStudioVrmPropAssetRoot,
  createStudioVrmPropAssetRuntime,
  disposeStudioVrmPropAssetRoot,
} from "./studio-vrm-prop-asset-runtime";

import type { PropGltfGeometrySource } from "./studio-vrm-props";

const SOURCE: PropGltfGeometrySource = {
  kind: "gltf",
  url: "/assets/3d/cyber_katana.glb",
};

async function flushCleanup(): Promise<void> {
  await new Promise<void>((resolve) => queueMicrotask(resolve));
}

function createSourceRoot() {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(1, 2, 3);
  const texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map: texture });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "authored-mesh";
  root.add(mesh);
  return { geometry, material, mesh, root, texture };
}

describe("Studio VRM prop GLTF asset runtime", () => {
  it("Tripo 소품의 메시와 재질 이름을 캐시 원본에서 제거한다", async () => {
    const source = createSourceRoot();
    source.material.name = "exported-hair";
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot: async () => source.root,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: queueMicrotask,
    });
    const lease = await runtime.acquire("binyeo", { kind: "gltf", url: "/assets/3d/tripo_binyeo.glb" });
    try {
      expect(lease.object.children[0]?.name).toBe("");
      expect(source.material.name).toBe("");
    } finally {
      lease.release();
      await flushCleanup();
    }
  });

  it("keeps the default browser queueMicrotask call bound to its global host", async () => {
    const source = createSourceRoot();
    const pending: VoidFunction[] = [];
    const queueMicrotaskDescriptor = Object.getOwnPropertyDescriptor(globalThis, "queueMicrotask");
    const brandedQueueMicrotask = vi.fn(function (
      this: typeof globalThis,
      callback: VoidFunction,
    ) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      pending.push(callback);
    });

    Object.defineProperty(globalThis, "queueMicrotask", {
      configurable: true,
      value: brandedQueueMicrotask,
      writable: true,
    });
    vi.resetModules();
    vi.doMock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
      GLTFLoader: class MockGltfLoader {
        async loadAsync() {
          return { scene: source.root };
        }
      },
    }));

    try {
      const { acquireStudioVrmPropAsset } = await import("./studio-vrm-prop-asset-runtime");
      const lease = await acquireStudioVrmPropAsset("blender_cyber_katana", SOURCE);

      expect(() => lease.release()).not.toThrow();
      expect(brandedQueueMicrotask).toHaveBeenCalledOnce();
      expect(pending).toHaveLength(1);
      pending.shift()?.();
    } finally {
      vi.doUnmock("three/examples/jsm/loaders/GLTFLoader.js");
      vi.resetModules();
      if (queueMicrotaskDescriptor) {
        Object.defineProperty(globalThis, "queueMicrotask", queueMicrotaskDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, "queueMicrotask");
      }
    }
  });

  it("decodes one cache-owned root and returns independent structural clones", async () => {
    const source = createSourceRoot();
    const loadRoot = vi.fn(async () => source.root);
    const disposeRoot = vi.fn(disposeStudioVrmPropAssetRoot);
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot,
      scheduleCleanup: queueMicrotask,
    });

    const [first, second] = await Promise.all([
      runtime.acquire("blender_cyber_katana", SOURCE),
      runtime.acquire("blender_cyber_katana", SOURCE),
    ]);
    const firstMesh = first.object.getObjectByName("authored-mesh") as THREE.Mesh;
    const secondMesh = second.object.getObjectByName("authored-mesh") as THREE.Mesh;

    expect(loadRoot).toHaveBeenCalledOnce();
    expect(loadRoot).toHaveBeenCalledWith(SOURCE.url, expect.any(AbortSignal));
    expect(first.object).not.toBe(source.root);
    expect(second.object).not.toBe(source.root);
    expect(second.object).not.toBe(first.object);
    expect(first.object.name).toBe("prop:blender_cyber_katana");
    expect(firstMesh.geometry).toBe(source.geometry);
    expect(secondMesh.geometry).toBe(source.geometry);
    expect(firstMesh.material).toBe(source.material);
    expect(secondMesh.material).toBe(source.material);
    expect(firstMesh.castShadow).toBe(true);
    expect(firstMesh.receiveShadow).toBe(true);

    first.release();
    first.release();
    await flushCleanup();
    expect(first.released).toBe(true);
    expect(disposeRoot).not.toHaveBeenCalled();

    second.release();
    await flushCleanup();
    expect(disposeRoot).toHaveBeenCalledOnce();
    expect(disposeRoot).toHaveBeenCalledWith(source.root);
  });

  it("cancels pending source disposal when StrictMode immediately reacquires the same URL", async () => {
    const source = createSourceRoot();
    const loadRoot = vi.fn(async () => source.root);
    const disposeRoot = vi.fn();
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot,
      scheduleCleanup: queueMicrotask,
    });

    const first = await runtime.acquire("blender_cyber_katana", SOURCE);
    first.release();
    const secondPromise = runtime.acquire("blender_cyber_katana", SOURCE);
    const second = await secondPromise;
    await flushCleanup();

    expect(loadRoot).toHaveBeenCalledOnce();
    expect(disposeRoot).not.toHaveBeenCalled();

    second.release();
    await flushCleanup();
    expect(disposeRoot).toHaveBeenCalledOnce();
  });

  it("장착과 자세 보정 중 하나만 취소하면 나머지 요청과 획득한 복제본은 유지한다", async () => {
    const file = Promise.withResolvers<THREE.Object3D>();
    const loadRoot = vi.fn((_url: string, _signal: AbortSignal) => file.promise);
    const disposeRoot = vi.fn();
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot, cloneRoot: cloneStudioVrmPropAssetRoot, disposeRoot, scheduleCleanup: queueMicrotask,
    });
    const attachment = new AbortController(), clearance = new AbortController();
    const first = runtime.acquire("book", SOURCE, { signal: attachment.signal });
    const second = runtime.acquire("book", SOURCE, { signal: clearance.signal });
    const cancelled = expect(first).rejects.toMatchObject({ name: "AbortError" });
    attachment.abort();
    await cancelled;
    await flushCleanup();
    expect(loadRoot).toHaveBeenCalledOnce();
    expect(loadRoot.mock.calls[0]?.[1].aborted).toBe(false);

    const source = createSourceRoot();
    file.resolve(source.root);
    const lease = await second;
    clearance.abort();
    expect(lease.released).toBe(false);
    expect(disposeRoot).not.toHaveBeenCalled();
    lease.release();
    await flushCleanup();
    expect(disposeRoot).toHaveBeenCalledExactlyOnceWith(source.root);
  });

  it.each(["성공", "실패"])("놓고 같은 소품을 다시 들면 늦은 %s 응답이 새 예약과 원본에 영향을 주지 않는다", async outcome => {
    const stale = Promise.withResolvers<THREE.Object3D>();
    const previous = createSourceRoot(), current = createSourceRoot();
    const requests: AbortSignal[] = [];
    const disposeRoot = vi.fn(disposeStudioVrmPropAssetRoot);
    const cloneRoot = vi.fn(cloneStudioVrmPropAssetRoot);
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot: async (_url, signal) => {
        requests.push(signal);
        return requests.length === 1 ? stale.promise : current.root;
      },
      cloneRoot, disposeRoot, scheduleCleanup: queueMicrotask,
    });
    const loading = new AbortController();
    const cancelled = expect(runtime.acquire("smartphone", SOURCE, { signal: loading.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    await flushCleanup();
    loading.abort();
    await cancelled;
    await flushCleanup();
    expect(requests[0]?.aborted).toBe(true);
    const retry = await runtime.acquire("smartphone", SOURCE);
    expect(requests).toHaveLength(2);

    if (outcome === "성공") stale.resolve(previous.root);
    else stale.reject(new Error("늦은 404"));
    await stale.promise.catch(error => expect(error).toHaveProperty("message", "늦은 404"));
    await flushCleanup();
    expect(cloneRoot).toHaveBeenCalledExactlyOnceWith(current.root);
    if (outcome === "성공") expect(disposeRoot).toHaveBeenCalledExactlyOnceWith(previous.root);
    else expect(disposeRoot).not.toHaveBeenCalled();
    const alias = await runtime.acquire("blender_modern_smartphone", SOURCE);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.aborted).toBe(false);
    retry.release();
    await flushCleanup();
    expect(disposeRoot).not.toHaveBeenCalledWith(current.root);
    alias.release();
    await flushCleanup();
    expect(disposeRoot).toHaveBeenLastCalledWith(current.root);
    expect(disposeRoot).toHaveBeenCalledTimes(outcome === "성공" ? 2 : 1);
  });

  it("Three에서 취소된 파일 요청이 아직 끝나지 않았어도 같은 경로를 다시 요청한다", async () => {
    const started = Promise.withResolvers<void>();
    const stale = Promise.withResolvers<{ scene: THREE.Group }>();
    const inFlight = new Map<string, Promise<{ scene: THREE.Group }>>();
    const signals: AbortSignal[] = [];
    vi.resetModules();
    vi.doMock("three/examples/jsm/loaders/GLTFLoader.js", () => ({
      GLTFLoader: class {
        readonly manager: THREE.LoadingManager;
        constructor(manager: THREE.LoadingManager) { this.manager = manager; }
        loadAsync(url: string) {
          // FileLoader는 manager.resolveURL 결과가 같으면 이전 다운로드의 콜백 목록에 합친다.
          const key = this.manager.resolveURL(url);
          if (inFlight.has(key)) throw new Error("중단한 다운로드와 같은 키");
          signals.push(this.manager.abortController.signal);
          const file = inFlight.size ? Promise.resolve({ scene: new THREE.Group() }) : stale.promise;
          inFlight.set(key, file);
          started.resolve();
          return file;
        }
      },
    }));
    try {
      const { acquireStudioVrmPropAsset, studioVrmPropAssetRequestUrl } = await import("./studio-vrm-prop-asset-runtime");
      const loading = new AbortController();
      const first = acquireStudioVrmPropAsset("blender_cyber_katana", SOURCE, { signal: loading.signal });
      await started.promise;
      const cancelled = expect(first).rejects.toMatchObject({ name: "AbortError" });
      loading.abort();
      await cancelled;
      await flushCleanup();
      expect(signals[0]?.aborted).toBe(true);
      const retry = await acquireStudioVrmPropAsset("blender_cyber_katana", SOURCE);
      expect(signals[1]?.aborted).toBe(false);
      expect(inFlight.size).toBe(2);
      for (const key of inFlight.keys()) expect(key.split("#")[0]).toBe(studioVrmPropAssetRequestUrl(SOURCE.url));
      retry.release();
    } finally {
      stale.resolve({ scene: new THREE.Group() });
      await flushCleanup();
      vi.doUnmock("three/examples/jsm/loaders/GLTFLoader.js");
      vi.resetModules();
    }
  });

  it("removes a failed decode from the cache so a later mount can retry", async () => {
    const source = createSourceRoot();
    const loadRoot = vi.fn()
      .mockRejectedValueOnce(new Error("broken GLB"))
      .mockResolvedValueOnce(source.root);
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: vi.fn(),
      scheduleCleanup: queueMicrotask,
    });

    await expect(runtime.acquire("blender_cyber_katana", SOURCE)).rejects.toThrow("broken GLB");
    await flushCleanup();
    const retried = await runtime.acquire("blender_cyber_katana", SOURCE);

    expect(loadRoot).toHaveBeenCalledTimes(2);
    retried.release();
    await flushCleanup();
  });

  it("rejects non-first-party paths before loading and never substitutes a generated cube", async () => {
    const loadRoot = vi.fn();
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: vi.fn(),
      scheduleCleanup: queueMicrotask,
    });
    const hostileSource = {
      kind: "gltf",
      url: "https://example.invalid/prop.glb",
    } as unknown as PropGltfGeometrySource;

    await expect(runtime.acquire("blender_cyber_katana", hostileSource))
      .rejects.toThrow("Unsupported VRM prop GLTF URL");
    expect(loadRoot).not.toHaveBeenCalled();
  });

  it("disposes shared geometry, material, and texture exactly once after the final lease", async () => {
    const source = createSourceRoot();
    const geometryDispose = vi.spyOn(source.geometry, "dispose");
    const materialDispose = vi.spyOn(source.material, "dispose");
    const textureDispose = vi.spyOn(source.texture, "dispose");
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot: async () => source.root,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: queueMicrotask,
    });

    const first = await runtime.acquire("blender_cyber_katana", SOURCE);
    const second = await runtime.acquire("blender_cyber_katana", SOURCE);
    first.release();
    second.release();
    await flushCleanup();

    expect(geometryDispose).toHaveBeenCalledOnce();
    expect(materialDispose).toHaveBeenCalledOnce();
    expect(textureDispose).toHaveBeenCalledOnce();
  });

  it("렌더러 없는 추가 임대는 공유 텍스처를 갱신하지 않고 실제 렌더러의 낮은 한도는 적용한다", async () => {
    const source = createSourceRoot();
    const loadRoot = vi.fn(async () => source.root);
    const runtime = createStudioVrmPropAssetRuntime({
      loadRoot,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: queueMicrotask,
    });

    const displayed = await runtime.acquire("blender_cyber_katana", SOURCE);
    applyStudioVrmPropRendererQuality(displayed.object, { getMaxAnisotropy: () => 8 });
    const version = source.texture.version;
    const inspection = await runtime.acquire("blender_cyber_katana", SOURCE);
    expect(inspection.object.children[0]).toMatchObject({ castShadow: true, receiveShadow: true });
    expect(source.texture.anisotropy).toBe(8);
    expect(source.texture.version).toBe(version);
    inspection.release();

    const limited = await runtime.acquire("blender_cyber_katana", SOURCE, {
      renderer: { getMaxAnisotropy: () => 1 },
    });
    expect(loadRoot).toHaveBeenCalledOnce();
    expect(source.texture.anisotropy).toBe(1);
    expect(source.texture.version).toBe(version + 1);
    limited.release();
    displayed.release();
    await flushCleanup();
  });

  it("전달된 렌더러의 maxAnisotropy를 복제 소품 텍스처에 적용하고 새 텍스처는 기본값 1을 유지한다", async () => {
    const rendererSource = createSourceRoot();
    const rendererRuntime = createStudioVrmPropAssetRuntime({
      loadRoot: async () => rendererSource.root,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: queueMicrotask,
    });
    const fakeRenderer = {
      capabilities: { getMaxAnisotropy: () => 8 },
    } as unknown as THREE.WebGLRenderer;

    const withRenderer = await rendererRuntime.acquire("blender_cyber_katana", SOURCE, {
      renderer: fakeRenderer,
    });
    expect(rendererSource.texture.anisotropy).toBe(8);
    withRenderer.release();
    await flushCleanup();

    const headlessSource = createSourceRoot();
    const headlessRuntime = createStudioVrmPropAssetRuntime({
      loadRoot: async () => headlessSource.root,
      cloneRoot: cloneStudioVrmPropAssetRoot,
      disposeRoot: disposeStudioVrmPropAssetRoot,
      scheduleCleanup: queueMicrotask,
    });
    const withoutRenderer = await headlessRuntime.acquire("blender_cyber_katana", SOURCE);
    expect(headlessSource.texture.anisotropy).toBe(1);
    withoutRenderer.release();
    await flushCleanup();
  });
});
