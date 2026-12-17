import { describe, expect, it } from "vitest";

import { STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK } from "./studio-layer-quick-action-kernels";
import {
  isStudioQuickActionAbortError,
  runStudioLayerQuickAction,
  StudioQuickActionError,
  type StudioQuickActionPhase,
  type StudioQuickActionRaster,
  type StudioQuickActionRunnerDeps,
} from "./studio-layer-quick-action-runner";

import type { StudioForegroundConfidenceMask } from "../workspace/bg-remove";

// 실행기 계약: 디코드 → (배경 2종만 모델) → 커널 → 인코드를 잇고, 실제로 바뀐 것이 없으면 인코드하지 않으며,
// 실패는 코드가 붙은 오류로, 중단은 AbortError로 끝낸다. DOM·모델은 전부 가짜로 주입한다.

function raster(width: number, height: number, pixel: (x: number, y: number) => readonly number[]): StudioQuickActionRaster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r = 0, g = 0, b = 0, a = 255] = pixel(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function leftSubjectMask(): StudioForegroundConfidenceMask {
  const confidence = new Float32Array(4 * 4);
  for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) confidence[y * 4 + x] = x < 2 ? 1 : 0;
  return { width: 4, height: 4, confidence };
}

function uniformMask(value: number): StudioForegroundConfidenceMask {
  return { width: 4, height: 4, confidence: new Float32Array(16).fill(value) };
}

interface FakeLog {
  decoded: string[];
  segmented: string[];
  encoded: StudioQuickActionRaster[];
  yields: number;
  phases: StudioQuickActionPhase[];
}

function fakeDeps(
  sources: Record<string, StudioQuickActionRaster>,
  overrides: Partial<StudioQuickActionRunnerDeps> & { mask?: StudioForegroundConfidenceMask } = {},
): { deps: StudioQuickActionRunnerDeps; log: FakeLog } {
  const log: FakeLog = { decoded: [], segmented: [], encoded: [], yields: 0, phases: [] };
  const deps: StudioQuickActionRunnerDeps = {
    decode: async (src) => {
      log.decoded.push(src);
      const found = sources[src];
      if (!found) throw new Error(`없는 원본: ${src}`);
      return { width: found.width, height: found.height, data: found.data.slice() };
    },
    segment: async (src) => {
      log.segmented.push(src);
      return overrides.mask ?? leftSubjectMask();
    },
    encode: async (value) => {
      log.encoded.push({ width: value.width, height: value.height, data: value.data.slice() });
      return `encoded:${log.encoded.length}`;
    },
    yieldToUi: async () => {
      log.yields += 1;
    },
    ...overrides,
  };
  return { deps, log };
}

function run(
  actionId: Parameters<typeof runStudioLayerQuickAction>[0]["actionId"],
  deps: StudioQuickActionRunnerDeps,
  log: FakeLog,
  extra: { existingMaskSrc?: string | null; signal?: AbortSignal } = {},
) {
  return runStudioLayerQuickAction(
    {
      actionId,
      src: "layer",
      existingMaskSrc: extra.existingMaskSrc ?? null,
      signal: extra.signal ?? new AbortController().signal,
      onPhase: (phase) => log.phases.push(phase),
    },
    deps,
  );
}

const gray = raster(2, 1, () => [128, 128, 128, 255]);

