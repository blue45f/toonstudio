import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  STUDIO_COMIC_OCR_CLASS_COUNT,
  STUDIO_COMIC_OCR_CTC_STEPS,
  STUDIO_COMIC_OCR_DICTIONARY_ENTRIES,
  STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR,
} from "./studio-comic-ocr-models";
import {
  buildStudioComicOcrVocabulary,
  decodeStudioComicOcrCtc,
  normalizeStudioComicOcrText,
  parseStudioComicOcrDictionary,
  planStudioComicOcrLineResize,
  preprocessStudioComicOcrLineRgba,
  snapStudioComicOcrLineBackground,
} from "./studio-comic-ocr-recognize";
import { isStudioComicOcrError, STUDIO_COMIC_OCR_LIMITS } from "./studio-comic-ocr-types";

const DICTIONARY_PATH = new URL("../assets/korean-ppocrv5-mobile-rec-dict.json", import.meta.url);
const LINE_HEIGHT = STUDIO_COMIC_OCR_LIMITS.lineHeight;
const LINE_MAX_WIDTH = STUDIO_COMIC_OCR_LIMITS.lineMaxWidth;
const LINE_PLANE = LINE_HEIGHT * LINE_MAX_WIDTH;
/** 채널 평면 번호: 인식기 입력은 BGR 순서다. */
const BLUE = 0;
const GREEN = 1;
const RED = 2;

/** 작은 합성 클래스 표: 0 blank, 1 '가', 2 '나', 3 공백. */
const SMALL_VOCABULARY: readonly string[] = ["", "가", "나", " "];

/** 큰 float32 배열을 값마다 비교한다. */
function sameFloats(a: Float32Array, b: Float32Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** 던진 오류가 글자 인식 오류면 그 사유를, 아니면 null을 돌려준다. */
function ocrErrorCode(run: () => unknown): string | null {
  const error = caught(run);
  return isStudioComicOcrError(error) ? error.code : null;
}

/** PaddleOCR 전처리 식 그대로의 기댓값. */
function normalizedChannel(value: number): number {
  return (value / 255 - 0.5) / 0.5;
}

/** 높이 48 글줄 RGBA를 만든다. pixel(column)이 [r, g, b, a]를 준다(모든 행이 같다). */
function lineRgba(width: number, pixel: (column: number) => readonly [number, number, number, number]): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * LINE_HEIGHT * 4);
  for (let row = 0; row < LINE_HEIGHT; row += 1) {
    for (let column = 0; column < width; column += 1) {
      rgba.set(pixel(column), (row * width + column) * 4);
    }
  }
  return rgba;
}

function planeValue(data: Float32Array, plane: number, row: number, column: number): number {
  return data[plane * LINE_PLANE + row * LINE_MAX_WIDTH + column];
}

/** 단계마다 [고른 클래스, 그 확률]을 받아 softmax 같은 확률 표를 만든다. 남은 확률은 다른 클래스에 고르게 나눈다. */
function ctcProbs(steps: readonly (readonly [number, number])[], classCount: number): Float32Array {
  const probs = new Float32Array(steps.length * classCount);
  steps.forEach(([classIndex, probability], step) => {
    probs.fill((1 - probability) / (classCount - 1), step * classCount, (step + 1) * classCount);
    probs[step * classCount + classIndex] = probability;
  });
  return probs;
}

/** 모든 단계가 같은 확률로 주어진 클래스를 고르는 확률 표. */
function ctcSequence(classes: readonly number[], probability = 0.9): Float32Array {
  return ctcProbs(
    classes.map((classIndex): readonly [number, number] => [classIndex, probability]),
    SMALL_VOCABULARY.length,
  );
}

function codePointRange(first: number, last: number): string[] {
  return Array.from({ length: last - first + 1 }, (_, index) => String.fromCodePoint(first + index));
}

/** 코드포인트 하나짜리 고유 항목 11,945개(CJK 통합 한자 U+4E00부터)로 된 합성 사전. */
function syntheticDictionary(): string[] {
  return codePointRange(0x4e00, 0x4e00 + STUDIO_COMIC_OCR_DICTIONARY_ENTRIES - 1);
}

function withEntry(entries: readonly string[], index: number, value: unknown): unknown[] {
  const copy: unknown[] = [...entries];
  copy[index] = value;
  return copy;
}

function encodeJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function bundledVocabulary(): string[] {
  return buildStudioComicOcrVocabulary(parseStudioComicOcrDictionary(readFileSync(DICTIONARY_PATH)));
}

describe("글줄 크기 계획", () => {
  it("높이 48로 비율을 지켜 줄인 너비를 반올림하고, 해독 단계는 ceil(너비 / 8) + 2까지 본다", () => {
    expect(planStudioComicOcrLineResize(100, 48)).toEqual({ width: 100, validSteps: 15 });
    expect(planStudioComicOcrLineResize(96, 48)).toEqual({ width: 96, validSteps: 14 });
    // 77 × 48 / 50 = 73.92 → 74
    expect(planStudioComicOcrLineResize(77, 50)).toEqual({ width: 74, validSteps: 12 });
    expect(planStudioComicOcrLineResize(300, 24)).toEqual({ width: 600, validSteps: 77 });
    // 소수 상자도 받는다: 100.5 × 48 / 30.2 = 159.7… → 160
    expect(planStudioComicOcrLineResize(100.5, 30.2)).toEqual({ width: 160, validSteps: 22 });
  });

  it("너비는 8~640으로 자르고 해독 단계는 출력 단계 수 80을 넘지 않는다", () => {
    expect(planStudioComicOcrLineResize(330, 24)).toEqual({ width: 640, validSteps: 80 });
    expect(planStudioComicOcrLineResize(5000, 20)).toEqual({ width: 640, validSteps: 80 });
    expect(planStudioComicOcrLineResize(632, 48)).toEqual({ width: 632, validSteps: 80 });
    expect(planStudioComicOcrLineResize(5, 100)).toEqual({ width: 8, validSteps: 3 });
    for (const width of [1, 3, 17, 64, 333, 1024, 9999]) {
      for (const height of [1, 7, 24, 48, 120, 900]) {
        const plan = planStudioComicOcrLineResize(width, height);
        expect(Number.isInteger(plan.width) && plan.width >= 8 && plan.width <= LINE_MAX_WIDTH).toBe(true);
        expect(plan.validSteps).toBeLessThanOrEqual(STUDIO_COMIC_OCR_CTC_STEPS);
        // 글자가 있는 열을 맡는 단계는 모두 해독한다.
        expect(plan.validSteps).toBeGreaterThanOrEqual(Math.min(STUDIO_COMIC_OCR_CTC_STEPS, Math.ceil(plan.width / 8)));
      }
    }
  });

  it("크기가 0보다 큰 유한수가 아니면 RangeError로 거절한다", () => {
    const invalid: ReadonlyArray<readonly [number, number]> = [
      [0, 10],
      [10, 0],
      [-1, 10],
      [10, -1],
      [Number.NaN, 10],
      [10, Number.NaN],
      [Number.POSITIVE_INFINITY, 10],
      [10, Number.POSITIVE_INFINITY],
    ];
    for (const [width, height] of invalid) {
      expect(() => planStudioComicOcrLineResize(width, height)).toThrow(RangeError);
    }
  });
});

