/**
 * 붓끝 모양을 쓰지 않는 닷지/번과 혼색은 한 바이트도 달라지지 않는다.
 *
 * 혼색 계산은 저장된 유화 획을 다시 그릴 때도 쓰인다. 값이 하나라도 바뀌면 예전 작품이 달라진다. 문지르기는
 * `studio-smudge-pigment-mix.test.ts` 가 같은 방법으로 지킨다.
 */
import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { wetMixStroke, type WetMixSettings } from "../brush/studio-wet-mix";
import * as wasmBridge from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { createDodgeBurnStrokeSession, dodgeBurnStroke, type DodgeBurnSettings } from "./dodge-burn";

import type { RetouchDabPoint } from "./retouch-dab-path";

const W = 160, H = 110;

/** 색 띠, 반투명, 투명한 칸이 섞인 바닥. */
function ground(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
    const band = Math.floor(x / 29) % 4;
    data.set([[20 + y, 70, 180, 255], [250, 210 - y, 20, 255], [180, 30, 60, 128], [0, 0, 0, 0]][band]!, (y * W + x) * 4);
  }
  return data;
}

const plain: readonly RetouchDabPoint[] = [{ x: 14.25, y: 30 }, { x: 60, y: 62.5 }, { x: 61, y: 60 }, { x: 140, y: 40 }, { x: 96, y: 92 }];
const pen = plain.map((point, index) => ({ ...point, size: 0.4 + index * 0.15, strength: 1 - index * 0.2 }));
const tap: readonly RetouchDabPoint[] = [{ x: 47.5, y: 51 }];
const digest = (data: Uint8ClampedArray): string => createHash("sha256").update(data).digest("hex").slice(0, 16);

const dodgeBase: DodgeBurnSettings = { radiusPx: 12, hardness: 0.5, exposure: 45, mode: "dodge", range: "midtones", sponge: "saturate" };
const mixBase: WetMixSettings = {
  radiusPx: 12, hardness: 0.5, strength: 0.6, wetness: 0.55, pickup: 0.45, paintColor: { r: 200, g: 40, b: 90 },
};

describe("모양을 쓰지 않는 닷지/번", () => {
  it.each<[string, DodgeBurnSettings, readonly RetouchDabPoint[], string]>([
    ["닷지", dodgeBase, plain, "71e89b704800ca5c"],
    ["번, 펜 필압", { ...dodgeBase, mode: "burn", range: "shadows", protectTones: true }, pen, "6aebe2691cdb4d9b"],
    ["스펀지, 톡 찍기", { ...dodgeBase, mode: "sponge", hardness: 1 }, tap, "ac7f27e80ee79d43"],
  ])("%s의 결과는 그대로다", (_name, settings, points, expected) => {
    expect(digest(dodgeBurnStroke(ground(), W, H, points, settings))).toBe(expected);
    const data = ground(), session = createDodgeBurnStrokeSession(data, W, H, settings);
    for (const point of points) session.extend([point]);
    session.finish();
    expect(digest(data)).toBe(expected);
  });

  it("필압이 없는 둥근 붓은 지금처럼 WASM 계산을 먼저 부른다", () => {
    const wasm = vi.spyOn(wasmBridge, "tryWasmDodgeBurnStrokeInPlace");
    dodgeBurnStroke(ground(), W, H, plain, dodgeBase);
    expect(wasm).toHaveBeenCalledTimes(1);
    wasm.mockRestore();
  });
});

describe("모양을 쓰지 않는 혼색", () => {
  it.each<[string, WetMixSettings, readonly RetouchDabPoint[], string]>([
    ["기본", mixBase, plain, "873ef398351fcfd4"],
    ["펜 필압", mixBase, pen, "84ab0cad8d12d7dc"],
    ["톡 찍기", mixBase, tap, "f37e3a8eaae93a3c"],
    ["흐림과 무작위", { ...mixBase, blur: 0.6, blurJitter: 0.4, wetnessJitter: 0.3, loadDepletion: 0.06 }, plain, "cd3ef69796182a5e"],
    [
      "저장된 유화 획의 설정",
      { ...mixBase, loadDepletion: 0.05, mixModel: "spectral-wgm", spectralBands: 7, bristleStreak: 0.22, paperGrainDepth: 0.14 }, plain, "0d10635bfdd550f5",
    ],
  ])("%s의 결과는 그대로다", (_name, settings, points, expected) => {
    expect(digest(wetMixStroke(ground(), W, H, points, settings))).toBe(expected);
  });
});
