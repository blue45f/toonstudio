// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InlineText } from "./ProductionVisualPlanningParts";

afterEach(() => cleanup());

describe("InlineText", () => {
  it("한글 조합 중 Enter·Escape는 확정·취소로 처리하지 않는다", () => {
    const onCommit = vi.fn();
    render(<InlineText label="컷 설명" value="원래 값" disabled={false} onCommit={onCommit} />);
    const input = screen.getByLabelText("컷 설명") as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: "새 값" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onCommit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(input.value).toBe("새 값");
  });

  it("조합이 끝난 Enter는 값을 확정한다", () => {
    const onCommit = vi.fn();
    render(<InlineText label="컷 설명" value="원래 값" disabled={false} onCommit={onCommit} />);
    const input = screen.getByLabelText("컷 설명") as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: "새 값" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledWith("새 값");
  });
});
