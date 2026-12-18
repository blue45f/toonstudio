import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { studioCoreBrushCatalogSelection } from "../brush/studio-brush-selection";
import { BRUSH_PRESETS } from "../brush/brush";
import { resetStudioRebelleEnvironmentForTests, setStudioRebelleEnvironment } from "../brush/studio-rebelle-physics-store";
import { resetStudioTactileReliefRuntimeForTests, setStudioTactileReliefMode } from "../brush/studio-tactile-physical-relief-runtime";
import { planStudioDynamicBrushCoverageAndLegacyMarks, renderStudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";

import { StudioLiveDynamicBrushOverlayRenderer } from "./studio-live-dynamic-brush-overlay";
import { drawElement, SURFACE } from "./studio-live-dynamic-brush-overlay.fixture";

interface SkiaCanvas {
  getContext(kind: "2d"): CanvasRenderingContext2D;
  dispose(): void;
}
interface Skia {
  MakeCanvas(width: number, height: number): SkiaCanvas;
  MakeImage(info: unknown, bytes: Uint8Array, stride: number): { delete(): void };
  AlphaType: { Unpremul: unknown };
  ColorType: { RGBA_8888: unknown };
  ColorSpace: { SRGB: unknown };
}
let skia: Skia;
const disposals: (() => void)[] = [];

beforeAll(async () => {
  const specifier = "@toonstudio/studio-engine-skia/node";
  const loader = await import(/* @vite-ignore */ specifier) as { loadCanvasKitNode(): Promise<Skia> };
  skia = await loader.loadCanvasKitNode();
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dispose of disposals.splice(0)) dispose();
});

