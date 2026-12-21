// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { EventFormatChecklistVisualBar } from "./EventFormatChecklistVisualBar";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("EventFormatChecklistVisualBar", () => {
  it("행사 공지 4단계 체크포인트 SVG 노드와 음성 안내 토글을 렌더링한다", () => {
    const { container } = render(
      <EventFormatChecklistVisualBar
        formatId="online-ama"
        formatLabel="온라인 드로잉·AMA"
        fieldCount={4}
      />,
    );

    expect(screen.getByTestId("event-format-checklist-visual-bar")).toBeTruthy();
    expect(screen.getByText("온라인 드로잉·AMA · 필수 항목 4단계")).toBeTruthy();
    expect(screen.getByText("방송 채널")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 440 50'] circle")).toHaveLength(4);

    const btn = screen.getByTestId("event-format-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 체크포인트를 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <EventFormatChecklistVisualBar
        formatId="exhibition"
        formatLabel="Exhibition & Fair"
        fieldCount={4}
      />,
    );
    expect(screen.getByText("Exhibition & Fair · 4 required steps")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
