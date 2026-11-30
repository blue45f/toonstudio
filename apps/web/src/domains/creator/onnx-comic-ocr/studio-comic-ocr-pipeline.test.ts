import { describe, expect, it, vi } from "vitest";

import { splitStudioComicOcrLines, toStudioComicOcrGray } from "./studio-comic-ocr-layout";
import {
  isStudioComicOcrMemoryFailure,
  planStudioComicOcrReadRegion,
  runStudioComicOcrPipeline,
  toStudioComicOcrFailure,
  type StudioComicOcrDetectorOutput,
  type StudioComicOcrPipelineDeps,
} from "./studio-comic-ocr-pipeline";
import {
  STUDIO_COMIC_OCR_LIMITS,
  StudioComicOcrError,
  isStudioComicOcrError,
  type StudioComicOcrBlockPlan,
  type StudioComicOcrBox,
  type StudioComicOcrProgress,
  type StudioComicOcrSlice,
} from "./studio-comic-ocr-types";

/** 시험용 작은 클래스 표: blank, 글자 셋, 문장부호·기호, 공백. */
const VOCABULARY: readonly string[] = ["", "가", "나", "다", ".", "?", "!", "~", "+", "*", "·", "’", "→", " "];
const STEPS = 80;

function box(x1: number, y1: number, x2: number, y2: number): StudioComicOcrBox {
  return { x1, y1, x2, y2 };
}

/** 합성 페이지(자연 크기 RGBA, 흰 바탕). */
interface Page {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

function blankPage(width: number, height: number): Page {
  return { width, height, rgba: new Uint8ClampedArray(width * height * 4).fill(255) };
}

/** [x1, x2) × [y1, y2)를 검정으로 칠한다. */
function paint(page: Page, x1: number, y1: number, x2: number, y2: number): void {
  for (let y = y1; y < y2; y += 1) {
    for (let x = x1; x < x2; x += 1) page.rgba.set([0, 0, 0, 255], (y * page.width + x) * 4);
  }
}

/** 사각형 글리프 count개를 한 줄로 그린다. */
function glyphRow(page: Page, left: number, top: number, height: number, count: number, glyph = 12, gap = 4): void {
  for (let index = 0; index < count; index += 1) {
    const x = left + index * (glyph + gap);
    paint(page, x, top, x + glyph, top + height);
  }
}

function crop(page: Page, region: StudioComicOcrBox): Uint8ClampedArray {
  const width = region.x2 - region.x1;
  const out = new Uint8ClampedArray(width * (region.y2 - region.y1) * 4);
  for (let y = region.y1; y < region.y2; y += 1) {
    const start = (y * page.width + region.x1) * 4;
    out.set(page.rgba.subarray(start, start + width * 4), (y - region.y1) * width * 4);
  }
  return out;
}

/** 파이프라인과 같은 영역·줄 나누기로 기대하는 자연 좌표 줄 상자. */
function expectedLineBoxes(page: Page, plan: Pick<StudioComicOcrBlockPlan, "kind" | "textBox" | "container">): StudioComicOcrBox[] {
  const region = planStudioComicOcrReadRegion(plan, page.width, page.height);
  const width = region.x2 - region.x1;
  const height = region.y2 - region.y1;
  const gray = toStudioComicOcrGray(crop(page, region), width, height);
  return splitStudioComicOcrLines(gray, width, height, { trimSides: plan.kind === "bubble-text" }).map((line) =>
    box(line.x1 + region.x1, line.y1 + region.y1, line.x2 + region.x1, line.y2 + region.y1));
}

interface FakeDetection {
  /** 0 말풍선, 1 말풍선 안 글자, 2 말풍선 밖 글자. */
  readonly label: number;
  /** 조각 원래 픽셀 x1, y1, x2, y2. */
  readonly box: readonly [number, number, number, number];
  readonly score?: number;
}

function detectorOutput(list: readonly FakeDetection[]): StudioComicOcrDetectorOutput {
  return {
    labels: Int32Array.from(list.map((detection) => detection.label)),
    boxes: Float32Array.from(list.flatMap((detection) => [...detection.box])),
    scores: Float32Array.from(list.map((detection) => detection.score ?? 0.9)),
  };
}

/** 인식기 출력(80단계 × 클래스 수): 글자를 짝수 단계에 두고 나머지는 blank. */
function probabilities(text: string, confidence: number): Float32Array {
  const classes = VOCABULARY.length;
  const probs = new Float32Array(STEPS * classes);
  for (let step = 0; step < STEPS; step += 1) probs[step * classes] = 1;
  [...text].forEach((character, index) => {
    const step = index * 2;
    probs[step * classes] = 0;
    probs[step * classes + VOCABULARY.indexOf(character)] = confidence;
  });
  return probs;
}

interface Reading {
  readonly text: string;
  readonly confidence: number;
}

interface FakeOptions {
  readonly page: Page;
  /** 글줄 픽셀(너비 × 48)을 만드는 방법. 없으면 흰 픽셀. */
  readonly linePixels?: (width: number) => Uint8ClampedArray;
  /** 검출기 호출(조각) 순서대로 돌려줄 검출. */
  readonly detections: readonly (readonly FakeDetection[])[];
  /** 인식기 호출 순서대로 돌려줄 글. 모자라면 "가"(0.9). */
  readonly readings?: readonly Reading[];
  readonly onDetect?: (call: number) => void;
  readonly onRecognize?: (call: number) => void;
}

/** 호출 순서와 겹침을 기록하는 가짜 의존성. 모든 호출은 매크로 작업 하나를 기다린 뒤 끝난다. */
function fakeDeps(options: FakeOptions) {
  const events: string[] = [];
  let active = 0;
  let maxActive = 0;
  let clock = 0;
  let detectCalls = 0;
  let recognizeCalls = 0;
  const track = async <T>(name: string, work: () => T): Promise<T> => {
    events.push(name);
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 0));
    try {
      return work();
    } finally {
      active -= 1;
    }
  };
  const deps = {
    readSlice640: vi.fn((slice: StudioComicOcrSlice) =>
      track(`slice:${slice.index}`, () => new Uint8ClampedArray(640 * 640 * 4).fill(255))),
    readRegion: vi.fn((region: StudioComicOcrBox) =>
      track("region", () => ({ rgba: crop(options.page, region), width: region.x2 - region.x1, height: region.y2 - region.y1 }))),
    readLine: vi.fn((_line: StudioComicOcrBox, width: number) =>
      track("line", () => options.linePixels?.(width) ?? new Uint8ClampedArray(width * 48 * 4).fill(255))),
    runDetector: vi.fn((_images: Float32Array, _size: { readonly width: number; readonly height: number }) =>
      track("detect", () => {
        const call = detectCalls;
        detectCalls += 1;
        clock += 100;
        options.onDetect?.(call);
        return detectorOutput(options.detections[call] ?? []);
      })),
    releaseDetector: vi.fn(() => track("release", () => undefined)),
    runRecognizer: vi.fn((_x: Float32Array) =>
      track("recognize", () => {
        const call = recognizeCalls;
        recognizeCalls += 1;
        clock += 10;
        options.onRecognize?.(call);
        const reading = options.readings?.[call] ?? { text: "가", confidence: 0.9 };
        return probabilities(reading.text, reading.confidence);
      })),
    vocabulary: VOCABULARY,
    yieldControl: vi.fn(async () => undefined),
    now: () => clock,
  } satisfies StudioComicOcrPipelineDeps;
  return { deps, events, maxActive: () => maxActive };
}

