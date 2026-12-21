// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "../../shared/lib/i18n";

import { SubmissionAuditVisualBar } from "./SubmissionAuditVisualBar";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("SubmissionAuditVisualBar", () => {
  it("listitem 역할을 오염시키지 않고 점검 분포 SVG 막대와 오디오 브리핑을 렌더링한다", () => {
    const { container } = render(
      <SubmissionAuditVisualBar
        title="1R 제출 증빙 분포"
        alertActive
        segments={[
          { id: "verified", label: "최종 확인", count: 5, tone: "good" },
          { id: "pending", label: "미확인 증빙", count: 3, tone: "warn" },
          { id: "blocked", label: "차단 요인", count: 1, tone: "bad" },
        ]}
      />,
    );

    expect(screen.getByTestId("submission-audit-visual-bar")).toBeTruthy();
    expect(screen.getByText("1R 제출 증빙 분포")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(3);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);

    const btn = screen.getByTestId("submission-audit-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 영문 점검 버튼 라벨을 표시하고 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <SubmissionAuditVisualBar
        title="Audit gate mix"
        segments={[{ id: "ok", label: "Verified", count: 4, tone: "good" }]}
      />,
    );

    expect(screen.getByText("Audit brief")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
