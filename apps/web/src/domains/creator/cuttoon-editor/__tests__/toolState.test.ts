import { describe, expect, it, vi } from "vitest";

import { createTestTap } from "../runtime/testTap";
import { createToolStateStore } from "../state/toolStateStore";

describe("toolStateStore (S1)", () => {
  it("isolates pointer hover updates from reactive subscribers (0 extra renders)", () => {
    const tap = createTestTap();
    const store = createToolStateStore({ strokeWidth: 10 }, tap);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    for (let i = 0; i < 100; i += 1) {
      store.setHoverSample({
        x: i * 3,
        y: i * 5,
        pressure: 0.75,
        tiltX: 4,
        tiltY: -2,
        active: true,
      });
    }

    expect(listener).not.toHaveBeenCalled();
    expect(store.getHoverSample()).toMatchObject({ x: 297, y: 495, active: true });
    unsubscribe();
  });

  it("enforces pixel integer constraints without clobbering lastNonPixelStrokeWidth", () => {
    const store = createToolStateStore({ strokeWidth: 12.5, drawMode: "pen" });

    store.setDrawMode("pixel");
    expect(store.getState().drawMode).toBe("pixel");
    expect(store.getState().strokeWidth).toBe(13);
    expect(store.getState().lastNonPixelStrokeWidth).toBe(12.5);

    store.setStrokeWidth(0.6);
    expect(store.getState().strokeWidth).toBe(1);
    expect(store.getState().lastNonPixelStrokeWidth).toBe(12.5);

    store.setStrokeWidth(999);
    expect(store.getState().strokeWidth).toBe(64);
    expect(store.getState().lastNonPixelStrokeWidth).toBe(12.5);

    store.setDrawMode("pen");
    expect(store.getState().drawMode).toBe("pen");
    expect(store.getState().strokeWidth).toBe(12.5);
  });

  it("swaps primary and secondary colors and clamps brush opacity", () => {
    const store = createToolStateStore({ primaryColor: "#111111", secondaryColor: "#eeeeee" });

    store.swapColors();
    expect(store.getState().primaryColor).toBe("#eeeeee");
    expect(store.getState().secondaryColor).toBe("#111111");

    store.setBrushOpacity(2.5);
    expect(store.getState().brushOpacity).toBe(1);

    store.setBrushOpacity(-1);
    expect(store.getState().brushOpacity).toBe(0.01);
  });
});
