import { describe, expect, it } from "vitest";

import {
  mergeStudioComicOcrDetections,
  parseStudioComicOcrDetections,
  planStudioComicOcrSlices,
  preprocessStudioComicOcrDetectorRgba,
} from "./studio-comic-ocr-detect";
import { groupStudioComicOcrTextBlocks } from "./studio-comic-ocr-layout";
import { STUDIO_COMIC_OCR_DETECTOR_QUERIES } from "./studio-comic-ocr-models";
import {
  isStudioComicOcrError,
  STUDIO_COMIC_OCR_LIMITS,
  type StudioComicOcrBox,
  type StudioComicOcrDetection,
  type StudioComicOcrLabel,
  type StudioComicOcrSlice,
} from "./studio-comic-ocr-types";

const DETECTOR_SIZE = STUDIO_COMIC_OCR_LIMITS.detectorSize;
const DETECTOR_PIXELS = DETECTOR_SIZE * DETECTOR_SIZE;

function box(x1: number, y1: number, x2: number, y2: number): StudioComicOcrBox {
  return { x1, y1, x2, y2 };
}

function detection(label: StudioComicOcrLabel, value: StudioComicOcrBox, score = 0.9): StudioComicOcrDetection {
  return { label, box: value, score };
}

function slice(x: number, y: number, width: number, height: number, index = 0): StudioComicOcrSlice {
  return { index, x, y, width, height };
}

interface RawCandidate {
  readonly label: number;
  readonly box: readonly [number, number, number, number];
  readonly score: number;
}

/** 실제 모델처럼 후보 300개짜리 출력을 만든다. 앞쪽에 주어진 후보를 두고 나머지는 0으로 채운다. */
function detectorOutputs(candidates: readonly RawCandidate[]) {
  const labels = new Int32Array(STUDIO_COMIC_OCR_DETECTOR_QUERIES);
  const boxes = new Float32Array(STUDIO_COMIC_OCR_DETECTOR_QUERIES * 4);
  const scores = new Float32Array(STUDIO_COMIC_OCR_DETECTOR_QUERIES);
  candidates.forEach((candidate, index) => {
    labels[index] = candidate.label;
    boxes.set(candidate.box, index * 4);
    scores[index] = candidate.score;
  });
  return { labels, boxes, scores };
}

