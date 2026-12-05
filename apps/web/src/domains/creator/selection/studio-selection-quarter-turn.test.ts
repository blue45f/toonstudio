import { describe, expect, it } from "vitest";

import { planStudioSelectionQuarterTurn, planStudioSelectionShear } from "../studio-figma-selection-ux";
import type { DrawEl, ImageEl } from "../studio-element-model";

describe("planStudioSelectionQuarterTurn", () => {
  it("turns a stroke and a placed layer around the shared selection", () => {
    const stroke: DrawEl = {
      id: "stroke",
      type: "draw",
      points: [0, 0, 10, 0],
      x: 0,
      y: 0,
      strokeWidth: 2,
      brushId: "pen",
      color: "#111111",
    } as DrawEl;
    const image: ImageEl = {
      id: "image",
      type: "image",
      x: 20,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      src: "",
    } as ImageEl;
    const idle: ImageEl = { ...image, id: "idle", x: 100, y: 100 };
    const next = planStudioSelectionQuarterTurn([stroke, image, idle], ["stroke", "image"]);
    const turnedStroke = next?.find((element) => element.id === "stroke");
    const turnedImage = next?.find((element) => element.id === "image");
    expect(next?.find((element) => element.id === "idle")).toBe(idle);
    expect(turnedStroke?.type).toBe("draw");
    if (turnedStroke?.type === "draw") {
      const dx = (turnedStroke.points[2] ?? 0) - (turnedStroke.points[0] ?? 0);
      const dy = (turnedStroke.points[3] ?? 0) - (turnedStroke.points[1] ?? 0);
      expect(dx * 10 + dy * 0).toBeCloseTo(0, 5);
      expect(Math.hypot(dx, dy)).toBeCloseTo(10, 5);
    }
    expect(turnedImage && "rotation" in turnedImage ? turnedImage.rotation : 0).toBe(90);
    expect(turnedImage && "y" in turnedImage ? turnedImage.y : 0).not.toBe(0);
  });

  it("shears a vertical stroke sideways around the selection center", () => {
    const stroke: DrawEl = {
      id: "stroke",
      type: "draw",
      points: [0, 0, 0, 10],
      x: 0,
      y: 0,
      strokeWidth: 2,
      brushId: "pen",
      color: "#111111",
    } as DrawEl;
    const next = planStudioSelectionShear([stroke], ["stroke"], 15);
    const turned = next?.[0];
    expect(turned?.type).toBe("draw");
    if (turned?.type !== "draw") return;
    const dx = (turned.points[2] ?? 0) - (turned.points[0] ?? 0);
    const dy = (turned.points[3] ?? 0) - (turned.points[1] ?? 0);
    expect(dy).toBeCloseTo(10, 5);
    expect(dx).toBeCloseTo(Math.tan((15 * Math.PI) / 180) * 10, 5);
  });
});
