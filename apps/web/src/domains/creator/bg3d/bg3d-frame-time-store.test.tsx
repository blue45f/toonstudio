// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBg3dFrameTimeStore } from "./bg3d-frame-time-store";
import { selectStudioBg3dEngine } from "./studio-bg3d-engine-selection";
import { classifyStudioBg3dInAppBrowser } from "./studio-bg3d-inapp-browser";
import { StudioBg3dEnginePanelFrameTime } from "./StudioBg3dEnginePanelFrameTime";

const DESKTOP = classifyStudioBg3dInAppBrowser({
  userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/133 Safari/537.36",
});

const AVAILABLE_PLAN = selectStudioBg3dEngine({
  preference: "webgl2",
  probe: {
    supported: true,
    reason: "available",
    computeSupported: true,
    timestampQuerySupported: false,
    limits: Object.freeze({}),
  },
  inApp: DESKTOP,
  deviceProfile: "desktop",
  webgpuRuntimeAvailable: true,
});

afterEach(cleanup);

describe("bg3d-frame-time-store", () => {
  it("notifies subscribers only on distinct finite values and supports unsubscribe", () => {
    const store = createBg3dFrameTimeStore();
    const listener = vi.fn();
    expect(store.getSnapshot()).toBeNull();

    const unsubscribe = store.subscribe(listener);
    store.setFrameTimeMs(null);
    store.setFrameTimeMs(Number.NaN);
    expect(listener).not.toHaveBeenCalled();

    store.setFrameTimeMs(16.6);
    expect(store.getSnapshot()).toBe(16.6);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setFrameTimeMs(16.6);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setFrameTimeMs(25);
    expect(store.getSnapshot()).toBe(25);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.setFrameTimeMs(33.3);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot()).toBe(33.3);
  });

  it("isolates concurrent editor stores and updates only each leaf readout", () => {
    const storeA = createBg3dFrameTimeStore();
    const storeB = createBg3dFrameTimeStore();

    const { rerender } = render(
      <div>
        <div data-testid="editor-a">
          <StudioBg3dEnginePanelFrameTime
            store={storeA}
            plan={AVAILABLE_PLAN}
            preference="webgl2"
            inApp={DESKTOP}
            probing={false}
            deviceLostMessage={null}
            onPreferenceChange={() => undefined}
          />
        </div>
        <div data-testid="editor-b">
          <StudioBg3dEnginePanelFrameTime
            store={storeB}
            plan={AVAILABLE_PLAN}
            preference="webgl2"
            inApp={DESKTOP}
            probing={false}
            deviceLostMessage={null}
            onPreferenceChange={() => undefined}
          />
        </div>
      </div>,
    );

    expect(screen.queryByTestId("studio-bg3d-engine-frame-time")).toBeNull();

    act(() => {
      storeA.setFrameTimeMs(12.5);
      storeB.setFrameTimeMs(33.3);
    });
    expect(screen.getByTestId("editor-a").textContent).toContain("12.5ms · 약 80fps");
    expect(screen.getByTestId("editor-b").textContent).toContain("33.3ms · 약 30fps");

    act(() => {
      storeA.setFrameTimeMs(null);
    });
    expect(screen.getByTestId("editor-a").textContent).not.toContain("12.5ms");
    expect(screen.getByTestId("editor-b").textContent).toContain("33.3ms · 약 30fps");

    rerender(
      <StudioBg3dEnginePanelFrameTime
        plan={AVAILABLE_PLAN}
        preference="webgl2"
        inApp={DESKTOP}
        probing={false}
        deviceLostMessage={null}
        frameTimeMs={20}
        onPreferenceChange={() => undefined}
      />,
    );
    expect(screen.getByTestId("studio-bg3d-engine-frame-time").textContent)
      .toContain("20.0ms · 약 50fps");
  });
});
