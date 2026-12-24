/** 붓끝 모양으로 그은 세 픽셀 붓의 획이 지켜야 할 것. 둥근 붓이 그대로인지는 `retouch-round-brush.test.ts` 가 본다. */
import { describe, expect, it, vi } from "vitest";

import { createWetMixStrokeSession, type WetMixSettings } from "../brush/studio-wet-mix";
import { planStudioRasterRetouchRegion, translateStudioRasterRetouchPoints } from "../render/studio-raster-retouch-region";
import * as wasmBridge from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { createDodgeBurnStrokeSession, dodgeBurnStroke, type DodgeBurnSettings } from "./dodge-burn";
import { dodgeBurnBrushFalloff } from "./dodge-burn-brush";
import { cropRetouchTip, RETOUCH_TIP_SIDE, type RetouchTip } from "./retouch-tip";
import { createSmudgeStrokeSession } from "./smudge";
import { smudgeReadMargin } from "./smudge-path";

import type { RetouchDabPoint } from "./retouch-dab-path";
import type { RetouchDirtyRect, RetouchStrokeSession, RetouchStrokeSessionOptions } from "./retouch-stroke-session";

const W = 260, H = 200, SIDE = RETOUCH_TIP_SIDE, MIDDLE = (SIDE - 1) / 2;

function tipOf(at: (u: number, v: number) => number, extra: Partial<RetouchTip> = {}): RetouchTip {
  const cells = Uint8Array.from({ length: SIDE * SIDE }, (_, index) => {
    const u = (index % SIDE - MIDDLE) / (MIDDLE - 0.5), v = (Math.floor(index / SIDE) - MIDDLE) / (MIDDLE - 0.5);
    return Math.hypot(u, v) <= 0.98 ? Math.round(255 * at(u, v)) : 0;
  });
  return { cells, follows: true, rest: 0, angle: 0, wander: 0, layers: [], ...extra };
}

const comb = tipOf((_u, v) => (Math.floor((v + 1) * 4) % 2 === 0 ? 1 : 0));
const paper = {
  width: 24, height: 40, texels: Uint8Array.from({ length: 960 }, (_, index) => (index * 37) % 256),
  kept: Uint8Array.from({ length: 256 }, (_, value) => 40 + Math.round(value * 0.84)),
  reads: [{ uX: 0.61, uY: 0.12, u0: -4.2, vX: -0.12, vY: 0.61, v0: 9.9, weight: 1 }],
};
const tips: readonly (readonly [string, RetouchTip])[] = [
  ["획을 따라 도는 빗", comb],
  ["종이 결을 읽는 비스듬한 납작붓", tipOf((_u, v) => (Math.abs(v) < 0.3 ? 1 : 0), { follows: false, angle: -0.6, layers: [paper] })],
  ["도장마다 도는 가지", tipOf((u, v) => (Math.abs(u) < 0.1 || Math.abs(v - 0.3) < 0.1 ? 0.8 : 0), { wander: Math.PI, layers: [paper, { ...paper, reads: [{ ...paper.reads[0]!, uX: 0.2 }] }] })],
];

const dodge: Omit<DodgeBurnSettings, "radiusPx"> = { hardness: 0.5, exposure: 60, mode: "dodge", range: "midtones", sponge: "saturate" };
const mix: Omit<WetMixSettings, "radiusPx"> = { hardness: 0.5, strength: 0.6, wetness: 0.5, pickup: 0.45, paintColor: { r: 30, g: 90, b: 200 } };
type Open = (data: Uint8ClampedArray, w: number, h: number, radius: number, tip: RetouchTip, options?: RetouchStrokeSessionOptions) => RetouchStrokeSession;
/** 셋째 값은 흐리는 양이 붓의 반지름에서 차지하는 몫이다. */
const tools: readonly (readonly [string, Open, number])[] = [
  ["문지르기", (data, w, h, radius, tip, options) => createSmudgeStrokeSession(data, w, h, radius, 0.6, { tip }, options), 0],
  ["물감처럼 문지르기", (data, w, h, radius, tip, options) => createSmudgeStrokeSession(data, w, h, radius, 0.7, { tip, mixModel: "pigment" }, options), 0],
  ["닷지", (data, w, h, radius, tip, options) => createDodgeBurnStrokeSession(data, w, h, { ...dodge, radiusPx: radius, tip }, options), 0],
  ["번", (data, w, h, radius, tip, options) => createDodgeBurnStrokeSession(data, w, h, { ...dodge, mode: "burn", radiusPx: radius, tip }, options), 0],
  ["스펀지", (data, w, h, radius, tip, options) => createDodgeBurnStrokeSession(data, w, h, { ...dodge, mode: "sponge", radiusPx: radius, tip }, options), 0],
  ["혼색", (data, w, h, radius, tip, options) => createWetMixStrokeSession(data, w, h, { ...mix, radiusPx: radius, tip }, options), 0],
  ["흐리는 혼색", (data, w, h, radius, tip, options) => createWetMixStrokeSession(data, w, h, { ...mix, blur: 0.6, radiusPx: radius, tip }, options), 0.25],
];

