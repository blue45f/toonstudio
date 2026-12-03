/**
 * 필터 갤러리 · CSP 왜곡 네 가지(핀치·소용돌이·파문·어안 렌즈) 시험.
 *
 * CSP 사용 설명서 Distort 의 공개 설명을 기능으로 보고: 핀치 양수는 가운데로 오므리고 음수는 부풀리는지, 소용돌이는 양수에서 시계 반대
 * 방향으로 돌고 당기기로 안쪽이 빨려 드는지, 파문은 고리마다 회전 방향이 바뀌는지, 어안 렌즈는 가운데를 키우고 범위 밖을 투명하게
 * 하는지, 범위·반지름·모양·중심이 곡면과 같은 뜻인지, 범위 밖 바이트와 투명 픽셀의 숨은 RGB 를 지키는지 본다.
 */
import { describe, expect, it } from "vitest";

import { studioFilterGalleryPickPairs } from "./studio-filter-gallery-center-pick";
import { STUDIO_FILTER_GALLERY_RADIAL_WARP_EFFECTS } from "./studio-filter-gallery-radial-warp";
import { sampleBilinear, sampleBilinearPremultiplied } from "./studio-filter-gallery-kernel-utils";
import { STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS } from "./studio-filter-gallery-mesh-distort";
import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const [pinch, twirl, ripple, fisheye] = STUDIO_FILTER_GALLERY_RADIAL_WARP_EFFECTS as [
  StudioFilterGalleryEffectDef, StudioFilterGalleryEffectDef, StudioFilterGalleryEffectDef, StudioFilterGalleryEffectDef,
];
const S = 96;

function paint(rgba: (x: number, y: number) => readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y += 1) for (let x = 0; x < S; x += 1) data.set(rgba(x, y), (y * S + x) * 4);
  return { width: S, height: S, data };
}

/** R = 가로 위치, G = 세로 위치 기울기(불투명). */
const RAMP = paint((x, y) => [(x * 255) / (S - 1), (y * 255) / (S - 1), 128, 255]);
/** 투명 바탕의 빨간 고리 선화(반지름 약 29 px). 투명 픽셀의 숨은 RGB 는 쓰레기 값이다. */
const RING = paint((x, y) => {
  const distance = Math.abs(Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) - S * 0.3);
  const alpha = distance < 2 ? 255 : distance < 4 ? Math.round((255 * (4 - distance)) / 2) : 0;
  return alpha === 0 ? [(x * 37) & 255, (y * 91) & 255, ((x ^ y) * 13) & 255, 0] : [200, 30, 40, alpha];
});

function run(effect: StudioFilterGalleryEffectDef, params: StudioFilterGalleryParams, source = RAMP): Uint8ClampedArray {
  const defaults = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default])) as StudioFilterGalleryParams;
  const image = { ...source, data: source.data.slice() };
  effect.apply(image, { ...defaults, ...params }, { seed: 1, scale: 1 });
  return image.data;
}

const at = (data: Uint8ClampedArray, x: number, y: number, channel: number): number => data[(y * S + x) * 4 + channel]!;
/** 가운데 줄에서 ±10 px 의 R 차이(원본은 약 53.7). 작으면 가운데가 커졌고, 크면 오므라들었다. */
const redSpan = (data: Uint8ClampedArray): number => at(data, S / 2 + 10, S / 2, 0) - at(data, S / 2 - 10, S / 2, 0);
/** 가운데(48, 48)에서 픽셀 중심까지 거리. */
const fromCenter = (x: number, y: number): number => Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2);