/** 말풍선 하나 안에 두 줄짜리 글이 있는 400×300 그림. */
function bubbleScene() {
  const page = blankPage(400, 300);
  glyphRow(page, 112, 108, 14, 5);
  glyphRow(page, 112, 136, 14, 5);
  const bubble: FakeDetection = { label: 0, box: [60, 60, 260, 200], score: 0.92 };
  const text: FakeDetection = { label: 1, box: [100, 100, 200, 160], score: 0.85 };
  return { page, detections: [[bubble, text]] };
}

async function failureOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(() => null, (cause: unknown) => cause);
}

describe("만화 글자 인식 파이프라인: 순서와 결과", () => {
  it("검출이 끝난 뒤 검출기를 한 번 놓고 나서야 인식을 시작하며, 의존성 호출은 하나도 겹치지 않는다", async () => {
    const scene = bubbleScene();
    const { deps, events, maxActive } = fakeDeps(scene);

    await runStudioComicOcrPipeline({ width: 400, height: 300 }, deps);

    expect(events).toEqual(["slice:0", "detect", "release", "region", "line", "recognize", "line", "recognize"]);
    expect(deps.releaseDetector).toHaveBeenCalledTimes(1);
    expect(maxActive()).toBe(1);
    // 그림 하나가 조각 하나이면 검출기에는 그림의 [너비, 높이]가 간다.
    expect(deps.runDetector.mock.calls[0]?.[1]).toEqual({ width: 400, height: 300 });
    expect(deps.runDetector.mock.calls[0]?.[0]).toHaveLength(3 * 640 * 640);
    expect(deps.runRecognizer.mock.calls[0]?.[0]).toHaveLength(3 * 48 * 640);
  });

  it("줄 상자를 영역 좌표에서 자연 좌표로 옮겨 담고, 줄 글은 \\n으로, 신뢰도는 최솟값, 줄 높이는 중앙값이다", async () => {
    const scene = bubbleScene();
    const { deps } = fakeDeps({ ...scene, readings: [{ text: "가나", confidence: 0.8 }, { text: "다", confidence: 0.6 }] });

    const result = await runStudioComicOcrPipeline({ width: 400, height: 300 }, deps);

    expect(result).toMatchObject({ width: 400, height: 300, bubbles: 1, skippedVertical: 0, skippedEmpty: 0 });
    expect(result.blocks).toHaveLength(1);
    const [block] = result.blocks;
    expect(block).toMatchObject({
      id: "b1",
      order: 0,
      kind: "bubble-text",
      container: box(60, 60, 260, 200),
      textBox: box(100, 100, 200, 160),
      text: "가나\n다",
    });
    expect(block?.confidence).toBeCloseTo(0.6, 5);
    const expected = expectedLineBoxes(scene.page, { kind: "bubble-text", textBox: box(100, 100, 200, 160), container: box(60, 60, 260, 200) });
    expect(expected).toHaveLength(2);
    expect(block?.lines.map((line) => line.box)).toEqual(expected);
    // 자연 좌표 줄 상자는 그린 글자 행(108–122, 136–150)을 덮는다.
    expect(expected[0]?.y1).toBeLessThanOrEqual(108);
    expect(expected[0]?.y2).toBeGreaterThanOrEqual(122);
    expect(expected[1]?.y1).toBeLessThanOrEqual(136);
    expect(expected[1]?.y2).toBeGreaterThanOrEqual(150);
    // 인식기에 넣은 글줄도 같은 자연 좌표 상자다.
    expect(deps.readLine.mock.calls.map(([line]) => line)).toEqual(expected);
    const heights = expected.map((line) => line.y2 - line.y1);
    expect(block?.lineHeight).toBe((heights[0] + heights[1]) / 2);
    expect(block?.colors).toMatchObject({ background: { r: 255, g: 255, b: 255 }, ink: { r: 0, g: 0, b: 0 } });
  });

  it("진행은 loading → 조각마다 detect → read 0/n → 줄 조각마다 read k/n 순서이고, 통계는 조각·줄 수와 시간을 담는다", async () => {
    const scene = bubbleScene();
    const { deps } = fakeDeps(scene);
    const progress: StudioComicOcrProgress[] = [];

    const result = await runStudioComicOcrPipeline({ width: 400, height: 300 }, deps, { onProgress: (event) => progress.push(event) });

    expect(progress).toEqual([
      { phase: "loading" },
      { phase: "detect", done: 1, total: 1 },
      { phase: "read", done: 0, total: 2 },
      { phase: "read", done: 1, total: 2 },
      { phase: "read", done: 2, total: 2 },
    ]);
    // 가짜 시계는 검출기 한 번에 100ms, 인식기 한 번에 10ms 간다.
    expect(result.stats).toEqual({ slices: 1, lines: 2, detectMs: 100, recognizeMs: 20, totalMs: 120 });
  });

  it("긴 그림은 조각마다 그 조각의 [너비, 높이]로 검출기를 돌리고, 겹친 조각에서 두 번 잡힌 글자는 한 번만 읽는다", async () => {
    // 100×600 → 조각 높이 300, 간격 240: [0, 300), [240, 600). 글자는 겹친 띠(250–290)에 있다.
    const page = blankPage(100, 600);
    glyphRow(page, 20, 262, 16, 4);
    const { deps } = fakeDeps({
      page,
      detections: [[{ label: 2, box: [10, 250, 90, 290] }], [{ label: 2, box: [10, 10, 90, 50] }]],
    });

    const result = await runStudioComicOcrPipeline({ width: 100, height: 600 }, deps);

    expect(deps.readSlice640.mock.calls.map(([slice]) => slice)).toEqual([
      { index: 0, x: 0, y: 0, width: 100, height: 300 },
      { index: 1, x: 0, y: 240, width: 100, height: 360 },
    ]);
    expect(deps.runDetector.mock.calls.map(([, size]) => size)).toEqual([
      { width: 100, height: 300 },
      { width: 100, height: 360 },
    ]);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ kind: "free-text", textBox: box(10, 250, 90, 290), text: "가" });
    expect(result.stats.slices).toBe(2);
    expect(deps.readRegion).toHaveBeenCalledTimes(1);
  });

  it("긴 줄은 빈 열에서 나눠 조각마다 인식하고, 조각 글을 공백으로 이어 줄 하나로 담는다", async () => {
    // 700×220은 긴 변 / 짧은 변이 3.5 이하라 조각 하나다.
    const page = blankPage(700, 220);
    glyphRow(page, 40, 44, 16, 6, 12, 3);
    glyphRow(page, 400, 44, 16, 6, 12, 3);
    const { deps } = fakeDeps({
      page,
      detections: [[{ label: 2, box: [20, 40, 620, 64] }]],
      readings: [{ text: "가", confidence: 0.9 }, { text: "나", confidence: 0.7 }],
    });

    const result = await runStudioComicOcrPipeline({ width: 700, height: 220 }, deps);

    expect(deps.runRecognizer).toHaveBeenCalledTimes(2);
    const [left, right] = deps.readLine.mock.calls.map(([line]) => line);
    expect(left?.x2).toBe(right?.x1);
    expect(left?.x2).toBeGreaterThan(132);
    expect(left?.x2).toBeLessThan(400);
    const [line] = result.blocks[0]?.lines ?? [];
    expect(line?.text).toBe("가 나");
    expect(line?.confidence).toBeCloseTo(0.7, 5);
    // 줄 상자는 나눈 조각 전체를 덮는 한 상자다.
    expect(line?.box).toEqual({ x1: left?.x1, y1: left?.y1, x2: right?.x2, y2: right?.y2 });
    expect(result.stats).toMatchObject({ slices: 1, lines: 2 });
  });

  it("말풍선 안 글자만 양옆 테두리선을 줄 나누기에서 뺀다(trimSides)", async () => {
    // 글자 상자 양끝에 세로선이 있으면, 빼지 않을 때는 모든 행이 켜져 두 줄이 한 줄로 붙는다.
    const page = blankPage(400, 300);
    glyphRow(page, 120, 110, 14, 4);
    glyphRow(page, 120, 140, 14, 4);
    paint(page, 100, 100, 102, 160);
    paint(page, 198, 100, 200, 160);
    const text: FakeDetection = { label: 1, box: [100, 100, 200, 160] };
    const inBubble = fakeDeps({ page, detections: [[{ label: 0, box: [60, 60, 260, 200] }, text]] });
    const free = fakeDeps({ page, detections: [[{ label: 2, box: text.box }]] });

    const bubbleResult = await runStudioComicOcrPipeline({ width: 400, height: 300 }, inBubble.deps);
    const freeResult = await runStudioComicOcrPipeline({ width: 400, height: 300 }, free.deps);

    expect(bubbleResult.blocks[0]?.kind).toBe("bubble-text");
    expect(bubbleResult.blocks[0]?.lines).toHaveLength(2);
    expect(freeResult.blocks[0]?.kind).toBe("free-text");
    expect(freeResult.blocks[0]?.lines).toHaveLength(1);
  });

  it("빈 글과 신뢰도 0.2 미만 줄은 버리고, 줄이 남지 않은 덩어리는 skippedEmpty로 센 뒤 남은 덩어리의 id·order를 다시 매긴다", async () => {
    const page = blankPage(300, 300);
    glyphRow(page, 50, 40, 14, 4);
    glyphRow(page, 50, 150, 14, 4);
    glyphRow(page, 50, 180, 14, 4);
    const { deps } = fakeDeps({
      page,
      detections: [[{ label: 2, box: [40, 30, 130, 64] }, { label: 2, box: [40, 140, 130, 204] }]],
      readings: [
        { text: "", confidence: 0 },
        { text: "나", confidence: 0.15 },
        { text: "다", confidence: 0.7 },
      ],
    });

    const result = await runStudioComicOcrPipeline({ width: 300, height: 300 }, deps);

    expect(deps.runRecognizer).toHaveBeenCalledTimes(3);
    expect(result.skippedEmpty).toBe(1);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ id: "b1", order: 0, textBox: box(40, 140, 130, 204), text: "다" });
    expect(result.blocks[0]?.lines).toHaveLength(1);
    expect(result.blocks[0]?.confidence).toBeCloseTo(0.7, 5);
  });
});

