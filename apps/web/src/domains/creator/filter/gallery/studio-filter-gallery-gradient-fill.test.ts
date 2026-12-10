/**
 * 필터 갤러리 · 그라데이션 칠하기(render.gradient) 시험: 직선·원·타원 위치, 바깥 처리 넷, 마디 불투명도, 중간 마디, 투명 픽셀
 * 보존, 미리보기 끌기용 핀 쌍, 등록 위치와 실측 작업량. 그 아래로 칠 범위 셋(그림 있는 곳만·투명한 곳까지·그라데이션만 남기기),
 * 중간 마디 셋(마디 다섯 개), 물감처럼 섞기, 조건부 표시와 새 매개변수의 작업량을 본다. 옛 매개변수 조합이 전과 한 바이트도
 * 다르지 않은지는 studio-filter-gallery-gradient-fill-identity.test.ts 가 따로 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS, studioGradientFillEdgePosition } from "./studio-filter-gallery-gradient-fill";
import { isStudioFilterGalleryParamVisible } from "./studio-filter-gallery-param-specs";
import { findStudioFilterGalleryEffect, STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { blendPixel } from "./studio-filter-gallery-render";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams, StudioFilterGalleryParamValue } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS[0]!;

function solid(width: number, height: number, rgba: readonly [number, number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) data.set(rgba, offset);
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): Uint8ClampedArray {
  effect.apply(image, params, { seed: 1, scale: 1 });
  return image.data;
}

const red = (data: Uint8ClampedArray, index: number): number => data[index * 4]!;
const pixel = (data: Uint8ClampedArray, index: number): number[] => Array.from(data.slice(index * 4, index * 4 + 4));

describe("render.gradient", () => {
  it("기본값은 20%→80% 직선으로 검정에서 흰색까지 이어 칠하고 양 끝 밖은 끝 색이다", () => {
    const data = run(solid(10, 1, [200, 100, 50, 255]), {});
    expect(red(data, 0)).toBe(0);
    expect(red(data, 9)).toBe(255);
    // 픽셀 5 의 가운데(5.5)는 (5.5 − 2) / 6 ≈ 0.583 이다.
    expect(red(data, 5)).toBe(Math.round(255 * (3.5 / 6)));
    for (let index = 1; index < 10; index += 1) expect(red(data, index)).toBeGreaterThanOrEqual(red(data, index - 1));
  });

  it("원은 시작점이 중심이고 끝점까지의 거리가 반지름이다", () => {
    const data = run(solid(11, 11, [0, 0, 0, 255]), { shape: "circle", pin1X: 50, pin1Y: 50, pin2X: 100, pin2Y: 50 });
    const at = (x: number, y: number) => data[(y * 11 + x) * 4]!;
    expect(at(5, 5)).toBe(0);
    expect(at(5, 2)).toBe(at(2, 5));
    expect(at(0, 0)).toBe(255);
  });

  it("타원은 끈 방향이 긴 축이고 비율이 짧은 축이며, 비율 100% 는 원과 같다", () => {
    const pins = { pin1X: 50, pin1Y: 50, pin2X: 100, pin2Y: 50 };
    const circle = run(solid(11, 11, [0, 0, 0, 255]), { ...pins, shape: "circle" });
    const round = run(solid(11, 11, [0, 0, 0, 255]), { ...pins, shape: "ellipse", aspect: 100 });
    expect(Array.from(round)).toEqual(Array.from(circle));
    const narrow = run(solid(11, 11, [0, 0, 0, 255]), { ...pins, shape: "ellipse", aspect: 50 });
    const at = (data: Uint8ClampedArray, x: number, y: number) => data[(y * 11 + x) * 4]!;
    // 반지름 5.5 px: 끈 방향(가로)으로 3 px 은 원과 같고, 수직으로 3 px 은 짧은 축(2.75 px) 밖이라 끝 색이다.
    expect(at(narrow, 8, 5)).toBe(at(circle, 8, 5));
    expect(at(circle, 5, 2)).toBe(Math.round((255 * 3) / 5.5));
    expect(at(narrow, 5, 2)).toBe(255);
  });

  it("타원의 긴 축은 끈 방향을 따라 돈다", () => {
    const data = run(solid(11, 11, [0, 0, 0, 255]), { shape: "ellipse", aspect: 50, pin1X: 50, pin1Y: 50, pin2X: 100, pin2Y: 100 });
    const at = (x: number, y: number) => data[(y * 11 + x) * 4]!;
    // 대각선 끈: (7, 7)은 긴 축 위 4/11, (7, 3)·(3, 7)은 짧은 축 위 8/11 이다(시작점에서 거리는 셋 다 같다).
    expect(at(7, 7)).toBe(Math.round((255 * 4) / 11));
    expect(at(7, 3)).toBe(Math.round((255 * 8) / 11));
    expect(at(3, 7)).toBe(at(7, 3));
  });

  it("중간 마디를 켜면 시작→중간→끝 세 색을 잇고, 끄면 중간 값은 쓰지 않는다", () => {
    // 10 px 폭에서 15% → 75% 는 1.5 → 7.5 px 이라 픽셀 i 의 t 는 (i − 1) / 6 이다.
    const pins = { pin1X: 15, pin2X: 75 };
    const data = run(solid(10, 1, [0, 0, 0, 255]), { ...pins, middle: true, color3: "#ff0000" });
    expect(pixel(data, 1)).toEqual([0, 0, 0, 255]);
    expect(pixel(data, 2)).toEqual([85, 0, 0, 255]);
    expect(pixel(data, 4)).toEqual([255, 0, 0, 255]);
    expect(pixel(data, 6)).toEqual([255, 170, 170, 255]);
    expect(pixel(data, 7)).toEqual([255, 255, 255, 255]);
    const off = run(solid(10, 1, [0, 0, 0, 255]), { ...pins, middle: false, color3: "#ff0000", opacity3: 0 });
    expect(Array.from(off)).toEqual(Array.from(run(solid(10, 1, [0, 0, 0, 255]), pins)));
  });

  it("중간 위치를 옮기면 마디가 따라가고, 중간 불투명도 0 이면 그 자리는 원본이다", () => {
    // 10 px 폭에서 0% → 100% 면 픽셀 i 의 t 는 (i + 0.5) / 10 이다.
    const params = { pin1X: 0, pin2X: 100, middle: true, color3: "#ff0000" };
    expect(pixel(run(solid(10, 1, [0, 0, 0, 255]), { ...params, middlePosition: 25 }), 2)).toEqual([255, 0, 0, 255]);
    expect(pixel(run(solid(10, 1, [0, 0, 0, 255]), { ...params, middlePosition: 75 }), 7)).toEqual([255, 0, 0, 255]);
    const hidden = run(solid(10, 1, [10, 20, 30, 255]), { ...params, middlePosition: 25, opacity3: 0 });
    expect(pixel(hidden, 2)).toEqual([10, 20, 30, 255]);
  });

  it("바깥 처리: 반복 안 함은 자르고, 반복은 톱니, 반전은 삼각파, 그리지 않음은 범위 밖을 비운다", () => {
    expect(studioGradientFillEdgePosition(1.25, "none")).toBe(1);
    expect(studioGradientFillEdgePosition(-0.5, "none")).toBe(0);
    expect(studioGradientFillEdgePosition(1.25, "repeat")).toBeCloseTo(0.25, 12);
    expect(studioGradientFillEdgePosition(-0.25, "repeat")).toBeCloseTo(0.75, 12);
    expect(studioGradientFillEdgePosition(1.25, "reverse")).toBeCloseTo(0.75, 12);
    expect(studioGradientFillEdgePosition(-0.25, "reverse")).toBeCloseTo(0.25, 12);
    expect(studioGradientFillEdgePosition(1.25, "skip")).toBeNull();
    expect(studioGradientFillEdgePosition(0.5, "skip")).toBe(0.5);
    const data = run(solid(10, 1, [200, 100, 50, 255]), { edge: "skip" });
    expect(Array.from(data.slice(0, 4))).toEqual([200, 100, 50, 255]);
  });

  it("마디 불투명도만큼 원본과 섞고, 투명 픽셀은 숨은 RGB 까지 그대로 둔다", () => {
    const data = run(solid(10, 1, [200, 100, 50, 255]), { opacity1: 0, opacity2: 0 });
    expect(Array.from(data.slice(0, 8))).toEqual([200, 100, 50, 255, 200, 100, 50, 255]);
    const half = run(solid(10, 1, [200, 200, 200, 255]), { opacity1: 50, opacity2: 50, color1: "#000000", color2: "#000000" });
    expect(red(half, 4)).toBe(100);
    const transparent = run(solid(4, 1, [12, 34, 56, 0]), {});
    expect(Array.from(transparent.slice(0, 4))).toEqual([12, 34, 56, 0]);
  });

  it("시작점·끝점은 미리보기에서 끌 수 있는 핀 쌍이다", () => {
    expect(studioFilterGalleryPickPairs(effect, {}).map((pair) => [pair.x.key, pair.y.key])).toEqual([
      ["pin1X", "pin1Y"], ["pin2X", "pin2Y"],
    ]);
  });

  it("등록부의 렌더 분류에서 QR 코드·표 뒤·파형 그라데이션 앞에 있고, 무거운 합성은 실측 배율을 낸다", () => {
    const render = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "render").map((candidate) => candidate.id);
    const index = render.indexOf("render.gradient");
    expect(render.slice(index - 2, index + 2)).toEqual(["render.qr-code", "render.table", "render.gradient", "render.wave-gradation"]);
    const registered = findStudioFilterGalleryEffect("render.gradient")!;
    expect(registered.costFor?.({})).toBe(effect.cost);
    expect(registered.costFor?.({ blend: "soft-light" })).toBeCloseTo(effect.cost * 1.51, 6);
    expect(registered.costFor?.({ blend: "overlay", shape: "circle", edge: "reverse" })).toBeCloseTo(effect.cost * 1.44 * 1.04 * 1.08, 6);
    expect(registered.costFor?.({ shape: "ellipse", middle: true })).toBeCloseTo(effect.cost * 1.04 * 1.05, 6);
  });
});

type Rgb = readonly [number, number, number];
type Rgba = readonly [number, number, number, number];

const BLENDS = ["replace", "multiply", "screen", "overlay", "soft-light"] as const;
type Blend = (typeof BLENDS)[number];

/** 10 px 폭에서 15% → 55% 는 1.5 → 5.5 px 이라 픽셀 1~5 의 t 가 0, 0.25, 0.5, 0.75, 1 이다(0 은 그 앞, 6~9 는 그 뒤다). */
const QUARTERS = { pin1X: 15, pin2X: 55 };
/** 50 px 폭에서 3% → 19% 는 1.5 → 9.5 px 이라 픽셀 1~9 의 t 가 0, 1/8, …, 1 이다. */
const EIGHTHS = { pin1X: 3, pin2X: 19 };

