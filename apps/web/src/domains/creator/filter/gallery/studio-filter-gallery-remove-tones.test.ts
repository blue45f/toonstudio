/**
 * 필터 갤러리 · 톤 지우기(noise.remove-tones) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(노이즈 분류에서 스마트 스무딩 바로 앞), 시드 무관, 작은 그림·양 끝 값, 명세 범위로 읽기, context.scale.
 * - 흰색으로·투명하게: 점 크기 이하 망점(번진 가장자리 포함)이 사라지고 선·종이는 그대로, 선에 닿은 망점과 점 크기보다 큰 점·
 *   문턱보다 밝은 점은 남는다. 투명 바탕 레이어의 망점도 지운다. 숨은 RGB 는 결과에 새지 않는다.
 * - 회색으로: 톤 영역이 점이 덮던 비율의 고른 회색 면이 되고, 선을 넘어 패널 밖으로 새지 않으며, 먼 종이는 그대로다.
 * - 슬라이더: 점 크기·문턱의 이웃한 두 칸이 점 지름·밝기 경계에서 결과를 바꾼다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect, studioFilterGalleryStackCost } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_REMOVE_TONES_EFFECTS } from "./studio-filter-gallery-remove-tones";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_REMOVE_TONES_EFFECTS[0]!;
const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

interface Scene {
  readonly image: StudioFilterGalleryImage;
  /** 0 = 종이, 1 = 망점(안티에일리어싱 포함), 2 = 선. */
  readonly truth: Uint8Array;
}

/**
 * 흰 종이에 가로선(굵기 3, y 20~22)과 세로 테두리(x 100~102), 그 왼쪽 아래에 간격 8px 격자(중심 x 14~86, y 34~82)의 반지름
 * radius 안티에일리어싱된 둥근 망점. 점은 잘리지 않고 선에서 떨어져 있다. 테두리 오른쪽은 빈 종이다.
 */
function scene(radius = 2, darkness = 1, transparentPaper = false): Scene {
  const width = 140, height = 100, data = new Uint8ClampedArray(width * height * 4), truth = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      let ink = 0;
      if ((y >= 20 && y <= 22 && x >= 5 && x < 135) || (x >= 100 && x <= 102 && y >= 20 && y < 95)) {
        ink = 1;
        truth[index] = 2;
      } else {
        const cx = Math.min(86, Math.max(14, 14 + Math.round((x - 14) / 8) * 8));
        const cy = Math.min(82, Math.max(34, 34 + Math.round((y - 34) / 8) * 8));
        const coverage = Math.min(1, Math.max(0, radius - Math.hypot(x - cx, y - cy) + 0.5));
        if (coverage > 0) {
          ink = coverage * darkness;
          truth[index] = 1;
        }
      }
      const gray = 255 * (1 - ink);
      data.set(transparentPaper ? [0, 0, 0, Math.round(255 * ink)] : [gray, gray, gray, 255], index * 4);
    }
  }
  return { image: { width, height, data }, truth };
}

const clone = (image: StudioFilterGalleryImage): StudioFilterGalleryImage =>
  ({ width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) });

function run(params: StudioFilterGalleryParams, input: StudioFilterGalleryImage, context = { seed: 7, scale: 1 }): StudioFilterGalleryImage {
  const image = clone(input);
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image;
}

const pixel = (image: StudioFilterGalleryImage, index: number): number[] => Array.from(image.data.subarray(index * 4, index * 4 + 4));

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

