/**
 * 필터 갤러리 대화상자 안 미리보기의 계획·필드·실행 순서 시험.
 *
 * - 계획은 캔버스 이미지 노드와 같은 크기(반올림, 최소 1)와 같은 상한(16M 픽셀)을 쓰고, 갤러리 작업량 상한을 넘으면 스택이
 *   빠진다고 표시하고 빈 스택으로 한 번만 계산한다.
 * - 상태 문구는 계산 불가·마스크·원본·실패·스택 빠짐·계산 중·결과 순으로 정하고, 결과를 믿을 수 없게 되는 상태만 경고로
 *   구분한다(창은 경고만 낭독기 상태 영역으로 알린다).
 * - 필드는 캔버스 미리보기 패치와 같다(빈 스택이면 갤러리 필드를 지운다).
 * - 실행 순서는 디바운스(최대 대기 포함) 뒤 한 번에 하나씩 돌고, 도는 동안 들어온 요청은 마지막 것만 남겨 끝나는 즉시
 *   이어 돌린다. 결과 처리에서 던진 예외도 실패로 알린다.
 * - 같은 경로(이미지 필터 상주 세션, direct 모드)의 결과가 엔진을 직접 돌린 결과와 바이트까지 같다.
 */
import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioImageFilterResidentWorkerSession } from "../../workspace/image-filter-worker-client";

import { applyStudioFilterGalleryStack } from "./studio-filter-gallery-engine";
import {
  STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS,
  STUDIO_FILTER_GALLERY_PREVIEW_MAX_PIXELS,
  STUDIO_FILTER_GALLERY_PREVIEW_MAX_WAIT_MS,
  createStudioFilterGalleryPreviewScheduler,
  planStudioFilterGalleryPreview,
  studioFilterGalleryPreviewFields,
  studioFilterGalleryPreviewStack,
  studioFilterGalleryPreviewStatus,
} from "./studio-filter-gallery-preview";
import { STUDIO_FILTER_GALLERY_WORK_BUDGET } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryStack } from "./studio-filter-gallery-types";

const EMPTY: StudioFilterGalleryStack = { version: 1, seed: 1, entries: [] };
const INVERT: StudioFilterGalleryStack = { version: 1, seed: 7, entries: [{ id: "color.value-invert", params: {} }] };

describe("미리보기 계획", () => {
  it("크기를 모르거나 0 이하이면 계산하지 않는다", () => {
    expect(planStudioFilterGalleryPreview({}, INVERT)).toEqual({ kind: "unsized" });
    expect(planStudioFilterGalleryPreview({ width: Number.NaN, height: 10 }, INVERT)).toEqual({ kind: "unsized" });
    expect(planStudioFilterGalleryPreview({ width: 0, height: 10 }, INVERT)).toEqual({ kind: "unsized" });
    expect(planStudioFilterGalleryPreview({ width: 10, height: -1 }, INVERT)).toEqual({ kind: "unsized" });
  });

  it("캔버스 이미지 노드처럼 반올림하고 최소 1px 로 둔다", () => {
    expect(planStudioFilterGalleryPreview({ width: 100.4, height: 0.4 }, INVERT)).toEqual({
      kind: "ready", width: 100, height: 1, stackSkipped: false,
    });
  });

  it("캔버스가 필터를 끄는 크기(16M 픽셀 초과)는 계산하지 않는다", () => {
    expect(planStudioFilterGalleryPreview({ width: 4096, height: 4096 }, INVERT).kind).toBe("ready");
    expect(planStudioFilterGalleryPreview({ width: 4097, height: 4096 }, INVERT)).toEqual({ kind: "too-large", width: 4097, height: 4096 });
  });

  it("상한이 캔버스 이미지 노드의 인터랙티브 상한과 같다", () => {
    const source = readFileSync(new URL("../../StudioKonvaImageNode.tsx", import.meta.url), "utf8");
    const match = /const IMAGE_FILTER_INTERACTIVE_MAX_PIXELS = (\d+) \* (\d+) \* (\d+);/u.exec(source);
    expect(match).not.toBeNull();
    expect(Number(match![1]) * Number(match![2]) * Number(match![3])).toBe(STUDIO_FILTER_GALLERY_PREVIEW_MAX_PIXELS);
  });

  it("갤러리 작업량 상한을 넘으면 스택이 빠진다고 표시한다", () => {
    const heavy: StudioFilterGalleryStack = {
      version: 1,
      seed: 1,
      entries: Array.from({ length: 8 }, () => ({ id: "artistic.palette-knife", params: {} })),
    };
    const plan = planStudioFilterGalleryPreview({ width: 1024, height: 1024 }, heavy);
    expect(plan.kind).toBe("ready");
    expect(plan.kind === "ready" && plan.stackSkipped).toBe(true);
    // 같은 스택도 작은 이미지에서는 적용된다.
    const small = planStudioFilterGalleryPreview({ width: 64, height: 64 }, heavy);
    expect(small.kind === "ready" && small.stackSkipped).toBe(false);
    expect(STUDIO_FILTER_GALLERY_WORK_BUDGET).toBeGreaterThan(0);
  });

  it("스택이 빠지면 미리보기는 늘 같은 빈 스택으로 계산한다(스택을 고쳐도 다시 계산하지 않는다)", () => {
    const heavy = (seed: number): StudioFilterGalleryStack => ({
      version: 1,
      seed,
      entries: Array.from({ length: 8 }, () => ({ id: "artistic.palette-knife", params: {} })),
    });
    const skipped = (stack: StudioFilterGalleryStack) =>
      studioFilterGalleryPreviewStack(planStudioFilterGalleryPreview({ width: 1024, height: 1024 }, stack), stack);
    const first = skipped(heavy(1));
    expect(first.entries).toEqual([]);
    expect(skipped(heavy(2))).toBe(first);
    expect(studioFilterGalleryPreviewFields({ brightness: 0.1 }, first)).toEqual({ brightness: 0.1, filterGallery: undefined });
    // 적용되는 스택은 그대로 쓴다.
    expect(studioFilterGalleryPreviewStack(planStudioFilterGalleryPreview({ width: 64, height: 64 }, INVERT), INVERT)).toBe(INVERT);
  });
});

