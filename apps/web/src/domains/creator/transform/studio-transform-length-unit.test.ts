import { describe, expect, it } from "vitest";

import {
  resetStudioTransformLengthUnitForTests,
  setStudioTransformLengthUnit,
  studioTransformLengthFromDisplay,
  studioTransformLengthToDisplay,
} from "./studio-transform-length-unit";

describe("transform length unit", () => {
  it("turns page-width percent into pixels and back", () => {
    expect(studioTransformLengthToDisplay(400, "percent", 800)).toBe(50);
    expect(studioTransformLengthFromDisplay(50, "percent", 800)).toBe(400);
    expect(studioTransformLengthToDisplay(400, "px", 800)).toBe(400);
    setStudioTransformLengthUnit("percent");
    resetStudioTransformLengthUnitForTests();
  });
});