describe("인식기 입력 전처리", () => {
  it("결과 길이가 인식기 입력 텐서 [1,3,48,640]과 같다", () => {
    const [input] = STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR.inputs;
    const elements = input.shape.reduce((product, size) => product * size, 1);
    const data = preprocessStudioComicOcrLineRgba(lineRgba(10, () => [0, 0, 0, 255]), 10);
    expect(data).toBeInstanceOf(Float32Array);
    expect(data).toHaveLength(elements);
    expect(elements).toBe(3 * LINE_HEIGHT * LINE_MAX_WIDTH);
  });

  it("B·G·R 평면 순서로 (x / 255 − 0.5) / 0.5 정규화한다", () => {
    const width = 256;
    const data = preprocessStudioComicOcrLineRgba(
      lineRgba(width, (column) => [column, 255 - column, (column * 7) % 256, 255]),
      width,
    );
    let maxError = 0;
    for (const row of [0, 23, LINE_HEIGHT - 1]) {
      for (let column = 0; column < width; column += 1) {
        maxError = Math.max(
          maxError,
          Math.abs(planeValue(data, BLUE, row, column) - normalizedChannel((column * 7) % 256)),
          Math.abs(planeValue(data, GREEN, row, column) - normalizedChannel(255 - column)),
          Math.abs(planeValue(data, RED, row, column) - normalizedChannel(column)),
        );
      }
    }
    expect(maxError).toBeLessThan(1e-6);
    // 0열: R 0, G 255, B 0 → 양 끝 값은 정확히 −1과 1이다.
    expect([planeValue(data, BLUE, 0, 0), planeValue(data, GREEN, 0, 0), planeValue(data, RED, 0, 0)]).toEqual([-1, 1, -1]);
    // 51열: R 51 → −0.6, G 204 → 0.6
    expect(planeValue(data, RED, 10, 51)).toBeCloseTo(-0.6, 6);
    expect(planeValue(data, GREEN, 10, 51)).toBeCloseTo(0.6, 6);
  });

  it("글줄 너비 오른쪽 열은 모든 채널·행에서 0이다", () => {
    const width = 3;
    const data = preprocessStudioComicOcrLineRgba(lineRgba(width, () => [10, 20, 30, 255]), width);
    let paddedNonZero = 0;
    for (const plane of [BLUE, GREEN, RED]) {
      for (let row = 0; row < LINE_HEIGHT; row += 1) {
        for (let column = width; column < LINE_MAX_WIDTH; column += 1) {
          if (planeValue(data, plane, row, column) !== 0) paddedNonZero += 1;
        }
        for (let column = 0; column < width; column += 1) {
          expect(planeValue(data, plane, row, column)).not.toBe(0);
        }
      }
    }
    expect(paddedNonZero).toBe(0);
    expect(planeValue(data, BLUE, LINE_HEIGHT - 1, 2)).toBeCloseTo(normalizedChannel(30), 6);
    expect(planeValue(data, RED, LINE_HEIGHT - 1, 2)).toBeCloseTo(normalizedChannel(10), 6);
  });

  it("너비 640 글줄은 채움 없이 끝까지 쓰고, 알파는 결과에 영향을 주지 않는다", () => {
    const full = preprocessStudioComicOcrLineRgba(lineRgba(LINE_MAX_WIDTH, () => [255, 255, 255, 255]), LINE_MAX_WIDTH);
    expect(full.every((value) => value === 1)).toBe(true);
    const opaque = preprocessStudioComicOcrLineRgba(lineRgba(5, (column) => [column * 40, 90, 200, 255]), 5);
    const transparent = preprocessStudioComicOcrLineRgba(lineRgba(5, (column) => [column * 40, 90, 200, 0]), 5);
    expect(transparent).toEqual(opaque);
    // Uint8Array 버퍼도 같은 결과다.
    const bytes = new Uint8Array(lineRgba(5, (column) => [column * 40, 90, 200, 255]));
    expect(preprocessStudioComicOcrLineRgba(bytes, 5)).toEqual(opaque);
  });

  it("너비가 1~640 정수가 아니거나 버퍼 길이가 너비 × 48과 다르면 RangeError로 거절한다", () => {
    for (const width of [0, -3, 641, 2.5, Number.NaN]) {
      expect(() => preprocessStudioComicOcrLineRgba(new Uint8ClampedArray(4 * LINE_HEIGHT * 4), width)).toThrow(RangeError);
    }
    expect(() => preprocessStudioComicOcrLineRgba(new Uint8ClampedArray(4 * LINE_HEIGHT * 4 - 4), 4)).toThrow(RangeError);
    expect(() => preprocessStudioComicOcrLineRgba(new Uint8ClampedArray(4 * LINE_HEIGHT * 4), 5)).toThrow(RangeError);
  });
});

