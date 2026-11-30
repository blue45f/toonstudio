/**
 * 필터 갤러리 · 비침 무늬(texture.sheer) 시험.
 *
 * - 명세 계약, 결정성(시드와 무관), RGB·완전 투명 픽셀은 그대로 두고 알파만 줄인다.
 * - 무늬: 선은 줄 방향으로 일정하고 간격마다 되풀이, 90° 돌리면 전치, 굵기 100% 는 빈틈없이(구멍이 맞닿는 곳에 틈 없음) 뚫는다.
 * - 계단 방지: 덮인 몫의 평균이 무늬 넓이 비율(선 t, 십자 1 − (1 − t)², 사각형 t², 원 πt²/4, 육각형 t²)과 맞다.
 * - context.scale 은 간격을 문서 px → 이미지 px 로 바꾼다. 슬라이더 무효 칸: 이웃한 두 칸이 같은 그림이 되지 않는다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_SHEER_EFFECTS } from "./studio-filter-gallery-sheer";

import type {
  StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParamSpec, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

type SliderSpec = Extract<StudioFilterGalleryParamSpec, { control: "slider" }>;

const EFFECT: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_SHEER_EFFECTS[0]!;
const PATTERNS = ["cross", "line", "circle", "square", "hex"] as const;

const defaults = (): StudioFilterGalleryParams => Object.fromEntries(EFFECT.params.map((spec) => [spec.key, spec.default]));

/** 결이 있는 RGB 와 들쭉날쭉한 알파(왼쪽 위 3×3 은 완전 투명, 숨은 RGB 는 쓰레기 값). opaque 면 알파를 모두 255 로 둔다. */
function textured(width: number, height: number, opaque = false): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = (x * 37 + y * 11 + ((x * y) % 7) * 19) % 256;
      data[offset + 1] = (x * 13 + y * 41 + ((x + 2 * y) % 5) * 29) % 256;
      data[offset + 2] = (x * 7 + y * 23 + ((3 * x + y) % 9) * 17) % 256;
      data[offset + 3] = opaque ? 255 : x < 3 && y < 3 ? 0 : 60 + ((x * 29 + y * 17) % 196);
    }
  }
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, overrides: StudioFilterGalleryParams = {}, seed = 7, scale = 1): Uint8ClampedArray {
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  EFFECT.apply(copy, { ...defaults(), ...overrides }, { seed, scale });
  return copy.data;
}

const alphaAt = (data: Uint8ClampedArray, width: number, x: number, y: number): number => data[(y * width + x) * 4 + 3]!;

/** 불투명 그림에서 뚫린 몫의 평균(0~1). */
function meanPunch(data: Uint8ClampedArray): number {
  let sum = 0;
  for (let offset = 3; offset < data.length; offset += 4) sum += 1 - data[offset]! / 255;
  return sum / (data.length / 4);
}

describe("필터 갤러리 · 비침 무늬 명세", () => {
  it("id·분류·이름·매개변수 명세가 계약을 지킨다", () => {
    expect(STUDIO_FILTER_GALLERY_SHEER_EFFECTS.map((effect) => effect.id)).toEqual(["texture.sheer"]);
    expect(EFFECT.category).toBe("texture");
    expect(EFFECT.label).toBe("비침 무늬");
    expect(EFFECT.description.length).toBeGreaterThan(0);
    expect(EFFECT.references.length).toBeGreaterThan(0);
    expect(EFFECT.cost).toBeGreaterThan(0);
    expect(EFFECT.params.map((spec) => spec.key)).toEqual(["pattern", "spacing", "thickness", "angle", "amount"]);
    const pattern = EFFECT.params[0];
    expect(pattern?.control === "select" ? pattern.options.map((option) => option.value) : []).toEqual([...PATTERNS]);
    for (const spec of EFFECT.params) {
      if (spec.control !== "slider") continue;
      expect(spec.min).toBeLessThanOrEqual(spec.default);
      expect(spec.default).toBeLessThanOrEqual(spec.max);
    }
  });
});

