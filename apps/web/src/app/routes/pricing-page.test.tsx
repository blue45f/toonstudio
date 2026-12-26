// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";

import { PricingPage } from "./pricing-page";

// 하위 카드(크레딧 계산기 등)의 모션 분기를 고정한다.
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return { ...actual, useReducedMotion: () => true };
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function renderPricing() {
  render(
    <MemoryRouter initialEntries={["/pricing"]}>
      <PricingPage />
    </MemoryRouter>,
  );
}

describe("pricing page", () => {
  it("첫 화면은 지금 무료(베타)와 결제가 아직 없다는 사실, 그릇 넷으로 시작한다", () => {
    renderPricing();
    expect(screen.getByRole("heading", { level: 1, name: "요금제" })).toBeTruthy();
    expect(screen.getByText("지금 무료", { exact: false })).toBeTruthy();
    expect(screen.getByTestId("pricing-payments-closed").textContent).toContain("결제는 아직 열리지 않았어요");
    const vessels = within(screen.getByTestId("pricing-vessels")).getAllByRole("listitem");
    expect(vessels.map((vessel) => vessel.getAttribute("data-plan-id"))).toEqual(["free", "creator", "pro", "team"]);
    expect(screen.getByRole("link", { name: "Free로 시작" }).getAttribute("href")).toBe("/create");
  });

  it("그릇의 물 높이는 실제 저장공간 비율 그대로이고 눈금을 늘이는 말은 없다", () => {
    renderPricing();
    const fill = (id: string) => document.querySelector(`[data-plan-id="${id}"]`)?.getAttribute("data-fill");
    expect(fill("free")).toBe("0.010");
    expect(fill("creator")).toBe("0.100");
    expect(fill("pro")).toBe("0.500");
    expect(fill("team")).toBe("1.000");
    const vessels = screen.getByTestId("pricing-vessels");
    for (const label of ["10GB", "100GB", "500GB", "1,000GB"]) expect(within(vessels).getByText(label)).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/로그|log scale/iu);
  });

  it("그릇마다 지금 가격을 적고 결제 단추는 없다", () => {
    renderPricing();
    const vessel = (id: string) => document.querySelector(`[data-plan-id="${id}"]`) as HTMLElement;
    expect(within(vessel("free")).getByText("무료")).toBeTruthy();
    for (const id of ["creator", "pro", "team"]) expect(within(vessel(id)).getByText("요금 미정")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /결제|구매하기/u })).toBeNull();
  });

  it("정식 요금은 접힌 비교 묶음에 따로 적고 과금 시작 시점을 밝힌다", () => {
    renderPricing();
    const compare = document.querySelector("details#compare") as HTMLDetailsElement;
    expect(compare.open).toBe(false);
    // 베타 등급 이름표 곁의 연결이 접힌 묶음을 펴고 정식 요금으로 데려간다.
    const regular = screen.getByRole("link", { name: "정식 요금 보기" });
    expect(compare.querySelector(regular.getAttribute("href") ?? "")).not.toBeNull();
    fireEvent.click(regular);
    expect(compare.open).toBe(true);
    expect(within(compare).getByRole("heading", { name: "정식 요금 (2027년 6월 예정)" })).toBeTruthy();
    const text = compare.textContent ?? "";
    for (const price of ["9,900원/월", "29,000원/월", "79,000원/월", "990,000원/월"]) expect(text).toContain(price);
    expect(text).toContain("요금제가 아니에요");
    expect(document.body.textContent ?? "").toContain("2027년 6월부터");
    expect(document.body.textContent ?? "").not.toContain("절감");
  });

  it("비교 표에서 네 등급의 실제 한도를 보이고 표는 자기 이름을 가진다", () => {
    renderPricing();
    const table = screen.getByRole("table", { name: "베타 혜택 등급 비교" });
    for (const plan of ["Free", "Creator", "Pro", "Team"]) {
      expect(within(table).getByRole("columnheader", { name: plan })).toBeTruthy();
    }
    for (const value of ["10GB", "500", "3", "1,000GB", "50,000", "20,000"]) {
      expect(within(table).getByText(value)).toBeTruthy();
    }
    const region = screen.getByRole("region", { name: "등급 비교 표" });
    expect(region.getAttribute("tabindex")).toBe("0");
  });

  it("접힌 묶음은 다섯이고 이름표만 보인다", () => {
    renderPricing();
    const folds = [...document.querySelectorAll(".pricing-folds > details")];
    expect(folds.map((fold) => fold.id)).toEqual(["compare", "plans", "credit-synergy-section", "trust", "faq"]);
    for (const fold of folds) expect((fold as HTMLDetailsElement).open).toBe(false);
  });

  it("신뢰·회차 비용 칸을 열면 회차 단가 구획과 컷 수 고르기가 보인다", () => {
    renderPricing();
    const fold = document.getElementById("trust") as HTMLDetailsElement;
    const summary = fold.querySelector("summary") as HTMLElement;
    expect(summary.textContent).toContain("신뢰·회차 비용");
    expect(summary.textContent).toContain("컷 수별 회차 예상 비용");
    expect(screen.getByTestId("pricing-byok-zero-note").textContent).toContain("0C");
    fireEvent.click(summary);
    expect(fold.open).toBe(true);
    const cost = within(fold).getByRole("region", { name: "회차 단가 모델" });
    expect(within(cost).getByRole("group", { name: "컷 수 고르기" })).toBeTruthy();
  });

  it("keeps the English page free of Korean", () => {
    useI18n.setState({ lang: "en" });
    renderPricing();
    expect(screen.getByRole("heading", { level: 1, name: "Pricing" })).toBeTruthy();
    expect(screen.getByText("Free now", { exact: false })).toBeTruthy();
    expect(screen.getByTestId("pricing-byok-zero-note").textContent).toContain("0C");
    expect(screen.getByTestId("pricing-byok-zero-note").textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("pricing-vessels").textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("pricing-payments-closed").textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const summary of document.querySelectorAll(".pricing-folds > details > summary")) {
      expect(summary.textContent ?? "").not.toMatch(/[가-힣]/u);
    }
    const synergy = screen.getByTestId("credit-subscription-synergy-card");
    const names = [...synergy.querySelectorAll("button")].map((button) => button.getAttribute("aria-label") ?? button.textContent ?? "");
    for (const name of names) expect(name).not.toMatch(/[가-힣]/u);
    expect(synergy.textContent).not.toMatch(/[가-힣]/u);
  });

  it("answers the pricing FAQ grounded in the support policy", () => {
    renderPricing();
    expect(screen.getByText("Free 등급으로 무엇을 할 수 있나요?")).toBeTruthy();
    expect(screen.getByText("후원하면 등급이 올라가나요?")).toBeTruthy();
    expect(screen.getByText("요금은 언제부터 받나요?")).toBeTruthy();
  });

  it("멤버십 정책·도구 비교·응원하기는 더보기에서 한 번에 닿는다", () => {
    renderPricing();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const hrefs = screen.getAllByRole("menuitem").map((item) => item.getAttribute("href"));
    expect(hrefs).toEqual(["/membership", "/about/compare", "/support-us"]);
  });

  it("sets the pricing document title", () => {
    renderPricing();
    expect(document.title).toBe("요금제 · 툰스튜디오");
  });
});

