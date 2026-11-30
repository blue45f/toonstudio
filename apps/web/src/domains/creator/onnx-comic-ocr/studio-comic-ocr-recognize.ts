/**
 * 기기 안 만화 글자 인식의 글줄 읽기 단계(순수·결정적, 브라우저 API 없음).
 *
 * - planStudioComicOcrLineResize: 글줄 상자를 높이 48로 비율을 지켜 줄일 너비와 CTC 해독에 쓸 단계 수를 정한다.
 * - snapStudioComicOcrLineBackground: 글줄 RGBA에서 덩어리 배경색에 가까운 픽셀을 배경색으로 맞춘다(JPEG 잡티 제거).
 * - preprocessStudioComicOcrLineRgba: 너비 × 48로 줄인 글줄 RGBA를 인식기 입력 `x`(float32 [1,3,48,640])로 바꾼다.
 *   크기 조정은 글줄을 그리는 쪽(캔버스)이 한다.
 * - decodeStudioComicOcrCtc: 인식기 출력(단계마다 softmax 확률)을 탐욕 CTC로 해독하고 줄 신뢰도를 낸다.
 * - normalizeStudioComicOcrText: 해독한 글을 번역·검수에 쓸 꼴로 정리한다(NFC, 남은 낱자모, 공백).
 * - parseStudioComicOcrDictionary · buildStudioComicOcrVocabulary: 사전 JSON을 확인하고 클래스 표를 만든다.
 *
 * 채널 순서·정규화·오른쪽 0 채움과 해독 규칙은 한국어 PP-OCRv5 인식기를 PaddleOCR로 돌릴 때와 같다. 근거는
 * 모델과 함께 배포된 `inference.yml`의 전처리(DecodeImage img_mode BGR → RecResizeImg)와 후처리(CTCLabelDecode,
 * 공백 문자 사용)다. 일부러 다르게 한 점은 두 가지다.
 * 1. 줄인 너비를 PaddleOCR(올림)과 달리 반올림한다(최대 1px 차이).
 * 2. 오른쪽 0 채움 구간에서 헛글자가 나오지 않게 글자가 있는 열의 단계(+2)까지만 해독한다(PaddleOCR은 전부 본다).
 * 모델·사전의 출처와 고지는 `../assets/korean-ppocrv5-mobile-rec.LICENSE.md`와
 * `../assets/korean-ppocrv5-mobile-rec-dict.LICENSE.md`에 있다.
 */
import {
  STUDIO_COMIC_OCR_CLASS_COUNT,
  STUDIO_COMIC_OCR_CTC_STEPS,
  STUDIO_COMIC_OCR_DICTIONARY_ENTRIES,
} from "./studio-comic-ocr-models";
import { STUDIO_COMIC_OCR_LIMITS, StudioComicOcrError, type StudioComicOcrRgb } from "./studio-comic-ocr-types";

/** 인식기 입력 높이(px). */
const LINE_HEIGHT = STUDIO_COMIC_OCR_LIMITS.lineHeight;
/** 인식기 입력 너비(px). 이보다 넓은 글줄은 이 너비로 줄여 넣는다. */
const LINE_MAX_WIDTH = STUDIO_COMIC_OCR_LIMITS.lineMaxWidth;
/** 줄인 글줄의 최소 너비(px). 아주 좁은 글줄(한 글자, 문장부호)도 몇 단계는 보게 한다. */
const LINE_MIN_WIDTH = 8;
/** 출력 한 단계가 맡는 입력 열 수(640 / 80 = 8). */
const CTC_STRIDE = LINE_MAX_WIDTH / STUDIO_COMIC_OCR_CTC_STEPS;
/**
 * 글자가 있는 열 너머로 더 보는 단계 수. 마지막 글자가 잘리지 않게 두 단계 여유를 두고, 그 뒤(오른쪽 0 채움
 * 구간)에서 나오는 헛글자는 버린다.
 */
const CTC_TAIL_STEPS = 2;
/** CTC blank 클래스 번호. */
const CTC_BLANK = 0;
/** blank 클래스의 글(빈 문자열). */
const BLANK_TEXT = "";
/** 사전 뒤에 붙는 공백 클래스의 글. 사전에는 들어 있지 않다. */
const SPACE_TEXT = " ";
/** 채널 한 평면(48 × 640)의 값 수. */
const LINE_PLANE = LINE_HEIGHT * LINE_MAX_WIDTH;