describe("미리보기 상태 문구", () => {
  const READY = { kind: "ready", width: 40, height: 30, stackSkipped: false } as const;
  const base = { plan: READY, hasSrc: true, mask: "none", source: "ready", runError: null, busy: false, compare: false } as const;

  it("계산할 수 없거나 결과를 믿을 수 없는 상태는 경고로 보인다", () => {
    expect(studioFilterGalleryPreviewStatus({ ...base, plan: { kind: "unsized" } })).toEqual({
      caption: "이 대상은 미리볼 크기를 알 수 없어요. 캔버스 미리보기로 확인하세요.", tone: "warn", suggestCanvasPreview: true,
    });
    // 캔버스도 계산하지 않는 크기는 캔버스 미리보기로 보라고 하지 않는다.
    expect(studioFilterGalleryPreviewStatus({ ...base, plan: { kind: "too-large", width: 5000, height: 4000 } })).toEqual({
      caption: "이미지가 커서(5000×4000px) 캔버스처럼 필터를 계산하지 않아요.", tone: "warn", suggestCanvasPreview: false,
    });
    expect(studioFilterGalleryPreviewStatus({ ...base, hasSrc: false })).toMatchObject({ tone: "warn", suggestCanvasPreview: true });
    expect(studioFilterGalleryPreviewStatus({ ...base, mask: "error" })).toMatchObject({
      caption: "필터 마스크를 읽지 못했어요. 캔버스 미리보기로 확인하세요.", tone: "warn",
    });
    expect(studioFilterGalleryPreviewStatus({ ...base, source: "error", sourceError: "원본 오류" })).toEqual({
      caption: "원본 오류", tone: "warn", suggestCanvasPreview: true,
    });
    expect(studioFilterGalleryPreviewStatus({ ...base, runError: "계산 오류", busy: true })).toEqual({
      caption: "계산 오류", tone: "warn", suggestCanvasPreview: true,
    });
  });

  it("마스크·원본을 불러오는 중, 계산 중, 결과·원본 보기는 알리지 않는 안내다", () => {
    expect(studioFilterGalleryPreviewStatus({ ...base, mask: "loading" })).toEqual({
      caption: "필터 마스크를 불러오는 중…", tone: "info", suggestCanvasPreview: false,
    });
    expect(studioFilterGalleryPreviewStatus({ ...base, source: "loading" }).caption).toBe("원본을 불러오는 중…");
    expect(studioFilterGalleryPreviewStatus({ ...base, busy: true }).caption).toBe("계산 중… · 40×30px");
    expect(studioFilterGalleryPreviewStatus(base).caption).toBe("결과 · 40×30px");
    expect(studioFilterGalleryPreviewStatus({ ...base, compare: true }).caption).toBe("원본 · 40×30px");
    for (const input of [{ ...base, mask: "loading" as const }, { ...base, source: "loading" as const }, base, { ...base, busy: true }]) {
      expect(studioFilterGalleryPreviewStatus(input).tone).toBe("info");
    }
  });

  it("스택이 빠지면 계산 중이어도 그 사실을 경고로 보인다", () => {
    expect(studioFilterGalleryPreviewStatus({ ...base, plan: { ...READY, stackSkipped: true }, busy: true })).toEqual({
      caption: "작업량 상한을 넘어 효과 스택이 빠진 결과예요(캔버스와 같음) · 40×30px", tone: "warn", suggestCanvasPreview: false,
    });
  });
});

