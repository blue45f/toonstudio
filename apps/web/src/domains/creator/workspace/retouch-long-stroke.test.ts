/** 긋는 동안 보여 줄 수 없는 그림(필터가 걸렸거나 아주 큰 그림)의 획은 뗀 뒤에 따로 계산한다. 그때도 끝까지 칠해야 한다. */
import { describe, expect, it, vi } from "vitest";

import * as wasmBridge from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { applyStudioRetouchWorkerRequest } from "./retouch-worker-runtime";

import type { StudioRetouchWorkerRunRequest } from "./retouch-worker-protocol";

const W = 420, H = 260, ROWS = 12, ROW = 20;

const grey = () => Uint8ClampedArray.from({ length: W * H * 4 }, (_, index) => (index % 4 === 3 ? 255 : 128));
/** 왔다 갔다 하며 열두 줄을 긋는다. 약 4,800px 이라, 반지름 4px 붓의 도장이 3,000개를 넘는다. */
const scribble = Array.from({ length: ROWS * 2 }, (_, index) => ({
  x: Math.floor((index + 1) / 2) % 2 === 0 ? 12 : W - 12, y: 14 + Math.floor(index / 2) * ROW,
}));

const requests: readonly (readonly [string, Omit<StudioRetouchWorkerRunRequest, "data" | "w" | "h" | "points">])[] = [
  ["닷지", { kind: "dodge-burn", settings: { radiusPx: 4, hardness: 0.5, exposure: 80, mode: "dodge", range: "midtones", sponge: "saturate" } }],
  ["혼색", { kind: "wet-mix", settings: { radiusPx: 4, hardness: 0.5, strength: 0.8, wetness: 0, pickup: 0, paintColor: { r: 250, g: 10, b: 10 } } }],
];

describe("따로 계산하는 아주 긴 획", () => {
  it.each(requests)("%s: 마지막 줄까지 칠한다", (_name, tool) => {
    const { data } = applyStudioRetouchWorkerRequest({ ...tool, data: grey(), w: W, h: H, points: scribble } as StudioRetouchWorkerRunRequest);
    const painted = Array.from({ length: ROWS }, (_, row) => data[((14 + row * ROW) * W + W / 2) * 4]! !== 128);
    expect(painted).toEqual(Array.from({ length: ROWS }, () => true));
  });

  it("닷지: 도장을 2,000개까지만 찍는 WASM 계산에는 긴 획을 맡기지 않는다", () => {
    const wasm = vi.spyOn(wasmBridge, "tryWasmDodgeBurnStrokeInPlace").mockReturnValue(false);
    const run = (points: typeof scribble) => {
      applyStudioRetouchWorkerRequest({ ...requests[0]![1], data: grey(), w: W, h: H, points } as StudioRetouchWorkerRunRequest);
      return wasm.mock.calls.length;
    };
    expect(run(scribble)).toBe(0);
    expect(run(scribble.slice(0, 4))).toBe(1);
    wasm.mockRestore();
  });
});
