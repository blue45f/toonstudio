// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreatorWorkEngagementVisualBar } from "./CreatorWorkEngagementVisualBar";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("CreatorWorkEngagementVisualBar", () => {
  it("작품 컷 수·반응률·리믹스 배지와 3단 반응 막대 및 오디오 브리핑을 렌더링한다", () => {
    const { container } = render(
      <CreatorWorkEngagementVisualBar
        title="새벽의 스케치"
        pageCount={8}
        likes={18}
        bookmarks={12}
        views={120}
        remixAllowed
      />,
    );

    expect(screen.getByTestId("creator-work-engagement-visual-bar")).toBeTruthy();
    expect(screen.getByText("8컷 · 반응률 25%")).toBeTruthy();
    expect(screen.getByText("리믹스 허용")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 10'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("creator-work-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 반응 지표를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <CreatorWorkEngagementVisualBar
        title="Dawn Sketch"
        pageCount={4}
        likes={5}
        bookmarks={5}
        views={50}
        remixAllowed={false}
      />,
    );

    expect(screen.getByText("4 cuts · 20% reaction")).toBeTruthy();
    expect(screen.getByText("Original protected")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
