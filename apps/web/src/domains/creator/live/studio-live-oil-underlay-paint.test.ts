import { afterEach, describe, expect, it, vi } from "vitest";

import { planStudioOilRibbonCarrier } from "../brush/studio-oil-ribbon-carrier";
import { planOilBrushDabs } from "../workspace/fx-brush";
import { StudioLiveOilUnderlayPainter, studioOilSourceOverContribution } from "./studio-live-oil-underlay-paint";

const { mix } = vi.hoisted(() => ({ mix: vi.fn() }));
vi.mock("../brush/studio-oil-ribbon-carrier", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../brush/studio-oil-ribbon-carrier")>();
  return { ...actual, paintStudioOilRibbonCarrier: mix };
});

function mockCanvas(width = 640, height = 400) {
  const canvas: { width: number; height: number; getContext: () => unknown } = {
    width, height, getContext: () => context,
  };
  const transform = { a: 2, d: 2, b: 0, c: 0, e: 0, f: 0 };
  const context = {
    canvas,
    setTransform: vi.fn((matrix: number | typeof transform) => {
      if (typeof matrix === "object") Object.assign(transform, matrix);
    }),
    getTransform: () => ({ ...transform }),
    getContextAttributes: () => ({ alpha: true }),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
      width: w, height: h, data: new Uint8ClampedArray(w * h * 4),
    })),
    putImageData: vi.fn(),
  };
  return { canvas, context };
}

function oilInput(lastX: number) {
  const points = [20, 12, 140, 30, lastX, 60];
  const dabs = planOilBrushDabs({ points, pressures: [0.6, 0.7, 0.5], baseWidth: 22, seed: 4 });
  return {
    carrier: planStudioOilRibbonCarrier(dabs),
    points: dabs,
    opacity: 0.8,
    stroke: "#0b9b6d",
    radiusPx: 10,
    paddingRadiusPx: 14,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  mix.mockReset();
});

describe("retained oil mixing", () => {
  it("uses the full ordered stroke once per DPR2 frame even when the ribbon crosses backing tiles", () => {
    mix.mockReturnValue({ usedLiveDestination: true });
    const snapshot = mockCanvas();
    const scratch = mockCanvas();
    const source = mockCanvas();
    const target = mockCanvas();
    const createElement = vi.fn().mockReturnValueOnce(snapshot.canvas).mockReturnValueOnce(scratch.canvas);
    vi.stubGlobal("document", { createElement });
    const surface = { left: 0, top: 0, width: 320, height: 200, documentScale: 1, documentWidth: 320, flipX: false };
    const painter = new StudioLiveOilUnderlayPainter();
    painter.setProvider(() => ({ canvas: source.canvas as unknown as HTMLCanvasElement, left: 0, top: 0, pixelRatio: 2 }));
    const begin = oilInput(180);
    const extended = oilInput(248);
    const dest = target.context as unknown as CanvasRenderingContext2D;

    expect(painter.paint(dest, begin, "filbert", surface, null, true)).toBe(true);
    expect(painter.paint(dest, extended, "filbert", surface, null, true)).toBe(true);

    expect(mix).toHaveBeenCalledTimes(2);
    expect(mix.mock.calls[0]?.[1]).toBe(begin);
    expect(mix.mock.calls[1]?.[1]).toBe(extended);
    expect(target.context.putImageData).toHaveBeenCalledTimes(2);
    expect(createElement).toHaveBeenCalledTimes(2);
    expect(scratch.context.clearRect).toHaveBeenCalledTimes(2);
  });
});

function composite(before: readonly number[], overlay: readonly number[]): number[] {
  const da = before[3]! / 255;
  const sa = overlay[3]! / 255;
  const a = sa + da * (1 - sa);
  return [...[0, 1, 2].map(i => a ? (overlay[i]! * sa + before[i]! * da * (1 - sa)) / a : 0), a * 255];
}

describe("유화 바닥 중복 없는 기여분", () => {
  it("전체 바닥에서 잘라 읽어도 행 간격과 혼색을 보존한다", () => {
    const before = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < before.length; i++) before[i] = (i * 31) % 256;
    const cropped = new Uint8ClampedArray([...before.slice(20, 28), ...before.slice(36, 44)]);
    const expected = new Uint8ClampedArray([80, 60, 30, 254, 30, 90, 70, 240, 40, 90, 70, 245, 90, 70, 20, 250]);
    const actual = expected.slice();
    studioOilSourceOverContribution(cropped, expected);
    studioOilSourceOverContribution(before, actual, { x: 1, y: 1, width: 2, sourceWidth: 4 });
    expect(actual).toEqual(expected);
  });
  it.each([0, 32, 128, 220, 255])("바닥 알파 %i에서 혼색 픽셀을 재현한다", (alpha) => {
    const before = [24, 67, 193, alpha];
    const after = new Uint8ClampedArray(composite(before, [176, 142, 48, 180]));
    const expected = [...after];
    studioOilSourceOverContribution(new Uint8ClampedArray(before), after);
    const actual = composite(before, [...after]);
    for (let i = 0; i < 4; i += 1) expect(Math.abs(actual[i]! - expected[i]!)).toBeLessThanOrEqual(1);
  });
  it("8비트 알파가 같아도 강모의 RGB 혼색을 보존한다", () => {
    const before = new Uint8ClampedArray([210, 180, 90, 254]);
    const after = new Uint8ClampedArray([90, 100, 40, 254]);
    const expected = [...after];
    studioOilSourceOverContribution(before, after);
    expect(after[3]).toBeGreaterThan(0);
    const actual = composite([...before], [...after]);
    for (let i = 0; i < 4; i += 1) expect(Math.abs(actual[i]! - expected[i]!)).toBeLessThanOrEqual(1);
  });
  it("변하지 않은 바닥은 재도포하지 않는다", () => {
    const before = new Uint8ClampedArray([20, 30, 40, 128, 60, 70, 80, 255]);
    const after = before.slice();
    studioOilSourceOverContribution(before, after);
    expect([...after]).toEqual(Array(8).fill(0));
    expect([...before]).toEqual([20, 30, 40, 128, 60, 70, 80, 255]);
  });
});
