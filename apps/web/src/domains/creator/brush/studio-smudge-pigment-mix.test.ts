/**
 * 문지르기 코어의 색 섞기 방식(`mixModel`) 시험.
 *
 * - 생략·"rgb" 는 이 옵션이 생기기 전의 결과(아래 다이제스트는 변경 전 코드로 뽑아 둔 값)와 한 바이트도 다르지 않고,
 *   WASM 빠른 경로도 예전과 같은 인자로 탄다.
 * - "pigment" 는 WASM 빠른 경로를 건너뛰고, 색만 7밴드 KM 혼색으로 바꾼다(알파는 두 방식이 같다).
 *   물감 비율이 0·1 에 아주 가까운 붓 가장자리에서는 기존 보간으로 매끄럽게 이어져 계단이 생기지 않는다.
 *
 * node 환경에는 WASM 묶음이 없어 다리 함수가 늘 false 를 돌려주지만, 여기서는 호출 여부·인자를 보려고 다리를 모의한다.
 */
import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { mixKm7SpectralSrgb8Into } from "../render/studio-webgpu-km7-spectral-core";
import {
  smudgeBrushWeight,
  smudgeStroke,
  type SmudgeMixModel,
  type SmudgeStrokeOptions,
} from "../workspace/smudge";
import type { SmudgePixelPoint } from "../workspace/smudge-path";

const bridge = vi.hoisted(() => ({
  tryWasmSmudgeStrokeInPlace: vi.fn<(...args: unknown[]) => boolean>(() => false),
}));

vi.mock("../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge", () => ({
  tryWasmSmudgeStrokeInPlace: bridge.tryWasmSmudgeStrokeInPlace,
}));

