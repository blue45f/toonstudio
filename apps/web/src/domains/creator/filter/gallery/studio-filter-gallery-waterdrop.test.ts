/**
 * 필터 갤러리 · 물방울(둥글게)(stylize.waterdrop) 시험.
 *
 * ibisPaint 강좌의 공개 설명(그린 빗방울 점 → 유리 위 빗방울, 광원 위치·거리·평평함·높이)을 기능으로 보고: 방울 안은 물 진하기만큼
 * 비치고 기울어진 테두리가 더 진하며, 반짝임은 광원 쪽·그림자는 반대쪽에 거리만큼 생기는지, 평평함·높이·배율이 제 뜻대로인지 본다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_WATERDROP_EFFECTS } from "./studio-filter-gallery-waterdrop";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect = STUDIO_FILTER_GALLERY_WATERDROP_EFFECTS[0]!;
const W = 80, H = 80, CX = 40, CY = 40, R = 12;
const DEFAULTS = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;

/** 투명 바탕 위 반지름 12 불투명 파란 원. */
function disc(): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) if ((x - CX) ** 2 + (y - CY) ** 2 <= R * R) data.set([64, 128, 255, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}

function run(params: StudioFilterGalleryParams = {}, source = disc(), scale = 1): StudioFilterGalleryImage {
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...DEFAULTS, ...params }, { seed: 1, scale });
  return image;
}

const alphaAt = (image: StudioFilterGalleryImage, x: number, y: number): number => image.data[(y * image.width + x) * 4 + 3]!;
const lumaAt = (image: StudioFilterGalleryImage, x: number, y: number): number => {
  const offset = (y * image.width + x) * 4;
  return image.data[offset]! + image.data[offset + 1]! + image.data[offset + 2]!;
};

/** 원 안에서 가장 밝은 픽셀(합 RGB)의 위치. */
function brightest(image: StudioFilterGalleryImage): [number, number] {
  let best = -1, at: [number, number] = [CX, CY];
  for (let y = CY - R; y <= CY + R; y += 1) {
    for (let x = CX - R; x <= CX + R; x += 1) {
      if ((x - CX) ** 2 + (y - CY) ** 2 > (R - 1) ** 2) continue;
      const value = lumaAt(image, x, y) * alphaAt(image, x, y);
      if (value > best) { best = value; at = [x, y]; }
    }
  }
  return at;
}

describe("필터 갤러리 · 물방울(둥글게) 계약", () => {
  it("정해진 id·분류·매개변수를 갖고 등록부에서 평행 돌출 바로 뒤에 온다", () => {
    expect(effect.id).toBe("stylize.waterdrop");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("stylize");
    expect(effect.params.map((spec) => spec.key)).toEqual(["angle", "distance", "flatness", "height", "highlight", "shadow", "body"]);
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((candidate) => candidate.id);
    expect(ids.indexOf("stylize.waterdrop")).toBe(ids.indexOf("stylize.parallel-extrude") + 1);
    expect(findStudioFilterGalleryEffect("stylize.waterdrop")?.label).toBe("물방울(둥글게)");
  });
});

describe("필터 갤러리 · 물방울(둥글게) 그림", () => {
  it("방울이 없는 투명 그림은 그대로 투명하다", () => {
    const empty = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
    expect(run({}, empty).data.every((value) => value === 0)).toBe(true);
  });

  it("방울 가운데는 물 진하기만큼 비치고, 기울어진 테두리는 더 진하다", () => {
    const result = run();
    const centre = alphaAt(result, CX, CY);
    expect(centre).toBeGreaterThan(0.33 * 255);
    expect(centre).toBeLessThan(0.4 * 255);
    expect(alphaAt(result, CX + R, CY)).toBeGreaterThan(centre + 40);
    // 물 진하기 100% 면 가운데도 불투명하다.
    expect(alphaAt(run({ body: 100 }), CX, CY)).toBeGreaterThanOrEqual(250);
  });

  it("반짝임은 광원 쪽에 생기고, 광원을 돌리면 따라 돈다", () => {
    const [ux, uy] = brightest(run({ angle: -135 }));
    expect(ux).toBeLessThan(CX);
    expect(uy).toBeLessThan(CY);
    const [dx, dy] = brightest(run({ angle: 45 }));
    expect(dx).toBeGreaterThan(CX);
    expect(dy).toBeGreaterThan(CY);
  });

  it("그림자는 광원 반대쪽 방울 밖에만 생기고, 거리는 문서 배율을 따른다", () => {
    const result = run({ angle: -135, distance: 6, shadow: 100 });
    expect(alphaAt(result, CX + 10, CY + 10)).toBeGreaterThan(40);
    expect(alphaAt(result, CX - 10, CY - 10)).toBe(0);
    expect(alphaAt(run({ shadow: 0 }), CX + 10, CY + 10)).toBe(0);
    // 거리 6 px 에서는 방울에서 먼 오른쪽 아래(19, 19)까지 그림자가 닿지 않지만, 배율 2 면 12 px 이라 닿는다.
    expect(alphaAt(run({ angle: -135, distance: 6, shadow: 100 }, disc(), 1), CX + 16, CY + 16)).toBeLessThan(10);
    expect(alphaAt(run({ angle: -135, distance: 6, shadow: 100 }, disc(), 2), CX + 16, CY + 16)).toBeGreaterThan(40);
  });

  it("평평함이 크면 테두리 안쪽이 평평하고, 0 이면 가운데로 갈수록 서서히 바뀐다", () => {
    const flat = run({ flatness: 100, highlight: 0 }), dome = run({ flatness: 0, highlight: 0 });
    expect(alphaAt(flat, CX + 4, CY)).toBe(alphaAt(flat, CX, CY));
    expect(alphaAt(dome, CX + 4, CY)).toBeGreaterThan(alphaAt(dome, CX, CY));
  });

  it("높이 0 이면 방울 안이 고르게 비친다(음영·반짝임 차이가 없다)", () => {
    const result = run({ height: 0 });
    const inside: number[] = [];
    for (let y = CY - R + 2; y <= CY + R - 2; y += 1) {
      for (let x = CX - R + 2; x <= CX + R - 2; x += 1) if ((x - CX) ** 2 + (y - CY) ** 2 <= (R - 2) ** 2) inside.push(alphaAt(result, x, y));
    }
    expect(Math.max(...inside) - Math.min(...inside)).toBeLessThanOrEqual(1);
  });

  it("방울마다 제 크기로 둥글어져, 작은 방울도 가운데가 비치고 테두리가 진하다", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (const [cx, cy, r] of [[20, 20, 4], [60, 60, 14]] as const) {
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) data.set([255, 255, 255, 255], (y * W + x) * 4);
    }
    const result = run({ highlight: 0, shadow: 0 }, { width: W, height: H, data });
    expect(alphaAt(result, 20, 20)).toBeLessThan(0.45 * 255);
    expect(alphaAt(result, 24, 20)).toBeGreaterThan(alphaAt(result, 20, 20) + 12);
    expect(alphaAt(result, 60, 60)).toBeLessThan(0.45 * 255);
  });

  it("빈틈없이 불투명한 그림도 깨지지 않고 결과가 결정적이다", () => {
    const solid = { width: 24, height: 16, data: new Uint8ClampedArray(24 * 16 * 4).fill(200) };
    const first = run({}, solid), second = run({}, solid);
    expect(Array.from(first.data)).toEqual(Array.from(second.data));
    expect(first.data.every((value) => Number.isFinite(value))).toBe(true);
    expect(alphaAt(first, 12, 8)).toBeGreaterThan(0);
  });
});
