/**
 * 문지르기 코어의 색 섞기 방식(`mixModel`) 시험.
 *
 * - 생략·"rgb" 는 알파를 곱한 RGB 보간이다.
 * - "pigment" 는 색만 7밴드 KM 혼색으로 바꾼다(알파는 두 방식이 같다). 물감 비율이 0·1 에 아주 가까운 붓 가장자리에서는 기존 보간으로
 *   매끄럽게 이어져 계단이 생기지 않는다.
 */
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { mixKm7SpectralSrgb8Into } from "../render/studio-webgpu-km7-spectral-core";
import {
  smudgeBrushWeight,
  smudgeStroke,
  type SmudgeMixModel,
  type SmudgeStrokeOptions,
} from "../workspace/smudge";
import type { SmudgePixelPoint } from "../workspace/smudge-path";

type Rgba = readonly [number, number, number, number];

const BLUE: Rgba = [0, 71, 171, 255];
const YELLOW: Rgba = [255, 211, 0, 255];
const BLACK: Rgba = [0, 0, 0, 255];
const WHITE: Rgba = [255, 255, 255, 255];
const SMUDGE_PREMULTIPLY_EPSILON = 1 / 1020;

function fill(w: number, h: number, colorAt: (x: number, y: number) => Rgba): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) data.set(colorAt(x, y), (y * w + x) * 4);
  }
  return data;
}

/** 결정적 의사난수 RGBA(선형 합동). 알파는 0·255·중간값이 고루 섞인다. */
function noiseImage(w: number, h: number, seed: number): Uint8ClampedArray {
  let state = seed >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 24;
  };
  return fill(w, h, () => {
    const r = next();
    const g = next();
    const b = next();
    const pick = next();
    const a = pick < 64 ? 0 : pick < 160 ? 255 : next();
    return [r, g, b, a];
  });
}

function sha256(data: Uint8ClampedArray): string {
  return createHash("sha256").update(data).digest("hex");
}

function pixelAt(data: Uint8ClampedArray, w: number, x: number, y: number): Rgba {
  const idx = (y * w + x) * 4;
  return [data[idx]!, data[idx + 1]!, data[idx + 2]!, data[idx + 3]!];
}

interface Scenario {
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly make: () => Uint8ClampedArray;
  readonly points: readonly SmudgePixelPoint[];
  readonly radiusPx: number;
  readonly strength: number;
  readonly options?: SmudgeStrokeOptions;
  /** 뽑아 둔 결과(SHA-256). 프로세스가 달라도 같은 값인지, 뜻하지 않게 바뀌지 않았는지 본다. */
  readonly rgbDigest: string;
  readonly pigmentDigest: string;
}

const NOISE_POINTS: readonly SmudgePixelPoint[] = [
  { x: 5.5, y: 7.25 },
  { x: 30.2, y: 20.8 },
  { x: 58.7, y: 40.1 },
  { x: 20.3, y: 44.9 },
];
const NOISE = {
  w: 64,
  h: 48,
  make: () => noiseImage(64, 48, 0x1234),
  points: NOISE_POINTS,
  radiusPx: 7.5,
  strength: 0.65,
} as const;

