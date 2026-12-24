import { describe, expect, it } from "vitest";

import { isPaintPigmentTableBaked } from "../brush/stroke-sandbox/pigment/paint-pigment-mixer";
import { wetMixStroke, type WetMixSettings } from "../brush/studio-wet-mix";
import { dodgeBurnStroke, type DodgeBurnSettings } from "./dodge-burn";
import { createRetouchLiveEngine } from "./retouch-live-engine";
import { smudgeStroke } from "./smudge";

import type { RetouchDabPoint } from "./retouch-dab-path";
import type { RetouchLiveFrame, RetouchLiveRequest, RetouchLiveTool } from "./retouch-live-protocol";
import type { RetouchTip } from "./retouch-tip";

const W = 160, H = 120;

function ground(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set([(x * 3 + y) % 256, (y * 5) % 256, x < 80 ? 200 : 40, 255], (y * W + x) * 4);
  return data;
}

const wetSettings: WetMixSettings = { radiusPx: 9, hardness: 0.5, strength: 0.7, wetness: 0.5, pickup: 0.4, paintColor: { r: 255, g: 211, b: 0 }, loadDepletion: 0.06 };
const wetMix: RetouchLiveTool = { kind: "wet-mix", settings: wetSettings };
/** 줄무늬 붓끝. 앞 도장에서 이 도장까지 쓸고 가므로 둥근 도장보다 길게 닿는다. */
const tip: RetouchTip = {
  cells: Uint8Array.from({ length: 128 * 128 }, (_, index) => (Math.hypot(index % 128 - 63.5, (index >> 7) - 63.5) < 62 && (index >> 7) % 20 < 10 ? 255 : 0)),
  follows: true, rest: 0, angle: 0, wander: 0, layers: [],
};
const points = Array.from({ length: 24 }, (_, index) => ({ x: 20 + index * 4.5, y: 60 + 20 * Math.sin(index / 3) }));
const samples = (list: readonly RetouchDabPoint[]) => Float64Array.from(list.flatMap(({ x, y, size = 1, strength = 1 }) => [x, y, size, strength]));

/** 엔진이 돌려준 네모들을 화면 쪽 그림에 붙인다. */
function screen(engine: ReturnType<typeof createRetouchLiveEngine>) {
  const shown = ground();
  const frames: RetouchLiveFrame[] = [];
  return {
    shown,
    frames,
    send(request: RetouchLiveRequest) {
      const frame = engine(request);
      if (!frame) return;
      frames.push(frame);
      if (!frame.rect || !frame.data) return;
      const { x, y, width, height } = frame.rect;
      for (let row = 0; row < height; row += 1) {
        shown.set(frame.data.subarray(row * width * 4, (row + 1) * width * 4), ((y + row) * W + x) * 4);
      }
    },
  };
}

function open() {
  const s = screen(createRetouchLiveEngine());
  s.send({ type: "open", width: W, height: H, pixels: ground() });
  return s;
}

function draw(s: ReturnType<typeof open>, stroke: number, tool: RetouchLiveTool, list: readonly RetouchDabPoint[], chunk: number, margin = 2) {
  s.send({ type: "begin", stroke, tool, margin });
  for (let index = 0; index < list.length; index += chunk) s.send({ type: "points", stroke, samples: samples(list.slice(index, index + chunk)) });
  s.send({ type: "end", stroke });
}