/**
 * 채널 값 0~255 → 정규화 값. PaddleOCR resize_norm_img와 같은 float32 계산 순서(x / 255 → − 0.5 → / 0.5)를
 * 단계마다 float32로 반올림해 따른다.
 */
const NORMALIZED_CHANNEL: Float32Array = buildNormalizedChannelTable();

function buildNormalizedChannelTable(): Float32Array {
  const table = new Float32Array(256);
  for (let value = 0; value < table.length; value += 1) {
    table[value] = Math.fround(Math.fround(Math.fround(value / 255) - 0.5) / 0.5);
  }
  return table;
}

/** 글줄 하나를 인식기에 넣을 크기 계획. */
export interface StudioComicOcrLineResizePlan {
  /** 높이 48로 비율을 지켜 줄인 너비(8~640 정수). 그 오른쪽은 0으로 채운다. */
  readonly width: number;
  /** CTC 해독에 쓸 앞쪽 단계 수(3~80). */
  readonly validSteps: number;
}

/** 탐욕 CTC 해독 결과. */
export interface StudioComicOcrCtcDecoding {
  /** 클래스 글을 이은 원문(정규화 전). */
  readonly text: string;
  /** 내보낸 단계들의 최대 확률 평균(내보낸 글자가 없으면 0). */
  readonly confidence: number;
}

/**
 * 자연 크기 width × height인 글줄을 인식기에 넣을 크기를 정한다.
 * - 너비 = min(640, max(8, round(width · 48 / height))). 높이는 늘 48이다.
 * - 해독 단계 수 = min(80, ceil(너비 / 8) + 2). 출력 한 단계가 입력 8열을 맡으므로, 글자가 있는 열과 두 단계
 *   여유까지만 보고 오른쪽 0 채움 구간은 해독하지 않는다.
 * width·height가 0보다 큰 유한수가 아니면 RangeError.
 */
export function planStudioComicOcrLineResize(width: number, height: number): StudioComicOcrLineResizePlan {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError("글줄 크기가 올바르지 않습니다.");
  }
  const resized = Math.min(LINE_MAX_WIDTH, Math.max(LINE_MIN_WIDTH, Math.round((width * LINE_HEIGHT) / height)));
  const validSteps = Math.min(STUDIO_COMIC_OCR_CTC_STEPS, Math.ceil(resized / CTC_STRIDE) + CTC_TAIL_STEPS);
  return { width: resized, validSteps };
}

/** 배경색 맞추기의 기본 허용 폭(채널마다 |값 − 배경| 최댓값). JPEG q70~q95 띠와 PNG 띠로 맞춘 값이다. */
const LINE_BACKGROUND_SNAP_TOLERANCE = 24;

/**
 * 글줄 RGBA(행 우선, 픽셀당 4바이트)에서 채널마다 |값 − 배경|의 최댓값이 tolerance 이하인 픽셀을 배경색으로
 * 바꾼다(그 자리에서 고치고, 알파는 그대로 둔다). background는 그 덩어리의 배경색 추정(colors.background)이다.
 * JPEG의 8×8 블록 잡티와 글자 둘레 울림이 글자 사이 빈칸을 얼룩지게 하면 인식기가 띄어쓰기를 자주 빠뜨렸다
 * (검토 실험 2026-11-30: 같은 글줄 38개 띄어쓰기 47개 가운데 PNG 42개, q80 JPEG 29개 → 맞춘 뒤 q70~q95 모두 42개).
 * 배경색 자체를 쓰므로 어두운 바탕의 빨간 글자 같은 잉크는 건드리지 않는다. 길이가 4의 배수가 아니거나 값이
 * 올바르지 않으면 RangeError.
 */
