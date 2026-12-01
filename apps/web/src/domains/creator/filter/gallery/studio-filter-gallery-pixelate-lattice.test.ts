/**
 * 필터 갤러리 · 픽셀화 격자 모자이크 4종(사각형·삼각형·육각형·점) 시험.
 *
 * - 계약: id·분류·참조(공개 강좌 주소 포함)·매개변수 명세, 결정성(시드와 무관), 작은 그림·양 끝 값, 명세 범위로 읽기, 등록부 순서.
 * - 모자이크: 출력이 같은 픽셀 묶음마다 그 색이 묶음이 덮은 입력의 알파 가중 평균(반올림 안)이고 알파는 평균 알파다. 격자 모양은
 *   묶음이 경계 상자를 채운 비율(삼각형 ≈ 0.5, 육각형 ≈ 0.75), 넓이, 각도에 따른 가로·세로 비로 구현과 따로 확인한다. 그림 중심은
 *   칸 중심(삼각형은 △ 무게중심)이라 칸 하나가 그림을 다 덮는 반경에서는 한 가지 색이 된다.
 * - 점: 칸 평균색을 그대로 쓰는 둥근 점, 부드러운 가장자리, 덮인 넓이 비, 0.5px 보다 작은 점의 넓이 비율, 육각 격자의 반 칸 어긋난
 *   줄, 바탕 네 가지의 합성 식(칸 평균색이 원본과 다른 픽셀·반투명 가장자리 포함).
 * - 투명 픽셀의 숨은 RGB 는 보이는 결과에 새지 않고, context.scale 은 크기 매개변수에 곱한다.
 * - 슬라이더: 가운데 칸 하나가 그림을 다 덮기 전까지 이웃한 두 칸이 언제나 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_PIXELATE_LATTICE_EFFECTS as EFFECTS } from "./studio-filter-gallery-pixelate-lattice";
import { STUDIO_FILTER_GALLERY_EFFECTS, findStudioFilterGalleryEffect, studioFilterGalleryStackCost } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type {
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParamSpec,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

type SliderSpec = Extract<StudioFilterGalleryParamSpec, { control: "slider" }>;
type Rgba = readonly [number, number, number, number];

const CASES = EFFECTS.map((effect) => [effect.id, effect] as const);
const BACKGROUNDS = ["transparent", "white", "black", "original"] as const;

const EXPECTED_REFERENCES: Readonly<Record<string, readonly string[]>> = {
  "pixelate.square": [
    "MediBang Paint · 모자이크(Mosaic: 2~256, 기본 16)",
    "ibisPaint X · 모자이크(Mosaic)",
    "https://medibangpaint.com/en/medibang-pro/manual/effects/mosaic/",
    "https://ibispaint.com/lecture/index.jsp?no=65",
  ],
  "pixelate.triangle": ["ibisPaint X · 삼각형 픽셀화(Triangular Pixelate)", "https://ibispaint.com/lecture/index.jsp?no=124"],
  "pixelate.hexagon": ["ibisPaint X · 육각형 픽셀화(Hexagonal Pixelate)", "https://ibispaint.com/lecture/index.jsp?no=122"],
  "pixelate.color-dots": [
    "ibisPaint X · 점(사각형)(Dots (Square))",
    "ibisPaint X · 점(육각형)(Dots (Hexagonal))",
    "https://ibispaint.com/lecture/index.jsp?no=127",
    "https://ibispaint.com/lecture/index.jsp?no=126",
  ],
};

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function paint(width: number, height: number, color: (x: number, y: number) => Rgba): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(color(x, y), (y * width + x) * 4);
  return { width, height, data };
}

/**
 * 사진형 시험 그림: 빨강·초록은 위치에 따른 기울기(칸마다 평균색이 다르다), 파랑은 픽셀 잡음. garbage 를 주면 왼쪽 띠와 격자 점은
 * 완전 투명(숨은 RGB 는 garbage), 아래 띠는 반투명, 나머지 알파는 잡음이다.
 */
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

const defaults = (effect: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(effect.params.map((spec) => [spec.key, spec.default]));

function extreme(effect: StudioFilterGalleryEffectDef, side: "min" | "max"): StudioFilterGalleryParams {
  return Object.fromEntries(effect.params.map((spec) => {
    switch (spec.control) {
      case "slider": return [spec.key, side === "min" ? spec.min : spec.max];
      case "select": return [spec.key, (side === "min" ? spec.options[0] : spec.options[spec.options.length - 1])?.value ?? spec.default];
      case "color": return [spec.key, side === "min" ? "#000000" : "#ffffff"];
      case "toggle": return [spec.key, side === "max"];
      case "text": return [spec.key, side === "min" ? "" : spec.default];
    }
  }));
}

function run(
  effect: StudioFilterGalleryEffectDef,
  params: StudioFilterGalleryParams,
  input: StudioFilterGalleryImage,
  context: { seed: number; scale: number } = { seed: 7, scale: 1 },
): StudioFilterGalleryImage {
  const image = clone(input);
  effect.apply(image, params, context);
  return image;
}

function byId(id: string): StudioFilterGalleryEffectDef {
  const effect = EFFECTS.find((candidate) => candidate.id === id);
  if (!effect) throw new Error(`효과 없음: ${id}`);
  return effect;
}

const pixel = (image: StudioFilterGalleryImage, x: number, y: number): number[] =>
  Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean => left.every((value, index) => value === right[index]);

/** 두 결과의 알파가 같고, 알파 > 0 인 픽셀의 RGB 도 같은지(숨은 RGB 만 다른 두 입력이면 숨은 색이 새지 않았는지 본다). */
function sameVisible(left: Uint8ClampedArray, right: Uint8ClampedArray): boolean {
  for (let offset = 0; offset < left.length; offset += 4) {
    if (left[offset + 3] !== right[offset + 3]) return false;
    if (left[offset + 3] === 0) continue;
    if (left[offset] !== right[offset] || left[offset + 1] !== right[offset + 1] || left[offset + 2] !== right[offset + 2]) return false;
  }
  return true;
}

const alphaSum = (image: StudioFilterGalleryImage): number => image.data.reduce((sum, value, index) => (index % 4 === 3 ? sum + value : sum), 0);

const median = (values: readonly number[]): number => [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)] ?? Number.NaN;

