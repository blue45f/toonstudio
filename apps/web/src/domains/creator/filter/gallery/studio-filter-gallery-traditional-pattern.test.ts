/**
 * 필터 갤러리 · 전통 문양(render.traditional-pattern) 시험.
 *
 * - 계약: id·분류·참조·매개변수 명세, 등록부 순서(렌더 분류의 파형 그라데이션 뒤), 결정성(무작위 색일 때만 시드가 결과를 바꿈), 작은 그림·양 끝 값,
 *   명세 범위로 읽기, context.scale.
 * - 합성: 알파와 투명 픽셀의 숨은 RGB 는 그대로, 투명 바탕은 바탕 부분 원본 유지, 색 바꾸기 = 두 색 맞바꿈, 무작위 색은 무늬 칸마다
 *   다른 색이고 바탕은 바탕 색 그대로, 경계의 바탕 쪽 픽셀은 이웃 무늬 칸 색으로 섞인다.
 * - 기하: 바둑판은 그림 중심 모서리의 칸 크기 정사각형, 면 무늬 셋은 무늬 색이 절반, 칠보 선은 격자점 둘레 반지름 s/√2, 귀갑·삼잎·
 *   칠보는 회전 대칭(60°·60°·90°), 비늘은 120° 대칭이고 60° 면 색이 뒤집힌다, 밀도·선 굵기를 올리면 선이 늘어난다.
 * - 슬라이더: 크기·각도·밀도(청해파·귀갑)·선 굵기(선 무늬)의 이웃한 두 칸이 언제나 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect, studioFilterGalleryStackCost } from "./studio-filter-gallery-registry";
import { STUDIO_FILTER_GALLERY_TRADITIONAL_PATTERN_EFFECTS } from "./studio-filter-gallery-traditional-pattern";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

type Rgba = readonly [number, number, number, number];

const effect: StudioFilterGalleryEffectDef = STUDIO_FILTER_GALLERY_TRADITIONAL_PATTERN_EFFECTS[0]!;
const PATTERNS = ["seigaiha", "asanoha", "kikko", "shippo", "ichimatsu", "uroko", "yagasuri"] as const;
const REGION = ["ichimatsu", "uroko", "yagasuri"] as const;
const LINE = ["seigaiha", "asanoha", "kikko", "shippo"] as const;
const MOTIF = [0x22, 0x42, 0x7a] as const, GROUND = [0xf3, 0xed, 0xe0] as const;

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x + 0x5bd1, 0x27d4eb2d) ^ Math.imul(y + 0x1b87, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

function paint(width: number, height: number, color: (x: number, y: number) => Rgba): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

const flat = (width: number, height: number): StudioFilterGalleryImage => paint(width, height, () => [128, 128, 128, 255]);

/** 노이즈 섞인 사진형 그림. garbage 를 주면 일부 픽셀을 투명(숨은 RGB = garbage)·반투명으로 만든다. */
function photo(width: number, height: number, garbage?: readonly [number, number, number]): StudioFilterGalleryImage {
  return paint(width, height, (x, y) => {
    const u = x / Math.max(1, width - 1), v = y / Math.max(1, height - 1), noise = (hash(x, y, 5) - 0.5) * 40;
    const rgb: Rgba = [30 + 190 * u + noise, 40 + 180 * v - noise, 255 * hash(x, y, 9), 255];
    if (!garbage) return rgb;
    const alpha = u < 0.1 || (x + 3 * y) % 11 === 0 ? 0 : v > 0.85 ? 128 : 60 + Math.floor(195 * hash(x, y, 13));
    return alpha === 0 ? [garbage[0], garbage[1], garbage[2], 0] : [rgb[0], rgb[1], rgb[2], alpha];
  });
}

const clone = (image: StudioFilterGalleryImage): StudioFilterGalleryImage =>
  ({ width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) });

const DEFAULTS: StudioFilterGalleryParams = Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

function run(
  params: StudioFilterGalleryParams,
  input: StudioFilterGalleryImage,
  context: { seed: number; scale: number } = { seed: 7, scale: 1 },
): StudioFilterGalleryImage {
  const image = clone(input);
  effect.apply(image, { ...DEFAULTS, ...params }, context);
  return image;
}

const rgbAt = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

const isColor = (image: StudioFilterGalleryImage, index: number, color: readonly number[]): boolean =>
  image.data[index * 4] === color[0] && image.data[index * 4 + 1] === color[1] && image.data[index * 4 + 2] === color[2];