describe("글줄 배경색 맞추기", () => {
  it("채널마다 배경과의 차이가 허용 폭(기본 24) 이하인 픽셀만 배경색으로 바꾸고 알파는 그대로 둔다", () => {
    const rgba = Uint8ClampedArray.of(
      250, 251, 247, 200, // 차이 5 → 배경색.
      231, 255, 255, 255, // 차이 24 → 배경색(이하).
      230, 255, 255, 255, // 차이 25 → 그대로.
      0, 0, 0, 255, // 잉크 → 그대로.
    );
    snapStudioComicOcrLineBackground(rgba, { r: 254.6, g: 255, b: 255 });
    expect([...rgba]).toEqual([255, 255, 255, 200, 255, 255, 255, 255, 230, 255, 255, 255, 0, 0, 0, 255]);
  });

  it("어두운 바탕의 빨간 글자처럼 배경색에서 먼 잉크는 건드리지 않고, 허용 폭을 바꿀 수 있다", () => {
    const night = { r: 40, g: 44, b: 52 };
    const rgba = Uint8ClampedArray.of(200, 30, 30, 255, 52, 40, 60, 255, 70, 44, 52, 255);
    snapStudioComicOcrLineBackground(rgba, night);
    expect([...rgba]).toEqual([200, 30, 30, 255, 40, 44, 52, 255, 70, 44, 52, 255]);
    snapStudioComicOcrLineBackground(rgba, night, 40);
    expect([...rgba.subarray(8, 12)]).toEqual([40, 44, 52, 255]);
  });

  it("JPEG 블록 잡티로 얼룩진 낱말 사이 빈칸을 배경색 한 가지로 되돌려 인식기 입력이 PNG와 같아진다", () => {
    // 흰 바탕 글줄 8×48: 가운데 두 열이 빈칸이다. JPEG처럼 바탕에 ±6, 글자 둘레에 −18 울림을 넣는다.
    const clean = new Uint8ClampedArray(8 * LINE_HEIGHT * 4).fill(255);
    const noisy = clean.slice();
    for (let pixel = 0; pixel < 8 * LINE_HEIGHT; pixel += 1) {
      const column = pixel % 8;
      const value = column === 3 || column === 4 ? 255 - ((pixel * 7) % 13) : column === 2 ? 237 : 255 - (pixel % 6);
      noisy.set([value, value, value], pixel * 4);
    }
    expect(sameFloats(preprocessStudioComicOcrLineRgba(noisy, 8), preprocessStudioComicOcrLineRgba(clean, 8))).toBe(false);
    snapStudioComicOcrLineBackground(noisy, { r: 255, g: 255, b: 255 });
    expect(sameFloats(preprocessStudioComicOcrLineRgba(noisy, 8), preprocessStudioComicOcrLineRgba(clean, 8))).toBe(true);
  });

  it("버퍼 길이가 4의 배수가 아니거나 배경색·허용 폭이 올바르지 않으면 RangeError", () => {
    expect(() => snapStudioComicOcrLineBackground(new Uint8ClampedArray(3), { r: 0, g: 0, b: 0 })).toThrow(RangeError);
    expect(() => snapStudioComicOcrLineBackground(new Uint8ClampedArray(4), { r: Number.NaN, g: 0, b: 0 })).toThrow(RangeError);
    expect(() => snapStudioComicOcrLineBackground(new Uint8ClampedArray(4), { r: 0, g: 0, b: 0 }, -1)).toThrow(RangeError);
  });
});

