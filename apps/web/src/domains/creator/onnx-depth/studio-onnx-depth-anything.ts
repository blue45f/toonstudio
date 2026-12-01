/**
 * 기기 안 깊이 추정 모델(Depth Anything V2 Small q4f16)의 등록 정보와 순수 전처리(REA 9회차).
 *
 * 상수·서술자·크기 계획·전처리만 둔다(런타임·자산·워커를 모른다). 바이트 길이와 SHA-256은 번들한 자산
 * `../assets/depth-anything-v2-small-q4f16.onnx`와 같고, 출처·라이선스는 같은 폴더의 `.LICENSE.md`가 정본이다.
 *
 * - 그래프의 입력은 `pixel_values` float32 [배치, 3, 높이, 너비](가변), 출력은 `predicted_depth` float32
 *   [배치, 14·⌊h/14⌋, 14·⌊w/14⌋]다. 실행 틀은 고정 양수 차원만 받으므로 518²(보통 기기)와 392²(메모리가 적은
 *   기기) 서술자 두 개를 둔다. 같은 바이트·해시이고 한 기기에서는 하나만 쓴다(세션 하나).
 * - 출력은 상대 역깊이다(값이 클수록 가깝다). 단위가 없으므로 형태 필드가 마스크 안에서 다시 정규화한다.
 * - 입력은 정사각형으로 늘린다(비율 무시). 고정 518² 서술자에서는 늘리기가 가장자리 반복 레터박스보다 원래 비율
 *   추론에 가깝다(REA 9 반박 검토 확인 2). 긴 변이 짧은 변의 2배를 넘으면 늘림이 커져 거절한다.
 * - WASM으로만 돌린다: q4f16의 fp16 커널은 WASM CPU 경로에 있어 WebGPU `shader-f16` 없이 돈다. WebGPU는 브라우저에서
 *   결과가 같다는 검사를 통과한 뒤에 연다(REA 7 선례).
 */
import {
  createStudioOnnxModelRegistry,
  type StudioOnnxModelDescriptor,
  type StudioOnnxModelRegistry,
} from "../studio-onnx-model-registry";

export const STUDIO_DEPTH_ANYTHING_MODEL_ID = "depth-anything-v2-small-q4f16" as const;
/** 메모리가 적은 기기용 서술자(같은 파일, 392² 입력). */
export const STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID = "depth-anything-v2-small-q4f16-392" as const;
export const STUDIO_DEPTH_ANYTHING_MODEL_VERSION = "1" as const;
/** `depth-anything-v2-small-q4f16.onnx`(onnx-community 변환본과 바이트 동일)의 바이트 길이. */
export const STUDIO_DEPTH_ANYTHING_BYTE_LENGTH = 19_126_267 as const;
export const STUDIO_DEPTH_ANYTHING_SHA256 =
  "sha256:eca72971aea64216d767c70c534160de53b5435b588d362bac6dbd5a73f9bf1e" as const;

export const STUDIO_DEPTH_ANYTHING_TENSORS = Object.freeze({
  input: "pixel_values",
  output: "predicted_depth",
} as const);

/** 기기 등급. 거친 포인터(휴대 기기)나 deviceMemory ≤ 4이면 "constrained"다(업로드 디코드 상한과 같은 규칙). */
export type StudioDepthDeviceClass = "standard" | "constrained";
export type StudioDepthInputSize = 518 | 392;

export const STUDIO_DEPTH_INPUT_SIZE: Readonly<Record<StudioDepthDeviceClass, StudioDepthInputSize>> = Object.freeze({
  standard: 518,
  constrained: 392,
});
/** 형태 필드(작업 해상도)의 긴 변 상한. */
export const STUDIO_DEPTH_WORK_MAX_SIDE: Readonly<Record<StudioDepthDeviceClass, number>> = Object.freeze({
  standard: 1024,
  constrained: 768,
});
/** 긴 변 ÷ 짧은 변 상한. 넘으면 컷 자동 감지로 나눈 뒤 쓰도록 거절한다. */
export const STUDIO_DEPTH_MAX_ASPECT = 2;

/** ImageNet 평균·표준편차(DPTImageProcessor preprocessor_config.json). */
const IMAGENET_MEAN: readonly number[] = [0.485, 0.456, 0.406];
const IMAGENET_STD: readonly number[] = [0.229, 0.224, 0.225];

