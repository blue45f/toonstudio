import { describe, expect, it } from "vitest";

import {
  blendQuickActionRange,
  buildBackgroundBlurField,
  classifySubjectCoverage,
  composeBackgroundBlurRange,
  countVisiblePixels,
  formatQuickActionPercent,
  isStudioLayerQuickActionBackgroundId,
  measureSubjectCoverage,
  prepareQuickActionPixels,
  sampleSubjectMatte,
  STUDIO_LAYER_QUICK_ACTION_CATEGORIES,
  STUDIO_LAYER_QUICK_ACTION_IDS,
  STUDIO_LAYER_QUICK_ACTION_STRENGTH,
  type StudioLayerQuickActionPixelId,
  writeSubjectMaskRange,
} from "./studio-layer-quick-action-kernels";
import { PHOTOSHOP_QUICK_ACTION_CATEGORIES } from "./studio-photoshop-quick-actions";

import type { StudioForegroundConfidenceMask } from "../studio-bg-remove";
import type { StudioImageDataLike } from "../studio-filters";

// 퀵 액션 픽셀 커널의 계약: 기존 퀵 액션 정의 13종과 같은 동작·강도를 쓰고, 투명 픽셀은 바이트까지 그대로 두며,
// 배경 흐림은 알파를 보존하고 투명 픽셀 색을 번지게 하지 않는다. 마스크는 흰 RGB + 알파 값 규약을 따른다.

function image(width: number, height: number, pixel: (x: number, y: number) => readonly number[]): StudioImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r = 0, g = 0, b = 0, a = 255] = pixel(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { width, height, data };
}

function mask(width: number, height: number, confidence: (x: number, y: number) => number): StudioForegroundConfidenceMask {
  const values = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) values[y * width + x] = confidence(x, y);
  }
  return { width, height, confidence: values };
}

function applyPixelAction(id: StudioLayerQuickActionPixelId, source: StudioImageDataLike): { out: Uint8ClampedArray; changed: number } {
  const out = new Uint8ClampedArray(source.data);
  const plan = prepareQuickActionPixels(id, { ...source, data: out });
  const pixels = source.width * source.height;
  const { changed } = blendQuickActionRange(out, plan, STUDIO_LAYER_QUICK_ACTION_STRENGTH[id], 0, pixels, 0);
  return { out, changed };
}

const PIXEL_IDS = STUDIO_LAYER_QUICK_ACTION_IDS.filter(
  (id): id is StudioLayerQuickActionPixelId => !isStudioLayerQuickActionBackgroundId(id),
);

describe("퀵 액션 목록과 강도", () => {
  it("기존 퀵 액션 정의 13종과 같은 순서·분류를 쓴다", () => {
    const legacy = PHOTOSHOP_QUICK_ACTION_CATEGORIES.map((category) => ({
      id: category.id,
      actions: category.actions.map((action) => action.id),
    }));
    expect(STUDIO_LAYER_QUICK_ACTION_CATEGORIES.map((category) => ({ id: category.id, actions: [...category.actions] }))).toEqual(legacy);
    expect([...STUDIO_LAYER_QUICK_ACTION_IDS]).toEqual(legacy.flatMap((category) => category.actions));
  });

  it("픽셀 동작의 섞기 강도는 정의의 defaultOpacity와 같다", () => {
    for (const category of PHOTOSHOP_QUICK_ACTION_CATEGORIES) {
      for (const action of category.actions) {
        if (isStudioLayerQuickActionBackgroundId(action.id)) continue;
        expect(STUDIO_LAYER_QUICK_ACTION_STRENGTH[action.id], action.id).toBe((action.defaultOpacity ?? 100) / 100);
      }
    }
    expect(PIXEL_IDS).toHaveLength(11);
  });
});

