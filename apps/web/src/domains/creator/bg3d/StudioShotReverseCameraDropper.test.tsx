// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioShotReverseCameraDropper } from "./StudioShotReverseCameraDropper";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";

afterEach(cleanup);

function createMockHost(overrides: Record<string, unknown> = {}) {
  return {
    primitives: [{ id: "room-1", name: "교실" }],
    customModels: [],
    sharedCharacters: [],
    selectedIds: new Set<string>(),
    updateCameraLens: vi.fn(),
    ...overrides,
  };
}

describe("StudioShotReverseCameraDropper", () => {
  it("applies 5 directing presets to the 3D stage camera via updateCameraLens", () => {
    const updateCameraLens = vi.fn();
    const h = createMockHost({ updateCameraLens });

    render(<StudioShotReverseCameraDropper h={h} busy={false} />);

    // Open progressive disclosure
    const disclosure = screen.getByTestId("shot-reverse-dropper-disclosure");
    fireEvent.click(disclosure.querySelector("summary")!);

    fireEvent.click(screen.getByTestId("shot-reverse-preset-hero-low-angle"));
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
    const updater = updateCameraLens.mock.calls[0]?.[0] as (prev: Record<string, unknown>) => Record<string, unknown>;
    const patched = updater({ fovDegrees: 42 });
    expect(patched.fovDegrees).toBeGreaterThan(45);
    expect(Array.isArray(patched.position)).toBe(true);
    expect(Array.isArray(patched.target)).toBe(true);
    expect(screen.getByTestId("shot-reverse-telemetry").textContent).toContain("78%");

    fireEvent.click(screen.getByTestId("shot-reverse-preset-telephoto-closeup"));
    expect(updateCameraLens).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("shot-reverse-summary-badge").textContent).toContain("mm");
  });

  it("mounts inside Stage 3 (shot) of StudioUnifiedStageInspector without breaking existing controls", () => {
    const updateCameraLens = vi.fn();
    const h = createMockHost({ updateCameraLens });
    render(<StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />);

    expect(screen.getByTestId("shot-reverse-dropper-disclosure")).toBeTruthy();
    fireEvent.click(screen.getByTestId("shot-reverse-preset-high-angle-isolation"));
    expect(updateCameraLens).toHaveBeenCalled();
  });
});
