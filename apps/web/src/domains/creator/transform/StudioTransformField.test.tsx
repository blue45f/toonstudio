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
    const unitButton = screen.getByRole("button", { name: "길이 단위" });
    expect(unitButton.getAttribute("aria-expanded")).toBe("false");
    expect(unitButton.getAttribute("data-inspector-control-id")).toBe("selection.width.unit");
    expect(unitButton.getAttribute("data-inspector-priority")).toBe("contextual");
    fireEvent.click(unitButton);
    expect(unitButton.getAttribute("aria-expanded")).toBe("true");
    const percentItem = screen.getByRole("menuitem", { name: "페이지 너비 %" });
    expect(percentItem.getAttribute("data-inspector-priority")).toBe("contextual");
    fireEvent.click(percentItem);
    expect(unitButton.getAttribute("aria-expanded")).toBe("false");
    expect((screen.getByRole("spinbutton", { name: "너비 W" }) as HTMLInputElement).value).toBe("50");
    fireEvent.change(screen.getByRole("spinbutton", { name: "너비 W" }), { target: { value: "25" } });
    fireEvent.blur(screen.getByRole("spinbutton", { name: "너비 W" }));
    expect(onCommit).toHaveBeenCalledWith(200);
    fireEvent.contextMenu(screen.getByRole("spinbutton", { name: "너비 W" }));
    expect(unitButton.getAttribute("aria-expanded")).toBe("true");
  });
});