function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647;
}

/** 자리마다 색이 다르고 군데군데 비치는 바닥. */
function noise(seed: number): Uint8ClampedArray {
  const next = randomNumbers(seed);
  return Uint8ClampedArray.from({ length: W * H * 4 }, (_, index) => (index % 4 === 3 && index % 20 !== 3 ? 255 : Math.floor(next() * 256)));
}

function randomStroke(next: () => number, tap: boolean): RetouchDabPoint[] {
  let x = 40 + next() * 180, y = 40 + next() * 120;
  const points: RetouchDabPoint[] = [{ x, y }], pen = next() < 0.4;
  for (let index = 0; index < (tap ? 0 : 9); index += 1) {
    x += (next() - 0.5) * 34;
    y += (next() - 0.5) * 34;
    points.push(pen ? { x, y, size: 0.3 + 0.7 * next(), strength: 0.3 + 0.7 * next() } : { x, y });
  }
  return points;
}

describe.each(tools)("%s", (tool, open, blurReach) => {
  it.each(tips)("%s: 점을 어떻게 나눠 받든 결과가 같고, 미리 알린 네모 밖은 건드리지 않는다", (_tip, tip) => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const next = randomNumbers(seed * 7919), radius = 3 + next() * 30, points = randomStroke(next, seed % 9 === 0);
      const before = noise(seed), once = before.slice(), many = before.slice(), told = new Uint8Array(W * H);
      const mark = ({ x, y, width, height }: RetouchDirtyRect) => {
        for (let row = y; row < y + height; row += 1) told.fill(1, row * W + x, row * W + x + width);
      };
      const whole = open(once, W, H, radius, tip, { beforeDab: mark });
      whole.extend(points);
      whole.finish();
      const parts = open(many, W, H, radius, tip);
      for (let at = 0; at < points.length;) {
        const count = 1 + Math.floor(next() * 4);
        parts.extend(points.slice(at, at + count));
        at += count;
      }
      parts.finish();
      expect(Buffer.compare(Buffer.from(once), Buffer.from(many))).toBe(0);
      let outside = 0, changed = 0;
      for (let at = 0; at < once.length; at += 1) {
        if (once[at] === before[at]) continue;
        changed += 1;
        if (!told[at >> 2]) outside += 1;
      }
      expect(outside).toBe(0);
      if (points.length > 1) expect(changed).toBeGreaterThan(0);
    }
  });

  it.each(tips)("%s: 획이 닿는 곳만 떼어 계산해도 그림 전체를 계산한 것과 같다", (_tip, tip) => {
    for (let seed = 1; seed <= 8; seed += 1) {
      const next = randomNumbers(seed * 104_729), radius = 3 + next() * 26, points = randomStroke(next, seed % 7 === 0), before = noise(seed + 50);
      const margin = tool.includes("문지르기") ? smudgeReadMargin(radius) : Math.max(2, Math.round(radius * blurReach) + 3);
      const region = planStudioRasterRetouchRegion(points, radius, W, H, margin)!;
      const part = new Uint8ClampedArray(region.width * region.height * 4), whole = before.slice();
      const rowOf = (data: Uint8ClampedArray, y: number) => data.subarray(((region.y + y) * W + region.x) * 4, ((region.y + y) * W + region.x + region.width) * 4);
      for (let y = 0; y < region.height; y += 1) part.set(rowOf(before, y), y * region.width * 4);
      const cut = open(part, region.width, region.height, radius, cropRetouchTip(tip, region.x, region.y));
      cut.extend(translateStudioRasterRetouchPoints(points, region));
      cut.finish();
      const full = open(whole, W, H, radius, tip);
      full.extend(points);
      full.finish();
      const joined = before.slice();
      for (let y = 0; y < region.height; y += 1) rowOf(joined, y).set(part.subarray(y * region.width * 4, (y + 1) * region.width * 4));
      expect(Buffer.compare(Buffer.from(joined), Buffer.from(whole))).toBe(0);
    }
  });

  it("빗의 살이 지나간 줄만 바뀌고 빈 줄은 그대로다", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set(x < 90 ? [170, 90, 60, 255] : [90, 120, 170, 255], (y * W + x) * 4);
    const before = data.slice(), session = open(data, W, H, 32, comb);
    session.extend([{ x: 50, y: 100 }, { x: 210, y: 100 }]);
    session.finish();
    const moved = Array.from({ length: 58 }, (_, index) => {
      const at = ((71 + index) * W + 96) * 4;
      return Math.max(...[0, 1, 2].map((channel) => Math.abs(data[at + channel]! - before[at + channel]!)));
    });
    // 살 네 개가 만드는 줄무늬: 크게 바뀐 줄과 그대로인 줄이 번갈아 나온다.
    const strongest = Math.max(...moved), bands = moved.map((value) => value > strongest * 0.5).filter((on, index, all) => on !== all[index - 1]).length;
    expect(strongest).toBeGreaterThan(6);
    expect(moved.filter((value) => value === 0).length).toBeGreaterThan(8);
    expect(bands).toBeGreaterThanOrEqual(7);
  });
});