describe("필터 갤러리 · CSP 핀치·소용돌이·파문·어안 렌즈 계약", () => {
  it("정해진 id·분류·매개변수로 기하 왜곡 바로 뒤에 오고, 범위 매개변수는 곡면과 같으며 중심은 끌 수 있는 쌍이다", () => {
    expect(STUDIO_FILTER_GALLERY_RADIAL_WARP_EFFECTS.map((effect) => effect.id)).toEqual([
      "distort.pinch", "distort.twirl", "distort.ripple", "distort.fisheye",
    ]);
    const area = ["area", "radius", "shape", "centerX", "centerY"];
    expect(pinch.params.map((spec) => spec.key)).toEqual(["strength", ...area]);
    expect(twirl.params.map((spec) => spec.key)).toEqual(["twist", "tension", ...area]);
    expect(ripple.params.map((spec) => spec.key)).toEqual(["rotation", "waves", ...area]);
    expect(fisheye.params.map((spec) => spec.key)).toEqual(["distortion", ...area]);
    const curved = STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS[0]!;
    for (const effect of STUDIO_FILTER_GALLERY_RADIAL_WARP_EFFECTS) {
      expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
      expect(effect.category).toBe("distort");
      expect(effect.params.slice(-5)).toEqual(curved.params.slice(-5));
      expect(studioFilterGalleryPickPairs(effect, {}).map((pair) => [pair.x.key, pair.y.key])).toEqual([["centerX", "centerY"]]);
    }
    const ids = STUDIO_FILTER_GALLERY_EFFECTS.map((effect) => effect.id);
    expect(ids.indexOf("distort.pinch")).toBe(ids.indexOf("distort.geometric") + 1);
    expect(ids.indexOf("distort.fisheye")).toBe(ids.indexOf("distort.pinch") + 3);
  });

  it("세기·비틀기·당기기·회전이 0 이면 그대로이고, 어안 렌즈 왜곡 0 은 렌즈 안은 그대로·밖은 투명이다", () => {
    expect(Array.from(run(pinch, { strength: 0 }))).toEqual(Array.from(RAMP.data));
    expect(Array.from(run(twirl, { twist: 0, tension: 0 }))).toEqual(Array.from(RAMP.data));
    expect(Array.from(run(ripple, { rotation: 0 }))).toEqual(Array.from(RAMP.data));
    const lens = run(fisheye, { distortion: 0 });
    for (let y = 0; y < S; y += 1) {
      for (let x = 0; x < S; x += 1) {
        const offset = (y * S + x) * 4;
        const expected = fromCenter(x, y) < S / 2 ? Array.from(RAMP.data.subarray(offset, offset + 4)) : [0, 0, 0, 0];
        expect(Array.from(lens.subarray(offset, offset + 4))).toEqual(expected);
      }
    }
  });

  it("투명 픽셀의 숨은 RGB 는 결과 색에 섞이지 않는다", () => {
    for (const effect of STUDIO_FILTER_GALLERY_RADIAL_WARP_EFFECTS) {
      const data = run(effect, { area: "radius", radius: 45 }, RING);
      let partial = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        if (data[offset + 3]! === 0) continue;
        expect([data[offset], data[offset + 1], data[offset + 2]]).toEqual([200, 30, 40]);
        if (data[offset + 3]! < 255) partial += 1;
      }
      expect(partial).toBeGreaterThan(0);
    }
  });

  it("반지름·모양·중심으로 정한 범위 밖은 바이트 그대로이고(어안 렌즈는 투명), 경계에서 이음매가 없다", () => {
    for (const effect of [pinch, twirl, ripple]) {
      // 반지름 40% = 38.4 px. 고리(약 29 px)는 범위 안이고, 범위 밖 투명 픽셀의 숨은 RGB 까지 그대로다.
      const data = run(effect, { area: "radius", radius: 40, ...(effect === ripple ? { rotation: 60 } : {}) }, RING);
      let changed = 0;
      for (let y = 0; y < S; y += 1) {
        for (let x = 0; x < S; x += 1) {
          const offset = (y * S + x) * 4;
          const same = [0, 1, 2, 3].every((channel) => data[offset + channel] === RING.data[offset + channel]);
          if (fromCenter(x, y) >= 38.4) expect(same).toBe(true);
          else if (!same) changed += 1;
        }
      }
      expect(changed).toBeGreaterThan(50);
      // 그림 전체 범위의 경계 바로 안(가운데에서 45.5 px)은 원본과 거의 같다.
      const whole = run(effect, effect === pinch ? { strength: 100 } : {});
      expect(Math.abs(at(whole, 93, 48, 0) - at(RAMP.data, 93, 48, 0))).toBeLessThanOrEqual(2);
      expect(Math.abs(at(whole, 48, 93, 1) - at(RAMP.data, 48, 93, 1))).toBeLessThanOrEqual(2);
    }
    // 중심을 왼쪽(30%)으로 옮기면 오른쪽 절반은 범위 밖이다. 모양 +50% 는 가로 반지름을 절반으로 좁힌다.
    const left = run(pinch, { strength: 100, area: "radius", radius: 30, centerX: 30 });
    expect(at(left, 70, 48, 0)).toBe(at(RAMP.data, 70, 48, 0));
    expect(at(left, 35, 48, 0)).not.toBe(at(RAMP.data, 35, 48, 0));
    const narrow = run(pinch, { strength: 100, area: "radius", radius: 30, shape: 50 });
    expect(at(narrow, 48 + 20, 48, 0)).toBe(at(RAMP.data, 48 + 20, 48, 0));
    expect(at(narrow, 48, 48 + 20, 1)).not.toBe(at(RAMP.data, 48, 48 + 20, 1));
    // 어안 렌즈는 범위 밖이 투명하다.
    const lens = run(fisheye, { area: "radius", radius: 30 });
    expect(at(lens, 48 + 35, 48, 3)).toBe(0);
    expect(at(lens, 48 + 20, 48, 3)).toBe(255);
  });

  it("범위가 그림을 넘어 원본 자리가 그림 밖이면 그 픽셀은 투명하다", () => {
    // 범위 중심이 왼쪽 가장자리 가운데(0, 48)이고 반지름 96 px 이다. 왼쪽 위·아래 모서리는 중심에서 반지름의 절반쯤이라 약 1.6 배 먼
    // 원본, 곧 그림 위·아래 밖을 가져온다. 오른쪽 가장자리는 범위 경계 바로 안이라 거의 제자리다.
    const data = run(pinch, { strength: 100, area: "radius", radius: 100, centerX: 0 });
    expect(at(data, 0, 0, 3)).toBe(0);
    expect(at(data, 0, S - 1, 3)).toBe(0);
    expect(at(data, S - 1, 48, 3)).toBe(255);
  });
});