interface Group {
  readonly output: number[];
  count: number;
  weighted: [number, number, number];
  alpha: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** 출력 RGBA 가 같은 픽셀끼리 묶고, 묶음마다 입력의 알파 가중 색 합·알파 합·경계 상자를 모은다. */
function groupByOutput(input: StudioFilterGalleryImage, output: StudioFilterGalleryImage): Group[] {
  const groups = new Map<string, Group>();
  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      const out = pixel(output, x, y), source = pixel(input, x, y), key = out.join(",");
      let group = groups.get(key);
      if (!group) {
        group = { output: out, count: 0, weighted: [0, 0, 0], alpha: 0, minX: x, maxX: x, minY: y, maxY: y };
        groups.set(key, group);
      }
      const alpha = source[3] ?? 0;
      group.count += 1;
      group.alpha += alpha;
      for (let channel = 0; channel < 3; channel += 1) group.weighted[channel] += (source[channel] ?? 0) * alpha;
      group.minX = Math.min(group.minX, x); group.maxX = Math.max(group.maxX, x);
      group.minY = Math.min(group.minY, y); group.maxY = Math.max(group.maxY, y);
    }
  }
  return [...groups.values()];
}

/** 그림 가장자리에 닿지 않은(온전한) 묶음. */
const interior = (groups: readonly Group[], image: StudioFilterGalleryImage): Group[] =>
  groups.filter((group) => group.minX > 0 && group.minY > 0 && group.maxX < image.width - 1 && group.maxY < image.height - 1);

const fill = (group: Group): number => group.count / ((group.maxX - group.minX + 1) * (group.maxY - group.minY + 1));
const aspect = (group: Group): number => (group.maxY - group.minY + 1) / (group.maxX - group.minX + 1);

function slider(effect: StudioFilterGalleryEffectDef, key: string): SliderSpec {
  const spec = effect.params.find((candidate): candidate is SliderSpec => candidate.key === key && candidate.control === "slider");
  if (!spec) throw new Error(`슬라이더 없음: ${effect.id}.${key}`);
  return spec;
}

/** 슬라이더가 고를 수 있는 값 중 [low, high] 안의 값들. */
function sliderValues(effect: StudioFilterGalleryEffectDef, key: string, low: number, high: number): number[] {
  const spec = slider(effect, key);
  const values: number[] = [];
  for (let value = Math.max(spec.min, low); value <= Math.min(spec.max, high); value += spec.step) values.push(value);
  return values;
}

/** 이웃한 두 슬라이더 값이 같은 그림을 내는 칸("a=b")들. */
function identicalNeighbours(
  effect: StudioFilterGalleryEffectDef, key: string, values: readonly number[], input: StudioFilterGalleryImage, base: StudioFilterGalleryParams,
): string[] {
  const identical: string[] = [];
  let previous: Uint8ClampedArray | null = null;
  values.forEach((value, index) => {
    const out = run(effect, { ...base, [key]: value }, input).data;
    if (previous && sameBytes(previous, out)) identical.push(`${values[index - 1]}=${value}`);
    previous = out;
  });
  return identical;
}