/** 무늬 색 그대로인 픽셀의 비율. */
function motifShare(image: StudioFilterGalleryImage): number {
  let count = 0;
  for (let index = 0; index < image.width * image.height; index += 1) if (isColor(image, index, MOTIF)) count += 1;
  return count / (image.width * image.height);
}

/** 무늬 색에 가까운 정도(0 = 바탕 색, 1 = 무늬 색)의 합. */
function motifWeight(image: StudioFilterGalleryImage): number {
  let total = 0;
  for (let index = 0; index < image.width * image.height; index += 1) total += (GROUND[0] - image.data[index * 4]!) / (GROUND[0] - MOTIF[0]);
  return total;
}

/** 모든 픽셀이 무늬 색인지(선이 무늬를 다 메움). */
function covered(image: StudioFilterGalleryImage): boolean {
  for (let index = 0; index < image.width * image.height; index += 1) if (!isColor(image, index, MOTIF)) return false;
  return true;
}

function maxChannelDifference(left: Uint8ClampedArray, right: Uint8ClampedArray): number {
  let worst = 0;
  for (let index = 0; index < left.length; index += 1) worst = Math.max(worst, Math.abs(left[index]! - right[index]!));
  return worst;
}

describe("필터 갤러리 · 전통 문양 계약", () => {
  it("정해진 id·분류·참조를 갖고 매개변수 명세가 올바르다", () => {
    expect(effect.id).toBe("render.traditional-pattern");
    expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
    expect(effect.category).toBe("render");
    expect(effect.label).toBe("전통 문양");
    expect(effect.references).toContain("https://medibangpaint.com/use/2018/08/wagara/");
    expect(effect.params.map((spec) => [spec.key, spec.control, spec.default])).toEqual([
      ["pattern", "select", "seigaiha"],
      ["size", "slider", 48],
      ["angle", "slider", 0],
      ["density", "slider", 4],
      ["lineWidth", "slider", 3],
      ["color1", "color", "#22427a"],
      ["color2", "color", "#f3ede0"],
      ["transparentBackground", "toggle", false],
      ["swapColors", "toggle", false],
      ["randomColors", "toggle", false],
      ["blend", "select", "replace"],
    ]);
    const pattern = effect.params[0]!;
    expect(pattern.control === "select" ? pattern.options.map((option) => option.value) : []).toEqual([...PATTERNS]);
  });

  it("등록부의 렌더 분류에서 파형 그라데이션 뒤·두 색 노이즈 앞에 있고 스택 작업량은 기본값에서 선언 cost, 삼잎·무작위 색에서 실측 배율이다", () => {
    const render = STUDIO_FILTER_GALLERY_EFFECTS.filter((candidate) => candidate.category === "render").map((candidate) => candidate.id);
    expect(render.slice(-5)).toEqual([
      "render.wave-gradation", "render.traditional-pattern", "render.two-tone-noise", "render.suminagashi", "render.rain",
    ]);
    const registered = findStudioFilterGalleryEffect(effect.id)!;
    expect(registered.costFor?.(DEFAULTS)).toBe(effect.cost);
    expect(studioFilterGalleryStackCost({ version: 1, seed: 1, entries: [{ id: effect.id, params: {} }] })).toBe(effect.cost);
    expect(registered.costFor?.({ ...DEFAULTS, pattern: "asanoha" })).toBeCloseTo(effect.cost * 1.95, 6);
    expect(registered.costFor?.({ ...DEFAULTS, pattern: "asanoha", randomColors: true })).toBeCloseTo(effect.cost * 1.95 * 1.18, 6);
    expect(registered.costFor?.({ ...DEFAULTS, pattern: "ichimatsu" })).toBe(effect.cost);
  });

  it("같은 입력에서 같은 바이트를 내고, 시드는 무작위 색일 때만 결과를 바꾼다", () => {
    const input = photo(64, 48);
    for (const pattern of PATTERNS) {
      const first = run({ pattern }, input).data;
      expect(run({ pattern }, input).data).toEqual(first);
      expect(run({ pattern }, input, { seed: 991, scale: 1 }).data).toEqual(first);
      const random = run({ pattern, randomColors: true }, input).data;
      expect(sameBytes(run({ pattern, randomColors: true }, input, { seed: 991, scale: 1 }).data, random)).toBe(false);
    }
  });

  it("1×1·2×3·3×2 그림과 매개변수 양 끝·모든 무늬에서 던지지 않는다", () => {
    const extras: StudioFilterGalleryParams[] = [{}, { size: 8, lineWidth: 20, density: 10 }, { size: 256, lineWidth: 1, density: 1, angle: 359 }];
    const toggleSets: StudioFilterGalleryParams[] = [{}, { transparentBackground: true, swapColors: true, randomColors: true }];
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const pattern of PATTERNS) {
        for (const extra of extras) {
          for (const toggles of toggleSets) {
            expect(run({ pattern, ...extra, ...toggles }, photo(width, height, [9, 9, 9])).data).toHaveLength(width * height * 4);
          }
        }
      }
    }
  });

  it("명세와 같은 최소·최대·기본값으로 매개변수를 읽는다", () => {
    const input = photo(40, 30);
    const read = (params: StudioFilterGalleryParams) => {
      const image = clone(input);
      effect.apply(image, params, { seed: 7, scale: 1 });
      return image.data;
    };
    const baseline = read({});
    expect(read(DEFAULTS)).toEqual(baseline);
    for (const spec of effect.params) {
      if (spec.control === "slider") {
        for (const pattern of PATTERNS) {
          expect(read({ pattern, [spec.key]: spec.max + 1000 })).toEqual(read({ pattern, [spec.key]: spec.max }));
          expect(read({ pattern, [spec.key]: spec.min - 1000 })).toEqual(read({ pattern, [spec.key]: spec.min }));
        }
        expect(read({ [spec.key]: Number.NaN })).toEqual(baseline);
      } else {
        expect(read({ [spec.key]: spec.control === "toggle" ? "켜짐" : "목록에 없는 값" })).toEqual(baseline);
      }
    }
  });

  it("크기·선 굵기는 문서 px 이라 context.scale 을 곱한다", () => {
    const input = photo(72, 54);
    for (const pattern of PATTERNS) {
      expect(run({ pattern, size: 20, lineWidth: 2, angle: 17 }, input, { seed: 7, scale: 2 }).data)
        .toEqual(run({ pattern, size: 40, lineWidth: 4, angle: 17 }, input).data);
    }
    expect(run({}, input, { seed: 7, scale: Number.NaN }).data).toEqual(run({}, input).data);
  });
});