describe("픽셀 동작", () => {
  const colorful = () =>
    image(8, 8, (x, y) => [40 + x * 20, 60 + y * 15, 200 - x * 10, x === 0 && y === 0 ? 0 : 255]);

  it("11종 모두 보이는 픽셀을 실제로 바꾸고, 알파와 투명 픽셀 바이트는 그대로 둔다", () => {
    for (const id of PIXEL_IDS) {
      const source = colorful();
      source.data[0] = 9;
      source.data[1] = 8;
      source.data[2] = 7;
      const { out, changed } = applyPixelAction(id, source);
      expect(changed, id).toBeGreaterThan(0);
      expect([...out.slice(0, 4)], `${id} 투명 픽셀`).toEqual([9, 8, 7, 0]);
      for (let i = 3; i < out.length; i += 4) expect(out[i], `${id} 알파`).toBe(source.data[i]);
    }
  });

  it("밝게는 레벨 감마 1.6 결과를 50%만 섞는다", () => {
    const { out, changed } = applyPixelAction("lighten", image(2, 1, () => [128, 128, 128, 255]));
    expect([...out]).toEqual([147, 147, 147, 255, 147, 147, 147, 255]);
    expect(changed).toBe(2);
  });

  it("premultiplied 저장값이 그대로인 거의 투명한 픽셀은 바뀐 픽셀로 세지 않는다", () => {
    const { out, changed } = applyPixelAction("lighten", image(2, 1, (x) => [128, 128, 128, x === 0 ? 255 : 1]));
    expect([...out]).toEqual([147, 147, 147, 255, 147, 147, 147, 1]);
    expect(changed).toBe(1);
  });

  it("어둡게는 중간 회색을 낮추고 순흑·순백은 그대로 둔다", () => {
    const { out } = applyPixelAction("darken", image(3, 1, (x) => (x === 0 ? [0, 0, 0] : x === 1 ? [128, 128, 128] : [255, 255, 255])));
    expect([...out.slice(0, 4)]).toEqual([0, 0, 0, 255]);
    expect(out[4]).toBeGreaterThanOrEqual(105);
    expect(out[4]).toBeLessThanOrEqual(107);
    expect([...out.slice(8, 12)]).toEqual([255, 255, 255, 255]);
  });

  it("바뀌는 픽셀이 없으면 0을 센다", () => {
    const { changed } = applyPixelAction("lighten", image(2, 1, (x) => (x === 0 ? [0, 0, 0] : [255, 255, 255])));
    expect(changed).toBe(0);
  });

  it("자동 대비는 투명 픽셀을 통계에서 빼고 보이는 픽셀의 폭을 넓힌다", () => {
    const source = image(16, 2, (x, y) => (y === 0 ? [0, 0, 0, 0] : [60 + x * 8, 60 + x * 8, 60 + x * 8, 255]));
    const { out } = applyPixelAction("auto_contrast", source);
    const visible: number[] = [];
    for (let x = 0; x < 16; x += 1) visible.push(out[(16 + x) * 4]!);
    expect(Math.min(...visible)).toBeLessThanOrEqual(5);
    expect(Math.max(...visible)).toBeGreaterThanOrEqual(250);
    expect([...out.slice(0, 4)]).toEqual([0, 0, 0, 0]);
  });

  it("세피아는 W3C sepia 행렬을 50%만 섞는다", () => {
    const { out } = applyPixelAction("sepia", image(1, 1, () => [100, 100, 100, 255]));
    expect(out[0]).toBeGreaterThanOrEqual(117);
    expect(out[0]).toBeLessThanOrEqual(118);
    expect(out[1]).toBeGreaterThanOrEqual(110);
    expect(out[1]).toBeLessThanOrEqual(111);
    expect(out[2]).toBeGreaterThanOrEqual(96);
    expect(out[2]).toBeLessThanOrEqual(97);
  });

  it("따뜻한 색감은 빨강을, 차가운 색감은 파랑을 상대적으로 올린다", () => {
    const warm = applyPixelAction("warm_filter", image(1, 1, () => [128, 128, 128, 255])).out;
    const cool = applyPixelAction("cool_filter", image(1, 1, () => [128, 128, 128, 255])).out;
    expect(warm[0]!).toBeGreaterThan(warm[2]!);
    expect(cool[2]!).toBeGreaterThan(cool[0]!);
  });

  it("비네트는 가장자리를 가운데보다 더 어둡게 한다", () => {
    const { out } = applyPixelAction("vignette", image(21, 21, () => [200, 200, 200, 255]));
    const center = out[(10 * 21 + 10) * 4]!;
    const corner = out[0]!;
    expect(corner).toBeLessThan(center);
  });

  it("필름 그레인은 결정적이다", () => {
    const first = applyPixelAction("film_grain", image(6, 6, () => [128, 128, 128, 255])).out;
    const second = applyPixelAction("film_grain", image(6, 6, () => [128, 128, 128, 255])).out;
    expect([...first]).toEqual([...second]);
  });

  it("나눠서 섞어도 한 번에 섞은 결과와 같다", () => {
    const whole = applyPixelAction("auto_color", colorful()).out;
    const source = colorful();
    const out = new Uint8ClampedArray(source.data);
    const plan = prepareQuickActionPixels("auto_color", { ...source, data: out });
    let cursor = 0;
    let changed = 0;
    for (let start = 0; start < 64; start += 10) {
      const step = blendQuickActionRange(out, plan, 1, start, Math.min(64, start + 10), cursor);
      cursor = step.compactNext;
      changed += step.changed;
    }
    expect([...out]).toEqual([...whole]);
    expect(changed).toBeGreaterThan(0);
  });
});

describe("보이는 픽셀·백분율", () => {
  it("알파가 0보다 큰 픽셀만 센다", () => {
    expect(countVisiblePixels(image(3, 1, (x) => [0, 0, 0, x === 1 ? 0 : 1]).data)).toBe(2);
  });

  it("백분율을 한 자리까지 쓰고 0.1% 미만은 따로 표시한다", () => {
    expect(formatQuickActionPercent(1, 2000)).toBe("<0.1");
    expect(formatQuickActionPercent(1234, 10000)).toBe("12.3");
    expect(formatQuickActionPercent(10000, 10000)).toBe("100");
    expect(formatQuickActionPercent(0, 0)).toBe("0");
  });
});

