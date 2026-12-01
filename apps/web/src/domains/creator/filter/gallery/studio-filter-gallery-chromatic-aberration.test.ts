/**
 * 필터 갤러리 · 색수차(distort.chromatic-aberration) 시험.
 *
 * - 명세 계약(id·분류·공개 참조 주소·매개변수 격자·작업량)과 결정성.
 * - 이동: 빨강은 각도 방향으로, 파랑은 반대로 거리만큼 정확히 밀리고 초록·알파는 그대로다(정수 이동은 쌍선형도 원본 값 그대로).
 * - 확대: 세기의 부호가 색 순서다(빨강과 파랑 표본 자리를 맞바꾼다). 원근: 감쇠의 맑은 영역 안은 바이트까지 그대로이고 전환이
 *   클수록 경계가 또렷하다. 전환·감쇠의 이웃 칸은 서로 다른 그림을 낸다.
 * - 알파 규칙: 결과 알파 = 세 채널 덮임 중 최댓값, 각 색 = 채널 값 × 채널 덮임 ÷ 결과 알파. 투명 바탕 위 흰 사각형은 빨강·파랑
 *   테두리가 그림 밖으로 번진다. 숨은 RGB 는 쓰지 않는다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_CHROMATIC_ABERRATION_EFFECTS } from "./studio-filter-gallery-chromatic-aberration";
import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

function effect(): StudioFilterGalleryEffectDef {
  const found = STUDIO_FILTER_GALLERY_CHROMATIC_ABERRATION_EFFECTS.find((candidate) => candidate.id === "distort.chromatic-aberration");
  if (!found) throw new Error("효과 없음: distort.chromatic-aberration");
  return found;
}

const defaults = (target: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(target.params.map((spec) => [spec.key, spec.default]));

/** 채널마다 다른 결이 있는 불투명 그림. sameRedBlue 면 빨강과 파랑 채널이 같은 값이다. */
function textured(width: number, height: number, sameRedBlue = false): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const red = (x * 37 + y * 11 + ((x * y) % 7) * 19) % 256;
      data.set([red, (x * 13 + y * 41 + ((x + 2 * y) % 5) * 29) % 256, sameRedBlue ? red : (x * 7 + y * 23 + ((3 * x + y) % 9) * 17) % 256, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** 투명 바탕(숨은 RGB = hidden) 가운데 불투명 사각형 [x0, x1) × [y0, y1). */
function square(width: number, height: number, rect: readonly [number, number, number, number], rgb: readonly number[], hidden: readonly number[] = [0, 0, 0]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inside = x >= rect[0] && x < rect[1] && y >= rect[2] && y < rect[3];
      data.set(inside ? [...rgb, 255] : [...hidden, 0], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams = {}, scale = 1): Uint8ClampedArray {
  const target = effect();
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  target.apply(copy, { ...defaults(target), ...params }, { seed: 5, scale });
  return copy.data;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

const pixel = (data: Uint8ClampedArray, width: number, x: number, y: number): number[] =>
  Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

describe("색수차 · 명세 계약", () => {
  it("distort 분류의 안정 id·한글 이름·공개 참조 주소와 격자 위 기본값을 갖고 등록부에 있다", () => {
    const target = effect();
    expect(target.id).toBe("distort.chromatic-aberration");
    expect(isStudioFilterGalleryEffectId(target.id)).toBe(true);
    expect(target.category).toBe("distort");
    expect(target.label).toMatch(/[가-힣]/u);
    expect(target.description).toMatch(/[가-힣]/u);
    expect(target.references).toEqual(expect.arrayContaining([
      "https://help.procreate.com/procreate/handbook/adjustments/chromatic-aberration",
      "https://ibispaint.com/lecture/index.jsp?no=88",
    ]));
    expect(findStudioFilterGalleryEffect(target.id)).toBe(target);
    expect(target.params.map((spec) => spec.key)).toEqual(["mode", "strength", "centerX", "centerY", "transition", "falloff", "angle", "distance", "backdrop"]);
    for (const spec of target.params) {
      expect(spec.label).toMatch(/[가-힣]/u);
      if (spec.control === "slider") expect(Number.isInteger((spec.default - spec.min) / spec.step)).toBe(true);
    }
    const selects = target.params.filter((spec) => spec.control === "select");
    expect(selects.map((spec) => [spec.key, spec.control === "select" ? spec.options.map((option) => option.value) : []])).toEqual([
      ["mode", ["perspective", "zooming", "moving"]],
      ["backdrop", ["paper", "light"]],
    ]);
    expect(defaults(target)["backdrop"]).toBe("paper");
    expect(target.cost).toBeGreaterThan(0);
  });

  it("같은 입력·매개변수면 같은 바이트를 내고 기본값으로 그림을 바꾼다", () => {
    const image = textured(96, 72);
    for (const mode of ["perspective", "zooming", "moving"]) {
      expect(sameBytes(run(image, { mode }), run(image, { mode })), mode).toBe(true);
      expect(sameBytes(run(image, { mode }), image.data), mode).toBe(false);
    }
  });
});

describe("색수차 · 이동", () => {
  it("빨강은 각도 방향으로, 파랑은 반대쪽으로 거리만큼 밀리고 초록·알파는 그대로다", () => {
    const width = 40, height = 30, image = textured(width, height);
    for (const [angle, dx, dy] of [[0, 3, 0], [90, 0, 3], [180, -3, 0], [270, 0, -3]] as const) {
      const out = run(image, { mode: "moving", angle, distance: 3 });
      for (let y = 3; y < height - 3; y += 1) {
        for (let x = 3; x < width - 3; x += 1) {
          const at = (y * width + x) * 4;
          expect(out[at], `${angle}° 빨강 ${x},${y}`).toBe(image.data[((y - dy) * width + x - dx) * 4]);
          expect(out[at + 1]).toBe(image.data[at + 1]);
          expect(out[at + 2], `${angle}° 파랑 ${x},${y}`).toBe(image.data[((y + dy) * width + x + dx) * 4 + 2]);
          expect(out[at + 3]).toBe(255);
        }
      }
    }
  });

  it("거리는 문서 px 이라 context.scale 2 의 거리 2 는 context.scale 1 의 거리 4 와 같고, 거리 0 은 그대로다", () => {
    const image = textured(32, 24);
    expect(sameBytes(run(image, { mode: "moving", distance: 2, angle: 33 }, 2), run(image, { mode: "moving", distance: 4, angle: 33 }, 1))).toBe(true);
    expect(sameBytes(run(image, { mode: "moving", distance: 0 }), image.data)).toBe(true);
  });
});

describe("색수차 · 확대·원근", () => {
  it("세기 0 은 그대로이고, 세기의 부호를 바꾸면 빨강과 파랑의 표본 자리가 맞바뀐다(색 순서)", () => {
    const image = textured(48, 36, true);
    for (const mode of ["zooming", "perspective"]) {
      expect(sameBytes(run(image, { mode, strength: 0 }), image.data), mode).toBe(true);
      const positive = run(image, { mode, strength: 70, centerX: 30, centerY: 60 });
      const negative = run(image, { mode, strength: -70, centerX: 30, centerY: 60 });
      for (let offset = 0; offset < positive.length; offset += 4) {
        expect(negative[offset], mode).toBe(positive[offset + 2]);
        expect(negative[offset + 2], mode).toBe(positive[offset]);
      }
    }
  });

  it("확대 세기 +100 은 빨강 평면을 초점에서 약 (1 + 4%) 배 바깥으로, 파랑을 약 (1 − 4%) 배 안쪽으로 옮기고 −100 은 반대다", () => {
    // 검은 그림, 초점(가운데)에서 오른쪽으로 150.5px 떨어진 흰 5×5 점. 빨강 사본은 150.5 / 0.96 ≈ 156.8, 파랑 사본은 150.5 / 1.04 ≈
    // 144.7 에 온다(표본을 p ∓ k(p − c) 에서 읽으므로 평면은 1 / (1 ∓ k) 배).
    const width = 400, height = 300, data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < width * height; index += 1) data[index * 4 + 3] = 255;
    for (let y = 148; y < 153; y += 1) for (let x = 348; x < 353; x += 1) data.set([255, 255, 255, 255], (y * width + x) * 4);
    const image = { width, height, data };
    const centroidX = (out: Uint8ClampedArray, channel: number): number => {
      let sum = 0, weight = 0;
      for (let y = 140; y < 161; y += 1) for (let x = 320; x < 380; x += 1) {
        const value = out[(y * width + x) * 4 + channel];
        sum += value * (x + 0.5);
        weight += value;
      }
      return sum / weight;
    };
    const dot = 350.5;
    for (const backdrop of ["paper", "light"]) {
      const positive = run(image, { mode: "zooming", strength: 100, backdrop });
      expect(centroidX(positive, 1)).toBeCloseTo(dot, 6);
      expect(centroidX(positive, 0) - dot).toBeGreaterThan(5.5);
      expect(centroidX(positive, 0) - dot).toBeLessThan(7);
      expect(dot - centroidX(positive, 2)).toBeGreaterThan(5);
      expect(dot - centroidX(positive, 2)).toBeLessThan(6.5);
      const negative = run(image, { mode: "zooming", strength: -100, backdrop });
      expect(dot - centroidX(negative, 0)).toBeGreaterThan(5);
      expect(centroidX(negative, 2) - dot).toBeGreaterThan(5.5);
    }
  });

  it("확대는 중심에서 멀수록 많이 밀려 가장자리 변화가 중심 근처보다 크다", () => {
    const width = 96, height = 72, image = textured(width, height), out = run(image, { mode: "zooming", strength: 100 });
    const change = (x0: number, x1: number, y0: number, y1: number): number => {
      let sum = 0, count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const at = (y * width + x) * 4;
          sum += Math.abs(out[at]! - image.data[at]!) + Math.abs(out[at + 2]! - image.data[at + 2]!);
          count += 1;
        }
      }
      return sum / count;
    };
    expect(change(0, 12, 0, 12)).toBeGreaterThan(change(42, 54, 30, 42) * 2);
  });

  it("원근: 감쇠의 맑은 영역 안은 바이트까지 그대로이고, 그 밖(모서리)은 바뀐다", () => {
    const width = 80, height = 80, image = textured(width, height);
    const out = run(image, { mode: "perspective", strength: 100, falloff: 60, transition: 100 });
    const farthest = Math.hypot(40, 40), clear = 0.6 * 0.85 * farthest;
    let insideChanged = 0, outsideChanged = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4, radius = Math.hypot(x + 0.5 - 40, y + 0.5 - 40);
        const changed = out[at] !== image.data[at] || out[at + 2] !== image.data[at + 2];
        if (radius < clear - 1 && changed) insideChanged += 1;
        if (radius > clear + 4 && changed) outsideChanged += 1;
      }
    }
    expect(insideChanged).toBe(0);
    expect(outsideChanged).toBeGreaterThan(100);
  });

  it("원근: 전환이 클수록 맑은 영역 바로 바깥의 효과가 커진다(경계가 또렷해진다)", () => {
    const width = 80, height = 80, image = textured(width, height);
    const ringChange = (transition: number): number => {
      const out = run(image, { mode: "perspective", strength: 100, falloff: 40, transition });
      const farthest = Math.hypot(40, 40), clear = 0.4 * 0.85 * farthest;
      let sum = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const radius = Math.hypot(x + 0.5 - 40, y + 0.5 - 40);
          if (radius < clear + 2 || radius > clear + 8) continue;
          const at = (y * width + x) * 4;
          sum += Math.abs(out[at]! - image.data[at]!) + Math.abs(out[at + 2]! - image.data[at + 2]!);
        }
      }
      return sum;
    };
    expect(ringChange(100)).toBeGreaterThan(ringChange(50));
    expect(ringChange(50)).toBeGreaterThan(ringChange(0));
  });

  it("원근의 전환·감쇠와 확대의 세기는 이웃 칸이 모두 다른 그림을 낸다", () => {
    const image = textured(64, 48), same: string[] = [];
    for (const [key, low, high, extra] of [
      ["transition", 0, 100, { mode: "perspective", strength: 100, falloff: 30 }],
      ["falloff", 0, 100, { mode: "perspective", strength: 100, transition: 60 }],
      ["strength", -100, 100, { mode: "zooming" }],
    ] as const) {
      let previous = run(image, { ...extra, [key]: low });
      for (let value = low + 1; value <= high; value += 1) {
        const out = run(image, { ...extra, [key]: value });
        if (sameBytes(previous, out)) same.push(`${key} ${value - 1}=${value}`);
        previous = out;
      }
    }
    expect(same).toEqual([]);
  });
});

