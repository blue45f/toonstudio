// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  captureStudioBg3dFallbackCanvasRaster,
  hasVisibleCanvasPixels,
} from "./studio-bg3d-fallback-raster";

function createFakeContext2d(input: {
  readonly livePixels: Uint8ClampedArray;
  readonly backdropColor?: readonly [number, number, number, number];
}) {
  const width = 4;
  const height = 4;
  let current = new Uint8ClampedArray(width * height * 4);
  let backdropDrawn = false;
  const ctx = {
    globalCompositeOperation: "source-over",
    fillStyle: "#ffffff",
    strokeStyle: "#000000",
    lineWidth: 1,
    clearRect: vi.fn(() => {
      current = new Uint8ClampedArray(width * height * 4);
    }),
    drawImage: vi.fn(() => {
      current = new Uint8ClampedArray(input.livePixels);
    }),
    fillRect: vi.fn(() => {
      const fill = input.backdropColor ?? [245, 244, 240, 255];
      if (ctx.globalCompositeOperation === "destination-over") {
        for (let i = 0; i < current.length; i += 4) {
          if (current[i + 3] === 0) {
            current[i] = fill[0];
            current[i + 1] = fill[1];
            current[i + 2] = fill[2];
            current[i + 3] = fill[3];
          }
        }
      } else {
        for (let i = 0; i < current.length; i += 4) {
          current[i] = fill[0];
          current[i + 1] = fill[1];
          current[i + 2] = fill[2];
          current[i + 3] = fill[3];
        }
      }
    }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(() => {
      backdropDrawn = true;
      current[0] = 31;
      current[1] = 68;
      current[2] = 53;
      current[3] = 255;
    }),
    getImageData: vi.fn(() => ({
      width,
      height,
      data: new Uint8ClampedArray(current),
    })),
  };
  return {
    ctx,
    wasBackdropDrawn: () => backdropDrawn,
  };
}

describe("studio-bg3d-fallback-raster transparency guard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects whether a canvas RGBA buffer has any visible non-transparent pixel", () => {
    expect(hasVisibleCanvasPixels(new Uint8ClampedArray(64))).toBe(false);
    const withOnePixel = new Uint8ClampedArray(64);
    withOnePixel[31] = 128;
    expect(hasVisibleCanvasPixels(withOnePixel)).toBe(true);
  });

  it("falls through to drawSafeArchitecturalBackdrop when the live WebGL canvas buffer was cleared (all alpha=0)", () => {
    const fake = createFakeContext2d({ livePixels: new Uint8ClampedArray(4 * 4 * 4) });
    const host = document.createElement("div");
    const liveCanvas = document.createElement("canvas");
    liveCanvas.width = 4;
    liveCanvas.height = 4;
    host.append(liveCanvas);

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      fake.ctx as unknown as never,
    );

    const captured = captureStudioBg3dFallbackCanvasRaster({
      viewportHost: host,
      width: 4,
      height: 4,
      background: { color: "#f5f4f0", alpha: 1 },
    });

    expect(fake.wasBackdropDrawn()).toBe(true);
    expect(captured.rgba[0]).toBe(31);
    expect(captured.rgba[3]).toBe(255);
  });

  it("keeps live canvas pixels and composites background behind them when alpha pixels are visible", () => {
    const livePixels = new Uint8ClampedArray(4 * 4 * 4);
    livePixels[0] = 180;
    livePixels[1] = 90;
    livePixels[2] = 40;
    livePixels[3] = 255;
    const fake = createFakeContext2d({ livePixels });
    const host = document.createElement("div");
    const liveCanvas = document.createElement("canvas");
    liveCanvas.width = 4;
    liveCanvas.height = 4;
    host.append(liveCanvas);

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      fake.ctx as unknown as never,
    );

    const captured = captureStudioBg3dFallbackCanvasRaster({
      viewportHost: host,
      width: 4,
      height: 4,
      background: { color: "#f5f4f0", alpha: 1 },
    });

    expect(fake.wasBackdropDrawn()).toBe(false);
    expect(captured.rgba[0]).toBe(180);
    expect(captured.rgba[1]).toBe(90);
    expect(captured.rgba[2]).toBe(40);
    expect(captured.rgba[3]).toBe(255);
    // Transparent live pixels get the opaque background via destination-over.
    expect(captured.rgba[4]).toBe(245);
    expect(captured.rgba[7]).toBe(255);
  });

  it("isolates a tainted liveCanvas on a separate probe canvas so drawSafeArchitecturalBackdrop renders cleanly", () => {
    const width = 4;
    const height = 4;
    const host = document.createElement("div");
    const liveCanvas = document.createElement("canvas");
    liveCanvas.width = width;
    liveCanvas.height = height;
    host.append(liveCanvas);

    interface CanvasState {
      readonly canvas: HTMLCanvasElement;
      readonly pixels: Uint8ClampedArray;
      tainted: boolean;
      backdropDrawn: boolean;
      drewLiveCanvas: boolean;
    }
    const states = new Map<HTMLCanvasElement, CanvasState>();

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      let state = states.get(this);
      if (!state) {
        state = {
          canvas: this,
          pixels: new Uint8ClampedArray(width * height * 4),
          tainted: false,
          backdropDrawn: false,
          drewLiveCanvas: false,
        };
        states.set(this, state);
      }
      const owned = state;
      const ctx = {
        globalCompositeOperation: "source-over",
        fillStyle: "#ffffff",
        strokeStyle: "#000000",
        lineWidth: 1,
        clearRect: vi.fn(() => {
          owned.pixels.fill(0);
          // Per HTML Canvas spec, clearing does NOT restore origin-clean on a tainted canvas.
        }),
        drawImage: vi.fn((source: unknown) => {
          if (source === liveCanvas) {
            owned.tainted = true;
            owned.drewLiveCanvas = true;
            return;
          }
          const sourceState = source instanceof HTMLCanvasElement ? states.get(source) : undefined;
          if (sourceState?.tainted) {
            owned.tainted = true;
            return;
          }
          if (sourceState) {
            owned.pixels.set(sourceState.pixels);
          }
        }),
        fillRect: vi.fn(() => {
          for (let i = 0; i < owned.pixels.length; i += 4) {
            owned.pixels[i] = 245;
            owned.pixels[i + 1] = 244;
            owned.pixels[i + 2] = 240;
            owned.pixels[i + 3] = 255;
          }
        }),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(() => {
          owned.backdropDrawn = true;
          owned.pixels[0] = 31;
          owned.pixels[1] = 68;
          owned.pixels[2] = 53;
          owned.pixels[3] = 255;
        }),
        getImageData: vi.fn(() => {
          if (owned.tainted) {
            throw new DOMException(
              "The canvas has been tainted by cross-origin data.",
              "SecurityError",
            );
          }
          return {
            width,
            height,
            data: new Uint8ClampedArray(owned.pixels),
          };
        }),
      };
      return ctx as unknown as never;
    });

    const captured = captureStudioBg3dFallbackCanvasRaster({
      viewportHost: host,
      width,
      height,
      background: { color: "#f5f4f0", alpha: 1 },
    });

    const createdCanvases = [...states.values()];
    expect(createdCanvases).toHaveLength(2);
    const probeState = createdCanvases.find((entry) => entry.drewLiveCanvas);
    const outputState = createdCanvases.find((entry) => !entry.drewLiveCanvas);
    expect(probeState?.tainted).toBe(true);
    expect(probeState?.canvas.width).toBe(1);
    expect(probeState?.canvas.height).toBe(1);
    expect(outputState?.tainted).toBe(false);
    expect(outputState?.backdropDrawn).toBe(true);
    expect(captured.rgba[0]).toBe(31);
    expect(captured.rgba[1]).toBe(68);
    expect(captured.rgba[2]).toBe(53);
    expect(captured.rgba[3]).toBe(255);
  });
});