describe("픽셀 동작 실행", () => {
  it("밝게는 레이어 픽셀을 바꾼 PNG를 돌려주고 모델은 부르지 않는다", async () => {
    const { deps, log } = fakeDeps({ layer: gray });
    const outcome = await run("lighten", deps, log);
    expect(outcome).toEqual({ kind: "pixels", src: "encoded:1", changedPixels: 2, visiblePixels: 2 });
    expect([...log.encoded[0]!.data]).toEqual([147, 147, 147, 255, 147, 147, 147, 255]);
    expect(log.segmented).toEqual([]);
    expect(log.phases).toEqual(["reading", "processing", "encoding"]);
  });

  it("보이는 픽셀이 없으면 인코드·모델 없이 바뀌지 않음으로 끝낸다", async () => {
    for (const id of ["lighten", "remove_background", "blur_background"] as const) {
      const { deps, log } = fakeDeps({ layer: raster(2, 2, () => [10, 20, 30, 0]) });
      await expect(run(id, deps, log)).resolves.toEqual({ kind: "unchanged", reason: "no-visible-pixels" });
      expect(log.encoded, id).toEqual([]);
      expect(log.segmented, id).toEqual([]);
    }
  });

  it("결과가 원본과 같으면 인코드하지 않는다", async () => {
    const { deps, log } = fakeDeps({ layer: raster(2, 1, (x) => (x === 0 ? [0, 0, 0] : [255, 255, 255])) });
    await expect(run("darken", deps, log)).resolves.toEqual({ kind: "unchanged", reason: "no-pixel-change" });
    expect(log.encoded).toEqual([]);
  });

  it("큰 레이어는 구간마다 양보하고 전체 결과는 한 번에 계산한 것과 같다", async () => {
    const width = 1000;
    const height = Math.ceil((STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK * 2 + 10) / width);
    const { deps, log } = fakeDeps({ layer: raster(width, height, () => [128, 128, 128, 255]) });
    const outcome = await run("lighten", deps, log);
    expect(outcome.kind).toBe("pixels");
    if (outcome.kind === "pixels") expect(outcome.changedPixels).toBe(width * height);
    expect(log.yields).toBeGreaterThanOrEqual(3);
    expect(log.encoded[0]!.data.every((value, index) => (index % 4 === 3 ? value === 255 : value === 147))).toBe(true);
  });
});

