import { describe, expect, it } from "vitest";

import { createWetMixStrokeSession, wetMixStroke, type WetMixSettings } from "../brush/studio-wet-mix";
import { createDodgeBurnStrokeSession, dodgeBurnStroke, type DodgeBurnSettings } from "./dodge-burn";
import { createSmudgeStrokeSession, smudgeStroke, type SmudgeStrokeOptions } from "./smudge";
import type { SmudgePixelPoint } from "./smudge-path";

import type { RetouchDirtyRect, RetouchStrokeSession } from "./retouch-stroke-session";

const W = 220, H = 150;

/** 색이 다른 띠와 반투명·투명 칸이 섞인 바닥. */
function ground(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const at = (y * W + x) * 4, band = Math.floor(x / 37) % 4;
    data.set([[20, 70, 180, 255], [250, 210, 20, 255], [180, 30, 60, 128], [0, 0, 0, 0]][band]!, at);
    if (band < 2) data[at] = (data[at]! + y) % 256;
  }
  return data;
}

function wander(count: number, seed: number): SmudgePixelPoint[] {
  const points: SmudgePixelPoint[] = [];
  let x = 24, y = 40, state = seed;
  const next = () => { state = Math.imul(state ^ (state >>> 13), 0x5bd1_e995) + 0x9e37_79b9 | 0; return ((state >>> 0) % 1000) / 1000; };
  for (let index = 0; index < count; index += 1) {
    points.push({ x, y });
    if (index % 9 === 4) continue; // 멈춘 구간
    x += (next() - 0.28) * 14;
    y += (next() - 0.42) * 12;
  }
  return points;
}

/** 곧은 획: 도장이 받은 점 바로 위에 떨어져, 속도를 아직 모르는 경계를 지난다. */
const straight = Array.from({ length: 30 }, (_, index) => ({ x: 20 + index * 6, y: 75 }));

const paint = { r: 255, g: 211, b: 0 };
const base: WetMixSettings = { radiusPx: 11, hardness: 0.5, strength: 0.6, wetness: 0.55, pickup: 0.45, paintColor: paint };
const wetMix: readonly (readonly [string, WetMixSettings])[] = [
  ["기본", base],
  ["물감이 닳고 흐려지며 무작위로 흔들림", { ...base, loadDepletion: 0.06, blur: 0.5, blurJitter: 0.4, wetnessJitter: 0.3, solventDilution: 0.2 }],
  ["강모 결과 캔버스 결", { ...base, bristleStreak: 0.7, paperGrainDepth: 0.4, mixModel: "spectral-wgm", spectralBands: 7 }],
  ["속도에 따른 알파 문턱", { ...base, alphaThreshold: 0.3 }],
  ["잠재 안료", { ...base, mixModel: "latent-pigment" }],
  ["색상환", { ...base, mixModel: "ryb" }],
  ["젖은 가장자리 마무리", { ...base, vividEdgeStrength: 0.6 }],
];

function drive(session: RetouchStrokeSession, points: readonly SmudgePixelPoint[], chunk: number): RetouchDirtyRect[] {
  const rects: RetouchDirtyRect[] = [];
  for (let index = 0; index < points.length; index += chunk) {
    const rect = session.extend(points.slice(index, index + chunk));
    if (rect) rects.push(rect);
  }
  const last = session.finish();
  if (last) rects.push(last);
  return rects;
}

/** 돌려받은 네모 밖에서는 한 바이트도 바뀌지 않았는지. */
function changedOutside(before: Uint8ClampedArray, after: Uint8ClampedArray, rects: readonly RetouchDirtyRect[]): number {
  let outside = 0;
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const at = (y * W + x) * 4;
    if ([0, 1, 2, 3].every((channel) => before[at + channel] === after[at + channel])) continue;
    if (!rects.some((rect) => x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height)) outside += 1;
  }
  return outside;
}

