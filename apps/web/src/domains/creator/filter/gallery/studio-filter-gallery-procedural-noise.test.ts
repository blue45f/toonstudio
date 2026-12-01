/**
 * 필터 갤러리 · 절차적 노이즈(noise.procedural) 시험.
 *
 * - 명세 계약(id·분류·공개 참조 주소·매개변수 격자·작업량)과 결정성.
 * - 그림 크기·타일 분할과 무관함: 큰 그림의 왼쪽 위를 잘라 적용한 결과가 큰 그림 결과의 같은 자리와 바이트까지 같다.
 * - 알파 보존과 숨은 RGB 미사용, 단일(흑백)·다중(색) 채널, 더하기(그림이 비침)·덮기(100% 에서 그림을 가림), context.scale.
 * - 슬라이더 의미: 크기가 클수록 매끈하고 옥타브가 많을수록 잔결이 늘며, 난류·옥타브·크기의 이웃 칸이 서로 다른 그림을 낸다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_PROCEDURAL_NOISE_EFFECTS } from "./studio-filter-gallery-procedural-noise";
import { findStudioFilterGalleryEffect } from "./studio-filter-gallery-registry";
import { isStudioFilterGalleryEffectId } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const STYLES = ["clouds", "billows", "ridges"] as const;

function effect(): StudioFilterGalleryEffectDef {
  const found = STUDIO_FILTER_GALLERY_PROCEDURAL_NOISE_EFFECTS.find((candidate) => candidate.id === "noise.procedural");
  if (!found) throw new Error("효과 없음: noise.procedural");
  return found;
}

const defaults = (target: StudioFilterGalleryEffectDef): StudioFilterGalleryParams =>
  Object.fromEntries(target.params.map((spec) => [spec.key, spec.default]));

/** 사진형 그림. transparentRgb 를 주면 왼쪽 띠·격자 점은 완전 투명(숨은 RGB 는 그 값), 아래 띠는 반투명이다. */
function photo(width: number, height: number, transparentRgb?: readonly [number, number, number]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const u = x / Math.max(1, width - 1), v = y / Math.max(1, height - 1), offset = (y * width + x) * 4;
      const grain = ((x * 7919 + y * 104729) % 37) - 18;
      data.set([40 + 170 * u + grain, 60 + 140 * v + grain, 200 - 150 * u + grain, 255], offset);
      if (!transparentRgb) continue;
      const alpha = u < 0.1 || (x + 2 * y) % 13 === 0 ? 0 : v > 0.8 ? 128 : 255;
      data[offset + 3] = alpha;
      if (alpha === 0) data.set(transparentRgb, offset);
    }
  }
  return { width, height, data };
}

function solid(width: number, height: number, rgba: readonly number[]): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) data.set(rgba, offset);
  return { width, height, data };
}

function run(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams = {}, seed = 7, scale = 1): Uint8ClampedArray {
  const target = effect();
  const copy = { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  target.apply(copy, { ...defaults(target), ...params }, { seed, scale });
  return copy.data;
}

const sameBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index]);

function meanAbsDiff(left: Uint8ClampedArray, right: Uint8ClampedArray): number {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) sum += Math.abs(left[index]! - right[index]!);
  return sum / left.length;
}

/** 가로 이웃 픽셀 RGB 차의 평균(잔결의 양). */
function roughness(data: Uint8ClampedArray, width: number, height: number): number {
  let sum = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x + 1 < width; x += 1) {
      const offset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) sum += Math.abs(data[offset + channel]! - data[offset + 4 + channel]!);
    }
  }
  return sum / (height * (width - 1) * 3);
}

