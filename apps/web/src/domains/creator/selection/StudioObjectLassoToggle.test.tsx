// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { getStudioObjectSelectShape, setStudioObjectSelectShape, toggleStudioObjectLasso } from "./studio-object-select-shape";
import { StudioObjectLassoToggle } from "./StudioObjectLassoToggle";

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => { cleanup(); setStudioObjectSelectShape("rect"); useI18n.setState({ lang: "ko" }); });

describe("올가미로 고르기 단추", () => {
  it("누를 때마다 사각형과 올가미를 오가고, 다른 곳에서 바꿔도 눌린 모습이 맞는다", () => {
    render(<StudioObjectLassoToggle />);
    const button = screen.getByRole("button", { name: "올가미로 고르기", pressed: false });
    fireEvent.click(button);
    expect(getStudioObjectSelectShape()).toBe("lasso");
    expect(screen.getByRole("button", { pressed: true })).toBe(button);
    fireEvent.click(button);
    expect(getStudioObjectSelectShape()).toBe("rect");
    expect(screen.getByRole("button", { pressed: false })).toBe(button);
  });

  it("영어 화면에서는 영어로 보인다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StudioObjectLassoToggle />);
    expect(screen.getByRole("button", { name: "Lasso select" })).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/[가-힣]/u);
  });
});

describe("메뉴와 검색에서 올가미로 고르기", () => {
  it("다른 도구를 쓰던 중이면 선택 도구로 바꾸며 켜고, 다시 부르면 끈다", () => {
    const selectTool = vi.fn();
    toggleStudioObjectLasso(false, selectTool);
    expect([getStudioObjectSelectShape(), selectTool.mock.calls.length]).toEqual(["lasso", 1]);
    toggleStudioObjectLasso(true, selectTool);
    expect([getStudioObjectSelectShape(), selectTool.mock.calls.length]).toEqual(["rect", 1]);
  });

  it("켜 둔 채 펜을 쓰다 부르면 끄지 않고 선택 도구로 돌아온다", () => {
    setStudioObjectSelectShape("lasso");
    const selectTool = vi.fn();
    toggleStudioObjectLasso(false, selectTool);
    expect([getStudioObjectSelectShape(), selectTool.mock.calls.length]).toEqual(["lasso", 1]);
  });
});
