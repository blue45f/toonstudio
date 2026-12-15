import { describe, expect, it } from "vitest";

import { CHARACTER_OUTPUT_ASPECTS, characterFrameRect, characterFramedExportSize, DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-sculpt-framing";
import {
  applyCharacterOutputAspect,
  CHARACTER_OUTPUT_PIXEL_LIMITS,
  characterOutputFrameRect,
  characterOutputFrameVisible,
  characterOutputLockRatio,
  characterOutputSizeIssue,
  characterOutputUsesWholeViewport,
  characterRatioFrameRect,
  clearCharacterOutputPixels,
  initialCharacterOutputPixels,
  matchCharacterOutputAspect,
  planCharacterOutputCapture,
  readCharacterViewportPixels,
  reshapeCharacterOutputPixels,
  resizeCharacterOutputPixels,
  setCharacterOutputPixels,
  validateCharacterOutputPixels,
} from "./character-output-size";
import { CHARACTER_PSD_MAX_EDGE, CHARACTER_PSD_MIN_WIDTH } from "./character-sculpt-psd-worker-protocol";
import { STUDIO_VRM_PNG_MAX_DIMENSION, STUDIO_VRM_PNG_MAX_PIXELS } from "../../vrm/studio-vrm-png-worker-protocol";

import type { CharacterOutputFraming } from "./character-sculpt-framing";

const framing = (patch: Partial<CharacterOutputFraming> = {}): CharacterOutputFraming => ({ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, ...patch });

describe("정확한 출력 크기 검사", () => {
  it("이미 있는 PNG·PSD 예산을 그대로 쓴다", () => {
    expect(CHARACTER_OUTPUT_PIXEL_LIMITS).toEqual({
      pngMaxEdge: STUDIO_VRM_PNG_MAX_DIMENSION,
      pngMaxPixels: STUDIO_VRM_PNG_MAX_PIXELS,
      psdMaxEdge: CHARACTER_PSD_MAX_EDGE,
      psdMinWidth: CHARACTER_PSD_MIN_WIDTH,
    });
  });

  it("정수가 아니거나 1px보다 작은 크기는 이유를 돌려준다", () => {
    for (const pixels of [{ width: 0, height: 10 }, { width: 10.5, height: 10 }, { width: Number.NaN, height: 10 }, { width: 10, height: -1 }]) {
      expect(validateCharacterOutputPixels(pixels, "png")).toEqual({ code: "not-whole-pixels" });
      expect(validateCharacterOutputPixels(pixels, "psd")).toEqual({ code: "not-whole-pixels" });
    }
  });

  it("PNG는 한 변 4096px · 전체 16,777,216픽셀까지 받는다", () => {
    expect(validateCharacterOutputPixels({ width: 1920, height: 1080 }, "png")).toBeNull();
    // 4096×4096은 전체 픽셀 한도와 정확히 같아서 통과한다.
    expect(validateCharacterOutputPixels({ width: 4096, height: 4096 }, "png")).toBeNull();
    expect(validateCharacterOutputPixels({ width: 4097, height: 100 }, "png")).toEqual({ code: "png-edge", limit: 4096 });
    expect(validateCharacterOutputPixels({ width: 100, height: 5000 }, "png")).toEqual({ code: "png-edge", limit: 4096 });
  });

  it("PSD 한도를 넘으면 몰래 줄이지 않고 이유(긴 변 2048px)를 돌려준다", () => {
    expect(validateCharacterOutputPixels({ width: 2048, height: 1152 }, "psd")).toBeNull();
    expect(validateCharacterOutputPixels({ width: 4096, height: 4096 }, "psd")).toEqual({ code: "psd-edge", limit: 2048 });
    expect(validateCharacterOutputPixels({ width: 1000, height: 2049 }, "psd")).toEqual({ code: "psd-edge", limit: 2048 });
    expect(validateCharacterOutputPixels({ width: 2, height: 100 }, "psd")).toEqual({ code: "psd-min-width", limit: 3 });
  });

  it("긴 변 기준 모드(픽셀 없음)는 형식과 상관없이 문제가 없다", () => {
    expect(characterOutputSizeIssue(framing(), "png")).toBeNull();
    expect(characterOutputSizeIssue(framing(), "psd")).toBeNull();
    const exact = framing({ pixels: { width: 3000, height: 2000 } });
    expect(characterOutputSizeIssue(exact, "png")).toBeNull();
    expect(characterOutputSizeIssue(exact, "psd")).toEqual({ code: "psd-edge", limit: 2048 });
  });
});

describe("가로세로 비율 잠금", () => {
  it("잠그면 다른 쪽이 비율을 따라가고, 풀면 그대로 남는다", () => {
    const current = { width: 1920, height: 1080 };
    expect(resizeCharacterOutputPixels(current, { axis: "width", value: 1000 }, 16 / 9)).toEqual({ width: 1000, height: 563 });
    expect(resizeCharacterOutputPixels(current, { axis: "height", value: 720 }, 16 / 9)).toEqual({ width: 1280, height: 720 });
    expect(resizeCharacterOutputPixels(current, { axis: "width", value: 1000 }, null)).toEqual({ width: 1000, height: 1080 });
    expect(resizeCharacterOutputPixels(current, { axis: "height", value: 500 }, null)).toEqual({ width: 1920, height: 500 });
  });

  it("입력값은 1px 이상의 정수로 맞춘다", () => {
    const current = { width: 100, height: 100 };
    expect(resizeCharacterOutputPixels(current, { axis: "width", value: 12.4 }, null)).toEqual({ width: 12, height: 100 });
    expect(resizeCharacterOutputPixels(current, { axis: "width", value: 0 }, null)).toEqual({ width: 1, height: 100 });
    expect(resizeCharacterOutputPixels(current, { axis: "height", value: Number.NaN }, 1)).toEqual({ width: 1, height: 1 });
    expect(resizeCharacterOutputPixels(current, { axis: "width", value: 50 }, Number.NaN)).toEqual({ width: 50, height: 100 });
  });

  it("저장한 비율로 지금 크기를 만들 수 있으면 그 비율을 계속 써서 반올림 오차가 쌓이지 않는다", () => {
    const ratio = 16 / 9;
    const small = resizeCharacterOutputPixels({ width: 1600, height: 900 }, { axis: "width", value: 3 }, ratio);
    expect(small).toEqual({ width: 3, height: 2 });
    const kept = characterOutputLockRatio(small, ratio);
    expect(kept).toBe(ratio);
    expect(resizeCharacterOutputPixels(small, { axis: "width", value: 1600 }, kept)).toEqual({ width: 1600, height: 900 });
    // 지금 크기의 비율(3:2)을 새로 쓰면 원래 비율로 돌아오지 못한다.
    expect(resizeCharacterOutputPixels(small, { axis: "width", value: 1600 }, 3 / 2)).toEqual({ width: 1600, height: 1067 });
  });

  it("다른 곳에서 크기가 바뀌었으면 지금 크기의 비율로 다시 잠근다", () => {
    expect(characterOutputLockRatio({ width: 1000, height: 563 }, 16 / 9)).toBe(16 / 9);
    expect(characterOutputLockRatio({ width: 1080, height: 1920 }, 16 / 9)).toBe(1080 / 1920);
    expect(characterOutputLockRatio({ width: 300, height: 200 }, null)).toBe(1.5);
    for (const stored of [Number.NaN, 0, -1]) expect(characterOutputLockRatio({ width: 300, height: 200 }, stored)).toBe(1.5);
  });
});

describe("비율 프리셋과 정확한 픽셀", () => {
  it("크기가 맞는 프리셋을 0.5% 안에서 찾는다", () => {
    expect(matchCharacterOutputAspect({ width: 1024, height: 1024 })).toBe("square");
    expect(matchCharacterOutputAspect({ width: 768, height: 1024 })).toBe("portrait");
    expect(matchCharacterOutputAspect({ width: 576, height: 1024 })).toBe("webtoon");
    expect(matchCharacterOutputAspect({ width: 1024, height: 768 })).toBe("landscape");
    expect(matchCharacterOutputAspect({ width: 1366, height: 768 })).toBe("cinema");
    expect(matchCharacterOutputAspect({ width: 1000, height: 563 })).toBe("cinema");
    expect(matchCharacterOutputAspect({ width: 1000, height: 566 })).toBeNull();
    expect(matchCharacterOutputAspect({ width: 1000, height: 700 })).toBeNull();
    expect(matchCharacterOutputAspect({ width: 0, height: 700 })).toBeNull();
  });

  it("픽셀을 정하면 맞는 프리셋으로 비율 선택도 맞추고, 지우면 긴 변 기준으로 돌아간다", () => {
    const tall = setCharacterOutputPixels(framing(), { width: 1080, height: 1920 });
    expect(tall).toMatchObject({ aspect: "webtoon", pixels: { width: 1080, height: 1920 } });
    const odd = setCharacterOutputPixels(framing({ aspect: "square" }), { width: 1000, height: 700 });
    expect(odd).toMatchObject({ aspect: "square", pixels: { width: 1000, height: 700 } });
    const cleared = clearCharacterOutputPixels(framing({ aspect: "viewport", pixels: { width: 2048, height: 2048 } }));
    expect(cleared).toEqual({ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, aspect: "square" });
    expect("pixels" in cleared).toBe(false);
    const plain = framing({ aspect: "cinema" });
    expect(clearCharacterOutputPixels(plain)).toBe(plain);
  });

  it("비율을 바꾸면 긴 변을 지키며 크기를 다시 맞춘다", () => {
    expect(reshapeCharacterOutputPixels({ width: 2048, height: 1152 }, 1)).toEqual({ width: 2048, height: 2048 });
    expect(reshapeCharacterOutputPixels({ width: 2048, height: 1152 }, 9 / 16)).toEqual({ width: 1152, height: 2048 });
    expect(reshapeCharacterOutputPixels({ width: 1152, height: 2048 }, 3 / 4)).toEqual({ width: 1536, height: 2048 });
    const current = { width: 10, height: 20 };
    expect(reshapeCharacterOutputPixels(current, Number.NaN)).toBe(current);

    const exact = framing({ pixels: { width: 1920, height: 1080 } });
    expect(applyCharacterOutputAspect(exact, "portrait", null)).toMatchObject({ aspect: "portrait", pixels: { width: 1440, height: 1920 } });
    expect(applyCharacterOutputAspect(exact, "viewport", 2)).toMatchObject({ aspect: "viewport", pixels: { width: 1920, height: 960 } });
    expect(applyCharacterOutputAspect(exact, "viewport", null).pixels).toEqual({ width: 1920, height: 1080 });
    // 긴 변 기준이면 비율 선택만 바뀐다(기존 동작).
    expect(applyCharacterOutputAspect(framing(), "cinema", 2)).toEqual({ ...DEFAULT_CHARACTER_OUTPUT_FRAMING, aspect: "cinema" });
  });

  it("정확한 픽셀 모드의 처음 크기는 지금 긴 변 기준으로 저장될 크기다", () => {
    expect(initialCharacterOutputPixels(framing({ aspect: "cinema" }), 2048, null)).toEqual({ width: 2048, height: 1152 });
    expect(initialCharacterOutputPixels(framing(), 1024, { width: 300, height: 150 })).toEqual({ width: 1024, height: 512 });
    expect(initialCharacterOutputPixels(framing(), 1024, null)).toEqual({ width: 1024, height: 1024 });
    expect(initialCharacterOutputPixels(framing({ aspect: "portrait", pixels: { width: 5, height: 5 } }), 1024, null))
      .toEqual({ width: 768, height: 1024 });
  });
});

describe("캡처 계획", () => {
  it("긴 변 기준은 기존 계산과 같다", () => {
    const display = { width: 300, height: 150 };
    for (const entry of CHARACTER_OUTPUT_ASPECTS) {
      const plan = planCharacterOutputCapture({ display, framing: framing({ aspect: entry.id }), edge: 1024 });
      expect(plan.exact).toBe(false);
      expect(plan.size).toEqual(characterFramedExportSize(display.width, display.height, 1024, entry.id));
      expect(plan.rect).toEqual(entry.id === "viewport" ? null : characterFrameRect(display.width, display.height, entry.id));
    }
    expect(planCharacterOutputCapture({ display, framing: framing({ aspect: "portrait" }), edge: 1024 }).size).toEqual({ width: 768, height: 1024 });
  });

  it("정확한 픽셀은 그 크기 그대로 저장하고 화면에서는 같은 비율의 가운데를 잘라 낸다", () => {
    const plan = planCharacterOutputCapture({
      display: { width: 1600, height: 900 }, framing: framing({ pixels: { width: 1000, height: 1000 } }), edge: 2048,
    });
    expect(plan.exact).toBe(true);
    expect(plan.size).toEqual({ width: 1000, height: 1000 });
    expect(plan.rect).toEqual({ x: (1 - 0.5625) / 2, y: 0, width: 0.5625, height: 1 });
  });

  it("정수가 아닌 픽셀 값은 화면 프레임처럼 없는 것으로 보고 긴 변 기준으로 계산한다", () => {
    const broken = framing({ aspect: "cinema", pixels: { width: 0, height: 0 } });
    const plan = planCharacterOutputCapture({ display: { width: 1600, height: 900 }, framing: broken, edge: 1024 });
    expect(plan.exact).toBe(false);
    expect(plan.size).toEqual({ width: 1024, height: 576 });
    expect(characterOutputSizeIssue(broken, "png")).toEqual({ code: "not-whole-pixels" });
  });

  it("화면 전체를 쓰는지와 출력 프레임 표시를 정확한 픽셀까지 반영한다", () => {
    expect(characterOutputUsesWholeViewport(framing())).toBe(true);
    expect(characterOutputUsesWholeViewport(framing({ pixels: { width: 800, height: 600 } }))).toBe(false);
    expect(characterOutputUsesWholeViewport(framing({ pixels: { width: 0, height: 1 } }))).toBe(true);
    expect(characterOutputUsesWholeViewport(framing({ aspect: "cinema" }))).toBe(false);
    expect(characterOutputFrameVisible(framing())).toBe(false);
    expect(characterOutputFrameVisible(framing({ pixels: { width: 800, height: 600 } }))).toBe(true);
    expect(characterOutputFrameVisible(framing({ aspect: "square" }))).toBe(true);
  });

  it("출력 프레임은 프리셋이면 기존 구도 가이드와 같고, 정확한 픽셀이면 그 비율이다", () => {
    for (const entry of CHARACTER_OUTPUT_ASPECTS) {
      expect(characterOutputFrameRect(800, 600, framing({ aspect: entry.id }))).toEqual(characterFrameRect(800, 600, entry.id));
    }
    expect(characterOutputFrameRect(1000, 1000, framing({ pixels: { width: 1000, height: 500 } })))
      .toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 });
    expect(() => characterRatioFrameRect(0, 100, 1)).toThrow(RangeError);
    expect(() => characterRatioFrameRect(100, 100, 0)).toThrow(RangeError);
    expect(characterRatioFrameRect(100, 100, null)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it("캔버스가 아니면 뷰포트 크기를 읽지 않는다", () => {
    expect(readCharacterViewportPixels(null)).toBeNull();
    expect(readCharacterViewportPixels({ width: 100, height: 100 })).toBeNull();
  });
});