const SCENARIOS: readonly Scenario[] = [
  {
    name: "불투명한 두 색 경계",
    w: 48,
    h: 32,
    make: () => fill(48, 32, (x) => (x < 24 ? [200, 50, 50, 255] : [20, 180, 90, 255])),
    points: [{ x: 8, y: 16 }, { x: 40, y: 16 }],
    radiusPx: 6,
    strength: 0.9,
    rgbDigest: "1b7b8dc8a10ca68762184fb26c5d9392e36e0b8ea7122e6d6bc77493f4937728",
    pigmentDigest: "577104d0c210239eaacf8a6fb69c55bd6ab76ab06e5485b8aa47c0727dba9d92",
  },
  {
    ...NOISE,
    name: "알파가 섞인 잡음",
    rgbDigest: "87e2e714931e03bacdac87c4441566c8f2f61a0acfd1399a37f69173dbab98d5",
    pigmentDigest: "bd8da9acc7dab31bed3faf0ca8a05c564abcb1014544ddc8495730f723ffbec7",
  },
  {
    ...NOISE,
    name: "잡음 + 단단함 0.35",
    options: { hardness: 0.35 },
    rgbDigest: "fcac48f8ae8ac820e31404ec9c6cbe150e1b998e4c4f8db1ade21427f95d5c28",
    pigmentDigest: "16c669324535a0fb301537938823f2549cbb508e8662b1dd700a269a4bd2882f",
  },
  {
    ...NOISE,
    name: "잡음 + 단단함 1",
    options: { hardness: 1 },
    rgbDigest: "77351aa0e5d0eb28872c8029ec77f22f8de577fecc234d813b8b27b06a0a2e66",
    pigmentDigest: "889235645b3a37e60294b96a3dd7edab79c85f13f2ff3ca9d813133cfc060cf2",
  },
  {
    ...NOISE,
    name: "잡음 + 손끝 색",
    options: {
      fingerPaintColor: { r: 220, g: 20, b: 40, a: 200 },
      fingerPaintAmount: 0.9,
      fingerPaintDecay: 0.35,
    },
    rgbDigest: "ad52c142c69486ffd72f40c4b9c4793979e695de839279341e95ebc59cd42ec1",
    pigmentDigest: "a4bb81a5d8401c685489fedac5c7a958ed3e443a01dcc634cf0c9e30f8b41678",
  },
  {
    name: "투명한 가장자리",
    w: 40,
    h: 24,
    make: () => fill(40, 24, (x) => (x < 20 ? [200, 50, 50, 255] : [0, 0, 0, 0])),
    points: [{ x: 6, y: 12 }, { x: 34, y: 12 }],
    radiusPx: 5,
    strength: 0.9,
    rgbDigest: "615013d0e4bdba65220e896658c873c9ec045fee198d5d5905ff4805d1c03d24",
    pigmentDigest: "615013d0e4bdba65220e896658c873c9ec045fee198d5d5905ff4805d1c03d24",
  },
  {
    name: "파랑에서 노랑으로",
    w: 96,
    h: 48,
    make: () => fill(96, 48, (x) => (x < 48 ? BLUE : YELLOW)),
    points: [{ x: 16, y: 24 }, { x: 80, y: 24 }],
    radiusPx: 10,
    strength: 0.8,
    rgbDigest: "045e228244913166da857e734c9f34c03ce93cc4df797842aff8354a4b2ded31",
    pigmentDigest: "12ec723f7195cad6379e39ac5d6d94b6cf4ac7e554e9efc9ac30e8fff1b9343b",
  },
];

function scenarioByName(name: string): Scenario {
  const scenario = SCENARIOS.find((item) => item.name === name);
  if (!scenario) throw new Error(`시나리오가 없어요: ${name}`);
  return scenario;
}

function runScenario(scenario: Scenario, options: SmudgeStrokeOptions | undefined): Uint8ClampedArray {
  const data = scenario.make();
  const result = smudgeStroke(
    data, scenario.w, scenario.h, scenario.points, scenario.radiusPx, scenario.strength, options,
  );
  expect(result).toBe(data);
  return data;
}

/** g 가 r·b 보다 얼마나 큰가 — 양수면 초록이 가장 센 채널이다. */
function greenMargin(pixel: readonly number[]): number {
  return pixel[1]! - Math.max(pixel[0]!, pixel[2]!);
}

describe("smudgeStroke mixModel — 생략·rgb", () => {
  it.each(SCENARIOS)("$name: 생략·undefined·rgb 가 한 바이트도 다르지 않다", (scenario) => {
    expect(sha256(runScenario(scenario, scenario.options))).toBe(scenario.rgbDigest);
    expect(sha256(runScenario(scenario, { ...scenario.options, mixModel: undefined }))).toBe(scenario.rgbDigest);
    expect(sha256(runScenario(scenario, { ...scenario.options, mixModel: "rgb" }))).toBe(scenario.rgbDigest);
  });

  it("옵션을 통째로 생략한 것과 빈 옵션·값이 undefined 인 옵션이 같다(Worker 요청에 항목이 없을 때의 모양)", () => {
    const scenario = scenarioByName("알파가 섞인 잡음");
    for (const options of [undefined, {}, { hardness: undefined, mixModel: undefined }]) {
      expect(sha256(runScenario(scenario, options))).toBe(scenario.rgbDigest);
    }
  });

  it("가장자리 단단함 0 은 생략과 같고(두 방식 모두), 0 보다 크면 달라진다", () => {
    const scenario = scenarioByName("알파가 섞인 잡음");
    expect(sha256(runScenario(scenario, { hardness: 0 }))).toBe(scenario.rgbDigest);
    expect(sha256(runScenario(scenario, { hardness: 0, mixModel: "pigment" }))).toBe(scenario.pigmentDigest);
    expect(sha256(runScenario(scenario, { hardness: 0.35 }))).not.toBe(scenario.rgbDigest);
  });
});

