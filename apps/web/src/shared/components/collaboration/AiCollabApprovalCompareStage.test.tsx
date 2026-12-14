// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AiCollabApprovalCompareStage } from "./AiCollabApprovalCompareStage";

const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("기존 AI 도구 대비 협업·승인 비교 체험관", () => {
  it("5개 비교 축을 모두 표시하고 예시 시뮬레이션 표식을 유지한다", () => {
    render(
      <MemoryRouter>
        <AiCollabApprovalCompareStage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("ai-collab-approval-compare-stage")).toBeTruthy();
    expect(screen.getByText(/30초 체험 시뮬레이션 · 예시 12화 원고/)).toBeTruthy();
    expect(screen.getByTestId("ai-collab-matrix-row-intake-provenance")).toBeTruthy();
    expect(screen.getByTestId("ai-collab-matrix-row-pin-review")).toBeTruthy();
    expect(screen.getByTestId("ai-collab-matrix-row-version-approval")).toBeTruthy();
    expect(screen.getByTestId("ai-collab-matrix-row-handoff-acceptance")).toBeTruthy();
    expect(screen.getByTestId("ai-collab-matrix-row-release-gate")).toBeTruthy();
  });

  it("4단계 진행과 기존 방식 전환이 실제 상태·차단 질문·인수 수락을 바꾼다", () => {
    render(
      <MemoryRouter>
        <AiCollabApprovalCompareStage />
      </MemoryRouter>,
    );

    const detail = screen.getByTestId("ai-collab-step-detail");
    expect(detail.textContent).toContain("보존 기록");

    fireEvent.click(screen.getByTestId("ai-collab-step-pin-review"));
    expect(detail.textContent).toContain("차단 질문 1건");

    fireEvent.click(screen.getByTestId("ai-collab-next-step"));
    expect(detail.textContent).toContain("PD 승인 완료");
    expect(detail.textContent).toContain("차단 질문 0건");

    fireEvent.click(screen.getByTestId("ai-collab-next-step"));
    expect(detail.textContent).toContain("대사 작업 담당자 인수 수락 완료");
    expect(screen.getByTestId("ai-collab-approval-compare-stage").textContent).not.toContain("식자");

    fireEvent.click(screen.getByTestId("ai-collab-mode-legacy"));
    expect(screen.getByTestId("ai-collab-mode-legacy").getAttribute("aria-pressed")).toBe("true");
    expect(detail.textContent).toContain("위험: 구버전 기반 재작업·마감 지연");
    expect(detail.textContent).not.toContain("식자");
  });

  it("compact 모드에서는 핵심 3개 축과 전체 비교표 링크를 보여주고 영문 전환을 지원한다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <AiCollabApprovalCompareStage compact compareDetailHref="/compare/studio#ai-collab-compare" />
      </MemoryRouter>,
    );

    const stage = screen.getByTestId("ai-collab-approval-compare-stage");
    expect(screen.getByTestId("ai-collab-matrix-row-intake-provenance")).toBeTruthy();
    expect(screen.queryByTestId("ai-collab-matrix-row-release-gate")).toBeNull();
    expect(screen.getByRole("link", { name: /View full tool comparison/ }).getAttribute("href")).toBe(
      "/compare/studio#ai-collab-compare",
    );
    expect(stage.textContent).not.toMatch(/[가-힣]/u);
  });
});
