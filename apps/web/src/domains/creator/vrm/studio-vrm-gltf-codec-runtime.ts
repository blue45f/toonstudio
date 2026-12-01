/**
 * VRM·캐릭터 GLTFLoader용 공유 Meshopt + KTX2(BasisU) 코덱 런타임 헬퍼.
 *
 * - BG3D의 검증된 `loadStudioBg3dMeshoptDecoder()`와 `createStudioBg3dKtx2RendererRuntime()`를
 *   동적 import로만 재사용하므로, Studio 초기 진입 그래프나 VRM 포저 청크에 WASM·WebGPU 빌드를
 *   정적으로 끌어들이지 않는다.
 * - 렌더러가 없는 헤드리스·jsdom·Node 테스트 환경에서는 KTX2만 안전하게 비활성화하고
 *   Meshopt 및 비압축 VRM/GLB 로드는 중단 없이 계속 진행한다.
 */

import type {
  StudioBg3dKtx2Renderer,
  StudioBg3dKtx2RendererRuntime,
} from "../bg3d/studio-bg3d-ktx2-renderer-runtime";

/** VRM·캐릭터 런타임이 수용하는 glTF 코덱 확장 목록. */
export const STUDIO_VRM_SUPPORTED_GLTF_CODEC_EXTENSIONS = Object.freeze([
  "KHR_mesh_quantization",
  "EXT_meshopt_compression",
  "KHR_texture_basisu",
  "EXT_texture_webp",
] as const);

/** 외부 디코더·정점 재정렬 위험으로 영구 차단하는 glTF 코덱 확장 목록. */
export const STUDIO_VRM_FORBIDDEN_GLTF_CODEC_EXTENSIONS = Object.freeze([
  "KHR_draco_mesh_compression",
] as const);

export type StudioVrmGltfCodecRenderer = StudioBg3dKtx2Renderer;

export type StudioVrmGltfCodecWarningCode =
  | "loader-missing-meshopt-setter"
  | "meshopt-unavailable"
  | "ktx2-renderer-absent"
  | "loader-missing-ktx2-setter"
  | "ktx2-runtime-unavailable";

/** 실제 Three.js GLTFLoader와 테스트용 경량 모의 로더를 모두 수용하는 구조적 계약. */
export interface StudioVrmGltfCodecLoaderTarget {
  setMeshoptDecoder?: (decoder: unknown) => unknown;
  setKTX2Loader?: (loader: unknown) => unknown;
}

export interface ConfigureStudioVrmGltfCodecsOptions {
  /** KTX2 GPU 트랜스코딩에 필요한 활성 WebGL/WebGPU 렌더러. 생략 시 KTX2만 안전 생략한다. */
  readonly renderer?: StudioVrmGltfCodecRenderer | null;
  readonly signal?: AbortSignal;
  readonly enableMeshopt?: boolean;
  readonly enableKtx2?: boolean;
  /** 결정론 단위 테스트용 디코더 로더 주입구. */
  readonly loadMeshoptDecoder?: () => Promise<unknown>;
  /** 결정론 단위 테스트용 KTX2 런타임 주입구. */
  readonly createKtx2Runtime?: (options: {
    readonly renderer: StudioVrmGltfCodecRenderer;
    readonly signal?: AbortSignal;
  }) => Promise<StudioBg3dKtx2RendererRuntime>;
}

export interface StudioVrmGltfCodecSession {
  readonly meshoptEnabled: boolean;
  readonly ktx2Enabled: boolean;
  readonly ktx2Runtime: StudioBg3dKtx2RendererRuntime | null;
  readonly warnings: readonly StudioVrmGltfCodecWarningCode[];
  /** GLTFLoader가 텍스처 디코드 실패를 삼키므로 파싱 뒤 KTX2 오류 여부를 조회한다. */
  hasKtx2DecodeFailure(): boolean;
  /** KTX2 워커와 내부 오브젝트 URL을 멱등·안전하게 정리한다. */
  dispose(): void;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (typeof error === "object" && error !== null) {
    const rec = error as { readonly code?: unknown; readonly name?: unknown };
    if (rec.code === "aborted" || rec.name === "AbortError") return true;
  }
  return false;
}

async function defaultLoadMeshoptDecoder(): Promise<unknown> {
  const { loadStudioBg3dMeshoptDecoder } = await import("../bg3d/studio-bg3d-meshopt");
  return loadStudioBg3dMeshoptDecoder();
}

