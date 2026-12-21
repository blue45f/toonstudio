// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RecruitingFunnelVisualHud } from "./RecruitingFunnelVisualHud";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("RecruitingFunnelVisualHud", () => {
  it("지원·협의 중·합류·마감 4단계 SVG 퍼널 노드와 오디오 브리핑 버튼을 렌더링한다", () => {
    const cards = [
      { id: "a-1", status: "submitted" as const },
      { id: "a-2", status: "submitted" as const },
      { id: "a-3", status: "shortlisted" as const },
      { id: "a-4", status: "selected" as const },
      { id: "a-5", status: "declined" as const },
    ];

    const { container } = render(<RecruitingFunnelVisualHud cards={cards} />);
    expect(screen.getByTestId("recruiting-funnel-visual-hud")).toBeTruthy();
    expect(screen.getByText("총 지원 5")).toBeTruthy();
    expect(screen.getByText("합류 1")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 464 58'] circle")).toHaveLength(4);

    const btn = screen.getByTestId("recruiting-funnel-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 퍼널 단계를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <RecruitingFunnelVisualHud cards={[{ id: "a-1", status: "selected" }]} />,
    );
    expect(screen.getByText("1 applications")).toBeTruthy();
    expect(screen.getByText("1 joined")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
