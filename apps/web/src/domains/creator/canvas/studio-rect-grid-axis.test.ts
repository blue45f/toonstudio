import { describe, expect, it } from "vitest";

import {
  drawStudioRectGridCadence,
  readStudioRectGridAxis,
  resetStudioRectGridAxisForTests,
  setStudioRectGridAxis,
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
});
