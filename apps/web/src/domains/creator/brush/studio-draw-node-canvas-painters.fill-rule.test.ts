import { describe, expect, it } from "vitest";

import { paintStudioDrawFreehandPenStroke } from "./studio-draw-node-canvas-painters";

describe("paintStudioDrawFreehandPenStroke fill rule", () => {
  it("fills a closed stroke with evenodd when asked, and nonzero otherwise", () => {
    const rules: string[] = [];
    const context = {
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      closePath: () => undefined,
      quadraticCurveTo: () => undefined,
      stroke: () => undefined,
      fillStyle: "",
      strokeStyle: "",
      lineCap: "butt",
      lineJoin: "miter",
      lineWidth: 1,
      fill: (rule?: string) => { rules.push(rule ?? "default"); },
      globalCompositeOperation: "source-over",
    };
    const smoothed = [0, 0, 10, 0, 10, 10, 0, 10];
    paintStudioDrawFreehandPenStroke(context as never, {
      smoothed,
      sampledPressures: [],
      stroke: "#111111",
      aliasStrokeWidth: 2,
      composite: "source-over",
      freehandFill: "#3366cc",
      fillRule: "evenodd",
    });
    paintStudioDrawFreehandPenStroke(context as never, {
      smoothed,
      sampledPressures: [],
      stroke: "#111111",
      aliasStrokeWidth: 2,
      composite: "source-over",
      freehandFill: "#3366cc",
    });
    expect(rules).toEqual(["evenodd", "nonzero"]);
  });
});
