// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CreditSubscriptionSynergyCard } from "./CreditSubscriptionSynergyCard";
import {
  TRANSPARENT_CREDIT_ACTION_COSTS,
  calculateMonthlyCreditSynergy,
} from "./credit-subscription-synergy";

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function renderCard() {
  return render(
    <MemoryRouter initialEntries={["/pricing#credit-synergy"]}>
      <CreditSubscriptionSynergyCard />
    </MemoryRouter>,
  );
}

describe("CreditSubscriptionSynergyCard & 계산 로직", () => {
  it("월간 작업량을 크레딧으로 세고 한 달 크레딧 안에 드는 가장 낮은 등급을 고른다(가격은 계산하지 않는다)", () => {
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
    expect(creatorRow.shortfallCredits).toBe(0);
    expect(creatorRow.remainingCredits).toBe(240);
    expect(serial.plans.find((p) => p.planId === "free")!.shortfallCredits).toBe(1_260);
    // 등급에는 아직 가격이 없다 — 예전 가정 월 요금·단가 비교 필드를 만들지 않는다.
    expect(Object.keys(creatorRow)).not.toContain("plannedMonthlyPriceKrw");
    expect(Object.keys(creatorRow)).not.toContain("savingsPercentVsTopUp");

    const studio = calculateMonthlyCreditSynergy({
      storyboardsPerMonth: 240,
      imagesPerMonth: 800,
      threeDAssetsPerMonth: 250,
    });
    expect(studio.totalMonthlyCredits).toBe(13_800);
    expect(studio.recommendedPlanId).toBe("team");

    // 어느 등급도 모자라면 크레딧이 가장 많은 등급을 고르고 모자란 양을 알린다.
    const overflow = calculateMonthlyCreditSynergy({
      storyboardsPerMonth: 2_000,
      imagesPerMonth: 2_000,
      threeDAssetsPerMonth: 2_000,
    });
    expect(overflow.recommendedPlanId).toBe("team");
    expect(overflow.plans.find((p) => p.planId === "team")!.fitsWithoutTopUp).toBe(false);
  });

  it("프리셋과 스테퍼 조작에 따라 예상 소모량·추천 플랜을 즉시 갱신하고 이월·공정성 규칙을 표시한다", () => {
    renderCard();

    const card = screen.getByTestId("credit-subscription-synergy-card");
    expect(within(card).queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "한 달에 크레딧이 얼마나 드는지 계산" })).toBeTruthy();
    expect(screen.getByTestId("synergy-mode-badge").textContent).toContain("크레딧은 아직 살 수 없어요");
    expect(card.textContent).not.toMatch(/BYOK|현재 구현|\d C\b|원\/월|₩/u);
    expect(screen.getByTestId("synergy-total-credits").textContent).toBe("1,760 크레딧");
    expect(screen.getByTestId("synergy-recommended-plan").textContent).toBe("Creator 등급부터 한 달 크레딧 안에 들어가요.");
    expect(screen.getByTestId("synergy-plan-creator").getAttribute("data-recommended")).toBe("true");

    fireEvent.click(screen.getByTestId("synergy-preset-pro"));
    expect(screen.getByTestId("synergy-total-credits").textContent).toBe("4,800 크레딧");
    expect(screen.getByTestId("synergy-plan-pro").getAttribute("data-recommended")).toBe("true");

    // 3D +5회(+100 크레딧)씩 세 번 -> 5,100 크레딧이면 Pro(5,000)를 넘어 Team으로 바뀐다
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId("synergy-stepper-threeD-plus"));
    }
    expect(screen.getByTestId("synergy-total-credits").textContent).toBe("5,100 크레딧");
    expect(screen.getByTestId("synergy-plan-team").getAttribute("data-recommended")).toBe("true");

    const monthlyGrant = screen.getByTestId("synergy-rule-monthly-included-grant");
    expect(monthlyGrant.textContent).toContain("베타 월 포함분은 그달이 끝나면 사라지고 이월되지 않아요");
    expect(monthlyGrant.textContent).toContain("정식 구독 포함분은 90일 이월 후 만료돼요");
    expect(screen.getByTestId("synergy-rule-purchased-topup-pack").textContent).toContain("기한 없이 계속 남아요");
    expect(screen.getByTestId("synergy-ranking-fairness-note").textContent).toContain("순위와 검색 결과에 영향을 주지 않아요");
    expect(screen.getByTestId("synergy-action-costs-disclosure").textContent).toContain(
      `${TRANSPARENT_CREDIT_ACTION_COSTS.length}가지`,
    );
    // 고정 "작업량 맞춤" 알약을 두지 않는다.
    expect(card.textContent).not.toContain("작업량 맞춤");
    // 0 크레딧 안내는 "크레딧을 쓰는 순서" 1번 한 곳에만 — 머리 설명에서 되풀이하지 않는다.
    expect(card.textContent?.match(/크레딧을 쓰지 않아요/gu) ?? []).toHaveLength(1);
    expect(screen.getByTestId("synergy-rule-local-byok-zero").textContent).toContain("크레딧을 쓰지 않아요");
    // 한 달 합계는 가운데서 끊기지 않게 한 덩어리로 둔다.
    expect(screen.getByTestId("synergy-stepper-images-monthly").className).toContain("whitespace-nowrap");

    for (const btn of within(card).getAllByRole("button")) {
      expect(btn.className).toContain("min-h-11");
    }
    for (const link of within(card).getAllByRole("link")) {
      expect(link.className).toContain("min-h-11");
    }
  });

  it("끝값에 닿아도 증감 단추가 키보드 초점을 잃지 않고 값도 넘지 않는다", () => {
    renderCard();
    const minus = screen.getByTestId("synergy-stepper-threeD-minus");
    const value = screen.getByTestId("synergy-stepper-threeD-value");
    minus.focus();
    // 주간 연재 3D 20회, 5회씩 → 네 번이면 0
    for (let i = 0; i < 4; i += 1) fireEvent.click(minus);
    expect(value.textContent).toBe("0회, 한 달 0 크레딧");
    // `disabled`를 쓰면 브라우저가 초점을 BODY로 떨어뜨린다 — aria-disabled로만 막는다.
    expect(minus.hasAttribute("disabled")).toBe(false);
    expect(minus.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(minus);
    fireEvent.click(minus);
    expect(value.textContent).toBe("0회, 한 달 0 크레딧");
    expect(document.activeElement).toBe(minus);
    // 반대쪽은 막히지 않는다.
    const plus = screen.getByTestId("synergy-stepper-threeD-plus");
    expect(plus.hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(plus);
    expect(value.textContent).toBe("5회, 한 달 100 크레딧");
    expect(minus.hasAttribute("aria-disabled")).toBe(false);
  });

  it("증감 단추는 묶음 이름과 바뀐 값을 읽어 주고, 영어 화면에서는 이름도 영어다", () => {
    renderCard();
    const minus = screen.getByTestId("synergy-stepper-storyboards-minus");
    const group = minus.closest('[role="group"]');
    expect(group?.getAttribute("aria-labelledby")).toBe("synergy-stepper-storyboards-label");
    expect(document.getElementById("synergy-stepper-storyboards-label")?.textContent).toBe("스토리보드 콘티 시안");
    const value = screen.getByTestId("synergy-stepper-storyboards-value");
    expect(value.getAttribute("aria-live")).toBe("polite");
    fireEvent.click(screen.getByTestId("synergy-stepper-storyboards-plus"));
    expect(value.textContent).toBe("50회, 한 달 500 크레딧");
    expect(minus.getAttribute("aria-label")).toBe("스토리보드 콘티 시안 10회 줄이기");
    cleanup();

    useI18n.setState({ lang: "en" });
    renderCard();
    expect(screen.getByTestId("synergy-stepper-images-plus").getAttribute("aria-label")).toBe("Increase AI reference images by 20");
    expect(screen.getByTestId("synergy-stepper-images-minus").getAttribute("aria-label")).toBe("Decrease AI reference images by 20");
    const card = screen.getByTestId("credit-subscription-synergy-card");
    expect(card.textContent).not.toMatch(/[가-힣]/u);
    for (const button of card.querySelectorAll("button")) {
      expect(button.getAttribute("aria-label") ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});
