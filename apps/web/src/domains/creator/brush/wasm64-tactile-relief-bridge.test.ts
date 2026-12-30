import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  createFastKernelsExtFromBytes,
  registerFastKernelsExtRuntime,
  type FastKernelsExtRuntime,
} from "../wasm64/runtime-bridge/wasm64-fast-kernels-ext-loader";
import { PAPER_GRAIN_KINDS } from "./studio-paper-texture";
import {
  applyStudioTactilePhysicalReliefToRgba,
  resetStudioTactileReliefRuntimeForTests,
} from "./studio-tactile-physical-relief-runtime";
import {
  releaseWasmTactileReliefScratch,
  tryWasmApplyTactileReliefRgbaInplace,
} from "./wasm64-tactile-relief-bridge";

const WASM_DIR = path.resolve(process.cwd(), "apps/web/public/wasm");

function createStrokeRgba(w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const radius = Math.min(w, h) * 0.4;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= radius) continue;
      const t = 1 - d / radius;
      const smooth = t * t * (3 - 2 * t);
      const off = (y * w + x) * 4;
      rgba[off] = Math.round(170 + 40 * Math.sin(x * 0.14));
      rgba[off + 1] = Math.round(88 + 30 * Math.cos(y * 0.12));
      rgba[off + 2] = 52;
      rgba[off + 3] = Math.round(smooth * 245);
    }
  }
  return rgba;
}

function maxDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let m = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs(a[i]! - b[i]!);
    if (d > m) m = d;
  }
  return m;
}

describe("wasm64-tactile-relief-bridge", () => {
  let rt32: FastKernelsExtRuntime;
  let rt64: FastKernelsExtRuntime;

  beforeAll(async () => {
    rt32 = await createFastKernelsExtFromBytes(
      new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels.wasm"))),
      { expectMemory64: false },
    );
    rt64 = await createFastKernelsExtFromBytes(
      new Uint8Array(readFileSync(path.join(WASM_DIR, "studio-wasm64-fast-kernels-memory64.wasm"))),
      { expectMemory64: true },
    );
  });

  afterEach(() => {
    releaseWasmTactileReliefScratch(rt32.getRawExports?.());
    releaseWasmTactileReliefScratch(rt64.getRawExports?.());
    registerFastKernelsExtRuntime(null);
    resetStudioTactileReliefRuntimeForTests();
  });

  it("4종 프로파일 × 2종 모드 × 메탈릭 포일 × 대좌표가 wasm32/memory64와 JS 참조 간 maxLsb <= 1로 일치한다", () => {
    const w = 48;
    const h = 48;
    const base = createStrokeRgba(w, h);
    const profiles = ["impasto-oil", "wet-bristle-ink", "watercolor-granulation", "dry-contact-tooth"] as const;
    const modes = ["sculpted", "vivid"] as const;
    const foils = ["none", "gold", "silver", "emerald", "rose-gold"] as const;

    for (const profile of profiles) {
      for (const mode of modes) {
        const foilsToTest = profile === "impasto-oil" ? foils : (["none", "gold"] as const);
        for (const metallicPigment of foilsToTest) {
          const opts = {
            width: w,
            height: h,
            profile,
            mode,
            paperKind: "cold-press" as const,
            paperSeed: -1337,
            metallicPigment,
            worldOriginX: 10_000,
            worldOriginY: 4_000,
            worldScale: 1,
          };
          registerFastKernelsExtRuntime(null);
          const jsBuf = new Uint8ClampedArray(base);
          const jsTouched = applyStudioTactilePhysicalReliefToRgba(jsBuf, opts);

          for (const rt of [rt32, rt64]) {
            registerFastKernelsExtRuntime(rt);
            const wasmBuf = new Uint8ClampedArray(base);
            const wasmTouched = applyStudioTactilePhysicalReliefToRgba(wasmBuf, opts);
            expect(wasmTouched).toBe(jsTouched);
            expect(maxDiff(wasmBuf, jsBuf), `${rt.backend} ${profile} ${mode} ${metallicPigment}`).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it("21종 PaperGrainKind 전체가 wasm32 및 memory64에서 JS 참조와 maxLsb <= 1로 일치한다", () => {
    const w = 32;
    const h = 32;
    const base = createStrokeRgba(w, h);
    for (const paperKind of PAPER_GRAIN_KINDS) {
      const opts = {
        width: w,
        height: h,
        profile: "dry-contact-tooth" as const,
        mode: "vivid" as const,
        paperKind,
        paperSeed: 29,
        worldOriginX: 17,
        worldOriginY: 23,
        worldScale: 1,
      };
      registerFastKernelsExtRuntime(null);
      const jsBuf = new Uint8ClampedArray(base);
      const jsTouched = applyStudioTactilePhysicalReliefToRgba(jsBuf, opts);

      for (const rt of [rt32, rt64]) {
        registerFastKernelsExtRuntime(rt);
        const wasmBuf = new Uint8ClampedArray(base);
        const wasmTouched = applyStudioTactilePhysicalReliefToRgba(wasmBuf, opts);
        expect(wasmTouched).toBe(jsTouched);
        expect(maxDiff(wasmBuf, jsBuf), `${rt.backend} paperKind=${paperKind}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("inner 사각형 클리핑 시 외부 픽셀을 보존하고, 빈 캔버스는 0, 음수 코드는 예외를 던진다 (ADR-0018)", () => {
    const w = 40;
    const h = 40;
    const base = createStrokeRgba(w, h);
    registerFastKernelsExtRuntime(rt64);

    const empty = new Uint8ClampedArray(w * h * 4);
    expect(
      applyStudioTactilePhysicalReliefToRgba(empty, { width: w, height: h, profile: "impasto-oil", mode: "vivid" }),
    ).toBe(0);

    const clipped = new Uint8ClampedArray(base);
    applyStudioTactilePhysicalReliefToRgba(clipped, {
      width: w, height: h, profile: "impasto-oil", mode: "sculpted",
      innerX: 10, innerY: 12, innerWidth: 16, innerHeight: 14, paperSeed: 9,
    });
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (x >= 10 && x < 26 && y >= 12 && y < 26) continue;
        const off = (y * w + x) * 4;
        expect(Array.from(clipped.subarray(off, off + 4))).toEqual(Array.from(base.subarray(off, off + 4)));
      }
    }

    const raw = rt32.getRawExports?.();
    const faulty: FastKernelsExtRuntime = {
      ...rt32,
      getRawExports: () => ({ ...raw, wasm_apply_tactile_relief_rgba_inplace: () => -5 }),
    };
    registerFastKernelsExtRuntime(faulty);
    expect(() =>
      tryWasmApplyTactileReliefRgbaInplace(new Uint8ClampedArray(w * h * 4), {
        width: w, height: h, profile: "impasto-oil", mode: "sculpted",
        paperKind: "cold-press", paperSeed: 1, metallicPigment: "none",
        worldOriginX: 0, worldOriginY: 0, invScale: 1,
        lightAzimuthDeg: -137, lightElevationDeg: 35,
        innerX: 0, innerY: 0, innerWidth: w, innerHeight: h,
      }),
    ).toThrow(/wasm_apply_tactile_relief_rgba_inplace.*-5/u);
  });
});