describe("겹쳐 쌓는 붓의 세기", () => {
  const grey = () => {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let at = 0; at < data.length; at += 4) data.fill(128, at, at + 3);
    return data;
  };
  const line = [{ x: 40, y: 100 }, { x: 220, y: 100 }];
  /** 둥근 붓의 감쇠를 그대로 그림으로 옮긴 붓끝. */
  const round = tipOf((u, v) => dodgeBurnBrushFalloff(Math.min(1, Math.hypot(u, v)), 1, 0.5));

  it.each([5, 10, 30, 60, 100])("둥근 붓과 같은 모양이면 세기 %i에서 둥근 붓과 같은 만큼 칠한다", (percent) => {
    const cases: readonly ((data: Uint8ClampedArray, tip?: RetouchTip) => RetouchStrokeSession)[] = [
      (data, tip) => createDodgeBurnStrokeSession(data, W, H, { ...dodge, radiusPx: 30, exposure: percent, ...(tip ? { tip } : {}) }),
      (data, tip) => createWetMixStrokeSession(data, W, H, { ...mix, radiusPx: 30, strength: percent / 100, ...(tip ? { tip } : {}) }),
    ];
    for (const start of cases) {
      const plain = grey(), shaped = grey();
      for (const session of [start(plain), start(shaped, round)]) {
        session.extend(line);
        session.finish();
      }
      // 도장 자국의 높낮이가 겹치지 않게 도장 두 개만큼을 평균낸다.
      const mean = (data: Uint8ClampedArray, y: number) => Array.from({ length: 21 }, (_, x) => data[(y * W + 120 + x) * 4]!).reduce((a, b) => a + b, 0) / 21;
      expect(Math.abs(mean(plain, 100) - mean(shaped, 100))).toBeLessThanOrEqual(1.5);
      expect(Math.abs(mean(plain, 115) - mean(shaped, 115))).toBeLessThanOrEqual(3.5);
    }
  });

  it("짧게 끝난 획의 끝이 더 진해지지 않는다", () => {
    const flat = tipOf(() => 1);
    for (const start of [
      (data: Uint8ClampedArray) => createDodgeBurnStrokeSession(data, W, H, { ...dodge, exposure: 30, radiusPx: 20, tip: flat }),
      (data: Uint8ClampedArray) => createWetMixStrokeSession(data, W, H, { ...mix, wetness: 0, radiusPx: 20, strength: 0.2, tip: flat }),
    ]) {
      const data = grey(), session = start(data);
      session.extend([{ x: 60, y: 100 }, { x: 60 + 7 * 14 + 0.6, y: 100 }]); // 마지막 도장은 0.6px 만 움직인다.
      session.finish();
      const change = (x: number) => Math.abs(data[(100 * W + x) * 4]! - 128);
      // 마지막 도장이 온전히 겹치면 그 도장의 뒤쪽 끝(139px)부터 획의 끝까지가 가운데보다 진해진다.
      const middle = Math.max(...Array.from({ length: 15 }, (_, index) => change(100 + index)));
      expect(middle).toBeGreaterThan(12);
      expect(Math.max(...Array.from({ length: 60 }, (_, index) => change(125 + index)))).toBeLessThanOrEqual(middle + 1);
    }
  });

  it("모양이 있으면 둥근 붓만 아는 WASM 계산을 부르지 않는다", () => {
    const wasm = vi.spyOn(wasmBridge, "tryWasmDodgeBurnStrokeInPlace");
    dodgeBurnStroke(grey(), W, H, line, { ...dodge, radiusPx: 20, tip: comb });
    expect(wasm).not.toHaveBeenCalled();
    wasm.mockRestore();
  });
});

