/**
 * SlimSAM-77 클릭 마스크 — 그림에서 누른 점이 속한 물체를 기기 안 ONNX(onnxruntime-web)로 찾아 마스크로 만든다.
 *
 * 경쟁 AI 웹툰 도구의 "클릭 한 번으로 물체 선택"을 키·서버 없이 제공한다. 원본 픽셀은 기기를 떠나지 않고,
 * 내려받는 것은 버전·SHA-256을 고정한 모델 두 개(이미지 인코더 약 8.9MB, 마스크 디코더 약 4.9MB)와 ONNX Runtime
 * WASM뿐이다. 이미지 인코더는 그림마다 한 번(몇 초), 디코더는 클릭마다(0.1초 안팎) 돈다.
 *
 * 모델: SlimSAM(Chen et al., arXiv:2312.05284 — Segment Anything을 가지치기·증류한 경량판, Apache-2.0)의
 * slimsam-77-uniform Transformers.js ONNX 변환(양자화). 디코더는 이 저장소의 ONNX 실행 틀이 int64를 받지 않아
 * input_labels 앞에 Cast(int32→int64) 노드 하나를 더한 파생본이다(출력은 원본과 같다, assets/*.LICENSE.md).
 *
 * 전처리·후처리는 Transformers.js SamProcessor 계약을 따른다: 긴 변을 1024로 쌍선형 크기 조정 → 0..1 → ImageNet
 * 평균·표준편차 정규화 → 오른쪽·아래를 0으로 채워 1024². 점 좌표는 크기 조정한 그림 기준이다. 디코더가 내는
 * 256² 로짓 3장 가운데 예측 IoU가 가장 높은 것을 원본 크기로 쌍선형 표본해 0보다 큰 곳을 마스크로 본다.
 *
 * 이 모듈은 런타임·자산을 모른다(공급자는 호출부가 주입한다). Vite `?url` 자산과 브라우저 캔버스는
 * studio-onnx-slimsam-runtime.ts가 맡는다.
 */
import type {
  StudioOnnxExecutionProvider,
  StudioOnnxInferenceProvider,
  StudioOnnxInferenceResult,
  StudioOnnxTensorValue,
} from "../studio-onnx-inference-provider";
import {
  createStudioOnnxModelRegistry,
  type StudioOnnxModelDescriptor,
  type StudioOnnxModelRegistry,
} from "../wasm64/onnx-model-registry";

export const STUDIO_SLIMSAM_ENCODER_MODEL_ID = "slimsam-77-vision-encoder" as const;
export const STUDIO_SLIMSAM_DECODER_MODEL_ID = "slimsam-77-mask-decoder" as const;
export const STUDIO_SLIMSAM_MODEL_VERSION = "1" as const;
export const STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH = 8_882_165 as const;
export const STUDIO_SLIMSAM_DECODER_BYTE_LENGTH = 4_903_909 as const;
export const STUDIO_SLIMSAM_ENCODER_SHA256 =
  "sha256:cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971" as const;
export const STUDIO_SLIMSAM_DECODER_SHA256 =
  "sha256:20e753c35172ee2fb8bba11bda3c79bc3b78a6e28694eb60c9d1aea63991d58d" as const;
/** 인코더 입력 한 변(px). */
export const STUDIO_SLIMSAM_INPUT_SIZE = 1024 as const;
/** 디코더가 내는 마스크 로짓 한 변(px). 1024² 패딩 입력 전체를 덮는다. */
export const STUDIO_SLIMSAM_MASK_SIZE = 256 as const;
/** 디코더가 한 번에 내는 마스크 후보 수. */
export const STUDIO_SLIMSAM_MASK_CANDIDATES = 3 as const;

const EMBEDDING_SHAPE = Object.freeze([1, 256, 64, 64]);
const EMBEDDING_ELEMENTS = 256 * 64 * 64;
const INPUT_PIXELS = STUDIO_SLIMSAM_INPUT_SIZE * STUDIO_SLIMSAM_INPUT_SIZE;
const MASK_PIXELS = STUDIO_SLIMSAM_MASK_SIZE * STUDIO_SLIMSAM_MASK_SIZE;
const IMAGENET_MEAN = Object.freeze([0.485, 0.456, 0.406] as const);
const IMAGENET_STD = Object.freeze([0.229, 0.224, 0.225] as const);