describe("만화 글자 인식 파이프라인: 취소와 상한", () => {
  it("조각 사이에서 취소하면 AbortError로 끝나고, 다음 조각·검출기 놓기·인식을 하지 않는다", async () => {
    const controller = new AbortController();
    const page = blankPage(100, 600);
    const { deps } = fakeDeps({ page, detections: [[], []], onDetect: () => controller.abort() });

    const failure = await failureOf(runStudioComicOcrPipeline({ width: 100, height: 600 }, deps, { signal: controller.signal }));

    expect(failure).toMatchObject({ name: "AbortError" });
    expect(deps.readSlice640).toHaveBeenCalledTimes(1);
    expect(deps.runDetector).toHaveBeenCalledTimes(1);
    expect(deps.releaseDetector).not.toHaveBeenCalled();
    expect(deps.runRecognizer).not.toHaveBeenCalled();
  });

  it("줄 사이에서 취소하면 AbortError로 끝나고 남은 줄을 읽지 않는다", async () => {
    const controller = new AbortController();
    const scene = bubbleScene();
    const progress: StudioComicOcrProgress[] = [];
    const { deps } = fakeDeps({ ...scene, onRecognize: () => controller.abort() });

    const failure = await failureOf(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps, {
      signal: controller.signal,
      onProgress: (event) => progress.push(event),
    }));

    expect(failure).toMatchObject({ name: "AbortError" });
    expect(deps.runRecognizer).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)).toEqual({ phase: "read", done: 0, total: 2 });
  });

  it("이미 취소된 신호면 아무것도 읽지 않는다", async () => {
    const controller = new AbortController();
    controller.abort();
    const { deps } = fakeDeps(bubbleScene());
    const failure = await failureOf(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps, { signal: controller.signal }));
    expect(failure).toMatchObject({ name: "AbortError" });
    expect(deps.readSlice640).not.toHaveBeenCalled();
  });

  it("조각이 40개를 넘으면 검출 전에 tooLong { slices, limit }으로 거절한다", async () => {
    const { deps } = fakeDeps({ page: blankPage(1, 1), detections: [] });
    const failure = await failureOf(runStudioComicOcrPipeline({ width: 100, height: 20_000 }, deps));
    // 조각 높이 300, 간격 240 → ceil(20000 / 240) = 84개, 남는 80px은 0.7배보다 짧아 앞 조각에 합쳐 83개.
    expect(isStudioComicOcrError(failure) && [failure.code, failure.detail]).toEqual(["tooLong", { slices: 83, limit: 40 }]);
    expect(deps.readSlice640).not.toHaveBeenCalled();
  });

  it("인식할 줄 조각이 600개를 넘으면 인식 전에 tooLong { lines, limit }으로 거절한다", async () => {
    // 40×40 글자 상자 210개, 상자마다 세 줄 → 201번째 상자에서 603줄이 된다.
    const page = blankPage(1000, 1000);
    const detections: FakeDetection[] = [];
    for (let row = 0; row < 14; row += 1) {
      for (let column = 0; column < 15; column += 1) {
        const x = 20 + column * 60;
        const y = 20 + row * 60;
        for (const top of [6, 18, 30]) glyphRow(page, x + 8, y + top, 8, 2, 8, 3);
        detections.push({ label: 2, box: [x, y, x + 40, y + 40] });
      }
    }
    const { deps } = fakeDeps({ page, detections: [detections] });

    const failure = await failureOf(runStudioComicOcrPipeline({ width: 1000, height: 1000 }, deps));

    expect(isStudioComicOcrError(failure) && [failure.code, failure.detail]).toEqual([
      "tooLong",
      { lines: 603, limit: STUDIO_COMIC_OCR_LIMITS.maxLines },
    ]);
    expect(deps.readRegion).toHaveBeenCalledTimes(201);
    expect(deps.runRecognizer).not.toHaveBeenCalled();
  });

  it("크기를 알 수 없으면 unreadable, 너무 크면 tooLargeRead { pixels, limit }으로 아무것도 읽지 않고 거절한다", async () => {
    const { deps } = fakeDeps(bubbleScene());
    const bad = await failureOf(runStudioComicOcrPipeline({ width: 0, height: 300 }, deps));
    const fractional = await failureOf(runStudioComicOcrPipeline({ width: 10.5, height: 300 }, deps));
    const huge = await failureOf(runStudioComicOcrPipeline({ width: 8192, height: 4097 }, deps));
    expect(isStudioComicOcrError(bad) && bad.code).toBe("unreadable");
    expect(isStudioComicOcrError(fractional) && fractional.code).toBe("unreadable");
    expect(isStudioComicOcrError(huge) && [huge.code, huge.detail]).toEqual([
      "tooLargeRead",
      { pixels: 8192 * 4097, limit: STUDIO_COMIC_OCR_LIMITS.readMaxPixels },
    ]);
    expect(deps.readSlice640).not.toHaveBeenCalled();
  });
});

