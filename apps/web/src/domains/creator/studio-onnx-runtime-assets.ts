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
import comicOcrDetectorUrl from "./assets/comic-text-bubble-detector-v4s-int8.onnx?url";
import comicOcrDictionaryUrl from "./assets/korean-ppocrv5-mobile-rec-dict.json?url";
import comicOcrRecognizerUrl from "./assets/korean-ppocrv5-mobile-rec.onnx?url";
import type { StudioOnnxRuntime } from "./studio-onnx-inference-provider";
import {
  STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH,
  STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH,
  STUDIO_COMIC_OCR_DICTIONARY_SHA256,
  STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH,
} from "./onnx-comic-ocr/studio-comic-ocr-models";
import { StudioComicOcrError } from "./onnx-comic-ocr/studio-comic-ocr-types";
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
import { sha256HexPortable } from "./studio-sha256";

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
      `일반 피사체 분리 모델을 내려받지 못했어요. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_U2NETP_MODEL_BYTE_LENGTH) {
    throw new Error("일반 피사체 분리 모델 파일 크기가 등록 정보와 달라요.");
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

export const STUDIO_TAG2PIX_BUNDLED_WEIGHTS_DISABLED_REASON =
  "Tag2Pix 기본 가중치는 비상업·재배포 제한 라이선스로 인해 상용 번들에서 제외되었어요. BYOK 클라우드 채색 또는 직접 준비한 로컬 가중치(BYO)를 연결해 사용해 주세요.";

export const STUDIO_ANIMEGAN_PAPRIKA_BUNDLED_WEIGHTS_DISABLED_REASON =
  "AnimeGANv2 Paprika 기본 가중치는 원본 비상업 라이선스 충돌로 인해 상용 번들에서 제외되었어요. 인물용 Face Paint 스타일·BYOK 클라우드 변환 또는 직접 준비한 로컬 가중치(BYO)를 사용해 주세요.";

const byoLocalModelBytes = new Map<"tag2pix" | "animegan2-paprika", Uint8Array>();

/** 비상업 기본 번들에서 제외된 모델에 사용자가 직접 준비한 로컬 ONNX 가중치(BYO)를 등록하거나 해제한다. */
export function registerStudioByoOnnxModelBytes(
  modelId: "tag2pix" | "animegan2-paprika",
  bytes: Uint8Array | null,
): void {
  if (bytes === null) {
    byoLocalModelBytes.delete(modelId);
    if (modelId === "tag2pix") tag2pixModelBytesPromise = null;
    if (modelId === "animegan2-paprika") animeganModelBytesPromises.delete("paprika");
    return;
  }
  byoLocalModelBytes.set(modelId, bytes);
  if (modelId === "tag2pix") tag2pixModelBytesPromise = null;
  if (modelId === "animegan2-paprika") animeganModelBytesPromises.delete("paprika");
}

let tag2pixModelBytesPromise: Promise<Uint8Array> | null = null;

async function loadTag2pixModelBytesUncached(): Promise<Uint8Array> {
  const byoBytes = byoLocalModelBytes.get("tag2pix");
  if (!byoBytes) {
    throw new Error(STUDIO_TAG2PIX_BUNDLED_WEIGHTS_DISABLED_REASON);
  }
  if (byoBytes.byteLength !== STUDIO_TAG2PIX_MODEL_BYTE_LENGTH) {
    throw new Error("기기 채색 모델 파일 크기가 등록 정보와 달라요.");
  }
  return byoBytes;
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
      `업스케일 모델을 내려받지 못했어요. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_REALESRGAN_MODEL_BYTE_LENGTH) {
    throw new Error("업스케일 모델 파일 크기가 등록 정보와 달라요.");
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
      `선 추출 모델을 내려받지 못했어요. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_TEED_MODEL_BYTE_LENGTH) {
    throw new Error("선 추출 모델 파일 크기가 등록 정보와 달라요.");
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
  if (kind === "paprika") {
    const byoBytes = byoLocalModelBytes.get("animegan2-paprika");
    if (!byoBytes) {
      throw new Error(STUDIO_ANIMEGAN_PAPRIKA_BUNDLED_WEIGHTS_DISABLED_REASON);
    }
    if (byoBytes.byteLength !== STUDIO_ANIMEGAN_MODEL_BYTE_LENGTHS[kind]) {
      throw new Error("애니풍 변환 모델 파일 크기가 등록 정보와 달라요.");
    }
    return byoBytes;
  }
  const modelModule = await import("./assets/animegan2-face-paint-512-v2.onnx?url");
  const response = await fetch(modelModule.default);
  if (!response.ok) {
    throw new Error(
      `애니풍 변환 모델을 내려받지 못했어요. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== STUDIO_ANIMEGAN_MODEL_BYTE_LENGTHS[kind]) {
    throw new Error("애니풍 변환 모델 파일 크기가 등록 정보와 달라요.");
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
      `물체 선택 모델을 내려받지 못했어요. (HTTP ${response.status})`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = kind === "encoder"
    ? STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH
    : STUDIO_SLIMSAM_DECODER_BYTE_LENGTH;
  if (bytes.byteLength !== expected) {
    throw new Error("물체 선택 모델 파일 크기가 등록 정보와 달라요.");
  }
  return bytes;
}