export function snapStudioComicOcrLineBackground(
  rgba: Uint8ClampedArray | Uint8Array,
  background: StudioComicOcrRgb,
  tolerance: number = LINE_BACKGROUND_SNAP_TOLERANCE,
): void {
  if (rgba.length % 4 !== 0) throw new RangeError("글줄 RGBA 버퍼 길이가 4의 배수가 아닙니다.");
  const channels = [background.r, background.g, background.b];
  if (!channels.every(Number.isFinite) || !Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError("배경색이나 허용 폭이 올바르지 않습니다.");
  }
  const [r, g, b] = channels.map((value) => Math.min(255, Math.max(0, Math.round(value))));
  for (let offset = 0; offset < rgba.length; offset += 4) {
    const distance = Math.max(Math.abs(rgba[offset] - r), Math.abs(rgba[offset + 1] - g), Math.abs(rgba[offset + 2] - b));
    if (distance > tolerance) continue;
    rgba[offset] = r;
    rgba[offset + 1] = g;
    rgba[offset + 2] = b;
  }
}

/**
 * 너비 width × 높이 48로 줄인 글줄 RGBA(행 우선, 픽셀당 4바이트)를 인식기 `x` 입력으로 바꾼다: float32
 * [1,3,48,640] CHW이고 채널 순서는 **BGR**(B 평면, G 평면, R 평면)이며, 각 값 = (채널 / 255 − 0.5) / 0.5
 * (−1~1)다. width 오른쪽 열(width~639)은 모든 채널이 0이다(정규화한 값 기준, PaddleOCR처럼 오른쪽을 채운다).
 * 알파는 쓰지 않는다(투명 픽셀을 어떤 바탕 위에 그릴지는 글줄을 그리는 쪽이 정한다).
 * width가 1~640 정수가 아니거나 버퍼 길이가 width × 48 × 4가 아니면 RangeError.
 */
export function preprocessStudioComicOcrLineRgba(rgba: Uint8ClampedArray | Uint8Array, width: number): Float32Array {
  if (!Number.isSafeInteger(width) || width < 1 || width > LINE_MAX_WIDTH) {
    throw new RangeError("인식기 입력 글줄 너비는 1~640 정수여야 합니다.");
  }
  if (rgba.length !== width * LINE_HEIGHT * 4) {
    throw new RangeError("인식기 입력 RGBA 버퍼 길이가 글줄 너비 × 48과 맞지 않습니다.");
  }
  // 0으로 시작하므로 width 오른쪽 열은 쓰지 않아도 0으로 남는다.
  const data = new Float32Array(3 * LINE_PLANE);
  const greenPlane = LINE_PLANE;
  const redPlane = 2 * LINE_PLANE;
  for (let row = 0; row < LINE_HEIGHT; row += 1) {
    const sourceRow = row * width * 4;
    const targetRow = row * LINE_MAX_WIDTH;
    for (let column = 0; column < width; column += 1) {
      const source = sourceRow + column * 4;
      const target = targetRow + column;
      data[target] = NORMALIZED_CHANNEL[rgba[source + 2]];
      data[greenPlane + target] = NORMALIZED_CHANNEL[rgba[source + 1]];
      data[redPlane + target] = NORMALIZED_CHANNEL[rgba[source]];
    }
  }
  return data;
}

/**
 * 인식기 출력을 탐욕 CTC로 해독한다. probs는 [단계 수, vocabulary.length] 확률을 단계 순서로 펼친 값이다
 * (실제 모델은 [80, 11947] softmax 출력). PaddleOCR CTCLabelDecode와 같은 규칙에 단계 수 제한만 더했다.
 * - 앞쪽 validSteps 단계만 본다(출력 단계 수보다 크면 전부 본다).
 * - 단계마다 가장 큰 확률의 클래스를 고른다(같으면 번호가 작은 쪽, NaN은 고르지 않는다).
 * - 바로 앞 단계와 같은 클래스는 접고, blank(0번)는 버린다. blank를 사이에 둔 같은 글자는 둘 다 남는다.
 * - 신뢰도는 내보낸 단계들(접은 반복은 첫 단계만)의 최대 확률 평균이고, 내보낸 글자가 없으면 0이다.
 * 결과 글은 정규화 전이다(normalizeStudioComicOcrText로 정리한다). probs 길이가 클래스 수의 배수가 아니거나
 * vocabulary가 비었거나 validSteps가 0 이상의 정수가 아니면 RangeError.
 */