/** 큰 float32 배열을 값마다 비교한다(깊은 비교보다 빠르다). */
function sameValues(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** 조각을 자른 방향의 [시작, 끝] 구간으로 바꾼다. */
function spansOf(slices: readonly StudioComicOcrSlice[], vertical: boolean): Array<readonly [number, number]> {
  return slices.map((entry) => (vertical ? [entry.y, entry.y + entry.height] : [entry.x, entry.x + entry.width]));
}

describe("검출 조각 나누기", () => {
  it("긴 변이 짧은 변의 3.5배 이하인 그림은 조각 하나로 읽는다", () => {
    expect(planStudioComicOcrSlices(800, 2800)).toEqual([slice(0, 0, 800, 2800)]);
    expect(planStudioComicOcrSlices(2800, 800)).toEqual([slice(0, 0, 2800, 800)]);
    expect(planStudioComicOcrSlices(640, 640)).toEqual([slice(0, 0, 640, 640)]);
    expect(planStudioComicOcrSlices(1, 1)).toEqual([slice(0, 0, 1, 1)]);
  });

  it("800×4800은 높이 2400·간격 1920(20% 겹침)으로 자르고, 남은 960px(0.7배 미만)은 앞 조각에 합쳐 마지막 조각이 아래 끝에서 끝난다", () => {
    const slices = planStudioComicOcrSlices(800, 4800);
    expect(slices).toEqual([slice(0, 0, 800, 2400, 0), slice(0, 1920, 800, 2880, 1)]);
    const [first, last] = slices;
    expect(first.height).toBe(2400);
    expect(last.y - first.y).toBe(1920);
    // 겹침 480px = 조각 높이 2400의 20%.
    expect(first.y + first.height - last.y).toBe(480);
    expect(last.y + last.height).toBe(4800);
  });

  it("남은 부분이 조각 높이의 0.7배 이상이면 조각을 하나 더 두고 끌어올려 아래 끝에 맞추며, 0.7배 미만이면 앞 조각에 합친다", () => {
    // 폭 800: 조각 2400, 간격 1920, 0.7배 = 1680. 5520 − 2·1920 = 1680(정확히 0.7배)이라 합치지 않는다.
    expect(planStudioComicOcrSlices(800, 5520)).toEqual([
      slice(0, 0, 800, 2400, 0),
      slice(0, 1920, 800, 2400, 1),
      slice(0, 3120, 800, 2400, 2),
    ]);
    // 1px 짧으면 남은 1679px를 앞 조각에 합친다.
    expect(planStudioComicOcrSlices(800, 5519)).toEqual([slice(0, 0, 800, 2400, 0), slice(0, 1920, 800, 3599, 1)]);
  });

  it("합친 마지막 조각이 조각 높이보다 짧아지면 끌어올려 조각 높이를 지키고, 3.5배를 조금 넘는 그림은 조각 하나가 된다", () => {
    // 4000 − 2·1920 = 160 → 합친다. 둘째 조각은 min(1920, 4000 − 2400) = 1600에서 시작한다.
    expect(planStudioComicOcrSlices(800, 4000)).toEqual([slice(0, 0, 800, 2400, 0), slice(0, 1600, 800, 2400, 1)]);
    // 2801 − 1920 = 881 < 1680 → 둘째 조각을 앞 조각에 합쳐 그림 전체가 조각 하나다.
    expect(planStudioComicOcrSlices(800, 2801)).toEqual([slice(0, 0, 800, 2801)]);
  });

  it("간격은 0.8·조각 높이를 내린 정수다", () => {
    // 폭 333: 조각 999, 0.8배 = 799.2 → 간격 799. 3000 − 3·799 = 603(0.7배 미만)이라 넷째 자리를 셋째 조각에 합친다.
    expect(planStudioComicOcrSlices(333, 3000)).toEqual([
      slice(0, 0, 333, 999, 0),
      slice(0, 799, 333, 999, 1),
      slice(0, 1598, 333, 1402, 2),
    ]);
  });

  it("설계의 실제 브라우저 증거 그림 크기를 예상대로 나눈다", () => {
    // 690×12000: 조각 2070, 간격 1656. 남은 408px(0.7배 미만)는 앞 조각에 합친다. 그 마지막 조각은
    // 6·1656 = 9936에서 시작하면 조각 높이보다 짧아지므로 12000 − 2070 = 9930으로 끌어올린다.
    const strip = planStudioComicOcrSlices(690, 12000);
    expect(strip.map((entry) => [entry.y, entry.height])).toEqual([
      [0, 2070],
      [1656, 2070],
      [3312, 2070],
      [4968, 2070],
      [6624, 2070],
      [8280, 2070],
      [9930, 2070],
    ]);
    expect(strip.every((entry) => entry.x === 0 && entry.width === 690)).toBe(true);
    // 1080×3000은 3.5배 이하라 자르지 않는다.
    expect(planStudioComicOcrSlices(1080, 3000)).toEqual([slice(0, 0, 1080, 3000)]);
  });

  it("가로로 긴 그림은 같은 기준으로 가로로 자른다", () => {
    expect(planStudioComicOcrSlices(4800, 800)).toEqual([slice(0, 0, 2400, 800, 0), slice(1920, 0, 2880, 800, 1)]);
    expect(planStudioComicOcrSlices(5520, 800)).toEqual([
      slice(0, 0, 2400, 800, 0),
      slice(1920, 0, 2400, 800, 1),
      slice(3120, 0, 2400, 800, 2),
    ]);
  });

  it("어떤 크기든 조각이 그림 안에서 빈틈없이 전체를 덮고, 이웃 조각은 조각 길이의 20% 이상 겹치며, 조각 길이는 1배 이상 1.5배 미만이다", () => {
    for (const short of [1, 2, 7, 100, 333, 690, 800, 1080]) {
      for (const ratio of [3.51, 4, 4.49, 4.5, 4.8, 5, 5.4, 6, 6.9, 7, 10, 17.4, 40]) {
        const long = Math.round(short * ratio);
        if (long / short <= 3.5) continue;
        for (const vertical of [true, false]) {
          const width = vertical ? short : long;
          const height = vertical ? long : short;
          const slices = planStudioComicOcrSlices(width, height);
          const length = short * 3;
          const spans = spansOf(slices, vertical);
          const label = `${width}×${height}`;
          expect(slices.map((entry) => entry.index), label).toEqual(slices.map((_, index) => index));
          expect(spans[0][0], label).toBe(0);
          expect(spans[spans.length - 1][1], label).toBe(long);
          for (const entry of slices) {
            expect([entry.x, entry.y, entry.width, entry.height].every(Number.isInteger), label).toBe(true);
            // 자르지 않는 방향은 그림 전체를 쓴다.
            expect(vertical ? [entry.x, entry.width] : [entry.y, entry.height], label).toEqual([0, short]);
          }
          for (let index = 0; index < spans.length; index += 1) {
            const [start, end] = spans[index];
            expect(end, label).toBeLessThanOrEqual(long);
            // 정수로만 비교한다: 길이 ≥ S, 2·길이 < 3·S.
            expect(end - start, label).toBeGreaterThanOrEqual(length);
            expect(2 * (end - start), label).toBeLessThan(3 * length);
            if (index + 1 < spans.length) {
              const [nextStart] = spans[index + 1];
              expect(nextStart, label).toBeGreaterThan(start);
              // 겹침 ≥ 0.2·S ⇔ 5·겹침 ≥ S.
              expect(5 * (end - nextStart), label).toBeGreaterThanOrEqual(length);
            }
          }
        }
      }
    }
  });

  it("조각이 40개를 넘으면 목록을 만들기 전에 tooLong으로 거절한다", () => {
    // 폭 100: 조각 300, 간격 240. 9809는 41번째 자리에 209px(0.7배 미만)가 남아 40조각이다.
    const slices = planStudioComicOcrSlices(100, 9809);
    expect(slices).toHaveLength(STUDIO_COMIC_OCR_LIMITS.maxSlices);
    expect(slices.at(-1)).toEqual(slice(0, 9360, 100, 449, 39));
    // 9810은 210px(정확히 0.7배)가 남아 41조각이 된다.
    for (const [width, height] of [
      [100, 9810],
      [9810, 100],
    ]) {
      const error = caught(() => planStudioComicOcrSlices(width, height));
      expect(isStudioComicOcrError(error)).toBe(true);
      expect(error).toMatchObject({ code: "tooLong", detail: { slices: 41, limit: STUDIO_COMIC_OCR_LIMITS.maxSlices } });
    }
  });

  it("크기가 1 이상의 정수가 아니면 RangeError", () => {
    for (const [width, height] of [
      [0, 100],
      [100, 0],
      [-1, 100],
      [Number.NaN, 100],
      [100, Number.POSITIVE_INFINITY],
      [12.5, 100],
    ]) {
      expect(() => planStudioComicOcrSlices(width, height)).toThrow(RangeError);
    }
  });
});

describe("검출기 입력 전처리", () => {
  function patternRgba(alpha: (pixel: number) => number): Uint8ClampedArray {
    const rgba = new Uint8ClampedArray(DETECTOR_PIXELS * 4);
    for (let pixel = 0; pixel < DETECTOR_PIXELS; pixel += 1) {
      rgba[pixel * 4] = pixel % 256;
      rgba[pixel * 4 + 1] = (pixel * 7) % 256;
      rgba[pixel * 4 + 2] = 255 - (pixel % 256);
      rgba[pixel * 4 + 3] = alpha(pixel);
    }
    return rgba;
  }

  it("640×640 RGBA를 R·G·B 평면 순서(CHW)의 채널/255로 바꾸고 평균·표준편차 정규화는 하지 않는다", () => {
    const data = preprocessStudioComicOcrDetectorRgba(patternRgba(() => 255));
    expect(data).toBeInstanceOf(Float32Array);
    expect(data).toHaveLength(3 * DETECTOR_PIXELS);
    let mismatches = 0;
    for (let pixel = 0; pixel < DETECTOR_PIXELS; pixel += 1) {
      if (data[pixel] !== Math.fround((pixel % 256) / 255)) mismatches += 1;
      if (data[DETECTOR_PIXELS + pixel] !== Math.fround(((pixel * 7) % 256) / 255)) mismatches += 1;
      if (data[2 * DETECTOR_PIXELS + pixel] !== Math.fround((255 - (pixel % 256)) / 255)) mismatches += 1;
    }
    expect(mismatches).toBe(0);
    // 0은 0, 255는 1 그대로다(픽셀 0의 R = 0, B = 255).
    expect(data[0]).toBe(0);
    expect(data[2 * DETECTOR_PIXELS]).toBe(1);
  });

  it("알파는 결과에 영향을 주지 않고 Uint8Array도 받는다", () => {
    const opaque = preprocessStudioComicOcrDetectorRgba(patternRgba(() => 255));
    const translucent = preprocessStudioComicOcrDetectorRgba(patternRgba((pixel) => (pixel * 13) % 256));
    expect(sameValues(translucent, opaque)).toBe(true);
    const bytes = new Uint8Array(patternRgba(() => 0).buffer);
    expect(sameValues(preprocessStudioComicOcrDetectorRgba(bytes), opaque)).toBe(true);
  });

  it("버퍼 길이가 640×640×4가 아니면 RangeError", () => {
    expect(() => preprocessStudioComicOcrDetectorRgba(new Uint8ClampedArray(DETECTOR_PIXELS * 4 - 4))).toThrow(RangeError);
    expect(() => preprocessStudioComicOcrDetectorRgba(new Uint8ClampedArray(320 * 320 * 4))).toThrow(RangeError);
    expect(() => preprocessStudioComicOcrDetectorRgba(new Uint8Array(0))).toThrow(RangeError);
  });
});

describe("검출 결과 해석", () => {
  const FIRST_SLICE = slice(0, 0, 800, 2400, 0);

  it("점수가 문턱(기본 0.3) 이상인 후보만 남기고 클래스 0/1/2를 말풍선·말풍선 안 글자·말풍선 밖 글자로 바꾸며 모르는 클래스는 버린다", () => {
    const { labels, boxes, scores } = detectorOutputs([
      { label: 0, box: [10, 20, 310, 220], score: 0.9 },
      { label: 1, box: [40, 60, 280, 180], score: 0.31 },
      { label: 2, box: [400, 900, 600, 960], score: 0.75 },
      { label: 2, box: [400, 1000, 600, 1060], score: 0.29 },
      { label: 3, box: [10, 20, 310, 220], score: 0.99 },
      { label: -1, box: [10, 20, 310, 220], score: 0.99 },
    ]);
    const result = parseStudioComicOcrDetections(labels, boxes, scores, FIRST_SLICE);
    expect(result).toEqual([
      { label: "bubble", box: box(10, 20, 310, 220), score: Math.fround(0.9) },
      { label: "text_bubble", box: box(40, 60, 280, 180), score: Math.fround(0.31) },
      { label: "text_free", box: box(400, 900, 600, 960), score: Math.fround(0.75) },
    ]);
  });

  it("문턱과 같은 점수는 남기고, 문턱을 0으로 낮춰도 0으로 채운 빈 후보는 검출이 되지 않는다", () => {
    const { labels, boxes, scores } = detectorOutputs([
      { label: 1, box: [10, 10, 60, 40], score: 0.5 },
      { label: 1, box: [10, 50, 60, 80], score: 0.499 },
    ]);
    expect(parseStudioComicOcrDetections(labels, boxes, scores, FIRST_SLICE, 0.5).map((entry) => entry.box)).toEqual([
      box(10, 10, 60, 40),
    ]);
    expect(parseStudioComicOcrDetections(labels, boxes, scores, FIRST_SLICE, 0)).toHaveLength(2);
  });

  it("상자를 조각 안으로 잘라 넣은 뒤 조각 위치(세로 조각은 y, 가로 조각은 x)를 더한다", () => {
    const tall = detectorOutputs([
      { label: 0, box: [-12, -8, 820.5, 100.25], score: 0.8 },
      { label: 1, box: [100, 2800, 300, 2950], score: 0.8 },
    ]);
    expect(
      parseStudioComicOcrDetections(tall.labels, tall.boxes, tall.scores, slice(0, 1920, 800, 2880, 1)).map((entry) => entry.box),
    ).toEqual([box(0, 1920, 800, 2020.25), box(100, 4720, 300, 4800)]);
    const wide = detectorOutputs([{ label: 2, box: [10, 20, 110, 70], score: 0.8 }]);
    expect(
      parseStudioComicOcrDetections(wide.labels, wide.boxes, wide.scores, slice(1920, 0, 2880, 800, 1)).map((entry) => entry.box),
    ).toEqual([box(1930, 20, 2030, 70)]);
  });

  it("좌표가 유한하지 않거나, 잘라 넣은 뒤 한 변이 1px보다 짧거나, 뒤집힌 상자는 버린다", () => {
    const { labels, boxes, scores } = detectorOutputs([
      { label: 1, box: [10, 10, 10.5, 50], score: 0.9 },
      { label: 1, box: [50, 10, 40, 60], score: 0.9 },
      { label: 1, box: [900, 10, 950, 50], score: 0.9 },
      { label: 1, box: [10, -40, 60, -2], score: 0.9 },
      { label: 1, box: [Number.NaN, 10, 40, 60], score: 0.9 },
      { label: 1, box: [10, 10, Number.POSITIVE_INFINITY, 60], score: 0.9 },
      { label: 1, box: [10, 10, 40, 60], score: Number.NaN },
      { label: 1, box: [20, 30, 21, 31], score: 0.9 },
    ]);
    expect(parseStudioComicOcrDetections(labels, boxes, scores, FIRST_SLICE)).toEqual([
      { label: "text_bubble", box: box(20, 30, 21, 31), score: Math.fround(0.9) },
    ]);
  });

  it("출력 길이가 서로 맞지 않거나 조각·문턱값이 올바르지 않으면 RangeError", () => {
    const { labels, boxes, scores } = detectorOutputs([]);
    expect(() => parseStudioComicOcrDetections(labels, boxes, scores.subarray(1), FIRST_SLICE)).toThrow(RangeError);
    expect(() => parseStudioComicOcrDetections(labels, boxes.subarray(4), scores, FIRST_SLICE)).toThrow(RangeError);
    expect(() => parseStudioComicOcrDetections(labels, boxes, scores, slice(0, 0, 0, 2400))).toThrow(RangeError);
    expect(() => parseStudioComicOcrDetections(labels, boxes, scores, slice(Number.NaN, 0, 800, 2400))).toThrow(RangeError);
    expect(() => parseStudioComicOcrDetections(labels, boxes, scores, FIRST_SLICE, Number.NaN)).toThrow(RangeError);
    expect(parseStudioComicOcrDetections(new Int32Array(0), new Float32Array(0), new Float32Array(0), FIRST_SLICE)).toEqual([]);
  });
});

describe("검출 병합", () => {
  // 800×4800은 두 조각으로 자르므로 위아래 이음매 합치기가 켜진다.
  const TALL = { width: 800, height: 4800 } as const;

  function merge(detections: readonly StudioComicOcrDetection[], size: { width: number; height: number } = TALL) {
    return mergeStudioComicOcrDetections(detections, size.width, size.height);
  }

  it("한 상자가 다른 상자에 0.85 이상 들어가면 큰 상자를 남기고 점수는 큰 값을 쓴다", () => {
    expect(merge([detection("bubble", box(5, 5, 95, 95), 0.9), detection("bubble", box(0, 0, 100, 100), 0.5)])).toEqual([
      detection("bubble", box(0, 0, 100, 100), 0.9),
    ]);
    expect(merge([detection("bubble", box(0, 0, 100, 100), 0.4), detection("bubble", box(0, 0, 50, 50), 0.7)])).toEqual([
      detection("bubble", box(0, 0, 100, 100), 0.7),
    ]);
    // 교집합이 작은 상자의 정확히 0.85면 포함이고(42.5×50 / 50×50), 0.84면 둘 다 남는다(IoU도 낮다).
    expect(merge([detection("bubble", box(0, 0, 100, 100)), detection("bubble", box(57.5, 0, 107.5, 50))])).toEqual([
      detection("bubble", box(0, 0, 100, 100)),
    ]);
    expect(merge([detection("bubble", box(0, 0, 100, 100)), detection("bubble", box(58, 0, 108, 50))])).toHaveLength(2);
    // 넓이가 같으면(교집합 0.95) slicer.py box_contained처럼 뒤 상자를 남긴다.
    expect(merge([detection("bubble", box(0, 0, 100, 100), 0.8), detection("bubble", box(5, 0, 105, 100), 0.6)])).toEqual([
      detection("bubble", box(5, 0, 105, 100), 0.8),
    ]);
  });

  it("IoU가 0.5 이상이면 큰 상자를 남긴다", () => {
    // 교집합 80×100 = 8,000: 포함 비율 0.8(미달), IoU 8,000 / 13,000 ≈ 0.62.
    const small = detection("text_free", box(0, 0, 100, 100), 0.8);
    const large = detection("text_free", box(20, 0, 120, 110), 0.6);
    expect(merge([small, large])).toEqual([detection("text_free", large.box, 0.8)]);
    expect(merge([large, small])).toEqual([detection("text_free", large.box, 0.8)]);
    // 넓이가 같으면 앞 상자를 남긴다. 34px 어긋나면 IoU 66/134 ≈ 0.49라 둘 다 남는다.
    expect(merge([detection("text_free", box(0, 0, 100, 100)), detection("text_free", box(20, 0, 120, 100))])).toEqual([
      detection("text_free", box(0, 0, 100, 100)),
    ]);
    expect(merge([detection("text_free", box(0, 0, 100, 100)), detection("text_free", box(34, 0, 134, 100))])).toHaveLength(2);
    // IoU가 정확히 0.5여도 중복이다(교집합 80×100 = 8,000, 합집합 16,000, 포함 비율 0.67).
    expect(
      merge([detection("text_free", box(0, 0, 120, 100), 0.4), detection("text_free", box(40, 0, 160, 100), 0.7)]),
    ).toEqual([detection("text_free", box(0, 0, 120, 100), 0.7)]);
  });

  it("두 조각에 모두 잘린 상자는 포함·IoU 판정보다 먼저 두 조각을 감싸는 상자로 되살린다", () => {
    // 800×4800: 조각 [0, 2400)과 [1920, 4800). 말풍선 1800–2600은 위 조각에 1800–2400, 아래 조각에 1920–2600으로
    // 잘려 보인다. IoU 0.6이라 예전에는 큰 조각(1920–2600)만 남아 위 120px을 잃었다.
    const upper = detection("bubble", box(150, 1800, 650, 2400), 0.7);
    const lower = detection("bubble", box(150, 1920, 650, 2600), 0.9);
    expect(merge([upper, lower])).toEqual([detection("bubble", box(150, 1800, 650, 2600), 0.9)]);
    expect(merge([lower, upper])).toEqual([detection("bubble", box(150, 1800, 650, 2600), 0.9)]);
    // 포함 비율이 0.85를 넘어도(475 / 535 ≈ 0.89) 실제 검출기가 낸 두 조각이면 합친다(800×13000 시험 띠의 값).
    const realUpper = detection("bubble", box(106.7, 1863.3, 694.8, 2398), 0.956);
    const realLower = detection("bubble", box(105.3, 1922.7, 695.3, 2484.4), 0.972);
    expect(mergeStudioComicOcrDetections([realUpper, realLower], 800, 13_000)).toEqual([
      detection("bubble", box(105.3, 1863.3, 695.3, 2484.4), 0.972),
    ]);
  });

  it("잘린 가장자리는 그 가장자리를 가진 조각의 검출기 입력 2px 안에 닿아야 한다", () => {
    const lower = detection("bubble", box(150, 1920, 650, 2600));
    // 위 조각(길이 2400)의 끝 2400에서 2 × 2400 / 640 = 7.5px 안이면 잘린 조각이고, 8px 떨어지면 IoU 중복으로 보아
    // 큰 조각만 남긴다.
    expect(merge([detection("bubble", box(150, 1800, 650, 2392.5)), lower])).toEqual([detection("bubble", box(150, 1800, 650, 2600))]);
    expect(merge([detection("bubble", box(150, 1800, 650, 2392)), lower])).toEqual([lower]);
    // 아래 조각은 아래 끝까지 늘어난 마지막 조각(1920–4800, 길이 2880)이라 시작 1920의 허용 오차는 9px이다.
    const upper = detection("bubble", box(150, 1800, 650, 2400));
    expect(merge([upper, detection("bubble", box(150, 1929, 650, 2600))])).toEqual([detection("bubble", box(150, 1800, 650, 2600))]);
    expect(merge([upper, detection("bubble", box(150, 1930, 650, 2600))])).toEqual([detection("bubble", box(150, 1930, 650, 2600))]);
  });

  it("두 조각은 겹친 띠를 모두 덮고 가로로 좁은 쪽 폭의 절반 넘게 겹쳐야 합친다", () => {
    // 가로 겹침이 정확히 절반(100 / 200)이면 합치지 않고(포함·IoU도 아니라 둘 다 남는다), 101px이면 합친다.
    const upper = detection("text_bubble", box(100, 1800, 300, 2400));
    expect(merge([upper, detection("text_bubble", box(200, 1920, 400, 2600))])).toHaveLength(2);
    expect(merge([upper, detection("text_bubble", box(199, 1920, 400, 2600))])).toEqual([
      detection("text_bubble", box(100, 1800, 400, 2600)),
    ]);
    // 아래 상자가 겹친 띠 끝(2400)까지 내려오지 않으면 잘린 조각이 아니다: 포함(0.87)으로 큰 상자만 남는다.
    const tall = detection("bubble", box(100, 1700, 300, 2400));
    expect(merge([tall, detection("bubble", box(90, 1920, 320, 2100))])).toEqual([tall]);
  });

  it("겹친 띠 밖에서 위아래로 가까이 붙은 서로 다른 말풍선은 합치지 않는다", () => {
    // 예전 이음매 규칙은 자른 그림 어디서나 간격이 0.1·높이보다 좁으면 합쳐 두 말풍선을 한 덩어리로 만들었다.
    const upper = detection("text_bubble", box(100, 2300, 300, 2400));
    expect(merge([upper, detection("text_bubble", box(105, 2405, 295, 2500))])).toHaveLength(2);
    expect(merge([upper, detection("text_bubble", box(105, 2395, 295, 2490))])).toHaveLength(2);
  });

  it("800×6400 띠에서 14px 떨어져 쌓인 두 말풍선은 두 덩어리로 읽는다(검토 재현)", () => {
    // 조각 [0, 2400), [1920, 4320), [3840, 6400). 두 말풍선은 겹친 띠 밖(2600–2954)에 있다.
    const stacked = [
      detection("bubble", box(190, 2600, 610, 2770)),
      detection("bubble", box(205, 2784, 595, 2954)),
      detection("text_bubble", box(330, 2640, 470, 2730)),
      detection("text_bubble", box(334, 2824, 466, 2914)),
    ];
    const merged = mergeStudioComicOcrDetections(stacked, 800, 6400);
    expect(merged.filter((entry) => entry.label === "bubble").map((entry) => entry.box)).toEqual([
      box(190, 2600, 610, 2770),
      box(205, 2784, 595, 2954),
    ]);
    const grouping = groupStudioComicOcrTextBlocks(merged);
    expect(grouping.blocks.map((block) => [block.textBox, block.container])).toEqual([
      [box(330, 2640, 470, 2730), box(190, 2600, 610, 2770)],
      [box(334, 2824, 466, 2914), box(205, 2784, 595, 2954)],
    ]);
    // 겹치거나(−12px) 맞닿은(0px) 쌍도 포함·IoU 문턱에 못 미치면 둘 다 남는다.
    for (const gap of [-12, 0, 8, 30]) {
      const pair = [detection("bubble", box(190, 2600, 610, 2770)), detection("bubble", box(205, 2770 + gap, 595, 2940 + gap))];
      expect(mergeStudioComicOcrDetections(pair, 800, 6400)).toHaveLength(2);
    }
  });

  it("6400×800 띠에서 14px 떨어져 나란한 두 말풍선도 합치지 않는다(가로 재현)", () => {
    const sideBySide = [detection("bubble", box(2600, 190, 2770, 610)), detection("bubble", box(2784, 205, 2954, 595))];
    expect(mergeStudioComicOcrDetections(sideBySide, 6400, 800)).toEqual(sideBySide);
  });

  it("클래스가 다르면 같은 자리라도 합치지 않고, 클래스마다 따로 합친다", () => {
    const result = merge([
      detection("bubble", box(100, 1800, 300, 2400), 0.7),
      detection("text_bubble", box(100, 2300, 300, 2400), 0.6),
      detection("text_free", box(100, 1920, 300, 2500), 0.5),
      detection("bubble", box(100, 1920, 300, 2500), 0.9),
      detection("text_bubble", box(100, 2300, 300, 2400), 0.8),
    ]);
    expect(result).toEqual([
      detection("bubble", box(100, 1800, 300, 2500), 0.9),
      detection("text_bubble", box(100, 2300, 300, 2400), 0.8),
      detection("text_free", box(100, 1920, 300, 2500), 0.5),
    ]);
  });

  it("자르지 않은 그림은 잘린 조각 합치기 없이 포함·IoU 중복만 없앤다", () => {
    // 800×2400은 조각 하나라 가장자리 1920·2400에 닿은 상자도 합치지 않는다.
    const upper = detection("bubble", box(150, 1800, 650, 2400));
    const lower = detection("bubble", box(150, 1920, 650, 2399));
    expect(merge([upper, detection("bubble", box(150, 1920, 650, 2600))], { width: 800, height: 2800 })).toEqual([
      detection("bubble", box(150, 1920, 650, 2600)),
    ]);
    expect(merge([upper, lower], { width: 800, height: 800 })).toEqual([upper]);
    // 3.5배를 넘어도 조각 하나로 읽는 그림(800×2801)은 잘린 조각이 없다.
    expect(merge([detection("text_free", box(100, 300, 300, 400)), detection("text_free", box(105, 405, 295, 500))], { width: 800, height: 2801 }))
      .toHaveLength(2);
  });

  it("가로로 자른 그림은 좌우로 잘린 조각을 합치고 위아래로 붙은 상자는 합치지 않는다", () => {
    const wide = { width: 4800, height: 800 };
    expect(
      merge([detection("text_bubble", box(1800, 100, 2400, 300), 0.6), detection("text_bubble", box(1920, 105, 2600, 295), 0.7)], wide),
    ).toEqual([detection("text_bubble", box(1800, 100, 2600, 300), 0.7)]);
    expect(merge([detection("text_bubble", box(100, 100, 300, 200)), detection("text_bubble", box(105, 205, 295, 300))], wide)).toHaveLength(2);
  });

  it("세 조각에 걸친 상자는 커진 상자로 다음 조각까지 이어서 합친다", () => {
    // 800×6400: 조각 [0, 2400), [1920, 4320), [3840, 6400). 물체 1000–5000은 조각마다 잘려 보인다.
    const pieces = [
      detection("bubble", box(100, 1000, 700, 2400), 0.5),
      detection("bubble", box(100, 1920, 700, 4320), 0.9),
      detection("bubble", box(100, 3840, 700, 5000), 0.7),
    ];
    expect(merge(pieces, { width: 800, height: 6400 })).toEqual([detection("bubble", box(100, 1000, 700, 5000), 0.9)]);
  });

  it("comic-translate처럼 한 번만 훑으므로, 상자가 커진 뒤 이미 지나친 앞쪽 상자와는 다시 비교하지 않는다", () => {
    // 아래 조각이 본 말풍선 전체(whole)가 위 조각이 본 윗부분(top)을 품는다. part는 top과 떨어져 있지만 whole 안에 있다.
    const top = detection("bubble", box(100, 2000, 500, 2400), 0.6);
    const part = detection("bubble", box(150, 2450, 450, 2580), 0.5);
    const whole = detection("bubble", box(100, 2000, 500, 2600), 0.9);
    // top이 whole로 바뀐 뒤 이미 지나친 part는 다시 보지 않으므로 남는다.
    expect(merge([top, part, whole])).toEqual([detection("bubble", whole.box, 0.9), part]);
    // whole을 먼저 만나면 part도 포함으로 합쳐진다.
    expect(merge([top, whole, part])).toEqual([detection("bubble", whole.box, 0.9)]);
  });

  it("입력 순서를 지키고 입력 배열과 객체를 바꾸지 않는다", () => {
    const input = [
      detection("bubble", box(0, 0, 400, 300), 0.9),
      detection("text_bubble", box(50, 50, 350, 250), 0.8),
      detection("bubble", box(10, 10, 390, 290), 0.95),
      detection("text_free", box(500, 3000, 700, 3100), 0.6),
    ];
    const snapshot = structuredClone(input);
    const result = merge(input);
    expect(result).toEqual([
      detection("bubble", box(0, 0, 400, 300), 0.95),
      detection("text_bubble", box(50, 50, 350, 250), 0.8),
      detection("text_free", box(500, 3000, 700, 3100), 0.6),
    ]);
    expect(input).toEqual(snapshot);
    expect(result[0]).not.toBe(input[0]);
    expect(merge([], TALL)).toEqual([]);
  });

  it("그림 크기가 1 이상의 정수가 아니면 RangeError", () => {
    expect(() => mergeStudioComicOcrDetections([], 0, 4800)).toThrow(RangeError);
    expect(() => mergeStudioComicOcrDetections([], 800, Number.NaN)).toThrow(RangeError);
  });
});

describe("조각 해석과 병합을 이어 쓰기", () => {
  it("두 조각에 걸친 말풍선은 아래 조각이 본 전체 상자 하나로 남는다", () => {
    const [upperSlice, lowerSlice] = planStudioComicOcrSlices(800, 4800);
    // 실제 말풍선 (100, 2200)–(500, 2600). 위 조각은 아래쪽이 잘려 2400까지만 보고, 아래 조각(1920부터)은 전체를 본다.
    const upper = detectorOutputs([
      { label: 0, box: [100, 2200, 500, 2410], score: 0.7 },
      { label: 1, box: [150, 2250, 450, 2400], score: 0.6 },
    ]);
    const lower = detectorOutputs([
      { label: 0, box: [100, 280, 500, 680], score: 0.9 },
      { label: 1, box: [150, 330, 450, 630], score: 0.85 },
      { label: 2, box: [300, 2500, 500, 2560], score: 0.65 },
    ]);
    const detections = [
      ...parseStudioComicOcrDetections(upper.labels, upper.boxes, upper.scores, upperSlice),
      ...parseStudioComicOcrDetections(lower.labels, lower.boxes, lower.scores, lowerSlice),
    ];
    expect(mergeStudioComicOcrDetections(detections, 800, 4800)).toEqual([
      detection("bubble", box(100, 2200, 500, 2600), Math.fround(0.9)),
      detection("text_bubble", box(150, 2250, 450, 2550), Math.fround(0.85)),
      detection("text_free", box(300, 4420, 500, 4480), Math.fround(0.65)),
    ]);
  });

  it("가로로 긴 그림은 조각의 x 위치를 더해 합치고, 두 조각에 모두 잘린 글자는 하나로 되살린다", () => {
    const [leftSlice, rightSlice] = planStudioComicOcrSlices(4800, 800);
    // 말풍선 (2200, 100)–(2600, 500): 왼쪽 조각은 오른쪽이 잘려 2400까지만 보고, 오른쪽 조각(1920부터)은 전체를 본다.
    // 긴 말풍선 밖 글자 (1700, 600)–(2700, 700)은 두 조각에 모두 잘려 왼쪽은 2400까지, 오른쪽은 1920부터 본다.
    const left = detectorOutputs([
      { label: 0, box: [2200, 100, 2410, 500], score: 0.7 },
      { label: 2, box: [1700, 600, 2398, 700], score: 0.5 },
    ]);
    const right = detectorOutputs([
      { label: 0, box: [280, 100, 680, 500], score: 0.9 },
      { label: 2, box: [2, 602, 780, 698], score: 0.6 },
    ]);
    const detections = [
      ...parseStudioComicOcrDetections(left.labels, left.boxes, left.scores, leftSlice),
      ...parseStudioComicOcrDetections(right.labels, right.boxes, right.scores, rightSlice),
    ];
    expect(mergeStudioComicOcrDetections(detections, 4800, 800)).toEqual([
      detection("bubble", box(2200, 100, 2600, 500), Math.fround(0.9)),
      detection("text_free", box(1700, 600, 2700, 700), Math.fround(0.6)),
    ]);
  });
});