describe("필터 갤러리 · 픽셀화 격자 모자이크 계약", () => {
  it("정해진 id·분류·참조를 갖고 매개변수 명세가 올바르다", () => {
    expect(EFFECTS.map((effect) => effect.id)).toEqual(Object.keys(EXPECTED_REFERENCES));
    for (const effect of EFFECTS) {
      expect(effect.category).toBe("pixelate");
      expect(isStudioFilterGalleryEffectId(effect.id)).toBe(true);
      expect(effect.references).toEqual(EXPECTED_REFERENCES[effect.id]);
      expect(effect.references.some((reference) => reference.startsWith("https://ibispaint.com/lecture/"))).toBe(true);
      expect(effect.label).toMatch(/[가-힣]/u);
      expect(effect.description).toMatch(/[가-힣]/u);
      expect(Number.isFinite(effect.cost) && effect.cost > 0).toBe(true);
      expect(new Set(effect.params.map((spec) => spec.key)).size).toBe(effect.params.length);
      for (const spec of effect.params) {
        expect(spec.key).toMatch(/^[a-z][a-zA-Z0-9]*$/u);
        expect(spec.label).toMatch(/[가-힣]/u);
        if (spec.control === "slider") {
          expect(spec.min).toBeLessThan(spec.max);
          expect(spec.default).toBeGreaterThanOrEqual(spec.min);
          expect(spec.default).toBeLessThanOrEqual(spec.max);
          expect(Number.isInteger((spec.default - spec.min) / spec.step)).toBe(true);
        }
        if (spec.control === "select") expect(spec.options.map((option) => option.value)).toContain(spec.default);
      }
    }
  });

  it("등록부의 픽셀화 분류 끝에 차례대로 들어가고 스택 작업량에 선언 cost 를 쓴다", () => {
    const pixelate = STUDIO_FILTER_GALLERY_EFFECTS.filter((effect) => effect.category === "pixelate").map((effect) => effect.id);
    expect(pixelate.slice(-4)).toEqual(["pixelate.square", "pixelate.triangle", "pixelate.hexagon", "pixelate.color-dots"]);
    expect(pixelate.slice(0, 5)).toEqual(["pixelate.facet", "pixelate.fragment", "pixelate.mezzotint", "pixelate.video-degradation", "pixelate.pixel-art"]);
    for (const effect of EFFECTS) {
      expect(findStudioFilterGalleryEffect(effect.id)?.costFor).toBeUndefined();
      expect(studioFilterGalleryStackCost({ version: 1, seed: 1, entries: [{ id: effect.id, params: {} }] })).toBe(effect.cost);
    }
  });

  it.each(CASES)("%s 는 같은 입력에서 같은 바이트를 내고, 무작위성이 없어 시드와도 무관하다", (_id, effect) => {
    const input = photo(40, 30, [0, 255, 0]);
    const first = run(effect, defaults(effect), input).data;
    expect(run(effect, defaults(effect), input).data).toEqual(first);
    expect(run(effect, defaults(effect), input, { seed: 991, scale: 1 }).data).toEqual(first);
  });

  it.each(CASES)("%s 기본값은 눈에 띄게 바꾼다", (_id, effect) => {
    const input = photo(48, 36);
    const output = run(effect, defaults(effect), input);
    let total = 0;
    for (let index = 0; index < input.data.length; index += 1) total += Math.abs((output.data[index] ?? 0) - (input.data[index] ?? 0));
    expect(total / input.data.length).toBeGreaterThan(1);
  });

  it.each(CASES)("%s 는 1×1·2×3·3×2 이미지와 매개변수 양 끝·모든 선택지에서 던지지 않는다", (_id, effect) => {
    for (const [width, height] of [[1, 1], [2, 3], [3, 2]] as const) {
      for (const params of [defaults(effect), extreme(effect, "min"), extreme(effect, "max")]) {
        expect(run(effect, params, photo(width, height, [9, 9, 9])).data).toHaveLength(width * height * 4);
      }
    }
    for (const spec of effect.params) {
      if (spec.control !== "select") continue;
      for (const option of spec.options) expect(() => run(effect, { ...extreme(effect, "max"), [spec.key]: option.value }, photo(33, 21))).not.toThrow();
    }
  });

  it.each(CASES)("%s 는 명세와 같은 최소·최대·기본값으로 매개변수를 읽는다", (_id, effect) => {
    const input = photo(36, 28, [255, 0, 255]);
    const baseline = run(effect, {}, input).data;
    expect(run(effect, defaults(effect), input).data).toEqual(baseline);
    for (const spec of effect.params) {
      if (spec.control === "slider") {
        expect(run(effect, { [spec.key]: spec.max + 1000 }, input).data).toEqual(run(effect, { [spec.key]: spec.max }, input).data);
        expect(run(effect, { [spec.key]: spec.min - 1000 }, input).data).toEqual(run(effect, { [spec.key]: spec.min }, input).data);
        expect(run(effect, { [spec.key]: Number.NaN }, input).data).toEqual(baseline);
      } else {
        expect(run(effect, { [spec.key]: "목록에 없는 값" }, input).data).toEqual(baseline);
      }
    }
  });

  it.each(CASES)("%s 는 투명 픽셀의 숨은 RGB 를 보이는 결과에 섞지 않는다", (_id, effect) => {
    const green = photo(52, 40, [0, 255, 0]), magenta = photo(52, 40, [255, 0, 255]);
    const variants: StudioFilterGalleryParams[] = [defaults(effect), { ...defaults(effect), angle: 17 }];
    if (effect.id === "pixelate.color-dots") {
      for (const background of BACKGROUNDS) variants.push({ background, lattice: "hexagon", angle: 33, dotSize: 100 });
    }
    for (const params of variants) expect(sameVisible(run(effect, params, green).data, run(effect, params, magenta).data)).toBe(true);
  });

  it.each(CASES)("%s 의 크기 매개변수는 문서 px 이라 context.scale 을 곱한다", (_id, effect) => {
    const key = effect.id === "pixelate.color-dots" || effect.id === "pixelate.square" ? "cellSize" : "radius";
    const input = photo(64, 48, [0, 0, 255]);
    const params = { ...defaults(effect), angle: 21 };
    expect(run(effect, { ...params, [key]: 7 }, input, { seed: 7, scale: 2 }).data).toEqual(run(effect, { ...params, [key]: 14 }, input).data);
    // 비정상 scale 은 1 로 본다.
    expect(run(effect, params, input, { seed: 7, scale: Number.NaN }).data).toEqual(run(effect, params, input).data);
  });
});

