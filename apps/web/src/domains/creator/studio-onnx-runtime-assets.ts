/**
 * Vite asset plumbing for the ONNX foreground route.
 *
 * The production CSP forbids executing scripts/WASM from external origins,
 * so — exactly like `studio-mediapipe-vision-assets` — every runtime asset is
 * a Vite-hashed same-origin URL obtained through `?url` imports:
 *
 * - the `onnxruntime-web/webgpu` module itself (dynamically imported, so the
 *   runtime stays out of the Studio startup graph),
 * - the JSEP WASM/glue pair it fetches at session creation, pinned through
 *   `env.wasm.wasmPaths`. Without the pin, ONNX Runtime would resolve those
 *   files relative to the bundled chunk URL and 404 in production, and
 * - the U-2-Netp model file, fetched as bytes and handed to the provider,
 *   which verifies the registered SHA-256 digest before creating a session.
 *
 * Every function here is lazy: nothing in this module loads an asset until
 * the general-subject action actually runs.
 */
import type { StudioOnnxRuntime } from "./studio-onnx-inference-provider";
import {
  STUDIO_ANIMEGAN_MODEL_BYTE_LENGTHS,
  type StudioAnimeganStyleKind,
} from "./studio-onnx-animegan";
import {
  STUDIO_REALESRGAN_MODEL_BYTE_LENGTH,
} from "./studio-onnx-realesrgan";
import {
  STUDIO_SLIMSAM_DECODER_BYTE_LENGTH,
  STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH,
} from "./onnx-slimsam/studio-onnx-slimsam";
import {
  STUDIO_TAG2PIX_MODEL_BYTE_LENGTH,
} from "./studio-onnx-tag2pix";
import {
  STUDIO_TEED_MODEL_BYTE_LENGTH,
} from "./studio-onnx-teed";
import {
  STUDIO_U2NETP_MODEL_BYTE_LENGTH,
} from "./studio-onnx-u2netp";

let runtimePromise: Promise<StudioOnnxRuntime> | null = null;
let modelBytesPromise: Promise<Uint8Array> | null = null;

async function loadRuntimeUncached(): Promise<StudioOnnxRuntime> {
  const [ort, jsepWasm, jsepMjs] = await Promise.all([
    import("onnxruntime-web/webgpu"),
    import("onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url"),
    import("onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs?url"),
  ]);
  // The webgpu entry is the JSEP build: both the WebGPU and WASM execution
  // providers run on the jsep binary, so one wasm/mjs pair covers both.
  ort.env.wasm.wasmPaths = {
    wasm: jsepWasm.default,
    mjs: jsepMjs.default,
  };
  return ort;
}

export function loadStudioOnnxForegroundRuntime(): Promise<StudioOnnxRuntime> {
  runtimePromise ??= loadRuntimeUncached().catch((cause: unknown) => {
    runtimePromise = null;
    throw cause;
  });
  return runtimePromise;
}

async function loadModelBytesUncached(): Promise<Uint8Array> {
  const modelModule = await import("./assets/u2netp.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `일반 피사체 분리 모델을 내려받지 못했습니다. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_U2NETP_MODEL_BYTE_LENGTH) {
    throw new Error("일반 피사체 분리 모델 파일 크기가 등록 정보와 다릅니다.");
  }
  return bytes;
}

export function loadStudioU2netpModelBytes(): Promise<Uint8Array> {
  modelBytesPromise ??= loadModelBytesUncached().catch((cause: unknown) => {
    modelBytesPromise = null;
    throw cause;
  });
  return modelBytesPromise;
}

let tag2pixModelBytesPromise: Promise<Uint8Array> | null = null;

async function loadTag2pixModelBytesUncached(): Promise<Uint8Array> {
  const modelModule = await import("./assets/tag2pix.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `기기 채색 모델을 내려받지 못했습니다. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_TAG2PIX_MODEL_BYTE_LENGTH) {
    throw new Error("기기 채색 모델 파일 크기가 등록 정보와 다릅니다.");
  }
  return bytes;
}