describe("필터 갤러리 · 톤 지우기 계약", () => {
  it("정해진 id·분류·참조를 갖고 매개변수 명세가 올바르다", () => {
    expect(effect.id).toBe("noise.remove-tones");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("noise");
    expect(effect.label).toBe("톤 지우기");
    expect(effect.references).toContain("https://help.clip-studio.com/en-us/manual_en/390_filters/Smart_Tools.htm");
    expect(effect.params.map((spec) => [spec.key, spec.control, spec.default])).toEqual([
      ["mode", "select", "white"],
      ["dotSize", "slider", 6],
      ["threshold", "slider", 128],
    ]);
  });

  it("등록부의 노이즈 분류에서 스마트 스무딩 바로 앞에 있고 스택 작업량은 기본값에서 선언 cost, 회색으로에서 실측 배율이다", () => {
    const noise = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "noise").map((candidate) => candidate.id);
    expect(noise.at(-2)).toBe("noise.remove-tones");
    expect(noise.at(-1)).toBe("noise.smart-smoothing");
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS)).toBe(effect.cost);
    expect(registered.costFor?.({ ...DEFAULTS, mode: "gray" })).toBeCloseTo(effect.cost * 2.1, 9);
    expect(studioFilterGalleryStackCost({ version: 1, seed: 1, entries: [{ id: effect.id, params: {} }] })).toBe(effect.cost);
  });

  it("무작위성이 없어 시드와 무관하고, 작은 그림·양 끝 값에서 던지지 않는다", () => {
    const { image } = scene();
    for (const mode of ["white", "transparent", "gray"]) {
      expect(run({ mode }, image, { seed: 991, scale: 1 }).data).toEqual(run({ mode }, image).data);
      for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
        const extras: StudioFilterGalleryParams[] = [{}, { dotSize: 1, threshold: 1 }, { dotSize: 24, threshold: 254 }];
        for (const extra of extras) {
          const tiny = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(0).map((_, i) => (i % 4 === 3 ? 255 : 40)) };
          expect(run({ mode, ...extra }, tiny).data).toHaveLength(width * height * 4);
        }
      }
    }
  });

  it("명세와 같은 최소·최대·기본값으로 매개변수를 읽는다", () => {
    const { image } = scene();
    const read = (params: StudioFilterGalleryParams) => {
      const out = clone(image);
      effect.apply(out, params, { seed: 7, scale: 1 });
      return out.data;
    };
    const baseline = read({});
    expect(read(DEFAULTS)).toEqual(baseline);
    for (const spec of effect.params) {
      if (spec.control === "slider") {
        expect(read({ [spec.key]: spec.max + 1000 })).toEqual(read({ [spec.key]: spec.max }));
        expect(read({ [spec.key]: spec.min - 1000 })).toEqual(read({ [spec.key]: spec.min }));
        expect(read({ [spec.key]: Number.NaN })).toEqual(baseline);
      } else {
        expect(read({ [spec.key]: "목록에 없는 값" })).toEqual(baseline);
      }
    }
  });

  it("점 크기는 문서 px 이라 context.scale 을 곱한다", () => {
    const { image } = scene(3);
    expect(run({ dotSize: 3 }, image, { seed: 7, scale: 2 }).data).toEqual(run({ dotSize: 6 }, image).data);
    expect(run({}, image, { seed: 7, scale: Number.NaN }).data).toEqual(run({}, image).data);
  });
});

describe("필터 갤러리 · 톤 지우기 흰색·투명", () => {
  it("흰색으로: 망점(번진 가장자리 포함)만 흰색이 되고 선·종이는 그대로다", () => {
    const { image, truth } = scene();
    const output = run({ mode: "white" }, image);
    for (let index = 0; index < truth.length; index += 1) {
      if (truth[index] === 1) expect(pixel(output, index)).toEqual([255, 255, 255, 255]);
      else expect(pixel(output, index)).toEqual(pixel(image, index));
    }
  });

  it("투명하게: 망점 알파만 0 이 되고, 투명 바탕 레이어의 망점도 지운다", () => {
    for (const transparentPaper of [false, true]) {
      const { image, truth } = scene(2, 1, transparentPaper);
      const output = run({ mode: "transparent" }, image);
      for (let index = 0; index < truth.length; index += 1) {
        if (truth[index] === 1) expect(output.data[index * 4 + 3]).toBe(0);
        else expect(pixel(output, index)).toEqual(pixel(image, index));
      }
    }
  });

  it("선에 닿은 점, 점 크기보다 큰 점, 문턱보다 밝은 점은 남는다", () => {
    const touching = scene();
    // 가로선 바로 아래(y 23~24)에 붙은 점 하나.
    const width = touching.image.width;
    for (const [x, y] of [[50, 23], [51, 23], [50, 24], [51, 24]] as const) touching.image.data.set([0, 0, 0, 255], (y * width + x) * 4);
    expect(pixel(run({}, touching.image), 24 * width + 50)).toEqual([0, 0, 0, 255]);

    // 반지름 3 점은 문턱 160 에서 어두운 부분이 지름 7px 이다(간격 8px 이라 이웃 점과 떨어져 있다). 문턱 128 이면 가장자리
    // 픽셀(덮임 0.5, 밝기 128)이 빠져 5px 이 된다.
    const big = scene(3);
    expect(sameBytes(run({ dotSize: 6, threshold: 160 }, big.image).data, big.image.data)).toBe(true);
    expect(sameBytes(run({ dotSize: 7, threshold: 160 }, big.image).data, big.image.data)).toBe(false);

    const faint = scene(2, 0.3);
    expect(sameBytes(run({ threshold: 160 }, faint.image).data, faint.image.data)).toBe(true);
    expect(sameBytes(run({ threshold: 220 }, faint.image).data, faint.image.data)).toBe(false);
  });

  it("투명 픽셀의 숨은 RGB 는 결과에 새지 않는다", () => {
    const left = scene(2, 1, true), right = scene(2, 1, true);
    for (let offset = 0; offset < right.image.data.length; offset += 4) {
      if (right.image.data[offset + 3] === 0) right.image.data.set([255, 0, 255], offset);
    }
    for (const mode of ["white", "transparent", "gray"]) {
      const a = run({ mode }, left.image), b = run({ mode }, right.image);
      for (let offset = 0; offset < a.data.length; offset += 4) {
        expect(a.data[offset + 3]).toBe(b.data[offset + 3]);
        if (a.data[offset + 3] === 0) continue;
        expect([a.data[offset], a.data[offset + 1], a.data[offset + 2]]).toEqual([b.data[offset], b.data[offset + 1], b.data[offset + 2]]);
      }
    }
  });
});

