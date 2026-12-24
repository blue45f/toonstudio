import { describe, expect, it } from "vitest";

import { circleChordWidth, ellipseChordWidth, triangleChordWidth, wrapTextInCircle, wrapTextInTriangle } from "./studio-text-ellipse-flow";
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

  it("gives a wide ellipse a longer middle line than a circle of the same height", () => {
    expect(ellipseChordWidth(160, 48, 1, 16)).toBeGreaterThan(circleChordWidth(48, 1, 16));
    const circle = wrapTextInCircle("가".repeat(20), 48, 16);
    const ellipse = wrapTextInCircle("가".repeat(20), 160, 16, 0, 1, 48);
    const circleMiddle = circle.split("\n")[1] ?? circle;
    const ellipseMiddle = ellipse.split("\n")[1] ?? ellipse;
    expect(ellipseMiddle.length).toBeGreaterThan(circleMiddle.length);
  });

  it("widens each line inside an upright triangle and stops at the base", () => {
    expect(triangleChordWidth(160, 160, 0, 16)).toBe(16);
    expect(triangleChordWidth(160, 160, 1, 16)).toBe(32);
    expect(triangleChordWidth(160, 160, 9, 16)).toBe(0);
    const wrapped = wrapTextInTriangle("가".repeat(12), 160, 16);
    const lines = wrapped.split("\n");
    expect(lines.length).toBeGreaterThan(2);
    expect(lines[0]?.length ?? 0).toBeLessThan(lines[1]?.length ?? 0);
    expect(lines[1]?.length ?? 0).toBeLessThan(lines[2]?.length ?? 0);
  });
});

describe("실제 글꼴 폭으로 흘리기", () => {
  // 한글 한 글자가 글자 크기보다 좁은 글꼴.
  const narrow = (text: string) => Array.from(text).length * 16 * 0.75;

  it("어림할 때보다 줄마다 글자가 더 들어가고 글자를 잃지 않는다", () => {
    const text = "가".repeat(30);
    const estimated = wrapTextInCircle(text, 160, 16).split("\n"), measured = wrapTextInCircle(text, 160, 16, 0, 1, 160, narrow).split("\n");
    expect(measured.join("")).toBe(text);
    expect(measured.length).toBeLessThan(estimated.length);
    measured.forEach((line, index) => expect(narrow(line)).toBeLessThanOrEqual(ellipseChordWidth(160, 160, index, 16)));
    expect(wrapTextInTriangle(text, 200, 16, 0, 1, 200, narrow).split("\n").length).toBeLessThan(wrapTextInTriangle(text, 200, 16).split("\n").length);
  });
});
