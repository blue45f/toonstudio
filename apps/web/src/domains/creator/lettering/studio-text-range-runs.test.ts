import { describe, expect, it } from "vitest";

import { planStudioTextRangeRuns } from "./studio-text-range-runs";

describe("text range runs", () => {
  it("aligns a smaller span to the alphabetic bottom of the base size", () => {
    const runs = planStudioTextRangeRuns({
      text: "가나다",
      fontSize: 32,
      fill: "#111111",
      letterSpacing: 0,
      align: "left",
      boxWidth: 200,
      ranges: [{ start: 1, end: 2, fontSize: 16 }],
    });
    expect(runs).toEqual([
      { text: "가", x: 0, y: 0, fontSize: 32, fontStyle: undefined, fill: "#111111" },
      { text: "나", x: 32, y: 16, fontSize: 16, fontStyle: undefined, fill: "#111111" },
      { text: "다", x: 48, y: 0, fontSize: 32, fontStyle: undefined, fill: "#111111" },
    ]);
  });

  it("keeps hanging spans on the same top", () => {
    const runs = planStudioTextRangeRuns({
      text: "가나",
      fontSize: 32,
      fill: "#111111",
      letterSpacing: 0,
      align: "left",
      boxWidth: 80,
      dominantBaseline: "hanging",
      ranges: [{ start: 1, end: 2, fontSize: 16, textColor: "#ff0000" }],
    });
    expect(runs?.[1]).toMatchObject({ text: "나", y: 0, fill: "#ff0000" });
  });

  it("aligns mixed sizes to the alphabetic bottom while the block baseline stays hanging", () => {
    const runs = planStudioTextRangeRuns({
      text: "가나",
      fontSize: 32,
      fill: "#111111",
      letterSpacing: 0,
      align: "left",
      boxWidth: 80,
      dominantBaseline: "hanging",
      alignmentBaseline: "alphabetic",
      ranges: [{ start: 1, end: 2, fontSize: 16 }],
    });
    expect(runs?.[1]).toMatchObject({ text: "나", y: 16 });
  });

  it("leaves an unstyled line as one block", () => {
    expect(planStudioTextRangeRuns({
      text: "가나",
      fontSize: 20,
      fill: "#111111",
      letterSpacing: 0,
      align: "left",
      boxWidth: 80,
      ranges: [{ start: 0, end: 2, fontSize: 20, textColor: "#111111" }],
    })).toBeNull();
  });
});
