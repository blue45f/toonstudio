/**
 * 필터 갤러리 · 파형 그라데이션(render.wave-gradation) 시험.
 *
 * - 명세 계약(렌더 계열과 같은 합성 방식), 결정성(시드와 무관), 알파·투명 픽셀 숨은 RGB 보존.
 * - 모양: 평행선은 파장마다 되풀이하고 수직 방향으로 일정, 위상 180° 는 두 색을 맞바꾸고, 동심원은 중심 대칭, 방사선은 한 주기
 *   돌려도 같고 중심 부근은 중간 색으로 녹는다(계단 방지).
 * - 대비 0 은 매끈한 사인, 100 은 두 색 줄무늬. context.scale 은 파장을 문서 px → 이미지 px 로 바꾼다.
 * - 슬라이더 무효 칸: 이웃한 두 칸이 같은 그림이 되지 않는다(대비는 파장과 상관없이 칸마다 경계 폭이 바뀐다).
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_WAVE_GRADATION_EFFECTS } from "./studio-filter-gallery-wave-gradation";

import type {
  StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParamSpec, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

type SliderSpec = Extract<StudioFilterGalleryParamSpec, { control: "slider" }>;

const EFFECT: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_WAVE_GRADATION_EFFECTS[0]!;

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

const alphaOf = (data: Uint8ClampedArray): number[] => Array.from(data.filter((_, index) => index % 4 === 3));
/** 바꾸기 합성·검정→흰색이면 R 채널이 곧 그라데이션 값 × 255 다. */
const valueAt = (data: Uint8ClampedArray, width: number, x: number, y: number): number => data[(y * width + x) * 4]!;

describe("필터 갤러리 · 파형 그라데이션 명세", () => {
  it("id·분류·이름·매개변수 명세가 계약을 지키고 렌더 계열의 합성 방식을 쓴다", () => {
    expect(STUDIO_FILTER_GALLERY_WAVE_GRADATION_EFFECTS.map((effect) => effect.id)).toEqual(["render.wave-gradation"]);
    expect(EFFECT.category).toBe("render");
    expect(EFFECT.label).toBe("파형 그라데이션");
    expect(EFFECT.description.length).toBeGreaterThan(0);
    expect(EFFECT.references.length).toBe(3);
    expect(EFFECT.cost).toBeGreaterThan(0);
    expect(EFFECT.params.map((spec) => spec.key)).toEqual([
      "type", "wavelength", "count", "contrast", "phase", "angle", "centerX", "centerY", "color1", "color2", "blend",
    ]);
    for (const spec of EFFECT.params) {
      if (spec.control === "slider") {
        expect(spec.min).toBeLessThanOrEqual(spec.default);
        expect(spec.default).toBeLessThanOrEqual(spec.max);
      }
    }
    const type = EFFECT.params.find((spec) => spec.key === "type");
    expect(type?.control === "select" ? type.options.map((option) => option.value) : []).toEqual(["parallel", "concentric", "radial"]);
    const blend = EFFECT.params.find((spec) => spec.key === "blend");
    expect(blend?.control === "select" ? [blend.default, ...blend.options.map((option) => option.value)] : []).toEqual([
      "replace", "replace", "multiply", "screen", "overlay", "soft-light",
    ]);
  });
});

