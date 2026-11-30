/**
 * 글자 인식 런타임 시험이 함께 쓰는 가짜(합성 페이지, 메모리 지우기 캔버스, 가짜 ORT 런타임, 기본 의존성).
 * 시험 파일만 불러온다(.test-support).
 */
import { readFileSync } from "node:fs";

import { vi } from "vitest";

import type { StudioOnnxRuntime } from "../studio-onnx-inference-provider";
import { STUDIO_COMIC_OCR_CLASS_COUNT, STUDIO_COMIC_OCR_CTC_STEPS } from "./studio-comic-ocr-models";
import type {
  StudioComicOcrEraseSurface,
  StudioComicOcrRuntimeDeps,
  StudioComicOcrRuntimeImage,
} from "./studio-comic-ocr-runtime";
import type { StudioComicOcrBox } from "./studio-comic-ocr-types";

export const DETECTOR_BYTES = new Uint8Array(readFileSync(new URL("../assets/comic-text-bubble-detector-v4s-int8.onnx", import.meta.url)));
export const RECOGNIZER_BYTES = new Uint8Array(readFileSync(new URL("../assets/korean-ppocrv5-mobile-rec.onnx", import.meta.url)));
export const DICTIONARY_BYTES = new Uint8Array(readFileSync(new URL("../assets/korean-ppocrv5-mobile-rec-dict.json", import.meta.url)));
/** 번들 사전의 클래스 번호: "가" = 333. */
export const GA_CLASS = 333;
export const WASM_SESSION_OPTIONS = { executionProviders: ["wasm"], graphOptimizationLevel: "all", executionMode: "sequential" };

export function box(x1: number, y1: number, x2: number, y2: number): StudioComicOcrBox {
  return { x1, y1, x2, y2 };
}

/** 합성 페이지(자연 크기 RGBA). */
export interface Page {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

export function filledPage(width: number, height: number, colorAt: (x: number, y: number) => readonly [number, number, number]): Page {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) rgba.set([...colorAt(x, y), 255], (y * width + x) * 4);
  }
  return { width, height, rgba };
}

export function paint(page: Page, region: StudioComicOcrBox, rgb: readonly [number, number, number]): void {
  for (let y = region.y1; y < region.y2; y += 1) {
    for (let x = region.x1; x < region.x2; x += 1) page.rgba.set([...rgb, 255], (y * page.width + x) * 4);
  }
}

export function cropOf(rgba: Uint8ClampedArray, pageWidth: number, region: StudioComicOcrBox): Uint8ClampedArray {
  const width = region.x2 - region.x1;
  const out = new Uint8ClampedArray(width * (region.y2 - region.y1) * 4);
  for (let y = region.y1; y < region.y2; y += 1) {
    const start = (y * pageWidth + region.x1) * 4;
    out.set(rgba.subarray(start, start + width * 4), (y - region.y1) * width * 4);
  }
  return out;
}

export function pixelAt(rgba: Uint8ClampedArray, pageWidth: number, x: number, y: number): number[] {
  const offset = (y * pageWidth + x) * 4;
  return [...rgba.subarray(offset, offset + 4)];
}

/** 쓴 픽셀을 기억하는 메모리 지우기 캔버스. */
export function memorySurface(page: Page) {
  const pixels = page.rgba.slice();
  const surface = {
    read: vi.fn((crop: StudioComicOcrBox) => cropOf(pixels, page.width, crop)),
    write: vi.fn((crop: StudioComicOcrBox, rgba: Uint8ClampedArray) => {
      const width = crop.x2 - crop.x1;
      for (let y = crop.y1; y < crop.y2; y += 1) {
        const row = (y - crop.y1) * width * 4;
        pixels.set(rgba.subarray(row, row + width * 4), (y * page.width + crop.x1) * 4);
      }
    }),
    encodePng: vi.fn(async (_signal?: AbortSignal) => "data:image/png;base64,ZXJhc2Vk"),
    release: vi.fn(),
  } satisfies StudioComicOcrEraseSurface;
  return { ...surface, pixels };
}

/** 가짜 그림: 자연 해상도 영역은 페이지를 그대로 자르고, 늘이거나 줄인 읽기(조각·글줄)는 흰 바탕을 돌려준다. */
export function pageImage(page: Page, surface: StudioComicOcrEraseSurface = memorySurface(page)) {
  const image = {
    width: page.width,
    height: page.height,
    readScaled: vi.fn((region: StudioComicOcrBox, targetWidth: number, targetHeight: number) =>
      (targetWidth === region.x2 - region.x1 && targetHeight === region.y2 - region.y1
        ? cropOf(page.rgba, page.width, region)
        : new Uint8ClampedArray(targetWidth * targetHeight * 4).fill(255))),
    openEraseSurface: vi.fn(() => surface),
  } satisfies StudioComicOcrRuntimeImage;
  return image;
}

/** 말풍선 [20,20,180,130] 안 글자 상자 [50,50,150,100]에 두 줄을 그린 200×150 그림. */
export function bubblePage(): Page {
  const page = filledPage(200, 150, () => [255, 255, 255]);
  for (const top of [58, 80]) {
    for (let index = 0; index < 5; index += 1) paint(page, box(60 + index * 16, top, 72 + index * 16, top + 14), [0, 0, 0]);
  }
  return page;
}