describe("색수차 · 알파 규칙", () => {
  it("빛 바탕: 투명 바탕의 흰 사각형은 빨강 덮임만 남은 쪽이 빨강, 파랑만 남은 쪽이 파랑 테두리가 되고 결과 알파는 세 덮임 중 최댓값이다", () => {
    const width = 30, height = 20, image = square(width, height, [10, 20, 5, 15], [255, 255, 255]);
    const out = run(image, { mode: "moving", angle: 0, distance: 2, backdrop: "light" });
    // 빨강 평면은 오른쪽으로 2px: x 20·21 은 빨강만 덮인다.
    expect(pixel(out, width, 20, 10)).toEqual([255, 0, 0, 255]);
    expect(pixel(out, width, 21, 10)).toEqual([255, 0, 0, 255]);
    // 파랑 평면은 왼쪽으로 2px: x 8·9 는 파랑만 덮인다.
    expect(pixel(out, width, 8, 10)).toEqual([0, 0, 255, 255]);
    expect(pixel(out, width, 9, 10)).toEqual([0, 0, 255, 255]);
    // 사각형 가운데는 세 채널이 모두 덮여 흰색, 왼쪽 가장자리 두 줄은 빨강이 빠져 청록, 오른쪽 두 줄은 파랑이 빠져 노랑이다.
    expect(pixel(out, width, 15, 10)).toEqual([255, 255, 255, 255]);
    expect(pixel(out, width, 10, 10)).toEqual([0, 255, 255, 255]);
    expect(pixel(out, width, 19, 10)).toEqual([255, 255, 0, 255]);
    // 어느 채널도 닿지 않는 곳은 바이트까지 그대로다.
    expect(pixel(out, width, 3, 10)).toEqual(pixel(image.data, width, 3, 10));
    expect(pixel(out, width, 15, 2)).toEqual(pixel(image.data, width, 15, 2));
  });

  it("종이 바탕(기본): 투명 바탕의 검은 선화는 덮이지 않은 채널이 흰 종이라 빨강·청록·노랑·파랑 테두리가 생긴다", () => {
    const width = 30, height = 20, image = square(width, height, [10, 20, 5, 15], [0, 0, 0]);
    const out = run(image, { mode: "moving", angle: 0, distance: 2 });
    // 빨강 평면(빨강을 빨아들이는 잉크)만 오른쪽으로 2px 넘어간 x 20·21 은 청록, 파랑 평면만 왼쪽으로 넘어간 x 8·9 는 노랑이다.
    expect(pixel(out, width, 20, 10)).toEqual([0, 255, 255, 255]);
    expect(pixel(out, width, 21, 10)).toEqual([0, 255, 255, 255]);
    expect(pixel(out, width, 8, 10)).toEqual([255, 255, 0, 255]);
    expect(pixel(out, width, 9, 10)).toEqual([255, 255, 0, 255]);
    // 안쪽 가장자리: 빨강 평면이 빠진 왼쪽 두 줄은 빨강, 파랑 평면이 빠진 오른쪽 두 줄은 파랑, 가운데는 검정 그대로다.
    expect(pixel(out, width, 10, 10)).toEqual([255, 0, 0, 255]);
    expect(pixel(out, width, 19, 10)).toEqual([0, 0, 255, 255]);
    expect(pixel(out, width, 15, 10)).toEqual([0, 0, 0, 255]);
    expect(pixel(out, width, 3, 10)).toEqual(pixel(image.data, width, 3, 10));
    // 빛 바탕은 같은 선화에서 색 없는 검은 겹선만 낸다(색 테두리가 없다).
    const light = run(image, { mode: "moving", angle: 0, distance: 2, backdrop: "light" });
    for (let offset = 0; offset < light.length; offset += 4) {
      if (light[offset + 3] === 0) continue;
      expect([light[offset], light[offset + 1], light[offset + 2]]).toEqual([0, 0, 0]);
    }
  });

  it("종이 바탕: 색 잉크(빨강)는 빨강 채널을 빨아들이지 않으므로 어디서도 검은 겹선이 생기지 않는다(빛 바탕은 생긴다)", () => {
    const width = 40, height = 30, image = square(width, height, [12, 28, 8, 22], [255, 0, 0]);
    const cases: readonly StudioFilterGalleryParams[] = [{ mode: "moving", angle: 30, distance: 3 }, { mode: "zooming", strength: 100, centerX: 10, centerY: 10 }];
    for (const params of cases) {
      const paper = run(image, params);
      let covered = 0;
      for (let offset = 0; offset < paper.length; offset += 4) {
        if (paper[offset + 3] === 0) continue;
        covered += 1;
        expect(paper[offset], JSON.stringify(params)).toBe(255);
      }
      expect(covered).toBeGreaterThan(16 * 14);
      const light = run(image, { ...params, backdrop: "light" });
      let ghosts = 0;
      for (let offset = 0; offset < light.length; offset += 4) if (light[offset + 3] > 0 && light[offset] === 0) ghosts += 1;
      expect(ghosts, JSON.stringify(params)).toBeGreaterThan(0);
    }
  });

  it("불투명한 그림은 종이·빛 바탕 결과가 같다(반올림 1 안)", () => {
    const image = textured(48, 36);
    const cases: readonly StudioFilterGalleryParams[] = [{}, { mode: "zooming", strength: -60 }, { mode: "moving", distance: 7, angle: 100 }];
    for (const params of cases) {
      const paper = run(image, params), light = run(image, { ...params, backdrop: "light" });
      let worst = 0;
      for (let index = 0; index < paper.length; index += 1) worst = Math.max(worst, Math.abs(paper[index] - light[index]));
      expect(worst, JSON.stringify(params)).toBeLessThanOrEqual(1);
    }
  });

  it("불투명한 그림은 모든 방식에서 알파가 그대로 255 다(그림 밖은 가장자리 반복)", () => {
    const image = textured(48, 36);
    const cases: readonly StudioFilterGalleryParams[] = [
      { mode: "perspective", strength: -100 }, { mode: "zooming", strength: 100, centerX: 0, centerY: 100 }, { mode: "moving", distance: 100, angle: 225 },
    ];
    for (const params of cases) {
      const out = run(image, params);
      for (let offset = 3; offset < out.length; offset += 4) expect(out[offset]).toBe(255);
    }
  });

  it("투명 픽셀의 숨은 RGB 만 다른 두 그림은 보이는 결과가 같다", () => {
    const first = square(40, 30, [12, 28, 8, 22], [200, 120, 40], [0, 255, 0]);
    const second = square(40, 30, [12, 28, 8, 22], [200, 120, 40], [255, 0, 255]);
    const cases: readonly StudioFilterGalleryParams[] = [{}, { mode: "zooming", strength: -80 }, { mode: "moving", distance: 3, angle: 135 }];
    for (const params of cases) {
      const left = run(first, params), right = run(second, params);
      for (let offset = 0; offset < left.length; offset += 4) {
        expect(left[offset + 3]).toBe(right[offset + 3]);
        if (left[offset + 3] === 0) continue;
        expect(Array.from(left.subarray(offset, offset + 3))).toEqual(Array.from(right.subarray(offset, offset + 3)));
      }
    }
  });

  it("1×1·3×2 그림과 매개변수 양 끝에서도 던지지 않는다", () => {
    const target = effect();
    for (const [width, height] of [[1, 1], [3, 2], [2, 3]] as const) {
      const cases: readonly StudioFilterGalleryParams[] = [
        { mode: "perspective", strength: 100, transition: 100, falloff: 100, centerX: 0, centerY: 100 },
        { mode: "zooming", strength: -100, centerX: 100, centerY: 0 },
        { mode: "moving", distance: 100, angle: 360 },
      ];
      for (const params of cases) {
        const image = textured(width, height);
        expect(() => target.apply(image, params, { seed: 1, scale: 1 })).not.toThrow();
        expect(image.data.every((value) => Number.isFinite(value))).toBe(true);
      }
    }
  });
});