export const STUDIO_SLIMSAM_ENCODER_DESCRIPTOR: StudioOnnxModelDescriptor = Object.freeze({
  id: STUDIO_SLIMSAM_ENCODER_MODEL_ID,
  version: STUDIO_SLIMSAM_MODEL_VERSION,
  sha256: STUDIO_SLIMSAM_ENCODER_SHA256,
  byteBudget: STUDIO_SLIMSAM_ENCODER_BYTE_LENGTH,
  inputs: Object.freeze([
    Object.freeze({
      name: "pixel_values",
      elementType: "float32" as const,
      shape: Object.freeze([1, 3, STUDIO_SLIMSAM_INPUT_SIZE, STUDIO_SLIMSAM_INPUT_SIZE]),
    }),
  ]),
  outputs: Object.freeze([
    Object.freeze({ name: "image_embeddings", elementType: "float32" as const, shape: EMBEDDING_SHAPE }),
    Object.freeze({ name: "image_positional_embeddings", elementType: "float32" as const, shape: EMBEDDING_SHAPE }),
  ]),
});

export const STUDIO_SLIMSAM_DECODER_DESCRIPTOR: StudioOnnxModelDescriptor = Object.freeze({
  id: STUDIO_SLIMSAM_DECODER_MODEL_ID,
  version: STUDIO_SLIMSAM_MODEL_VERSION,
  sha256: STUDIO_SLIMSAM_DECODER_SHA256,
  byteBudget: STUDIO_SLIMSAM_DECODER_BYTE_LENGTH,
  inputs: Object.freeze([
    Object.freeze({ name: "input_points", elementType: "float32" as const, shape: Object.freeze([1, 1, 1, 2]) }),
    Object.freeze({ name: "input_labels", elementType: "int32" as const, shape: Object.freeze([1, 1, 1]) }),
    Object.freeze({ name: "image_embeddings", elementType: "float32" as const, shape: EMBEDDING_SHAPE }),
    Object.freeze({ name: "image_positional_embeddings", elementType: "float32" as const, shape: EMBEDDING_SHAPE }),
  ]),
  outputs: Object.freeze([
    Object.freeze({ name: "iou_scores", elementType: "float32" as const, shape: Object.freeze([1, 1, STUDIO_SLIMSAM_MASK_CANDIDATES]) }),
    Object.freeze({
      name: "pred_masks",
      elementType: "float32" as const,
      shape: Object.freeze([1, 1, STUDIO_SLIMSAM_MASK_CANDIDATES, STUDIO_SLIMSAM_MASK_SIZE, STUDIO_SLIMSAM_MASK_SIZE]),
    }),
  ]),
});

export function createStudioSlimSamModelRegistry(): StudioOnnxModelRegistry {
  return createStudioOnnxModelRegistry([STUDIO_SLIMSAM_ENCODER_DESCRIPTOR, STUDIO_SLIMSAM_DECODER_DESCRIPTOR]);
}

/** 원본 크기와, 긴 변을 1024로 맞춘 인코더 입력 크기. */
export interface StudioSlimSamResizePlan {
  readonly width: number;
  readonly height: number;
  readonly resizedWidth: number;
  readonly resizedHeight: number;
}

/** 긴 변을 1024로 맞춘 크기(SamProcessor와 같이 반올림). 크기가 잘못되면 RangeError. */
export function planStudioSlimSamResize(width: number, height: number): StudioSlimSamResizePlan {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError("물체 선택에 쓸 그림 크기가 올바르지 않아요.");
  }
  const scale = STUDIO_SLIMSAM_INPUT_SIZE / Math.max(width, height);
  const fit = (value: number) => Math.min(STUDIO_SLIMSAM_INPUT_SIZE, Math.max(1, Math.floor(value * scale + 0.5)));
  return Object.freeze({ width, height, resizedWidth: fit(width), resizedHeight: fit(height) });
}

/**
 * 크기를 조정한 RGBA(resizedWidth × resizedHeight)를 인코더 NCHW 입력으로 바꾼다. 그림 밖(오른쪽·아래)은 정규화한
 * 뒤의 0으로 채운다. 크기가 계획과 다르면 RangeError(모양이 어긋난 입력이 세션까지 가지 않게).
 */