describe("긋는 동안 이어서 계산하는 리터치 획", () => {
  describe.each([["구불구불한 획", wander(70, 5)], ["곧은 획", straight], ["한 번 찍기", [{ x: 60, y: 60 }]]] as const)("%s", (_, points) => {
    it.each(wetMix)("혼색 · %s: 점을 나눠 넣어도 한 번에 그은 것과 바이트까지 같다", (_name, settings) => {
      const once = wetMixStroke(ground(), W, H, points, settings);
      for (const chunk of [1, 4]) {
        const live = ground();
        const rects = drive(createWetMixStrokeSession(live, W, H, settings), points, chunk);
        expect(live).toEqual(once);
        expect(changedOutside(ground(), live, rects)).toBe(0);
      }
    });

    it.each<readonly [string, SmudgeStrokeOptions]>([
      ["RGB", {}],
      ["물감처럼", { mixModel: "pigment", hardness: 0.6 }],
      ["손끝 색", { mixModel: "pigment", fingerPaintColor: paint, fingerPaintAmount: 0.8 }],
    ])("문지르기 · %s: 점을 나눠 넣어도 결과가 같고, 바뀐 네모 밖은 그대로다", (_name, options) => {
      const whole = ground(), live = ground();
      drive(createSmudgeStrokeSession(whole, W, H, 12, 0.5, options), points, points.length);
      const rects = drive(createSmudgeStrokeSession(live, W, H, 12, 0.5, options), points, 1);
      expect(live).toEqual(whole);
      expect(changedOutside(ground(), live, rects)).toBe(0);
      if (options.mixModel === "pigment") expect(live).toEqual(smudgeStroke(ground(), W, H, points, 12, 0.5, options));
    });

    it.each<readonly [string, Partial<DodgeBurnSettings>]>([
      ["닷지", { mode: "dodge" }], ["번", { mode: "burn", range: "shadows" }], ["스펀지", { mode: "sponge", sponge: "desaturate" }],
    ])("닷지/번 · %s: 점을 나눠 넣어도 결과가 같고, 바뀐 네모 밖은 그대로다", (_name, mode) => {
      const settings: DodgeBurnSettings = { radiusPx: 12, hardness: 0.4, exposure: 40, mode: "dodge", range: "midtones", sponge: "saturate", ...mode };
      const whole = ground(), live = ground();
      drive(createDodgeBurnStrokeSession(whole, W, H, settings), points, points.length);
      const rects = drive(createDodgeBurnStrokeSession(live, W, H, settings), points, 1);
      expect(live).toEqual(whole);
      expect(changedOutside(ground(), live, rects)).toBe(0);
      expect(largestDifference(live, dodgeBurnStroke(ground(), W, H, points, settings))).toBeLessThanOrEqual(1);
    });
  });

  describe("도장마다 크기와 세기가 다른 획", () => {
    const dodge: DodgeBurnSettings = { radiusPx: 12, hardness: 0.4, exposure: 40, mode: "burn", range: "midtones", sponge: "saturate" };
    type Brush = (data: Uint8ClampedArray, radius: number, strength: number) => RetouchStrokeSession;
    const brushes: readonly (readonly [string, Brush])[] = [
      ["문지르기", (data, radius, strength) => createSmudgeStrokeSession(data, W, H, 12 * radius, 0.5 * strength, {})],
      ["물감처럼 문지르기", (data, radius, strength) => createSmudgeStrokeSession(data, W, H, 12 * radius, 0.5 * strength, { mixModel: "pigment", hardness: 0.6 })],
      ["닷지/번", (data, radius, strength) => createDodgeBurnStrokeSession(data, W, H, { ...dodge, radiusPx: 12 * radius, exposure: 40 * strength })],
      ["혼색", (data, radius, strength) => createWetMixStrokeSession(data, W, H, { ...wetMix[1]![1], radiusPx: 12 * radius, strength: 0.6 * strength, blur: 0.5 * strength })],
    ];
    const drawn = (brush: Brush, points: readonly SmudgePixelPoint[], radius = 1, strength = 1) => {
      const data = ground();
      drive(brush(data, radius, strength), points, points.length);
      return data;
    };
    const evenly = (weight: { readonly size?: number; readonly strength?: number }) => wander(70, 5).map((point) => ({ ...point, ...weight }));

    it.each(brushes)("%s: 세기를 고르게 절반으로 누른 획은 세기가 절반인 붓의 획과 같다", (_name, brush) => {
      expect(drawn(brush, evenly({ strength: 0.5 }))).toEqual(drawn(brush, wander(70, 5), 1, 0.5));
      expect(drawn(brush, evenly({ strength: 1, size: 1 }))).toEqual(drawn(brush, wander(70, 5)));
    });

    // 혼색은 손의 빠르기를 고른 붓 크기로 재므로, 크기만 줄인 획이 작은 붓의 획과 똑같지는 않다.
    it.each(brushes.slice(0, 3))("%s: 크기를 고르게 절반으로 누른 획은 반경이 절반인 붓의 획과 같다", (_name, brush) => {
      expect(drawn(brush, evenly({ size: 0.5 }))).toEqual(drawn(brush, wander(70, 5), 0.5));
    });

    it("혼색: 크기를 줄이면 칠하는 폭이 그만큼 준다", () => {
      const height = (size: number) => {
        const data = drawn(brushes[3]![1], straight.map((point) => ({ ...point, size }))), before = ground();
        const rows = Array.from({ length: H }, (_, y) => y).filter((y) => data.subarray(y * W * 4, (y + 1) * W * 4).some((value, at) => value !== before[y * W * 4 + at]));
        return rows.at(-1)! - rows[0]! + 1;
      };
      expect(height(1)).toBeGreaterThan(20);
      expect(height(0.5)).toBeLessThanOrEqual(Math.ceil(height(1) / 2) + 1);
    });

    it.each(brushes)("%s: 긋는 사이 크기와 세기가 바뀌어도, 나눠 넣은 결과가 같고 바뀐 네모 밖은 그대로다", (_name, brush) => {
      const points = wander(70, 5).map((point, index) => ({ ...point, size: 0.2 + (index * 7 % 9) / 10, strength: (index * 5 % 11) / 10 }));
      const whole = drawn(brush, points), live = ground();
      const rects = drive(brush(live, 1, 1), points, 1);
      expect(live).toEqual(whole);
      expect(whole).not.toEqual(drawn(brush, wander(70, 5)));
      expect(changedOutside(ground(), live, rects)).toBe(0);
    });
  });

  it("긋는 동안에는 도장 수의 상한을 따로 정할 수 있다: 긴 획이 중간에서 끊기지 않는다", () => {
    const long = Array.from({ length: 2600 }, (_, index) => ({ x: 20 + (index % 180), y: 20 + Math.floor(index / 180) * 7 }));
    const tiny: WetMixSettings = { ...base, radiusPx: 2 };
    const short = ground(), full = ground();
    drive(createWetMixStrokeSession(short, W, H, tiny), long, 50);
    drive(createWetMixStrokeSession(full, W, H, tiny, { dabLimit: 100_000 }), long, 50);
    const lastRow = 20 + Math.floor(2599 / 180) * 7;
    const rowChanged = (data: Uint8ClampedArray) => data.subarray(lastRow * W * 4, (lastRow + 1) * W * 4).some((value, index) => value !== ground()[lastRow * W * 4 + index]);
    expect([rowChanged(short), rowChanged(full)]).toEqual([false, true]);
  });
});

function largestDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let most = 0;
  for (let index = 0; index < a.length; index += 1) most = Math.max(most, Math.abs(a[index]! - b[index]!));
  return most;
}