describe("필터 갤러리 · 전통 문양 합성", () => {
  it("알파와 투명 픽셀의 숨은 RGB 는 바꾸지 않는다", () => {
    const input = photo(52, 40, [0, 255, 0]);
    const extras: StudioFilterGalleryParams[] = [{}, { transparentBackground: true }, { randomColors: true, blend: "overlay" }];
    for (const pattern of PATTERNS) {
      for (const extra of extras) {
        const output = run({ pattern, ...extra }, input);
        for (let offset = 0; offset < input.data.length; offset += 4) {
          expect(output.data[offset + 3]).toBe(input.data[offset + 3]);
          if (input.data[offset + 3] === 0) expect(Array.from(output.data.subarray(offset, offset + 3))).toEqual([0, 255, 0]);
        }
      }
    }
  });

  it("투명 바탕이면 바탕 부분은 원본 그대로이고 무늬만 무늬 색으로 덮는다", () => {
    const input = photo(96, 72);
    const opaque = run({ pattern: "ichimatsu", size: 24 }, input), transparent = run({ pattern: "ichimatsu", size: 24, transparentBackground: true }, input);
    let ground = 0, motif = 0;
    for (let index = 0; index < 96 * 72; index += 1) {
      if (isColor(opaque, index, GROUND)) {
        ground += 1;
        expect(Array.from(transparent.data.subarray(index * 4, index * 4 + 4))).toEqual(Array.from(input.data.subarray(index * 4, index * 4 + 4)));
      } else if (isColor(opaque, index, MOTIF)) {
        motif += 1;
        expect(isColor(transparent, index, MOTIF)).toBe(true);
      }
    }
    expect(ground).toBeGreaterThan(2000);
    expect(motif).toBeGreaterThan(2000);
  });

  it("색 바꾸기는 무늬 색과 바탕 색을 맞바꾼 것과 같다", () => {
    const input = photo(60, 44);
    for (const pattern of PATTERNS) {
      expect(run({ pattern, swapColors: true }, input).data)
        .toEqual(run({ pattern, color1: "#f3ede0", color2: "#22427a" }, input).data);
    }
  });

  it.each(REGION)("%s: 무작위 색은 무늬 칸마다 다른 색이고 바탕은 바탕 색 그대로, 경계 바탕 쪽은 이웃 무늬 칸 색으로 섞인다", (pattern) => {
    const input = flat(120, 90);
    const plain = run({ pattern, size: 30 }, input), random = run({ pattern, size: 30, randomColors: true }, input);
    const colors = new Set<string>();
    for (let index = 0; index < 120 * 90; index += 1) {
      if (isColor(plain, index, GROUND)) expect(isColor(random, index, GROUND)).toBe(true);
      else if (isColor(plain, index, MOTIF)) colors.add(Array.from(random.data.subarray(index * 4, index * 4 + 3)).join(","));
    }
    expect(colors.size).toBeGreaterThan(5);
    // 경계 바탕 쪽 픽셀(바탕 색과 무늬 색 사이)은 바탕 색과 이웃한 무늬 칸 색을 잇는 선 위에 있어야 한다.
    for (let y = 1; y < 89; y += 1) {
      for (let x = 1; x < 119; x += 1) {
        const index = y * 120 + x;
        if (isColor(plain, index, GROUND) || isColor(plain, index, MOTIF)) continue;
        const weight = (GROUND[0] - plain.data[index * 4]!) / (GROUND[0] - MOTIF[0]);
        if (weight > 0.5 || weight < 0.05) continue;
        const pixel = rgbAt(random, x, y);
        const candidates = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1], [x - 1, y - 1], [x + 1, y + 1], [x - 1, y + 1], [x + 1, y - 1]]
          .filter(([nx, ny]) => isColor(plain, ny! * 120 + nx!, MOTIF) || plain.data[(ny! * 120 + nx!) * 4]! < plain.data[index * 4]!)
          .map(([nx, ny]) => rgbAt(random, nx!, ny!));
        const explained = candidates.some((motifColor) => {
          const predicted = GROUND.map((ground, channel) => ground + (motifColor[channel]! - ground) * weight);
          return predicted.every((value, channel) => Math.abs(value - pixel[channel]!) <= 24);
        });
        expect(explained, `(${x}, ${y})`).toBe(true);
      }
    }
  });

  it("합성 방식은 렌더 계열과 같이 원본과 섞는다(곱하기는 바꾸기보다 어둡다)", () => {
    const input = flat(48, 36);
    const replace = run({ pattern: "kikko" }, input), multiply = run({ pattern: "kikko", blend: "multiply" }, input);
    expect(rgbAt(replace, 24, 18)).not.toEqual(rgbAt(multiply, 24, 18));
    let darker = 0;
    for (let index = 0; index < 48 * 36 * 4; index += 4) if (multiply.data[index]! < replace.data[index]!) darker += 1;
    expect(darker).toBeGreaterThan(48 * 36 * 0.9);
  });
});