describe("CTC 탐욕 해독", () => {
  it("이어진 반복을 접고 blank(0번)를 버린다", () => {
    expect(decodeStudioComicOcrCtc(ctcSequence([1, 1, 0, 2, 2, 2, 0, 0]), SMALL_VOCABULARY, 8).text).toBe("가나");
    expect(decodeStudioComicOcrCtc(ctcSequence([1, 1]), SMALL_VOCABULARY, 2).text).toBe("가");
  });

  it("blank를 사이에 둔 같은 글자는 둘 다 남기고, 공백 클래스도 글자처럼 내보낸다", () => {
    expect(decodeStudioComicOcrCtc(ctcSequence([1, 0, 1]), SMALL_VOCABULARY, 3).text).toBe("가가");
    expect(decodeStudioComicOcrCtc(ctcSequence([1, 3, 2]), SMALL_VOCABULARY, 3).text).toBe("가 나");
    // 해독 결과는 정규화 전이라 공백 두 개가 그대로 남는다.
    expect(decodeStudioComicOcrCtc(ctcSequence([3, 0, 3]), SMALL_VOCABULARY, 3).text).toBe("  ");
  });

  it("앞쪽 validSteps 단계만 보고, 출력보다 큰 값은 전부 보는 것으로 친다", () => {
    const probs = ctcSequence([1, 2, 1, 2]);
    expect(decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 2).text).toBe("가나");
    expect(decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 3).text).toBe("가나가");
    expect(decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 4).text).toBe("가나가나");
    expect(decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 100).text).toBe("가나가나");
    expect(decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 0)).toEqual({ text: "", confidence: 0 });
  });

  it("신뢰도는 내보낸 단계의 최대 확률 평균이다(접은 반복과 blank는 빼고 센다)", () => {
    const probs = ctcProbs(
      [
        [1, 0.9],
        [1, 0.5],
        [0, 0.99],
        [2, 0.7],
      ],
      SMALL_VOCABULARY.length,
    );
    const decoded = decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 4);
    expect(decoded.text).toBe("가나");
    expect(decoded.confidence).toBeCloseTo(0.8, 6);
  });

  it("내보낸 글자가 없으면 빈 글과 신뢰도 0을 돌려준다", () => {
    expect(decodeStudioComicOcrCtc(ctcSequence([0, 0, 0], 0.99), SMALL_VOCABULARY, 3)).toEqual({ text: "", confidence: 0 });
    expect(decodeStudioComicOcrCtc(new Float32Array(0), SMALL_VOCABULARY, 5)).toEqual({ text: "", confidence: 0 });
  });

  it("확률이 같으면 번호가 작은 클래스를 고르고, NaN은 고르지 않는다", () => {
    const probs = Float32Array.from([
      0.1, 0.45, 0.45, 0,
      Number.NaN, 0.2, 0.7, 0.1,
      Number.NaN, Number.NaN, Number.NaN, Number.NaN,
    ]);
    const decoded = decodeStudioComicOcrCtc(probs, SMALL_VOCABULARY, 3);
    expect(decoded.text).toBe("가나");
    expect(decoded.confidence).toBeCloseTo((0.45 + 0.7) / 2, 6);
  });

  it("출력 길이가 클래스 수의 배수가 아니거나 단계 수가 0 이상의 정수가 아니면 RangeError로 거절한다", () => {
    expect(() => decodeStudioComicOcrCtc(new Float32Array(5), SMALL_VOCABULARY, 1)).toThrow(RangeError);
    expect(() => decodeStudioComicOcrCtc(new Float32Array(4), [], 1)).toThrow(RangeError);
    for (const validSteps of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => decodeStudioComicOcrCtc(ctcSequence([1]), SMALL_VOCABULARY, validSteps)).toThrow(RangeError);
    }
  });

  it("번들한 사전의 클래스 번호로 [80, 11947] 출력을 해독하고 정리한다", () => {
    const vocabulary = bundledVocabulary();
    const kieuk = vocabulary.indexOf("ᄏ"); // 조합형 초성 ᄏ
    expect(kieuk).toBeGreaterThan(0);
    // 가 가(접힘) blank 공백 A ? blank ᄏ blank ᄏ, 나머지는 blank. 79번 단계(0 채움 구간)에는 헛글자 A를 둔다.
    const sequence = [333, 333, 0, 11_946, 11_536, 11_535, 0, kieuk, 0, kieuk];
    const probs = new Float32Array(STUDIO_COMIC_OCR_CTC_STEPS * STUDIO_COMIC_OCR_CLASS_COUNT);
    for (let step = 0; step < STUDIO_COMIC_OCR_CTC_STEPS; step += 1) {
      const classIndex = step < sequence.length ? sequence[step] : step === STUDIO_COMIC_OCR_CTC_STEPS - 1 ? 11_536 : 0;
      probs[step * STUDIO_COMIC_OCR_CLASS_COUNT + classIndex] = 1;
    }
    const plan = planStudioComicOcrLineResize(100, 48);
    const decoded = decodeStudioComicOcrCtc(probs, vocabulary, plan.validSteps);
    expect(decoded).toEqual({ text: "가 A?ᄏᄏ", confidence: 1 });
    expect(normalizeStudioComicOcrText(decoded.text)).toBe("가 A?ㅋㅋ");
    // 모든 단계를 보면 0 채움 구간의 헛글자까지 읽힌다.
    expect(decodeStudioComicOcrCtc(probs, vocabulary, STUDIO_COMIC_OCR_CTC_STEPS).text).toBe("가 A?ᄏᄏA");
  });
});

