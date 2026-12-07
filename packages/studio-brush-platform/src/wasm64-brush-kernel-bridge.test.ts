import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { applyStabilizer } from "./stabilizer";
import {
  createStudioBrushWasm64AcceleratorFromBytes,
  createStudioBrushWasm64AcceleratorFromExports,
  getStudioBrushWasm64Accelerator,
  registerStudioBrushWasm64Accelerator,
} from "./wasm64-brush-kernel-bridge";

import type { ModeledSampleIR } from "@toonstudio/studio-project-model";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const MEM64_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);
const WASM32_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite.wasm",
);

function buildModeledStroke(count: number): ModeledSampleIR[] {
  const samples: ModeledSampleIR[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / Math.max(1, count - 1);
    const jitter = ((i % 2 === 0 ? 1 : -1) * 1.8) + Math.sin(i * 0.37) * 1.1;
    samples.push({
      x: t * 480 + Math.cos(i * 0.13) * 0.9,
      y: t * 260 + jitter,
      tMs: i * 4.5,
      pressure: 0.35 + 0.5 * Math.sin(t * Math.PI),
      velocity: 1.2,
      altitudeDeg: 75,
      azimuthDeg: 20,
    });
  }
  return samples;
}

function packSamplesXyt(samples: readonly ModeledSampleIR[]): Float64Array {
  const packed = new Float64Array(samples.length * 3);
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i]!;
    packed[i * 3] = s.x;
    packed[i * 3 + 1] = s.y;
    packed[i * 3 + 2] = s.tMs;
  }
  return packed;
}

let activeForCleanup: ReturnType<typeof getStudioBrushWasm64Accelerator> = null;

afterEach(() => {
  activeForCleanup?.dispose?.();
  activeForCleanup = null;
  registerStudioBrushWasm64Accelerator(null);
});