describe("피사체 매트", () => {
  const halves = mask(2, 2, (x) => (x === 0 ? 1 : 0));

  it("신뢰도를 쌍선형으로 늘리고 가장자리를 부드럽게 정리한다", () => {
    expect(sampleSubjectMatte(halves, 0, 0, 8, 8)).toBe(1);
    expect(sampleSubjectMatte(halves, 7, 7, 8, 8)).toBe(0);
    const middle = sampleSubjectMatte(halves, 4, 4, 8, 8);
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(0.5);
  });

  it("보이는 영역 기준 피사체 비율을 재고 극단을 분류한다", () => {
    const source = image(4, 4, (x) => [10, 10, 10, x < 2 ? 255 : 255]);
    expect(measureSubjectCoverage(halves, source).coverage).toBe(0.5);
    expect(measureSubjectCoverage(mask(2, 2, () => 1), source).coverage).toBe(1);
    const hiddenRight = image(4, 4, (x) => [10, 10, 10, x < 2 ? 255 : 0]);
    expect(measureSubjectCoverage(halves, hiddenRight).coverage).toBe(1);
    expect(classifySubjectCoverage(0.001)).toBe("no-subject");
    expect(classifySubjectCoverage(0.999)).toBe("no-background");
    expect(classifySubjectCoverage(0.4)).toBe("ok");
  });
});

describe("배경 흐리게", () => {
  it("피사체는 그대로, 배경만 흐린 색으로 섞고 알파를 보존한다", () => {
    const width = 24;
    const source = image(width, 4, (x) => (x < 12 ? [255, 0, 0, 255] : [0, 0, 255, x === 23 ? 128 : 255]));
    const before = new Uint8ClampedArray(source.data);
    const subject = mask(2, 1, (x) => (x === 0 ? 1 : 0));
    const field = buildBackgroundBlurField(source);
    const changed = composeBackgroundBlurRange(source.data, width, 4, field, subject, 0, 4);
    expect(changed).toBeGreaterThan(0);
    expect([...source.data.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    for (let i = 3; i < source.data.length; i += 4) expect(source.data[i]).toBe(before[i]);
    const nearEdge = (1 * width + 13) * 4;
    expect(source.data[nearEdge]!).toBeGreaterThan(0);
  });

  it("투명 픽셀의 숨은 색은 이웃으로 번지지 않는다", () => {
    const width = 16;
    const source = image(width, 3, (x) => (x % 2 === 0 ? [255, 0, 255, 0] : [0, 0, 255, 255]));
    const field = buildBackgroundBlurField(source);
    composeBackgroundBlurRange(source.data, width, 3, field, mask(1, 1, () => 0), 0, 3);
    for (let x = 1; x < width; x += 2) {
      const i = (width + x) * 4;
      expect([...source.data.slice(i, i + 4)], `x=${x}`).toEqual([0, 0, 255, 255]);
    }
    expect([...source.data.slice(0, 4)]).toEqual([255, 0, 255, 0]);
  });

  it("큰 이미지는 축소한 작업 버퍼에서 흐림을 계산한다", () => {
    const field = buildBackgroundBlurField(image(1600, 40, () => [1, 2, 3, 255]));
    expect(Math.max(field.width, field.height)).toBeLessThanOrEqual(768);
    expect(field.data.length).toBe(field.width * field.height * 4);
  });
});

describe("배경 제거 마스크", () => {
  it("흰 RGB와 매트 알파로 쓰고, 보이는 픽셀 기준으로 바뀐 수와 가린 수를 센다", () => {
    const layer = image(4, 1, (x) => [0, 0, 0, x === 3 ? 0 : 255]);
    const out = new Uint8ClampedArray(16);
    const result = writeSubjectMaskRange(out, layer.data, 4, 1, mask(2, 1, (x) => (x === 0 ? 1 : 0)), null, 0, 1);
    expect([...out.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    expect([...out.slice(12, 16)]).toEqual([255, 255, 255, 0]);
    expect(result.hidden).toBe(1);
    expect(result.changed).toBe(1);
  });

  it("켜진 기존 마스크와 곱해서 합친다", () => {
    const layer = image(2, 1, () => [0, 0, 0, 255]);
    const existing = new Uint8ClampedArray([255, 255, 255, 128, 255, 255, 255, 255]);
    const out = new Uint8ClampedArray(8);
    const result = writeSubjectMaskRange(out, layer.data, 2, 1, mask(1, 1, () => 1), existing, 0, 1);
    expect(out[3]).toBe(128);
    expect(out[7]).toBe(255);
    expect(result.changed).toBe(0);
  });
});