describe("필터 갤러리 · 삼각형·육각형 모자이크", () => {
  const MOSAICS = [
    { id: "pixelate.triangle", radius: 12, area: (3 * Math.sqrt(3) / 4) * 144, fillRatio: 0.5 },
    { id: "pixelate.hexagon", radius: 12, area: (3 * Math.sqrt(3) / 2) * 144, fillRatio: 0.75 },
  ] as const;

  it.each(MOSAICS)("$id: 출력이 같은 묶음의 색은 덮은 입력의 알파 가중 평균, 알파는 평균 알파다", ({ id }) => {
    const effect = byId(id);
    for (const angle of [0, 13, 30, 47]) {
      const input = photo(128, 96, [0, 255, 0]);
      const groups = groupByOutput(input, run(effect, { radius: 12, angle }, input));
      expect(groups.length, `${id} ${angle}°`).toBeGreaterThan(20);
      for (const group of groups) {
        expect(Math.abs(group.alpha / group.count - (group.output[3] ?? 0))).toBeLessThanOrEqual(0.5 + 1e-9);
        for (let channel = 0; channel < 3; channel += 1) {
          const expected = group.alpha > 0 ? group.weighted[channel] / group.alpha : 0;
          expect(Math.abs(expected - (group.output[channel] ?? 0)), `${id} ${angle}° 채널 ${channel}`).toBeLessThanOrEqual(0.5 + 1e-9);
        }
      }
    }
  });

  it.each(MOSAICS)("$id: 온전한 칸의 넓이와 경계 상자 채움 비가 격자 모양과 맞는다", ({ id, radius, area, fillRatio }) => {
    const input = photo(160, 120);
    const cells = interior(groupByOutput(input, run(byId(id), { radius, angle: 0 }, input)), input);
    expect(cells.length).toBeGreaterThan(10);
    expect(median(cells.map((cell) => cell.count))).toBeGreaterThan(area * 0.9);
    expect(median(cells.map((cell) => cell.count))).toBeLessThan(area * 1.1);
    expect(Math.abs(median(cells.map(fill)) - fillRatio)).toBeLessThan(0.07);
  });

  it("각도가 격자 방향을 돌린다(삼각형은 0° 에서 가로 변, 30° 에서 세로 변 / 육각형은 0° 에서 뾰족한 위, 30° 에서 평평한 위)", () => {
    const input = photo(160, 120);
    const shape = (id: string, angle: number): number =>
      median(interior(groupByOutput(input, run(byId(id), { radius: 12, angle }, input)), input).map(aspect));
    expect(shape("pixelate.triangle", 0)).toBeLessThan(0.95);
    expect(shape("pixelate.triangle", 30)).toBeGreaterThan(1.05);
    expect(shape("pixelate.hexagon", 0)).toBeGreaterThan(1.05);
    expect(shape("pixelate.hexagon", 30)).toBeLessThan(0.95);
  });

  it("한 가지 색인 그림은 각도와 반경에 상관없이 그대로 둔다", () => {
    const flat = paint(40, 30, () => [90, 140, 200, 173]);
    const variants: StudioFilterGalleryParams[] = [{}, { radius: 2, angle: 41 }, { radius: 200, angle: 60 }];
    for (const id of ["pixelate.triangle", "pixelate.hexagon"]) {
      for (const params of variants) expect(run(byId(id), params, flat).data).toEqual(flat.data);
    }
  });

  it("각도 범위는 격자 한 주기라 시작값과 끝값(삼각형 0°·120°, 육각형 0°·60°)은 (부동소수 경계 픽셀 몇 개를 빼면) 같은 격자다", () => {
    // 반경 9.1(커널에 직접 넘긴 값)은 칸 경계가 픽셀 중심을 정확히 지나지 않게 고른 값이다(반경 9 는 줄 경계가 픽셀 중심 줄과 겹친다).
    const input = photo(96, 72);
    const differing = (id: string, from: number, to: number): number => {
      const start = run(byId(id), { radius: 9.1, angle: from }, input).data, end = run(byId(id), { radius: 9.1, angle: to }, input).data;
      let count = 0;
      for (let offset = 0; offset < start.length; offset += 4) if (start[offset] !== end[offset] || start[offset + 3] !== end[offset + 3]) count += 1;
      return count / (96 * 72);
    };
    expect(slider(byId("pixelate.triangle"), "angle").max).toBe(120);
    expect(slider(byId("pixelate.hexagon"), "angle").max).toBe(60);
    expect(differing("pixelate.triangle", 0, 120)).toBeLessThan(0.01);
    expect(differing("pixelate.hexagon", 0, 60)).toBeLessThan(0.01);
    // 무게중심 둘레의 삼각 격자는 60° 에서 가운데가 ▽ 인 다른 배치라 범위가 120° 다.
    expect(differing("pixelate.triangle", 0, 60)).toBeGreaterThan(0.3);
  });

  it("그림 중심이 칸 중심이다(삼각형은 0° 에서 위로 뾰족한 △ 의 무게중심, 60° 에서 ▽ 의 무게중심)", () => {
    const input = photo(128, 96);
    /** 그림 중심(픽셀 모서리 (64, 48))에 닿은 픽셀 (64, 48) 의 칸: 픽셀 중심 평균이 그림 중심에서 떨어진 거리, 위·아래로 뻗은 줄 수, 가로 폭. */
    const centreCell = (id: string, angle: number) => {
      const output = run(byId(id), { radius: 12, angle }, input), key = pixel(output, 64, 48).join(",");
      const group = groupByOutput(input, output).find((candidate) => candidate.output.join(",") === key);
      if (!group) throw new Error("가운데 칸 없음");
      let sumX = 0, sumY = 0;
      for (let y = group.minY; y <= group.maxY; y += 1) {
        for (let x = group.minX; x <= group.maxX; x += 1) {
          if (pixel(output, x, y).join(",") === key) { sumX += x + 0.5; sumY += y + 0.5; }
        }
      }
      const offset = Math.hypot(sumX / group.count - 64, sumY / group.count - 48);
      return { offset, up: 48 - group.minY, down: group.maxY + 1 - 48, width: group.maxX - group.minX + 1 };
    };
    for (const [id, angle] of [["pixelate.triangle", 0], ["pixelate.triangle", 60], ["pixelate.hexagon", 0], ["pixelate.hexagon", 30]] as const) {
      expect(centreCell(id, angle).offset, `${id} ${angle}°`).toBeLessThan(0.25);
    }
    // 외접원 반지름 12 인 △ 는 꼭짓점이 중심에서 위로 12, 밑변이 아래로 6 이고(▽ 는 반대), 가로 폭은 한 변 12√3 ≈ 20.8 이다.
    // 꼭짓점 쪽 맨 윗줄(36)은 삼각형 폭이 0.6px 이라 픽셀 중심이 들지 않아 위로는 11줄이다.
    const upward = centreCell("pixelate.triangle", 0), downward = centreCell("pixelate.triangle", 60);
    expect([upward.up, upward.down]).toEqual([11, 6]);
    expect([downward.up, downward.down]).toEqual([6, 11]);
    expect(Math.abs(upward.width - 12 * Math.sqrt(3))).toBeLessThan(1.5);
  });

  it("칸 하나가 그림을 다 덮는 반경이면 각도와 상관없이 그림 전체가 한 가지 색이다(삼각형도 여섯 쐐기로 갈리지 않는다)", () => {
    // 128×96 의 반 대각선은 80px 이다. 외접원 반지름 200 이면 △ 의 내접원 반지름 100, 육각형의 내접원 반지름 173 이 그보다 크다.
    const input = photo(128, 96, [0, 255, 0]);
    for (const [id, angles] of [["pixelate.triangle", [0, 17, 45, 60, 90, 120]], ["pixelate.hexagon", [0, 17, 45, 60]]] as const) {
      for (const angle of angles) {
        const output = run(byId(id), { radius: 200, angle }, input);
        expect(new Set(groupByOutput(input, output).map((group) => group.output.join(","))).size, `${id} ${angle}°`).toBe(1);
      }
    }
  });
});