beforeEach(() => {
  bridge.tryWasmSmudgeStrokeInPlace.mockReset();
  bridge.tryWasmSmudgeStrokeInPlace.mockReturnValue(false);
});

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
  /** `mixModel` 옵션이 생기기 전 코드의 JS 루프 출력(SHA-256). */
  readonly digestBeforeMixModel: string;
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
    digestBeforeMixModel: "082fff1b7b3222ea85de5c482521b17d7f8a95e26097372d6e12b7c507831539",
  },
  {
    ...NOISE,
    name: "알파가 섞인 잡음",
    digestBeforeMixModel: "2e07a352081cebb5b7a1952d80c3475cc4815f92865cd55edb8fe8d578ed1886",
  },
  {
    ...NOISE,
    name: "잡음 + 단단함 0.35",
    options: { hardness: 0.35 },
    digestBeforeMixModel: "591c7eb390c3a2817dcb940fb24dffa76117aaf02c1f14e2e8efa8e87afe9eab",
  },
  {
    ...NOISE,
    name: "잡음 + 단단함 1",
    options: { hardness: 1 },
    digestBeforeMixModel: "11b4edb3c5fa3167b36af17b9a324f1229ebceaa9c2428442102928f48b46669",
  },
  {
    ...NOISE,
    name: "잡음 + 손끝 색",
    options: {
      fingerPaintColor: { r: 220, g: 20, b: 40, a: 200 },
      fingerPaintAmount: 0.9,
      fingerPaintDecay: 0.35,
    },
    digestBeforeMixModel: "e9f161d733d11c2669f03acd1d5a6be48ee53dcfae2c37f687db499264bb2fb9",
  },
  {
    name: "투명한 가장자리",
    w: 40,
    h: 24,
    make: () => fill(40, 24, (x) => (x < 20 ? [200, 50, 50, 255] : [0, 0, 0, 0])),
    points: [{ x: 6, y: 12 }, { x: 34, y: 12 }],
    radiusPx: 5,
    strength: 0.9,
    digestBeforeMixModel: "75e23100abe8f11f9432272bd755547320a5fdd15fd014959daafba6a1e1557d",
  },
  {
    name: "파랑에서 노랑으로",
    w: 96,
    h: 48,
    make: () => fill(96, 48, (x) => (x < 48 ? BLUE : YELLOW)),
    points: [{ x: 16, y: 24 }, { x: 80, y: 24 }],
    radiusPx: 10,
    strength: 0.8,
    digestBeforeMixModel: "4efa1a260f0683e89eb0e83e5e32d5d7a9357943b0d5a238123578c0f0ac8f42",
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

describe("smudgeStroke mixModel — 생략·rgb 는 기존 경로 그대로", () => {
  it.each(SCENARIOS)("$name: 생략·undefined·rgb 가 변경 전 JS 루프와 한 바이트도 다르지 않다", (scenario) => {
    expect(sha256(runScenario(scenario, scenario.options))).toBe(scenario.digestBeforeMixModel);
    expect(sha256(runScenario(scenario, { ...scenario.options, mixModel: undefined })))
      .toBe(scenario.digestBeforeMixModel);
    expect(sha256(runScenario(scenario, { ...scenario.options, mixModel: "rgb" })))
      .toBe(scenario.digestBeforeMixModel);
  });

  it("옵션을 통째로 생략한 것과 빈 옵션·값이 undefined 인 옵션이 같다(Worker 요청에 항목이 없을 때의 모양)", () => {
    const scenario = scenarioByName("알파가 섞인 잡음");
    expect(sha256(runScenario(scenario, undefined))).toBe(scenario.digestBeforeMixModel);
    expect(sha256(runScenario(scenario, {}))).toBe(scenario.digestBeforeMixModel);
    expect(sha256(runScenario(scenario, { hardness: undefined, mixModel: undefined })))
      .toBe(scenario.digestBeforeMixModel);
  });

  it("가장자리 단단함 0 은 생략과 같고(두 방식 모두), 0 보다 크면 달라진다", () => {
    const scenario = scenarioByName("알파가 섞인 잡음");
    expect(sha256(runScenario(scenario, { hardness: 0 }))).toBe(scenario.digestBeforeMixModel);
    expect(sha256(runScenario(scenario, { hardness: 0, mixModel: "rgb" }))).toBe(scenario.digestBeforeMixModel);
    expect(Array.from(runScenario(scenario, { hardness: 0, mixModel: "pigment" })))
      .toEqual(Array.from(runScenario(scenario, { mixModel: "pigment" })));
    expect(sha256(runScenario(scenario, { hardness: 0.35 }))).not.toBe(scenario.digestBeforeMixModel);
  });

  it.each([undefined, { mixModel: "rgb" }] as const)(
    "옵션 %j 는 WASM 빠른 경로를 예전과 같은 인자로 한 번 부른다",
    (options) => {
      const scenario = scenarioByName("알파가 섞인 잡음");
      const data = runScenario(scenario, options);

      expect(bridge.tryWasmSmudgeStrokeInPlace).toHaveBeenCalledTimes(1);
      const [rgba, w, h, pointsXy, wasmOptions] = bridge.tryWasmSmudgeStrokeInPlace.mock.calls[0]!;
      if (!(rgba instanceof Uint8ClampedArray)) throw new Error("WASM 다리가 픽셀 배열을 받지 못했어요.");
      expect(rgba.buffer).toBe(data.buffer);
      expect(rgba.length).toBe(scenario.w * scenario.h * 4);
      expect([w, h]).toEqual([scenario.w, scenario.h]);
      expect(pointsXy).toEqual(new Float32Array(scenario.points.flatMap((point) => [point.x, point.y])));
      // toStrictEqual 이라 키가 하나라도 늘거나(예: mixModel) hardness 가 undefined 가 아니게 되면 실패한다.
      expect(wasmOptions).toStrictEqual({
        radiusPx: 7.5,
        strength: 0.65,
        hardness: undefined,
        fingerRgba: [0, 0, 0, 255],
        fingerAmount: 0,
        fingerDecay: 0.18,
      });
    },
  );

  it.each([{ hardness: 0.35 }, { hardness: 0.35, mixModel: "rgb" }] as const)(
    "옵션 %j 는 가장자리 단단함 값을 WASM 빠른 경로에 그대로 넘긴다",
    (options) => {
      runScenario(scenarioByName("알파가 섞인 잡음"), options);

      expect(bridge.tryWasmSmudgeStrokeInPlace).toHaveBeenCalledTimes(1);
      expect(bridge.tryWasmSmudgeStrokeInPlace.mock.calls[0]![4]).toStrictEqual({
        radiusPx: 7.5,
        strength: 0.65,
        hardness: 0.35,
        fingerRgba: [0, 0, 0, 255],
        fingerAmount: 0,
        fingerDecay: 0.18,
      });
    },
  );

  it.each([undefined, { mixModel: "rgb" }] as const)(
    "옵션 %j 는 WASM 빠른 경로가 처리하면 JS 루프를 돌지 않는다",
    (options) => {
      bridge.tryWasmSmudgeStrokeInPlace.mockReturnValue(true);
      const scenario = scenarioByName("알파가 섞인 잡음");
      // 모의 다리는 픽셀을 건드리지 않으므로, JS 루프가 돌지 않았다면 입력 그대로다.
      expect(Array.from(runScenario(scenario, options))).toEqual(Array.from(scenario.make()));
    },
  );
});

describe("smudgeStroke mixModel — pigment", () => {
  it("WASM 빠른 경로를 부르지 않고 JS 루프로 계산한다", () => {
    const scenario = scenarioByName("파랑에서 노랑으로");
    const viaJsLoop = runScenario(scenario, { mixModel: "pigment" });
    expect(bridge.tryWasmSmudgeStrokeInPlace).not.toHaveBeenCalled();

    // 다리가 "처리했다"고 답하는 환경이어도 물감 방식은 다리를 거치지 않으므로 결과가 같다.
    bridge.tryWasmSmudgeStrokeInPlace.mockReturnValue(true);
    const withFastPathAvailable = runScenario(scenario, { mixModel: "pigment" });
    expect(bridge.tryWasmSmudgeStrokeInPlace).not.toHaveBeenCalled();
    expect(Array.from(withFastPathAvailable)).toEqual(Array.from(viaJsLoop));
    expect(sha256(viaJsLoop)).not.toBe(scenario.digestBeforeMixModel);
  });

  it("파랑을 노랑 쪽으로 문지르면 길 가운데가 또렷한 초록이 되고, rgb 방식은 회색빛 초록에 그친다", () => {
    const scenario = scenarioByName("파랑에서 노랑으로");
    const rgb = runScenario(scenario, { mixModel: "rgb" });
    const pigment = runScenario(scenario, { mixModel: "pigment" });
    const row = 24; // 획이 지나는 줄

    // 실제 값 기록(획 한가운데, 두 색이 만난 자리).
    expect(pixelAt(rgb, scenario.w, 56, row)).toEqual([146, 151, 73, 255]);
    expect(pixelAt(pigment, scenario.w, 56, row)).toEqual([85, 187, 83, 255]);
    expect(pixelAt(rgb, scenario.w, 60, row)).toEqual([194, 179, 40, 255]);
    expect(pixelAt(pigment, scenario.w, 60, row)).toEqual([107, 195, 74, 255]);

    // 물감: x=55..61 이 모두 g > r, g > b 이고 그 차이가 70 이상이다(실측 72~102).
    for (let x = 55; x <= 61; x += 1) {
      const [r, g, b] = pixelAt(pigment, scenario.w, x, row);
      expect(g).toBeGreaterThan(r);
      expect(g).toBeGreaterThan(b);
      expect(greenMargin(pixelAt(pigment, scenario.w, x, row))).toBeGreaterThanOrEqual(70);
    }

    // rgb: 두 색을 직선으로 이은 색이라 초록 여유가 어디서도 25 를 넘지 못한다(실측 최대 23). 물감은 100 을 넘는다.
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
    expect({ rgbBest, pigmentBest }).toEqual({ rgbBest: 23, pigmentBest: 102 });
    expect({ rgbClearlyGreen, pigmentClearlyGreen }).toEqual({ rgbClearlyGreen: 0, pigmentClearlyGreen: 76 });
  });

  it.each(SCENARIOS)("$name: 알파 채널은 rgb 방식과 같다", (scenario) => {
    const rgb = runScenario(scenario, { ...scenario.options, mixModel: "rgb" });
    const pigment = runScenario(scenario, { ...scenario.options, mixModel: "pigment" });
    const alphaOf = (data: Uint8ClampedArray): number[] => Array.from(data).filter((_, index) => index % 4 === 3);
    expect(alphaOf(pigment)).toEqual(alphaOf(rgb));
  });

  it("색이 실제로 달라지는 시나리오에서만 색이 달라진다(알파 비교가 헛돌지 않게 하는 확인)", () => {
    const changed = (name: string): boolean => {
      const scenario = scenarioByName(name);
      return sha256(runScenario(scenario, { ...scenario.options, mixModel: "pigment" })) !== scenario.digestBeforeMixModel;
    };
    expect(changed("불투명한 두 색 경계")).toBe(true);
    expect(changed("알파가 섞인 잡음")).toBe(true);
    expect(changed("잡음 + 손끝 색")).toBe(true);
    // 한 색을 투명한 곳으로 밀 때는 섞을 다른 색이 없어 기존 식만 쓴다.
    expect(changed("투명한 가장자리")).toBe(false);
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
        expect([r, g, b]).toEqual([255, 211, 0]);
      }
    }
    expect(visibleBeyondEdge).toBeGreaterThan(50);

    // 거의 보이지 않는 파랑(알파 3/255) 위로 노랑을 밀면, 물감 양이 알파만큼만 반영돼 또렷이 보이는 픽셀은 노랑 그대로다.
    // (섞는 비율을 알파로 가중하지 않으면 여기가 초록으로 물든다.)
    // 실측: 알파 96 이상 28 픽셀은 r ≥ 250, g 211~212, b ≤ 5. 알파 64~95 는 파랑 물감 몫만큼 연두 쪽으로 조금 기운다
    // (가장 많이 기운 픽셀이 (229,214,21,76), 같은 자리의 rgb 방식은 (249,207,4,76)).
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
          expect(r).toBeGreaterThanOrEqual(245);
          expect(Math.abs(g - 211)).toBeLessThanOrEqual(4);
          expect(b).toBeLessThanOrEqual(10);
        } else {
          soft += 1;
          expect(r).toBeGreaterThanOrEqual(225);
          expect(Math.abs(g - 211)).toBeLessThanOrEqual(4);
          expect(b).toBeLessThanOrEqual(25);
        }
      }
    }
    expect({ solid, soft }).toEqual({ solid: 28, soft: 15 });
    expect(pixelAt(intoFaintBlue, w, 20, 9)).toEqual([229, 214, 21, 76]);
  });

  it("두 번 돌려도 결과가 같다", () => {
    for (const scenario of SCENARIOS) {
      const first = runScenario(scenario, { ...scenario.options, mixModel: "pigment" });
      const second = runScenario(scenario, { ...scenario.options, mixModel: "pigment" });
      expect(sha256(second)).toBe(sha256(first));
    }
    // 프로세스가 달라도 같은 값인지 — 실행해 뽑아 둔 다이제스트.
    expect(sha256(runScenario(scenarioByName("파랑에서 노랑으로"), { mixModel: "pigment" })))
      .toBe("21b990fd13f0264d882b738e26a025420a529c705b1005d55d098c557d35bad5");
    expect(sha256(runScenario(scenarioByName("알파가 섞인 잡음"), { mixModel: "pigment" })))
      .toBe("1dd119bef5148e6bedc9c0a84d3dd7b16cec270970719fd5a71d99e413e2a4d2");
  });
});

