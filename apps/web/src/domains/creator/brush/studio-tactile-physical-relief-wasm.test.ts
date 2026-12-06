import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  getStudioWasmDrawingToolsTelemetry,
  setStudioWasmDrawingToolsAccelerationEnabled,
} from "../wasm64-runtime-bridge/studio-wasm64-drawing-tools-bridge";
import {
  attachStudioWasmSuiteAcceleratorFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "../wasm64-runtime-bridge/studio-wasm64-studio-bootstrap";
import {
  applyStudioTactilePhysicalReliefToRgba,
  applyStudioTactileReliefToTileContext,
  resetStudioTactileReliefRuntimeForTests,
} from "./studio-tactile-physical-relief-runtime";

const REPO_ROOT = path.resolve(process.cwd());
const MEM64_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

function createImpastoStrokeCanvas(size: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const cx = (size - 1) * 0.5;
  const cy = (size - 1) * 0.5;
  const radius = size * 0.4;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= radius) continue;
      const t = 1 - d / radius;
      const smooth = t * t * (3 - 2 * t);
      const off = (y * size + x) * 4;
      rgba[off] = Math.round(170 + 40 * Math.sin(x * 0.14));
      rgba[off + 1] = Math.round(88 + 30 * Math.cos(y * 0.12));
      rgba[off + 2] = 52;
      rgba[off + 3] = Math.round(smooth * 245);
    }
  }
  return rgba;
}

function maxRgbaChannelDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  expect(a.length).toBe(b.length);
  let maxDiff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    if (diff > maxDiff) maxDiff = diff;
  }
  return maxDiff;
}

afterEach(() => {
  resetStudioWasm64SuiteBootstrapForTests();
  resetStudioTactileReliefRuntimeForTests();
});

describe("studio-tactile-physical-relief-runtime × Rust WASM64 Sobel 릴리프 직결", () => {
  it("256×256 impasto-oil · wet-bristle-ink가 순수 TS 폴백과 Rust WASM64 간 픽셀 동치이며 처리 시간을 실측한다", async () => {
    const size = 256;
    const base = createImpastoStrokeCanvas(size);

    for (const profile of ["impasto-oil", "wet-bristle-ink"] as const) {
      for (const mode of ["sculpted", "vivid"] as const) {
        const opts = {
          width: size,
          height: size,
          profile,
          mode,
          worldOriginX: 12,
          worldOriginY: 24,
          worldScale: 1,
          paperSeed: 17,
        } as const;

        // 1) 미예열 순수 TS 폴백 실행 & 워밍업 후 평균 시간 측정
        resetStudioWasm64SuiteBootstrapForTests();
        const jsBuf = new Uint8ClampedArray(base);
        const jsTouched = applyStudioTactilePhysicalReliefToRgba(jsBuf, opts);
        const jsStart = performance.now();
        for (let r = 0; r < 5; r += 1) {
          applyStudioTactilePhysicalReliefToRgba(new Uint8ClampedArray(base), opts);
        }
        const jsMs = (performance.now() - jsStart) / 5;
        expect(jsTouched).toBeGreaterThan(10_000);
        expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBe(0);

        // 2) 실물 memory64 장착 후 Rust WASM64 가속 실행 & 평균 시간 측정
        await attachStudioWasmSuiteAcceleratorFromBytes(new Uint8Array(readFileSync(MEM64_PATH)));
        const beforeExec = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
        const wasmBuf = new Uint8ClampedArray(base);
        const wasmTouched = applyStudioTactilePhysicalReliefToRgba(wasmBuf, opts);
        const wasmStart = performance.now();
        for (let r = 0; r < 5; r += 1) {
          applyStudioTactilePhysicalReliefToRgba(new Uint8ClampedArray(base), opts);
        }
        const wasmMs = (performance.now() - wasmStart) / 5;
        const telemetry = getStudioWasmDrawingToolsTelemetry();

        expect(wasmTouched).toBe(jsTouched);
        expect(telemetry.memory64Active).toBe(true);
        expect(telemetry.addressBits).toBe(64);
        expect(telemetry.wasmExecCount).toBe(beforeExec + 6);
        expect(telemetry.lastTool).toBe("impasto-sobel-relief");
        expect(maxRgbaChannelDiff(wasmBuf, jsBuf)).toBeLessThanOrEqual(1);

        console.info(
          `[BENCH][tactile-relief-256x256] profile=${profile} mode=${mode} wasm64=${wasmMs.toFixed(3)}ms/f js=${jsMs.toFixed(3)}ms/f maxDiff=${maxRgbaChannelDiff(wasmBuf, jsBuf)}`,
        );
      }
    }
  });

  it("부분 사각형(innerX/Y/W/H) 클리핑 시 외부 픽셀을 보존하고, 가속 비활성화 시 무중단 TS 폴백한다", async () => {
    const size = 64;
    const base = createImpastoStrokeCanvas(size);
    await attachStudioWasmSuiteAcceleratorFromBytes(new Uint8Array(readFileSync(MEM64_PATH)));

    const partialWasm = new Uint8ClampedArray(base);
    const partialJs = new Uint8ClampedArray(base);
    const opts = {
      width: size,
      height: size,
      profile: "impasto-oil" as const,
      mode: "sculpted" as const,
      innerX: 16,
      innerY: 16,
      innerWidth: 32,
      innerHeight: 32,
      paperSeed: 9,
    };

    applyStudioTactilePhysicalReliefToRgba(partialWasm, opts);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    applyStudioTactilePhysicalReliefToRgba(partialJs, opts);
    expect(maxRgbaChannelDiff(partialWasm, partialJs)).toBeLessThanOrEqual(1);

    // inner 바깥 픽셀은 원본과 완전히 동일해야 함
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (x >= 16 && x < 48 && y >= 16 && y < 48) continue;
        const off = (y * size + x) * 4;
        expect(partialWasm.subarray(off, off + 4)).toEqual(base.subarray(off, off + 4));
      }
    }

    // 타일 컨텍스트 연동에서도 가속 활성화 후 무중단 동작 검증
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    const tileBuf = new Uint8ClampedArray(base);
    const fakeCtx = {
      getImageData: () => ({ data: tileBuf, width: size, height: size, colorSpace: "srgb" as PredefinedColorSpace }),
      putImageData: (img: ImageData) => { tileBuf.set(img.data); },
    };
    const applied = applyStudioTactileReliefToTileContext(fakeCtx, {
      width: size,
      height: size,
      brushIdOrFamily: "oil",
      worldOriginX: 0,
      worldOriginY: 0,
      worldScale: 1,
      modeOverride: "sculpted",
      paperSeed: 9,
    });
    expect(applied).toBe(true);
  });
});
