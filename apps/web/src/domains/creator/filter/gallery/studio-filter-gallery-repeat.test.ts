/**
 * 필터 갤러리 · 반복 시험.
 *
 * Photopea Filter › Other › Repeat 의 공개 설명(크기·줄 밀기·간격·각도로 레이어를 되풀이)을 기능으로 보고: 내용의 경계 상자가 타일이
 * 되어 원래 자리에서 주기대로 되풀이되는지, 줄 밀기·간격·각도가 뜻대로인지, 틈과 투명 픽셀이 숨은 RGB 를 드러내지 않는지, 줄인
 * 타일이 잔무늬를 평균하는지, 문서 배율을 지키는지 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_REPEAT_EFFECTS } from "./studio-filter-gallery-repeat";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type {
  StudioFilterGalleryContext, StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const repeat = STUDIO_FILTER_GALLERY_REPEAT_EFFECTS[0]!;
const W = 64, H = 48;

function paint(width: number, height: number, rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(rgba(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const garbage = (x: number, y: number): readonly number[] => [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0];
/** R = 2x + 20, G = 3y + 10 인 불투명 기울기. */
const RAMP = paint(W, H, (x, y) => [2 * x + 20, 3 * y + 10, 128, 255]);
/** 투명 바탕(숨은 RGB 쓰레기) 위 x 20~29·y 18~23 의 빨간 사각형. */
const SQUARE = paint(W, H, (x, y) => (x >= 20 && x < 30 && y >= 18 && y < 24 ? [200, 30, 40, 255] : garbage(x, y)));
/** 투명 바탕 위 빨간 고리 선화(반투명 가장자리). */
const LINE_ART = paint(W, H, (x, y) => {
  const distance = Math.abs(Math.hypot(x + 0.5 - 40, y + 0.5 - 20) - 9);
  const alpha = distance < 1 ? 255 : distance < 2.5 ? Math.round((255 * (2.5 - distance)) / 1.5) : 0;
  return alpha === 0 ? garbage(x, y) : [200, 30, 40, alpha];
});

function run(
  params: StudioFilterGalleryParams,
  source = RAMP,
  context: StudioFilterGalleryContext = { seed: 1, scale: 1 },
  effect: StudioFilterGalleryEffectDef = repeat,
): Uint8ClampedArray {
  const defaults = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...defaults, ...params }, context);
  return image.data;
}

const pixel = (data: Uint8ClampedArray, x: number, y: number, width = W): number[] =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));
/** 크기 100%·간격 0·각도 0(그대로 놓는 배치). */
const PLAIN = { scale: 100, spacingX: 0, spacingY: 0, angle: 0 };

describe("필터 갤러리 · 반복 계약", () => {
  it("정해진 id·분류·매개변수로 변위 바로 뒤, 노멀 맵 앞에 오고 중심 끌기 쌍은 없다", () => {
    expect(isStudioFilterGalleryEffectId(repeat.id)).toBe(true);
    expect(repeat.id).toBe("map.repeat");
    expect(repeat.category).toBe("map");
    expect(repeat.params.map((spec) => spec.key)).toEqual(["scale", "rowShift", "spacingX", "spacingY", "angle"]);
    expect(studioFilterGalleryPickPairs(repeat, {})).toEqual([]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("map.repeat")).toBe(ids.indexOf("map.displace") + 1);
    expect(ids.indexOf("map.normal-map")).toBe(ids.indexOf("map.repeat") + 1);
  });

  it("불투명 그림은 크기 100%·간격 0·각도 0 이면 줄 밀기와 상관없이 그대로고, 내용이 없으면 바꾸지 않는다", () => {
    for (const rowShift of [0, 37, 50, 100]) expect(Array.from(run({ ...PLAIN, rowShift }))).toEqual(Array.from(RAMP.data));
    const empty = paint(W, H, garbage);
    expect(Array.from(run({}, empty))).toEqual(Array.from(empty.data));
  });
});

