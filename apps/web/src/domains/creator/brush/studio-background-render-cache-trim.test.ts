import { describe, expect, it, vi } from "vitest";

import {
  resolveStudioLiveInkOverlayDpr,
  STUDIO_LIVE_INK_OVERLAY_DESKTOP_MAX_DPR,
  STUDIO_LIVE_INK_OVERLAY_MOBILE_MAX_DPR,
} from "../canvas/use-studio-viewport-live-ink-overlays";
import { planOilBrushDabs } from "../workspace/fx-brush";
import { trimStudioBackgroundRenderCaches } from "./studio-background-render-cache-trim";
import {
  paintStudioOilRibbonCarrierIncremental as paintStudioOilRibbonLive,
} from "./studio-oil-live-paint";
import { planStudioOilRibbonCarrier } from "./studio-oil-ribbon-carrier";
import {
  studioOilRibbonIncrementalCacheSizeForTests,
} from "./studio-oil-ribbon-incremental-paint";

describe("studio background render cache trim and mobile overlay DPR cap", () => {
  it("releases warm oil tile caches and idle postprocess workers on background trim", async () => {
    const width = 48;
    const height = 24;
    const pixels = new Uint8ClampedArray(width * height * 4);
    const native = {
      canvas: { width, height },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }),
      putImageData: () => {},
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    };
    const context = {
      save() {},
      restore() {},
      beginPath() {},
      fill() {},
      stroke() {},
      moveTo() {},
      lineTo() {},
      fillStyle: "",
      strokeStyle: "",
      globalAlpha: 1,
      globalCompositeOperation: "source-over",
      lineCap: "butt" as const,
      lineJoin: "miter" as const,
      lineWidth: 1,
      _context: native,
    };
    const dabs = planOilBrushDabs({
      points: [8, 12, 32, 12],
      pressures: [0.6, 0.6],
      baseWidth: 8,
      seed: 11,
    });
    const input = {
      carrier: planStudioOilRibbonCarrier(dabs),
      stroke: "#fcd300",
      opacity: 1,
      points: dabs.map((dab) => ({ x: dab.x, y: dab.y })),
      radiusPx: 6,
      incrementalKey: "bg-trim-oil",
    };

    // Prime the lazy live-paint loader and wait until the incremental chunk binds its releaser.
    paintStudioOilRibbonLive(context, input);
    await vi.waitFor(() => {
      paintStudioOilRibbonLive(context, input);
      expect(studioOilRibbonIncrementalCacheSizeForTests()).toBe(1);
    });
    expect(pixels.length).toBe(width * height * 4);

    const releaseIdlePostprocessWorker = vi.fn();
    trimStudioBackgroundRenderCaches({ releaseIdlePostprocessWorker });

    expect(studioOilRibbonIncrementalCacheSizeForTests()).toBe(0);
    expect(releaseIdlePostprocessWorker).toHaveBeenCalledTimes(1);
  });

  it("caps live-ink overlay DPR at 2 on coarse-pointer or memory-constrained devices and 4 on desktop", () => {
    expect(STUDIO_LIVE_INK_OVERLAY_MOBILE_MAX_DPR).toBe(2);
    expect(STUDIO_LIVE_INK_OVERLAY_DESKTOP_MAX_DPR).toBe(4);
    expect(resolveStudioLiveInkOverlayDpr({ devicePixelRatio: 3, coarsePointer: true, deviceMemoryGb: 8 })).toBe(2);
    expect(resolveStudioLiveInkOverlayDpr({ devicePixelRatio: 3, coarsePointer: false, deviceMemoryGb: 4 })).toBe(2);
    expect(resolveStudioLiveInkOverlayDpr({ devicePixelRatio: 3, coarsePointer: false, deviceMemoryGb: 8 })).toBe(3);
    expect(resolveStudioLiveInkOverlayDpr({ devicePixelRatio: 5, coarsePointer: false, deviceMemoryGb: 16 })).toBe(4);
    expect(resolveStudioLiveInkOverlayDpr({ devicePixelRatio: 0.5, coarsePointer: true })).toBe(1);
  });
});