describe("앞 도장에서부터 쓸고 가는 만큼 길어진 도장", () => {
  it("큰 붓으로 비스듬히 문질러도 도장이 통째로 들어간다", () => {
    const side = 520, data = new Uint8ClampedArray(side * side * 4).fill(255), radius = 110;
    for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) if (x > 260) data.set([20, 40, 90], (y * side + x) * 4);
    const session = createSmudgeStrokeSession(data, side, side, radius, 0.6, { tip: tipOf(() => 1) });
    session.extend([{ x: 150, y: 150 }, { x: 380, y: 380 }]);
    session.finish();
    // 획이 지나간 경계의 오른쪽으로 왼쪽의 흰색이 끌려온다. 붓의 위쪽 끝과 아래쪽 끝에서 모두 그렇다.
    for (const y of [190, 260, 330]) expect(data[(y * side + 268) * 4]).toBeGreaterThan(40);
  });

  it("거의 칠하지 않고 흐리는 혼색이 도장 전체를 흐린다", () => {
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (Math.floor(y / 2) % 2 === 0) data.set([0, 0, 0], (y * W + x) * 4);
    const session = createWetMixStrokeSession(data, W, H, { ...mix, strength: 0.001, blur: 1, radiusPx: 24, tip: tipOf(() => 1) });
    session.extend([{ x: 50, y: 100 }, { x: 210, y: 100 }]);
    session.finish();
    const contrast = (y: number) => Math.max(...[0, 1, 2, 3].map((row) => data[((y + row) * W + 130) * 4]!)) - Math.min(...[0, 1, 2, 3].map((row) => data[((y + row) * W + 130) * 4]!));
    for (const y of [84, 98, 112]) expect(contrast(y)).toBeLessThan(60);
    expect(contrast(150)).toBe(255);
  });
});

describe("혼색 붓이 묻히는 색", () => {
  it("붓끝이 닿은 곳의 색만 머금는다", () => {
    // 위쪽 절반은 빨강, 아래쪽 절반은 초록이다. 위쪽만 찬 붓끝은 빨강만 머금는다.
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set(y < 100 ? [220, 20, 20, 255] : [20, 200, 20, 255], (y * W + x) * 4);
    const upper = tipOf((_u, v) => (v < -0.15 ? 1 : 0), { follows: false });
    const session = createWetMixStrokeSession(data, W, H, { ...mix, wetness: 1, pickup: 1, strength: 1, radiusPx: 30, tip: upper });
    session.extend([{ x: 60, y: 100 }, { x: 200, y: 100 }]);
    session.finish();
    expect(Array.from(data.subarray((85 * W + 130) * 4, (85 * W + 130) * 4 + 3))).toEqual([220, 20, 20]);
    expect(Array.from(data.subarray((112 * W + 130) * 4, (112 * W + 130) * 4 + 3))).toEqual([20, 200, 20]);
  });
});