const rgbOf = (hex: string): Rgb =>
  [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
const pixels = (data: Uint8ClampedArray, from: number, to: number): number[][] =>
  Array.from({ length: to - from + 1 }, (_, step) => pixel(data, from + step));
const colors = (data: Uint8ClampedArray, from: number, to: number): number[][] => pixels(data, from, to).map((rgba) => rgba.slice(0, 3));

/** 알파가 0·255·반투명으로 섞이고 RGB 가 칸마다 다른 그림(투명한 칸에도 숨은 RGB 가 있다). */
function mixed(width: number, height: number): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const alpha = index % 3 === 0 ? 0 : index % 3 === 1 ? 255 : 40 + ((index * 53) % 200);
    data.set([(index * 37) % 256, (index * 91) % 256, (index * 13) % 256, alpha], index * 4);
  }
  return { width, height, data };
}

describe("render.gradient · 칠 범위", () => {
  // 시작 (200, 0, 0)·불투명도 100% 에서 끝 (0, 0, 200)·20% 까지: t = 0, 0.25, 0.5, 0.75, 1 의 색과 알파(불투명도 × 255).
  const FADE = { ...QUARTERS, color1: "#c80000", color2: "#0000c8", opacity1: 100, opacity2: 20 };
  const FADE_STEPS = [[200, 0, 0, 255], [150, 0, 50, 204], [100, 0, 100, 153], [50, 0, 150, 102], [0, 0, 200, 51]];

  it("투명한 곳까지: 투명한 픽셀은 합성 방식과 상관없이 그라데이션 색·불투명도 그대로 칠한다", () => {
    for (const blend of BLENDS) {
      const data = run(solid(10, 1, [12, 34, 56, 0]), { ...FADE, coverage: "over", blend });
      expect(pixels(data, 1, 5), blend).toEqual(FADE_STEPS);
      // 범위 밖(반복 안 함)은 가까운 끝 마디다.
      expect(pixel(data, 0), blend).toEqual([200, 0, 0, 255]);
      expect(pixel(data, 9), blend).toEqual([0, 0, 200, 51]);
    }
  });

  it("투명한 곳까지: 반투명 픽셀에는 그라데이션을 한 겹 얹는다(손으로 셈한 값)", () => {
    // A = 51/255 = 0.2, w = 0.25, G = (255, 0, 0), C = (0, 0, 200), 바꾸기라 B = G.
    // 알파 = 0.25 + 0.2 × 0.75 = 0.4 → 102, 색 = (0.25 × G + 0.75 × 0.2 × C) / 0.4 = (159.375, 0, 75).
    const plain = run(solid(4, 1, [0, 0, 200, 51]), { coverage: "over", color1: "#ff0000", color2: "#ff0000", opacity1: 25, opacity2: 25 });
    expect(pixels(plain, 0, 3)).toEqual([[159, 0, 75, 102], [159, 0, 75, 102], [159, 0, 75, 102], [159, 0, 75, 102]]);
    // A = 153/255 = 0.6, w = 0.5, G = (200, 100, 0), C = (100, 200, 50), 곱하기라 B = C × G / 255 = (78, 78, 0).
    // 알파 = 0.5 + 0.6 × 0.5 = 0.8 → 204, 색 = (0.5 × (0.4 × G + 0.6 × B) + 0.5 × 0.6 × C) / 0.8 = (116.75, 129.25, 18.75).
    const multiplied = run(solid(4, 1, [100, 200, 50, 153]), {
      coverage: "over", blend: "multiply", color1: "#c86400", color2: "#c86400", opacity1: 50, opacity2: 50,
    });
    expect(pixel(multiplied, 0)).toEqual([117, 129, 19, 204]);
  });

  it("투명한 곳까지: 알파·불투명도·합성 방식 격자에서 레이어 합성식과 같다", () => {
    // 합성식을 그대로 옮긴 기준값. B 는 불투명한 원본 색 위에 blendPixel 이 낸 색이다.
    const layered = (base: Rgba, gradient: Rgb, weight: number, blend: Blend): number[] => {
      const blended = new Uint8ClampedArray([base[0], base[1], base[2], 255]);
      blendPixel(blended, 0, blend, gradient[0], gradient[1], gradient[2]);
      const cover = base[3] / 255, alphaOut = weight + cover * (1 - weight);
      const channel = (index: 0 | 1 | 2): number =>
        (weight * ((1 - cover) * gradient[index] + cover * blended[index]!) + (1 - weight) * cover * base[index]) / alphaOut;
      return Array.from(new Uint8ClampedArray([channel(0), channel(1), channel(2), alphaOut * 255]));
    };
    const wrong: string[] = [];
    let checked = 0;
    for (const blend of BLENDS) {
      for (const alpha of [1, 51, 128, 200, 254]) {
        for (const percent of [1, 25, 50, 99, 100]) {
          for (const rgb of [[30, 120, 220], [250, 128, 4]] as const) {
            for (const hex of ["#c86400", "#10f0a0"]) {
              const base: Rgba = [rgb[0], rgb[1], rgb[2], alpha];
              const got = pixel(run(solid(1, 1, base), { coverage: "over", blend, color1: hex, color2: hex, opacity1: percent, opacity2: percent }), 0);
              const want = layered(base, rgbOf(hex), percent / 100, blend);
              // 같은 식이라도 곱하는 순서가 달라 반올림 경계에서 1 은 어긋날 수 있다.
              if (got.some((value, index) => Math.abs(value - want[index]!) > 1)) wrong.push(`${blend} A=${alpha} w=${percent}% C=${rgb.join(",")} G=${hex}: ${got.join(",")} ≠ ${want.join(",")}`);
              checked += 1;
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBe(500);
  });

  it("투명한 곳까지: 불투명한 픽셀은 '그림 있는 곳만'과 한 바이트도 다르지 않다", () => {
    const extras: readonly StudioFilterGalleryParams[] = [{}, { opacity1: 60, opacity2: 30 }, { opacity1: 0, middle: true, color3: "#ff8000", opacity3: 45 }, { pigment: true, middle2: true }];
    let changedElsewhere = 0;
    for (const blend of BLENDS) {
      for (const extra of extras) {
        const params = { ...extra, blend, color1: "#2040c0", color2: "#f0d020" };
        const opaque = run(mixed(16, 4), { ...params, coverage: "opaque" }), over = run(mixed(16, 4), { ...params, coverage: "over" });
        const source = mixed(16, 4).data;
        for (let index = 0; index < 64; index += 1) {
          if (source[index * 4 + 3] === 255) expect(pixel(over, index), `${blend} ${JSON.stringify(extra)} 픽셀 ${index}`).toEqual(pixel(opaque, index));
          else if (pixel(over, index).join() !== pixel(opaque, index).join()) changedElsewhere += 1;
        }
      }
    }
    // 불투명하지 않은 픽셀에서는 두 칠 범위가 실제로 다르게 칠한다(위 비교가 헛돌지 않는다).
    expect(changedElsewhere).toBeGreaterThan(400);
  });

  it("투명한 곳까지: 불투명도 0 과 '그리지 않음'의 범위 밖은 숨은 RGB 까지 그대로 둔다", () => {
    for (const base of [[12, 34, 56, 0], [10, 20, 30, 128], [1, 2, 3, 255]] as const) {
      const data = run(solid(10, 1, base), { coverage: "over", opacity1: 0, opacity2: 0 });
      expect(pixels(data, 0, 9)).toEqual(Array.from({ length: 10 }, () => [...base]));
    }
    // 기본 핀(20% → 80%)에서 픽셀 0·1 과 8·9 는 범위 밖이고, 픽셀 2 는 범위 안이라 칠한다.
    const skipped = run(solid(10, 1, [12, 34, 56, 0]), { coverage: "over", edge: "skip" });
    for (const index of [0, 1, 8, 9]) expect(pixel(skipped, index)).toEqual([12, 34, 56, 0]);
    expect(pixel(skipped, 2)).toEqual([21, 21, 21, 255]);
    // 시작 불투명도 0: t = 0 인 픽셀 1 은 그대로고, t = 0.25 인 픽셀 2 는 불투명도 25% 로 칠한다.
    const faded = run(solid(10, 1, [12, 34, 56, 0]), { ...FADE, coverage: "over", opacity1: 0, opacity2: 100 });
    expect(pixel(faded, 1)).toEqual([12, 34, 56, 0]);
    expect(pixel(faded, 2)).toEqual([150, 0, 50, 64]);
  });

  it("그라데이션만 남기기: 원본과 합성 방식에 상관없이 RGB 는 그라데이션 색, 알파는 불투명도다", () => {
    const expected = [FADE_STEPS[0], ...FADE_STEPS, FADE_STEPS[4], FADE_STEPS[4], FADE_STEPS[4], FADE_STEPS[4]];
    for (const base of [[12, 34, 56, 0], [10, 20, 30, 128], [250, 240, 230, 255]] as const) {
      for (const blend of BLENDS) {
        const data = run(solid(10, 1, base), { ...FADE, coverage: "replace", blend });
        expect(pixels(data, 0, 9), `${base.join(",")} ${blend}`).toEqual(expected);
      }
    }
  });

  it("그라데이션만 남기기: 그라데이션을 그리지 않는 곳은 그림을 지워 완전히 투명하게 둔다", () => {
    // 그리지 않음: 범위 밖(픽셀 0 과 6~9)은 (0, 0, 0, 0), 범위 안은 그라데이션이다.
    const skipped = run(solid(10, 1, [250, 240, 230, 255]), { ...FADE, coverage: "replace", edge: "skip" });
    expect(pixels(skipped, 0, 9)).toEqual([[0, 0, 0, 0], ...FADE_STEPS, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    // 불투명도 0 이하: 시작 불투명도 0 이면 t = 0 인 픽셀 0·1 은 색도 남기지 않는다.
    const faded = run(solid(10, 1, [250, 240, 230, 255]), { ...FADE, coverage: "replace", opacity1: 0, opacity2: 100 });
    expect(pixels(faded, 0, 2)).toEqual([[0, 0, 0, 0], [0, 0, 0, 0], [150, 0, 50, 64]]);
  });

  it("칠 범위 값이 선택지 밖이면 기본값(그림 있는 곳만)으로 읽는다", () => {
    const params = { ...FADE, blend: "multiply" };
    expect(Array.from(run(mixed(10, 2), { ...params, coverage: "everything" }))).toEqual(Array.from(run(mixed(10, 2), params)));
    expect(Array.from(run(mixed(10, 2), { ...params, coverage: "opaque" }))).toEqual(Array.from(run(mixed(10, 2), params)));
  });
});

describe("render.gradient · 중간 마디 셋(마디 다섯 개)", () => {
  // 시작 검정, 25% 빨강(중간 마디 2), 50% 초록(중간 마디), 75% 파랑(중간 마디 3), 끝 회색. 기본 위치가 25·50·75% 다.
  const STOPS = { ...EIGHTHS, color1: "#000000", color4: "#c80000", color3: "#00c800", color5: "#0000c8", color2: "#646464" };
  const black = (): StudioFilterGalleryImage => solid(50, 1, [0, 0, 0, 255]);

  it("셋을 모두 켜면 다섯 색을 위치 순서로 잇고, 마디 사이는 선형이다", () => {
    const data = run(black(), { ...STOPS, middle: true, middle2: true, middle3: true });
    expect(colors(data, 1, 9)).toEqual([
      [0, 0, 0], [100, 0, 0], [200, 0, 0], [100, 100, 0], [0, 200, 0], [0, 100, 100], [0, 0, 200], [50, 50, 150], [100, 100, 100],
    ]);
  });

  it("중간 마디는 저마다 따로 켜고, 끈 마디의 값은 쓰지 않는다", () => {
    // 중간 마디 3 만: [0, 0.75] 는 검정 → 파랑, [0.75, 1] 은 파랑 → 회색.
    const third = run(black(), { ...STOPS, middle3: true });
    expect(colors(third, 4, 4)).toEqual([[0, 0, 100]]);
    expect(colors(third, 7, 8)).toEqual([[0, 0, 200], [50, 50, 150]]);
    // 중간 마디 2 만: [0.25, 1] 은 빨강 → 회색이라 t = 0.625 가 그 한가운데다.
    const second = run(black(), { ...STOPS, middle2: true });
    expect(colors(second, 3, 3)).toEqual([[200, 0, 0]]);
    expect(colors(second, 6, 6)).toEqual([[150, 50, 50]]);
    const ignored = run(black(), { ...STOPS, middle2: true, middle: false, middlePosition: 10, opacity3: 0, middle3: false, middle3Position: 90, opacity5: 0 });
    expect(Array.from(ignored)).toEqual(Array.from(second));
  });

  it("마디는 번호가 아니라 위치 순서로 선다", () => {
    const params = { ...STOPS, coverage: "replace", middle: true, middle2: true, middle3: true, opacity4: 40, opacity5: 80 };
    // 중간 마디 2 를 75%, 3 을 25% 로 바꿔 놓으면 25% 자리에 3 의 파랑(80%), 75% 자리에 2 의 빨강(40%)이 온다.
    const swappedPositions = run(black(), { ...params, middle2Position: 75, middle3Position: 25 });
    expect(pixel(swappedPositions, 3)).toEqual([0, 0, 200, 204]);
    expect(pixel(swappedPositions, 7)).toEqual([200, 0, 0, 102]);
    // 위치는 그대로 두고 두 마디의 색·불투명도를 맞바꾼 것과 같은 그림이다.
    const swappedValues = run(black(), { ...params, color4: "#0000c8", opacity4: 80, color5: "#c80000", opacity5: 40 });
    expect(Array.from(swappedPositions)).toEqual(Array.from(swappedValues));
    expect(Array.from(swappedPositions)).not.toEqual(Array.from(run(black(), params)));
  });

  it("위치가 같은 마디는 번호 순서(중간 마디, 2, 3)로 서고 그 자리에서 색이 계단처럼 바뀐다", () => {
    const both = { ...STOPS, middle: true, middle2: true, middle2Position: 50 };
    // 왼쪽은 검정 → 초록(중간 마디), 50% 부터는 빨강(중간 마디 2) → 회색이다.
    const step = run(black(), both);
    expect(colors(step, 4, 6)).toEqual([[0, 150, 0], [200, 0, 0], [175, 25, 25]]);
    // 두 색을 맞바꾸면 계단의 앞뒤가 뒤집힌다.
    const flipped = run(black(), { ...both, color3: "#c80000", color4: "#00c800" });
    expect(colors(flipped, 4, 5)).toEqual([[150, 0, 0], [0, 200, 0]]);
    // 셋이 한자리에 모이면 가운데 번호(중간 마디 2 의 빨강)는 어디에도 나오지 않는다: 왼쪽은 초록으로, 50% 부터는 파랑에서 간다.
    const stacked = run(black(), { ...both, middle3: true, middle3Position: 50 });
    expect(colors(stacked, 4, 5)).toEqual([[0, 150, 0], [0, 0, 200]]);
    expect(Math.max(...colors(stacked, 0, 49).map((rgb) => rgb[0]!))).toBe(100);
  });

  it("켠 마디·위치·불투명도를 돌려 가며 만든 격자가 구간 선형 보간(값 = 앞 + (뒤 − 앞) × (t − p_i) / (p_(i+1) − p_i))과 같다", () => {
    interface Stop { readonly at: number; readonly order: number; readonly rgb: Rgb; readonly opacity: number }
    // t 를 넘지 않는 마지막 마디와 그다음 마디 사이를 잇는다. 위치가 같으면 번호가 뒤인 마디가 "마지막"이다.
    const reference = (t: number, stops: readonly Stop[]): number[] => {
      const sorted = [...stops].sort((left, right) => left.at - right.at || left.order - right.order);
      let below = 0;
      sorted.forEach((stop, index) => { if (stop.at <= t) below = index; });
      const from = sorted[below]!, to = sorted[below + 1]!;
      const local = (t - from.at) / (to.at - from.at);
      const weight = from.opacity + (to.opacity - from.opacity) * local;
      if (weight <= 0) return [0, 0, 0, 0];
      const channel = (index: 0 | 1 | 2): number => from.rgb[index] + (to.rgb[index] - from.rgb[index]) * local;
      return Array.from(new Uint8ClampedArray([channel(0), channel(1), channel(2), weight * 255]));
    };
    const positions = [1, 13, 13, 37, 50, 50, 50, 87, 99], opacities = [0, 35, 100, 70, 100];
    const palette = ["#c80000", "#00c800", "#0000c8", "#f0e010", "#101010", "#ffffff"];
    // 폭 40 px, 0% → 100% 면 픽셀 가운데의 t 가 (2i + 1) / 80 이라 정수 % 인 마디 위치와 겹치지 않는다.
    const width = 40;
    const wrong: string[] = [];
    let ties = 0;
    for (let mask = 0; mask < 8; mask += 1) {
      for (let variant = 0; variant < 12; variant += 1) {
        const pick = <T>(list: readonly T[], salt: number): T => list[(mask * 31 + variant * 17 + salt * 7) % list.length]!;
        const middles = [
          { on: (mask & 1) > 0, at: pick(positions, 1), hex: pick(palette, 2), opacity: pick(opacities, 3) },
          { on: (mask & 2) > 0, at: pick(positions, 4), hex: pick(palette, 5), opacity: pick(opacities, 6) },
          { on: (mask & 4) > 0, at: pick(positions, 8), hex: pick(palette, 9), opacity: pick(opacities, 10) },
        ] as const;
        const ends = [{ hex: pick(palette, 11), opacity: pick(opacities, 12) }, { hex: pick(palette, 13), opacity: pick(opacities, 14) }] as const;
        const params: StudioFilterGalleryParams = {
          pin1X: 0, pin2X: 100, coverage: "replace",
          color1: ends[0].hex, opacity1: ends[0].opacity, color2: ends[1].hex, opacity2: ends[1].opacity,
          middle: middles[0].on, middlePosition: middles[0].at, color3: middles[0].hex, opacity3: middles[0].opacity,
          middle2: middles[1].on, middle2Position: middles[1].at, color4: middles[1].hex, opacity4: middles[1].opacity,
          middle3: middles[2].on, middle3Position: middles[2].at, color5: middles[2].hex, opacity5: middles[2].opacity,
        };
        const stops: Stop[] = [
          { at: 0, order: 0, rgb: rgbOf(ends[0].hex), opacity: ends[0].opacity / 100 },
          ...middles.flatMap((stop, index) => (stop.on ? [{ at: stop.at / 100, order: index + 1, rgb: rgbOf(stop.hex), opacity: stop.opacity / 100 }] : [])),
          { at: 1, order: 4, rgb: rgbOf(ends[1].hex), opacity: ends[1].opacity / 100 },
        ];
        if (new Set(stops.map((stop) => stop.at)).size < stops.length) ties += 1;
        const data = run(solid(width, 1, [9, 9, 9, 255]), params);
        for (let index = 0; index < width; index += 1) {
          const got = pixel(data, index), want = reference((2 * index + 1) / (2 * width), stops);
          if (got.some((value, channel) => Math.abs(value - want[channel]!) > 1)) wrong.push(`켠 마디 ${mask}·변형 ${variant}·픽셀 ${index}: ${got.join(",")} ≠ ${want.join(",")}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // 위치가 같은 마디가 있는 조합도 격자에 들어 있다.
    expect(ties).toBeGreaterThan(5);
  });
});

describe("render.gradient · 물감처럼 섞기", () => {
  // 코발트 파랑 (0, 71, 171) → 노랑 (255, 211, 0).
  const BLUE_YELLOW = { ...QUARTERS, color1: "#0047ab", color2: "#ffd300" };
  const black = (width = 10): StudioFilterGalleryImage => solid(width, 1, [0, 0, 0, 255]);

  it("파랑과 노랑의 가운데가 초록으로 돈다(끄면 sRGB 값의 평균인 탁한 올리브색이다)", () => {
    const off = pixel(run(black(), BLUE_YELLOW), 3), on = pixel(run(black(), { ...BLUE_YELLOW, pigment: true }), 3);
    expect(off).toEqual([128, 141, 86, 255]);
    expect(on).toEqual([92, 177, 91, 255]);
    // 켜면 초록이 빨강·파랑보다 85 높고, 끄면 빨강보다 13 높을 뿐이다.
    expect(on[1]! - Math.max(on[0]!, on[2]!)).toBeGreaterThan(80);
    expect(off[1]! - off[0]!).toBeLessThan(20);
    // 가운데만이 아니라 1/4·3/4 자리도 선형 섞기(64, 106, 128)·(191, 176, 43)와 다른 길을 간다.
    expect(colors(run(black(), { ...BLUE_YELLOW, pigment: true }), 2, 4)).toEqual([[0, 133, 119], [92, 177, 91], [172, 203, 66]]);
  });

  it("양 끝과 중간 마디 자리는 마디 색 그대로다", () => {
    const plain = run(black(), { ...BLUE_YELLOW, pigment: true });
    expect(colors(plain, 0, 1)).toEqual([[0, 71, 171], [0, 71, 171]]);
    expect(colors(plain, 5, 6)).toEqual([[255, 211, 0], [255, 211, 0]]);
    // 검정·흰색 끝도 그대로다(혼색기는 섞는 도중의 검정을 약 7/255 밝기로 다룬다).
    const gray = run(black(), { ...QUARTERS, pigment: true });
    expect(colors(gray, 1, 1)).toEqual([[0, 0, 0]]);
    expect(colors(gray, 5, 5)).toEqual([[255, 255, 255]]);
    // 중간 마디(빨강 200, 30, 30)를 켜면 그 자리는 마디 색이고 양쪽 구간은 저마다 물감으로 섞인다.
    const middle = run(black(), { ...BLUE_YELLOW, pigment: true, middle: true, color3: "#c81e1e" });
    expect(colors(middle, 1, 5)).toEqual([[0, 71, 171], [78, 50, 79], [200, 30, 30], [240, 109, 36], [255, 211, 0]]);
  });

  it("이웃 픽셀 사이가 한 단계 넘게 뛰지 않고 중간 마디에서도 이음매가 없다", () => {
    // 폭 4080 px, 0% → 100%: 구간 하나가 2040 px 이라 색 표 한 칸이 8 px 이다.
    const largestStep = (data: Uint8ClampedArray): number => {
      let largest = 0;
      for (let offset = 4; offset < data.length; offset += 4) {
        for (let channel = 0; channel < 3; channel += 1) largest = Math.max(largest, Math.abs(data[offset + channel]! - data[offset + channel - 4]!));
      }
      return largest;
    };
    const wide = { pin1X: 0, pin2X: 100, color1: "#0047ab", color2: "#ffd300", pigment: true };
    const seamed = run(black(4080), { ...wide, middle: true, color3: "#c81e1e" });
    expect(largestStep(seamed)).toBe(1);
    expect(colors(seamed, 2039, 2040)).toEqual([[200, 30, 30], [200, 30, 30]]);
    expect(largestStep(run(black(4080), { ...wide, middle: true, color3: "#ffffff" }))).toBe(1);
    expect(largestStep(run(black(4080), wide))).toBe(1);
  });

  it("같은 입력은 늘 같은 결과고, 사이에 다른 그라데이션을 그려도 달라지지 않는다", () => {
    const params = { ...BLUE_YELLOW, pigment: true, middle: true, color3: "#c81e1e", middle3: true, coverage: "over" };
    const first = Array.from(run(mixed(10, 3), params));
    run(mixed(10, 3), { ...params, color1: "#ff00ff", color2: "#00ff00", color3: "#123456" });
    expect(Array.from(run(mixed(10, 3), params))).toEqual(first);
    expect(first).not.toEqual(Array.from(run(mixed(10, 3), { ...params, pigment: false })));
  });

  it("칠 범위 셋 모두에서 물감 색을 쓰고, 불투명도는 켜도 선형 그대로다", () => {
    // 끝 불투명도 20% 라 t = 0.5 의 불투명도는 60%(153), t = 1 은 20%(51)다.
    const params = { ...BLUE_YELLOW, pigment: true, opacity2: 20 };
    for (const base of [[0, 0, 0, 255], [9, 9, 9, 0], [40, 80, 120, 128]] as const) {
      const replaced = run(solid(10, 1, base), { ...params, coverage: "replace" });
      expect(pixel(replaced, 3)).toEqual([92, 177, 91, 153]);
      expect(pixel(replaced, 5)).toEqual([255, 211, 0, 51]);
    }
    expect(pixel(run(solid(10, 1, [9, 9, 9, 0]), { ...params, coverage: "over" }), 3)).toEqual([92, 177, 91, 153]);
    // 그림 있는 곳만: 검정 바탕에 물감 색 (92, 177, 91)을 60% 로 섞는다.
    expect(pixel(run(black(), { ...params, coverage: "opaque" }), 3)).toEqual([55, 106, 55, 255]);
    // 끄면 색만 선형 섞기로 돌아가고 알파는 같다.
    expect(pixel(run(black(), { ...params, pigment: false, coverage: "replace" }), 3)).toEqual([128, 141, 86, 153]);
  });

  it("두 마디 색이 같으면 그 색 그대로다(검정이 밝아지지 않는다)", () => {
    const data = run(solid(10, 1, [200, 100, 50, 255]), { ...QUARTERS, color1: "#000000", color2: "#000000", pigment: true });
    expect(colors(data, 0, 9)).toEqual(Array.from({ length: 10 }, () => [0, 0, 0]));
  });
});

describe("render.gradient · 조건부 표시와 새 매개변수의 작업량", () => {
  const hidden = (params: StudioFilterGalleryParams): string[] =>
    effect.params.filter((spec) => !isStudioFilterGalleryParamVisible(spec, effect.params, params)).map((spec) => spec.key);
  const MIDDLE_1 = ["middlePosition", "color3", "opacity3"], MIDDLE_2 = ["middle2Position", "color4", "opacity4"];
  const MIDDLE_3 = ["middle3Position", "color5", "opacity5"];

  it("타원 비율은 타원일 때, 중간 마디의 위치·색·불투명도는 그 마디를 켰을 때, 합성 방식은 그림 위에 얹을 때만 보인다", () => {
    expect(hidden({})).toEqual(["aspect", ...MIDDLE_1, ...MIDDLE_2, ...MIDDLE_3]);
    expect(hidden({ shape: "circle" })).toEqual(["aspect", ...MIDDLE_1, ...MIDDLE_2, ...MIDDLE_3]);
    expect(hidden({ shape: "ellipse" })).toEqual([...MIDDLE_1, ...MIDDLE_2, ...MIDDLE_3]);
    expect(hidden({ middle2: true })).toEqual(["aspect", ...MIDDLE_1, ...MIDDLE_3]);
    expect(hidden({ middle: true, middle3: true })).toEqual(["aspect", ...MIDDLE_2]);
    expect(hidden({ coverage: "over" })).toEqual(["aspect", ...MIDDLE_1, ...MIDDLE_2, ...MIDDLE_3]);
    expect(hidden({ coverage: "replace" })).toEqual(["aspect", ...MIDDLE_1, ...MIDDLE_2, ...MIDDLE_3, "blend"]);
    expect(hidden({ shape: "ellipse", middle: true, middle2: true, middle3: true })).toEqual([]);
    // 숨기는 것은 화면뿐이라 명세 목록에는 스물여섯 개가 모두 남는다.
    expect(effect.params).toHaveLength(26);
  });

  it("숨은 칸의 값은 그 상태에서 결과를 바꾸지 않는다(쓰이지 않는 값만 숨긴다)", () => {
    const contexts: StudioFilterGalleryParams[] = [
      {}, { shape: "circle", edge: "reverse" }, { coverage: "replace" }, { coverage: "over", middle2: true },
      { shape: "ellipse", middle: true, middle3: true, coverage: "replace", pigment: true },
    ];
    let compared = 0;
    for (const context of contexts) {
      const expected = Array.from(run(mixed(12, 4), context));
      for (const spec of effect.params) {
        if (isStudioFilterGalleryParamVisible(spec, effect.params, context)) continue;
        const values: StudioFilterGalleryParamValue[] =
          spec.control === "slider" ? [spec.min, spec.max]
          : spec.control === "select" ? spec.options.map((option) => option.value)
          : spec.control === "toggle" ? [!spec.default]
          : ["#ff00ff", "#00ff00"];
        for (const value of values) {
          expect(Array.from(run(mixed(12, 4), { ...context, [spec.key]: value })), `${JSON.stringify(context)} ${spec.key}=${String(value)}`).toEqual(expected);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(60);
  });

  it("새 매개변수도 실측 배율을 낸다: 투명한 곳까지·물감처럼 섞기·중간 마디 2·3 과 그 불투명도", () => {
    const registered = findStudioFilterGalleryEffect("render.gradient")!;
    expect(registered.costFor?.({ coverage: "over" })).toBeCloseTo(effect.cost * 1.3, 6);
    expect(registered.costFor?.({ pigment: true })).toBeCloseTo(effect.cost * 1.1, 6);
    expect(registered.costFor?.({ middle2: true, middle3: true })).toBeCloseTo(effect.cost * 1.05 * 1.05, 6);
    expect(registered.costFor?.({ middle2: true, opacity4: 50, middle3: true, opacity5: 0 })).toBeCloseTo(effect.cost * 1.05 * 1.05 * 1.1 * 1.1, 6);
    // 그라데이션만 남기기는 합성을 건너뛰어 기본값보다 가벼우므로 cost 그대로다.
    expect(registered.costFor?.({ coverage: "replace" })).toBe(effect.cost);
    // 머리말에 적은 가장 무거운 조합(타원·소프트 라이트·반전·마디 다섯·불투명도 0·50%·투명한 곳까지·물감처럼 섞기)의 costFor.
    expect(registered.costFor?.({
      shape: "ellipse", blend: "soft-light", edge: "reverse", coverage: "over", pigment: true, middle: true, middle2: true, middle3: true,
      opacity1: 0, opacity2: 50, opacity3: 50, opacity4: 50, opacity5: 50,
    })).toBeCloseTo(4.52, 2);
  });
});