describe("필터 갤러리 · 비침 무늬 동작", () => {
  it("같은 입력이면 같은 바이트이고 시드와 무관하다", () => {
    const image = textured(40, 30);
    for (const pattern of PATTERNS) {
      expect(run(image, { pattern })).toEqual(run(image, { pattern }));
      expect(run(image, { pattern }, 1)).toEqual(run(image, { pattern }, 99999));
    }
  });

  it("RGB 와 완전 투명 픽셀은 그대로 두고 알파는 줄이기만 한다", () => {
    const image = textured(48, 36);
    for (const pattern of PATTERNS) {
      const out = run(image, { pattern });
      let lowered = 0;
      for (let offset = 0; offset < out.length; offset += 4) {
        expect(Array.from(out.subarray(offset, offset + 3))).toEqual(Array.from(image.data.subarray(offset, offset + 3)));
        expect(out[offset + 3]!).toBeLessThanOrEqual(image.data[offset + 3]!);
        if (image.data[offset + 3] === 0) expect(out[offset + 3]).toBe(0);
        if (out[offset + 3]! < image.data[offset + 3]!) lowered += 1;
      }
      // 기본 굵기 25% 의 원은 넓이 약 5% 라 가장 적게 덮는다.
      expect(lowered, pattern).toBeGreaterThan(48 * 36 * 0.04);
    }
    expect(run(image, { amount: 0 })).toEqual(image.data);
  });

  it("선: 줄 방향으로 일정하고 간격마다 되풀이하며, 90° 돌리면 전치된다", () => {
    const image = textured(48, 48, true);
    const rows = run(image, { pattern: "line", angle: 0, spacing: 8, thickness: 30, amount: 100 });
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 48; x += 1) expect(alphaAt(rows, 48, x, y)).toBe(alphaAt(rows, 48, 0, y));
      if (y + 8 < 48) expect(alphaAt(rows, 48, 0, y)).toBe(alphaAt(rows, 48, 0, y + 8));
    }
    // 중심(24)을 지나는 선이 완전히 뚫리고, 반 간격 떨어진 줄은 그대로다(굵기 2.4px).
    expect(alphaAt(rows, 48, 0, 23)).toBeLessThan(40);
    expect(alphaAt(rows, 48, 0, 24)).toBeLessThan(40);
    expect(alphaAt(rows, 48, 0, 20)).toBe(255);
    const columns = run(image, { pattern: "line", angle: 90, spacing: 8, thickness: 30, amount: 100 });
    for (let y = 0; y < 48; y += 1) {
      for (let x = 0; x < 48; x += 1) expect(Math.abs(alphaAt(columns, 48, x, y) - alphaAt(rows, 48, y, x))).toBeLessThanOrEqual(1);
    }
  });

  it("덮인 몫의 평균이 무늬의 넓이 비율과 맞는다(계단 방지)", () => {
    const image = textured(120, 120, true);
    const t = 0.4;
    const expected: Record<(typeof PATTERNS)[number], number> = {
      line: t, cross: 1 - (1 - t) ** 2, square: t * t, circle: (Math.PI * t * t) / 4, hex: t * t,
    };
    for (const pattern of PATTERNS) {
      for (const angle of [0, 23]) {
        const punch = meanPunch(run(image, { pattern, angle, spacing: 15, thickness: 40, amount: 100 }));
        expect(Math.abs(punch - expected[pattern]), `${pattern} ${angle}°: ${punch}`).toBeLessThan(0.03);
      }
    }
  });

  it("굵기 100% 는 선·십자·사각형·육각형을 빈틈없이 뚫고, 원은 맞닿은 원 사이만 남긴다", () => {
    const image = textured(64, 48, true);
    for (const pattern of ["line", "cross", "square", "hex"] as const) {
      for (const angle of [0, 17, 45]) {
        const out = run(image, { pattern, angle, thickness: 100, amount: 100, spacing: 10 });
        expect(Math.max(...Array.from(out.filter((_, index) => index % 4 === 3))), `${pattern} ${angle}°`).toBe(0);
      }
    }
    const circles = meanPunch(run(image, { pattern: "circle", angle: 0, thickness: 100, amount: 100, spacing: 16 }));
    expect(Math.abs(circles - Math.PI / 4)).toBeLessThan(0.03);
    // 비침 정도는 덮인 곳의 알파를 그만큼 줄인다.
    const half = run(image, { pattern: "line", thickness: 100, amount: 50 });
    for (let offset = 3; offset < half.length; offset += 4) expect(half[offset]).toBe(128);
  });

  it("context.scale 은 간격을 문서 px 에서 이미지 px 로 바꾼다", () => {
    const image = textured(60, 44);
    for (const pattern of PATTERNS) {
      expect(run(image, { pattern, spacing: 9 }, 7, 2)).toEqual(run(image, { pattern, spacing: 18 }, 7, 1));
    }
  });

  it("작은 그림·모든 슬라이더 끝·모든 무늬에서 던지지 않고 RGB 를 지킨다", () => {
    for (const [width, height] of [[1, 1], [3, 2], [2, 3]] as const) {
      const tiny = textured(width, height);
      for (const pattern of PATTERNS) {
        for (const pick of ["min", "max"] as const) {
          const params: Record<string, number | string> = { pattern };
          for (const spec of EFFECT.params) if (spec.control === "slider") params[spec.key] = spec[pick];
          const out = run(tiny, params);
          for (let offset = 0; offset < out.length; offset += 4) {
            expect(Array.from(out.subarray(offset, offset + 3))).toEqual(Array.from(tiny.data.subarray(offset, offset + 3)));
          }
        }
      }
    }
  });
});

describe("필터 갤러리 · 비침 무늬 슬라이더 무효 칸", () => {
  function deadSteps(key: string, context: StudioFilterGalleryParams, image = textured(64, 48, true)): number[] {
    const spec = EFFECT.params.find((candidate): candidate is SliderSpec => candidate.key === key && candidate.control === "slider");
    if (!spec) throw new Error(`슬라이더 없음: ${key}`);
    let previous = run(image, { ...context, [key]: spec.min });
    const dead: number[] = [];
    for (let value = spec.min + spec.step; value <= spec.max; value += spec.step) {
      const next = run(image, { ...context, [key]: value });
      if (next.every((byte, index) => byte === previous[index])) dead.push(value);
      previous = next;
    }
    return dead;
  }

  it("모든 무늬에서 굵기·각도·비침 정도는 칸마다 그림이 바뀐다", () => {
    for (const pattern of PATTERNS) {
      expect(deadSteps("thickness", { pattern }), `${pattern} 굵기`).toEqual([]);
      expect(deadSteps("angle", { pattern }), `${pattern} 각도`).toEqual([]);
      expect(deadSteps("amount", { pattern }), `${pattern} 비침 정도`).toEqual([]);
    }
  });

  it("간격은 그림보다 큰 칸까지 칸마다 그림이 바뀐다", () => {
    // 간격이 그림보다 크면 무늬가 하나만 보이지만, 그 크기도 간격에 비례해 칸마다 바뀐다(굵기 25% 의 띠가 그림을 다 덮지 않는 한).
    const image = textured(160, 160, true);
    for (const pattern of PATTERNS) expect(deadSteps("spacing", { pattern, angle: 0 }, image), pattern).toEqual([]);
  });
});
