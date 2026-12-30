/**
 * SlimSAM 클릭 마스크의 브라우저 연결부. 번들한 모델 자산과 고정한 ONNX 런타임을 주입한 분리기 하나를 페이지에서
 * 함께 쓰고, 마지막 그림의 인코더 결과를 기억해 같은 그림을 다시 누르면 디코더만 돌린다.
 *
 * 호출부(마스크 편집기)가 사용 시점에 import()로 불러온다. 그래서 ONNX 런타임·모델은 스튜디오 진입 그래프에
 * 들어가지 않고, 처음 클릭할 때만 내려받는다. data URL 그림만 받는다(다른 출처 그림으로 캔버스가 오염되지 않게).
 */
import { createStudioOnnxInferenceProvider } from "../studio-onnx-inference-provider";
import {
  loadStudioOnnxForegroundRuntime,
  loadStudioSlimSamDecoderBytes,
  loadStudioSlimSamEncoderBytes,
} from "../studio-onnx-runtime-assets";
import {
  applyStudioSlimSamMaskToPixels,
  createStudioSlimSamModelRegistry,
  createStudioSlimSamPointSegmenter,
  planStudioSlimSamResize,
  type StudioSlimSamImageEmbedding,
  type StudioSlimSamPointMask,
  type StudioSlimSamPointSegmenter,
  type StudioSlimSamResizePlan,
} from "./studio-onnx-slimsam";

export { applyStudioSlimSamMaskToPixels };

/** 클릭 마스크를 만들 그림의 픽셀 상한(마스크 편집기·무료 수리와 같은 4096²). */
export const STUDIO_SLIMSAM_MAX_SOURCE_PIXELS = 4096 * 4096;

let segmenter: StudioSlimSamPointSegmenter | null = null;

function sharedSegmenter(): StudioSlimSamPointSegmenter {
  segmenter ??= createStudioSlimSamPointSegmenter({
    loadEncoderBytes: loadStudioSlimSamEncoderBytes,
    loadDecoderBytes: loadStudioSlimSamDecoderBytes,
    createProvider: (executionProvider) => createStudioOnnxInferenceProvider({
      registry: createStudioSlimSamModelRegistry(),
      executionProvider,
      loadRuntime: loadStudioOnnxForegroundRuntime,
    }),
  });
  return segmenter;
}

function loadImage(source: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new globalThis.Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

/** 그림을 긴 변 1024로 줄이거나 늘린 RGBA와 크기 계획. 읽지 못하면 null. */
async function readResizedPixels(source: string) {
  if (!source.startsWith("data:image/") || typeof document === "undefined") return null;
  const image = await loadImage(source);
  if (!image || image.naturalWidth < 1 || image.naturalHeight < 1) return null;
  if (image.naturalWidth * image.naturalHeight > STUDIO_SLIMSAM_MAX_SOURCE_PIXELS) return null;
  const plan = planStudioSlimSamResize(image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = plan.resizedWidth;
  canvas.height = plan.resizedHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  try {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, plan.resizedWidth, plan.resizedHeight);
    return { plan, rgba: context.getImageData(0, 0, plan.resizedWidth, plan.resizedHeight).data };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function abortError(): Error {
  if (typeof DOMException === "function") return new DOMException("물체 선택을 취소했어요.", "AbortError");
  const error = new Error("물체 선택을 취소했어요.");
  error.name = "AbortError";
  return error;
}

/** 공유 작업(인코딩)은 그대로 두고, 이 호출만 자기 신호로 그만 기다린다. */
function awaitWithAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (cause: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(cause);
      },
    );
  });
}

export interface StudioSlimSamClickSessionDeps {
  readonly segmenter: () => StudioSlimSamPointSegmenter;
  readonly readPixels: (source: string) => Promise<{
    readonly plan: StudioSlimSamResizePlan;
    readonly rgba: Uint8ClampedArray;
  } | null>;
}

/**
 * 클릭 세션: 마지막 그림 하나의 인코딩만 기억한다(임베딩 두 개, 약 8MB). 인코딩은 여러 클릭이 함께 기다리는
 * 공유 작업이라 어느 호출의 취소 신호에도 묶지 않는다. 한 호출이 취소돼도 인코딩은 끝까지 돌아 다음 클릭이
 * 그대로 쓰고, 취소한 호출만 바로 AbortError로 끝난다. 실패한 인코딩은 기억하지 않는다.
 */
export function createStudioSlimSamClickSession(deps: StudioSlimSamClickSessionDeps) {
  let cached: { readonly source: string; readonly embedding: Promise<StudioSlimSamImageEmbedding> } | null = null;

  const embeddingFor = (source: string): Promise<StudioSlimSamImageEmbedding> => {
    if (cached?.source === source) return cached.embedding;
    const embedding = (async () => {
      const pixels = await deps.readPixels(source);
      if (!pixels) throw new Error("물체 선택에 쓸 그림을 읽지 못했어요.");
      return deps.segmenter().embed(pixels.rgba, pixels.plan);
    })();
    const entry = { source, embedding };
    cached = entry;
    embedding.catch(() => {
      if (cached === entry) cached = null;
    });
    return embedding;
  };

  return {
    async segment(
      source: string,
      point: { readonly x: number; readonly y: number },
      signal?: AbortSignal,
      compareContours = false,
    ): Promise<StudioSlimSamPointMask> {
      // 이미 취소된 호출은 다른 그림의 인코딩을 밀어내지 않도록 캐시를 건드리지 않는다.
      if (signal?.aborted) throw abortError();
      const embedding = await awaitWithAbort(embeddingFor(source), signal);
      if (signal?.aborted) throw abortError();
      return deps.segmenter().segment(embedding, point, { ...(signal && { signal }), ...(compareContours && { compareContours }) });
    },
    isPrepared(source: string): boolean {
      return cached?.source === source;
    },
  };
}

const session = createStudioSlimSamClickSession({ segmenter: sharedSegmenter, readPixels: readResizedPixels });

/**
 * 그림(data URL)에서 원본 좌표 (x, y)가 속한 물체의 마스크를 기기 안에서 찾는다. 처음에는 모델(약 14MB)을 받고
 * 그림을 인코딩해 몇 초 걸리고, 같은 그림의 다음 클릭은 디코더만 돈다. 실패하거나 취소되면 던진다.
 */
export function segmentStudioSlimSamPoint(
  source: string,
  point: { readonly x: number; readonly y: number },
  signal?: AbortSignal,
  compareContours = false,
): Promise<StudioSlimSamPointMask> {
  return session.segment(source, point, signal, compareContours);
}

/** 이 그림의 인코딩을 이미 마쳤거나 진행 중인지(안내 문구를 고르는 데 쓴다). */
export function isStudioSlimSamSourcePrepared(source: string): boolean {
  return session.isPrepared(source);
}
