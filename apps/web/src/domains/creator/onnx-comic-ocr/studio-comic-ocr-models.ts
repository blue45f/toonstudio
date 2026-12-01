/**
 * 기기 안 만화 글자 인식 모델 두 개(말풍선·글자 검출기, 한국어 글줄 인식기)와 인식기 사전의 등록 정보.
 *
 * 이 모듈은 상수와 디스크립터만 둔다(런타임·자산·텐서를 모른다). 바이트 길이와 SHA-256은 번들한 자산
 * (`../assets/*.onnx`, `../assets/korean-ppocrv5-mobile-rec-dict.json`)과 같고, 출처·변경 고지는 같은
 * 폴더의 `*.LICENSE.md`가 정본이다.
 *
 * - 검출기: ogkalu/comic-text-and-bubble-detector의 `detector-v4-s_int8.onnx`(Apache-2.0)에 int32 입출력
 *   Cast 두 개만 더한 파생본. 이 저장소의 ONNX 실행 틀은 int64 텐서를 받지 않는다.
 * - 인식기: PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx의 `inference.onnx`(Apache-2.0, 바이트 동일).
 *   출력은 단계마다 softmax 확률이고, 클래스는 `["", ...사전, " "]` = 11,947개다(blank 0번, 공백 마지막).
 * - 두 모델 모두 WASM으로만 돌린다: int8 검출기의 ConvInteger·MatMulInteger는 WebGPU 커널이 없고,
 *   인식기(IR3/opset7)는 WebGPU 경로에서 검증하지 않았다.
 */
import type { StudioOnnxExecutionProvider } from "../studio-onnx-inference-provider";
import {
  createStudioOnnxModelRegistry,
  type StudioOnnxModelDescriptor,
  type StudioOnnxModelRegistry,
} from "../studio-onnx-model-registry";
import { STUDIO_COMIC_OCR_LIMITS } from "./studio-comic-ocr-types";

export const STUDIO_COMIC_OCR_MODEL_VERSION = "1" as const;
export const STUDIO_COMIC_OCR_DETECTOR_MODEL_ID = "comic-text-bubble-detector-v4s" as const;
export const STUDIO_COMIC_OCR_RECOGNIZER_MODEL_ID = "korean-ppocrv5-mobile-rec" as const;

/** `comic-text-bubble-detector-v4s-int8.onnx`(파생본)의 바이트 길이. */
export const STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH = 11_121_004 as const;
/** `korean-ppocrv5-mobile-rec.onnx`(원본과 바이트 동일)의 바이트 길이. */
export const STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH = 13_418_787 as const;
export const STUDIO_COMIC_OCR_DETECTOR_SHA256 =
  "sha256:158294491891cf81588912764f05a57c697ec00343b2d2af69101f953790bbdd" as const;
export const STUDIO_COMIC_OCR_RECOGNIZER_SHA256 =
  "sha256:92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08" as const;

/** 인식기 사전(`korean-ppocrv5-mobile-rec-dict.json`)의 항목 수. 모두 코드포인트 하나이고 중복이 없다. */
export const STUDIO_COMIC_OCR_DICTIONARY_ENTRIES = 11_945 as const;
/** 사전 JSON 파일의 바이트 길이. */
export const STUDIO_COMIC_OCR_DICTIONARY_BYTE_LENGTH = 71_345 as const;
/** 사전 JSON 파일의 SHA-256(모델과 같은 `sha256:` 접두 형식). 공급자가 검사하지 않으므로 로더가 확인한다. */
export const STUDIO_COMIC_OCR_DICTIONARY_SHA256 =
  "sha256:8c89748b14e07b3332eb3fa569cf39eb78dbfc7ed2fe0f333f19f9574e94c6f3" as const;

/** 인식기 출력 클래스 수: blank(0) + 사전 11,945 + 공백(마지막). */
export const STUDIO_COMIC_OCR_CLASS_COUNT = 11_947 as const;
/** 인식기 출력 단계 수(입력 너비 640 / 8). */
export const STUDIO_COMIC_OCR_CTC_STEPS = 80 as const;
/** 검출기가 한 번에 내는 후보(쿼리) 수. */
export const STUDIO_COMIC_OCR_DETECTOR_QUERIES = 300 as const;

/** 검출기 텐서 이름. */
export const STUDIO_COMIC_OCR_DETECTOR_TENSORS = Object.freeze({
  images: "images",
  origTargetSizes: "orig_target_sizes",
  labels: "labels",
  boxes: "boxes",
  scores: "scores",
} as const);

/** 인식기 텐서 이름. */
export const STUDIO_COMIC_OCR_RECOGNIZER_TENSORS = Object.freeze({
  input: "x",
  output: "fetch_name_0",
} as const);