export function preprocessStudioSlimSamPixels(
  rgba: Uint8Array | Uint8ClampedArray,
  plan: StudioSlimSamResizePlan,
): Float32Array {
  const { resizedWidth: width, resizedHeight: height } = plan;
  if (rgba.length !== width * height * 4) {
    throw new RangeError("물체 선택 입력 RGBA 버퍼 길이가 크기와 맞지 않아요.");
  }
  const data = new Float32Array(3 * INPUT_PIXELS);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const source = (y * width + x) * 4;
      const target = y * STUDIO_SLIMSAM_INPUT_SIZE + x;
      for (let channel = 0; channel < 3; channel += 1) {
        data[channel * INPUT_PIXELS + target] = (rgba[source + channel]! / 255 - IMAGENET_MEAN[channel]!) / IMAGENET_STD[channel]!;
      }
    }
  }
  return data;
}

/** 원본 좌표의 점을 인코더 입력 좌표로 옮긴다(그림 안으로 가둔다). */
export function studioSlimSamInputPoint(plan: StudioSlimSamResizePlan, x: number, y: number): readonly [number, number] {
  const clampedX = Math.min(plan.width, Math.max(0, Number.isFinite(x) ? x : 0));
  const clampedY = Math.min(plan.height, Math.max(0, Number.isFinite(y) ? y : 0));
  return [clampedX * (plan.resizedWidth / plan.width), clampedY * (plan.resizedHeight / plan.height)];
}

/** 예측 IoU가 가장 높은 마스크 후보. 유한한 값이 없으면 -1. */
export function pickStudioSlimSamMask(iouScores: ArrayLike<number>): number {
  let best = -1;
  for (let index = 0; index < iouScores.length; index += 1) {
    const score = iouScores[index]!;
    if (Number.isFinite(score) && (best < 0 || score > iouScores[best]!)) best = index;
  }
  return best;
}

/**
 * 디코더 로짓(후보 3장 × 256²) 가운데 maskIndex 장을 원본 크기(width × height)로 쌍선형 표본해 0보다 큰 곳을 255로
 * 둔 마스크. 256² 로짓은 1024² 패딩 입력 전체를 덮으므로 원본 픽셀 중심을 크기 조정한 그림 좌표로 옮긴 뒤 4로 나눠
 * 표본한다(1024로 키워 자르고 원본 크기로 줄이는 두 단계와 같은 결과를 한 번에 낸다).
 */
export function upsampleStudioSlimSamMask(
  logits: Float32Array,
  maskIndex: number,
  plan: StudioSlimSamResizePlan,
): Uint8Array {
  if (logits.length !== STUDIO_SLIMSAM_MASK_CANDIDATES * MASK_PIXELS) {
    throw new RangeError("물체 선택 마스크 출력 길이가 모델 크기와 맞지 않아요.");
  }
  if (!Number.isInteger(maskIndex) || maskIndex < 0 || maskIndex >= STUDIO_SLIMSAM_MASK_CANDIDATES) {
    throw new RangeError("물체 선택 마스크 후보 번호가 올바르지 않아요.");
  }
  const { width, height } = plan;
  const offset = maskIndex * MASK_PIXELS;
  const last = STUDIO_SLIMSAM_MASK_SIZE - 1;
  const ratioX = plan.resizedWidth / width / 4;
  const ratioY = plan.resizedHeight / height / 4;
  // 열마다 같은 표본 위치를 쓰므로 미리 계산한다.
  const left = new Int32Array(width);
  const right = new Int32Array(width);
  const weightX = new Float32Array(width);
  for (let x = 0; x < width; x += 1) {
    const sample = (x + 0.5) * ratioX - 0.5;
    const floor = Math.floor(sample);
    left[x] = Math.min(last, Math.max(0, floor));
    right[x] = Math.min(last, Math.max(0, floor + 1));
    weightX[x] = Math.min(1, Math.max(0, sample - floor));
  }
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const sample = (y + 0.5) * ratioY - 0.5;
    const floor = Math.floor(sample);
    const top = offset + Math.min(last, Math.max(0, floor)) * STUDIO_SLIMSAM_MASK_SIZE;
    const bottom = offset + Math.min(last, Math.max(0, floor + 1)) * STUDIO_SLIMSAM_MASK_SIZE;
    const weightY = Math.min(1, Math.max(0, sample - floor));
    for (let x = 0; x < width; x += 1) {
      const wx = weightX[x]!;
      const upper = logits[top + left[x]!]! * (1 - wx) + logits[top + right[x]!]! * wx;
      const lower = logits[bottom + left[x]!]! * (1 - wx) + logits[bottom + right[x]!]! * wx;
      if (upper * (1 - weightY) + lower * weightY > 0) mask[y * width + x] = 255;
    }
  }
  return mask;
}