describe("필터 갤러리 · 파형 그라데이션 동작", () => {
  it("같은 입력이면 같은 바이트이고 시드와 무관하다", () => {
    const image = textured(40, 30);
    for (const type of ["parallel", "concentric", "radial"]) {
      expect(run(image, { type })).toEqual(run(image, { type }));
      expect(run(image, { type }, 1)).toEqual(run(image, { type }, 424242));
    }
  });

  it("기본값으로 그림을 바꾸고 알파·투명 픽셀의 숨은 RGB 는 그대로 둔다", () => {
    const image = textured(40, 30);
    for (const type of ["parallel", "concentric", "radial"]) {
      for (const blend of ["replace", "multiply", "screen", "overlay", "soft-light"]) {
        const out = run(image, { type, blend });
        expect(alphaOf(out)).toEqual(alphaOf(image.data));
        for (let offset = 0; offset < out.length; offset += 4) {
          if (image.data[offset + 3] === 0) expect(Array.from(out.subarray(offset, offset + 3))).toEqual(Array.from(image.data.subarray(offset, offset + 3)));
        }
        let changed = 0;
        for (let offset = 0; offset < out.length; offset += 1) if (out[offset] !== image.data[offset]) changed += 1;
        expect(changed, `${type}·${blend}`).toBeGreaterThan(out.length / 8);
      }
    }
  });

  it("평행선: 파장마다 되풀이하고 줄 방향으로는 일정하며, 위상 180° 는 두 색을 맞바꾼다", () => {
    const image = textured(96, 20, true);
    const out = run(image, { angle: 0, wavelength: 24, centerX: 25 });
    for (let y = 0; y < 20; y += 1) {
      for (let x = 0; x + 24 < 96; x += 1) expect(Math.abs(valueAt(out, 96, x, y) - valueAt(out, 96, x + 24, y))).toBeLessThanOrEqual(1);
      for (let x = 0; x < 96; x += 1) expect(valueAt(out, 96, x, y)).toBe(valueAt(out, 96, x, 0));
    }
    // 위상 0 의 중심(색 1 = 검정)과 반 주기 떨어진 곳(색 2 = 흰색).
    expect(valueAt(out, 96, 23, 0) + valueAt(out, 96, 24, 0)).toBeLessThan(10);
    expect(valueAt(out, 96, 11, 0) + valueAt(out, 96, 12, 0)).toBeGreaterThan(500);
    const flipped = run(image, { angle: 0, wavelength: 24, centerX: 25, phase: 180 });
    for (let x = 0; x < 96; x += 1) expect(Math.abs(valueAt(flipped, 96, x, 5) - (255 - valueAt(out, 96, x, 5)))).toBeLessThanOrEqual(1);
  });

  it("동심원은 중심 대칭이고, 방사선은 한 주기만큼 돌려도 같으며 중심 부근은 중간 색으로 녹는다", () => {
    const image = textured(64, 64, true);
    const rings = run(image, { type: "concentric", wavelength: 10, contrast: 40 });
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        expect(Math.abs(valueAt(rings, 64, x, y) - valueAt(rings, 64, 63 - x, y))).toBeLessThanOrEqual(1);
        expect(Math.abs(valueAt(rings, 64, x, y) - valueAt(rings, 64, y, x))).toBeLessThanOrEqual(1);
      }
    }
    const spokes = run(image, { type: "radial", count: 8, angle: 10, contrast: 100 });
    const turned = run(image, { type: "radial", count: 8, angle: 55, contrast: 100 });
    for (let offset = 0; offset < spokes.length; offset += 1) expect(Math.abs(spokes[offset]! - turned[offset]!)).toBeLessThanOrEqual(1);
    // 방사선 72개: 중심 둘레 픽셀은 한 픽셀 안에 여러 주기가 들어가 검정·흰색 대신 중간 색이 된다.
    const dense = run(image, { type: "radial", count: 72, contrast: 100 });
    for (const [x, y] of [[31, 31], [32, 31], [31, 32], [32, 32], [30, 32], [33, 31]] as const) {
      expect(valueAt(dense, 64, x, y)).toBeGreaterThan(80);
      expect(valueAt(dense, 64, x, y)).toBeLessThan(176);
    }
    // 바깥쪽은 대비 100 에서 거의 두 색뿐이다.
    let extreme = 0, total = 0;
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        if (Math.hypot(x + 0.5 - 32, y + 0.5 - 32) < 28) continue;
        total += 1;
        const value = valueAt(spokes, 64, x, y);
        if (value <= 8 || value >= 247) extreme += 1;
      }
    }
    expect(extreme / total).toBeGreaterThan(0.6);
  });

  it("대비 0 은 매끈한 사인 그라데이션, 100 은 1px 경계의 두 색 줄무늬다", () => {
    const image = textured(96, 8, true);
    const count = (data: Uint8ClampedArray, test: (value: number) => boolean): number => {
      let hits = 0;
      for (let x = 0; x < 96; x += 1) if (test(valueAt(data, 96, x, 0))) hits += 1;
      return hits;
    };
    const soft = run(image, { angle: 0, wavelength: 48 }), hard = run(image, { angle: 0, wavelength: 48, contrast: 100 });
    // 사인은 반 주기(24px)마다 거울 대칭이라 서로 다른 값은 반 주기 픽셀 수쯤이다.
    expect(new Set(Array.from({ length: 96 }, (_, x) => valueAt(soft, 96, x, 0))).size).toBeGreaterThan(20);
    // 사인: 한 픽셀 사이 변화가 작다(최대 기울기 π × 255 / 48 ≈ 17).
    for (let x = 1; x < 96; x += 1) expect(Math.abs(valueAt(soft, 96, x, 0) - valueAt(soft, 96, x - 1, 0))).toBeLessThanOrEqual(18);
    // 줄무늬: 경계마다 중간 값 픽셀이 한두 개뿐이다(한 주기에 경계 둘, 96px 에 4개).
    expect(count(hard, (value) => value > 8 && value < 247)).toBeLessThanOrEqual(8);
  });

  it("context.scale 은 파장을 문서 px 에서 이미지 px 로 바꾼다", () => {
    const image = textured(48, 36);
    for (const type of ["parallel", "concentric"]) {
      expect(run(image, { type, wavelength: 20 }, 7, 2)).toEqual(run(image, { type, wavelength: 40 }, 7, 1));
    }
    // 방사선 수·각도·중심(%)은 크기가 아니라 scale 과 무관하다.
    expect(run(image, { type: "radial" }, 7, 3)).toEqual(run(image, { type: "radial" }, 7, 1));
  });

  it("작은 그림·모든 슬라이더 끝·모든 종류에서 던지지 않고 알파를 지킨다", () => {
    for (const [width, height] of [[1, 1], [3, 2], [2, 3]] as const) {
      const tiny = textured(width, height);
      for (const type of ["parallel", "concentric", "radial"]) {
        for (const pick of ["min", "max"] as const) {
          const params: Record<string, number | string> = { type };
          for (const spec of EFFECT.params) if (spec.control === "slider") params[spec.key] = spec[pick];
          expect(alphaOf(run(tiny, params))).toEqual(alphaOf(tiny.data));
        }
      }
    }
  });
});