describe("인식 결과 정리", () => {
  // 기댓값은 호환 자모(U+3131–U+3163)다. 아래 시험이 글자 범위를 함께 확인한다.
  const CHOSEONG_EXPECTED = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  const JUNGSEONG_EXPECTED = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
  const JONGSEONG_EXPECTED = "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";

  it("남은 조합형 초성을 호환 자모로 바꾼다(ᄏ U+110F → ㅋ U+314B)", () => {
    expect(normalizeStudioComicOcrText("ᄏ")).toBe("ㅋ");
    expect(normalizeStudioComicOcrText("ᄏᄏᄏ")).toBe("ㅋㅋㅋ");
    // 이미 호환 자모인 글은 그대로다.
    expect(normalizeStudioComicOcrText("ㅋㅋ")).toBe("ㅋㅋ");
  });

  it("NFC로 첫가끝 자모 음절을 먼저 합치고, 그래도 남은 자모만 바꾼다", () => {
    expect(normalizeStudioComicOcrText("한글")).toBe("한글");
    // ᄒ ᅡ는 '하'로 합쳐지고, 뒤에 남은 초성 ᄏ만 ㅋ이 된다.
    expect(normalizeStudioComicOcrText("하ᄏ")).toBe("하ㅋ");
    // 완성형 음절 뒤 종성은 받침으로 합쳐진다(가 + ᆨ → 각).
    expect(normalizeStudioComicOcrText("각")).toBe("각");
    // 홀로 남은 중성·종성
    expect(normalizeStudioComicOcrText("ᅡ")).toBe("ㅏ");
    expect(normalizeStudioComicOcrText("ᆪ")).toBe("ㄳ");
    // 사전에서 NFC로 바뀌는 두 글자
    expect(normalizeStudioComicOcrText("ÅΩ")).toBe("ÅΩ");
  });

  it("현대 초성 19·중성 21·종성 27자를 모두 같은 이름의 호환 자모로 바꾼다", () => {
    const tables: ReadonlyArray<readonly [number, number, string]> = [
      [0x1100, 0x1112, CHOSEONG_EXPECTED],
      [0x1161, 0x1175, JUNGSEONG_EXPECTED],
      [0x11a8, 0x11c2, JONGSEONG_EXPECTED],
    ];
    for (const [first, last, expected] of tables) {
      const expectedLetters = [...expected];
      expect(expectedLetters).toHaveLength(last - first + 1);
      expect(expectedLetters.every((letter) => {
        const codePoint = letter.codePointAt(0) ?? 0;
        return codePoint >= 0x3131 && codePoint <= 0x3163;
      })).toBe(true);
      // 공백으로 띄워 NFC 합침이 일어나지 않게 한다.
      expect(normalizeStudioComicOcrText(codePointRange(first, last).join(" "))).toBe(expectedLetters.join(" "));
    }
    // 초성·중성은 호환 자모의 NFKD가 원래 자모로 돌아온다(엔진의 유니코드 자료로 따로 확인).
    for (const jamo of [...codePointRange(0x1100, 0x1112), ...codePointRange(0x1161, 0x1175)]) {
      expect(normalizeStudioComicOcrText(jamo).normalize("NFKD")).toBe(jamo);
    }
  });

  it("현대 자모 범위 밖의 옛한글 자모는 그대로 둔다", () => {
    for (const codePoint of [0x1113, 0x115f, 0x1160, 0x1176, 0x11a7, 0x11c3, 0x11ff]) {
      const jamo = String.fromCodePoint(codePoint);
      expect(normalizeStudioComicOcrText(jamo)).toBe(jamo);
    }
  });

  it("공백 문자의 연속을 공백 하나로 줄이고 앞뒤를 지우되 줄바꿈은 남긴다", () => {
    expect(normalizeStudioComicOcrText("  안녕   하세요  ")).toBe("안녕 하세요");
    expect(normalizeStudioComicOcrText("가\t 　나")).toBe("가 나");
    expect(normalizeStudioComicOcrText(" 가  \n  나 ")).toBe("가\n나");
    expect(normalizeStudioComicOcrText("가\r\n나")).toBe("가\n나");
    expect(normalizeStudioComicOcrText("\n\n 가 \n\n")).toBe("가");
    expect(normalizeStudioComicOcrText("   ")).toBe("");
    expect(normalizeStudioComicOcrText("")).toBe("");
  });

  it("한 번 정리한 글을 다시 정리해도 같고, 줄마다 정리해 이은 글도 그대로다", () => {
    const samples = ["  ᄏᄏ  왜  그래 ", "한\t글", "A?  B!", "Å"];
    for (const sample of samples) {
      const once = normalizeStudioComicOcrText(sample);
      expect(normalizeStudioComicOcrText(once)).toBe(once);
    }
    const joined = samples.map(normalizeStudioComicOcrText).join("\n");
    expect(normalizeStudioComicOcrText(joined)).toBe(joined);
  });
});

