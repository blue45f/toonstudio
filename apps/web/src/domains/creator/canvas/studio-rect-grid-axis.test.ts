// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
  drawStudioRectGridCadence,
  readStudioRectGridAxis,
  requestStudioRectGridAxis,
  resetStudioRectGridAxisForTests,
  setStudioRectGridAxis,
  STUDIO_RECT_GRID_AXIS_EVENT,
  studioRectGridAxisForDocument,
} from "./studio-rect-grid-axis";

function capture(axis: "both" | "horizontal" | "vertical", major: boolean) {
  const segments: number[][] = [];
  let cursor: number[] | null = null;
  drawStudioRectGridCadence({
    beginPath() {},
    moveTo(x, y) {
      cursor = [x, y];
    },
    lineTo(x, y) {
      segments.push([...(cursor ?? []), x, y]);
    },
  }, { canvasWidth: 100, canvasHeight: 50, gridSize: 10, major, axis });
  return segments;
}

describe("rectangular grid axis", () => {
  it("keeps only vertical lines and remembers the choice", () => {
    resetStudioRectGridAxisForTests();
    expect(capture("vertical", false).every((segment) => segment[0] === segment[2])).toBe(true);
    expect(capture("vertical", false).some((segment) => segment[1] !== segment[3])).toBe(true);
    setStudioRectGridAxis("vertical");
    expect(readStudioRectGridAxis()).toBe("vertical");
    resetStudioRectGridAxisForTests();
    expect(readStudioRectGridAxis()).toBe("both");
  });

  it("asks the page to keep a single direction and drops both", () => {
    resetStudioRectGridAxisForTests();
    expect(studioRectGridAxisForDocument("horizontal")).toBe("horizontal");
    expect(studioRectGridAxisForDocument("both")).toBeUndefined();
    const seen: string[] = [];
    const onAxis = (event: Event) => {
      seen.push((event as CustomEvent<string>).detail);
    };
    window.addEventListener(STUDIO_RECT_GRID_AXIS_EVENT, onAxis);
    try {
      expect(requestStudioRectGridAxis("vertical")).toBe("vertical");
      expect(seen).toEqual(["vertical"]);
      expect(readStudioRectGridAxis()).toBe("vertical");
    } finally {
      window.removeEventListener(STUDIO_RECT_GRID_AXIS_EVENT, onAxis);
      resetStudioRectGridAxisForTests();
    }
  });
});