describe("smudgeStroke mixModel — pigment", () => {
  it("파랑을 노랑 쪽으로 문지르면 길 가운데가 또렷한 초록이 되고, rgb 방식은 회색빛 초록에 그친다", () => {
    const scenario = scenarioByName("파랑에서 노랑으로");
    const rgb = runScenario(scenario, { mixModel: "rgb" });
    const pigment = runScenario(scenario, { mixModel: "pigment" });
    const row = 24; // 획이 지나는 줄

    // 실제 값 기록(획 한가운데, 두 색이 만난 자리).
    expect(pixelAt(rgb, scenario.w, 60, row)).toEqual([163, 161, 62, 255]);
    expect(pixelAt(pigment, scenario.w, 60, row)).toEqual([79, 181, 82, 255]);
    expect(pixelAt(rgb, scenario.w, 64, row)).toEqual([198, 180, 38, 255]);
    expect(pixelAt(pigment, scenario.w, 64, row)).toEqual([109, 194, 71, 255]);

    // 물감: x=58..69 가 모두 g > r, g > b 이고 그 차이가 60 이상이다(실측 61~99).
    for (let x = 58; x <= 69; x += 1) expect(greenMargin(pixelAt(pigment, scenario.w, x, row))).toBeGreaterThanOrEqual(60);

    // rgb: 두 색을 직선으로 이은 색이라 초록 여유가 어디서도 25 를 넘지 못한다(실측 최대 24). 물감은 그 네 배다.
    let rgbBest = -Infinity;
    let pigmentBest = -Infinity;
    let rgbClearlyGreen = 0;
    let pigmentClearlyGreen = 0;
    for (let y = 0; y < scenario.h; y += 1) {
      for (let x = 0; x < scenario.w; x += 1) {
        const rgbMargin = greenMargin(pixelAt(rgb, scenario.w, x, y));
        const pigmentMargin = greenMargin(pixelAt(pigment, scenario.w, x, y));
        rgbBest = Math.max(rgbBest, rgbMargin);
        pigmentBest = Math.max(pigmentBest, pigmentMargin);
        if (rgbMargin >= 40) rgbClearlyGreen += 1;
        if (pigmentMargin >= 40) pigmentClearlyGreen += 1;
      }
    }
    expect({ rgbBest, pigmentBest }).toEqual({ rgbBest: 24, pigmentBest: 99 });
    expect({ rgbClearlyGreen, pigmentClearlyGreen }).toEqual({ rgbClearlyGreen: 0, pigmentClearlyGreen: 87 });
  });

  it.each(SCENARIOS)("$name: 알파 채널은 rgb 방식과 같다", (scenario) => {
    const rgb = runScenario(scenario, { ...scenario.options, mixModel: "rgb" });
    const pigment = runScenario(scenario, { ...scenario.options, mixModel: "pigment" });
    const alphaOf = (data: Uint8ClampedArray): number[] => Array.from(data).filter((_, index) => index % 4 === 3);
    expect(alphaOf(pigment)).toEqual(alphaOf(rgb));
  });

  it("색이 실제로 달라지는 시나리오에서만 색이 달라진다(알파 비교가 헛돌지 않게 하는 확인)", () => {
    /** 두 방식의 색이 가장 많이 다른 픽셀에서, 눈에 보이는 차이(알파를 곱한 0..255). */
    const visibleChange = (name: string): number => {
      const scenario = scenarioByName(name);
      const rgb = runScenario(scenario, { ...scenario.options, mixModel: "rgb" });
      const pigment = runScenario(scenario, { ...scenario.options, mixModel: "pigment" });
      return pigment.reduce((most, value, at) =>
        at % 4 === 3 ? most : Math.max(most, Math.abs(value - rgb[at]!) * pigment[at - (at % 4) + 3]! / 255), 0);
    };
    expect(visibleChange("불투명한 두 색 경계")).toBeGreaterThan(20);
    expect(visibleChange("알파가 섞인 잡음")).toBeGreaterThan(20);
    expect(visibleChange("잡음 + 손끝 색")).toBeGreaterThan(20);
    // 한 색을 투명한 곳으로 밀 때는 섞을 다른 색이 없다.
    expect(visibleChange("투명한 가장자리")).toBeLessThan(0.5);
  });

  it("투명한 가장자리로 문질러도 어둡거나 다른 색의 테두리가 생기지 않는다", () => {
    const w = 40;
    const h = 24;
    const points = [{ x: 6, y: 12 }, { x: 34, y: 12 }];
    // 투명 픽셀의 RGB(0,0,0)는 물감이 아니다 — 검정이 섞이면 노랑이 어두운 올리브색으로 번진다.
    const intoTransparent = fill(w, h, (x) => (x < 20 ? YELLOW : [0, 0, 0, 0]));
    smudgeStroke(intoTransparent, w, h, points, 5, 0.9, { mixModel: "pigment" });
    let visibleBeyondEdge = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const [r, g, b, a] = pixelAt(intoTransparent, w, x, y);
        if (a === 0) continue;
        if (x >= 20) visibleBeyondEdge += 1;
        // 거의 투명한 픽셀의 색은 반올림에 몇 단계 흔들리지만 눈에 보이지 않는다.
        if (a >= 32) expect([r, g, b]).toEqual([255, 211, 0]);
        expect(Math.max(255 - r, Math.abs(g - 211), b) * a / 255).toBeLessThan(0.3);
      }
    }
    expect(visibleBeyondEdge).toBeGreaterThan(50);

    // 거의 보이지 않는 파랑(알파 3/255) 위로 노랑을 밀면, 물감 양이 알파만큼만 반영돼 또렷이 보이는 픽셀은 노랑에 가깝다.
    // (섞는 비율을 알파로 가중하지 않으면 여기가 초록으로 물든다.) 그래도 파랑 물감 몫만큼 연두 쪽으로 조금 기운다.
    // 실측: 알파 96 이상 25 픽셀은 r ≥ 231, g 211~213, b ≤ 19 이고, 흰 종이에 놓으면 노랑과 11/255 쯤 다르다. 알파 64~95 는 r ≥ 230, b ≤ 22.
    const intoFaintBlue = fill(w, h, (x) => (x < 20 ? YELLOW : [0, 71, 171, 3]));
    smudgeStroke(intoFaintBlue, w, h, points, 5, 0.9, { mixModel: "pigment" });
    let solid = 0;
    let soft = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 20; x < w; x += 1) {
        const [r, g, b, a] = pixelAt(intoFaintBlue, w, x, y);
        if (a < 64) continue;
        if (a >= 96) {
          solid += 1;
          expect(r).toBeGreaterThanOrEqual(231);
          expect(Math.abs(g - 211)).toBeLessThanOrEqual(2);
          expect(b).toBeLessThanOrEqual(19);
        } else {
          soft += 1;
          expect(r).toBeGreaterThanOrEqual(230);
          expect(Math.abs(g - 211)).toBeLessThanOrEqual(3);
          expect(b).toBeLessThanOrEqual(22);
        }
      }
    }
    expect({ solid, soft }).toEqual({ solid: 25, soft: 7 });
    expect(pixelAt(intoFaintBlue, w, 20, 9)).toEqual([231, 213, 19, 117]); // 가장 많이 기운 픽셀
  });

  it.each(SCENARIOS)("$name: 두 번 돌려도, 다른 프로세스에서 돌려도 결과가 같다", (scenario) => {
    for (let run = 0; run < 2; run += 1) {
      expect(sha256(runScenario(scenario, { ...scenario.options, mixModel: "pigment" }))).toBe(scenario.pigmentDigest);
    }
  });
});