export function loadStudioTag2pixModelBytes(): Promise<Uint8Array> {
  tag2pixModelBytesPromise ??= loadTag2pixModelBytesUncached().catch(
    (cause: unknown) => {
      tag2pixModelBytesPromise = null;
      throw cause;
    },
  );
  return tag2pixModelBytesPromise;
}

let realesrganModelBytesPromise: Promise<Uint8Array> | null = null;

async function loadRealEsrganModelBytesUncached(): Promise<Uint8Array> {
  const modelModule = await import("./assets/realesrgan-anime-6b.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `업스케일 모델을 내려받지 못했습니다. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_REALESRGAN_MODEL_BYTE_LENGTH) {
    throw new Error("업스케일 모델 파일 크기가 등록 정보와 다릅니다.");
  }
  return bytes;
}

export function loadStudioRealEsrganModelBytes(): Promise<Uint8Array> {
  realesrganModelBytesPromise ??= loadRealEsrganModelBytesUncached().catch(
    (cause: unknown) => {
      realesrganModelBytesPromise = null;
      throw cause;
    },
  );
  return realesrganModelBytesPromise;
}

let teedModelBytesPromise: Promise<Uint8Array> | null = null;

async function loadTeedModelBytesUncached(): Promise<Uint8Array> {
  const modelModule = await import("./assets/teed.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `선 추출 모델을 내려받지 못했습니다. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_TEED_MODEL_BYTE_LENGTH) {
    throw new Error("선 추출 모델 파일 크기가 등록 정보와 다릅니다.");
  }
  return bytes;
}

export function loadStudioTeedModelBytes(): Promise<Uint8Array> {
  teedModelBytesPromise ??= loadTeedModelBytesUncached().catch(
    (cause: unknown) => {
      teedModelBytesPromise = null;
      throw cause;
    },
  );
  return teedModelBytesPromise;
}

const animeganModelBytesPromises = new Map<
  StudioAnimeganStyleKind,
  Promise<Uint8Array>
>();

async function loadAnimeganModelBytesUncached(
  kind: StudioAnimeganStyleKind,
): Promise<Uint8Array> {
  const modelModule = kind === "paprika"
    ? await import("./assets/animegan2-paprika.onnx?url")
    : await import("./assets/animegan2-face-paint-512-v2.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `애니풍 변환 모델을 내려받지 못했습니다. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_ANIMEGAN_MODEL_BYTE_LENGTHS[kind]) {
    throw new Error("애니풍 변환 모델 파일 크기가 등록 정보와 다릅니다.");
  }
  return bytes;
}

export function loadStudioAnimeganModelBytes(
  kind: StudioAnimeganStyleKind,
): Promise<Uint8Array> {
  let promise = animeganModelBytesPromises.get(kind);
  if (!promise) {
    promise = loadAnimeganModelBytesUncached(kind).catch((cause: unknown) => {
      animeganModelBytesPromises.delete(kind);
      throw cause;
    });
    animeganModelBytesPromises.set(kind, promise);
  }
  return promise;
}

/**
 * 클릭 마스크(SlimSAM-77) 모델 두 개. 캐시는 분리기(createStudioSlimSamPointSegmenter)가 맡으므로 여기서는
 * 받아서 크기만 확인한다. SHA-256은 공급자가 세션을 만들기 전에 확인한다.
 */
async function loadSlimSamModelBytes(
  kind: "encoder" | "decoder",
): Promise<Uint8Array> {
  const modelModule = kind === "encoder"
    ? await import("./assets/slimsam-77-vision-encoder-q8.onnx?url")
    : await import("./assets/slimsam-77-mask-decoder-q8.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `물체 선택 모델을 내려받지 못했습니다. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = kind === "encoder"
    ? STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH
    : STUDIO_SLIMSAM_DECODER_BYTE_LENGTH;
  if (bytes.byteLength !== expected) {
    throw new Error("물체 선택 모델 파일 크기가 등록 정보와 다릅니다.");
  }
  return bytes;
}

export function loadStudioSlimSamEncoderBytes(): Promise<Uint8Array> {
  return loadSlimSamModelBytes("encoder");
}

export function loadStudioSlimSamDecoderBytes(): Promise<Uint8Array> {
  return loadSlimSamModelBytes("decoder");
}