describe("만화 글자 인식 파이프라인: 글자 없음과 오류", () => {
  it("글자를 찾지 못하면 검출기를 놓은 뒤 noText로 끝내고 세어 둔 수를 담는다", async () => {
    const { deps } = fakeDeps({ page: blankPage(400, 300), detections: [[{ label: 0, box: [10, 10, 100, 100] }]] });
    const failure = await failureOf(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps));
    expect(isStudioComicOcrError(failure) && [failure.code, failure.detail]).toEqual([
      "noText",
      { bubbles: 1, skippedVertical: 0, skippedEmpty: 0 },
    ]);
    expect(deps.releaseDetector).toHaveBeenCalledTimes(1);
    expect(deps.runRecognizer).not.toHaveBeenCalled();
  });

  it("의존성이 던진 글자 인식 오류는 그대로 내보낸다", async () => {
    const original = new StudioComicOcrError("modelLoad", { status: 503 });
    const { deps } = fakeDeps(bubbleScene());
    deps.runDetector.mockRejectedValueOnce(original);
    await expect(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps)).rejects.toBe(original);
  });

  it("잘못된 모델 출력처럼 예기치 않은 RangeError는 원인을 붙인 inference 오류로 바꾼다", async () => {
    const { deps } = fakeDeps(bubbleScene());
    deps.runDetector.mockResolvedValueOnce({ labels: new Int32Array(2), boxes: new Float32Array(4), scores: new Float32Array(2) });
    const failure = await failureOf(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps));
    expect(isStudioComicOcrError(failure) && failure.code).toBe("inference");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toBeInstanceOf(RangeError);
  });

  it("인식기 출력 길이가 클래스 수와 맞지 않으면 inference 오류다", async () => {
    const { deps } = fakeDeps(bubbleScene());
    deps.runRecognizer.mockResolvedValueOnce(new Float32Array(7));
    const failure = await failureOf(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps));
    expect(isStudioComicOcrError(failure) && failure.code).toBe("inference");
  });
});