/** 알파를 곱하지 않은 색과 0..1 알파. */
interface Paint {
  readonly rgb: readonly number[];
  readonly alpha: number;
}

function averagePaint(paints: readonly Paint[]): Paint {
  const alpha = paints.reduce((sum, paint) => sum + paint.alpha, 0) / paints.length;
  const rgb = [0, 1, 2].map((channel) =>
    alpha > 0 ? paints.reduce((sum, paint) => sum + paint.rgb[channel]! * paint.alpha, 0) / paints.length / alpha : 0);
  return { rgb, alpha };
}

/**
 * 명세의 섞는 식. 물감 비율 f = srcA·amount / (destA·(1 − amount) + srcA·amount) 가 0·1 에서 1/16 이상 떨어져 있으면 KM7(dest, src, f),
 * 1/64 이하로 가까우면 직선 보간, 그 사이는 직선 보간에서 KM7 쪽으로 smoothstep 만큼 옮긴 값이다. 두 색이 모두 보이고 한 채널이라도 8 넘게
 * 다를 때만 물감으로 섞고, 나머지는 직선 보간이다. 알파는 방식과 무관하게 dest + (src − dest)·amount 다.
 */
function mixBySpec(dest: Paint, src: Paint, amount: number): Paint & { readonly kind: "pigment" | "ramp" | "lerp" } {
  const alpha = dest.alpha + (src.alpha - dest.alpha) * amount;
  const f = alpha > 0 ? (src.alpha * amount) / alpha : 0;
  const straight = dest.rgb.map((value, channel) => value + (src.rgb[channel]! - value) * f);
  const edge = Math.min(f, 1 - f);
  const apart = dest.rgb.some((value, channel) => Math.abs(value - src.rgb[channel]!) > 8);
  const visible = dest.alpha > SMUDGE_PREMULTIPLY_EPSILON && src.alpha > SMUDGE_PREMULTIPLY_EPSILON;
  if (!apart || !visible || edge <= 1 / 64) return { rgb: straight, alpha, kind: "lerp" };
  const [dr, dg, db] = dest.rgb, [sr, sg, sb] = src.rgb;
  const mixed = new Float64Array(3);
  mixKm7SpectralSrgb8Into(dr!, dg!, db!, sr!, sg!, sb!, f, mixed);
  if (edge >= 1 / 16) return { rgb: [...mixed], alpha, kind: "pigment" };
  const ramp = (edge - 1 / 64) / (1 / 16 - 1 / 64);
  const k = ramp * ramp * (3 - 2 * ramp);
  return { rgb: straight.map((value, channel) => value + (mixed[channel]! - value) * k), alpha, kind: "ramp" };
}