export function loadStudioSlimSamEncoderBytes(): Promise<Uint8Array> {
  return loadSlimSamModelBytes("encoder");
}

export function loadStudioSlimSamDecoderBytes(): Promise<Uint8Array> {
  return loadSlimSamModelBytes("decoder");
}

/*
 * 기기 안 만화 글자 인식: 말풍선·글자 검출기, 한국어 글줄 인식기, 인식기 사전(JSON).
 * 다른 모델처럼 한 번 받은 바이트를 기억하고 실패하면 잊는다. 실패는 사용자 문구 키로 이어지는
 * StudioComicOcrError로 던진다: 받지 못하면 modelLoad(HTTP 오류는 detail.status), 길이·해시가 등록 정보와
 * 다르면 modelIntegrity. 모델 SHA-256은 공급자가 세션을 만들기 전에 확인하지만, 사전 JSON은 공급자를 거치지
 * 않으므로 여기서 SHA-256까지 확인한다. 사전은 `?url`로 받아 JSON 모듈로 번들에 넣지 않는다.
 *
 * 멈춘 내려받기(2026-11-30): 내려받기는 호출들이 함께 기다리는 공유 작업이다. 첫 내려받기가 멈춘 채(모바일 망
 * 전환, 프록시, 캡티브 포털) 사용자가 취소하면, 예전에는 끝나지 않는 약속이 캐시에 남아 다시 읽기가 새 요청 없이
 * 같은 죽은 요청을 기다렸다. 그래서
 * - 신호를 넘긴 호출만 기다리던 내려받기는 마지막 호출이 취소되면 끊고 캐시에서 지운다(다음 호출은 새로 받는다).
 *   신호 없이 기다리는 호출이 하나라도 있으면 끊지 않는다.
 * - 응답·바이트가 30초 동안 하나도 오지 않으면 끊고 modelLoad로 끝낸다(실패하면 캐시에서 지운다).
 * - 자산 URL은 정적 `?url` import로 얻는다(배포 빌드에서는 문자열 상수가 된다). 동적 import()는 끊을 수 없고, 멈춘
 *   모듈 요청은 브라우저 모듈 맵에 남아 다시 import해도 같은 요청을 기다리므로 읽기 경로에 두지 않는다.
 */
type StudioComicOcrAssetKind = "detector" | "recognizer" | "dictionary";

/** 내려받는 동안 응답이나 바이트가 이 시간(밀리초) 동안 오지 않으면 멈춘 것으로 보고 끊는다. */
const STUDIO_COMIC_OCR_ASSET_STALL_MS = 30_000;

function comicOcrAssetError(
  code: "modelLoad" | "modelIntegrity",
  detail: Readonly<Record<string, number>> = {},
  cause?: unknown,
): StudioComicOcrError {
  const error = new StudioComicOcrError(code, detail);
  if (cause !== undefined) {
    Object.defineProperty(error, "cause", { configurable: true, value: cause });
  }
  return error;
}

/** 응답 본문을 정해진 길이의 버퍼로 읽는다. 조각이 올 때마다 onProgress를 부른다. 길이가 다르면 modelIntegrity. */
async function readComicOcrAssetBody(
  response: Response,
  expectedByteLength: number,
  onProgress: () => void,
): Promise<Uint8Array> {
  const body = response.body;
  if (body === null) {
    let whole: Uint8Array;
    try {
      whole = new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      throw comicOcrAssetError("modelLoad", {}, cause);
    }
    if (whole.byteLength !== expectedByteLength) throw comicOcrAssetError("modelIntegrity");
    return whole;
  }
  const reader = body.getReader();
  const bytes = new Uint8Array(expectedByteLength);
  let length = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (cause) {
      throw comicOcrAssetError("modelLoad", {}, cause);
    }
    if (chunk.done) break;
    onProgress();
    if (length + chunk.value.byteLength > expectedByteLength) {
      reader.cancel().catch(() => undefined);
      throw comicOcrAssetError("modelIntegrity");
    }
    bytes.set(chunk.value, length);
    length += chunk.value.byteLength;
  }
  if (length !== expectedByteLength) throw comicOcrAssetError("modelIntegrity");
  return bytes;
}

/**
 * url을 받아 정확히 expectedByteLength 바이트인지 확인한다. abandon이 취소되거나 응답·바이트가
 * STUDIO_COMIC_OCR_ASSET_STALL_MS 동안 오지 않으면 요청을 끊고 modelLoad로 끝낸다.
 */
async function fetchComicOcrAssetBytes(
  url: string,
  expectedByteLength: number,
  abandon: AbortSignal,
): Promise<Uint8Array> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  abandon.addEventListener("abort", stop, { once: true });
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const rearm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(stop, STUDIO_COMIC_OCR_ASSET_STALL_MS);
  };
  rearm();
  try {
    let response: Response;
    try {
      response = await fetch(url, { signal: controller.signal });
    } catch (cause) {
      throw comicOcrAssetError("modelLoad", {}, cause);
    }
    if (!response.ok) {
      throw comicOcrAssetError("modelLoad", { status: response.status });
    }
    rearm();
    return await readComicOcrAssetBody(response, expectedByteLength, rearm);
  } finally {
    clearTimeout(watchdog);
    abandon.removeEventListener("abort", stop);
  }
}

