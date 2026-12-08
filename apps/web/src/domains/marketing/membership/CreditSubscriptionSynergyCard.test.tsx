// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { CreditSubscriptionSynergyCard } from "./CreditSubscriptionSynergyCard";
import {
  TRANSPARENT_CREDIT_ACTION_COSTS,
  calculateMonthlyCreditSynergy,
} from "./credit-subscription-synergy";

afterEach(cleanup);

function renderCard() {
  return render(
    <MemoryRouter initialEntries={["/pricing#credit-synergy"]}>
      <CreditSubscriptionSynergyCard />
    </MemoryRouter>,
  );
}

describe("CreditSubscriptionSynergyCard & 계산 로직", () => {
  it("월간 제작 작업량에 따라 정식 단건 대비 절감률과 추천 등급을 정확히 계산한다", () => {
    const starter = calculateMonthlyCreditSynergy({
      storyboardsPerMonth: 10,
      imagesPerMonth: 25,
      threeDAssetsPerMonth: 4,
    });
    expect(starter.totalMonthlyCredits).toBe(380);
    expect(starter.recommendedPlanId).toBe("free");

    const serial = calculateMonthlyCreditSynergy({
      storyboardsPerMonth: 40,
      imagesPerMonth: 120,
      threeDAssetsPerMonth: 20,
    });
    expect(serial.totalMonthlyCredits).toBe(1_760);
    expect(serial.recommendedPlanId).toBe("creator");
    const creatorRow = serial.plans.find((p) => p.planId === "creator")!;
    expect(creatorRow.savingsPercentVsTopUp).toBe(51);
    expect(creatorRow.shortfallCredits).toBe(0);

    const studio = calculateMonthlyCreditSynergy({
      storyboardsPerMonth: 240,
      imagesPerMonth: 800,
      threeDAssetsPerMonth: 250,
    });
    expect(studio.totalMonthlyCredits).toBe(13_800);
    expect(studio.recommendedPlanId).toBe("team");
    expect(studio.plans.find((p) => p.planId === "team")!.savingsPercentVsTopUp).toBe(86);
  });

  it("프리셋과 스테퍼 조작에 따라 예상 소모량·추천 플랜을 즉시 갱신하고 이월·공정성 규칙을 표시한다", () => {
    renderCard();

    const card = screen.getByTestId("credit-subscription-synergy-card");
    expect(within(card).queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByTestId("synergy-mode-badge").textContent).toContain("베타 무결제(₩0)");
    expect(screen.getByTestId("synergy-total-credits").textContent).toBe("1,760 C");
    expect(screen.getByTestId("synergy-plan-creator").getAttribute("data-recommended")).toBe("true");

    fireEvent.click(screen.getByTestId("synergy-preset-pro"));
    expect(screen.getByTestId("synergy-total-credits").textContent).toBe("4,800 C");
    expect(screen.getByTestId("synergy-plan-pro").getAttribute("data-recommended")).toBe("true");

    // 3D 메시 +5(+100 C) -> 4,900 C 유지, 한 번 더 누르면 5,000 C, 4번 더(5,200 C) 시 Team 승격
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId("synergy-stepper-threeD-plus"));
    }
    expect(screen.getByTestId("synergy-total-credits").textContent).toBe("5,100 C");
    expect(screen.getByTestId("synergy-plan-team").getAttribute("data-recommended")).toBe("true");

    expect(screen.getByTestId("synergy-rule-monthly-included-grant").textContent).toContain("다음 달 이월 없음");
    expect(screen.getByTestId("synergy-rule-purchased-topup-pack").textContent).toContain("만료 기한 없음");
    expect(screen.getByTestId("synergy-ranking-fairness-note").textContent).toContain("랭킹·검색 순위에 반영되지 않으며");
    expect(screen.getByTestId("synergy-action-costs-disclosure").textContent).toContain(
      `${TRANSPARENT_CREDIT_ACTION_COSTS.length}개 기능`,
    );

    for (const btn of within(card).getAllByRole("button")) {
      expect(btn.className).toContain("min-h-11");
    }
    for (const link of within(card).getAllByRole("link")) {
      expect(link.className).toContain("min-h-11");
    }
  });
});