/** 인코더 결과. 같은 그림에 여러 번 클릭할 때 다시 쓴다. */
export interface StudioSlimSamImageEmbedding {
  readonly plan: StudioSlimSamResizePlan;
  readonly imageEmbeddings: Float32Array;
  readonly positionalEmbeddings: Float32Array;
}

export interface StudioSlimSamContour {
  readonly index: number;
  readonly score: number;
  /** 원고 비율을 유지한 축소 마스크. 사용자에게 실제 윤곽을 보여 줄 때만 쓴다. */
  readonly preview: Uint8Array;
}

export interface StudioSlimSamContours {
  readonly width: number;
  readonly height: number;
  readonly options: readonly StudioSlimSamContour[];
  readonly readMask: (index: number) => Uint8Array;
}

function distinctContours(
  scores: Float32Array, logits: Float32Array, plan: StudioSlimSamResizePlan,
): StudioSlimSamContours | undefined {
  const scale = Math.min(1, 96 / Math.max(plan.width, plan.height));
  const width = Math.max(1, Math.round(plan.width * scale));
  const height = Math.max(1, Math.round(plan.height * scale));
  const options: StudioSlimSamContour[] = [];
  const order = Array.from(scores.keys()).filter(i => Number.isFinite(scores[i])).sort((a, b) => scores[b]! - scores[a]!);
  for (const index of order) {
    const preview = upsampleStudioSlimSamMask(logits, index, { ...plan, width, height });
    if (!preview.includes(255)) continue;
    const sameShape = options.some(other => {
      let difference = 0;
      let union = 0;
      for (let i = 0; i < preview.length; i++) {
        if (other.preview[i] || preview[i]) union++;
        if (other.preview[i] !== preview[i]) difference++;
      }
      return difference <= union * 0.012;
    });
    if (!sameShape) options.push({ index, score: scores[index]!, preview });
  }
  if (!options.length) return undefined;
  // 4096² 버퍼를 후보마다 보관하지 않는다. 선택할 때만 원래 해상도로 복원한다.
  return {
    width, height, options,
    readMask: (index) => {
      if (!options.some(item => item.index === index)) throw new RangeError("선택할 수 없는 윤곽이에요.");
      return upsampleStudioSlimSamMask(logits, index, plan);
    },
  };
}

/** 클릭 한 번의 결과: 원본 크기 마스크(0 또는 255), 모델이 예측한 IoU, 실제로 돈 실행 경로. */
export interface StudioSlimSamPointMask {
  readonly contours?: StudioSlimSamContours;
  readonly width: number;
  readonly height: number;
  readonly mask: Uint8Array;
  readonly score: number;
  readonly executionProvider: StudioOnnxExecutionProvider;
}

export interface StudioSlimSamPointSegmenter {
  /** 크기를 조정한 RGBA(plan.resizedWidth × plan.resizedHeight)를 인코더에 넣는다. */
  embed(
    rgba: Uint8Array | Uint8ClampedArray,
    plan: StudioSlimSamResizePlan,
    options?: { readonly signal?: AbortSignal },
  ): Promise<StudioSlimSamImageEmbedding>;
  /** 원본 좌표 (x, y)가 속한 물체의 마스크. */
  segment(
    embedding: StudioSlimSamImageEmbedding,
    point: { readonly x: number; readonly y: number },
    options?: { readonly signal?: AbortSignal; readonly compareContours?: boolean },
  ): Promise<StudioSlimSamPointMask>;
  dispose(): Promise<void>;
}

export interface CreateStudioSlimSamPointSegmenterOptions {
  readonly createProvider: (executionProvider: StudioOnnxExecutionProvider) => StudioOnnxInferenceProvider;
  readonly loadEncoderBytes: () => Promise<Uint8Array>;
  readonly loadDecoderBytes: () => Promise<Uint8Array>;
  /**
   * 실행 경로. 기본은 WASM 하나다: 양자화(int8) 모델은 WebGPU 실행기에서 많은 연산이 CPU로 되돌아가 오히려
   * 느릴 수 있다. 경로가 한 번 실패하면 이 분리기가 살아 있는 동안 다시 쓰지 않는다.
   */
  readonly executionProviders?: readonly StudioOnnxExecutionProvider[];
}

