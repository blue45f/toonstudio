import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_VRM_FORBIDDEN_GLTF_CODEC_EXTENSIONS,
  STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS,
  configureStudioVrmGltfLoaderCodecs,
  withStudioVrmGltfLoaderCodecs,
  type StudioVrmGltfCodecRenderer,
} from "./studio-vrm-gltf-codec-runtime";

import type { StudioBg3dKtx2RendererRuntime } from "../bg3d/studio-bg3d-ktx2-renderer-runtime";
import type { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

function createFakeRenderer(): StudioVrmGltfCodecRenderer {
  return {
    isWebGLRenderer: true,
    domElement: {} as HTMLCanvasElement,
    extensions: { has: () => true },
    getContext: () => ({ isContextLost: () => false }),
  } as unknown as StudioVrmGltfCodecRenderer;
}

function createFakeKtx2Runtime(overrides: Partial<StudioBg3dKtx2RendererRuntime> = {}) {
  const fakeKtx2Loader = { kind: "mock-ktx2-loader" } as unknown as KTX2Loader;
  const dispose = vi.fn();
  const runtime: StudioBg3dKtx2RendererRuntime = {
    loader: fakeKtx2Loader,
    transcoderId: "three@0.184.0/basis_transcoder",
    workerLimit: 1,
    hasDecodeFailure: () => false,
    dispose,
    ...overrides,
  };
  return { fakeKtx2Loader, dispose, runtime };
}

describe("studio VRM GLTF codec runtime", () => {
  it("Meshopt·KTX2·WebP·Quantization 허용 목록과 Draco 영구 금지 계약을 노출한다", () => {
    expect(STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS).toEqual([
      "KHR_mesh_quantization",
      "EXT_meshopt_compression",
      "KHR_texture_basisu",
      "EXT_texture_webp",
    ]);
    expect(STUDIO_VRM_FORBIDDEN_GLTF_CODEC_EXTENSIONS).toEqual(["KHR_draco_mesh_compression"]);
  });

  it("실제 GLTFLoader에 MeshoptDecoder를 등록하고 렌더러 부재 시 KTX2만 안전 비활성화한다", async () => {
    const loader = new GLTFLoader();
    const setMeshoptSpy = vi.spyOn(loader, "setMeshoptDecoder");
    const setKtx2Spy = vi.spyOn(loader, "setKTX2Loader");

    const session = await configureStudioVrmGltfLoaderCodecs(loader);
    try {
      expect(session.meshoptEnabled).toBe(true);
      expect(session.ktx2Enabled).toBe(false);
      expect(session.ktx2Runtime).toBeNull();
      expect(session.warnings).toEqual(["ktx2-renderer-absent"]);
      expect(setMeshoptSpy).toHaveBeenCalledOnce();
      expect(setKtx2Spy).not.toHaveBeenCalled();
      expect(session.hasKtx2DecodeFailure()).toBe(false);
    } finally {
      session.dispose();
    }
  });

  it("WebGL 렌더러가 주어지면 Meshopt와 KTX2Loader를 모두 연결하고 with-래퍼 종료 시 KTX2 워커를 1회 정리한다", async () => {
    const setMeshoptDecoder = vi.fn();
    const setKTX2Loader = vi.fn();
    const fakeDecoder = { ready: Promise.resolve(), supported: true };
    const { fakeKtx2Loader, dispose, runtime } = createFakeKtx2Runtime();
    const renderer = createFakeRenderer();

    const result = await withStudioVrmGltfLoaderCodecs(
      { setMeshoptDecoder, setKTX2Loader },
      {
        renderer,
        loadMeshoptDecoder: async () => fakeDecoder,
        createKtx2Runtime: async () => runtime,
      },
      async (session) => {
        expect(session.meshoptEnabled).toBe(true);
        expect(session.ktx2Enabled).toBe(true);
        expect(session.warnings).toEqual([]);
        expect(setMeshoptDecoder).toHaveBeenCalledExactlyOnceWith(fakeDecoder);
        expect(setKTX2Loader).toHaveBeenCalledExactlyOnceWith(fakeKtx2Loader);
        expect(dispose).not.toHaveBeenCalled();
        return "parsed-vrm";
      },
    );

    expect(result).toBe("parsed-vrm");
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("로드 중 예외가 나도 KTX2 워커를 정리하고, 모의 로더·초기화 실패 시 비압축 경로로 안전 저하한다", async () => {
    const { dispose, runtime } = createFakeKtx2Runtime();
    await expect(
      withStudioVrmGltfLoaderCodecs(
        { setMeshoptDecoder: vi.fn(), setKTX2Loader: vi.fn() },
        {
          renderer: createFakeRenderer(),
          loadMeshoptDecoder: async () => ({ ok: true }),
          createKtx2Runtime: async () => runtime,
        },
        async () => {
          throw new Error("corrupt-glb");
        },
      ),
    ).rejects.toThrow("corrupt-glb");
    expect(dispose).toHaveBeenCalledOnce();

    // 세터 메서드가 없는 경량 테스트 모의 로더에서도 예외 없이 통과한다.
    const minimalMockSession = await configureStudioVrmGltfLoaderCodecs(
      {},
      { renderer: createFakeRenderer() },
    );
    expect(minimalMockSession.meshoptEnabled).toBe(false);
    expect(minimalMockSession.ktx2Enabled).toBe(false);
    expect(minimalMockSession.warnings).toEqual([
      "loader-missing-meshopt-setter",
      "loader-missing-ktx2-setter",
    ]);

    // 디코더/KTX2 런타임이 실패해도 예외를 삼키고 경고 코드만 기록한다.
    const degraded = await configureStudioVrmGltfLoaderCodecs(
      { setMeshoptDecoder: vi.fn(), setKTX2Loader: vi.fn() },
      {
        renderer: createFakeRenderer(),
        loadMeshoptDecoder: async () => {
          throw new Error("wasm-blocked");
        },
        createKtx2Runtime: async () => {
          throw new Error("ktx2-worker-blocked");
        },
      },
    );
    expect(degraded.meshoptEnabled).toBe(false);
    expect(degraded.ktx2Enabled).toBe(false);
    expect(degraded.warnings).toEqual(["meshopt-unavailable", "ktx2-runtime-unavailable"]);
    degraded.dispose();
    degraded.dispose();
  });

  it("AbortSignal이 이미 중단된 상태면 코덱 초기화를 즉시 취소한다", async () => {
    const controller = new AbortController();
    controller.abort();
    const loadMeshoptDecoder = vi.fn();

    await expect(
      configureStudioVrmGltfLoaderCodecs(
        { setMeshoptDecoder: vi.fn(), setKTX2Loader: vi.fn() },
        { signal: controller.signal, loadMeshoptDecoder },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(loadMeshoptDecoder).not.toHaveBeenCalled();
  });
});
