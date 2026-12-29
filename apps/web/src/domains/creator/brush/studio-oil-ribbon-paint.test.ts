import { describe, expect, it, vi } from "vitest";

import { planOilBrushDabs } from "../workspace/fx-brush";

import {
  StudioOilRibbonCarrierPlanner,
  planStudioOilRibbonCarrier,
  studioOilRibbonProgramsForBrush,
} from "./studio-oil-ribbon-carrier";
import { collectStations } from "./studio-oil-ribbon-geometry";
import {
  paintStudioOilRibbonCarrier,
  paintStudioOilRibbonCarrierOverlay,
  resolveStudioOilReliefPaintStyle,
} from "./studio-oil-ribbon-paint";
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

describe("studio oil pigment-preserving blending and edge foldback guards", () => {
  it("derives hue-faithful source-over relief tones and keeps dark/non-hex strokes safe", () => {
    const redShadow = resolveStudioOilReliefPaintStyle("#d9480f", "shadow", "#354663");
    expect(redShadow.alphaScale).toBe(1);
    const rr = Number.parseInt(redShadow.color.slice(1, 3), 16);
    const rb = Number.parseInt(redShadow.color.slice(5, 7), 16);
    expect(rr).toBeGreaterThan(rb);

    const yellowShadow = resolveStudioOilReliefPaintStyle("#f5c518", "shadow", "#354663");
    expect(yellowShadow.alphaScale).toBe(1);
    const yr = Number.parseInt(yellowShadow.color.slice(1, 3), 16);
    const yg = Number.parseInt(yellowShadow.color.slice(3, 5), 16);
    expect(Math.min(yr, yg)).toBeGreaterThan(100);

    const whiteShadow = resolveStudioOilReliefPaintStyle("#ffffff", "shadow", "#354663");
    const whiteLum = Number.parseInt(whiteShadow.color.slice(1, 3), 16);
    expect(whiteLum).toBeLessThan(200);
    expect(whiteLum).toBeGreaterThan(100);

    const blackShadow = resolveStudioOilReliefPaintStyle("#000000", "shadow", "#354663");
    expect(blackShadow.color).toBe("#000000");

    const cssFallback = resolveStudioOilReliefPaintStyle("oklch(0.6 0.15 40)", "shadow", "#354663");
    expect(cssFallback.color).toBe("#354663");
    expect(cssFallback.alphaScale).toBeLessThan(1);
  });

  it("paints bristle and relief lanes with source-over and round joins (no multiply/screen)", () => {
    const dabs = planOilBrushDabs({
      points: [10, 60, 120, 60, 240, 60],
      pressures: [0.65, 0.75, 0.7],
      baseWidth: 28,
      seed: 41,
    });
    const carrier = planStudioOilRibbonCarrier(dabs, studioOilRibbonProgramsForBrush("oil", 41));
    const strokes: Array<{ composite: string; cap: string; join: string; style: string }> = [];
    const ctxState = {
      fillStyle: "",
      strokeStyle: "",
      globalAlpha: 1,
      globalCompositeOperation: "multiply",
      lineCap: "butt" as CanvasLineCap,
      lineJoin: "miter" as CanvasLineJoin,
      lineWidth: 1,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke() {
        strokes.push({
          composite: ctxState.globalCompositeOperation,
          cap: ctxState.lineCap,
          join: ctxState.lineJoin,
          style: String(ctxState.strokeStyle),
        });
      },
    };
    const ctx = ctxState as unknown as StudioOilRibbonPaintContext;
    paintStudioOilRibbonCarrierOverlay(ctx, { carrier, stroke: "#d9480f", opacity: 1 }, false);
    expect(strokes.length).toBeGreaterThan(0);
    expect(strokes.every((s) => s.composite === "source-over")).toBe(true);
    expect(strokes.every((s) => s.cap === "round" && s.join === "round")).toBe(true);
  });

  it("prevents inner-edge foldback spikes on sharp turns, coincident leads, and hairpin reversals", () => {
    const cases = [
      {
        name: "sharp-leading-turn",
        points: [100, 120, 102, 120, 105, 119, 118, 60, 160, 140, 220, 80, 300, 90],
        pressures: [0.5, 0.7, 0.8, 0.85, 0.8, 0.75, 0.7],
        baseWidth: 32,
      },
      {
        name: "coincident-leading",
        points: [80, 100, 80.0005, 100.0005, 80.001, 100, 120, 80, 180, 130, 250, 90],
        pressures: [0.6, 0.7, 0.8, 0.85, 0.8, 0.7],
        baseWidth: 34,
      },
      {
        name: "hairpin-reversal",
        points: [80, 120, 180, 120, 240, 120, 240, 124, 160, 126, 80, 132],
        pressures: [0.6, 0.75, 0.85, 0.8, 0.75, 0.7],
        baseWidth: 32,
      },
      {
        name: "tight-hook-start",
        points: [90, 90, 92, 140, 100, 95, 140, 85, 220, 95, 300, 105],
        pressures: [0.7, 0.8, 0.85, 0.8, 0.75, 0.7],
        baseWidth: 34,
      },
    ];

    for (const testCase of cases) {
      const dabs = planOilBrushDabs({ ...testCase, seed: 41 });
      const stations = collectStations(dabs);
      const batch = planStudioOilRibbonCarrier(dabs);
      const incremental = new StudioOilRibbonCarrierPlanner().plan(dabs);
      const bodyPts = batch.body!.points;
      expect(bodyPts.length, testCase.name).toBe(dabs.length * 4 + 12);
      expect(incremental.body, testCase.name).toEqual(batch.body);

      const half = stations.length;
      for (let i = 0; i < half; i += 1) {
        const s = stations[i]!;
        expect(Number.isFinite(s.tangentX) && Number.isFinite(s.tangentY), testCase.name).toBe(true);
        expect(Math.hypot(s.tangentX, s.tangentY), testCase.name).toBeCloseTo(1, 5);
        if (i === 0) continue;
        const prev = stations[i - 1]!;
        let tx = prev.tangentX + s.tangentX;
        let ty = prev.tangentY + s.tangentY;
        const len = Math.hypot(tx, ty);
        if (len > 1e-6) { tx /= len; ty /= len; } else { tx = s.tangentX; ty = s.tangentY; }
        const lx = bodyPts[(2 + i) * 2]!;
        const ly = bodyPts[(2 + i) * 2 + 1]!;
        const plx = bodyPts[(2 + i - 1) * 2]!;
        const ply = bodyPts[(2 + i - 1) * 2 + 1]!;
        expect((lx - plx) * tx + (ly - ply) * ty, `${testCase.name} L@${i}`).toBeGreaterThanOrEqual(-1e-3);

        const rx = bodyPts[(2 + half + 3 + (half - 1 - i)) * 2]!;
        const ry = bodyPts[(2 + half + 3 + (half - 1 - i)) * 2 + 1]!;
        const prx = bodyPts[(2 + half + 3 + (half - i)) * 2]!;
        const pry = bodyPts[(2 + half + 3 + (half - i)) * 2 + 1]!;
        expect((rx - prx) * tx + (ry - pry) * ty, `${testCase.name} R@${i}`).toBeGreaterThanOrEqual(-1e-3);
      }
    }
  });
});