describe("읽기 영역 계획", () => {
  it("말풍선 밖 글자는 사방 3px 여백을 두고 그림 안으로 자른다", () => {
    expect(planStudioComicOcrReadRegion({ kind: "free-text", textBox: box(10, 20, 50, 40) }, 100, 100)).toEqual(box(7, 17, 53, 43));
    expect(planStudioComicOcrReadRegion({ kind: "free-text", textBox: box(1, 0, 99, 100) }, 100, 100)).toEqual(box(0, 0, 100, 100));
    // 소수 좌표는 바깥으로 내림·올림한다.
    expect(planStudioComicOcrReadRegion({ kind: "free-text", textBox: box(10.4, 20.6, 50.2, 40.1) }, 100, 100)).toEqual(box(7, 17, 54, 44));
  });

  it("말풍선 안 글자는 말풍선을 max(4px, 짧은 변 6%) 줄인 안쪽까지만 넓히고 글자 상자는 줄이지 않는다", () => {
    const container = box(0, 0, 100, 50);
    // 안쪽 경계: 짧은 변 50 → max(4, 3) = 4 → [4, 96] × [4, 46].
    expect(planStudioComicOcrReadRegion({ kind: "bubble-text", textBox: box(6, 5, 60, 44), container }, 200, 200)).toEqual(box(4, 4, 63, 46));
    // 글자 상자가 이미 안쪽 경계 밖까지 닿으면 그 변은 넓히지 않는다(테두리선을 더 넣지 않는다).
    expect(planStudioComicOcrReadRegion({ kind: "bubble-text", textBox: box(2, 20, 98, 30), container }, 200, 200)).toEqual(box(2, 17, 98, 33));
    // 큰 말풍선은 6%: 짧은 변 200 → 12px.
    const large = box(100, 100, 400, 300);
    expect(planStudioComicOcrReadRegion({ kind: "bubble-text", textBox: box(113, 150, 300, 250), container: large }, 500, 500))
      .toEqual(box(112, 147, 303, 253));
  });
});