describe("pricing tier finder", () => {
  it("고정 추천 등급은 없고 등급 찾기가 고른 그릇 하나만 표시한다", () => {
    renderPricing();
    expect(screen.queryByText("추천")).toBeNull();
    expect(screen.getByTestId("pricing-plan-matched-badge-free")).toBeTruthy();
    expect(document.querySelectorAll("[data-testid^='pricing-plan-matched-badge-']")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("workstyle-preset-pro-market"));
    expect(screen.getByTestId("pricing-plan-matched-badge-pro")).toBeTruthy();
    expect(screen.queryByTestId("pricing-plan-matched-badge-free")).toBeNull();
  });

  it("renders FAQ summaries with 44px touch target, focus-visible indicator, and accessible disclosure icon (GAP-R4-03)", () => {
    renderPricing();
    const summaries = Array.from(document.querySelectorAll("#faq details > summary"));
    expect(summaries).toHaveLength(4);
    for (const summary of summaries) {
      expect(summary.className).toContain("min-h-11");
      expect(summary.className).toContain("focus-visible:outline-2");
      expect(summary.className).toContain("focus-visible:outline-accent");
      expect(summary.className).toContain("focus-visible:ring-2");
      const icon = summary.querySelector("svg");
      expect(icon).toBeTruthy();
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
      expect(icon?.getAttribute("class") ?? "").toContain("group-open:rotate-180");
      expect(icon?.getAttribute("class") ?? "").toContain("motion-reduce:transition-none");
    }
  });

  it("작업 스타일 진단기 선택에 따라 네 그릇의 data-matched-plan을 실시간 하이라이트한다", () => {
    renderPricing();

    expect(document.querySelector('[data-plan-id="free"]')?.getAttribute("data-matched-plan")).toBe("true");
    expect(document.querySelectorAll('[data-matched-plan="true"]')).toHaveLength(1);

    fireEvent.click(screen.getByTestId("workstyle-preset-steady-serial"));
    expect(document.querySelector('[data-plan-id="creator"]')?.getAttribute("data-matched-plan")).toBe("true");
    expect(document.querySelectorAll('[data-matched-plan="true"]')).toHaveLength(1);

    fireEvent.click(screen.getByTestId("workstyle-preset-pro-market"));
    expect(document.querySelector('[data-plan-id="pro"]')?.getAttribute("data-matched-plan")).toBe("true");
    expect(document.querySelectorAll('[data-matched-plan="true"]')).toHaveLength(1);

    fireEvent.click(screen.getByTestId("workstyle-preset-studio-team"));
    expect(document.querySelector('[data-plan-id="team"]')?.getAttribute("data-matched-plan")).toBe("true");
    expect(document.querySelectorAll('[data-matched-plan="true"]')).toHaveLength(1);
    expect(screen.getByTestId("pricing-matcher-pilot-cta").getAttribute("href")).toBe("#team-pilot-demand");

    // 혼자 입문 선택 후 마켓 판매·고해상도 토글 시 Creator로 실시간 승격
    fireEvent.click(screen.getByTestId("workstyle-preset-solo-starter"));
    expect(document.querySelector('[data-plan-id="free"]')?.getAttribute("data-matched-plan")).toBe("true");
    fireEvent.click(screen.getByTestId("workstyle-market-hires-toggle"));
    expect(document.querySelector('[data-plan-id="creator"]')?.getAttribute("data-matched-plan")).toBe("true");
  });

  it("구독·크레딧 통합 계산기 카드(#credit-synergy)는 크레딧 묶음 안에 있다", () => {
    renderPricing();
    const synergy = screen.getByTestId("credit-subscription-synergy-card");
    expect(synergy.getAttribute("id")).toBe("credit-synergy");
    expect(synergy.closest("details")?.id).toBe("credit-synergy-section");
    expect(within(synergy).getByTestId("synergy-ranking-fairness-note")).toBeTruthy();
  });
});
