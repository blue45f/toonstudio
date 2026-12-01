// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCommandSearchDialog } from "../StudioCommandSearchDialog";

afterEach(cleanup);

describe("통합 검색의 키보드 범위 선택", () => {
  it("선택된 범위만 Tab 순서에 두고 방향키로 범위와 초점을 함께 옮긴다", () => {
    const onClose = vi.fn();
    render(<StudioCommandSearchDialog open initialScope="inspector" onClose={onClose} />);
    const group = within(screen.getByRole("radiogroup", { name: "검색 범위" }));
    const all = group.getByRole("radio", { name: "전체" });
    const panel = group.getByRole("radio", { name: "현재 패널" });
    const command = group.getByRole("radio", { name: "명령" });
    const help = group.getByRole("radio", { name: "도움말" });
    const tabStops = () => group.getAllByRole("radio").filter((radio) => radio.tabIndex === 0);

    expect(tabStops()).toEqual([panel]);
    panel.focus();
    expect(fireEvent.keyDown(panel, { key: "ArrowRight" })).toBe(false);
    expect(command.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(command);
    expect(tabStops()).toEqual([command]);

    fireEvent.keyDown(command, { key: "ArrowDown" });
    expect(document.activeElement).toBe(help);
    fireEvent.keyDown(help, { key: "ArrowRight" });
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(all, { key: "ArrowUp" });
    expect(document.activeElement).toBe(help);
    fireEvent.keyDown(help, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(command);
    expect(tabStops()).toEqual([command]);
    fireEvent.keyDown(command, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("검색창의 방향키는 범위를 건드리지 않고 결과만 움직인다", () => {
    render(<StudioCommandSearchDialog open initialQuery="브러시" onClose={vi.fn()} />);
    const input = screen.getByRole("combobox");
    const initialId = input.getAttribute("aria-activedescendant");
    expect(initialId).toBeTruthy();
    expect(screen.getAllByRole("option").length).toBeGreaterThan(1);

    input.focus();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).not.toBe(initialId);
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole("radio", { name: "전체" }).getAttribute("aria-checked")).toBe("true");
  });
});