describe("필터 갤러리 · 전통 문양 기하", () => {
  it("바둑판은 그림 중심을 모서리로 한 칸 크기 정사각형을 엇갈려 칠한다", () => {
    const output = run({ pattern: "ichimatsu", size: 16 }, flat(96, 64));
    // 중심 (48, 32) 의 오른쪽 아래 칸 [48, 64)×[32, 48) 은 (0 + 0) 짝수 칸이라 무늬 색, 그 오른쪽 칸은 바탕 색이다.
    expect(rgbAt(output, 56, 40)).toEqual([...MOTIF]);
    expect(rgbAt(output, 72, 40)).toEqual([...GROUND]);
    expect(rgbAt(output, 40, 40)).toEqual([...GROUND]);
    expect(rgbAt(output, 40, 24)).toEqual([...MOTIF]);
    // 칸 경계가 정수 자리라 모든 픽셀이 두 색 중 하나다.
    expect(motifShare(output)).toBeCloseTo(0.5, 2);
  });

  it.each(REGION)("%s 는 무늬 색이 그림의 절반쯤이다", (pattern) => {
    const output = run({ pattern, size: 20, angle: 13 }, flat(160, 120));
    expect(motifWeight(output) / (160 * 120)).toBeGreaterThan(0.46);
    expect(motifWeight(output) / (160 * 120)).toBeLessThan(0.54);
  });

  it("칠보 선은 격자점(그림 중심 기준 간격 s) 둘레 반지름 s/√2 에 있다", () => {
    const size = 40, output = run({ pattern: "shippo", size, lineWidth: 3 }, flat(120, 120));
    let checked = 0;
    for (let y = 0; y < 120; y += 1) {
      for (let x = 0; x < 120; x += 1) {
        if (!isColor(output, y * 120 + x, MOTIF)) continue;
        const u = x + 0.5 - 60, v = y + 0.5 - 60;
        let nearest = Infinity;
        for (const a of [Math.floor(u / size), Math.floor(u / size) + 1]) {
          for (const b of [Math.floor(v / size), Math.floor(v / size) + 1]) {
            nearest = Math.min(nearest, Math.abs(Math.hypot(u - a * size, v - b * size) - size / Math.SQRT2));
          }
        }
        expect(nearest).toBeLessThanOrEqual(1.5);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it.each([
    ["kikko", 60], ["asanoha", 60], ["shippo", 90], ["uroko", 120], ["ichimatsu", 180],
  ] as const)("%s 는 %i° 돌려도 같은 무늬다(그림 중심 기준)", (pattern, symmetry) => {
    const input = flat(101, 101);
    const base = run({ pattern, size: 24 }, input), turned = run({ pattern, size: 24, angle: symmetry }, input);
    expect(maxChannelDifference(base.data, turned.data)).toBeLessThanOrEqual(3);
  });

  it("비늘은 60° 돌리면 위·아래 삼각형 색이 뒤집히고, 바둑판은 90° 에서 뒤집힌다", () => {
    const input = flat(101, 101);
    for (const [pattern, angle] of [["uroko", 60], ["ichimatsu", 90]] as const) {
      const base = run({ pattern, size: 24 }, input), turned = run({ pattern, size: 24, angle }, input);
      let flipped = 0, total = 0;
      for (let index = 0; index < 101 * 101; index += 1) {
        if (isColor(base, index, MOTIF)) {
          total += 1;
          if (isColor(turned, index, GROUND)) flipped += 1;
        }
      }
      expect(flipped / total).toBeGreaterThan(0.95);
    }
  });

  it.each(["seigaiha", "kikko"] as const)("%s 는 밀도를 올리면 선이 늘어난다", (pattern) => {
    const input = flat(120, 90);
    let previous = motifWeight(run({ pattern, density: 1, lineWidth: 2 }, input));
    for (const density of [2, 4, 7, 10]) {
      const next = motifWeight(run({ pattern, density, lineWidth: 2 }, input));
      expect(next).toBeGreaterThan(previous);
      previous = next;
    }
  });

  it.each(LINE)("%s 는 선 굵기를 올리면 선이 늘어난다", (pattern) => {
    const input = flat(120, 90);
    let previous = motifWeight(run({ pattern, lineWidth: 1 }, input));
    // 청해파는 보이는 띠가 좁아 크기 48px 에서 선 굵기 약 8px 이면 다 메운다(그 뒤는 아래 슬라이더 시험이 본다).
    for (const lineWidth of [2, 3, 4, 5]) {
      const next = motifWeight(run({ pattern, lineWidth }, input));
      expect(next).toBeGreaterThan(previous);
      previous = next;
    }
  });
});

describe("필터 갤러리 · 전통 문양 슬라이더", () => {
  it("크기 8~90px·각도 0~90°·밀도(청해파·귀갑)·선 굵기(선 무늬)의 이웃한 두 칸이 언제나 다른 그림을 낸다", () => {
    // 192×144: 바둑판은 칸이 그림 절반(96px)보다 커지면, 비늘은 중심을 지나는 세 선만 남으면(약 138px) 크기가 그림을 바꾸지 못한다.
    const input = photo(192, 144);
    // 작은 크기에서 동심원·선이 칸을 다 메우면(예: 청해파 8~9px 은 고리 간격 1px 에 선 굵기 3px) 둘 다 무늬 색 한 가지라 같다.
    const sweep = (params: StudioFilterGalleryParams, key: string, low: number, high: number) => {
      let previous = run({ ...params, [key]: low }, input);
      for (let value = low + 1; value <= high; value += 1) {
        const next = run({ ...params, [key]: value }, input);
        if (!(covered(previous) && covered(next))) {
          expect(sameBytes(next.data, previous.data), `${JSON.stringify(params)} ${key} ${value - 1}→${value}`).toBe(false);
        }
        previous = next;
      }
    };
    for (const pattern of PATTERNS) {
      sweep({ pattern }, "size", 8, 90);
      sweep({ pattern }, "angle", 0, 90);
    }
    for (const pattern of ["seigaiha", "kikko"] as const) sweep({ pattern }, "density", 1, 10);
  });

  it.each(LINE)("%s 의 선 굵기는 선이 무늬를 다 메울 때까지 이웃한 두 칸이 언제나 다르고, 그 뒤로는 한 색이다", (pattern) => {
    const input = photo(96, 72);
    let previous = run({ pattern, lineWidth: 1 }, input);
    for (let lineWidth = 2; lineWidth <= 20; lineWidth += 1) {
      const next = run({ pattern, lineWidth }, input);
      if (covered(previous)) expect(covered(next), `${lineWidth}`).toBe(true);
      else expect(sameBytes(next.data, previous.data), `${lineWidth - 1}→${lineWidth}`).toBe(false);
      previous = next;
    }
  });
});