/** 2px 높이 점 줄을 gap px 간격으로 rows개 그린다(스크린톤을 글자로 잘못 잡은 자리). */
function toneRows(page: Page, left: number, top: number, rows: number, gap = 7): void {
  for (let row = 0; row < rows; row += 1) {
    for (let x = left; x < left + 200; x += 5) paint(page, x, top + row * (2 + gap), x + 2, top + row * (2 + gap) + 2);
  }
}

describe("만화 글자 인식 파이프라인: 잡음 줄과 덩어리(검토 재현)", () => {
  it("스크린톤을 글자로 잡은 덩어리의 6~7px 점 줄은 인식기를 부르지 않고, 많아도 600줄 상한에 세지 않는다", () => {
    // 1000×1000에 점 줄 25개짜리 톤 덩어리 26개(650줄)와 진짜 글 한 줄. 예전에는 tooLong으로 읽기 전체가 실패했다.
    const page = blankPage(1000, 1000);
    const detections: FakeDetection[] = [];
    for (let index = 0; index < 26; index += 1) {
      const left = 10 + (index % 4) * 240;
      const top = 10 + Math.floor(index / 4) * 130;
      toneRows(page, left + 5, top + 5, 12);
      detections.push({ label: 2, box: [left, top, left + 210, top + 115] });
    }
    glyphRow(page, 40, 942, 16, 4);
    detections.push({ label: 2, box: [30, 934, 130, 966] });
    const { deps } = fakeDeps({ page, detections: [detections] });

    return runStudioComicOcrPipeline({ width: 1000, height: 1000 }, deps).then((result) => {
      expect(deps.runRecognizer).toHaveBeenCalledTimes(1);
      expect(result.blocks).toHaveLength(1);
      expect(result.blocks[0]).toMatchObject({ textBox: box(30, 934, 130, 966), text: "가" });
      expect(result.skippedEmpty).toBe(26);
      expect(result.stats.lines).toBe(1);
    });
  });

  it("점 줄이 대부분인 덩어리는 사이의 그림 줄까지 덩어리째 버리고, 글줄이 충분하면 점 줄만 빼고 읽는다", async () => {
    // 왼쪽: 점 줄 12개 사이에 30px 그림 조각 하나(톤 위 그림). 오른쪽: 점 줄 4개 아래 글줄 셋.
    const page = blankPage(600, 400);
    toneRows(page, 20, 20, 6);
    paint(page, 30, 80, 50, 110);
    toneRows(page, 20, 120, 6);
    toneRows(page, 320, 20, 4);
    for (const top of [70, 100, 130]) glyphRow(page, 330, top, 16, 4, 12, 4);
    const { deps } = fakeDeps({
      page,
      detections: [[{ label: 2, box: [10, 10, 230, 180] }, { label: 2, box: [310, 10, 530, 160] }]],
      readings: [{ text: "가", confidence: 0.9 }, { text: "나", confidence: 0.9 }, { text: "다", confidence: 0.9 }],
    });

    const result = await runStudioComicOcrPipeline({ width: 600, height: 400 }, deps);

    expect(deps.runRecognizer).toHaveBeenCalledTimes(3);
    expect(result.blocks.map((block) => block.text)).toEqual(["가\n나\n다"]);
    expect(result.skippedEmpty).toBe(1);
  });

  it("6px보다 낮은 줄 조각은 늘 버리지만, 말줄임표만 있는 9px 줄 하나는 남겨 읽는다", async () => {
    const page = blankPage(400, 300);
    glyphRow(page, 50, 40, 20, 4);
    paint(page, 60, 90, 64, 91); // 글 아래 멀리 떨어진 1px 가로 조각(줄 상자 5px).
    for (let dot = 0; dot < 4; dot += 1) paint(page, 210 + dot * 9, 52, 214 + dot * 9, 57); // 말줄임표(5px 점).
    const { deps } = fakeDeps({
      page,
      detections: [[{ label: 2, box: [40, 30, 140, 100] }, { label: 2, box: [200, 44, 250, 64] }]],
      readings: [{ text: "가나", confidence: 0.9 }, { text: "....", confidence: 0.8 }],
    });

    const result = await runStudioComicOcrPipeline({ width: 400, height: 300 }, deps);

    expect(deps.runRecognizer).toHaveBeenCalledTimes(2);
    expect(result.blocks.map((block) => block.text)).toEqual(["가나", "...."]);
    expect(result.blocks[0]?.lines).toHaveLength(1);
    const dotsLine = result.blocks[1]?.lines[0]?.box;
    expect(dotsLine && dotsLine.y2 - dotsLine.y1).toBe(9);
  });

  it("글자·숫자 없이 기호만 읽힌 줄은 버리고, 말줄임·물음·느낌·물결 줄은 남긴다", async () => {
    const page = blankPage(400, 400);
    const detections: FakeDetection[] = [];
    for (let index = 0; index < 6; index += 1) {
      glyphRow(page, 50, 20 + index * 60, 16, 3);
      detections.push({ label: 2, box: [40, 12 + index * 60, 120, 44 + index * 60] });
    }
    const { deps } = fakeDeps({
      page,
      detections: [detections],
      readings: [
        { text: "+·*··**", confidence: 0.4 },
        { text: "’", confidence: 0.3 },
        { text: "→", confidence: 0.9 },
        { text: "?!", confidence: 0.9 },
        { text: "...~", confidence: 0.8 },
        { text: "가?", confidence: 0.9 },
      ],
    });

    const result = await runStudioComicOcrPipeline({ width: 400, height: 400 }, deps);

    expect(result.blocks.map((block) => block.text)).toEqual(["?!", "...~", "가?"]);
    expect(result.skippedEmpty).toBe(3);
  });

  it("줄 조각이 64개를 넘는 덩어리는 인식하지 않고 건너뛴다", async () => {
    // 6px 글리프 줄 70개(줄 상자 10px, 긴 줄이라 줄마다 여러 조각)짜리 덩어리 하나와 보통 글 한 줄.
    const page = blankPage(400, 1000);
    for (let row = 0; row < 70; row += 1) glyphRow(page, 20, 20 + row * 12, 6, 30, 8, 4);
    glyphRow(page, 50, 920, 16, 3);
    const { deps } = fakeDeps({
      page,
      detections: [[{ label: 2, box: [10, 10, 390, 870] }, { label: 2, box: [40, 912, 110, 944] }]],
    });

    const result = await runStudioComicOcrPipeline({ width: 400, height: 1000 }, deps);

    expect(deps.runRecognizer).toHaveBeenCalledTimes(1);
    expect(result.blocks).toHaveLength(1);
    expect(result.skippedEmpty).toBe(1);
  });
});