describe("wasm64-brush-kernel-bridge (제로-할당 스크래치 · 실물 memory64 동치 검증)", () => {
  it("memory64 / wasm32 실물 바이너리에서 주소 폭과 전역 등록 상태를 정확히 보고한다", async () => {
    const accel64 = await createStudioBrushWasm64AcceleratorFromBytes(
      readFileSync(MEM64_PATH),
      { autoRegister: true },
    );
    activeForCleanup = accel64;
    expect(accel64.addressBits).toBe(64);
    expect(accel64.memory64Active).toBe(true);
    expect(getStudioBrushWasm64Accelerator()).toBe(accel64);

    const mixed64 = accel64.mixPigmentsKm16Packed?.(0xffd45c18, 0xff1c78e0, 0.5);
    expect(typeof mixed64).toBe("number");
    accel64.dispose?.();
    expect(getStudioBrushWasm64Accelerator()).toBeNull();

    const accel32 = await createStudioBrushWasm64AcceleratorFromBytes(
      readFileSync(WASM32_PATH),
      { autoRegister: true },
    );
    activeForCleanup = accel32;
    expect(accel32.addressBits).toBe(32);
    expect(accel32.memory64Active).toBe(false);
    expect(accel32.mixPigmentsKm16Packed?.(0xffd45c18, 0xff1c78e0, 0.5)).toBe(mixed64);
  });

  it("1,000샘플 연속 스트로크에서 용량 자동 확장 후 선형 메모리 할당 0건으로 재사용하고 TS 참조와 일치한다", async () => {
    const stroke128 = buildModeledStroke(128);
    const stroke200 = buildModeledStroke(200);
    const stroke1000 = buildModeledStroke(1000);

    registerStudioBrushWasm64Accelerator(null);
    const tsEma1000 = applyStabilizer(stroke1000, { kind: "ema", strength: 0.78, predictionMs: 0 });
    const tsSpring1000 = applyStabilizer(stroke1000, { kind: "spring", strength: 0.82, predictionMs: 0 });

    const accel = await createStudioBrushWasm64AcceleratorFromBytes(
      readFileSync(MEM64_PATH),
      { autoRegister: true },
    );
    activeForCleanup = accel;

    // 1) 초기 128샘플 -> 256용량 1회 할당 (inPtr + outPtr)
    accel.stabilizeStrokeSamples(packSamplesXyt(stroke128), "ema", 0.78);
    const after128 = accel.getScratchStats!();
    expect(after128.capacitySamples).toBe(256);
    expect(after128.allocCount).toBe(2);
    expect(after128.freeCount).toBe(0);
    expect(after128.reuseHits).toBe(0);

    // 2) 200샘플 -> 기존 256 스크래치 재사용 (할당 0건)
    accel.stabilizeStrokeSamples(packSamplesXyt(stroke200), "ema", 0.78);
    const after200 = accel.getScratchStats!();
    expect(after200.allocCount).toBe(2);
    expect(after200.freeCount).toBe(0);
    expect(after200.reuseHits).toBe(1);

    // 3) 1,000샘플 -> 1,024용량으로 1회 자동 확장 후, 이후 30회 연속 스트로크 동안 할당 0건
    const packed1000 = packSamplesXyt(stroke1000);
    const wasmEma1000 = applyStabilizer(stroke1000, { kind: "ema", strength: 0.78, predictionMs: 0 });
    const afterGrow = accel.getScratchStats!();
    expect(afterGrow.capacitySamples).toBe(1024);
    expect(afterGrow.allocCount).toBe(4);
    expect(afterGrow.freeCount).toBe(2);

    const wasmSpring1000 = applyStabilizer(stroke1000, { kind: "spring", strength: 0.82, predictionMs: 0 });
    for (let step = 0; step < 30; step += 1) {
      const mode = step % 3 === 0 ? "none" : step % 2 === 0 ? "ema" : "spring";
      const out = accel.stabilizeStrokeSamples(packed1000, mode, 0.78);
      expect(out).toHaveLength(2000);
    }

    const afterHotLoop = accel.getScratchStats!();
    expect(afterHotLoop.allocCount).toBe(4);
    expect(afterHotLoop.freeCount).toBe(2);
    expect(afterHotLoop.reuseHits).toBe(1 + 1 + 30);

    // 4) 1,000샘플 수치 동치 검증 (EMA · Spring · 종점 계약)
    expect(wasmEma1000).toHaveLength(tsEma1000.length);
    expect(wasmSpring1000).toHaveLength(tsSpring1000.length);
    for (let i = 0; i < 1000; i += 1) {
      expect(Math.abs(wasmEma1000[i]!.x - tsEma1000[i]!.x)).toBeLessThan(1e-9);
      expect(Math.abs(wasmEma1000[i]!.y - tsEma1000[i]!.y)).toBeLessThan(1e-9);
      expect(Math.abs(wasmSpring1000[i]!.x - tsSpring1000[i]!.x)).toBeLessThan(1e-9);
      expect(Math.abs(wasmSpring1000[i]!.y - tsSpring1000[i]!.y)).toBeLessThan(1e-9);
    }
    expect(wasmEma1000.at(-1)?.x).toBe(stroke1000.at(-1)?.x);
    expect(wasmEma1000.at(-1)?.y).toBe(stroke1000.at(-1)?.y);

    // 5) dispose() 시 스크래치 일괄 해제
    accel.dispose?.();
    const afterDispose = accel.getScratchStats!();
    expect(afterDispose.freeCount).toBe(afterDispose.allocCount);
    expect(afterDispose.capacitySamples).toBe(0);
    expect(afterDispose.inPtr).toBe(0);
    expect(afterDispose.outPtr).toBe(0);
    expect(() => accel.stabilizeStrokeSamples(packed1000, "ema", 0.5)).toThrow();
  });

  it("createStudioBrushWasm64AcceleratorFromExports로 기존 인스턴스 exports를 공유 어댑팅한다", async () => {
    const rawBytes = new Uint8Array(readFileSync(MEM64_PATH));
    const { instance } = await WebAssembly.instantiate(rawBytes.buffer, {});
    const accel = createStudioBrushWasm64AcceleratorFromExports(instance.exports, {
      autoRegister: false,
    });
    expect(accel.addressBits).toBe(64);
    expect(accel.memory64Active).toBe(true);
    const out = accel.stabilizeStrokeSamples(
      new Float64Array([0, 0, 0, 10, 5, 8, 20, 10, 16, 30, 15, 24]),
      "ema",
      0.6,
    );
    expect(out).toHaveLength(8);
    expect(accel.getScratchStats!().allocCount).toBe(2);
    accel.dispose?.();
    expect(accel.getScratchStats!().freeCount).toBe(2);
  });

  it("긴 획(64→500→2,000→5,000샘플) 연속 호출 시 스크래치 재사용 안정성과 프레임당 ms를 실측 검증한다", async () => {
    const accel = await createStudioBrushWasm64AcceleratorFromBytes(
      readFileSync(MEM64_PATH),
      { autoRegister: true },
    );
    activeForCleanup = accel;

    const stages = [64, 500, 2000, 5000] as const;
    const report: string[] = [];
    let prevAllocCount = 0;

    for (const count of stages) {
      const stroke = buildModeledStroke(count);
      const packed = packSamplesXyt(stroke);

      registerStudioBrushWasm64Accelerator(null);
      const tsStart = performance.now();
      const tsOut = applyStabilizer(stroke, { kind: "spring", strength: 0.8, predictionMs: 0 });
      const tsMs = performance.now() - tsStart;

      registerStudioBrushWasm64Accelerator(accel);
      // 첫 호출에서 필요 시 1회 용량 확장
      const firstOut = accel.stabilizeStrokeSamples(packed, "spring", 0.8);
      expect(firstOut).toHaveLength(count * 2);
      const afterGrow = accel.getScratchStats!();
      expect(afterGrow.allocCount).toBeGreaterThanOrEqual(prevAllocCount);
      const stableAlloc = afterGrow.allocCount;
      const stableFree = afterGrow.freeCount;

      const runs = 20;
      const wasmStart = performance.now();
      for (let i = 0; i < runs; i += 1) {
        const out = accel.stabilizeStrokeSamples(packed, "spring", 0.8);
        expect(out.length).toBe(count * 2);
      }
      const wasmMsPerFrame = (performance.now() - wasmStart) / runs;
      const afterHot = accel.getScratchStats!();
      // 동일 용량 핫루프 20회 동안 추가 선형 메모리 할당/해제 0건 보장
      expect(afterHot.allocCount).toBe(stableAlloc);
      expect(afterHot.freeCount).toBe(stableFree);
      expect(afterHot.reuseHits).toBeGreaterThanOrEqual(runs);
      prevAllocCount = afterHot.allocCount;

      const fullWasmOut = applyStabilizer(stroke, { kind: "spring", strength: 0.8, predictionMs: 0 });
      expect(fullWasmOut).toHaveLength(tsOut.length);
      expect(Math.abs(fullWasmOut[count - 1]!.x - tsOut[count - 1]!.x)).toBeLessThan(1e-9);
      report.push(`${count}pts: wasm=${wasmMsPerFrame.toFixed(4)}ms/f (ts=${tsMs.toFixed(4)}ms, cap=${afterHot.capacitySamples})`);
    }
    console.info("[BENCH][stabilizer-long-stroke]", report.join(" | "));
  });
});