const DETECTOR_SIZE = STUDIO_COMIC_OCR_LIMITS.detectorSize;

/**
 * 검출기: `images` float32 [1,3,640,640](RGB/255, 평균·표준편차 정규화 없음), `orig_target_sizes` int32 [1,2]
 * (조각의 원래 [너비, 높이]) → `labels` int32 [1,300](0 말풍선·1 말풍선 안 글자·2 말풍선 밖 글자),
 * `boxes` float32 [1,300,4](조각 원래 픽셀 x1,y1,x2,y2), `scores` float32 [1,300].
 */
export const STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR: StudioOnnxModelDescriptor = Object.freeze({
  id: STUDIO_COMIC_OCR_DETECTOR_MODEL_ID,
  version: STUDIO_COMIC_OCR_MODEL_VERSION,
  sha256: STUDIO_COMIC_OCR_DETECTOR_SHA256,
  byteBudget: STUDIO_COMIC_OCR_DETECTOR_BYTE_LENGTH,
  inputs: Object.freeze([
    Object.freeze({
      name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.images,
      elementType: "float32" as const,
      shape: Object.freeze([1, 3, DETECTOR_SIZE, DETECTOR_SIZE]),
    }),
    Object.freeze({
      name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.origTargetSizes,
      elementType: "int32" as const,
      shape: Object.freeze([1, 2]),
    }),
  ]),
  outputs: Object.freeze([
    Object.freeze({
      name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.labels,
      elementType: "int32" as const,
      shape: Object.freeze([1, STUDIO_COMIC_OCR_DETECTOR_QUERIES]),
    }),
    Object.freeze({
      name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.boxes,
      elementType: "float32" as const,
      shape: Object.freeze([1, STUDIO_COMIC_OCR_DETECTOR_QUERIES, 4]),
    }),
    Object.freeze({
      name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.scores,
      elementType: "float32" as const,
      shape: Object.freeze([1, STUDIO_COMIC_OCR_DETECTOR_QUERIES]),
    }),
  ]),
});

/**
 * 인식기: `x` float32 [1,3,48,640](BGR, (x/255 − 0.5)/0.5, 오른쪽 0 채움) → `fetch_name_0` float32 [1,80,11947]
 * (단계별 softmax 확률).
 */
export const STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR: StudioOnnxModelDescriptor = Object.freeze({
  id: STUDIO_COMIC_OCR_RECOGNIZER_MODEL_ID,
  version: STUDIO_COMIC_OCR_MODEL_VERSION,
  sha256: STUDIO_COMIC_OCR_RECOGNIZER_SHA256,
  byteBudget: STUDIO_COMIC_OCR_RECOGNIZER_BYTE_LENGTH,
  inputs: Object.freeze([
    Object.freeze({
      name: STUDIO_COMIC_OCR_RECOGNIZER_TENSORS.input,
      elementType: "float32" as const,
      shape: Object.freeze([1, 3, STUDIO_COMIC_OCR_LIMITS.lineHeight, STUDIO_COMIC_OCR_LIMITS.lineMaxWidth]),
    }),
  ]),
  outputs: Object.freeze([
    Object.freeze({
      name: STUDIO_COMIC_OCR_RECOGNIZER_TENSORS.output,
      elementType: "float32" as const,
      shape: Object.freeze([1, STUDIO_COMIC_OCR_CTC_STEPS, STUDIO_COMIC_OCR_CLASS_COUNT]),
    }),
  ]),
});

/** 검출기·인식기를 함께 등록한 레지스트리. 공급자를 만들 때마다 새로 만든다(얼린 값이라 공유해도 된다). */
export function createStudioComicOcrModelRegistry(): StudioOnnxModelRegistry {
  return createStudioOnnxModelRegistry([STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR, STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR]);
}

/** 모델별 실행 경로. 실행 경로마다 공급자를 하나씩 만들고(executionProvider는 바꿀 수 없다) 차례로 시도한다. */
export interface StudioComicOcrExecutionProviders {
  readonly detector: readonly StudioOnnxExecutionProvider[];
  readonly recognizer: readonly StudioOnnxExecutionProvider[];
}

/** 이번 회차는 둘 다 WASM만 쓴다(WebGPU는 브라우저에서 결과가 같다는 검사를 통과한 뒤에 연다). */
export const STUDIO_COMIC_OCR_EXECUTION_PROVIDERS: StudioComicOcrExecutionProviders = Object.freeze({
  detector: Object.freeze(["wasm"] as const),
  recognizer: Object.freeze(["wasm"] as const),
});
