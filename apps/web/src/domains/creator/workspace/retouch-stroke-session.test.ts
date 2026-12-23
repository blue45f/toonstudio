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