export function decodeStudioComicOcrCtc(
  probs: Float32Array,
  vocabulary: readonly string[],
  validSteps: number,
): StudioComicOcrCtcDecoding {
  const classCount = vocabulary.length;
  if (classCount < 1 || probs.length % classCount !== 0) {
    throw new RangeError("인식기 출력 길이가 클래스 수의 배수가 아닙니다.");
  }
  if (!Number.isSafeInteger(validSteps) || validSteps < 0) {
    throw new RangeError("해독할 단계 수는 0 이상의 정수여야 합니다.");
  }
  const steps = Math.min(validSteps, probs.length / classCount);
  let text = "";
  let confidenceSum = 0;
  let emitted = 0;
  let previous = CTC_BLANK;
  for (let step = 0; step < steps; step += 1) {
    const base = step * classCount;
    let best = CTC_BLANK;
    let bestProbability = Number.NEGATIVE_INFINITY;
    for (let classIndex = 0; classIndex < classCount; classIndex += 1) {
      const probability = probs[base + classIndex];
      if (probability > bestProbability) {
        best = classIndex;
        bestProbability = probability;
      }
    }
    if (best !== CTC_BLANK && best !== previous) {
      text += vocabulary[best];
      confidenceSum += bestProbability;
      emitted += 1;
    }
    previous = best;
  }
  return { text, confidence: emitted > 0 ? confidenceSum / emitted : 0 };
}

/** 첫가끝 조합형 현대 자모(초성 U+1100–1112, 중성 U+1161–1175, 종성 U+11A8–11C2) 하나. */
const MODERN_CONJOINING_JAMO = /[ᄀ-하-ᅵᆨ-ᇂ]/gu;
const CHOSEONG_FIRST = 0x1100;
const CHOSEONG_LAST = 0x1112;
const JUNGSEONG_FIRST = 0x1161;
const JUNGSEONG_LAST = 0x1175;
const JONGSEONG_FIRST = 0x11a8;
/** 중성 U+1161–1175는 호환 모음 U+314F(ㅏ)–U+3163(ㅣ)과 순서가 같다. */
const COMPAT_VOWEL_FIRST = 0x314f;
/** 초성 U+1100–1112 → 호환 자음 ㄱ ㄲ ㄴ ㄷ ㄸ ㄹ ㅁ ㅂ ㅃ ㅅ ㅆ ㅇ ㅈ ㅉ ㅊ ㅋ ㅌ ㅍ ㅎ. */
const CHOSEONG_COMPAT: readonly number[] = [
  0x3131, 0x3132, 0x3134, 0x3137, 0x3138, 0x3139, 0x3141, 0x3142, 0x3143, 0x3145, 0x3146, 0x3147, 0x3148, 0x3149,
  0x314a, 0x314b, 0x314c, 0x314d, 0x314e,
];
/**
 * 종성 U+11A8–11C2 → 호환 자음 ㄱ ㄲ ㄳ ㄴ ㄵ ㄶ ㄷ ㄹ ㄺ ㄻ ㄼ ㄽ ㄾ ㄿ ㅀ ㅁ ㅂ ㅄ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ
 * (유니코드 글자 이름 "HANGUL JONGSEONG X" ↔ "HANGUL LETTER X"로 맞춘 표).
 */
const JONGSEONG_COMPAT: readonly number[] = [
  0x3131, 0x3132, 0x3133, 0x3134, 0x3135, 0x3136, 0x3137, 0x3139, 0x313a, 0x313b, 0x313c, 0x313d, 0x313e, 0x313f,
  0x3140, 0x3141, 0x3142, 0x3144, 0x3145, 0x3146, 0x3147, 0x3148, 0x314a, 0x314b, 0x314c, 0x314d, 0x314e,
];
/** 공백 문자(탭·NBSP·전각 공백 등)의 연속. "\n"으로 나눈 줄 안에서만 쓴다. */
const WHITESPACE_RUN = /\s+/gu;

/** MODERN_CONJOINING_JAMO에 맞은 자모 하나를 같은 이름의 호환 자모로 바꾼다. */
function toCompatibilityJamo(jamo: string): string {
  const codePoint = jamo.charCodeAt(0);
  if (codePoint <= CHOSEONG_LAST) return String.fromCharCode(CHOSEONG_COMPAT[codePoint - CHOSEONG_FIRST]);
  if (codePoint <= JUNGSEONG_LAST) return String.fromCharCode(COMPAT_VOWEL_FIRST + codePoint - JUNGSEONG_FIRST);
  return String.fromCharCode(JONGSEONG_COMPAT[codePoint - JONGSEONG_FIRST]);
}

