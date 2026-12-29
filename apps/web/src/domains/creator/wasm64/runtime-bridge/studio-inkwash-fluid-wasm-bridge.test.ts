import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  createStudioInkwashFluidSession,
  depositStudioInkwashFluidStamp,
  disposeStudioInkwashFluidSession,
  fixStudioInkwashFluid,
  readStudioInkwashFluidCell,
  resizeStudioInkwashFluidSession,
  resolveStudioInkwashFluidDisplay,
  stepStudioInkwashFluid,
  studioInkwashFluidDigest,
  studioInkwashFluidStepParams,
} from "../../brush/studio-inkwash-fluid";
import {
  ensureStudioInkwashWash,
  resetStudioInkwashWash,
  resolveStudioInkwashWashScopeKey,
} from "../../brush/studio-inkwash-wash";
import {
  createFastKernelsExtFromBytes,
  registerFastKernelsExtRuntime,
  type FastKernelsExtRuntime,
} from "./wasm64-fast-kernels-ext-loader";
import { notifyFastKernelsRawExportsDisposed } from "./wasm64-cached-runtime-slots";
import {
  createInkwashFluidWasmSession,
  getInkwashWasmRuntimeStats,
} from "./studio-inkwash-fluid-wasm-bridge";

const REPO_ROOT = path.resolve(process.cwd());
const WASM64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels-memory64.wasm");
const WASM32_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-fast-kernels.wasm");