function descriptor(id: string, size: StudioDepthInputSize): StudioOnnxModelDescriptor {
  return Object.freeze({
    id,
    version: STUDIO_DEPTH_ANYTHING_MODEL_VERSION,
    sha256: STUDIO_DEPTH_ANYTHING_SHA256,
    byteBudget: STUDIO_DEPTH_ANYTHING_BYTE_LENGTH,
    inputs: Object.freeze([
      Object.freeze({
        name: STUDIO_DEPTH_ANYTHING_TENSORS.input,
        elementType: "float32" as const,
        shape: Object.freeze([1, 3, size, size]),
      }),
    ]),
    outputs: Object.freeze([
      Object.freeze({
        name: STUDIO_DEPTH_ANYTHING_TENSORS.output,
        elementType: "float32" as const,
        shape: Object.freeze([1, size, size]),
      }),
    ]),
  });
}

/** 518²: `pixel_values` float32 [1,3,518,518] → `predicted_depth` float32 [1,518,518]. */
export const STUDIO_DEPTH_ANYTHING_DESCRIPTOR = descriptor(STUDIO_DEPTH_ANYTHING_MODEL_ID, 518);
/** 392²(메모리가 적은 기기): [1,3,392,392] → [1,392,392]. 같은 바이트·해시. */
export const STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR = descriptor(STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID, 392);

/** 두 서술자를 함께 등록한 레지스트리. 공급자를 만들 때마다 새로 만든다(얼린 값이라 공유해도 된다). */
export function createStudioDepthAnythingModelRegistry(): StudioOnnxModelRegistry {
  return createStudioOnnxModelRegistry([STUDIO_DEPTH_ANYTHING_DESCRIPTOR, STUDIO_DEPTH_ANYTHING_COMPACT_DESCRIPTOR]);
}

/** 입력 크기에 맞는 서술자 id. */
export function studioDepthAnythingModelIdForSize(size: StudioDepthInputSize): string {
  return size === 518 ? STUDIO_DEPTH_ANYTHING_MODEL_ID : STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID;
}

export function isStudioDepthInputSize(value: unknown): value is StudioDepthInputSize {
  return value === 518 || value === 392;
}

export type StudioDepthInputRefusal = "empty" | "tooElongated" | "tooLarge";

export type StudioDepthInputPlan =
  | {
      readonly ok: true;
      /** 모델 입력 한 변(정사각형으로 늘린다). */
      readonly size: StudioDepthInputSize;
      readonly stretch: true;
      /** 형태 필드(작업 해상도) 크기. 원본 비율을 지키고 긴 변을 상한 안으로 줄인다(키우지 않는다). */
      readonly workWidth: number;
      readonly workHeight: number;
    }
  | { readonly ok: false; readonly reason: StudioDepthInputRefusal };

/**
 * 원본 자연 크기 W×H로 입력·작업 해상도를 정한다. 빈 크기는 empty, 긴 변/짧은 변 > 2는 tooElongated,
 * W·H > pixelLimit(엔진 상한과 이 기기의 디코드 상한 중 작은 값)는 tooLarge다.
 */
export function planStudioDepthInput(
  width: number,
  height: number,
  deviceClass: StudioDepthDeviceClass,
  pixelLimit: number,
): StudioDepthInputPlan {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return { ok: false, reason: "empty" };
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (Math.max(w, h) / Math.min(w, h) > STUDIO_DEPTH_MAX_ASPECT) return { ok: false, reason: "tooElongated" };
  if (Number.isFinite(pixelLimit) && pixelLimit > 0 && w * h > pixelLimit) return { ok: false, reason: "tooLarge" };
  const maxSide = STUDIO_DEPTH_WORK_MAX_SIDE[deviceClass];
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return {
    ok: true,
    size: STUDIO_DEPTH_INPUT_SIZE[deviceClass],
    stretch: true,
    workWidth: Math.max(1, Math.round(w * scale)),
    workHeight: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * 정사각형으로 늘린 RGBA(size×size)를 모델 입력으로 바꾼다: 흰 바탕에 합성(투명한 곳은 흰색) → /255 → ImageNet
 * 평균·표준편차 정규화 → NCHW float32. 입력은 바꾸지 않는다.
 */
export function preprocessStudioDepthPixels(rgba: Uint8ClampedArray, size: number): Float32Array {
  const count = size * size;
  if (!Number.isInteger(size) || size < 1 || rgba.length < count * 4) {
    throw new RangeError("깊이 추정 입력 픽셀의 크기가 맞지 않아요.");
  }
  const out = new Float32Array(3 * count);
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const alpha = rgba[offset + 3] / 255;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = (rgba[offset + channel] * alpha + 255 * (1 - alpha)) / 255;
      out[channel * count + index] = (value - IMAGENET_MEAN[channel]) / IMAGENET_STD[channel];
    }
  }
  return out;
}