/**
 * 도장 한 번(리샘플 결과가 두 점)의 기대값을 명세의 식으로 따로 계산한다.
 * 색: 두 알파가 모두 엡실론보다 크고 한 채널이라도 8 넘게 다르면 물감 비율
 *     f = srcA·amount / (destA·(1 − amount) + srcA·amount) 로 섞는다. f 가 0·1 에서 1/16 이상 떨어져 있으면 KM7(dest, src, f),
 *     1/64 이하로 가까우면 기존 프리멀티플라이드 보간, 그 사이는 같은 f 의 직선 보간에서 KM7 쪽으로 smoothstep 만큼 옮긴 값이다.
 *     나머지 픽셀은 기존 프리멀티플라이드 보간.
 * 알파: 방식과 무관하게 dest + (src − dest)·amount.
 */
function expectedSingleDab(
  before: Uint8ClampedArray,
  w: number,
  h: number,
  prev: SmudgePixelPoint,
  curr: SmudgePixelPoint,
  radiusPx: number,
  strength: number,
  hardness: number | undefined,
): {
  readonly data: Uint8ClampedArray;
  readonly pigmentPixels: number;
  readonly rampPixels: number;
  readonly lerpPixels: number;
} {
  const data = new Uint8ClampedArray(before);
  const mixed = new Float64Array(3);
  const clampIndex = (value: number, max: number): number => Math.min(max, Math.max(0, value));
  let pigmentPixels = 0;
  let rampPixels = 0;
  let lerpPixels = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const amount = strength * smudgeBrushWeight(x - curr.x, y - curr.y, radiusPx, hardness);
      if (amount <= 0) continue;
      const srcX = clampIndex(Math.round(x + (prev.x - curr.x)), w - 1);
      const srcY = clampIndex(Math.round(y + (prev.y - curr.y)), h - 1);
      const dest = pixelAt(before, w, x, y);
      const src = pixelAt(before, w, srcX, srcY);
      const destA = dest[3]! / 255;
      const srcA = src[3]! / 255;
      const outAlpha = destA + (srcA - destA) * amount;
      const idx = (y * w + x) * 4;
      if (outAlpha > SMUDGE_PREMULTIPLY_EPSILON) {
        const farApart = [0, 1, 2].some((channel) => Math.abs(dest[channel]! - src[channel]!) > 8);
        const f = (srcA * amount) / (destA * (1 - amount) + srcA * amount);
        const edge = Math.min(f, 1 - f);
        if (destA > SMUDGE_PREMULTIPLY_EPSILON && srcA > SMUDGE_PREMULTIPLY_EPSILON && farApart && edge > 1 / 64) {
          mixKm7SpectralSrgb8Into(dest[0]!, dest[1]!, dest[2]!, src[0]!, src[1]!, src[2]!, f, mixed);
          if (edge < 1 / 16) {
            const ramp = (edge - 1 / 64) / (1 / 16 - 1 / 64);
            const k = ramp * ramp * (3 - 2 * ramp);
            for (let channel = 0; channel < 3; channel += 1) {
              const straight = dest[channel]! + (src[channel]! - dest[channel]!) * f;
              mixed[channel] = straight + (mixed[channel]! - straight) * k;
            }
            rampPixels += 1;
          }
          data.set(mixed, idx);
          pigmentPixels += 1;
        } else {
          const inverse = 1 / outAlpha;
          for (let channel = 0; channel < 3; channel += 1) {
            const destPremultiplied = dest[channel]! * destA;
            const srcPremultiplied = src[channel]! * srcA;
            data[idx + channel] = (destPremultiplied + (srcPremultiplied - destPremultiplied) * amount) * inverse;
          }
          lerpPixels += 1;
        }
      }
      data[idx + 3] = dest[3]! + (src[3]! - dest[3]!) * amount;
    }
  }
  return { data, pigmentPixels, rampPixels, lerpPixels };
}

