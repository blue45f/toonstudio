// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { BUSINESS_PLAN_PRICING_TIERS } from "./business-plan-pricing";
import { BusinessPlanPricingSection } from "./BusinessPlanPricingSection";

const original = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: original });
});

describe("사업계획서 기준 정식 요금 병기", () => {
  it("제출 사업계획서 티어 수치를 그대로 쓴다", () => {
    expect(BUSINESS_PLAN_PRICING_TIERS).toEqual([
      { id: "personal", monthlyKrw: 9_900, seats: 1, storageGb: 20 },
      { id: "team-5", monthlyKrw: 29_000, seats: 5, storageGb: 80 },
      { id: "team-15", monthlyKrw: 79_000, seats: 15, storageGb: 250 },
      { id: "studio", monthlyKrw: 990_000, seats: null, storageGb: null },
    ]);
  });

  it("베타 무료와 과금 시작 시점, 부가세 별도를 함께 적고 결제 버튼은 두지 않는다", () => {
    render(<BusinessPlanPricingSection />);

    expect(screen.getByText(/9,900원\/월/u)).toBeTruthy();
    expect(screen.getByText(/29,000원\/월/u)).toBeTruthy();
    expect(screen.getByText(/79,000원\/월/u)).toBeTruthy();
    expect(screen.getByText(/990,000원\/월/u)).toBeTruthy();
    expect(screen.getByText(/2027년 6월부터/u)).toBeTruthy();
    expect(screen.getByText(/부가세 별도/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /결제|구매|구독하기/u })).toBeNull();
  });
});
