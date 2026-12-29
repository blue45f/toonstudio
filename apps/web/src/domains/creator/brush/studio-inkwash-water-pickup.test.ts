import { beforeEach, describe, expect, it } from "vitest";

import { paintStudioDrawScreentoneDots } from "./studio-draw-node-canvas-painters";
import { depositStudioInkwashFluidStroke } from "./studio-inkwash-fluid";
import {
  createStudioInkwashFluidSession,
  getStudioInkwashWash,
  pickupStudioInkwashWaterFromSourceCanvas,
  planStudioWetInkBrushReplay,
  resetStudioInkwashWash,
  studioWetInkBrushDepositsPigment,
  type StudioWetInkSourceCanvas,
} from "./studio-wet-ink-brush-runtime";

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
