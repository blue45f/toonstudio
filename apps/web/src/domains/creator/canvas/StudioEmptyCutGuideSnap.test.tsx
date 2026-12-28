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

describe("StudioEmptyCutGuideSnap", () => {
  it("1탭으로 클로즈업 가이드를 토글하고 더블탭으로 스냅을 고정·해제한다", () => {
    render(
      <StudioActiveBrushSummary
        brushId="pen"
        brushName="펜(매끈)"
        color="#111111"
        opacity={0.9}
        stabilizer={6}
        stabilizerMode="adaptive"
        strokeWidth={12}
      />,
    );

    const closeup = screen.getByRole("button", { name: /클로즈업 가이드/u });
    expect(closeup.getAttribute("aria-pressed")).toBe("false");
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("off");
    expect(document.querySelector("[data-studio-cut-guide-viewport-overlay]")).toBeNull();

    fireEvent.click(closeup);
    expect(closeup.getAttribute("aria-pressed")).toBe("true");
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("guide");
    expect(
      document.querySelector("[data-studio-cut-guide-viewport-overlay]")?.getAttribute(
        "data-studio-cut-guide-viewport-overlay",
      ),
    ).toBe("guide");

    // 더블탭의 detail=2 click은 상태를 끄지 않고 dblclick이 스냅으로 전환해야 한다.
    fireEvent.click(closeup, { detail: 2 });
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("guide");
    fireEvent.doubleClick(closeup);
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("snap");
    expect(
      document.querySelector("[data-studio-cut-guide-viewport-overlay]")?.getAttribute(
        "data-studio-cut-guide-viewport-overlay",
      ),
    ).toBe("snap");

    // 다시 더블탭하면 스냅만 해제되고 가이드는 유지된다.
    fireEvent.doubleClick(closeup);
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("guide");

    // 실제 브라우저의 detail=1 -> detail=2 -> dblclick 순서에서도 스냅 설정·해제가 정확히 전환된다.
    fireEvent.click(closeup, { detail: 1 });
    fireEvent.click(closeup, { detail: 2 });
    fireEvent.doubleClick(closeup);
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("snap");

    fireEvent.click(closeup, { detail: 1 });
    fireEvent.click(closeup, { detail: 2 });
    fireEvent.doubleClick(closeup);
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("guide");

    // 다시 1탭하면 가이드가 꺼진다.
    fireEvent.click(closeup);
    expect(closeup.getAttribute("data-cut-guide-state")).toBe("off");
    expect(document.querySelector("[data-studio-cut-guide-viewport-overlay]")).toBeNull();
  });

  it("투샷·배경 롱샷 전환과 고스트 미리보기 구도 연동, Shift+Enter 스냅이 동작한다", () => {
    render(
      <>
        <StudioActiveBrushSummary
          brushId="pen"
          brushName="펜(매끈)"
          color="#111111"
          opacity={0.9}
          stabilizer={6}
          stabilizerMode="adaptive"
          strokeWidth={12}
        />
        <StudioBrushSizePresetGrid activeSize={5} recentSizes={[]} onCommit={vi.fn()} />
      </>,
    );

    const twoshot = screen.getByRole("button", { name: /투샷 가이드/u });
    fireEvent.click(twoshot);
    expect(twoshot.getAttribute("data-cut-guide-state")).toBe("guide");

    const size15 = screen.getByRole("button", { name: "브러시 크기 15px" });
    fireEvent.mouseEnter(size15);
    expect(
      document.querySelector("[data-studio-live-ghost-preview]")?.getAttribute("data-cut-guide"),
    ).toBe("twoshot");

    const longshot = screen.getByRole("button", { name: /배경 롱샷 가이드/u });
    fireEvent.keyDown(longshot, { key: "Enter", shiftKey: true });
    expect(longshot.getAttribute("data-cut-guide-state")).toBe("snap");
    expect(twoshot.getAttribute("data-cut-guide-state")).toBe("off");
    expect(
      document.querySelector("[data-studio-live-ghost-preview]")?.getAttribute("data-cut-guide"),
    ).toBe("longshot");
  });

  it("영어 화면에서 3구도 가이드와 뷰포트 오버레이에 한글이 남지 않는다", () => {
    showStudioIn("en");
    const { container } = render(
      <StudioActiveBrushSummary
        brushId="pen"
        brushName="Smooth pen"
        color="#111111"
        opacity={0.9}
        stabilizer={6}
        stabilizerMode="adaptive"
        strokeWidth={12}
      />,
    );

    fireEvent.doubleClick(screen.getByRole("button", { name: /Two-shot guide/u }));
    expect(hangulOnScreen(container)).toEqual([]);
    const overlay = document.querySelector("[data-studio-cut-guide-viewport-overlay]");
    expect(overlay).not.toBeNull();
    expect(hangulOnScreen(overlay!)).toEqual([]);
  });

  it("언마운트 시 뷰포트 가이드 오버레이가 남지 않는다", () => {
    const view = render(
      <StudioActiveBrushSummary
        brushId="pen"
        brushName="펜(매끈)"
        color="#111111"
        opacity={0.9}
        stabilizer={6}
        stabilizerMode="adaptive"
        strokeWidth={12}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /클로즈업 가이드/u }));
    expect(document.querySelector("[data-studio-cut-guide-viewport-overlay]")).not.toBeNull();
    view.unmount();
    expect(document.querySelector("[data-studio-cut-guide-viewport-overlay]")).toBeNull();
  });
});
