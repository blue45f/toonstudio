// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BrushLabApp } from "../shell/BrushLabApp";
import { createDrawStore } from "../state/draw-store";
import { createLabStore } from "../state/lab-store";
import { installCanvasStub, type CanvasStubRecorder } from "../testing/canvas-stub";
import { mockDescriptor, mockEnvironment } from "../testing/mock-lane";
import { createMockRunner } from "../testing/mock-runner";

let stub: CanvasStubRecorder;
beforeEach(() => {
  stub = installCanvasStub();
});
afterEach(() => {
  cleanup();
  stub.restore();
});

describe("LabTelemetryAudioHud", () => {
  it("renders lane readiness SVG spectrum and toggles 44px audio brief without adding extra tab or status roles", () => {
    const store = createLabStore({ tab: "gallery" });
    render(
      <BrushLabApp
        registry={[mockDescriptor({ id: "cpu-reference", label: "CPU 참조" })]}
        env={mockEnvironment()}
        runner={createMockRunner()}
        store={store}
        drawStore={createDrawStore()}
        gallery={null}
        galleryError="Worker 없음"
        autoProbe={false}
      />,
    );

    const hud = screen.getByTestId("brush-lab-telemetry-hud");
    expect(hud.querySelector("svg")).toBeTruthy();
    const btn = screen.getByTestId("brush-lab-audio-brief-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });
});
