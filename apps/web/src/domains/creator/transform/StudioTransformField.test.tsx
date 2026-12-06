// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioTransformField } from "../StudioTransformField";
import { resetStudioTransformLengthUnitForTests } from "./studio-transform-length-unit";

afterEach(() => {
  resetStudioTransformLengthUnitForTests();
  cleanup();
});

describe("StudioTransformField length unit", () => {
  it("switches the shown number to a percent of the page width", () => {
    const onCommit = vi.fn();
    render(
      <StudioTransformField
        label="너비 W"
        controlId="selection.width"
        priority="advanced"
        value={400}
        lengthReference={800}
        suffix="px"
        onCommit={onCommit}
      />,
    );
    fireEvent.contextMenu(screen.getByRole("spinbutton", { name: "너비 W" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "페이지 너비 %" }));
    expect((screen.getByRole("spinbutton", { name: "너비 W" }) as HTMLInputElement).value).toBe("50");
    fireEvent.change(screen.getByRole("spinbutton", { name: "너비 W" }), { target: { value: "25" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "너비 W" }));
    expect(onCommit).toHaveBeenCalledWith(200);
  });
});