async function defaultCreateKtx2Runtime(options: {
  readonly renderer: StudioVrmGltfCodecRenderer;
  readonly signal?: AbortSignal;
}): Promise<StudioBg3dKtx2RendererRuntime> {
  const { createStudioBg3dKtx2RendererRuntime } = await import(
    "../bg3d/studio-bg3d-ktx2-renderer-runtime"
  );
  return createStudioBg3dKtx2RendererRuntime({
    renderer: options.renderer,
    signal: options.signal,
  });
}

function createAbortError(): Error {
  const error = new Error("VRM GLTF 코덱 초기화가 중단되었어요.");
  error.name = "AbortError";
  return error;
}

/**
 * GLTFLoader 인스턴스에 MeshoptDecoder 및 (렌더러가 제공된 경우) KTX2Loader를 안전하게 부착한다.
 * 어떤 환경 제약이 있어도 비압축 로드를 깨지 않도록 Fail-Safe로 저하하며, 반환된 세션은
 * 파싱 완료 후 반드시 `dispose()`로 정리해야 한다.
 */
export async function configureStudioVrmGltfLoaderCodecs(
  loader: StudioVrmGltfCodecLoaderTarget,
  options: ConfigureStudioVrmGltfCodecsOptions = {},
): Promise<StudioVrmGltfCodecSession> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const warnings: StudioVrmGltfCodecWarningCode[] = [];
  let meshoptEnabled = false;
  let ktx2Enabled = false;
  let ktx2Runtime: StudioBg3dKtx2RendererRuntime | null = null;

  const disposeRuntimeSafely = (): void => {
    const owned = ktx2Runtime;
    ktx2Runtime = null;
    if (!owned) return;
    try {
      owned.dispose();
    } catch {
      // 정리 단계 예외는 호출자의 주 흐름을 덮어쓰지 않는다.
    }
  };

  if (options.enableMeshopt !== false) {
    if (typeof loader.setMeshoptDecoder !== "function") {
      warnings.push("loader-missing-meshopt-setter");
    } else {
      try {
        const decoder = await (options.loadMeshoptDecoder ?? defaultLoadMeshoptDecoder)();
        if (options.signal?.aborted) throw createAbortError();
        if (decoder) {
          loader.setMeshoptDecoder(decoder);
          meshoptEnabled = true;
        } else {
          warnings.push("meshopt-unavailable");
        }
      } catch (error) {
        if (isAbortError(error, options.signal)) throw error;
        warnings.push("meshopt-unavailable");
      }
    }
  }

  if (options.enableKtx2 !== false) {
    const renderer = options.renderer ?? null;
    if (!renderer) {
      warnings.push("ktx2-renderer-absent");
    } else if (typeof loader.setKTX2Loader !== "function") {
      warnings.push("loader-missing-ktx2-setter");
    } else {
      try {
        const runtime = await (options.createKtx2Runtime ?? defaultCreateKtx2Runtime)({
          renderer,
          signal: options.signal,
        });
        if (options.signal?.aborted) {
          try {
            runtime.dispose();
          } catch {
            // 중단 시 워커 정리를 최선으로 시도한다.
          }
          throw createAbortError();
        }
        ktx2Runtime = runtime;
        loader.setKTX2Loader(runtime.loader);
        ktx2Enabled = true;
      } catch (error) {
        disposeRuntimeSafely();
        if (isAbortError(error, options.signal)) throw error;
        warnings.push("ktx2-runtime-unavailable");
      }
    }
  }

  let disposed = false;
  return Object.freeze({
    meshoptEnabled,
    ktx2Enabled,
    get ktx2Runtime() {
      return ktx2Runtime;
    },
    warnings: Object.freeze([...warnings]),
    hasKtx2DecodeFailure: () => ktx2Runtime?.hasDecodeFailure() ?? false,
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeRuntimeSafely();
    },
  });
}

/**
 * 코덱 세션을 부착한 상태에서 비동기 로드 작업을 실행하고, 성공·실패와 무관하게
 * `finally` 블록에서 KTX2 워커 자원을 확정 해제한다.
 */
export async function withStudioVrmGltfLoaderCodecs<T>(
  loader: StudioVrmGltfCodecLoaderTarget,
  options: ConfigureStudioVrmGltfCodecsOptions,
  run: (session: StudioVrmGltfCodecSession) => Promise<T>,
): Promise<T> {
  const session = await configureStudioVrmGltfLoaderCodecs(loader, options);
  try {
    return await run(session);
  } finally {
    session.dispose();
  }
}