describe("미리보기 필드", () => {
  it("요소 필드 위에 초안 스택을 얹고, 빈 스택이면 갤러리 필드를 지운다", () => {
    const image = { brightness: 0.2, filterGallery: INVERT };
    expect(studioFilterGalleryPreviewFields(image, INVERT)).toEqual({ brightness: 0.2, filterGallery: INVERT });
    const cleared = studioFilterGalleryPreviewFields(image, EMPTY);
    expect(cleared.brightness).toBe(0.2);
    expect(cleared.filterGallery).toBeUndefined();
  });
});

describe("미리보기 실행 순서", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it("디바운스 동안 들어온 요청은 마지막 것 하나만 돈다", async () => {
    const run = vi.fn(async (request: number) => request * 10);
    const results: number[] = [];
    const busy: boolean[] = [];
    const scheduler = createStudioFilterGalleryPreviewScheduler<number, number>({
      run,
      onResult: (result) => results.push(result),
      onError: () => undefined,
      onBusyChange: (value) => busy.push(value),
    });
    scheduler.request(1);
    scheduler.request(2);
    scheduler.request(3);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toBe(3);
    expect(results).toEqual([30]);
    expect(busy).toEqual([true, false]);
    scheduler.dispose();
  });

  it("도는 동안 들어온 요청은 마지막 것만 남겨 끝나면 이어 돌리고, 중간 결과도 알린다", async () => {
    const gates = [deferred<number>(), deferred<number>()];
    let call = 0;
    const run = vi.fn((request: number) => {
      const gate = gates[call]!;
      call += 1;
      return gate.promise.then((value) => value + request);
    });
    const seen: Array<[number, boolean]> = [];
    const scheduler = createStudioFilterGalleryPreviewScheduler<number, number>({
      run,
      onResult: (result, _request, latest) => seen.push([result, latest]),
      onError: () => undefined,
    });
    scheduler.request(1);
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
    expect(run).toHaveBeenCalledTimes(1);
    // 첫 계산이 도는 동안 두 번 바뀐다 — 디바운스가 끝나도 겹쳐 돌지 않는다.
    scheduler.request(2);
    scheduler.request(3);
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS * 3);
    expect(run).toHaveBeenCalledTimes(1);
    gates[0]!.resolve(100);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]![0]).toBe(3);
    gates[1]!.resolve(200);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([[101, false], [203, true]]);
    scheduler.dispose();
  });

  it("실패는 알리고 취소는 조용히 넘기며, 정리하면 신호를 끊고 더 알리지 않는다", async () => {
    const errors: unknown[] = [];
    const signals: AbortSignal[] = [];
    let mode: "fail" | "abort" | "hang" = "fail";
    const hang = deferred<number>();
    const scheduler = createStudioFilterGalleryPreviewScheduler<number, number>({
      run: (_request, signal) => {
        signals.push(signal);
        if (mode === "fail") return Promise.reject(new Error("boom"));
        if (mode === "abort") return Promise.reject(Object.assign(new Error("stop"), { name: "AbortError" }));
        return hang.promise;
      },
      onResult: () => { throw new Error("정리 뒤 결과를 알렸다"); },
      onError: (error) => errors.push(error),
    });
    scheduler.request(1);
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
    expect(errors).toHaveLength(1);
    mode = "abort";
    scheduler.request(2);
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
    expect(errors).toHaveLength(1);
    mode = "hang";
    scheduler.request(3);
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
    scheduler.dispose();
    expect(signals.at(-1)!.aborted).toBe(true);
    hang.resolve(5);
    await vi.advanceTimersByTimeAsync(0);
    scheduler.request(4);
    await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
    expect(signals).toHaveLength(3);
  });
});