describe("필터 갤러리 · 반복 배치", () => {
  it("크기 50% 는 2×2 평균 타일을 원래 가운데에 두고 주기대로 되풀이한다", () => {
    const data = run({ scale: 50, spacingX: 0, spacingY: 0, rowShift: 0 });
    // 첫 타일은 x 16~47·y 12~35 이고, 칸마다 원본 2×2 평균이다(R = 4i + 21, G = 6j + 11.5 를 짝수 쪽으로 반올림).
    for (const [i, j] of [[0, 0], [5, 3], [31, 23], [12, 20]] as const) {
      expect(pixel(data, 16 + i, 12 + j)).toEqual([4 * i + 21, 6 * j + 12, 128, 255]);
    }
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if (x + 32 < W) expect(pixel(data, x + 32, y)).toEqual(pixel(data, x, y));
        if (y + 24 < H) expect(pixel(data, x, y + 24)).toEqual(pixel(data, x, y));
      }
    }
  });

  it("줄 밀기는 한 줄 내려갈 때마다 가로 주기의 그 비율만큼 민다", () => {
    const shifted = run({ scale: 50, spacingX: 0, spacingY: 0, rowShift: 50 });
    const straight = run({ scale: 50, spacingX: 0, spacingY: 0, rowShift: 0 });
    expect(Array.from(shifted)).not.toEqual(Array.from(straight));
    // 첫 줄(y 12~35)은 그대로, 다음 줄(y 36~)은 주기 32 의 절반인 16 만큼 오른쪽으로 밀린다.
    for (let y = 12; y < 24; y += 1) {
      for (let x = 0; x < W; x += 1) expect(pixel(shifted, x, y + 12)).toEqual(pixel(straight, x, y + 12));
      for (let x = 16; x < W; x += 1) expect(pixel(shifted, x, y + 24)).toEqual(pixel(straight, x - 16, y));
    }
  });

  it("가로·세로 간격만큼 타일 사이를 투명하게 비운다", () => {
    const data = run({ scale: 50, spacingX: 16, spacingY: 8, rowShift: 0 });
    // 주기는 가로 48·세로 32: 타일 x 16~47 과 앞 타일 −32~−1 사이 0~15, 뒤 틈 48~63 이 비고, 세로는 4~11·36~43 이 빈다.
    for (let x = 0; x < W; x += 1) expect(pixel(data, x, 20)[3], `x ${x}`).toBe(x >= 16 && x < 48 ? 255 : 0);
    for (let y = 0; y < H; y += 1) expect(pixel(data, 20, y)[3], `y ${y}`).toBe((y >= 4 && y < 12) || (y >= 36 && y < 44) ? 0 : 255);
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] === 0) expect([data[offset], data[offset + 1], data[offset + 2]]).toEqual([0, 0, 0]);
    }
  });

  it("타일 가장자리는 픽셀이 덮인 몫만큼 알파를 줄여 계단 없이 그린다", () => {
    // 문서 배율 0.5 에서 가로 간격 1px 은 그림의 0.5px 다. 다음 타일이 x 48.5 에서 시작해 픽셀 48 은 절반만 덮인다.
    const data = run({ scale: 50, spacingX: 1, spacingY: 0, rowShift: 0 }, RAMP, { seed: 1, scale: 0.5 });
    expect(pixel(data, 47, 20)[3]).toBe(255);
    expect(pixel(data, 48, 20)[3]).toBeGreaterThanOrEqual(127);
    expect(pixel(data, 48, 20)[3]).toBeLessThanOrEqual(128);
    expect(pixel(data, 49, 20)[3]).toBe(255);
  });

  it("각도 90° 는 무늬를 화면에서 시계 반대 방향으로 돌린다", () => {
    const square = paint(48, 48, (x, y) => [x * 5, y * 5, (x * 3 + y * 2) & 255, 255]);
    const data = run({ ...PLAIN, angle: 90 }, square);
    // 가운데 위쪽 픽셀에 원래 가운데 오른쪽 픽셀이 온다: 결과 (x, y) = 원본 (47 − y, x).
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 48; x += 1) expect(pixel(data, x, y, 48)).toEqual(pixel(square.data, 47 - y, x, 48));
    }
  });

  it("투명 바탕 위 내용은 경계 상자가 타일이 되고, 틈은 투명하다", () => {
    const data = run({ ...PLAIN, spacingX: 6, spacingY: 2, rowShift: 0 }, SQUARE);
    // 타일 10×6 · 주기 16×8 을 원래 자리(x 20·y 18)에서 되풀이한다.
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const inside = (((x - 20) % 16) + 16) % 16 < 10 && (((y - 18) % 8) + 8) % 8 < 6;
        expect(pixel(data, x, y), `${x},${y}`).toEqual(inside ? [200, 30, 40, 255] : [0, 0, 0, 0]);
      }
    }
  });

  it("투명 픽셀의 숨은 RGB 는 결과에 섞이지 않는다", () => {
    const cases: readonly StudioFilterGalleryParams[] = [
      {}, { scale: 37, angle: 30, spacingX: 5, spacingY: 3 }, { scale: 150, rowShift: 20, angle: -60 },
    ];
    for (const params of cases) {
      const data = run(params, LINE_ART);
      let partial = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        const rgb = [data[offset], data[offset + 1], data[offset + 2]];
        if (data[offset + 3]! > 0) expect(rgb).toEqual([200, 30, 40]);
        else expect([[0, 0, 0], [200, 30, 40]]).toContainEqual(rgb);
        if (data[offset + 3]! > 0 && data[offset + 3]! < 255) partial += 1;
      }
      expect(partial).toBeGreaterThan(0);
    }
  });
});

describe("필터 갤러리 · 반복 크기·배율", () => {
  it("작게 줄이면 잔무늬를 평균하고, 크게 키우면 확대한다", () => {
    const checker = paint(W, H, (x, y) => ((x + y) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const small = run({ scale: 10, spacingX: 0, spacingY: 0 }, checker);
    for (let offset = 0; offset < small.length; offset += 4) {
      expect(small[offset]).toBeGreaterThanOrEqual(126);
      expect(small[offset]).toBeLessThanOrEqual(130);
    }
    // 200% 는 가운데를 두고 두 배로 키워 R 기울기(픽셀당 2)가 픽셀당 1 이 된다.
    const large = run({ scale: 200, spacingX: 0, spacingY: 0 });
    expect(Math.abs(pixel(large, 40, 20)[0]! - pixel(large, 20, 20)[0]! - 20)).toBeLessThanOrEqual(1);
  });

  it("간격은 문서 px 이라 문서 배율 2 에서 간격 12 는 배율 1 의 간격 24 와 같다", () => {
    expect(Array.from(run({ spacingX: 12, spacingY: 12 }, SQUARE, { seed: 1, scale: 2 })))
      .toEqual(Array.from(run({ spacingX: 24, spacingY: 24 }, SQUARE, { seed: 1, scale: 1 })));
  });
});
