// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { NewsletterComposePage } from "./NewsletterComposePage";
import { useNewsletterStore } from "./newsletter-store";

const authState = vi.hoisted(() => ({ actorId: "author-metrics" as string | null }));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => authState.actorId,
}));

const initialI18n = useI18n.getState();

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useNewsletterStore.getState().resetForTests();
  authState.actorId = "author-metrics";
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("NewsletterComposePage 실시간 예상 읽기 시간 및 발송 준비 점검 바", () => {
  it("필명·제목·본문 입력에 따라 글자 수·단락 수·예상 읽기 시간과 발송 준비율(0/3 -> 3/3)을 갱신한다", () => {
    render(
      <MemoryRouter>
        <NewsletterComposePage />
      </MemoryRouter>,
    );

    const metricsBar = screen.getByTestId("newsletter-compose-metrics-bar");
    expect(metricsBar.textContent).toContain("예상 읽기 0분");
    expect(screen.getByTestId("newsletter-readiness-summary").textContent).toContain("발송 준비 0/3");

    fireEvent.change(screen.getByLabelText("필명"), { target: { value: "은하작가" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByTestId("newsletter-readiness-summary").textContent).toContain("발송 준비 1/3");

    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "25화 비하인드 노트" } });
    expect(screen.getByTestId("newsletter-readiness-summary").textContent).toContain("발송 준비 2/3");

    const twoParagraphBody = `${"가".repeat(320)}\n\n${"나".repeat(260)}`;
    fireEvent.change(screen.getByLabelText("본문"), { target: { value: twoParagraphBody } });

    expect(screen.getByTestId("newsletter-readiness-summary").textContent).toContain("발송 준비 3/3");
    expect(metricsBar.textContent).toContain("예상 읽기 약 2분");
    expect(metricsBar.textContent).toContain("2개 단락");

    const previewBtn = screen.getByTestId("newsletter-quick-preview-btn");
    expect(previewBtn.className).toContain("min-h-11");
    fireEvent.click(previewBtn);
    expect(screen.getByRole("heading", { name: "메일 미리보기" })).toBeTruthy();
    expect(screen.getByText("25화 비하인드 노트")).toBeTruthy();
  });

  it("영어 로케일(en)에서 점검 바에 한글이 노출되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    useNewsletterStore.getState().setPenName("StarWriter", "author-metrics");
    render(
      <MemoryRouter>
        <NewsletterComposePage />
      </MemoryRouter>,
    );

    const metricsBar = screen.getByTestId("newsletter-compose-metrics-bar");
    expect(metricsBar.textContent).not.toMatch(/[가-힣]/u);
    expect(metricsBar.textContent).toContain("Ready 1/3");
  });
});