function surface(width: number, height: number) {
  const canvas = skia.MakeCanvas(width, height);
  const raw = canvas.getContext("2d");
  disposals.push(() => canvas.dispose());
  const wrapper = { width, height, style: {}, raw, getContext: () => context };
  // CanvasKit's HTML emulation accepts SkImage, while the browser accepts another canvas.
  // Snapshot those exact source bytes; every raster/path/clip operation remains real Skia.
  const context = new Proxy(raw, {
    get(target, property) {
      if (property === "drawImage") return (source: typeof wrapper, ...args: number[]) => {
        const pixels = source.raw.getImageData(0, 0, source.width, source.height);
        const image = skia.MakeImage({
          width: source.width, height: source.height,
          alphaType: skia.AlphaType.Unpremul, colorType: skia.ColorType.RGBA_8888,
          colorSpace: skia.ColorSpace.SRGB,
        }, new Uint8Array(pixels.data), source.width * 4);
        try {
          Reflect.apply(target.drawImage, target, [image, ...args]);
        } finally {
          image.delete();
        }
      };
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
    set: (target, property, value) => Reflect.set(target, property, value, target),
  });
  return wrapper;
}

describe("paint-tube live and committed pixels", () => {
  it.each([[1, false], [2, false], [1.5, true]] as const)(
    "matches the canonical prefix through crossings, retraces and replay at DPR %s / flipped %s",
    (dpr, flipX) => {
      vi.stubGlobal("devicePixelRatio", dpr);
      const width = SURFACE.width * dpr;
      const height = SURFACE.height * dpr;
      const active = surface(width, height);
      const presentation = surface(width, height);
      const settled = surface(width, height);
      const expected = surface(width, height);
      const expectedPresentation = surface(width, height);
      const imageBytes = (value: typeof expected) => value.raw.getImageData(0, 0, width, height).data;
      const mismatchedBytes = (left: Uint8ClampedArray, right: Uint8ClampedArray) =>
        left.reduce((different, byte, index) => different + Number(byte !== right[index]), 0);
      const renderer = new StudioLiveDynamicBrushOverlayRenderer();
      renderer.attach({
        activeCanvas: active as unknown as HTMLCanvasElement,
        presentationCanvas: presentation as unknown as HTMLCanvasElement,
        settledCanvas: settled as unknown as HTMLCanvasElement,
      });
      renderer.setSurface({ ...SURFACE, flipX });
      const preset = BRUSH_PRESETS.find((item) => item.id === "paint-tube")!;
      const selected = studioCoreBrushCatalogSelection(preset);
      const brushDynamics = selected.brushDynamics;
      if (!brushDynamics) throw new Error("paint-tube dynamics missing");
      const points = [24, 28, 90, 90, 160, 35, 90, 28, 30, 100, 160, 100, 90, 28, 24, 28];
      const elementAt = (count: number) => drawElement("paint-tube-parity", points.slice(0, count * 2), {
        brush: selected.runtimeBrushId, brushCatalogId: selected.catalogId,
        brushDynamics, strokeWidth: 18,
      });
      expect(renderer.begin(elementAt(1)).status).toBe("started");
      for (let count = 2; count <= points.length / 2; count += 1) {
        const element = elementAt(count);
        expect(renderer.appendFrom(element).status).toBe("appended");
        const plan = planStudioDynamicBrushRender(element, selected.runtimeBrushId, false);
        if (plan.status !== "ready") throw new Error("canonical plan unavailable");
        const result = planStudioDynamicBrushCoverageAndLegacyMarks({
          dabVariations: plan.plan.dabVariations, dynamics: plan.plan.dynamics,
          materialIdentity: plan.plan.materialIdentity, dynamicSeed: plan.plan.seed,
          stroke: element.stroke, stampGrid: plan.plan.renderBudget.stampGrid,
          markBudget: plan.plan.markBudget,
        }).coveragePlan;
        if (!result.ok) throw new Error(result.reason);
        const ctx = expected.raw;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.setTransform(flipX ? -dpr : dpr, 0, 0, dpr, flipX ? width : 0, 0);
        for (const mark of result.marks) renderStudioDynamicBrushCoverageMark(ctx, mark);
        const actual = active.raw.getImageData(0, 0, width, height).data;
        const reference = ctx.getImageData(0, 0, width, height).data;
        let mismatched = 0;
        let maxDelta = 0;
        const firstDifferences: unknown[] = [];
        for (let offset = 0; offset < actual.length; offset += 1) {
          if (actual[offset] !== reference[offset]) {
            mismatched += 1;
            maxDelta = Math.max(maxDelta, Math.abs(actual[offset]! - reference[offset]!));
            if (firstDifferences.length < 4) firstDifferences.push({ x: Math.floor(offset / 4) % width, y: Math.floor(offset / 4 / width), actual: actual[offset], reference: reference[offset] });
          }
        }
        expect(mismatched, `prefix ${count}, maxDelta=${maxDelta}, first=${JSON.stringify(firstDifferences)}`).toBe(0);
        const previewReference = expectedPresentation.getContext();
        previewReference.clearRect(0, 0, width, height);
        previewReference.globalAlpha = element.opacity ?? 1;
        previewReference.drawImage(expected as unknown as HTMLCanvasElement, 0, 0);
        expect(mismatchedBytes(imageBytes(presentation), imageBytes(expectedPresentation)),
          `visible preview lost stroke prefix ${count}`).toBe(0);
        if (count === 4) renderer.setSurface({ ...SURFACE, flipX });
      }
      expect(renderer.end(elementAt(points.length / 2)).status).toBe("settled");
      expect(mismatchedBytes(imageBytes(settled), imageBytes(expectedPresentation)),
        "settled coverage must include the whole displayed stroke").toBe(0);
      renderer.attach(null);
    },
  );

  it("정착면이 비고 같은 질감의 표시가 완료됐을 때만 정확히 재사용한다", () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("devicePixelRatio", 1);
      const scratch = surface(320, 320);
      const reads = vi.spyOn(scratch.raw, "getImageData");
      vi.stubGlobal("document", { createElement: () => scratch });
      const { width, height } = SURFACE;
      const preset = BRUSH_PRESETS.find((item) => item.id === "paint-tube");
      if (!preset) throw new Error("튜브물감 프리셋이 없습니다.");
      const brush = studioCoreBrushCatalogSelection(preset);
      const brushDynamics = brush.brushDynamics;
      if (!brushDynamics) throw new Error("튜브물감의 브러시 동작 설정이 없습니다.");
      const elementAt = (id: string, count: number, offset = 0) => drawElement(id,
        [20, 24 + offset, 55, 32 + offset, 83, 47 + offset, 140, 60 + offset].slice(0, count * 2),
        { brush: brush.runtimeBrushId, brushCatalogId: brush.catalogId, brushDynamics },
      );
      for (const condition of ["exact", "stacked", "light-changed", "pending"] as const) {
        resetStudioRebelleEnvironmentForTests();
        setStudioTactileReliefMode("sculpted");
        const active = surface(width, height), preview = surface(width, height), settled = surface(width, height);
        const renderer = new StudioLiveDynamicBrushOverlayRenderer();
        renderer.setSurface(SURFACE);
        // 이미 크기가 같은 교체 표면은 resize되지 않는다. 소유권을 붙일 때 빈 FIFO와 픽셀을 일치시킨다.
        settled.raw.fillRect(0, 0, 4, 4);
        renderer.attach({
          activeCanvas: active as unknown as HTMLCanvasElement,
          presentationCanvas: preview as unknown as HTMLCanvasElement,
          settledCanvas: settled as unknown as HTMLCanvasElement,
        });
        expect(settled.raw.getImageData(0, 0, 1, 1).data[3]).toBe(0);
        if (condition === "stacked") {
          expect(renderer.begin(elementAt("old", 1, -12)).status).toBe("started");
          expect(renderer.appendFrom(elementAt("old", 4, -12)).status).toBe("appended");
          expect(renderer.end(elementAt("old", 4, -12)).status).toBe("settled");
        }
        expect(renderer.begin(elementAt("current", 1)).status).toBe("started");
        expect(renderer.appendFrom(elementAt("current", 4)).status).toBe("appended");
        if (condition !== "pending") vi.advanceTimersByTime(49);
        if (condition === "light-changed") setStudioRebelleEnvironment({ lightAzimuthDeg: 115 });
        const presented = preview.raw.getImageData(0, 0, width, height).data;
        const before = reads.mock.calls.length;
        expect(renderer.end(elementAt("current", 4)).status).toBe("settled");
        if (condition === "exact") {
          expect(before).toBeGreaterThan(0);
          expect(reads.mock.calls.length).toBe(before);
          expect(settled.raw.getImageData(0, 0, width, height).data).toEqual(presented);
        } else {
          expect(reads.mock.calls.length, condition).toBeGreaterThan(before);
        }
        renderer.attach(null);
      }
    } finally {
      vi.useRealTimers();
      resetStudioRebelleEnvironmentForTests();
      resetStudioTactileReliefRuntimeForTests();
    }
  });
});