describe("필터 갤러리 · 파형 그라데이션 슬라이더 무효 칸", () => {
  function values(key: string): number[] {
    const spec = EFFECT.params.find((candidate): candidate is SliderSpec => candidate.key === key && candidate.control === "slider");
    if (!spec) throw new Error(`슬라이더 없음: ${key}`);
    const out: number[] = [];
    for (let value = spec.min; value <= spec.max; value += spec.step) out.push(value);
    return out;
  }

  function deadSteps(key: string, context: StudioFilterGalleryParams, image = textured(64, 48, true)): number[] {
    const list = values(key);
    let previous = run(image, { ...context, [key]: list[0]! });
    const dead: number[] = [];
    for (const value of list.slice(1)) {
      const next = run(image, { ...context, [key]: value });
      if (next.every((byte, index) => byte === previous[index])) dead.push(value);
      previous = next;
    }
    return dead;
  }

  it("파장·대비·위상·각도·중심은 칸마다 그림이 바뀐다", () => {
    // 파장이 그림보다 훨씬 길면 그림 안의 위치 변화가 한 주기의 작은 조각이라 이웃 칸이 같아질 수 있다(그림 크기를 넘는 값).
    // 가장 긴 파장(400px)보다 넓은 띠 그림에서는 모든 칸이 다르다.
    const strip = textured(420, 3, true);
    expect(deadSteps("wavelength", { angle: 0, centerX: 0 }, strip)).toEqual([]);
    expect(deadSteps("wavelength", { type: "concentric", centerX: 0 }, strip)).toEqual([]);
    // 대비가 높은 칸은 1px 남짓한 경계 픽셀만 조금씩 바뀐다. 45° 에서는 x + y 가 같은 픽셀의 위치가 같아 경계 위치가 몇 가지뿐이라
    // 그런 칸이 같은 그림이 될 수 있어, 위치가 고르게 퍼지는 37° 로 본다.
    for (const wavelength of [8, 48]) {
      expect(deadSteps("contrast", { wavelength, angle: 37 }, textured(96, 64, true)), `파장 ${wavelength}`).toEqual([]);
    }
    // 그림이 한 주기보다 작으면 골 근처 조각만 보여 대비를 올리면 금방 한 색으로 잘린다. 한 주기가 다 들어가는 띠 그림에서 본다.
    expect(deadSteps("contrast", { wavelength: 400, angle: 0, centerX: 0 }, strip)).toEqual([]);
    expect(deadSteps("contrast", { type: "radial" })).toEqual([]);
    expect(deadSteps("phase", {})).toEqual([]);
    expect(deadSteps("angle", {})).toEqual([]);
    expect(deadSteps("angle", { type: "radial" })).toEqual([]);
    expect(deadSteps("centerX", {})).toEqual([]);
    expect(deadSteps("centerY", { type: "concentric" })).toEqual([]);
  });

  it("방사선 수는 칸마다 그림이 바뀐다", () => {
    expect(deadSteps("count", { type: "radial" })).toEqual([]);
  });
});