export class FakeTensor {
  readonly dispose = vi.fn();

  constructor(
    readonly type: string,
    readonly data: Float32Array | Int32Array | BigInt64Array,
    readonly dims: readonly number[],
  ) {}

  async getData(): Promise<Float32Array | Int32Array | BigInt64Array> {
    return this.data;
  }
}

/** 가짜 ORT 런타임은 공급자가 쓰는 InferenceSession.create와 Tensor 생성자만 갖춘 시험 대역이다. */
export function isFakeOnnxRuntime(value: object): value is StudioOnnxRuntime {
  return "InferenceSession" in value && "Tensor" in value;
}

export function detectorOutputs(labelsType: "int32" | "int64") {
  const labels = new Int32Array(300);
  const boxes = new Float32Array(300 * 4);
  const scores = new Float32Array(300);
  labels.set([0, 1]);
  boxes.set([20, 20, 180, 130, 50, 50, 150, 100]);
  scores.set([0.9, 0.85]);
  return {
    labels: labelsType === "int32"
      ? new FakeTensor("int32", labels, [1, 300])
      : new FakeTensor("int64", BigInt64Array.from(labels, (value) => BigInt(value)), [1, 300]),
    boxes: new FakeTensor("float32", boxes, [1, 300, 4]),
    scores: new FakeTensor("float32", scores, [1, 300]),
  };
}

/** 첫 단계에 "가"(0.95), 나머지는 blank인 인식기 출력. */
export function recognizerOutput(): FakeTensor {
  const probs = new Float32Array(STUDIO_COMIC_OCR_CTC_STEPS * STUDIO_COMIC_OCR_CLASS_COUNT);
  for (let step = 1; step < STUDIO_COMIC_OCR_CTC_STEPS; step += 1) probs[step * STUDIO_COMIC_OCR_CLASS_COUNT] = 1;
  probs[GA_CLASS] = 0.95;
  return new FakeTensor("float32", probs, [1, STUDIO_COMIC_OCR_CTC_STEPS, STUDIO_COMIC_OCR_CLASS_COUNT]);
}

export interface FakeOrtOptions {
  readonly labelsType?: "int32" | "int64";
  readonly onDetectorRun?: () => void;
  readonly createFailure?: Error;
}

/** 모델 바이트 길이로 검출기·인식기 세션을 고르는 가짜 ORT 런타임. 사건 순서와 입력을 기록한다. */
export function fakeOrt(options: FakeOrtOptions = {}) {
  const events: string[] = [];
  const createOptions: unknown[] = [];
  const detectorFeeds: Record<string, FakeTensor>[] = [];
  const recognizerFeeds: Record<string, FakeTensor>[] = [];
  const detectorSession = {
    inputNames: ["images", "orig_target_sizes"],
    outputNames: ["labels", "boxes", "scores"],
    release: vi.fn(async () => {
      events.push("release:detector");
    }),
    run: vi.fn(async (feeds: Record<string, FakeTensor>) => {
      events.push("run:detector");
      detectorFeeds.push(feeds);
      options.onDetectorRun?.();
      return detectorOutputs(options.labelsType ?? "int32");
    }),
  };
  const recognizerSession = {
    inputNames: ["x"],
    outputNames: ["fetch_name_0"],
    release: vi.fn(async () => {
      events.push("release:recognizer");
    }),
    run: vi.fn(async (feeds: Record<string, FakeTensor>) => {
      events.push("run:recognizer");
      recognizerFeeds.push(feeds);
      return { fetch_name_0: recognizerOutput() };
    }),
  };
  const create = vi.fn(async (bytes: Uint8Array, sessionOptions: unknown) => {
    createOptions.push(sessionOptions);
    if (options.createFailure) throw options.createFailure;
    const kind = bytes.byteLength === DETECTOR_BYTES.byteLength ? "detector" : "recognizer";
    events.push(`create:${kind}`);
    return kind === "detector" ? detectorSession : recognizerSession;
  });
  const runtime = { InferenceSession: { create }, Tensor: FakeTensor };
  if (!isFakeOnnxRuntime(runtime)) throw new Error("가짜 ORT 런타임 모양이 틀렸습니다.");
  return { runtime, create, events, createOptions, detectorFeeds, recognizerFeeds };
}

export function readDeps(ort: ReturnType<typeof fakeOrt>, overrides: Partial<StudioComicOcrRuntimeDeps> = {}): StudioComicOcrRuntimeDeps {
  return {
    loadImage: async () => pageImage(bubblePage()),
    loadRuntime: async () => ort.runtime,
    loadDetectorBytes: async () => DETECTOR_BYTES,
    loadRecognizerBytes: async () => RECOGNIZER_BYTES,
    loadDictionaryBytes: async () => DICTIONARY_BYTES,
    yieldControl: async () => undefined,
    now: () => 0,
    ...overrides,
  };
}

export async function failureOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(() => null, (cause: unknown) => cause);
}