describe("필터 갤러리 · 사각형 모자이크", () => {
  const square = byId("pixelate.square");

  it("MediBang 모자이크와 같은 칸 크기 2~256px, 기본 16px 이고 각도는 정사각 격자 한 주기(0~90°)다", () => {
    const cell = slider(square, "cellSize"), angle = slider(square, "angle");
    expect([cell.min, cell.max, cell.default]).toEqual([2, 256, 16]);
    expect([angle.min, angle.max, angle.default]).toEqual([0, 90, 0]);
  });

  it("출력이 같은 묶음의 색은 덮은 입력의 알파 가중 평균, 알파는 평균 알파다", () => {
    for (const angle of [0, 13, 30, 47]) {
      const input = photo(128, 96, [0, 255, 0]);
      const groups = groupByOutput(input, run(square, { cellSize: 12, angle }, input));
      expect(groups.length, `${angle}°`).toBeGreaterThan(20);
      for (const group of groups) {
        expect(Math.abs(group.alpha / group.count - (group.output[3] ?? 0))).toBeLessThanOrEqual(0.5 + 1e-9);
        for (let channel = 0; channel < 3; channel += 1) {
          const expected = group.alpha > 0 ? group.weighted[channel] / group.alpha : 0;
          expect(Math.abs(expected - (group.output[channel] ?? 0)), `${angle}° 채널 ${channel}`).toBeLessThanOrEqual(0.5 + 1e-9);
        }
      }
    }
  });

  it("온전한 칸은 넓이가 칸 크기²이고, 0° 에서 경계 상자를 다 채우며 45° 에서 반을 채운다", () => {
    const input = photo(160, 120);
    for (const [angle, fillRatio] of [[0, 1], [45, 0.5]] as const) {
      const cells = interior(groupByOutput(input, run(square, { cellSize: 12, angle }, input)), input);
      expect(cells.length, `${angle}°`).toBeGreaterThan(10);
      expect(median(cells.map((cell) => cell.count))).toBeGreaterThan(144 * 0.9);
      expect(median(cells.map((cell) => cell.count))).toBeLessThan(144 * 1.1);
      expect(Math.abs(median(cells.map(fill)) - fillRatio), `${angle}°`).toBeLessThan(0.07);
    }
  });

  it("0° 와 90° 는 (경계 픽셀 몇 개를 빼면) 같은 격자이고, 칸 하나가 그림을 다 덮으면 한 가지 색, 한 가지 색인 그림은 그대로다", () => {
    const input = photo(96, 72);
    const start = run(square, { cellSize: 9.1, angle: 0 }, input).data, end = run(square, { cellSize: 9.1, angle: 90 }, input).data;
    let differing = 0;
    for (let offset = 0; offset < start.length; offset += 4) if (start[offset] !== end[offset]) differing += 1;
    expect(differing / (96 * 72)).toBeLessThan(0.01);
    // 128×96 의 반 대각선은 80px 이라, 그림 중심에 놓인 한 변 256 칸은 어느 각도에서나 그림을 다 덮는다.
    const wide = photo(128, 96, [0, 255, 0]);
    for (const angle of [0, 17, 45, 90]) {
      const output = run(square, { cellSize: 256, angle }, wide);
      expect(new Set(groupByOutput(wide, output).map((group) => group.output.join(","))).size, `${angle}°`).toBe(1);
    }
    const flat = paint(40, 30, () => [90, 140, 200, 173]);
    const variants: StudioFilterGalleryParams[] = [{}, { cellSize: 2, angle: 41 }, { cellSize: 256, angle: 60 }];
    for (const params of variants) expect(run(square, params, flat).data).toEqual(flat.data);
  });
});

