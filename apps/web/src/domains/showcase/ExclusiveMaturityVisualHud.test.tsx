// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ExclusiveMaturityVisualHud } from "./ExclusiveMaturityVisualHud";

afterEach(() => {
  cleanup();
});

describe("ExclusiveMaturityVisualHud", () => {
  it("현재 구현·전환 확장·향후 목표 3단계 SVG 바 및 성숙도 오디오 브리핑을 렌더링한다", () => {
    const { container } = render(
      <ExclusiveMaturityVisualHud
        locale="ko"
        currentCount={6}
        progressCount={2}
        targetCount={2}
        filteredCount={10}
      />,
    );

    expect(screen.getByTestId("exclusive-maturity-visual-hud")).toBeTruthy();
    expect(screen.getByText("현재 구현 비율 60% (10/10)")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 10'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("exclusive-maturity-audio-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 성숙도 비율을 표시한다", () => {
    const { container } = render(
      <ExclusiveMaturityVisualHud
        locale="en"
        currentCount={6}
        progressCount={2}
        targetCount={2}
        filteredCount={8}
      />,
    );

    expect(screen.getByText("60% live (8/10 shown)")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
