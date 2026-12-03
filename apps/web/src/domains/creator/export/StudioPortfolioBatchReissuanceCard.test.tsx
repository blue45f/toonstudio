// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BUILTIN_STUDIO_WORKFLOW_PACKS } from "../assistant/studio-workflow-pack";

import { StudioPortfolioBatchReissuanceCard } from "./StudioPortfolioBatchReissuanceCard";

import { useI18n } from "@/shared/lib/i18n-core";

const initialLanguage = useI18n.getState().lang;

function renderCard() {
  return render(
    <StudioPortfolioBatchReissuanceCard
      seriesTitle="황녀의 검"
      pack={BUILTIN_STUDIO_WORKFLOW_PACKS[0]}
    />,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("StudioPortfolioBatchReissuanceCard", () => {
  it("샘플 회차로 철회 영향을 찾고 일괄 재발급을 시뮬레이션하며, 실제 인증이 아니라고 밝힌다", () => {
    renderCard();

    const card = screen.getByTestId("studio-portfolio-batch-reissuance-card");
    expect(card.getAttribute("aria-label")).toBe("예시 데이터로 본 포트폴리오 일괄 재발급");
    expect(screen.getByTestId("portfolio-batch-sample-note").textContent).toContain(
      "실제 작품의 인증을 철회하거나 재발급하지 않아요",
    );
    expect(screen.getByTestId("portfolio-batch-status-badge").textContent).toBe(
      "철회 감지 2/3화 · 유지 1화 · 실제 인증이 아니에요",
    );

    const run = screen.getByTestId("portfolio-batch-reissue-btn");
    expect(run.textContent).toBe("영향 회차 일괄 재발급 시뮬레이션");
    fireEvent.click(run);
    expect(screen.getByTestId("portfolio-batch-status-badge").textContent).toBe(
      "재발급 시뮬레이션 완료 2/3화 · 실제 인증이 아니에요",
    );
    expect(run.textContent).toBe("일괄 재발급 시뮬레이션 완료");
    expect(card.textContent).not.toContain("일괄 복구 완료");
    expect(card.textContent).toContain("예시 배치 해시 · ");
  });

  it("영어로 바꾸면 예시·시뮬레이션 문구를 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    renderCard();

    const card = screen.getByTestId("studio-portfolio-batch-reissuance-card");
    expect(card.getAttribute("aria-label")).toBe("Portfolio batch reissue from sample data");
    expect(screen.getByTestId("portfolio-batch-status-badge").textContent).toBe(
      "2/3 episodes revoked · 1 kept · Not a real certification",
    );
    fireEvent.click(screen.getByRole("button", { name: "Simulate a batch reissue of affected episodes" }));
    expect(screen.getByTestId("portfolio-batch-status-badge").textContent).toBe(
      "Reissue simulation done for 2/3 episodes · Not a real certification",
    );
    expect(card.textContent).not.toMatch(/[가-힣]/u);
  });
});