describe("필터 갤러리 · 점 모자이크", () => {
  const dots = byId("pixelate.color-dots");

  /** 96×96, 정사각 칸 12px(그림 중심 48 이 칸 중심이라 칸은 [6 + 12k, 18 + 12k) 꼴)에 맞춘 단색 블록. 블록마다 색·알파가 다르다. */
  const blocks = paint(96, 96, (x, y) => {
    const bx = Math.floor((x + 6) / 12), by = Math.floor((y + 6) / 12);
    const alpha = [255, 255, 128, 0, 255, 64][(bx * 5 + by * 3) % 6] ?? 255;
    return [Math.floor(255 * hash(bx, by, 1)), Math.floor(255 * hash(bx, by, 2)), Math.floor(255 * hash(bx, by, 3)), alpha];
  });
  /** 칸 (k, l) 의 중심(그림 좌표)과 그 칸 블록 색. */
  const center = (k: number, l: number): readonly [number, number] => [48 + 12 * k, 48 + 12 * l];

  it("점은 칸 평균색을 그대로 쓰고, 점 가운데 알파는 칸 알파, 점 밖 알파는 0, 가장자리는 부드럽다", () => {
    const output = run(dots, {}, blocks);
    for (let k = -3; k <= 3; k += 1) {
      for (let l = -3; l <= 3; l += 1) {
        const [cx, cy] = center(k, l);
        const source = pixel(blocks, cx, cy);
        // 칸 중심은 픽셀 모서리라 둘레 네 픽셀이 점 한가운데다.
        for (const [x, y] of [[cx - 1, cy - 1], [cx, cy - 1], [cx - 1, cy], [cx, cy]] as const) {
          expect(pixel(output, x, y)).toEqual(source[3] === 0 ? [0, 0, 0, 0] : source);
        }
        // 칸 모서리 픽셀은 점(지름 9.6px) 밖이다.
        expect(pixel(output, cx - 6, cy - 6)[3]).toBe(0);
      }
    }
    const flat = run(dots, {}, paint(96, 96, () => [200, 60, 30, 255]));
    let partial = 0;
    for (let offset = 0; offset < flat.data.length; offset += 4) {
      expect([flat.data[offset], flat.data[offset + 1], flat.data[offset + 2]]).toEqual([200, 60, 30]);
      if ((flat.data[offset + 3] ?? 0) > 0 && (flat.data[offset + 3] ?? 0) < 255) partial += 1;
    }
    // 점 64개마다 둘레(약 2π × 4.8px) 픽셀이 반투명으로 부드럽게 이어진다.
    expect(partial).toBeGreaterThan(64 * 16);
  });

  it("덮인 넓이 비가 점 지름 비와 격자 모양에 맞는다(사각 π·0.4², 육각 π·0.4² ÷ (√3/2))", () => {
    const flat = paint(96, 96, () => [200, 60, 30, 255]);
    const covered = (params: StudioFilterGalleryParams): number => alphaSum(run(dots, params, flat)) / (255 * 96 * 96);
    expect(Math.abs(covered({}) - Math.PI * 0.16)).toBeLessThan(0.01);
    expect(Math.abs(covered({ lattice: "hexagon" }) - (Math.PI * 0.16) / (Math.sqrt(3) / 2))).toBeLessThan(0.03);
    // 점 크기를 키울수록 덮인 넓이가 는다.
    const sizes = [10, 30, 50, 70, 90, 100].map((dotSize) => covered({ dotSize }));
    for (let index = 1; index < sizes.length; index += 1) expect(sizes[index]).toBeGreaterThan(sizes[index - 1] ?? 0);
  });

  it("반지름이 0.5px 보다 작은 점은 0.5px 원의 덮임에 넓이 비율 (반지름 ÷ 0.5)² 을 곱해 옅게 남는다", () => {
    // 칸 크기 2px(96×96, 0°)면 칸 중심이 픽셀 모서리라 모든 픽셀 중심이 칸 중심에서 √½ px 떨어져 있다. 반지름은 점 크기 % × 2px ÷ 2.
    // 0.5px 원의 덮임은 0.5 + 0.5 − √½ 이고, 반지름 0.5px 부터는 넓이 비율 없이 반지름 + 0.5 − √½ 이다.
    const flat = paint(96, 96, () => [200, 60, 30, 255]);
    /** 모든 픽셀의 알파가 같은지 보고 그 알파를 낸다. */
    const uniformAlpha = (dotSize: number): number => {
      const output = run(dots, { cellSize: 2, dotSize }, flat), values = new Set<number>();
      for (let offset = 3; offset < output.data.length; offset += 4) values.add(output.data[offset] ?? -1);
      expect([...values], `점 크기 ${dotSize}%`).toHaveLength(1);
      return [...values][0] ?? -1;
    };
    for (const dotSize of [10, 20, 30, 40, 50]) {
      expect(Math.abs(uniformAlpha(dotSize) - 255 * (1 - Math.SQRT1_2) * (dotSize / 50) ** 2), `점 크기 ${dotSize}%`).toBeLessThanOrEqual(0.5 + 1e-9);
    }
    // 지름을 두 배로 하면 넓이 비율만큼 네 배 짙어진다.
    expect([10, 20, 40].map((dotSize) => uniformAlpha(dotSize))).toEqual([3, 12, 48]);
    for (const dotSize of [60, 100]) {
      expect(Math.abs(uniformAlpha(dotSize) - 255 * (dotSize / 100 + 0.5 - Math.SQRT1_2)), `점 크기 ${dotSize}%`).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it("바탕 네 가지의 합성 식이 칸 평균색이 원본과 다른 픽셀과 반투명 가장자리 픽셀까지 맞는다", () => {
    // 96×96, 칸 12px, 0°: 칸 (bx, by) 는 [12b − 6, 12b + 6) 블록이고 중심은 (12bx, 12by), 점 반지름은 12 × 80% ÷ 2 = 4.8px 이다.
    // 칸 안에서도 색·알파가 바뀌고 군데군데 완전 투명(숨은 RGB 는 쓰레기)인 그림이라 칸 평균색이 픽셀마다 원본과 다르다.
    const input = paint(96, 96, (x, y) => (x * 7 + y * 5) % 23 === 0
      ? [255, 0, 255, 0]
      : [(x * 5 + y * 2) % 256, (x * 3 + y * 7) % 256, 255 - ((x * y) % 256), 40 + ((x * 11 + y * 13) % 216)]);
    const block = (value: number): number => Math.floor((value + 6) / 12);
    const sums = new Map<string, { rgb: [number, number, number]; alpha: number; count: number }>();
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 96; x += 1) {
        const key = `${block(x)},${block(y)}`, source = pixel(input, x, y), alpha = source[3] ?? 0;
        const sum = sums.get(key) ?? { rgb: [0, 0, 0], alpha: 0, count: 0 };
        for (let channel = 0; channel < 3; channel += 1) sum.rgb[channel] += (source[channel] ?? 0) * alpha;
        sum.alpha += alpha; sum.count += 1;
        sums.set(key, sum);
      }
    }
    const transparent = run(dots, {}, input), white = run(dots, { background: "white" }, input);
    const black = run(dots, { background: "black" }, input), original = run(dots, { background: "original" }, input);
    /** 기대값과 실제 바이트의 채널별 차 중 가장 큰 값(바이트 반올림 때문에 0.5 까지 허용한다). */
    const error = (actual: readonly number[], expected: readonly number[]): number =>
      Math.max(...expected.map((value, channel) => Math.abs((actual[channel] ?? Number.NaN) - value)));
    let worst = 0, partial = 0, blended = 0, untouched = 0, changedOutside = 0;
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 96; x += 1) {
        const sum = sums.get(`${block(x)},${block(y)}`);
        if (!sum) throw new Error("칸 없음");
        const mean = sum.rgb.map((value) => (sum.alpha > 0 ? value / sum.alpha : 0)), meanAlpha = sum.alpha / sum.count;
        const coverage = Math.min(1, Math.max(0, 4.8 + 0.5 - Math.hypot(x + 0.5 - 12 * block(x), y + 0.5 - 12 * block(y))));
        const dot = (coverage * meanAlpha) / 255, source = pixel(input, x, y), sourceAlpha = (source[3] ?? 0) / 255;
        if (coverage > 0 && coverage < 1 && meanAlpha > 0) partial += 1;
        // 투명: 칸 평균색에 점 알파(알파 0 픽셀의 RGB 는 보지 않는다). 흰색·검정: 불투명 바탕 위에 점을 섞는다.
        const clear = pixel(transparent, x, y);
        worst = Math.max(worst, Math.abs((clear[3] ?? 0) - dot * 255), clear[3] === 0 ? 0 : error(clear, mean));
        worst = Math.max(worst, error(pixel(white, x, y), [...mean.map((value) => value * dot + 255 * (1 - dot)), 255]));
        worst = Math.max(worst, error(pixel(black, x, y), [...mean.map((value) => value * dot), 255]));
        // 원본: 점(알파 dot)을 원본 픽셀(알파 sourceAlpha) 위에 source-over 로 겹친다. 점이 닿지 않으면 원본 그대로다.
        if (dot <= 0) {
          if (pixel(original, x, y).join(",") !== source.join(",")) changedOutside += 1;
          untouched += 1;
          continue;
        }
        const under = sourceAlpha * (1 - dot), alpha = dot + under;
        if (under > 0 && mean.some((value, channel) => Math.abs(value - (source[channel] ?? 0)) > 8)) blended += 1;
        worst = Math.max(worst, error(pixel(original, x, y), [...mean.map((value, channel) => (value * dot + (source[channel] ?? 0) * under) / alpha), alpha * 255]));
      }
    }
    expect(worst).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(changedOutside).toBe(0);
    // 반투명 가장자리, 원본과 색이 다른 칸 평균이 원본 위에 섞이는 픽셀, 점 밖 원본 그대로인 픽셀이 모두 넉넉히 있다.
    expect(partial).toBeGreaterThan(1000);
    expect(blended).toBeGreaterThan(1000);
    expect(untouched).toBeGreaterThan(1000);
  });

  it("육각 격자는 줄마다 반 칸 어긋난 점을 찍는다", () => {
    const flat = paint(96, 96, () => [10, 200, 90, 255]);
    const square = run(dots, {}, flat), hexagon = run(dots, { lattice: "hexagon" }, flat);
    // 다음 줄 점 중심: 사각 격자는 (48, 60), 육각 격자는 (54, 48 + 1.5 × 12/√3 ≈ 58.4).
    expect(pixel(square, 54, 58)[3]).toBe(0);
    expect(pixel(hexagon, 54, 58)[3]).toBe(255);
    expect(pixel(square, 48, 60)[3]).toBe(255);
    for (let y = 20; y < 76; y += 1) {
      for (let x = 20; x < 64; x += 1) expect(Math.abs((pixel(hexagon, x + 12, y)[3] ?? 0) - (pixel(hexagon, x, y)[3] ?? 0))).toBeLessThanOrEqual(1);
    }
  });

  it("바탕: 흰색·검정은 불투명 바탕색, 원본은 점 밖을 그대로 두고 점을 원본 위에 겹친다", () => {
    const white = run(dots, { background: "white" }, blocks), black = run(dots, { background: "black" }, blocks);
    const original = run(dots, { background: "original" }, blocks), transparent = run(dots, {}, blocks);
    for (let offset = 3; offset < white.data.length; offset += 4) {
      expect(white.data[offset]).toBe(255);
      expect(black.data[offset]).toBe(255);
    }
    for (let k = -3; k <= 3; k += 1) {
      for (let l = -3; l <= 3; l += 1) {
        const [cx, cy] = center(k, l);
        expect(pixel(white, cx - 6, cy - 6)).toEqual([255, 255, 255, 255]);
        expect(pixel(black, cx - 6, cy - 6)).toEqual([0, 0, 0, 255]);
        expect(pixel(original, cx - 6, cy - 6)).toEqual(pixel(blocks, cx - 6, cy - 6));
        const source = pixel(blocks, cx, cy), alpha = (source[3] ?? 0) / 255;
        // 점 가운데: 칸 색(알파 a)을 같은 색 원본(알파 a) 위에 겹치면 알파 a + a(1 − a), 흰 바탕 위면 색이 a 만큼 섞인다.
        expect(pixel(original, cx, cy)).toEqual(source[3] === 0 ? source : [source[0], source[1], source[2], Math.round(255 * (alpha + alpha * (1 - alpha)))]);
        for (let channel = 0; channel < 3; channel += 1) {
          expect(Math.abs((pixel(white, cx, cy)[channel] ?? 0) - ((source[channel] ?? 0) * alpha + 255 * (1 - alpha)))).toBeLessThanOrEqual(0.5 + 1e-9);
        }
      }
    }
    expect(sameBytes(transparent.data, original.data)).toBe(false);
  });

  it("각도 범위 0~90° 는 정사각 격자 한 주기라 0° 와 90° 는 (경계 픽셀 몇 개를 빼면) 같은 점 배치다", () => {
    const input = photo(96, 72);
    const start = run(dots, { angle: 0, cellSize: 9 }, input).data, end = run(dots, { angle: 90, cellSize: 9 }, input).data;
    let differing = 0;
    for (let offset = 0; offset < start.length; offset += 4) if (Math.abs((start[offset + 3] ?? 0) - (end[offset + 3] ?? 0)) > 1) differing += 1;
    expect(differing / (96 * 72)).toBeLessThan(0.01);
  });
});