function readWasm(filePath: string): Uint8Array | null {
  if (!existsSync(filePath)) return null;
  const buf = readFileSync(filePath);
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function seedCrossStroke(session: ReturnType<typeof createStudioInkwashFluidSession>): void {
  depositStudioInkwashFluidStamp(session, {
    x: 42,
    y: 32,
    radius: 11,
    pigment: [0.85, 0.55, 0.3],
    wetness: 0.9,
    velocity: [0, 0],
  });
  depositStudioInkwashFluidStamp(session, {
    x: 68,
    y: 38,
    radius: 9,
    pigment: [0.2, 0.65, 0.92],
    wetness: 0.78,
    velocity: [0, 0],
  });
}

describe("studio-inkwash-fluid-wasm-bridge (persistent arena + SIMD128)", () => {
  const runtimes: FastKernelsExtRuntime[] = [];

  afterEach(() => {
    resetStudioInkwashWash();
    registerFastKernelsExtRuntime(null);
    while (runtimes.length > 0) {
      runtimes.pop()?.dispose();
    }
  });

  it("throws explicitly when a WASM backend is requested without a loaded runtime (ADR-0018)", () => {
    expect(() =>
      createStudioInkwashFluidSession({ width: 32, height: 32, backend: "wasm64" }),
    ).toThrow(/wasm64/);
    expect(() =>
      createStudioInkwashFluidSession({ width: 32, height: 32, backend: "wasm32" }),
    ).toThrow(/wasm32/);
    const jsSession = createStudioInkwashFluidSession({ width: 32, height: 32, backend: "auto" });
    expect(jsSession.backend).toBe("js");
    expect(jsSession.wasmSession).toBeNull();
  });

  for (const [label, filePath, isMem64] of [
    ["wasm64", WASM64_PATH, true],
    ["wasm32", WASM32_PATH, false],
  ] as const) {
    const bytes = readWasm(filePath);
    const runner = bytes ? it : it.skip;

    runner(`matches JS oracle (<= 1 LSB RGBA, < 1e-5 fields) and leaks 0 bytes on ${label}`, async () => {
      const rt = await createFastKernelsExtFromBytes(bytes!, {
        expectMemory64: isMem64,
        registerCache: true,
      });
      runtimes.push(rt);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);

      const width = 128;
      const height = 96;
      const params = studioInkwashFluidStepParams({
        bleed: 0.56,
        dryRate: 0.18,
        chromaticSeparation: 0.72,
        capillaryCreep: 0.34,
      });

      const jsSession = createStudioInkwashFluidSession({ width, height, backend: "js" });
      const wasmSession = createStudioInkwashFluidSession({ width, height, backend: label });
      expect(wasmSession.backend).toBe(label);
      expect(wasmSession.wasmSession).not.toBeNull();
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(1);

      seedCrossStroke(jsSession);
      seedCrossStroke(wasmSession);

      stepStudioInkwashFluid(jsSession, 4, params);
      stepStudioInkwashFluid(wasmSession, 4, params);

      let maxWet = 0;
      let maxPig = 0;
      for (let i = 0; i < jsSession.fluid.wet.length; i += 1) {
        maxWet = Math.max(maxWet, Math.abs(jsSession.fluid.wet[i]! - wasmSession.fluid.wet[i]!));
      }
      for (let i = 0; i < jsSession.fluid.pigment.length; i += 1) {
        maxPig = Math.max(maxPig, Math.abs(jsSession.fluid.pigment[i]! - wasmSession.fluid.pigment[i]!));
      }
      expect(maxWet).toBeLessThan(1e-5);
      expect(maxPig).toBeLessThan(1e-5);

      const jsCell = readStudioInkwashFluidCell(jsSession, 42, 32)!;
      const wasmCell = readStudioInkwashFluidCell(wasmSession, 42, 32)!;
      expect(Math.abs(jsCell.wet - wasmCell.wet)).toBeLessThan(1e-5);
      expect(Math.abs(jsCell.mobile[0] - wasmCell.mobile[0])).toBeLessThan(1e-5);

      const clip = { x: 16, y: 12, width: 64, height: 48 };
      const jsRgba = resolveStudioInkwashFluidDisplay(jsSession, { clip }).rgba;
      const wasmRgba = resolveStudioInkwashFluidDisplay(wasmSession, { clip }).rgba;
      let maxLsb = 0;
      for (let i = 0; i < jsRgba.length; i += 1) {
        maxLsb = Math.max(maxLsb, Math.abs(jsRgba[i]! - wasmRgba[i]!));
      }
      expect(maxLsb).toBeLessThanOrEqual(1);

      // Digest after fix matches JS oracle and settles pigment cleanly.
      fixStudioInkwashFluid(jsSession);
      fixStudioInkwashFluid(wasmSession);
      const jsFixed = resolveStudioInkwashFluidDisplay(jsSession, { clip }).rgba;
      const wasmFixed = resolveStudioInkwashFluidDisplay(wasmSession, { clip }).rgba;
      let maxFixedLsb = 0;
      for (let i = 0; i < jsFixed.length; i += 1) {
        maxFixedLsb = Math.max(maxFixedLsb, Math.abs(jsFixed[i]! - wasmFixed[i]!));
      }
      expect(maxFixedLsb).toBeLessThanOrEqual(1);
      expect(studioInkwashFluidDigest(wasmSession)).toMatch(/^[0-9a-f]{8}$/);
      expect(studioInkwashFluidDigest(jsSession)).toMatch(/^[0-9a-f]{8}$/);

      // Repeated create/step/destroy across 32 strokes leaves 0 live sessions and 0 retained bytes.
      disposeStudioInkwashFluidSession(wasmSession);
      disposeStudioInkwashFluidSession(wasmSession); // idempotent double-destroy
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);
      expect(getInkwashWasmRuntimeStats()?.allocatedBytes).toBe(0);

      for (let k = 0; k < 32; k += 1) {
        const s = createStudioInkwashFluidSession({ width: 64, height: 64, backend: "auto" });
        expect(s.backend).toBe(label);
        depositStudioInkwashFluidStamp(s, { x: 20, y: 20, radius: 6, pigment: [0.5, 0.3, 0.1], wetness: 0.7, velocity: [0, 0] });
        stepStudioInkwashFluid(s, 2, params);
        resolveStudioInkwashFluidDisplay(s, { clip: { x: 8, y: 8, width: 32, height: 32 } });
        disposeStudioInkwashFluidSession(s);
      }
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);
      expect(getInkwashWasmRuntimeStats()?.allocatedBytes).toBe(0);

      // Shared wash resize + reset disposes old WASM sessions cleanly.
      const key = resolveStudioInkwashWashScopeKey({ canvasId: `test-${label}` });
      const w1 = ensureStudioInkwashWash({ key, originX: 0, originY: 0, width: 64, height: 64, fieldScale: 4 });
      expect(w1.session.backend).toBe(label);
      w1.session.fluid.pigment[0] = 0.75;
      const w2 = ensureStudioInkwashWash({ key, originX: 0, originY: 0, width: 96, height: 64, fieldScale: 4 });
      expect(w2.session.fluid.pigment[0]).toBeCloseTo(0.75, 5);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(1);
      resetStudioInkwashWash(key);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);
      expect(getInkwashWasmRuntimeStats()?.allocatedBytes).toBe(0);

      // Oversized auto session stays on JS without throwing or exhausting memory.
      const hugeAuto = createStudioInkwashFluidSession({ width: 2049, height: 2049, backend: "auto" });
      expect(hugeAuto.backend).toBe("js");
      expect(hugeAuto.wasmSession).toBeNull();
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);
      expect(() => createInkwashFluidWasmSession(2049, 2049, label)).toThrow(RangeError);
      expect(() => createInkwashFluidWasmSession(-1, 16, label)).toThrow(RangeError);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);

      // Refuses oversized resize past STUDIO_INKWASH_WASM_MAX_CELLS while keeping handle healthy.
      const resizable = createStudioInkwashFluidSession({ width: 16, height: 16, backend: label });
      depositStudioInkwashFluidStamp(resizable, { x: 8.5, y: 8.5, radius: 1.5, pigment: [0.6, 0.3, 0.1], wetness: 0.85, velocity: [0, 0] });
      const beforeShift = readStudioInkwashFluidCell(resizable, 8, 8)!;
      expect(resizeStudioInkwashFluidSession(resizable, 2049, 2049, 0, 0)).toBeNull();
      expect(resizable.fluid.width).toBe(16);
      expect(() => resizable.wasmSession!.resize(2049, 2049, 0, 0)).toThrow(RangeError);
      expect(resizable.fluid.width).toBe(16);
      // Negative-offset resize preserves shifted cell values and updates wrapper dimensions atomically.
      const shifted = resizeStudioInkwashFluidSession(resizable, 24, 24, -3, -2)!;
      expect(shifted).not.toBeNull();
      expect(shifted.fluid.width).toBe(24);
      expect(shifted.fluid.height).toBe(24);
      expect(resizable.fluid.width).toBe(24);
      expect(resizable.fluid.height).toBe(24);
      const afterShift = readStudioInkwashFluidCell(shifted, 5, 6)!;
      expect(Math.abs(afterShift.wet - beforeShift.wet)).toBeLessThan(1e-6);
      expect(Math.abs(afterShift.mobile[0] - beforeShift.mobile[0])).toBeLessThan(1e-6);
      // Zero/invalid dirty RGBA dims are safely guarded.
      expect(shifted.wasmSession!.readDirtyRgba(0, 0, 0, 8, { r: 1, g: 1, b: 1 }, 1.9, { r: 0, g: 0, b: 0 }, 0.02, 0.6).byteLength).toBe(0);
      expect(() => shifted.wasmSession!.readDirtyRgba(0, 0, -1, 8, { r: 1, g: 1, b: 1 }, 1.9, { r: 0, g: 0, b: 0 }, 0.02, 0.6)).toThrow(RangeError);
      const retained = getInkwashWasmRuntimeStats()?.allocatedBytes;
      expect(() => shifted.wasmSession!.readDirtyRgba(0, 0, 2049, 2049, { r: 1, g: 1, b: 1 }, 1.9, { r: 0, g: 0, b: 0 }, 0.02, 0.6)).toThrow(RangeError);
      expect(getInkwashWasmRuntimeStats()?.allocatedBytes).toBe(retained);
      disposeStudioInkwashFluidSession(shifted);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);

      // ensureStudioInkwashWash evicts and recovers cleanly from an externally disposed WASM session.
      const disposedKey = resolveStudioInkwashWashScopeKey({ canvasId: `disposed-${label}` });
      const staleWash = ensureStudioInkwashWash({ key: disposedKey, originX: 0, originY: 0, width: 32, height: 32, fieldScale: 4 });
      disposeStudioInkwashFluidSession(staleWash.session);
      expect(staleWash.session.wasmSession?.isDisposed()).toBe(true);
      const recovered = ensureStudioInkwashWash({ key: disposedKey, originX: 0, originY: 0, width: 32, height: 32, fieldScale: 4 });
      expect(recovered.session.wasmSession?.isDisposed()).toBe(false);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(1);
      resetStudioInkwashWash(disposedKey);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);

      // notifyFastKernelsRawExportsDisposed marks active WASM sessions disposed cleanly.
      const hooked = createStudioInkwashFluidSession({ width: 16, height: 16, backend: label });
      expect(hooked.wasmSession?.isDisposed()).toBe(false);
      const rawExports = rt.getRawExports?.();
      expect(rawExports).not.toBeNull();
      notifyFastKernelsRawExportsDisposed(rawExports!);
      expect(hooked.wasmSession?.isDisposed()).toBe(true);
      expect(() =>
        depositStudioInkwashFluidStamp(wasmSession, { x: 1, y: 1, radius: 1, pigment: [1, 0, 0], wetness: 1, velocity: [0, 0] }),
      ).toThrow(/해제된/);
      // Clean up the native Rust slot left when rawExports dispose fired during test simulation.
      (rawExports!.wasm_inkwash_session_destroy as (h: number) => number)(hooked.wasmSession!.handle);
      expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);
    });
  }
});
