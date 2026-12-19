/**
 * 깊이 추정 워커 쪽 자산 로더(REA 9회차). 이 모듈은 전용 워커(`studio-depth.worker.ts`)만 import한다.
 *
 * - 런타임: 전경 런타임과 같은 공용 로더가 웹 GPU 진입점과 일치하는 Asyncify wasm·mjs를
 *   Vite `?url`(같은 출처, 빌드 해시)로 고정한다. 깊이 워커는 기존대로 WASM 실행 경로만 쓴다.
 *   공용 로더는 전경 모델을 import하지 않으므로 다른 모델을 워커 번들에 넣지 않는다.
 * - 모델: 같은 출처 정적 자산(`?url`)을 받아 정확한 바이트 길이를 확인한다. SHA-256은 공급자가 세션을 만들기 전에
 *   확인한다. 응답이나 바이트가 30초 동안 하나도 오지 않으면 멈춘 것으로 보고 끊는다(REA 7 말풍선 글자 읽기
 *   로더와 같은 규칙). 받은 바이트는 워커 수명 동안만 기억한다(워커를 끝내면 HTTP 캐시에서 다시 받는다).
 */
import depthModelUrl from "../assets/depth-anything-v2-small-q4f16.onnx?url";

import { STUDIO_DEPTH_ANYTHING_BYTE_LENGTH } from "./studio-onnx-depth-anything";

import type { StudioOnnxRuntime } from "../studio-onnx-inference-provider";
import { loadStudioOnnxWebgpuRuntime } from "../toon-silicon-runtime/studio-onnx-webgpu-runtime";

/** 내려받는 동안 응답이나 바이트가 이 시간(밀리초) 동안 오지 않으면 멈춘 것으로 보고 끊는다. */
export const STUDIO_DEPTH_MODEL_STALL_MS = 30_000;

/** 모델을 받지 못했거나(HTTP 상태가 있으면 status) 길이가 등록 정보와 다를 때. */
export class StudioDepthAssetError extends Error {
  readonly code: "modelLoad" | "modelIntegrity";
  readonly status?: number;

  constructor(code: "modelLoad" | "modelIntegrity", status?: number) {
    super(`studio-depth:${code}`);
    this.name = "StudioDepthAssetError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

let runtimePromise: Promise<StudioOnnxRuntime> | null = null;

/** 워커 안 ONNX Runtime(한 번만 불러오고, 실패하면 다음 호출이 다시 시도한다). */
export function loadStudioDepthRuntime(): Promise<StudioOnnxRuntime> {
  runtimePromise ??= loadStudioOnnxWebgpuRuntime().catch((cause: unknown) => {
    runtimePromise = null;
    throw cause;
  });
  return runtimePromise;
}

/** 지금 런타임의 WASM 스레드 수(공급자가 세션을 만들 때 정한 값). 런타임이 없으면 0. */
export async function studioDepthRuntimeThreadCount(): Promise<number> {
  if (!runtimePromise) return 0;
  const runtime = await runtimePromise;
  const threads = runtime.env?.wasm?.numThreads;
  return typeof threads === "number" && Number.isSafeInteger(threads) && threads > 0 ? threads : 1;
}

/** 응답 본문을 정확한 길이의 버퍼로 읽는다. 조각마다 onChunk(받은 바이트)를 부른다. */
async function readBody(response: Response, onChunk: (loaded: number) => void): Promise<Uint8Array> {
  const expected = STUDIO_DEPTH_ANYTHING_BYTE_LENGTH;
  const body = response.body;
  if (body === null) {
    let whole: Uint8Array;
    try {
      whole = new Uint8Array(await response.arrayBuffer());
    } catch {
      throw new StudioDepthAssetError("modelLoad");
    }
    if (whole.byteLength !== expected) throw new StudioDepthAssetError("modelIntegrity");
    onChunk(whole.byteLength);
    return whole;
  }
  const reader = body.getReader();
  const bytes = new Uint8Array(expected);
  let length = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch {
      throw new StudioDepthAssetError("modelLoad");
    }
    if (chunk.done) break;
    if (length + chunk.value.byteLength > expected) {
      reader.cancel().catch(() => undefined);
      throw new StudioDepthAssetError("modelIntegrity");
    }
    bytes.set(chunk.value, length);
    length += chunk.value.byteLength;
    onChunk(length);
  }
  if (length !== expected) throw new StudioDepthAssetError("modelIntegrity");
  return bytes;
}

/**
 * 깊이 추정 모델 바이트(같은 출처 정적 자산). onProgress(받은 바이트, 전체 바이트)로 진행률을 알린다. 응답·바이트가
 * 30초 동안 오지 않으면 끊고 modelLoad로 끝낸다. 취소는 워커를 끝내는 것으로 한다(이 함수는 신호를 받지 않는다).
 */
export async function loadStudioDepthAnythingModelBytes(
  onProgress: (loaded: number, total: number) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array> {
  const controller = new AbortController();
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const rearm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => controller.abort(), STUDIO_DEPTH_MODEL_STALL_MS);
  };
  rearm();
  try {
    let response: Response;
    try {
      response = await fetchImpl(depthModelUrl, { signal: controller.signal });
    } catch {
      throw new StudioDepthAssetError("modelLoad");
    }
    if (!response.ok) throw new StudioDepthAssetError("modelLoad", response.status);
    rearm();
    return await readBody(response, (loaded) => {
      rearm();
      onProgress(loaded, STUDIO_DEPTH_ANYTHING_BYTE_LENGTH);
    });
  } finally {
    clearTimeout(watchdog);
  }
}
