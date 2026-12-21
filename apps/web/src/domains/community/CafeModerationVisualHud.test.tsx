// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CafeModerationVisualHud } from "./CafeModerationVisualHud";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("CafeModerationVisualHud", () => {
  it("운영진·일반 회원·가입 대기·초대·차단 5단 분포 막대와 운영 오디오 브리핑을 표시한다", () => {
    const { container } = render(
      <CafeModerationVisualHud
        staffCount={2}
        regularMemberCount={18}
        pendingRequestCount={3}
        activeInviteCount={2}
        banCount={1}
      />,
    );

    expect(screen.getByTestId("cafe-moderation-visual-hud")).toBeTruthy();
    expect(screen.getByText("회원 20명 · 대기 요청 3건")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(5);

    const btn = screen.getByTestId("cafe-moderation-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 운영 현황을 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <CafeModerationVisualHud
        staffCount={1}
        regularMemberCount={9}
        pendingRequestCount={0}
        activeInviteCount={1}
        banCount={0}
      />,
    );

    expect(screen.getByText("10 members · 0 pending")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