/**
 * 해독한 글을 번역·검수에 쓸 꼴로 정리한다.
 * 1. NFC: 첫가끝 자모가 이어진 음절은 완성형으로 합친다(예: ᄒ ᅡ ᆫ → 한). 사전의 Å(U+212B)·Ω(U+2126)도 바뀐다.
 * 2. 그래도 남은 현대 첫가끝 자모(초성 U+1100–1112, 중성 U+1161–1175, 종성 U+11A8–11C2)를 같은 이름의 호환
 *    자모(U+3131–3163)로 바꾼다(예: ᄏᄏ → ㅋㅋ). 옛한글 자모는 그대로 둔다.
 * 3. 줄마다 공백 문자(탭·NBSP·전각 공백 포함)의 연속을 공백 하나로 줄이고 앞뒤 공백을 지운다. 줄바꿈("\n")은
 *    남기고 글 전체의 앞뒤 빈 줄은 지운다. 그래서 줄마다 정리한 글을 "\n"으로 이어 다시 정리해도 같다.
 */
export function normalizeStudioComicOcrText(text: string): string {
  return text
    .normalize("NFC")
    .replace(MODERN_CONJOINING_JAMO, toCompatibilityJamo)
    .split("\n")
    .map((line) => line.replace(WHITESPACE_RUN, " ").trim())
    .join("\n")
    .trim();
}

function dictionaryIntegrityError(cause?: unknown): StudioComicOcrError {
  const error = new StudioComicOcrError("modelIntegrity");
  if (cause !== undefined) {
    Object.defineProperty(error, "cause", { configurable: true, value: cause });
  }
  return error;
}

/** 유니코드 스칼라 값(짝 없는 서로게이트가 아닌 코드포인트) 하나로 된 글인지. */
function isSingleScalarValue(entry: string): boolean {
  const codePoint = entry.codePointAt(0);
  if (codePoint === undefined || (codePoint >= 0xd800 && codePoint <= 0xdfff)) return false;
  return entry.length === (codePoint > 0xffff ? 2 : 1);
}

/**
 * 인식기 사전 JSON(UTF-8, 문자열 배열 하나) 바이트를 읽어 확인한다. 항목이 정확히
 * STUDIO_COMIC_OCR_DICTIONARY_ENTRIES(11,945)개이고, 모두 코드포인트 하나(유니코드 스칼라 값)이며, 서로 겹치지
 * 않고, 공백 클래스(" ", 런타임이 마지막에 더한다)와 겹치지 않아야 한다. 하나라도 어긋나면(UTF-8·JSON이 아닌
 * 경우 포함) StudioComicOcrError("modelIntegrity")를 던진다(UTF-8·JSON 오류는 `cause`에 붙인다). 길이와
 * SHA-256은 로더(loadStudioComicOcrDictionaryBytes)가 이미 확인한다. 결과는 파일 순서 그대로다.
 */
export function parseStudioComicOcrDictionary(bytes: Uint8Array): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (cause) {
    throw dictionaryIntegrityError(cause);
  }
  if (!Array.isArray(parsed)) throw dictionaryIntegrityError();
  const items: readonly unknown[] = parsed;
  if (items.length !== STUDIO_COMIC_OCR_DICTIONARY_ENTRIES) throw dictionaryIntegrityError();
  const entries: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string" || !isSingleScalarValue(item) || item === SPACE_TEXT || seen.has(item)) {
      throw dictionaryIntegrityError();
    }
    seen.add(item);
    entries.push(item);
  }
  return entries;
}

/**
 * 사전으로 인식기 클래스 표를 만든다: ["", ...사전, " "] — 0번은 CTC blank, 마지막은 공백(PaddleOCR
 * CTCLabelDecode의 공백 문자 사용과 같다). 길이가 모델 출력 차원 STUDIO_COMIC_OCR_CLASS_COUNT(11,947)와 다르면
 * StudioComicOcrError("modelIntegrity"). 입력 배열은 바꾸지 않는다.
 */
export function buildStudioComicOcrVocabulary(dictionary: readonly string[]): string[] {
  if (dictionary.length + 2 !== STUDIO_COMIC_OCR_CLASS_COUNT) {
    throw new StudioComicOcrError("modelIntegrity");
  }
  return [BLANK_TEXT, ...dictionary, SPACE_TEXT];
}
