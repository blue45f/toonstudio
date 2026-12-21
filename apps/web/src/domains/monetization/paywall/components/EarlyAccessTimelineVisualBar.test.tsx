// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { EarlyAccessTimelineVisualBar } from "./EarlyAccessTimelineVisualBar";

const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("EarlyAccessTimelineVisualBar", () => {
  it("무료 컷 수와 선공개 일수에 반응하는 타임라인 SVG와 구분선 신호음을 제공한다", () => {
    render(<EarlyAccessTimelineVisualBar daysRaw="21" previewCutsRaw="4" />);

    const bar = screen.getByTestId("early-access-timeline-visual-bar");
    expect(bar.textContent).toContain("1~4컷 무료");
    expect(bar.textContent).toContain("21일 후");
    expect(bar.querySelector("svg")).not.toBeNull();

    const btn = screen.getByTestId("eap-cut-gate-chime-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("영어(en) 로케일에서 한글 없이 렌더링된다", () => {
    useI18n.setState({ lang: "en" });
    render(<EarlyAccessTimelineVisualBar daysRaw="14" previewCutsRaw="3" />);

    const bar = screen.getByTestId("early-access-timeline-visual-bar");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    expect(bar.textContent).toContain("Cuts 1–3 free");
  });
});
