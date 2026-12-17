/**
 * 모션 웹툰 '오디오에서 자막 만들기'가 쓰는 음성 인식 모델(Whisper base, 8비트 양자화)의 등록 정보.
 * import가 없는 순수 모듈이라 메인 스레드와 워커, 시험이 함께 쓴다.
 *
 * - 원본은 Hugging Face `onnx-community/whisper-base@27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c`이고, 7개 파일을
 *   `assets/whisper-base-*`로 이름만 바꿔 바이트 그대로 둔다(고지: `assets/whisper-base-q8.LICENSE.md`).
 * - transformers.js는 `localModelPath + 모델 id + 원본 경로`(hubPath)로 파일을 요청한다. 워커의 가상 경로 매퍼가 그
 *   요청을 같은 출처 정적 자산으로 바꾸고, 바이트 길이와 SHA-256을 확인한 뒤에만 넘긴다.
 * - MB는 1MB = 1,000,000 B로 셈한다(REA 9 깊이 모델의 19.1MB와 같은 셈법).
 */

export const MOTION_WEBTOON_WHISPER_MODEL_ID = "whisper-base";
/** 원격 주소가 아닌 가상 루트. 매퍼만 이 경로를 실제 자산 주소로 바꾼다. */
export const MOTION_WEBTOON_WHISPER_VIRTUAL_ROOT = "/__toonstudio-whisper__/";
export const MOTION_WEBTOON_WHISPER_SAMPLE_RATE = 16_000;
export const MOTION_WEBTOON_WHISPER_CHUNK_SECONDS = 30;
export const MOTION_WEBTOON_WHISPER_STRIDE_SECONDS = 5;
/** 워커 프로토콜이 받는 최대 샘플 수(표준 기기 10분). */
export const MOTION_WEBTOON_WHISPER_MAX_SAMPLES = 600 * MOTION_WEBTOON_WHISPER_SAMPLE_RATE;

export type MotionWebtoonWhisperLanguage = "ko" | "en";

export type MotionWebtoonWhisperFileId =
  | "encoder"
  | "decoder"
  | "config"
  | "generationConfig"
  | "preprocessorConfig"
  | "tokenizer"
  | "tokenizerConfig";

export interface MotionWebtoonWhisperFileSpec {
  readonly id: MotionWebtoonWhisperFileId;
  /** transformers.js가 요청하는 원본 경로(모델 폴더 기준). */
  readonly hubPath: string;
  readonly bytes: number;
  /** 소문자 hex 64자. */
  readonly sha256: string;
  readonly contentType: "application/octet-stream" | "application/json";
  /** JSON만 true다. 같은 파일을 다시 요청하면 검증한 바이트를 메모리에서 돌려준다. */
  readonly keepInMemory: boolean;
}

export const MOTION_WEBTOON_WHISPER_FILES: readonly MotionWebtoonWhisperFileSpec[] = Object.freeze([
  {
    id: "encoder",
    hubPath: "onnx/encoder_model_quantized.onnx",
    bytes: 23_201_314,
    sha256: "5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46",
    contentType: "application/octet-stream",
    keepInMemory: false,
  },
  {
    id: "decoder",
    hubPath: "onnx/decoder_model_merged_quantized.onnx",
    bytes: 53_693_315,
    sha256: "fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b",
    contentType: "application/octet-stream",
    keepInMemory: false,
  },
  {
    id: "config",
    hubPath: "config.json",
    bytes: 2_243,
    sha256: "f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b",
    contentType: "application/json",
    keepInMemory: true,
  },
  {
    id: "generationConfig",
    hubPath: "generation_config.json",
    bytes: 3_832,
    sha256: "61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0",
    contentType: "application/json",
    keepInMemory: true,
  },
  {
    id: "preprocessorConfig",
    hubPath: "preprocessor_config.json",
    bytes: 339,
    sha256: "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
    contentType: "application/json",
    keepInMemory: true,
  },
  {
    id: "tokenizer",
    hubPath: "tokenizer.json",
    bytes: 2_480_466,
    sha256: "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
    contentType: "application/json",
    keepInMemory: true,
  },
  {
    id: "tokenizerConfig",
    hubPath: "tokenizer_config.json",
    bytes: 282_682,
    sha256: "2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573",
    contentType: "application/json",
    keepInMemory: true,
  },
]);

/** 7개 파일의 합계 바이트(ONNX 76,894,629 + JSON 2,769,562). */
export const MOTION_WEBTOON_WHISPER_TOTAL_BYTES = 79_664_191;
/** 화면에 보이는 모델 크기(Math.round(TOTAL / 100_000) / 10). */
export const MOTION_WEBTOON_WHISPER_MODEL_MB = 79.7;
/** JSEP 실행 엔진 wasm 바이트(다른 기기 안 ONNX 기능과 같은 파일이라 한 번 받으면 함께 쓴다). */
export const MOTION_WEBTOON_WHISPER_ENGINE_BYTES = 29_520_971;
export const MOTION_WEBTOON_WHISPER_ENGINE_MB = 29.5;

const WINDOW_SAMPLES = MOTION_WEBTOON_WHISPER_CHUNK_SECONDS * MOTION_WEBTOON_WHISPER_SAMPLE_RATE;
const STRIDE_SAMPLES = MOTION_WEBTOON_WHISPER_STRIDE_SECONDS * MOTION_WEBTOON_WHISPER_SAMPLE_RATE;
const JUMP_SAMPLES = WINDOW_SAMPLES - 2 * STRIDE_SAMPLES;

/** transformers.js가 요청하는 로컬 경로: pathJoin(localModelPath, 모델 id, hubPath). */
export function motionWebtoonWhisperRequestPath(spec: Pick<MotionWebtoonWhisperFileSpec, "hubPath">): string {
  return `${MOTION_WEBTOON_WHISPER_VIRTUAL_ROOT}${MOTION_WEBTOON_WHISPER_MODEL_ID}/${spec.hubPath}`;
}

/**
 * transformers.js `_call_whisper`의 창 반복과 같은 수(30초 창, 5초 겹침, 20초씩 이동).
 * 반복은 창 끝이 오디오 끝에 닿으면 멈춘다. 0 이하나 정수가 아니면 0이다.
 */
export function motionWebtoonWhisperWindowCount(sampleCount: number): number {
  if (!Number.isSafeInteger(sampleCount) || sampleCount <= 0) return 0;
  if (sampleCount <= WINDOW_SAMPLES) return 1;
  return 1 + Math.ceil((sampleCount - WINDOW_SAMPLES) / JUMP_SAMPLES);
}
