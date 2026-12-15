// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StudioTonePanel } from "./StudioTonePanel";

describe("StudioTonePanel", () => {
  it("renders monochrome screentone presets and one-click comic expression stamps and calls onPick", () => {
    const onPick = vi.fn();
    render(<StudioTonePanel onPick={onPick} />);

    const monoSection = screen.getByTestId("comic-monochrome-tone-section");
    fireEvent.click(within(monoSection).getByRole("button", { name: /인쇄 60선 흑백 망점 변환/u }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0]![0]).toContain("<pattern");
    expect(onPick.mock.calls[0]![1]).toBe("인쇄 60선 흑백 망점 변환");

    const stampSection = screen.getByTestId("comic-expression-stamps-section");
    fireEvent.click(within(stampSection).getByRole("button", { name: "당황 땀방울" }));
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onPick.mock.calls[1]![0]).toContain("<svg");
    expect(onPick.mock.calls[1]![1]).toBe("당황 땀방울");
  });

  it("filters monochrome presets and comic expression stamps by query", () => {
    render(<StudioTonePanel onPick={vi.fn()} query="집중선" />);

    expect(screen.queryByTestId("comic-monochrome-tone-section")).toBeNull();
    const stampSection = screen.getByTestId("comic-expression-stamps-section");
    expect(within(stampSection).getAllByRole("button")).toHaveLength(1);
    expect(within(stampSection).getByRole("button", { name: "원클릭 집중선 세트" })).toBeTruthy();
  });
});
