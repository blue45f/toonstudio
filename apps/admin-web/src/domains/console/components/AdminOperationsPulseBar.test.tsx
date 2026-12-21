// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "../../../shared/lib/i18n-core";

import { AdminOperationsPulseBar } from "./AdminOperationsPulseBar";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("AdminOperationsPulseBar", () => {
  it("운영 지표 분포 SVG 막대와 스펙트럼 파형·음성 브리핑 토글을 렌더링한다", () => {
    const { container } = render(
      <AdminOperationsPulseBar
        title="비즈니스 문의 처리 현황"
        alertActive
        segments={[
          { id: "done", label: "회신 완료", count: 4, tone: "good" },
          { id: "open", label: "검토 중", count: 2, tone: "warn" },
          { id: "waiting", label: "대기", count: 1, tone: "bad" },
        ]}
      />,
    );

    expect(screen.getByTestId("admin-operations-pulse-bar")).toBeTruthy();
    expect(screen.getByText("비즈니스 문의 처리 현황")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(3);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);

    const btn = screen.getByTestId("admin-operations-pulse-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 브리핑 라벨을 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <AdminOperationsPulseBar
        title="Plan catalog mix"
        segments={[{ id: "active", label: "Active", count: 3, tone: "good" }]}
      />,
    );

    expect(screen.getByText("Ops brief")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
