import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  getStudioWasmDrawingToolsTelemetry,
  setStudioWasmDrawingToolsAccelerationEnabled,
} from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import {
  attachStudioWasmSuiteAcceleratorFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "../wasm64/runtime-bridge/studio-wasm64-studio-bootstrap";
import { smudgeStroke } from "./smudge";
import type { SmudgePixelPoint } from "./smudge-path";

const REPO_ROOT = path.resolve(process.cwd());
const MEM64_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

function makeImageData(
  w: number,
  h: number,
  colorAt: (x: number, y: number) => readonly [number, number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const [r, g, b, a] = colorAt(x, y);
      const off = (y * w + x) * 4;
      data[off] = r;
      data[off + 1] = g;
      data[off + 2] = b;
      data[off + 3] = a;
    }
  }
  return data;
}

function pixelAt(data: Uint8ClampedArray, w: number, x: number, y: number): [number, number, number, number] {
  const off = (y * w + x) * 4;
  return [data[off]!, data[off + 1]!, data[off + 2]!, data[off + 3]!];
}

afterEach(() => {
  setStudioWasmDrawingToolsAccelerationEnabled(true);
  resetStudioWasm64SuiteBootstrapForTests();
});

describe("smudgeStroke × Rust WASM64 wasm_smudge_stroke_rgba 고속 경로 및 폴백 동치", () => {
  it("WASM64 장착 시 전 강도 구간(약한 1/256 잔차·중간·강한 stuck 끌기 항) 둥근 RGB · 경도 · 핑거페인팅 스머지를 Rust 커널로 실행하고 JS 폴백과 픽셀 동치 한도를 지킨다", async () => {
    await attachStudioWasmSuiteAcceleratorFromBytes(new Uint8Array(readFileSync(MEM64_PATH)));

    // 1) 단색 불변성 (WASM vs JS 완전 동일)
    const flatWasm = makeImageData(32, 16, () => [120, 64, 188, 210]);
    const flatJs = flatWasm.slice();
    const pts: SmudgePixelPoint[] = [{ x: 4, y: 8 }, { x: 26, y: 8 }];
    const beforeExec = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
    smudgeStroke(flatWasm, 32, 16, pts, 5, 0.45);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeExec + 1);
    expect(getStudioWasmDrawingToolsTelemetry().lastTool).toBe("smudge-stroke");
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    smudgeStroke(flatJs, 32, 16, pts, 5, 0.45);
    expect(flatWasm).toEqual(flatJs);

    // 2) 부드러운 그라디언트 + 경도 지정: WASM vs JS 평균 채널 오차 상한 검증
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    const gradWasm = makeImageData(32, 16, (x, y) => [x * 7, y * 12, 160, 255]);
    const gradJs = gradWasm.slice();
    smudgeStroke(gradWasm, 32, 16, pts, 4, 0.35, { hardness: 0.6 });
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeExec + 2);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    smudgeStroke(gradJs, 32, 16, pts, 4, 0.35, { hardness: 0.6 });
    let gradAbsDiff = 0;
    for (let i = 0; i < gradWasm.length; i += 1) gradAbsDiff += Math.abs(gradWasm[i]! - gradJs[i]!);
    expect(gradAbsDiff / (32 * 16 * 4)).toBeLessThan(1.5);

    // 3) 하드 에지 빨강→파랑 문지르기 (경도 지정 포함)
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    const edgeWasm = makeImageData(32, 16, (x) => (x < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const edgeJs = edgeWasm.slice();
    smudgeStroke(edgeWasm, 32, 16, pts, 4, 0.5, { hardness: 0.6 });
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeExec + 3);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    smudgeStroke(edgeJs, 32, 16, pts, 4, 0.5, { hardness: 0.6 });
    const [rW, gW, bW, aW] = pixelAt(edgeWasm, 32, 17, 8);
    const [rJ, gJ, bJ, aJ] = pixelAt(edgeJs, 32, 17, 8);
    expect(rW).toBeGreaterThan(20);
    expect(rJ).toBeGreaterThan(20);
    expect(bW).toBeLessThan(235);
    expect(bJ).toBeLessThan(235);
    expect(gW).toBe(0);
    expect(gJ).toBe(0);
    expect(aW).toBe(255);
    expect(aJ).toBe(255);
    expect(pixelAt(edgeWasm, 32, 17, 15)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(edgeJs, 32, 17, 15)).toEqual([0, 0, 255, 255]);

    // 4) 불투명→투명 드래그: 프리멀티플라이드 색 보존(어두워지지 않음)
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    const transWasm = makeImageData(32, 16, (x) => (x < 16 ? [200, 60, 40, 255] : [0, 0, 0, 0]));
    smudgeStroke(transWasm, 32, 16, pts, 4, 0.45);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeExec + 4);
    expect(pixelAt(transWasm, 32, 17, 8)[3]).toBeGreaterThan(0);
    for (let x = 0; x < 32; x += 1) {
      const [r, g, b, a] = pixelAt(transWasm, 32, x, 8);
      if (a <= 0) continue;
      expect(r).toBeGreaterThan(190);
      expect(g).toBeGreaterThan(50);
      expect(b).toBeLessThan(50);
    }

    // 5) 핑거페인팅 안료 주입 및 거리 감쇠
    const fingerWasm = makeImageData(32, 16, () => [255, 255, 255, 255]);
    smudgeStroke(fingerWasm, 32, 16, pts, 4, 0.5, {
      fingerPaintColor: { r: 220, g: 24, b: 36 },
      fingerPaintAmount: 0.9,
      fingerPaintDecay: 0.35,
    });
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeExec + 5);
    expect(pixelAt(fingerWasm, 32, 6, 8)[1]).toBeLessThan(200);
    expect(pixelAt(fingerWasm, 32, 24, 8)[1]).toBeGreaterThan(pixelAt(fingerWasm, 32, 6, 8)[1]);
    // 6) 약한 강도(<0.15: 1/256 잔차) 및 강한 강도(>0.5: stuck 끌기 항)도 이제 WASM64로 실행되며 JS와 동치다
    for (const strength of [0.08, 0.1, 0.35, 0.85] as const) {
      setStudioWasmDrawingToolsAccelerationEnabled(true);
      const beforeS = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
      const wBuf = makeImageData(32, 16, (x, y) => (x < 16 ? [220, 40 + y * 5, 30, 255] : [20, 90, 210, 255]));
      const jBuf = wBuf.slice();
      smudgeStroke(wBuf, 32, 16, pts, 4, strength);
      expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeS + 1);
      setStudioWasmDrawingToolsAccelerationEnabled(false);
      smudgeStroke(jBuf, 32, 16, pts, 4, strength);
      let maxDiff = 0;
      for (let i = 0; i < wBuf.length; i += 1) {
        const d = Math.abs(wBuf[i]! - jBuf[i]!);
        if (d > maxDiff) maxDiff = d;
      }
      expect(maxDiff).toBeLessThanOrEqual(1);
    }

    // 7) 핑거페인팅 + 약/강 강도 + 투명 영역 동치
    for (const strength of [0.08, 0.85] as const) {
      setStudioWasmDrawingToolsAccelerationEnabled(true);
      const beforeF = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
      const wBuf = makeImageData(32, 16, (x) => (x < 16 ? [200, 60, 40, 220] : [0, 0, 0, 0]));
      const jBuf = wBuf.slice();
      const opts = {
        fingerPaintColor: { r: 220, g: 24, b: 36 },
        fingerPaintAmount: 0.7,
        fingerPaintDecay: 0.25,
      };
      smudgeStroke(wBuf, 32, 16, pts, 4, strength, opts);
      expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeF + 1);
      setStudioWasmDrawingToolsAccelerationEnabled(false);
      smudgeStroke(jBuf, 32, 16, pts, 4, strength, opts);
      let maxDiff = 0;
      for (let i = 0; i < wBuf.length; i += 1) {
        const d = Math.abs(wBuf[i]! - jBuf[i]!);
        if (d > maxDiff) maxDiff = d;
      }
      expect(maxDiff).toBeLessThanOrEqual(1);
    }

    // 8) 홀수 너비(1, 3, 5) 경계 처리 동치
    for (const oddW of [1, 3, 5] as const) {
      setStudioWasmDrawingToolsAccelerationEnabled(true);
      const beforeOdd = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
      const wBuf = makeImageData(oddW, 9, (x, y) => [40 + x * 40, 20 + y * 24, 210 - y * 15, 255]);
      const jBuf = wBuf.slice();
      const oddPts: SmudgePixelPoint[] = [{ x: 0, y: 1 }, { x: oddW - 1, y: 7 }];
      smudgeStroke(wBuf, oddW, 9, oddPts, 2, 0.72);
      expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(beforeOdd + 1);
      setStudioWasmDrawingToolsAccelerationEnabled(false);
      smudgeStroke(jBuf, oddW, 9, oddPts, 2, 0.72);
      let maxDiff = 0;
      for (let i = 0; i < wBuf.length; i += 1) {
        const d = Math.abs(wBuf[i]! - jBuf[i]!);
        if (d > maxDiff) maxDiff = d;
      }
      expect(maxDiff).toBeLessThanOrEqual(1);
    }
    setStudioWasmDrawingToolsAccelerationEnabled(true);
  });

  it("좌표 한도 초과 · pigment · 커스텀 팁 · 필압 가중치 · 2,000 dab 초과 · 가속 비활성화는 JS 폴백한다", async () => {
    await attachStudioWasmSuiteAcceleratorFromBytes(new Uint8Array(readFileSync(MEM64_PATH)));
    const base = makeImageData(32, 16, (x) => (x < 16 ? [30, 80, 220, 255] : [240, 210, 40, 255]));
    const pts: SmudgePixelPoint[] = [{ x: 4, y: 8 }, { x: 26, y: 8 }];
    const startExec = getStudioWasmDrawingToolsTelemetry().wasmExecCount;

    // 1) Float32 좌표 안전 범위(|coord| > 1e7) 초과는 JS 폴백
    smudgeStroke(base.slice(), 32, 16, [{ x: 4, y: 8 }, { x: 2e7, y: 8 }], 4, 0.35);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);

    // 2) pigment(Kubelka-Munk) 모델은 JS 폴백
    smudgeStroke(base.slice(), 32, 16, pts, 4, 0.4, { mixModel: "pigment" });
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);

    // 3) 커스텀 팁은 JS 폴백
    smudgeStroke(base.slice(), 32, 16, pts, 4, 0.4, {
      tip: {
        cells: new Uint8Array(128 * 128).fill(255),
        follows: false,
        rest: 0,
        angle: 0,
        wander: 0,
        layers: [],
      },
    });
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);

    // 4) 포인트별 필압 가중치(size/strength)는 JS 폴백
    smudgeStroke(base.slice(), 32, 16, [{ x: 4, y: 8, size: 0.6 }, { x: 26, y: 8, strength: 0.5 }], 4, 0.4);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);

    // 5) 2,000 dab 한도를 넘는 긴 획은 JS 폴백
    smudgeStroke(base.slice(), 32, 16, [{ x: 2, y: 8 }, { x: 5000, y: 8 }], 2, 0.4);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);

    // 6) 비유한 좌표(Infinity / NaN)와 반경 상한(> 256px)은 JS 폴백
    smudgeStroke(base.slice(), 32, 16, [{ x: 4, y: 8 }, { x: Number.POSITIVE_INFINITY, y: 8 }], 4, 0.35);
    smudgeStroke(base.slice(), 32, 16, [{ x: Number.NaN, y: 8 }, { x: 16, y: 8 }], 4, 0.35);
    smudgeStroke(base.slice(), 32, 16, pts, 300, 0.35);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);

    // 7) 가속 비활성화 시 JS 폴백
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    smudgeStroke(base.slice(), 32, 16, pts, 4, 0.4);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(startExec);
  });
});
