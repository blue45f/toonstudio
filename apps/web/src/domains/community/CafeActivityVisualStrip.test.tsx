// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CafeActivityVisualStrip } from "./CafeActivityVisualStrip";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("CafeActivityVisualStrip", () => {
  it("카페 인당 활동 밀도·작성 가능 배지·3단 SVG 막대 및 오디오 브리핑을 표시한다", () => {
    const { container } = render(
      <CafeActivityVisualStrip
        cafeName="판타지 창작 연구소"
        memberCount={10}
        postCount={25}
        ruleCount={3}
        canPost
      />,
    );

    expect(screen.getByTestId("cafe-activity-visual-strip")).toBeTruthy();
    expect(screen.getByText("활동 밀도 2.5글/인")).toBeTruthy();
    expect(screen.getByText("작성 열림")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 10'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("cafe-activity-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 활동 밀도와 권한 배지를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <CafeActivityVisualStrip
        cafeName="Fantasy Lab"
        memberCount={5}
        postCount={10}
        ruleCount={2}
        canPost={false}
      />,
    );

    expect(screen.getByText("2.0 posts/member")).toBeTruthy();
    expect(screen.getByText("Join to post")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
