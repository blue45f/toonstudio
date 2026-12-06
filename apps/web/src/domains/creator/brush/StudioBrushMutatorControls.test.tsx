// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBrushMutatorControls } from "./StudioBrushMutatorControls";
import { resetStudioBrushMutationRangesForTests, setStudioBrushMutationRanges } from "./studio-brush-mutator";

afterEach(() => {
  resetStudioBrushMutationRangesForTests();
  cleanup();
});

describe("StudioBrushMutatorControls", () => {
  it("applies one shake to size, tilt, and color", () => {
    setStudioBrushMutationRanges({ sizeRatio: 0.5, rotationDeg: 20, hueDeg: 12 });
    const random = vi.spyOn(Math, "random").mockReturnValue(1);
    const onStrokeWidth = vi.fn();
    const onTipAngle = vi.fn();
    const onColor = vi.fn();
    render(
      <StudioBrushMutatorControls
        strokeWidth={10}
        tipAngle={170}
        color="#ff0000"
        onStrokeWidth={onStrokeWidth}
        onTipAngle={onTipAngle}
        onColor={onColor}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "붓 흔들기" }));
    expect(onStrokeWidth).toHaveBeenCalledWith(15);
    expect(onTipAngle).toHaveBeenCalledWith(-170);
    expect(onColor).toHaveBeenCalledWith(expect.not.stringMatching(/^#ff0000$/u));
    random.mockRestore();
  });
});