function createAbortError(): Error {
  if (typeof DOMException === "function") return new DOMException("물체 선택을 취소했어요.", "AbortError");
  const error = new Error("물체 선택을 취소했어요.");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

function isAbortFailure(cause: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!(cause instanceof Error)) return false;
  return cause.name === "AbortError" || (cause as { readonly code?: unknown }).code === "aborted";
}

function float32Output(outputs: Readonly<Record<string, StudioOnnxTensorValue>>, name: string, elements: number): Float32Array {
  const value = outputs[name];
  if (!value || value.elementType !== "float32" || !(value.data instanceof Float32Array) || value.data.length !== elements) {
    throw new RangeError(`물체 선택 모델 출력(${name})이 없거나 형식이 달라요.`);
  }
  return value.data;
}

const DEFAULT_EXECUTION_PROVIDERS = Object.freeze(["wasm"] as const satisfies readonly StudioOnnxExecutionProvider[]);

/**
 * 인코더·디코더를 한 공급자에서 돌리는 클릭 마스크 분리기. 호출은 차례로 처리한다(공급자의 epoch 계약이 겹친
 * 호출의 지난 결과를 버리므로, 겹치면 서로를 실패시킨다). 실패한 실행 경로는 다음 경로로 넘긴다.
 */
export function createStudioSlimSamPointSegmenter(
  options: CreateStudioSlimSamPointSegmenterOptions,
): StudioSlimSamPointSegmenter {
  const routes = options.executionProviders ?? DEFAULT_EXECUTION_PROVIDERS;
  const providers = new Map<StudioOnnxExecutionProvider, StudioOnnxInferenceProvider>();
  const retired = new Set<StudioOnnxExecutionProvider>();
  let encoderBytes: Promise<Uint8Array> | null = null;
  let decoderBytes: Promise<Uint8Array> | null = null;
  let requestCounter = 0;
  let chain: Promise<void> = Promise.resolve();
  let disposed = false;

  const bytesOf = (kind: "encoder" | "decoder"): Promise<Uint8Array> => {
    if (kind === "encoder") {
      encoderBytes ??= options.loadEncoderBytes().catch((cause: unknown) => {
        encoderBytes = null;
        throw cause;
      });
      return encoderBytes;
    }
    decoderBytes ??= options.loadDecoderBytes().catch((cause: unknown) => {
      decoderBytes = null;
      throw cause;
    });
    return decoderBytes;
  };

  const infer = async (
    kind: "encoder" | "decoder",
    inputs: readonly StudioOnnxTensorValue[],
    signal?: AbortSignal,
  ): Promise<{ readonly result: StudioOnnxInferenceResult; readonly route: StudioOnnxExecutionProvider }> => {
    if (disposed) throw new Error("물체 선택 분리기가 이미 해제됐어요.");
    throwIfAborted(signal);
    const bytes = await bytesOf(kind);
    throwIfAborted(signal);
    const descriptor = kind === "encoder" ? STUDIO_SLIMSAM_ENCODER_DESCRIPTOR : STUDIO_SLIMSAM_DECODER_DESCRIPTOR;
    let lastFailure: unknown = null;
    for (const route of routes) {
      if (retired.has(route)) continue;
      let provider = providers.get(route);
      if (!provider) {
        provider = options.createProvider(route);
        providers.set(route, provider);
      }
      requestCounter += 1;
      const epoch = Object.freeze({ request: requestCounter, stroke: 0, document: 0 });
      provider.setEpoch(epoch);
      try {
        const result = await provider.infer({
          modelId: descriptor.id,
          version: descriptor.version,
          source: Object.freeze({ kind: "bytes" as const, bytes }),
          epoch,
          inputs,
          ...(signal ? { signal } : {}),
        });
        throwIfAborted(signal);
        return { result, route };
      } catch (cause) {
        if (isAbortFailure(cause, signal)) throw createAbortError();
        lastFailure = cause;
        retired.add(route);
        providers.delete(route);
        await provider.dispose().catch(() => undefined);
      }
    }
    throw lastFailure instanceof Error ? lastFailure : new Error("물체 선택 모델을 실행하지 못했어요.");
  };

  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.then(work);
    chain = run.then(() => undefined, () => undefined);
    return run;
  };

  const segmenter: StudioSlimSamPointSegmenter = {
    embed(rgba, plan, embedOptions = {}) {
      return serialize(async () => {
        const pixelValues = preprocessStudioSlimSamPixels(rgba, plan);
        const { result } = await infer("encoder", Object.freeze([
          Object.freeze({
            name: "pixel_values",
            elementType: "float32" as const,
            dims: Object.freeze([1, 3, STUDIO_SLIMSAM_INPUT_SIZE, STUDIO_SLIMSAM_INPUT_SIZE]),
            data: pixelValues,
          }),
        ]), embedOptions.signal);
        return Object.freeze({
          plan,
          imageEmbeddings: float32Output(result.outputs, "image_embeddings", EMBEDDING_ELEMENTS),
          positionalEmbeddings: float32Output(result.outputs, "image_positional_embeddings", EMBEDDING_ELEMENTS),
        });
      });
    },
    segment(embedding, point, segmentOptions = {}) {
      return serialize(async () => {
        const [x, y] = studioSlimSamInputPoint(embedding.plan, point.x, point.y);
        const { result } = await infer("decoder", Object.freeze([
          Object.freeze({ name: "input_points", elementType: "float32" as const, dims: Object.freeze([1, 1, 1, 2]), data: Float32Array.of(x, y) }),
          Object.freeze({ name: "input_labels", elementType: "int32" as const, dims: Object.freeze([1, 1, 1]), data: Int32Array.of(1) }),
          Object.freeze({ name: "image_embeddings", elementType: "float32" as const, dims: EMBEDDING_SHAPE, data: embedding.imageEmbeddings }),
          Object.freeze({ name: "image_positional_embeddings", elementType: "float32" as const, dims: EMBEDDING_SHAPE, data: embedding.positionalEmbeddings }),
        ]), segmentOptions.signal);
        const scores = float32Output(result.outputs, "iou_scores", STUDIO_SLIMSAM_MASK_CANDIDATES);
        const best = pickStudioSlimSamMask(scores);
        if (best < 0) throw new RangeError("물체 선택 모델이 쓸 수 있는 마스크를 내지 않았어요.");
        const logits = float32Output(result.outputs, "pred_masks", STUDIO_SLIMSAM_MASK_CANDIDATES * MASK_PIXELS);
        const contours = segmentOptions.compareContours ? distinctContours(scores, logits, embedding.plan) : undefined;
        let mask = upsampleStudioSlimSamMask(logits, best, embedding.plan);
        let selected = best;
        // 가는 장식이 축소본에서 사라져도 실제 크기에 남아 있으면 여전히 첫 선택으로 쓸 수 있다.
        const first = contours?.options[0];
        if (contours && first && first.index !== best && !mask.includes(255)) {
          selected = first.index;
          mask = contours.readMask(selected);
        }
        return Object.freeze({
          width: embedding.plan.width,
          height: embedding.plan.height,
          mask,
          score: scores[selected]!,
          ...(contours && contours.options.length > 1 && first?.index === selected && { contours }),
          executionProvider: result.receipt.activeExecutionProvider,
        });
      });
    },
    async dispose() {
      disposed = true;
      const live = [...providers.values()];
      providers.clear();
      await Promise.all(live.map((provider) => provider.dispose().catch(() => undefined)));
    },
  };
  return Object.freeze(segmenter);
}

/**
 * 마스크 캔버스 픽셀(RGBA)에 클릭 결과를 더하거나(흰색 불투명) 뺀다(투명). 바꾼 픽셀 수를 돌려준다.
 * 크기가 다르면 RangeError.
 */
export function applyStudioSlimSamMaskToPixels(
  pixels: Uint8ClampedArray,
  mask: Uint8Array,
  mode: "add" | "erase",
): number {
  if (pixels.length !== mask.length * 4) {
    throw new RangeError("물체 선택 마스크 크기가 편집 중인 마스크와 달라요.");
  }
  let changed = 0;
  for (let index = 0; index < mask.length; index += 1) {
    if (mask[index] === 0) continue;
    const offset = index * 4;
    const value = mode === "add" ? 255 : 0;
    if (pixels[offset] === value && pixels[offset + 1] === value && pixels[offset + 2] === value && pixels[offset + 3] === value) {
      continue;
    }
    pixels[offset] = value;
    pixels[offset + 1] = value;
    pixels[offset + 2] = value;
    pixels[offset + 3] = value;
    changed += 1;
  }
  return changed;
}