describe("미리보기 실행 순서 — 끌기와 결과 처리 실패", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("변경이 쉬지 않아도(끌기) 첫 변경 뒤 최대 대기 안에 시작하고, 도는 동안 들어온 요청은 끝나는 즉시 잇는다", async () => {
    const resolvers: Array<() => void> = [];
    const starts: number[] = [];
    let now = 0;
    const run = vi.fn((request: number) => {
      starts.push(now);
      return new Promise<number>((resolve) => resolvers.push(() => resolve(request)));
    });
    const results: number[] = [];
    const scheduler = createStudioFilterGalleryPreviewScheduler<number, number>({
      run,
      onResult: (result) => results.push(result),
      onError: () => undefined,
    });
    // 16ms 간격으로 2초 동안 끈다. 첫 계산은 300ms 걸린다.
    for (now = 0; now < 2000; now += 16) {
      scheduler.request(now);
      if (resolvers.length === 1 && now >= starts[0]! + 300) resolvers[0]!();
      await vi.advanceTimersByTimeAsync(16);
    }
    expect(starts[0]).toBeLessThanOrEqual(STUDIO_FILTER_GALLERY_PREVIEW_MAX_WAIT_MS);
    // 첫 계산이 끝나자 디바운스를 기다리지 않고 그때의 마지막 값으로 바로 이어 돈다.
    expect(run).toHaveBeenCalledTimes(2);
    expect(starts[1]! - starts[0]!).toBeLessThan(300 + 32);
    expect(results).toHaveLength(1);
    scheduler.dispose();
  });

  it("결과 처리(onResult)가 던지면 실패로 알리고 처리되지 않은 거부를 남기지 않는다", async () => {
    const errors: unknown[] = [];
    const busy: boolean[] = [];
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const scheduler = createStudioFilterGalleryPreviewScheduler<number, number>({
        run: async (request) => request,
        onResult: () => {
          throw new RangeError("Array buffer allocation failed");
        },
        onError: (error) => errors.push(error),
        onBusyChange: (value) => busy.push(value),
      });
      scheduler.request(1);
      await vi.advanceTimersByTimeAsync(STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS);
      // 처리되지 않은 거부는 실제 타이머 한 바퀴 뒤에야 보고된다.
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(RangeError);
      expect(busy).toEqual([true, false]);
      expect(unhandled).toEqual([]);
      scheduler.dispose();
    } finally {
      process.off("unhandledRejection", listener);
    }
  });
});

describe("미리보기 계산 경로", () => {
  it("이미지 필터 상주 세션(direct)의 결과가 엔진을 직접 돌린 결과와 같다", async () => {
    const width = 24;
    const height = 16;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < width * height; index += 1) {
      pixels[index * 4] = (index * 37) % 256;
      pixels[index * 4 + 1] = (index * 11) % 256;
      pixels[index * 4 + 2] = (index * 5) % 256;
      pixels[index * 4 + 3] = index % 7 === 0 ? 0 : 255;
    }
    const stack: StudioFilterGalleryStack = {
      version: 1,
      seed: 99,
      entries: [{ id: "color.value-invert", params: {} }, { id: "noise.add-noise", params: {} }],
    };
    const expected = { data: new Uint8ClampedArray(pixels), width, height };
    expect(applyStudioFilterGalleryStack(expected, stack)).toBe("applied");

    const session = createStudioImageFilterResidentWorkerSession({ executionMode: "direct" });
    try {
      const result = await session.run(
        { imageData: { data: pixels, width, height }, el: studioFilterGalleryPreviewFields({}, stack) },
        { sourceRevision: 1 },
      );
      expect(Buffer.from(result.imageData.data)).toEqual(Buffer.from(expected.data));
    } finally {
      session.dispose();
    }
  });
});