describe("만화 글자 인식 파이프라인: 글줄 배경색 맞추기(검토 재현)", () => {
  it("인식기에 넣기 전에 글줄 픽셀의 배경 근처 값(JPEG 잡티)을 덩어리 배경색으로 맞춘다", async () => {
    const scene = bubbleScene();
    // 흰 바탕 말풍선의 글줄을 JPEG처럼 바탕이 247~255로 얼룩진 픽셀로 돌려준다.
    const linePixels = (width: number) => {
      const rgba = new Uint8ClampedArray(width * 48 * 4).fill(255);
      for (let pixel = 0; pixel < width * 48; pixel += 1) {
        const value = 247 + (pixel % 9);
        rgba.set([value, value, value], pixel * 4);
      }
      return rgba;
    };
    const { deps } = fakeDeps({ ...scene, linePixels });

    await runStudioComicOcrPipeline({ width: 400, height: 300 }, deps);

    const input = deps.runRecognizer.mock.calls[0]?.[0];
    const width = deps.readLine.mock.calls[0]?.[1] ?? 0;
    expect(width).toBeGreaterThan(0);
    // 맞춘 뒤에는 글줄 너비 안의 모든 값이 흰색(1.0)이다(맞추지 않으면 247 → 약 0.937이 섞인다).
    const values = new Set<number>();
    for (let row = 0; row < 48; row += 1) {
      for (let column = 0; column < width; column += 1) values.add(input?.[row * 640 + column] ?? -1);
    }
    expect([...values]).toEqual([1]);
  });
});

describe("만화 글자 인식 파이프라인: 메모리 부족", () => {
  it("큰 버퍼를 잡지 못한 RangeError는 memory, 그 밖의 RangeError는 여전히 inference다", async () => {
    const { deps } = fakeDeps(bubbleScene());
    const allocation = new RangeError("Array buffer allocation failed");
    deps.readRegion.mockRejectedValueOnce(allocation);
    const failure = await failureOf(runStudioComicOcrPipeline({ width: 400, height: 300 }, deps));
    expect(isStudioComicOcrError(failure) && failure.code).toBe("memory");
    expect(failure instanceof Error && Reflect.get(failure, "cause")).toBe(allocation);
    for (const message of ["Out of memory", "WebAssembly.Memory(): could not allocate memory", "Aborted(OOM)"]) {
      expect(isStudioComicOcrMemoryFailure(new Error(message))).toBe(true);
    }
    expect(isStudioComicOcrMemoryFailure(new RangeError("Invalid typed array length: -1"))).toBe(false);
    expect(isStudioComicOcrMemoryFailure("out of memory")).toBe(false);
    expect(toStudioComicOcrFailure(new RangeError("Invalid typed array length: -1"))).toMatchObject({ code: "inference" });
  });
});
