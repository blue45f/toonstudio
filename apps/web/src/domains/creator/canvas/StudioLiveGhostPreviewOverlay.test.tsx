// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioActiveBrushSummary } from "../StudioActiveBrushSummary";
import { StudioBrushSizePresetGrid } from "../StudioBrushSizePresetGrid";

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("StudioLiveGhostPreviewOverlay 연동", () => {
  it("크기 프리셋 호버·포커스 시 원고지 비율 고스트 미리보기를 띄우고 떠나면 닫는다", () => {
    const onCommit = vi.fn();
    render(
      <StudioBrushSizePresetGrid
        activeSize={5}
        recentSizes={[]}
        onCommit={onCommit}
        color="#223344"
        opacity={0.8}
      />,
    );

    expect(document.querySelector("[data-studio-live-ghost-preview]")).toBeNull();

    const size15 = screen.getByRole("button", { name: "브러시 크기 15px" });
    fireEvent.mouseEnter(size15);
    const overlay = document.querySelector("[data-studio-live-ghost-preview]");
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute("data-preview-width")).toBe("15");
    expect(overlay?.className).toContain("pointer-events-none");
    expect(overlay?.className).toContain("motion-reduce:transition-none");
    expect(overlay?.className).not.toContain("backdrop-blur");
    expect(overlay?.textContent).toContain("5 → 15px");
    expect(overlay?.textContent).toContain("720px 비율");
    expect(overlay?.querySelector("[data-ghost-bubble-stroke]")).not.toBeNull();
    expect(overlay?.querySelector("[data-ghost-stroke-width]")?.getAttribute("data-ghost-stroke-width")).toBe("5.00");

    fireEvent.mouseLeave(size15);
    expect(document.querySelector("[data-studio-live-ghost-preview]")).toBeNull();

    fireEvent.focus(size15);
    expect(document.querySelector("[data-studio-live-ghost-preview]")?.getAttribute("data-preview-width")).toBe("15");
    fireEvent.keyDown(size15, { key: "Escape" });
    expect(document.querySelector("[data-studio-live-ghost-preview]")).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("브러시 요약 카드 호버 시 현재 브러시 고스트를 보여주고 클릭 시 닫는다", () => {
    render(
      <StudioActiveBrushSummary
        brushId="pen"
        brushName="펜(매끈)"
        color="#111111"
        opacity={0.9}
        stabilizer={6}
        stabilizerMode="adaptive"
        strokeWidth={24}
      />,
    );

    const summary = document.querySelector("[data-studio-active-brush-summary]");
    const row = summary?.firstElementChild as HTMLElement;
    fireEvent.mouseEnter(row);
    const overlay = document.querySelector("[data-studio-live-ghost-preview]");
    expect(overlay?.getAttribute("data-preview-width")).toBe("24");
    expect(overlay?.textContent).toContain("펜(매끈)");
    expect(overlay?.querySelector("[data-ghost-stroke-width]")?.getAttribute("data-ghost-stroke-width")).toBe("8.00");

    fireEvent.click(row);
    expect(document.querySelector("[data-studio-live-ghost-preview]")).toBeNull();
  });

  it("영어 화면에서 고스트 미리보기에 한글이 남지 않는다", () => {
    showStudioIn("en");
    render(
      <StudioBrushSizePresetGrid
        activeSize={5}
        recentSizes={[]}
        onCommit={vi.fn()}
      />,
    );

    fireEvent.mouseEnter(screen.getByRole("button", { name: "Brush size 50px" }));
    const overlay = document.querySelector("[data-studio-live-ghost-preview]");
    expect(overlay).not.toBeNull();
    expect(hangulOnScreen(overlay!)).toEqual([]);
  });
});