describe("smudgeStroke mixModel — pigment 식", () => {
  // 반지름 30 의 도장 사이는 4.5 라, 이보다 짧은 획은 도장 한 번이다.
  const W = 110;
  const H = 70;
  const CURR = { x: 54, y: 35 };
  const RADIUS = 30;

  it.each([undefined, 0.5])("도장 한 번의 모든 픽셀이 명세의 식과 같다(단단함 %s)", (hardness) => {
    const before = noiseImage(W, H, 0x9e37);
    // 잡음만으로는 "거의 같은 색" 쌍이 드물어, 직선 보간 분기를 타는 평평한 띠를 넣는다.
    for (let y = 20; y < 26; y += 1) for (let x = 30; x < 70; x += 1) before.set([90, 140, 60, 200], (y * W + x) * 4);
    const strength = 0.45; // 0.5 를 넘지 않아 평균낸 색을 그대로 쓴다.
    const actual = new Uint8ClampedArray(before);
    // 획의 첫 도장은 붓이 처음 닿은 자리까지만 읽는다. 4px 움직이면 0~2px 뒤(가까운 절반)와 2~4px 뒤(먼 절반)를 네 자리씩 읽는다.
    const nearSteps = [0, 1, 1, 2];
    smudgeStroke(actual, W, H, [{ x: CURR.x - 4, y: CURR.y }, CURR], RADIUS, strength, { hardness, mixModel: "pigment" });

    const paintAt = (x: number, y: number): Paint => {
      const [r, g, b, a] = pixelAt(before, W, Math.max(0, x), y);
      return { rgb: [r, g, b], alpha: a / 255 };
    };
    const kinds = { pigment: 0, ramp: 0, lerp: 0 };
    let halvesMixed = 0, worst = 0;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const amount = strength * smudgeBrushWeight(x - CURR.x, y - CURR.y, RADIUS, hardness);
        const now = pixelAt(actual, W, x, y);
        if (amount < 1 / 512) {
          expect(now).toEqual(pixelAt(before, W, x, y));
          continue;
        }
        const near = averagePaint(nearSteps.map((step) => paintAt(x - step, y)));
        const far = averagePaint(nearSteps.map((step) => paintAt(x - step - 2, y)));
        // 두 절반이 눈에 띄게 다르면 그것도 물감으로 섞는다.
        const apart = Math.max(...near.rgb.map((value, channel) => Math.abs(value * near.alpha - far.rgb[channel]! * far.alpha))) * amount;
        if (apart > 5.5 && apart < 6.5) continue; // 경계는 어느 쪽이든 1단계 안팎이라 가리지 않는다.
        const pulled = apart > 6 ? mixBySpec(near, far, 0.5) : averagePaint([near, far]);
        if (apart > 6) halvesMixed += 1;
        const expected = mixBySpec(paintAt(x, y), pulled, amount);
        kinds[expected.kind] += 1;
        expect(Math.abs(now[3] - expected.alpha * 255)).toBeLessThanOrEqual(1);
        // 눈에 보이는 양(알파를 곱한 색)으로 견준다. 거의 투명한 픽셀의 색은 반올림에 흔들린다.
        for (const channel of [0, 1, 2]) worst = Math.max(worst, Math.abs(now[channel]! - expected.rgb[channel]!) * expected.alpha);
      }
    }
    expect(worst).toBeLessThanOrEqual(1.1);
    expect(kinds.pigment).toBeGreaterThan(100);
    expect(kinds.ramp).toBeGreaterThan(50);
    expect(kinds.lerp).toBeGreaterThan(50);
    expect(halvesMixed).toBeGreaterThan(100);
  });

  /**
   * 도장 중심 픽셀의 결과. 1px 움직인 도장은 바로 왼쪽 픽셀 하나만 읽고 왼쪽은 모두 src 색이라, 가중치 1 이고 불투명한 중심의 물감 비율 f 는
   * strength 와 같다.
   */
  const centerMix = (dest: Rgba, src: Rgba, strength: number, mixModel: SmudgeMixModel): Rgba => {
    const data = fill(W, H, (x) => (x < CURR.x ? src : dest));
    smudgeStroke(data, W, H, [{ x: CURR.x - 1, y: CURR.y }, CURR], RADIUS, strength, { mixModel });
    return pixelAt(data, W, CURR.x, CURR.y);
  };

  it("채널 차이가 8 이하면 직선 보간을 쓰고, 9 부터 물감 혼색을 쓴다", () => {
    // 차이 8: 0 + (8 − 0)·0.5 = 4 (직선 보간).
    expect(centerMix(BLACK, [8, 8, 8, 255], 0.5, "pigment")).toEqual([4, 4, 4, 255]);
    // 차이 9: KM7(검정, (9,9,9), 0.5) = 7.795… → 8. 직선 보간이었다면 4.5 → 4 다.
    const mixed = new Float64Array(3);
    mixKm7SpectralSrgb8Into(0, 0, 0, 9, 9, 9, 0.5, mixed);
    expect(Array.from(new Uint8ClampedArray(mixed))).toEqual([8, 8, 8]);
    expect(centerMix(BLACK, [9, 9, 9, 255], 0.5, "pigment")).toEqual([8, 8, 8, 255]);
    // 한 채널만 9 차이여도 물감 혼색이다.
    mixKm7SpectralSrgb8Into(0, 0, 0, 9, 0, 0, 0.5, mixed);
    expect(centerMix(BLACK, [9, 0, 0, 255], 0.5, "pigment")).toEqual([...new Uint8ClampedArray(mixed), 255]);
    expect(centerMix(BLACK, [9, 0, 0, 255], 0.5, "pigment")[1]).toBeGreaterThan(0);
  });

  // KM7 코어는 t 가 0·1 일 때만 끝색을 그대로 돌려주고, 바로 안쪽에서는 검정 채널을 7 안팎으로 들뜨게 한다.
  // 그대로 쓰면 가중치가 0 에 가까운 붓 가장자리에서 검정 선이 한 번에 7 단계 밝아져 계단이 생긴다.
  it.each([
    ["검정 위로 흰색", BLACK, WHITE],
    ["흰색 위로 검정", WHITE, BLACK],
    ["어두운 빨강 위로 검정", [60, 0, 0, 255], BLACK],
  ] as const)("%s: 물감 비율이 0·1 에서 1/64 안쪽이면 기존 보간과 같다", (_name, dest, src) => {
    for (const f of [1e-5, 1e-3, 0.004, 0.01, 0.015, 0.985, 0.99, 0.996, 0.999, 0.99999]) {
      expect(centerMix(dest, src, f, "pigment")).toEqual(centerMix(dest, src, f, "rgb"));
    }
    // 1/16 이상 안쪽은 여전히 물감 혼색이다.
    expect(centerMix(dest, src, 0.5, "pigment")).not.toEqual(centerMix(dest, src, 0.5, "rgb"));
  });

  it("검정과 흰색 사이에서 물감 비율을 1/512 씩 바꿔도 한 번에 3 단계 넘게 뛰지 않고 한 방향으로만 변한다", () => {
    for (const [dest, src] of [[BLACK, WHITE], [WHITE, BLACK]] as const) {
      const direction = Math.sign(src[0] - dest[0]);
      let previous = dest[0]; // f = 0 이면 dest 그대로다.
      let largestStep = 0;
      for (let step = 1; step <= 512; step += 1) {
        const value = step === 512 ? src[0] : centerMix(dest, src, step / 512, "pigment")[0]; // f = 1 이면 src 그대로다.
        expect((value - previous) * direction).toBeGreaterThanOrEqual(0);
        largestStep = Math.max(largestStep, Math.abs(value - previous));
        previous = value;
      }
      // 실측 2(기존 보간은 1). 이음 구간이 없으면 양 끝에서 7 이 뛴다.
      expect(largestStep).toBeLessThanOrEqual(3);
    }
  });

  it("검정 선을 가로질러 문질러도 물감 비율이 1/64 에 못 미치는 붓 가장자리 줄은 rgb 방식과 같다", () => {
    const w = 160;
    const h = 120;
    const lineArt = (): Uint8ClampedArray => fill(w, h, (x) => (x >= 76 && x < 84 ? BLACK : WHITE));
    const points = [{ x: 40, y: 60 }, { x: 120, y: 60 }];
    const rgb = lineArt();
    smudgeStroke(rgb, w, h, points, 30, 0.45, { mixModel: "rgb" });
    const pigment = lineArt();
    smudgeStroke(pigment, w, h, points, 30, 0.45, { mixModel: "pigment" });
    const untouched = lineArt();

    // 도장 중심이 모두 y = 60 위에 있어 |dy| ≥ 25 줄은 어느 도장에서도 amount ≤ 0.45·(1 − 25/30)² = 0.0125 < 1/64 이고,
    // 소스도 같은 줄에서 읽는다.
    let compared = 0;
    let touchedInk = 0;
    for (let y = 0; y < h; y += 1) {
      const dy = Math.abs(y - 60);
      if (dy < 25 || dy >= 30) continue;
      for (let x = 0; x < w; x += 1) {
        expect(pixelAt(pigment, w, x, y)).toEqual(pixelAt(rgb, w, x, y));
        compared += 1;
        if (x >= 76 && x < 84 && pixelAt(rgb, w, x, y)[0] !== pixelAt(untouched, w, x, y)[0]) touchedInk += 1;
      }
    }
    expect(compared).toBe(10 * w);
    // 문지르기가 이 줄의 검정 선에 실제로 닿았다.
    expect(touchedInk).toBeGreaterThan(20);
    // 붓 안쪽 줄은 여전히 물감 방식이 다르다.
    expect(Array.from(pigment)).not.toEqual(Array.from(rgb));
  });
});