describe("인식기 사전", () => {
  it("번들한 사전을 읽어 클래스 표를 만들고 고정 점검값이 모델 출력 번호와 맞는다", () => {
    const dictionary = parseStudioComicOcrDictionary(readFileSync(DICTIONARY_PATH));
    expect(dictionary).toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_ENTRIES);
    const vocabulary = buildStudioComicOcrVocabulary(dictionary);
    expect(vocabulary).toHaveLength(STUDIO_COMIC_OCR_CLASS_COUNT);
    expect(vocabulary[0]).toBe("");
    expect(vocabulary.indexOf("가")).toBe(333);
    expect(vocabulary.indexOf("?")).toBe(11_535);
    expect(vocabulary.indexOf("A")).toBe(11_536);
    expect(vocabulary.indexOf(" ")).toBe(11_946);
    expect(vocabulary[STUDIO_COMIC_OCR_CLASS_COUNT - 1]).toBe(" ");
    // 클래스 표를 만들어도 사전은 그대로다.
    expect(dictionary).toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_ENTRIES);
  });

  it("UTF-8·JSON·배열이 아니면 무결성 오류로 거절하고 해석 오류를 원인으로 붙인다", () => {
    const badUtf8 = caught(() => parseStudioComicOcrDictionary(Uint8Array.of(0x5b, 0x22, 0xff, 0x22, 0x5d)));
    expect(isStudioComicOcrError(badUtf8) && badUtf8.code).toBe("modelIntegrity");
    expect(badUtf8 instanceof Error && Reflect.get(badUtf8, "cause")).toBeInstanceOf(TypeError);
    const badJson = caught(() => parseStudioComicOcrDictionary(new TextEncoder().encode('["가"')));
    expect(isStudioComicOcrError(badJson) && badJson.code).toBe("modelIntegrity");
    expect(badJson instanceof Error && Reflect.get(badJson, "cause")).toBeInstanceOf(SyntaxError);
    expect(ocrErrorCode(() => parseStudioComicOcrDictionary(encodeJson({ length: STUDIO_COMIC_OCR_DICTIONARY_ENTRIES }))))
      .toBe("modelIntegrity");
    expect(ocrErrorCode(() => parseStudioComicOcrDictionary(encodeJson("가")))).toBe("modelIntegrity");
  });

  it("항목 수·중복·코드포인트 수·공백 항목이 어긋나면 무결성 오류로 거절한다", () => {
    const valid = syntheticDictionary();
    expect(parseStudioComicOcrDictionary(encodeJson(valid))).toEqual(valid);
    const broken: ReadonlyArray<readonly unknown[]> = [
      valid.slice(1),
      [...valid, String.fromCodePoint(0x9fff)],
      withEntry(valid, 1, valid[0]),
      withEntry(valid, 0, "가나"),
      withEntry(valid, 0, "é"),
      withEntry(valid, 0, ""),
      withEntry(valid, 0, " "),
      withEntry(valid, 0, "\ud800"),
      withEntry(valid, 0, 1),
      withEntry(valid, 0, null),
    ];
    for (const entries of broken) {
      expect(ocrErrorCode(() => parseStudioComicOcrDictionary(encodeJson(entries)))).toBe("modelIntegrity");
    }
  });

  it("BMP 밖 글자도 코드포인트 하나면 받아들인다", () => {
    const clef = String.fromCodePoint(0x1d11e);
    const parsed = parseStudioComicOcrDictionary(encodeJson(withEntry(syntheticDictionary(), 0, clef)));
    expect(parsed).toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_ENTRIES);
    expect(parsed[0]).toBe(clef);
  });

  it("클래스 표는 blank·사전·공백 순서이고 길이가 모델 출력 차원과 다르면 무결성 오류다", () => {
    const dictionary = syntheticDictionary();
    const vocabulary = buildStudioComicOcrVocabulary(dictionary);
    expect([vocabulary.length, vocabulary[0], vocabulary[1], vocabulary[STUDIO_COMIC_OCR_CLASS_COUNT - 1]])
      .toEqual([STUDIO_COMIC_OCR_CLASS_COUNT, "", dictionary[0], " "]);
    expect(dictionary).toHaveLength(STUDIO_COMIC_OCR_DICTIONARY_ENTRIES);
    expect(ocrErrorCode(() => buildStudioComicOcrVocabulary(["가"]))).toBe("modelIntegrity");
    expect(ocrErrorCode(() => buildStudioComicOcrVocabulary(dictionary.slice(1)))).toBe("modelIntegrity");
    expect(ocrErrorCode(() => buildStudioComicOcrVocabulary([...dictionary, "가"]))).toBe("modelIntegrity");
  });
});
