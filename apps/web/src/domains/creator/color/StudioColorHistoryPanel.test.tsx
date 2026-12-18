// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioColorHistoryPanel } from "./StudioColorHistoryPanel";
import { readStudioColorHistoryScope, resetStudioColorHistoryScopeForTests } from "./studio-color-history-scope";

describe("StudioColorHistoryPanel", () => {
  afterEach(() => {
    resetStudioColorHistoryScopeForTests();
    cleanup();
  });

  it("switches color history between this work and every work", () => {
    render(
      <StudioColorHistoryPanel
        activeColor="#fcd5b5"
        onSelectColor={vi.fn()}
      />,
    );
    const scopeButton = screen.getByRole("button", { name: "색 기록을 이 작품에만 남기기" });
    expect(scopeButton.textContent).toBe("모든 작품");
    fireEvent.click(scopeButton);
    expect(readStudioColorHistoryScope()).toBe("document");
    expect(scopeButton.textContent).toBe("이 작품");
  });

  it("renders the history heading, scope, and enabled history controls", () => {
    render(
      <StudioColorHistoryPanel
        activeColor="#fcd5b5"
        onSelectColor={vi.fn()}
      />,
    );

    expect(screen.getByText("사용한 색 기록")).toBeDefined();
    expect(screen.getByRole("button", { name: "색 기록을 이 작품에만 남기기" })).toBeDefined();
    expect(screen.getByRole("button", { name: "등록" })).toBeDefined();
    expect(screen.getByRole("button", { name: /^모든 작품 색 기록 \d+색 전체 지우기$/ })).toBeDefined();
  });

  it("calls onSelectColor when clicking a color swatch", () => {
    const onSelectColor = vi.fn();
    render(
      <StudioColorHistoryPanel
        activeColor="#fcd5b5"
        onSelectColor={onSelectColor}
        initialHistory={["#ff0000", "#00ff00"]}
      />,
    );

    const redButton = screen.getByRole("button", { name: "#ff0000 색상 선택" });
    fireEvent.click(redButton);
    expect(onSelectColor).toHaveBeenCalledWith("#ff0000");
  });

  it("adds current active color when '등록' is clicked", () => {
    render(
      <StudioColorHistoryPanel
        activeColor="#123456"
        onSelectColor={vi.fn()}
        initialHistory={["#ffffff"]}
      />,
    );

    const registerBtn = screen.getByRole("button", { name: "등록" });
    fireEvent.click(registerBtn);

    expect(screen.getByRole("button", { name: "#123456 색상 선택" })).toBeDefined();
  });

  it("preserves history until the clear is confirmed", () => {
    render(
      <StudioColorHistoryPanel
        activeColor="#123456"
        onSelectColor={vi.fn()}
        initialHistory={["#ffffff"]}
      />,
    );

    const clearBtn = screen.getByRole("button", { name: /^모든 작품 색 기록 \d+색 전체 지우기$/ });
    fireEvent.click(clearBtn);
    expect(screen.getByRole("button", { name: "#ffffff 색상 선택" })).toBeDefined();
    expect(screen.getByRole("status").textContent).toContain("모든 작품 색 기록 1색");
    fireEvent.click(screen.getByRole("button", { name: "모든 작품 색 기록 1색 지우기 확정" }));

    expect(screen.getByText("기록된 색상이 없어요.")).toBeDefined();
  });
});
