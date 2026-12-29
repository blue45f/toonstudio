import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { paintStudioDrawScreentoneDots } from "./studio-draw-node-canvas-painters";
import { depositStudioInkwashFluidStroke } from "./studio-inkwash-fluid";
import { runInkwashWaterPickupReplay } from "./studio-inkwash-water-pickup";
import {
  createStudioInkwashFluidSession,
  getStudioInkwashWash,
  pickupStudioInkwashWaterFromSourceCanvas,
  planStudioWetInkBrushReplay,
  resetStudioInkwashWash,
  studioWetInkBrushDepositsPigment,
  type StudioWetInkSourceCanvas,
} from "./studio-wet-ink-brush-runtime";
import { getInkwashWasmRuntimeStats } from "../wasm64/runtime-bridge/studio-inkwash-fluid-wasm-bridge";
import { setCachedFastKernelsExtRuntimeSlot } from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";

import type { FastKernelsExtRuntime } from "../wasm64/runtime-bridge/wasm64-fast-kernels-ext-loader";
import type { StudioShapeDrawContextLike, StudioShapeLike } from "../canvas/studio-stage-handle-types";
import type { DrawEl } from "../studio-element-model";

function mockSourceCanvas(
  width: number,
  height: number,
  paintPixel: (x: number, y: number) => readonly [number, number, number, number],
  options?: { readonly throwOnRead?: boolean },
): StudioWetInkSourceCanvas {
  return {
    width,
    height,
    getContext() {
      return {
        getImageData(sx, sy, sw, sh) {
          if (options?.throwOnRead) {
            throw new Error("SecurityError: tainted canvas");
          }
          const data = new Uint8ClampedArray(sw * sh * 4);
          for (let y = 0; y < sh; y += 1) {
            for (let x = 0; x < sw; x += 1) {
              const [r, g, b, a] = paintPixel(sx + x, sy + y);
              const idx = (y * sw + x) * 4;
              data[idx] = r;
              data[idx + 1] = g;
              data[idx + 2] = b;
              data[idx + 3] = a;
            }
          }
          return { width: sw, height: sh, data, colorSpace: "srgb" } as ImageData;
        },
      };
    },
  };
}

function waterStroke(overrides: Partial<DrawEl> = {}): DrawEl {
  return {
    id: "water-pickup-test",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush: "inkwash-water-brush",
    points: [20, 24, 34, 24, 48, 24],
    pressures: [0.9, 0.9, 0.85],
    stroke: "#181818",
    strokeWidth: 10,
    opacity: 1,
    watercolorPipeline: "causal-walker-v2",
    ...overrides,
  };
}

function totalAlpha(rgba: Uint8ClampedArray): number {
  let sum = 0;
  for (let i = 3; i < rgba.length; i += 4) sum += rgba[i]!;
  return sum;
}

describe("inkwash-water-brush 비파괴 sourceCanvas 안료 픽업", () => {
  beforeEach(() => {
    resetStudioInkwashWash();
  });

  it("비유체 펜 선 위를 물붓으로 문지르면 공유 워시를 오염시키지 않고 번진 RGBA 결과를 반환한다", () => {
    const sourceCanvas = mockSourceCanvas(128, 128, (x, y) =>
      Math.abs(x - 24) <= 2 && y >= 10 && y <= 40 ? [20, 35, 160, 255] : [0, 0, 0, 0],
    );
    const stroke = waterStroke();
    const first = planStudioWetInkBrushReplay(stroke, { phase: "committed", sourceCanvas });
    const second = planStudioWetInkBrushReplay(stroke, { phase: "committed", sourceCanvas });
    if (!first.ok || !second.ok) throw new Error("water pickup replay failed");

    expect(studioWetInkBrushDepositsPigment("inkwash-water-brush")).toBe(false);
    // 비파괴 임시 세션 실행: 공유 수묵 워시에 유령 안료를 남기지 않아야 한다.
    expect(getStudioInkwashWash()).toBeNull();
    expect(first.value.uploads).toHaveLength(1);
    const upload = first.value.uploads[0]!;
    expect(totalAlpha(upload.rgba)).toBeGreaterThan(0);
    // 결정론적 재생: 동일 입력은 동일 digest와 바이트를 반환한다.
    expect(second.value.fieldDigest).toBe(first.value.fieldDigest);
    expect(Array.from(second.value.uploads[0]!.rgba)).toEqual(Array.from(upload.rgba));
  });

  it("빈 투명 캔버스·순백 배경·오염된 캔버스·예산 초과를 안전하게 구분 처리한다", () => {
    const white = mockSourceCanvas(128, 128, () => [255, 255, 255, 255]);
    const emptyPlan = planStudioWetInkBrushReplay(waterStroke(), {
      phase: "committed",
      sourceCanvas: white,
    });
    if (!emptyPlan.ok) throw new Error("white fallback failed");
    const emptyAlpha = emptyPlan.value.uploads.reduce((sum, u) => sum + totalAlpha(u.rgba), 0);
    expect(emptyAlpha).toBe(0);

    const tainted = mockSourceCanvas(128, 128, () => [0, 0, 0, 255], { throwOnRead: true });
    const session = createStudioInkwashFluidSession({ width: 64, height: 64 });
    depositStudioInkwashFluidStroke(session, {
      tool: "water",
      samples: [{ x: 20, y: 20, pressure: 0.9, timeMs: 0 }],
      radius: 8,
      pigmentLoad: 0,
      wetnessLoad: 1,
    });
    expect(
      pickupStudioInkwashWaterFromSourceCanvas(session, {
        sourceCanvas: tainted,
        originX: 0,
        originY: 0,
        fieldScale: 4,
      }),
    ).toEqual({ status: "unavailable", reason: "readback-failed" });

    const hugeSession = createStudioInkwashFluidSession({ width: 2200, height: 2200, coarseBase: 16 });
    const hugeSource = mockSourceCanvas(1024, 1024, () => [0, 0, 0, 255]);
    expect(
      pickupStudioInkwashWaterFromSourceCanvas(hugeSession, {
        sourceCanvas: hugeSource,
        originX: 0,
        originY: 0,
        fieldScale: 4,
      }),
    ).toEqual({ status: "unavailable", reason: "budget-exceeded" });
  });
});