async function loadComicOcrAssetBytesUncached(
  kind: StudioComicOcrAssetKind,
  abandon: AbortSignal,
): Promise<Uint8Array> {
  if (kind === "detector") {
    return fetchComicOcrAssetBytes(comicOcrDetectorUrl, STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH, abandon);
  }
  if (kind === "recognizer") {
    return fetchComicOcrAssetBytes(comicOcrRecognizerUrl, STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH, abandon);
  }
  const bytes = await fetchComicOcrAssetBytes(
    comicOcrDictionaryUrl,
    STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH,
    abandon,
  );
  if (`sha256:${sha256HexPortable(bytes)}` !== STUDIO_COMIC_OCR_DICTIONARY_SHA256) {
    throw comicOcrAssetError("modelIntegrity");
  }
  return bytes;
}

/** 종류마다 진행 중이거나 끝난 내려받기. */
const comicOcrAssetDownloads = new Map<StudioComicOcrAssetKind, ComicOcrAssetDownload>();

/** 여러 호출이 함께 기다리는 내려받기 하나. 끝나면(성공) 페이지 수명 동안 기억하고, 실패하면 캐시에서 지운다. */
class ComicOcrAssetDownload {
  readonly kind: StudioComicOcrAssetKind;
  readonly controller = new AbortController();
  readonly promise: Promise<Uint8Array>;
  settled = false;
  /** 신호 없이 기다리는 호출이 있었다(그러면 버려도 끊지 않는다). */
  pinned = false;
  /** 신호를 넘기고 아직 기다리는 호출 수. */
  waiters = 0;

  constructor(kind: StudioComicOcrAssetKind) {
    this.kind = kind;
    this.promise = loadComicOcrAssetBytesUncached(kind, this.controller.signal).then(
      (bytes) => {
        this.settled = true;
        return bytes;
      },
      (cause: unknown) => {
        this.settled = true;
        this.forget();
        throw cause;
      },
    );
    // 모든 호출이 취소해 아무도 기다리지 않을 때 끊긴 내려받기의 거절이 처리되지 않은 채 남지 않게 한다.
    this.promise.catch(() => undefined);
  }

  forget(): void {
    if (comicOcrAssetDownloads.get(this.kind) === this) comicOcrAssetDownloads.delete(this.kind);
  }

  /** 신호를 넘긴 호출 하나가 기다린다. 취소되면 신호의 사유로 끝내고, 마지막 호출이었으면 내려받기를 끊는다. */
  waitWith(signal: AbortSignal): Promise<Uint8Array> {
    this.waiters += 1;
    return new Promise<Uint8Array>((resolve, reject) => {
      let waiting = true;
      const leave = () => {
        if (!waiting) return false;
        waiting = false;
        this.waiters -= 1;
        signal.removeEventListener("abort", onAbort);
        return true;
      };
      const onAbort = () => {
        if (!leave()) return;
        if (this.waiters === 0 && !this.pinned && !this.settled) {
          this.forget();
          this.controller.abort();
        }
        const reason: unknown = signal.reason;
        reject(reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.promise.then(
        (bytes) => {
          if (leave()) resolve(bytes);
        },
        (cause: unknown) => {
          if (leave()) reject(cause);
        },
      );
    });
  }
}

function loadComicOcrAssetBytes(
  kind: StudioComicOcrAssetKind,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (signal?.aborted) {
    const reason: unknown = signal.reason;
    return Promise.reject(reason);
  }
  let download = comicOcrAssetDownloads.get(kind);
  if (!download) {
    download = new ComicOcrAssetDownload(kind);
    comicOcrAssetDownloads.set(kind, download);
  }
  if (!signal) {
    download.pinned = true;
    return download.promise;
  }
  return download.settled ? download.promise : download.waitWith(signal);
}

/**
 * 말풍선·글자 검출기 모델(약 11MB) 바이트. SHA-256은 공급자가 확인한다. signal을 넘기면 취소될 때 바로 그 사유로
 * 끝내고, 그 호출만 기다리던 내려받기는 끊는다.
 */
export function loadStudioComicOcrDetectorBytes(signal?: AbortSignal): Promise<Uint8Array> {
  return loadComicOcrAssetBytes("detector", signal);
}

/** 한국어 글줄 인식기 모델(약 13MB) 바이트. SHA-256은 공급자가 확인한다. signal은 검출기와 같다. */
export function loadStudioComicOcrRecognizerBytes(signal?: AbortSignal): Promise<Uint8Array> {
  return loadComicOcrAssetBytes("recognizer", signal);
}

/** 인식기 사전 JSON(약 70KB) 바이트. 길이와 SHA-256을 여기서 확인한다. signal은 검출기와 같다. */
export function loadStudioComicOcrDictionaryBytes(signal?: AbortSignal): Promise<Uint8Array> {
  return loadComicOcrAssetBytes("dictionary", signal);
}
