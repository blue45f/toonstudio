import { describe, expect, it, vi } from "vitest";

import { paintStudioOilRibbonCarrier } from "./studio-oil-ribbon-paint";
import { studioOilMapPoint, studioOilWetSettings } from "./studio-oil-readback-plan";
import { applyStudioOilWetIntoWetStroke } from "./studio-oil-wet-into-wet";

import type { StudioOilRibbonPaintContext } from "./studio-oil-ribbon-carrier-types";

const emptyCarrier = {
  version: "oil-ribbon-carrier-v1" as const,
  sourceStationCount: 0,
  repeatedBodyStampCount: 0 as const,
  body: null,
  bodyOpacity: 0,
  bristleLanes: [],
};

describe("studio-oil-ribbon-paint point mapping parity", () => {
  it("matches shifted destination buffer output with zero and non-zero origins without mutating input points", () => {
    const points = [
      { x: 12.25, y: 14.5 },
      { x: 20.75, y: 18.25 },
      { x: 28.5, y: 22.75 },
    ];
    const snapshot = points.map((p) => ({ ...p }));
    const width = 48;
    const height = 48;
    const settings = studioOilWetSettings({ radiusPx: 6, stroke: "#d9480f" });

    const directBuf = new Uint8ClampedArray(width * height * 4);
    const refDirectBuf = new Uint8ClampedArray(width * height * 4);
    const ctx = { save: vi.fn(), restore: vi.fn() } as unknown as StudioOilRibbonPaintContext;
    paintStudioOilRibbonCarrier(ctx, {
      carrier: emptyCarrier,
      stroke: "#d9480f",
      opacity: 1,
      points,
      radiusPx: 6,
      destination: { data: directBuf, width, height, originX: 0, originY: 0 },
    });
    applyStudioOilWetIntoWetStroke(refDirectBuf, width, height, points, settings);
    expect(Array.from(directBuf)).toEqual(Array.from(refDirectBuf));
    expect(points).toEqual(snapshot);

    const shiftedBuf = new Uint8ClampedArray(width * height * 4);
    const refShiftedBuf = new Uint8ClampedArray(width * height * 4);
    paintStudioOilRibbonCarrier(ctx, {
      carrier: emptyCarrier,
      stroke: "#d9480f",
      opacity: 1,
      points,
      radiusPx: 6,
      destination: { data: shiftedBuf, width, height, originX: 4.5, originY: 2.25 },
    });
    applyStudioOilWetIntoWetStroke(
      refShiftedBuf,
      width,
      height,
      points.map((p) => ({ x: p.x - 4.5, y: p.y - 2.25 })),
      settings,
    );
    expect(Array.from(shiftedBuf)).toEqual(Array.from(refShiftedBuf));
  });

  it("matches live getImageData/putImageData point mapping under non-identity affine transform", () => {
    const points = [
      { x: 10, y: 12 },
      { x: 18, y: 16 },
      { x: 24, y: 20 },
    ];
    const transform = { a: 1.25, b: 0.25, c: -0.15, d: 1.2, e: 5, f: 3 };
    let written: { data: Uint8ClampedArray; width: number; height: number } | null = null;
    let rect = { x: 0, y: 0, width: 0, height: 0 };
    const native = {
      canvas: { width: 128, height: 128 },
      getTransform: () => transform,
      getImageData: (x: number, y: number, width: number, height: number) => {
        rect = { x, y, width, height };
        return { data: new Uint8ClampedArray(width * height * 4), width, height };
      },
      putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }) => {
        written = image;
      },
    };
    const ctx = { save: vi.fn(), restore: vi.fn(), _context: native } as unknown as StudioOilRibbonPaintContext;
    const receipt = paintStudioOilRibbonCarrier(ctx, {
      carrier: emptyCarrier,
      stroke: "#2b8a3e",
      opacity: 1,
      points,
      radiusPx: 5,
    });
    expect(receipt.usedLiveDestination).toBe(true);
    expect(written).not.toBeNull();

    const refBuf = new Uint8ClampedArray(rect.width * rect.height * 4);
    applyStudioOilWetIntoWetStroke(
      refBuf,
      rect.width,
      rect.height,
      points.map((p) => {
        const mapped = studioOilMapPoint(transform, p.x, p.y);
        return { x: mapped.x - rect.x, y: mapped.y - rect.y };
      }),
      studioOilWetSettings({ radiusPx: 5, stroke: "#2b8a3e" }),
    );
    expect(Array.from(written!.data)).toEqual(Array.from(refBuf));
  });
});