describe("필터 갤러리 · 격자 모자이크 슬라이더 무효 칸", () => {
  // 가운데 칸 하나가 그림(128×96)을 거의 다 덮기 전까지만 훑는다. 그보다 큰 칸은 그림 크기를 넘는 값이라 이웃 칸이 같을 수 있다
  // (그림 중심이 칸 중심이라 그 반경은 △ 의 0° 에서 (√3·128 + 96)/2 ≈ 159, 30° 에서 약 146, 육각형은 0° 에서 약 85 다). 삼각 격자를
  // 꼭짓점에 두면 여섯 삼각형이 그림을 덮는 반경((√3·128 + 96)/6 ≈ 53)부터 여섯 쐐기 그림이 그대로라 이 훑기가 잡는다.
  const input = photo(128, 96, [255, 255, 0]);

  it.each([
    ["pixelate.triangle", 140],
    ["pixelate.hexagon", 80],
  ] as const)("%s: 반경 2~%ipx(0°·30°)와 각도 전 범위의 이웃한 칸이 모두 다른 그림을 낸다", (id, highest) => {
    const effect = byId(id), angle = slider(effect, "angle");
    for (const base of [{ angle: 0 }, { angle: 30 }]) {
      expect(identicalNeighbours(effect, "radius", sliderValues(effect, "radius", 2, highest), input, base), `${id} ${base.angle}°`).toEqual([]);
    }
    expect(identicalNeighbours(effect, "angle", sliderValues(effect, "angle", angle.min, angle.max), input, {})).toEqual([]);
  });

  it("사각형: 칸 크기 2~120px(0°·30°)와 각도 0~90° 의 이웃한 칸이 모두 다른 그림을 낸다", () => {
    // 그림 중심에 놓인 칸이 128×96 을 0° 에서 다 덮는 한 변은 128px, 30° 에서 약 159px 이다.
    const square = byId("pixelate.square");
    for (const base of [{ angle: 0 }, { angle: 30 }]) {
      expect(identicalNeighbours(square, "cellSize", sliderValues(square, "cellSize", 2, 120), input, base), `${base.angle}°`).toEqual([]);
    }
    expect(identicalNeighbours(square, "angle", sliderValues(square, "angle", 0, 90), input, {})).toEqual([]);
  });

  it("점 모자이크: 칸 크기 2~60px, 점 크기 10~100%, 각도 0~90° 의 이웃한 칸이 두 격자 모두에서 다른 그림을 낸다", () => {
    const dots = byId("pixelate.color-dots");
    for (const lattice of ["square", "hexagon"]) {
      expect(identicalNeighbours(dots, "cellSize", sliderValues(dots, "cellSize", 2, 60), input, { lattice }), lattice).toEqual([]);
      expect(identicalNeighbours(dots, "dotSize", sliderValues(dots, "dotSize", 10, 100), input, { lattice }), lattice).toEqual([]);
      expect(identicalNeighbours(dots, "angle", sliderValues(dots, "angle", 0, 90), input, { lattice }), lattice).toEqual([]);
    }
  });
});
