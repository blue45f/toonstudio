import { describe, expect, it } from "vitest";

import { circleChordWidth, wrapTextInCircle } from "./studio-text-ellipse-flow";
import { lineWidths } from "./studio-text-box-wrap";

describe("wrapTextInCircle", () => {
  it("gives the middle line a longer chord than the top line", () => {
    expect(circleChordWidth(80, 0, 16)).toBeCloseTo(48, 5);
    expect(circleChordWidth(80, 2, 16)).toBeCloseTo(80, 5);
    expect(circleChordWidth(80, 5, 16)).toBe(0);
    const wrapped = wrapTextInCircle("가".repeat(30), 80, 16);
    const lines = wrapped.split("\n");
    expect(lines.join("")).toBe("가".repeat(30));
    expect(lineWidths(lines[0] ?? "", 16)[0]).toBeLessThan(lineWidths(lines[2] ?? "", 16)[0] ?? 0);
    expect((lines[0] ?? "").length).toBeLessThan((lines[2] ?? "").length);
  });

  it("keeps a short string on one line when the first chord can hold it", () => {
    expect(wrapTextInCircle("가나", 80, 16)).toBe("가나");
  });
});
