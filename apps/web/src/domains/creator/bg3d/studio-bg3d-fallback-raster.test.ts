// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  captureStudioBg3dFallbackCanvasRaster,
  hasVisibleCanvasPixels,
  recoverStudioBg3dCaptureOrRethrow,
} from "./studio-bg3d-fallback-raster";
import { StudioBg3dCaptureEnvironmentError } from "./studio-bg3d-capture-environment-receipt";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { StudioBg3dCaptureFrameChangedError } from "./studio-bg3d-capture-frame-view-offset";

function createFakeContext2d(input: {
  readonly livePixels: Uint8ClampedArray;
  readonly backdropColor?: readonly [number, number, number, number];
}) {
  const width = 4;
  const height = 4;
  let current = new Uint8ClampedArray(width * height * 4);
  const ctx = {
    globalCompositeOperation: "source-over",
    fillStyle: "#ffffff",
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
    getImageData: vi.fn(() => ({
      width,
      height,
      data: new Uint8ClampedArray(current),
    })),
  };
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "getContext", { value: () => ctx });
  vi.spyOn(document, "createElement").mockReturnValueOnce(canvas);
  return { ctx, canvas };
}

function liveView(width = 4, height = 4) {
  const host = document.createElement("div");
  const live = document.createElement("canvas");
  live.width = width;
  live.height = height;
  host.append(live);
  return { host, live, input: { viewportHost: host, width: 4, height: 4, background: { color: "#f5f4f0", alpha: 1 } } };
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

  it("버퍼가 초기화된 화면은 임시 배경이나 단색 원고로 대체하지 않는다", () => {
    const { input } = liveView();
    const fake = createFakeContext2d({ livePixels: new Uint8ClampedArray(4 * 4 * 4) });
    expect(() => captureStudioBg3dFallbackCanvasRaster(input)).toThrow(/보이는 픽셀/u);
    expect(fake.ctx.fillRect).not.toHaveBeenCalled();
    expect(fake.canvas.width).toBe(1);
    expect(fake.canvas.height).toBe(1);
  });

  it("keeps live canvas pixels and composites background behind them when alpha pixels are visible", () => {
    const livePixels = new Uint8ClampedArray(4 * 4 * 4);
    livePixels[0] = 180;
    livePixels[1] = 90;
    livePixels[2] = 40;
    livePixels[3] = 255;
    const { input } = liveView();
    const fake = createFakeContext2d({ livePixels });
    const captured = captureStudioBg3dFallbackCanvasRaster(input);
    expect(fake.ctx.fillRect).toHaveBeenCalledOnce();
    expect(captured.rgba[0]).toBe(180);
    expect(captured.rgba[1]).toBe(90);
    expect(captured.rgba[2]).toBe(40);
    expect(captured.rgba[3]).toBe(255);
    // Transparent live pixels get the opaque background via destination-over.
    expect(captured.rgba[4]).toBe(245);
    expect(captured.rgba[7]).toBe(255);
  });

  it("화면 읽기가 차단되면 복사한 캔버스를 정리하고 원고 삽입을 중단한다", () => {
    const { input, live } = liveView();
    const fake = createFakeContext2d({ livePixels: new Uint8ClampedArray(64) });
    const denied = new DOMException("Tainted canvas", "SecurityError");
    fake.ctx.getImageData.mockImplementation(() => { throw denied; });
    expect(() => captureStudioBg3dFallbackCanvasRaster(input)).toThrow(denied);
    expect(fake.ctx.fillRect).not.toHaveBeenCalled();
    expect(fake.canvas.width).toBe(1);
    expect(fake.canvas.height).toBe(1);
    expect(live.width).toBe(4);
    expect(live.height).toBe(4);
  });

  it.each([[12, 4, 4, 0], [4, 8, 0, 2]])("가로·세로 화면 %d×%d의 지정 영역만 복사한다", (width, height, x, y) => {
    const { input, live } = liveView(width, height);
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: width, viewportHeight: height, aspectRatio: 1 });
    if (!frame) throw new Error("원고 비율이 필요해요.");
    const fake = createFakeContext2d({ livePixels: new Uint8ClampedArray(64).fill(255) });
    const result = recoverStudioBg3dCaptureOrRethrow(new Error("GPU readback failed"), {
      ...input, frame, aborted: false, sixPassLocked: false, background: { color: "#ffffff", alpha: 0 },
    });
    expect(result.rgba[3]).toBe(255);
    expect(fake.ctx.drawImage).toHaveBeenCalledWith(live, x, y, 4, 4, 0, 0, 4, 4);
    expect(fake.ctx.fillRect).not.toHaveBeenCalled();
  });

  it("원본 해상도가 달라진 버퍼와 사라진 화면은 복사하지 않는다", () => {
    const { input } = liveView();
    const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 12, viewportHeight: 4, aspectRatio: 1 });
    if (!frame) throw new Error("원고 비율이 필요해요.");
    expect(() => captureStudioBg3dFallbackCanvasRaster({ ...input, frame })).toThrow(StudioBg3dCaptureFrameChangedError);
    expect(() => captureStudioBg3dFallbackCanvasRaster({ ...input, viewportHost: null })).toThrow(/화면/u);
  });

  it.each(["failed", "not-applied", "fingerprint-mismatch", "superseded", "disposed"] as const)(
    "환경 오류 %s에는 화면이 남아 있어도 복사하지 않는다", code => {
      const { input } = liveView();
      const error = new StudioBg3dCaptureEnvironmentError(code);
      const fake = createFakeContext2d({ livePixels: new Uint8ClampedArray(64).fill(255) });
      expect(() => recoverStudioBg3dCaptureOrRethrow(error, { ...input, aborted: false, sixPassLocked: false })).toThrow(error);
      expect(fake.ctx.drawImage).not.toHaveBeenCalled();
    },
  );
});