/** (x0, y0) 에서 시작하는 w×h 부분을 잘라 낸다. */
function crop(image: StudioFilterGalleryImage, x0: number, y0: number, w: number, h: number): StudioFilterGalleryImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) data.set(image.data.subarray(((y0 + y) * image.width + x0) * 4, ((y0 + y) * image.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
}

describe("절차적 노이즈 · 명세 계약", () => {
  it("noise 분류의 안정 id·한글 이름·공개 참조 주소와 격자 위 기본값을 갖고 등록부에 있다", () => {
    const target = effect();
    expect(target.id).toBe("noise.procedural");
    expect(isStudioFilterGalleryEffectId(target.id)).toBe(true);
    expect(target.category).toBe("noise");
    expect(target.label).toMatch(/[가-힣]/u);
    expect(target.description).toMatch(/[가-힣]/u);
    expect(target.references).toContain("https://help.procreate.com/procreate/handbook/adjustments/adjustments-noise");
    expect(findStudioFilterGalleryEffect(target.id)).toBe(target);
    expect(target.params.map((spec) => spec.key)).toEqual(["style", "scale", "octaves", "turbulence", "channels", "additive", "amount"]);
    for (const spec of target.params) {
      expect(spec.label).toMatch(/[가-힣]/u);
      if (spec.control === "slider") {
        expect(spec.min).toBeLessThan(spec.max);
        expect(Number.isInteger((spec.default - spec.min) / spec.step)).toBe(true);
      }
      if (spec.control === "select") expect(spec.options.map((option) => option.value)).toContain(spec.default);
    }
  });

  it("작업량: 기본값에서는 선언 cost 를 내고, 옥타브·채널·난류·능선이 늘수록 커지며 cost 아래로 내리지 않는다", () => {
    const target = effect(), base = defaults(target), costFor = target.costFor;
    expect(costFor).toBeTypeOf("function");
    if (!costFor) return;
    expect(costFor(base)).toBeCloseTo(target.cost, 9);
    expect(costFor({ ...base, octaves: 1 })).toBe(target.cost);
    const heavy = costFor({ ...base, octaves: 8, channels: "multi", turbulence: 100, style: "ridges" });
    expect(heavy).toBeGreaterThan(costFor({ ...base, octaves: 8, channels: "multi", turbulence: 100 }));
    expect(costFor({ ...base, octaves: 8, channels: "multi", turbulence: 100 })).toBeGreaterThan(costFor({ ...base, octaves: 8, channels: "multi" }));
    expect(costFor({ ...base, octaves: 8, channels: "multi" })).toBeGreaterThan(costFor({ ...base, octaves: 8 }));
    expect(costFor({ ...base, octaves: 8 })).toBeGreaterThan(target.cost);
    // 가장 무거운 조합의 실측(약 15.5 단위)을 덮는다.
    expect(heavy).toBeGreaterThan(15.5);
  });
});

describe("절차적 노이즈 · 결정성·크기 무관", () => {
  it("같은 입력·매개변수·시드면 같은 바이트, 시드가 다르면 다른 무늬다", () => {
    const image = photo(48, 36);
    for (const style of STYLES) {
      const params = { style, turbulence: 40, channels: "multi" };
      expect(sameBytes(run(image, params), run(image, params)), style).toBe(true);
      expect(sameBytes(run(image, params, 7), run(image, params, 8)), style).toBe(false);
    }
  });

  it("큰 그림의 왼쪽 위를 잘라 적용해도 큰 그림 결과의 같은 자리와 바이트까지 같다(그림 크기·분할과 무관)", () => {
    const big = photo(96, 72, [9, 200, 30]);
    for (const style of STYLES) {
      const cases: readonly StudioFilterGalleryParams[] = [
        { style }, { style, turbulence: 100, octaves: 8, channels: "multi", additive: false, amount: 70 },
      ];
      for (const params of cases) {
        const whole = { width: big.width, height: big.height, data: run(big, params) };
        const part = crop(big, 0, 0, 40, 30);
        expect(sameBytes(run(part, params), crop(whole, 0, 0, 40, 30).data), JSON.stringify(params)).toBe(true);
      }
    }
  });

  it("크기는 문서 px 이라 context.scale 2 의 크기 24 는 context.scale 1 의 크기 48 과 같다", () => {
    const image = photo(48, 36);
    expect(sameBytes(run(image, { scale: 24, turbulence: 30 }, 7, 2), run(image, { scale: 48, turbulence: 30 }, 7, 1))).toBe(true);
  });
});

describe("절차적 노이즈 · 알파와 섞기", () => {
  it("기본값으로 그림을 눈에 띄게 바꾸고 알파는 그대로 두며, 투명 픽셀은 바이트까지 건드리지 않는다", () => {
    const image = photo(64, 48, [12, 240, 90]), out = run(image);
    expect(meanAbsDiff(out, image.data)).toBeGreaterThan(5);
    for (let offset = 0; offset < out.length; offset += 4) {
      expect(out[offset + 3]).toBe(image.data[offset + 3]);
      if (image.data[offset + 3] === 0) expect(Array.from(out.subarray(offset, offset + 4))).toEqual(Array.from(image.data.subarray(offset, offset + 4)));
    }
  });

  it("투명 픽셀의 숨은 RGB 만 다른 두 그림은 보이는 결과가 같다", () => {
    const green = photo(64, 48, [0, 255, 0]), magenta = photo(64, 48, [255, 0, 255]);
    const cases: readonly StudioFilterGalleryParams[] = [{}, { additive: false, amount: 100, channels: "multi" }, { style: "ridges", turbulence: 80 }];
    for (const params of cases) {
      const left = run(green, params), right = run(magenta, params);
      for (let offset = 0; offset < left.length; offset += 4) {
        if (green.data[offset + 3] === 0) continue;
        expect(Array.from(left.subarray(offset, offset + 4))).toEqual(Array.from(right.subarray(offset, offset + 4)));
      }
    }
  });

  it("단일 채널은 흑백(R = G = B)이고 다중 채널은 채널마다 다른 노이즈다", () => {
    const gray = solid(48, 36, [128, 128, 128, 255]);
    for (const style of STYLES) {
      const single = run(gray, { style, additive: false, amount: 100, channels: "single" });
      const multi = run(gray, { style, additive: false, amount: 100, channels: "multi" });
      let mono = true, colored = 0;
      for (let offset = 0; offset < single.length; offset += 4) {
        mono &&= single[offset] === single[offset + 1] && single[offset] === single[offset + 2];
        if (multi[offset] !== multi[offset + 1] || multi[offset] !== multi[offset + 2]) colored += 1;
      }
      expect(mono, style).toBe(true);
      expect(colored / (48 * 36), style).toBeGreaterThan(0.9);
    }
  });

  it("덮기 100% 는 그림을 모두 가려 입력과 상관없이 같은 노이즈를, 더하기 100% 는 그림이 비쳐 입력마다 다른 결과를 낸다", () => {
    const first = photo(48, 36), second = solid(48, 36, [20, 220, 120, 255]);
    for (const style of STYLES) {
      expect(sameBytes(run(first, { style, additive: false, amount: 100 }), run(second, { style, additive: false, amount: 100 })), style).toBe(true);
      const shown = run(second, { style, additive: true, amount: 100 });
      expect(sameBytes(run(first, { style, additive: true, amount: 100 }), shown), style).toBe(false);
      // 더하기는 원본 색을 중심으로 흔든다: 초록 채널 평균이 원본(220) 근처에 남고 빨강보다 밝다.
      let red = 0, green = 0;
      for (let offset = 0; offset < shown.length; offset += 4) { red += shown[offset]!; green += shown[offset + 1]!; }
      expect(green / (48 * 36) - red / (48 * 36), style).toBeGreaterThan(120);
    }
  });

  it("양 0% 는 그림을 바꾸지 않는다", () => {
    const image = photo(32, 24, [1, 2, 3]);
    expect(sameBytes(run(image, { amount: 0, turbulence: 100, channels: "multi" }), image.data)).toBe(true);
  });
});

describe("절차적 노이즈 · 양식·슬라이더 의미", () => {
  it("세 양식은 서로 다른 무늬이고, 기본 옥타브에서 노이즈 명도 평균이 가운데(약 ½) 근처라 더하기가 그림 밝기를 크게 옮기지 않는다", () => {
    const gray = solid(128, 96, [128, 128, 128, 255]);
    const outputs = STYLES.map((style) => run(gray, { style, additive: false, amount: 100 }));
    expect(sameBytes(outputs[0]!, outputs[1]!)).toBe(false);
    expect(sameBytes(outputs[1]!, outputs[2]!)).toBe(false);
    for (const [index, out] of outputs.entries()) {
      let sum = 0;
      for (let offset = 0; offset < out.length; offset += 4) sum += out[offset]!;
      const mean = sum / (128 * 96);
      expect(mean, STYLES[index]).toBeGreaterThan(90);
      expect(mean, STYLES[index]).toBeLessThan(165);
    }
  });

  it("능선은 밝고 가는 선이라 아주 밝은 픽셀이 아주 어두운 쪽보다 드물고, 뭉게는 구름보다 어두운 골이 가늘다", () => {
    const gray = solid(160, 120, [128, 128, 128, 255]);
    const share = (out: Uint8ClampedArray, test: (value: number) => boolean): number => {
      let count = 0;
      for (let offset = 0; offset < out.length; offset += 4) if (test(out[offset]!)) count += 1;
      return count / (160 * 120);
    };
    const ridges = run(gray, { style: "ridges", additive: false, amount: 100, scale: 40 });
    expect(share(ridges, (value) => value > 230)).toBeLessThan(share(ridges, (value) => value < 25));
    const clouds = run(gray, { style: "clouds", additive: false, amount: 100, scale: 40 });
    const billows = run(gray, { style: "billows", additive: false, amount: 100, scale: 40 });
    expect(share(billows, (value) => value < 40)).toBeLessThan(share(clouds, (value) => value < 40));
  });

  it("크기가 클수록 매끈하고, 옥타브가 많을수록 잔결이 는다(구름, 크기 48)", () => {
    const gray = solid(96, 72, [128, 128, 128, 255]);
    const bySize = [4, 12, 48, 200].map((scale) => roughness(run(gray, { scale, additive: false, amount: 100 }), 96, 72));
    for (let index = 1; index < bySize.length; index += 1) expect(bySize[index]!).toBeLessThan(bySize[index - 1]!);
    const byOctaves = [1, 3, 6].map((octaves) => roughness(run(gray, { octaves, additive: false, amount: 100 }), 96, 72));
    for (let index = 1; index < byOctaves.length; index += 1) expect(byOctaves[index]!).toBeGreaterThan(byOctaves[index - 1]!);
  });

  it("난류는 무늬를 비틀고(0% 와 다름), 0~100% 와 옥타브 1~8 의 이웃 칸이 모두 다른 그림을 낸다", () => {
    const image = photo(48, 36), same: string[] = [];
    let previous = run(image, { turbulence: 0 });
    for (let turbulence = 1; turbulence <= 100; turbulence += 1) {
      const out = run(image, { turbulence });
      if (sameBytes(previous, out)) same.push(`난류 ${turbulence - 1}=${turbulence}`);
      previous = out;
    }
    for (const style of STYLES) {
      previous = run(image, { style, octaves: 1 });
      for (let octaves = 2; octaves <= 8; octaves += 1) {
        const out = run(image, { style, octaves });
        if (sameBytes(previous, out)) same.push(`${style} 옥타브 ${octaves - 1}=${octaves}`);
        previous = out;
      }
    }
    expect(same).toEqual([]);
  });

  it("난류 폭: 1옥타브 구름에서 난류 25% 는 약 0.18칸, 100% 는 약 0.6칸만큼 무늬를 옮긴 것과 같은 차이를 낸다", () => {
    // 덮기 100% 로 노이즈 명도만 읽는다. 난류 0 그림을 가로로 k px 민 것과의 평균 차이 D(k) 를 자로 삼아, 난류 t 그림과 난류 0 그림의
    // 평균 차이가 몇 칸 민 것과 같은지 선형 보간으로 구한다(값은 이미지 절대 좌표의 함수라 오른쪽 여백을 더 그려 민 그림을 얻는다).
    const scale = 32, width = 256, height = 192, pad = scale;
    const render = (turbulence: number): Uint8ClampedArray =>
      run(solid(width + pad, height, [128, 128, 128, 255]), { style: "clouds", scale, octaves: 1, turbulence, additive: false, amount: 100 }, 11);
    const at = (data: Uint8ClampedArray, x: number, y: number): number => data[(y * (width + pad) + x) * 4] as number;
    const base = render(0);
    const meanDiff = (other: Uint8ClampedArray, shift: number): number => {
      let sum = 0;
      for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) sum += Math.abs(at(other, x + shift, y) - at(base, x, y));
      return sum / (width * height);
    };
    const ruler = Array.from({ length: pad + 1 }, (_, shift) => meanDiff(base, shift));
    const equivalentCells = (turbulence: number): number => {
      const target = meanDiff(render(turbulence), 0);
      for (let shift = 1; shift <= pad; shift += 1) {
        const low = ruler[shift - 1] as number, high = ruler[shift] as number;
        if (target <= high) return (shift - 1 + (target - low) / Math.max(1e-9, high - low)) / scale;
      }
      return Infinity;
    };
    const quarter = equivalentCells(25), full = equivalentCells(100);
    // 휨 폭(WARP_CELLS 2칸 × 휨 fBm 표준편차 약 0.3)이 절반이나 두 배가 되면 25% 값이 0.09·0.37 근처로 옮겨 이 범위를 벗어난다.
    expect(quarter).toBeGreaterThan(0.14);
    expect(quarter).toBeLessThan(0.23);
    expect(full).toBeGreaterThan(0.45);
    expect(full).toBeLessThan(1);
  });

  it("1×1·3×2 그림과 매개변수 양 끝에서도 던지지 않는다", () => {
    const target = effect();
    for (const [width, height] of [[1, 1], [3, 2], [2, 3]] as const) {
      for (const style of STYLES) {
        const cases: readonly StudioFilterGalleryParams[] = [
          { style, scale: 2, octaves: 1, turbulence: 0, amount: 1 },
          { style, scale: 400, octaves: 8, turbulence: 100, channels: "multi", additive: false, amount: 100 },
        ];
        for (const params of cases) {
          const image = photo(width, height);
          expect(() => target.apply(image, params, { seed: 3, scale: 1 })).not.toThrow();
          expect(image.data.every((value) => Number.isFinite(value))).toBe(true);
        }
      }
    }
  });
});