describe("smudgeStroke mixModel — pigment 식", () => {
  // 반경 6 의 리샘플 간격은 2.1 이라 길이 2 인 획은 [시작, 끝] 두 점 = 도장 한 번이다.
  const W = 20;
  const H = 13;
  const PREV = { x: 8, y: 6 };
  const CURR = { x: 10, y: 6 };
  const RADIUS = 6;

  it.each([undefined, 0.5])("도장 한 번의 모든 픽셀이 명세의 식과 같다(단단함 %s)", (hardness) => {
    const before = noiseImage(W, H, 0x9e37);
    // 잡음만으로는 "거의 같은 색" 쌍이 드물어, 기존 보간 분기를 타는 평평한 띠를 넣는다.
    for (let x = 4; x < 12; x += 1) before.set([90, 140, 60, 200], (3 * W + x) * 4);
    const strength = 0.7;

    const actual = new Uint8ClampedArray(before);
    smudgeStroke(actual, W, H, [PREV, CURR], RADIUS, strength, { hardness, mixModel: "pigment" });
    const expected = expectedSingleDab(before, W, H, PREV, CURR, RADIUS, strength, hardness);

    expect(expected.pigmentPixels).toBeGreaterThan(20);
    // 붓 가장자리 이음 구간(1/64 < f < 1/16)도 실제로 지나야 그 식까지 본 것이다(실측 9·11 픽셀).
    expect(expected.rampPixels).toBeGreaterThan(5);
    expect(expected.lerpPixels).toBeGreaterThan(5);
    expect(Array.from(actual)).toEqual(Array.from(expected.data));
    // 같은 입력의 rgb 결과와는 달라야 이 비교가 물감 분기를 실제로 본 것이다.
    const rgb = new Uint8ClampedArray(before);
    smudgeStroke(rgb, W, H, [PREV, CURR], RADIUS, strength, { hardness, mixModel: "rgb" });
    expect(Array.from(actual)).not.toEqual(Array.from(rgb));
  });

  it("채널 차이가 8 이하면 기존 보간을 쓰고, 9 부터 물감 혼색을 쓴다", () => {
    // 도장 중심(가중치 1) 픽셀은 amount = strength 이고, 소스는 왼쪽으로 두 칸 떨어진 픽셀이다.
    const centerAfter = (src: Rgba): Rgba => {
      const data = fill(W, H, (x, y) => (x === PREV.x && y === PREV.y ? src : [0, 0, 0, 255]));
      smudgeStroke(data, W, H, [PREV, CURR], RADIUS, 0.5, { mixModel: "pigment" });
      return pixelAt(data, W, CURR.x, CURR.y);
    };
    // 차이 8: 0 + (8 − 0)·0.5 = 4 (기존 보간).
    expect(centerAfter([8, 8, 8, 255])).toEqual([4, 4, 4, 255]);
    // 차이 9: KM7(검정, (9,9,9), 0.5) = 7.795… → 8. 기존 보간이었다면 4.5 → 4 다.
    const mixed = new Float64Array(3);
    mixKm7SpectralSrgb8Into(0, 0, 0, 9, 9, 9, 0.5, mixed);
    expect(Array.from(new Uint8ClampedArray(mixed))).toEqual([8, 8, 8]);
    expect(centerAfter([9, 9, 9, 255])).toEqual([8, 8, 8, 255]);
    // 한 채널만 9 차이여도 물감 혼색이다.
    mixKm7SpectralSrgb8Into(0, 0, 0, 9, 0, 0, 0.5, mixed);
    expect(centerAfter([9, 0, 0, 255])).toEqual([...new Uint8ClampedArray(mixed), 255]);
    expect(centerAfter([9, 0, 0, 255])[1]).toBeGreaterThan(0);
  });

  /** 도장 중심 픽셀의 결과 — 가중치 1 이고 두 색이 불투명이라 물감 비율 f 가 strength 와 같다. */
  const centerMix = (dest: Rgba, src: Rgba, strength: number, mixModel: SmudgeMixModel): Rgba => {
    const data = fill(W, H, (x, y) => (x === PREV.x && y === PREV.y ? src : dest));
    smudgeStroke(data, W, H, [PREV, CURR], RADIUS, strength, { mixModel });
    return pixelAt(data, W, CURR.x, CURR.y);
  };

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
    // 문지르기가 이 줄의 검정 선에 실제로 닿았다(실측 54 픽셀).
    expect(touchedInk).toBeGreaterThan(20);
    // 붓 안쪽 줄은 여전히 물감 방식이 다르다.
    expect(Array.from(pigment)).not.toEqual(Array.from(rgb));
  });
});