describe("배경 동작 실행", () => {
  const scene = raster(4, 2, (x) => (x < 2 ? [255, 0, 0] : [0, 0, 255]));

  it("배경 제거는 레이어 픽셀 대신 흰 RGB + 알파 마스크를 돌려준다", async () => {
    const { deps, log } = fakeDeps({ layer: scene });
    const outcome = await run("remove_background", deps, log);
    expect(outcome).toEqual({ kind: "mask", maskSrc: "encoded:1", hiddenPixels: 4, visiblePixels: 8, combinedWithExistingMask: false });
    const mask = log.encoded[0]!;
    expect([mask.width, mask.height]).toEqual([4, 2]);
    expect([...mask.data.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    expect([...mask.data.slice(12, 16)]).toEqual([255, 255, 255, 0]);
    expect(log.segmented).toEqual(["layer"]);
    expect(log.phases).toEqual(["reading", "model", "processing", "encoding"]);
  });

  it("켜진 기존 마스크가 있으면 곱해서 이미 숨긴 부분을 유지한다", async () => {
    const existing = raster(4, 2, (x) => [255, 255, 255, x === 0 ? 0 : 255]);
    const { deps, log } = fakeDeps({ layer: scene, existing });
    const outcome = await run("remove_background", deps, log, { existingMaskSrc: "existing" });
    expect(outcome).toMatchObject({ kind: "mask", combinedWithExistingMask: true });
    expect(log.decoded).toEqual(["layer", "existing"]);
    expect(log.encoded[0]!.data[3]).toBe(0);
    expect(log.encoded[0]!.data[7]).toBe(255);
  });

  it("기존 마스크 크기가 레이어와 다르면 아무것도 만들지 않고 오류 코드를 낸다", async () => {
    const { deps, log } = fakeDeps({ layer: scene, existing: raster(2, 2, () => [255, 255, 255, 255]) });
    await expect(run("remove_background", deps, log, { existingMaskSrc: "existing" })).rejects.toMatchObject({
      code: "mask-size-mismatch",
    });
    expect(log.encoded).toEqual([]);
  });

  it("피사체가 없거나 전부 피사체면 바꾸지 않는다", async () => {
    const none = fakeDeps({ layer: scene }, { mask: uniformMask(0) });
    await expect(run("blur_background", none.deps, none.log)).resolves.toEqual({ kind: "unchanged", reason: "no-subject" });
    const all = fakeDeps({ layer: scene }, { mask: uniformMask(1) });
    await expect(run("remove_background", all.deps, all.log)).resolves.toEqual({ kind: "unchanged", reason: "no-background" });
    expect([...none.log.encoded, ...all.log.encoded]).toEqual([]);
  });

  it("배경 흐림은 피사체 픽셀과 알파를 지키고 배경만 바꾼다", async () => {
    const wide = raster(40, 8, (x) => (x < 20 ? [255, 0, 0] : x % 2 === 0 ? [0, 0, 255] : [255, 255, 0]));
    const { deps, log } = fakeDeps({ layer: wide });
    const outcome = await run("blur_background", deps, log);
    expect(outcome.kind).toBe("pixels");
    const out = log.encoded[0]!.data;
    expect([...out.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    const right = (39 * 1 + 0) * 4;
    expect([...out.slice(right, right + 4)]).not.toEqual([255, 255, 0, 255]);
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(255);
  });
});

describe("실패와 중단", () => {
  it("의존성 실패를 단계별 오류 코드로 감싸고 원인을 남긴다", async () => {
    const cause = new Error("디코더 실패");
    const decodeFail = fakeDeps({}, { decode: async () => Promise.reject(cause) });
    const error = await run("lighten", decodeFail.deps, decodeFail.log).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(StudioQuickActionError);
    expect(error).toMatchObject({ code: "decode-failed", cause });

    const segmentFail = fakeDeps({ layer: gray }, { segment: async () => Promise.reject(new Error("모델 실패")) });
    await expect(run("blur_background", segmentFail.deps, segmentFail.log)).rejects.toMatchObject({ code: "segment-failed" });

    const encodeFail = fakeDeps({ layer: gray }, { encode: async () => Promise.reject(new Error("인코드 실패")) });
    await expect(run("lighten", encodeFail.deps, encodeFail.log)).rejects.toMatchObject({ code: "encode-failed" });
  });

  it("디코더가 낸 코드 오류(too-large)와 잘못된 버퍼는 그대로 또는 decode-failed로 알린다", async () => {
    const tooLarge = fakeDeps({}, { decode: async () => Promise.reject(new StudioQuickActionError("too-large")) });
    await expect(run("lighten", tooLarge.deps, tooLarge.log)).rejects.toMatchObject({ code: "too-large" });

    const broken = fakeDeps({}, { decode: async () => ({ width: 2, height: 2, data: new Uint8ClampedArray(4) }) });
    await expect(run("lighten", broken.deps, broken.log)).rejects.toMatchObject({ code: "decode-failed" });

    const badMask = fakeDeps({ layer: gray }, { mask: { width: 4, height: 4, confidence: new Float32Array(3) } });
    await expect(run("remove_background", badMask.deps, badMask.log)).rejects.toMatchObject({ code: "segment-failed" });
  });

  it("시작 전에 중단되면 아무것도 읽지 않는다", async () => {
    const controller = new AbortController();
    controller.abort();
    const { deps, log } = fakeDeps({ layer: gray });
    const error = await run("lighten", deps, log, { signal: controller.signal }).catch((value: unknown) => value);
    expect(isStudioQuickActionAbortError(error)).toBe(true);
    expect(log.decoded).toEqual([]);
  });

  it("처리 중 중단되면 인코드하지 않고 AbortError로 끝난다", async () => {
    const controller = new AbortController();
    const { deps, log } = fakeDeps(
      { layer: raster(40, 8, (x) => (x < 20 ? [255, 0, 0] : [0, 0, 255])) },
      { yieldToUi: async () => controller.abort() },
    );
    const error = await run("blur_background", deps, log, { signal: controller.signal }).catch((value: unknown) => value);
    expect(isStudioQuickActionAbortError(error)).toBe(true);
    expect(log.encoded).toEqual([]);
  });

  it("중단 신호로 모델이 거절되면 segment-failed가 아니라 AbortError다", async () => {
    const controller = new AbortController();
    const { deps, log } = fakeDeps(
      { layer: gray },
      {
        segment: async () => {
          controller.abort();
          throw new Error("세션이 닫혔어요");
        },
      },
    );
    const error = await run("remove_background", deps, log, { signal: controller.signal }).catch((value: unknown) => value);
    expect(isStudioQuickActionAbortError(error)).toBe(true);
  });
});