interface MockWasmSessionEntry {
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly ptrs: readonly [number, number, number, number, number];
}

function createMockInkwashWasmRuntime(): {
  readonly runtime: FastKernelsExtRuntime;
  readonly getCreatedCount: () => number;
} {
  const memory = new WebAssembly.Memory({ initial: 2 });
  let bump = 64;
  let nextHandle = 1;
  let createdCount = 0;
  let allocatedBytes = 0;
  const sessions = new Map<number, MockWasmSessionEntry>();

  const alloc = (size: number): number => {
    const aligned = (bump + 15) & ~15;
    bump = aligned + Math.max(16, size);
    return aligned;
  };

  const rawExports: Record<string, unknown> = {
    memory,
    wasm_alloc: (size: number) => alloc(Number(size)),
    wasm_free: () => 0,
    wasm_inkwash_session_create: (widthRaw: number, heightRaw: number) => {
      const width = Number(widthRaw) >>> 0;
      const height = Number(heightRaw) >>> 0;
      const cells = width * height;
      const wetBytes = cells * 4;
      const rgbaBytes = cells * 16;
      const ptrs: readonly [number, number, number, number, number] = [
        alloc(wetBytes),
        alloc(wetBytes),
        alloc(rgbaBytes),
        alloc(rgbaBytes),
        alloc(rgbaBytes),
      ];
      const bytes = wetBytes * 2 + rgbaBytes * 3;
      const handle = nextHandle++;
      sessions.set(handle, { width, height, bytes, ptrs });
      createdCount += 1;
      allocatedBytes += bytes;
      return handle;
    },
    wasm_inkwash_session_destroy: (handleRaw: number) => {
      const handle = Number(handleRaw) >>> 0;
      const entry = sessions.get(handle);
      if (!entry) return 0;
      sessions.delete(handle);
      allocatedBytes -= entry.bytes;
      return 0;
    },
    wasm_inkwash_session_live_count: () => sessions.size,
    wasm_inkwash_session_allocated_bytes: () => allocatedBytes,
    wasm_inkwash_session_resize: () => 0,
    wasm_inkwash_session_field_ptr: (handleRaw: number, fieldIdRaw: number) => {
      const entry = sessions.get(Number(handleRaw) >>> 0);
      if (!entry) return 0;
      return entry.ptrs[Number(fieldIdRaw)] ?? 0;
    },
    wasm_inkwash_session_deposit_stamp: (
      handleRaw: number,
      xRaw: number,
      yRaw: number,
      radiusRaw: number,
      _p0: number,
      _p1: number,
      _p2: number,
      wetnessRaw: number,
    ) => {
      const entry = sessions.get(Number(handleRaw) >>> 0);
      if (!entry) return -1;
      const wet = new Float32Array(memory.buffer, entry.ptrs[0], entry.width * entry.height);
      const r = Math.max(1, Number(radiusRaw));
      const cx = Number(xRaw);
      const cy = Number(yRaw);
      const wetness = Number(wetnessRaw);
      for (let y = 0; y < entry.height; y += 1) {
        for (let x = 0; x < entry.width; x += 1) {
          if (Math.hypot(x - cx, y - cy) <= r) {
            const idx = y * entry.width + x;
            wet[idx] = Math.max(wet[idx] ?? 0, wetness);
          }
        }
      }
      return 0;
    },
    wasm_inkwash_session_step_zero_velocity: () => 0,
    wasm_inkwash_session_fix: () => 0,
    wasm_inkwash_session_read_cell: () => 0,
    wasm_inkwash_session_digest: () => 0x12345678,
    wasm_inkwash_session_read_dirty_rgba: (
      _handle: number,
      _x0: number,
      _y0: number,
      outW: number,
      outH: number,
      _pr: number,
      _pg: number,
      _pb: number,
      _strength: number,
      _sr: number,
      _sg: number,
      _sb: number,
      _lo: number,
      _hi: number,
      dstPtr: number,
    ) => {
      const out = new Uint8Array(memory.buffer, Number(dstPtr), Number(outW) * Number(outH) * 4);
      out[0] = 20;
      out[1] = 35;
      out[2] = 160;
      out[3] = 255;
      return 0;
    },
  };

  return {
    runtime: {
      backend: "wasm32",
      memory64Active: false,
      getRawExports: () => rawExports,
    } as unknown as FastKernelsExtRuntime,
    getCreatedCount: () => createdCount,
  };
}