describe("긋는 동안 픽셀 획을 계산하는 엔진", () => {
  it.each<readonly [string, RetouchLiveTool, () => Uint8ClampedArray]>([
    ["혼색", wetMix, () => wetMixStroke(ground(), W, H, points, wetSettings)],
    ["물감 문지르기", { kind: "smudge", radiusPx: 11, strength: 0.6, options: { mixModel: "pigment" } }, () => smudgeStroke(ground(), W, H, points, 11, 0.6, { mixModel: "pigment" })],
    ["닷지", { kind: "dodge-burn", settings: dodge() }, () => dodgeBurnStroke(ground(), W, H, points, dodge())],
  ])("%s: 돌려받은 네모만 붙여도 획을 한 번에 그은 그림과 같다", (_name, tool, once) => {
    const s = open();
    draw(s, 1, tool, points, 3);
    expect(largestDifference(s.shown, once())).toBeLessThanOrEqual(1);
    expect(s.frames.at(-1)).toMatchObject({ stroke: 1, done: true });
    expect(s.frames.filter((frame) => frame.done)).toHaveLength(1);
  });

  it("점마다 받은 크기와 세기로 찍는다", () => {
    const pressed = points.map((point, index) => ({ ...point, size: 0.4 + index / 40, strength: 1 - index / 30 }));
    const s = open(), once = ground();
    draw(s, 1, wetMix, pressed, 3);
    wetMixStroke(once, W, H, pressed, wetSettings);
    expect(s.shown).toEqual(once);
    expect(once).not.toEqual(wetMixStroke(ground(), W, H, points, wetSettings));
  });

  // 표를 굽는 데 0.3초쯤 걸린다. 첫 획에서 구우면 그만큼 늦게 보인다.
  it("붓을 들 때 부탁하면 잠재 안료의 표를 미리 굽는다. 다른 방식에서는 굽지 않는다", () => {
    const s = open();
    s.send({ type: "warm", mixModel: "lerp" });
    expect(isPaintPigmentTableBaked()).toBe(false);
    s.send({ type: "warm", mixModel: "latent-pigment" });
    expect(isPaintPigmentTableBaked()).toBe(true);
    expect(s.frames).toEqual([]);
  });

  it("다음 획은 앞 획이 그린 그림 위에서 이어진다", () => {
    const s = open();
    draw(s, 1, wetMix, points, 4);
    draw(s, 2, wetMix, points.map(({ x, y }) => ({ x, y: y + 8 })), 4);
    const both = ground();
    wetMixStroke(both, W, H, points, wetSettings);
    wetMixStroke(both, W, H, points.map(({ x, y }) => ({ x, y: y + 8 })), wetSettings);
    expect(s.shown).toEqual(both);
  });

  it("네모마다 부탁한 만큼 둘레를 더 준다: 화면에 줄여 그릴 때 가장자리가 옆 픽셀을 읽는다", () => {
    const tight = open(), wide = open();
    draw(tight, 1, wetMix, [{ x: 80, y: 60 }], 1, 0);
    draw(wide, 1, wetMix, [{ x: 80, y: 60 }], 1, 5);
    const a = tight.frames[0]!.rect!, b = wide.frames[0]!.rect!;
    expect(b).toEqual({ x: a.x - 5, y: a.y - 5, width: a.width + 10, height: a.height + 10 });
    const corner = open();
    draw(corner, 1, wetMix, [{ x: 0, y: 0 }], 1, 5);
    expect(corner.frames[0]!.rect).toMatchObject({ x: 0, y: 0 });
  });

  it.each<readonly [string, RetouchLiveTool]>([
    ["혼색", { kind: "wet-mix", settings: { ...wetSettings, blur: 0.6, bristleStreak: 0.5 } }],
    ["문지르기", { kind: "smudge", radiusPx: 14, strength: 0.8, options: {} }],
    ["닷지", { kind: "dodge-burn", settings: dodge() }],
    ["브러시 모양으로 섞는", { kind: "wet-mix", settings: { ...wetSettings, blur: 0.6, tip } }],
    ["브러시 모양으로 문지르는", { kind: "smudge", radiusPx: 14, strength: 0.8, options: { tip } }],
    ["브러시 모양으로 밝히는", { kind: "dodge-burn", settings: { ...dodge(), tip } }],
  ])("%s 획을 긋다가 취소하면 그 획의 자국이 하나도 남지 않는다", (_name, tool) => {
    const s = open();
    draw(s, 1, wetMix, points, 4);
    s.send({ type: "begin", stroke: 2, tool, margin: 2 });
    const scribble = Array.from({ length: 60 }, (_, index) => ({ x: 80 + 70 * Math.sin(index / 5), y: 60 + 55 * Math.cos(index / 7) }));
    for (let index = 0; index < scribble.length; index += 3) s.send({ type: "points", stroke: 2, samples: samples(scribble.slice(index, index + 3)) });
    expect(s.frames.some((frame) => frame.stroke === 2 && frame.rect !== null)).toBe(true);
    s.send({ type: "cancel", stroke: 2 });
    expect(s.frames.at(-1)).toEqual({ type: "frame", stroke: 2, rect: null, data: null, done: true });

    const fresh = open();
    draw(fresh, 1, wetMix, points, 4);
    s.shown.set(fresh.shown);
    for (const each of [s, fresh]) draw(each, 3, wetMix, scribble, 5);
    expect(s.shown).toEqual(fresh.shown);
  });

  it("그림을 새로 열면 앞 그림의 획은 잊고, 모르는 획의 점은 무시한다", () => {
    const s = open();
    s.send({ type: "begin", stroke: 1, tool: wetMix, margin: 2 });
    s.send({ type: "open", width: W, height: H, pixels: ground() });
    s.send({ type: "points", stroke: 1, samples: samples(points) });
    s.send({ type: "end", stroke: 1 });
    expect(s.frames).toEqual([]);
    draw(s, 2, wetMix, points, 5);
    expect(s.shown).toEqual(wetMixStroke(ground(), W, H, points, wetSettings));
  });
});

function dodge(): DodgeBurnSettings {
  return { radiusPx: 12, hardness: 0.4, exposure: 40, mode: "dodge", range: "midtones", sponge: "saturate" };
}

function largestDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let most = 0;
  for (let index = 0; index < a.length; index += 1) most = Math.max(most, Math.abs(a[index]! - b[index]!));
  return most;
}
