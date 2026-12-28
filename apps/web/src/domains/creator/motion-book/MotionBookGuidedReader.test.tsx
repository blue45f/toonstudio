// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MotionBookGuidedReader } from "./MotionBookGuidedReader";

const PANELS = [
  { id: "p-left", x: 20, y: 20, width: 320, height: 300, altSummaryKo: "왼쪽 컷" },
  { id: "p-right", x: 380, y: 20, width: 320, height: 300, altSummaryKo: "오른쪽 컷" },
  { id: "p-bottom", x: 20, y: 360, width: 680, height: 500, altSummaryKo: "하단 컷" },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MotionBookGuidedReader", () => {
  it("좌철(LTR)·우철(RTL) 순서 전환과 이전·다음 컷 이동, 전체 쪽 보기가 동작한다", () => {
    render(
      <MotionBookGuidedReader
        imageUrl="data:image/png;base64,YQ=="
        viewportWidthPx={720}
        viewportHeightPx={900}
        panels={PANELS}
        progressionDirection="ltr"
      />,
    );

    const camera = screen.getByTestId("guided-reader-camera");
    expect(camera.getAttribute("data-active-panel")).toBe("p-left");
    expect(screen.getByText("1 / 3 · 좌철")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "다음 컷" }));
    expect(camera.getAttribute("data-active-panel")).toBe("p-right");
    expect(screen.getByText("2 / 3 · 좌철")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /읽기 방향 전환/ }));
    expect(camera.getAttribute("data-direction")).toBe("rtl");
    expect(camera.getAttribute("data-active-panel")).toBe("p-right");
    expect(screen.getByText("1 / 3 · 우철")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "전체 쪽 보기" }));
    expect(camera.getAttribute("data-active-panel")).toBe("full-page");
    expect(camera.style.transform).toContain("scale(1)");
  });

  it("키보드(←/→/Space/Esc) 및 터치 스와이프로 컷을 이동하고 닫는다", () => {
    const onClose = vi.fn();
    render(
      <MotionBookGuidedReader
        imageUrl="data:image/png;base64,YQ=="
        viewportWidthPx={720}
        viewportHeightPx={900}
        panels={PANELS}
        onClose={onClose}
      />,
    );

    const camera = screen.getByTestId("guided-reader-camera");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(camera.getAttribute("data-active-panel")).toBe("p-right");

    fireEvent.keyDown(window, { key: " " });
    expect(camera.getAttribute("data-active-panel")).toBe("p-bottom");

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(camera.getAttribute("data-active-panel")).toBe("p-right");

    // 왼쪽으로 스와이프(deltaX = -80) → LTR 다음 컷
    const stage = camera.parentElement!.parentElement!;
    fireEvent.touchStart(stage, { changedTouches: [{ clientX: 200 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 120 }] });
    expect(camera.getAttribute("data-active-panel")).toBe("p-bottom");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("prefers-reduced-motion 환경에서는 전환 애니메이션 없이 즉시 점프한다", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    render(
      <MotionBookGuidedReader
        imageUrl="data:image/png;base64,YQ=="
        viewportWidthPx={720}
        viewportHeightPx={900}
        panels={PANELS}
      />,
    );

    const camera = screen.getByTestId("guided-reader-camera");
    expect(camera.getAttribute("data-reduced-motion")).toBe("true");
    expect(camera.style.transitionDuration).toBe("0ms");
    expect(camera.style.transitionProperty).toBe("none");
    vi.unstubAllGlobals();
  });

  it("2.5D 미리보기 버튼이 현재 컷 ID를 전달한다", () => {
    const onOpenParallax = vi.fn();
    render(
      <MotionBookGuidedReader
        imageUrl="data:image/png;base64,YQ=="
        viewportWidthPx={720}
        viewportHeightPx={900}
        panels={PANELS}
        onOpenParallax={onOpenParallax}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "2.5D 미리보기" }));
    expect(onOpenParallax).toHaveBeenCalledWith("p-left");
  });
});