describe("runInkwashWaterPickupReplay WASM 세션 해제", () => {
  afterEach(() => {
    setCachedFastKernelsExtRuntimeSlot(null);
  });

  function replayInput(sourceCanvas: StudioWetInkSourceCanvas) {
    return {
      width: 16,
      height: 16,
      originX: 0,
      originY: 0,
      fieldScale: 1,
      samples: [{ x: 8, y: 8, pressure: 0.9, timeMs: 0 }],
      radius: 4,
      wetnessLoad: 1,
      bleed: 0.5,
      dryingRate: 0.2,
      chromaticSeparation: 0.3,
      steps: 1,
      commit: true,
      source: { sourceCanvas },
    };
  }

  it.each([
    {
      name: "picked-up",
      canvas: mockSourceCanvas(16, 16, () => [20, 35, 160, 255]),
      expectResult: true,
    },
    {
      name: "empty",
      canvas: mockSourceCanvas(16, 16, () => [255, 255, 255, 255]),
      expectResult: false,
    },
    {
      name: "readback-failed",
      canvas: mockSourceCanvas(16, 16, () => [0, 0, 0, 255], { throwOnRead: true }),
      expectResult: false,
    },
  ])("$name 경로에서 임시 WASM 세션을 즉시 해제한다", ({ canvas, expectResult }) => {
    const mock = createMockInkwashWasmRuntime();
    setCachedFastKernelsExtRuntimeSlot(mock.runtime);

    const result = runInkwashWaterPickupReplay(replayInput(canvas));

    expect(mock.getCreatedCount()).toBe(1);
    expect(Boolean(result)).toBe(expectResult);
    expect(getInkwashWasmRuntimeStats()?.liveCount).toBe(0);
    expect(getInkwashWasmRuntimeStats()?.allocatedBytes).toBe(0);
  });
});

describe("paintStudioDrawScreentoneDots fill fallback", () => {
  function recorder() {
    const ops: string[] = [];
    const context = {
      fillStyle: "",
      beginPath: () => { ops.push("begin"); },
      moveTo: (x: number, y: number) => { ops.push(`move:${x},${y}`); },
      arc: (x: number, y: number, r: number) => { ops.push(`arc:${x},${y},${r}`); },
      fill: () => { ops.push(`fill:${context.fillStyle}`); },
      fillStrokeShape: () => { ops.push("fillStrokeShape"); },
    } as unknown as StudioShapeDrawContextLike;
    return { ops, context };
  }

  it("uses fillStrokeShape when shape.fill() is populated and falls back to direct fill otherwise", () => {
    const normal = recorder();
    const filledShape = {
      fill: () => "#223344",
      fillEnabled: () => true,
      getAttr: () => "#223344",
    } as unknown as StudioShapeLike;
    paintStudioDrawScreentoneDots(normal.context, filledShape, [10, 20], 2, "#fallback");
    expect(normal.ops).toEqual(["begin", "move:12,20", "arc:10,20,2", "fillStrokeShape"]);

    const fallback = recorder();
    const bareShape = {
      fill: () => "",
      fillEnabled: () => true,
      getAttr: () => undefined,
    } as unknown as StudioShapeLike;
    paintStudioDrawScreentoneDots(fallback.context, bareShape, [10, 20], 2, "#1f4435");
    expect(fallback.ops).toEqual(["begin", "move:12,20", "arc:10,20,2", "fill:#1f4435"]);

    const disabled = recorder();
    const disabledShape = {
      fill: () => "",
      fillEnabled: () => false,
      getAttr: () => "#1f4435",
    } as unknown as StudioShapeLike;
    paintStudioDrawScreentoneDots(disabled.context, disabledShape, [10, 20], 2, "#1f4435");
    expect(disabled.ops).toEqual(["begin", "move:12,20", "arc:10,20,2", "fillStrokeShape"]);

    const empty = recorder();
    paintStudioDrawScreentoneDots(empty.context, bareShape, [], 2, "#1f4435");
    expect(empty.ops).toEqual([]);
  });
});