describe("필터 갤러리 · 톤 지우기 회색", () => {
  it("톤 영역은 점이 덮던 비율의 고른 회색 면이 되고 선과 테두리 밖 종이는 그대로다", () => {
    const { image, truth } = scene(2);
    const output = run({ mode: "gray" }, image);
    // 원본 영역 한가운데 8×8 한 칸의 평균 밝기가 기대 회색이다.
    let sum = 0;
    for (let y = 50; y < 58; y += 1) for (let x = 42; x < 50; x += 1) sum += image.data[(y * image.width + x) * 4]!;
    const expected = sum / 64;
    // 영역 가장자리에서 2 × 점 크기(12px) 넘게 들어온 안쪽. 열린 가장자리(테두리 없는 쪽)는 톤 영역이 종이로 12px 번져 옅어진다.
    for (let y = 46; y < 74; y += 1) {
      for (let x = 30; x < 70; x += 1) {
        const value = output.data[(y * image.width + x) * 4]!;
        expect(Math.abs(value - expected), `(${x}, ${y})`).toBeLessThanOrEqual(6);
      }
    }
    for (let index = 0; index < truth.length; index += 1) {
      const x = index % image.width;
      if (truth[index] === 2 || x > 102) expect(pixel(output, index)).toEqual(pixel(image, index));
    }
  });

  it("투명 바탕 레이어의 톤도 불투명한 회색 면이 된다", () => {
    const { image } = scene(2, 1, true);
    const output = run({ mode: "gray" }, image);
    const center = 60 * image.width + 50;
    expect(output.data[center * 4 + 3]).toBe(255);
    expect(output.data[center * 4]).toBeGreaterThan(150);
    expect(output.data[center * 4]).toBeLessThan(250);
  });
});

describe("필터 갤러리 · 톤 지우기 슬라이더", () => {
  it("점 크기는 점 지름(반지름 2 → 약 5px) 경계에서, 문턱은 점 밝기 경계에서 결과를 바꾼다", () => {
    const { image } = scene(2);
    const outputs = Array.from({ length: 24 }, (_, index) => run({ dotSize: index + 1 }, image).data);
    const changes = outputs.slice(1).filter((data, index) => !sameBytes(data, outputs[index]!)).length;
    expect(changes).toBeGreaterThan(0);
    expect(sameBytes(outputs[0]!, image.data)).toBe(true);
    expect(sameBytes(outputs[23]!, image.data)).toBe(false);
    const faint = scene(2, 0.5);
    expect(sameBytes(run({ threshold: 100 }, faint.image).data, faint.image.data)).toBe(true);
    expect(sameBytes(run({ threshold: 200 }, faint.image).data, faint.image.data)).toBe(false);
  });
});
