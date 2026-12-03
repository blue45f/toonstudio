// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioLayerImageSmoothing } from "./use-studio-layer-image-smoothing";

afterEach(() => {
  cleanup();
});

describe("useStudioLayerImageSmoothing", () => {
  it("enforces high-quality 2D image resampling on mount and on every beforeDraw after Konva resets it", () => {
    const rawContext = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low" as ImageSmoothingQuality,
    };
    const handlers = new Map<string, () => void>();
    const fakeLayer = {
      getCanvas: () => ({ getContext: () => ({ _context: rawContext }) }),
      on: vi.fn((eventName: string, handler: () => void) => {
        handlers.set(eventName, handler);
      }),
      off: vi.fn((eventName: string) => {
        handlers.delete(eventName);
      }),
    };

    function Harness() {
      const ref = useRef<typeof fakeLayer | null>(fakeLayer);
      useStudioLayerImageSmoothing(ref, 1, 1_200);
      return null;
    }

    const { unmount } = render(<Harness />);
    expect(rawContext.imageSmoothingEnabled).toBe(true);
    expect(rawContext.imageSmoothingQuality).toBe("high");
    expect(fakeLayer.on).toHaveBeenCalledWith(
      "beforeDraw.studioHighQualitySmoothing",
      expect.any(Function),
    );

    // Konva.Canvas.setSize()가 리사이즈·줌마다 imageSmoothingQuality를 "low"로 되돌리는 동작을 재현한다.
    rawContext.imageSmoothingEnabled = false;
    rawContext.imageSmoothingQuality = "low";
    handlers.get("beforeDraw.studioHighQualitySmoothing")?.();
    expect(rawContext.imageSmoothingEnabled).toBe(true);
    expect(rawContext.imageSmoothingQuality).toBe("high");

    unmount();
    expect(fakeLayer.off).toHaveBeenCalledWith("beforeDraw.studioHighQualitySmoothing");
  });
});