describe("필터 갤러리 · 핀치", () => {
  it("세기 양수는 가운데로 오므리고 음수는 부풀리며, 그림 전체 범위의 모서리는 그대로다", () => {
    const base = redSpan(RAMP.data);
    const inward = run(pinch, { strength: 100 });
    const outward = run(pinch, { strength: -100 });
    expect(redSpan(inward) / base).toBeGreaterThan(1.5);
    expect(redSpan(outward) / base).toBeLessThan(0.6);
    for (const data of [inward, outward]) {
      expect(at(data, 1, 1, 0)).toBe(at(RAMP.data, 1, 1, 0));
      expect(at(data, S - 2, S - 2, 1)).toBe(at(RAMP.data, S - 2, S - 2, 1));
    }
    // 가장 센 값에서도 가운데 줄의 R 은 왼쪽에서 오른쪽으로 줄곧 커진다(거리 순서가 뒤집히지 않음).
    for (const data of [inward, outward]) {
      for (let x = 1; x < S; x += 1) expect(at(data, x, 48, 0)).toBeGreaterThanOrEqual(at(data, x - 1, 48, 0));
    }
  });
});

describe("필터 갤러리 · 소용돌이", () => {
  it("비틀기 양수는 화면에서 시계 반대 방향으로, 음수는 시계 방향으로 돌고, 가운데로 당기기는 안쪽을 오므린다", () => {
    // 가운데 오른쪽 자리(52, 48)에 시계 반대 방향으로 돌면 아래쪽(G 가 큰) 원본이, 시계 방향이면 위쪽 원본이 온다.
    const source = at(RAMP.data, 52, 48, 1);
    expect(at(run(twirl, { twist: 90 }), 52, 48, 1)).toBeGreaterThan(source + 5);
    expect(at(run(twirl, { twist: -90 }), 52, 48, 1)).toBeLessThan(source - 5);
    expect(redSpan(run(twirl, { twist: 0, tension: 100 })) / redSpan(RAMP.data)).toBeGreaterThan(1.5);
  });
});

describe("필터 갤러리 · 파문", () => {
  it("가운데에서 퍼지는 고리마다 회전 방향이 바뀐다", () => {
    // 물결 2 개: r ≈ 0.11 고리는 시계 반대 방향(아래쪽 원본), r ≈ 0.36 고리는 시계 방향(위쪽 원본)으로 돈다.
    const data = run(ripple, { rotation: 60, waves: 2 });
    expect(at(data, 53, 48, 1)).toBeGreaterThan(at(RAMP.data, 53, 48, 1) + 5);
    expect(at(data, 65, 48, 1)).toBeLessThan(at(RAMP.data, 65, 48, 1) - 5);
  });
});

describe("필터 갤러리 · 어안 렌즈", () => {
  it("가운데를 키우고, 그림 전체 범위면 그림에 내접한 원 밖(모서리)이 투명하다", () => {
    const data = run(fisheye, { distortion: 100 });
    expect(redSpan(data) / redSpan(RAMP.data)).toBeLessThan(0.5);
    expect(at(data, 0, 0, 3)).toBe(0);
    expect(at(data, S - 1, S - 1, 3)).toBe(0);
    expect(at(data, 48, 48, 3)).toBe(255);
  });
});

describe("필터 갤러리 · 알파 곱 쌍선형 표본", () => {
  it("불투명 그림에서는 sampleBilinear 와 같고, 투명 이웃의 숨은 RGB 는 섞지 않는다", () => {
    const straight = new Float32Array(4), premultiplied = new Float32Array(4);
    for (const [x, y] of [[0, 0], [10.25, 3.5], [47.9, 60.1], [-3, 100], [94.6, 94.6]] as const) {
      sampleBilinear(RAMP.data, S, S, x, y, straight);
      sampleBilinearPremultiplied(RAMP.data, S, S, x, y, premultiplied);
      for (let channel = 0; channel < 4; channel += 1) expect(premultiplied[channel]).toBeCloseTo(straight[channel]!, 4);
    }
    const half = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0]);
    sampleBilinearPremultiplied(half, 2, 1, 0.5, 0, premultiplied);
    expect(Array.from(premultiplied)).toEqual([255, 0, 0, 127.5]);
    sampleBilinearPremultiplied(half, 2, 1, 1, 0, premultiplied);
    expect(Array.from(premultiplied)).toEqual([0, 0, 0, 0]);
  });
});
