// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { PricingPage } from "./pricing-page";

// 폴리시 컴포넌트(TiltCard/CountUp/PulseCta)의 reduced-motion 분기를
// live 페이지 구조에서도 검증하기 위해 reduced-motion 환경을 강제한다.
// 기존 계약 테스트는 모션과 무관한 단언만 하므로 영향을 받지 않는다.
vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("motion/react")>();
  return { ...actual, useReducedMotion: () => true };
});

afterEach(cleanup);

function renderPricing() {
  render(
    <MemoryRouter initialEntries={["/pricing"]}>
      <PricingPage />
    </MemoryRouter>,
  );
}

describe("pricing page", () => {
  it("presents all four plan cards with a full tier comparison", () => {
    renderPricing();
    expect(screen.getByRole("heading", { level: 1, name: "핵심 기능은 무료로 시작하세요" })).toBeTruthy();
    // 플랜 카드는 4개 등급(Free·Creator·Pro·Team)을 모두 카드 그리드로 노출한다.
    expect(screen.getAllByRole("article")).toHaveLength(4);
    for (const plan of ["Free", "Creator", "Pro", "Team"]) {
      expect(screen.getByRole("article", { name: plan })).toBeTruthy();
    }
    // 전체 등급 비교 표에서는 4개 등급을 모두 보여준다.
    expect(screen.getByRole("heading", { name: "전체 등급 비교" })).toBeTruthy();
    const table = screen.getByRole("table");
    for (const plan of ["Free", "Creator", "Pro", "Team"]) {
      expect(within(table).getByRole("columnheader", { name: plan })).toBeTruthy();
    }
    expect(screen.getByText("베타 기간이라 결제가 꺼져 있어요", { exact: false })).toBeTruthy();
  });

  it("answers the pricing FAQ grounded in the support policy", () => {
    renderPricing();
    expect(screen.getByText("정말 무료인가요?")).toBeTruthy();
    expect(screen.getByText("후원하면 등급이 올라가나요?")).toBeTruthy();
    expect(screen.getByText("유료 과금은 언제 시작되나요?")).toBeTruthy();
  });

  it("links the membership policy, support, and studio entry", () => {
    renderPricing();
    const hrefs = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/membership");
    expect(hrefs).toContain("/support-us");
    expect(hrefs).toContain("/studio/new");
  });

  it("sets the pricing document title", () => {
    renderPricing();
    expect(document.title).toBe("요금제 · 툰스튜디오");
  });
});

describe("pricing polish integration", () => {
  it("renders all four plan cards as static tilt cards under reduced motion", () => {
    renderPricing();
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(card.getAttribute("data-tilt")).toBe("static");
    }
  });

  it("marks the recommended card with a border only — no purple glow or tilt", () => {
    renderPricing();
    const pro = screen.getByRole("article", { name: "Pro" });
    expect(pro.getAttribute("data-emphasis")).toBe("true");
    expect(pro.getAttribute("data-tilt")).toBe("static");
    expect(pro.className).not.toMatch(/shadow-\[/u);
    expect(pro.className).toContain("border-accent/60");
  });

  it("counts plan feature numbers up to their final values", () => {
    renderPricing();
    const free = screen.getByRole("article", { name: "Free" });
    expect(within(free).getByText("10GB")).toBeTruthy();
    expect(within(free).getByText("500")).toBeTruthy();
    const pro = screen.getByRole("article", { name: "Pro" });
    expect(within(pro).getByText("500GB")).toBeTruthy();
    expect(within(pro).getByText("10,000")).toBeTruthy();
    const creator = screen.getByRole("article", { name: "Creator" });
    expect(within(creator).getByText("100GB")).toBeTruthy();
    const team = screen.getByRole("article", { name: "Team" });
    expect(within(team).getByText("1000GB")).toBeTruthy();
  });

  it("비교 표에서도 네 등급의 실제 한도를 표시한다", () => {
    renderPricing();
    const table = screen.getByRole("table");
    expect(within(table).getByText("10GB")).toBeTruthy();
    // "100"은 Free AI 토큰 100과 Team 협업 100 두 셀에 나온다.
    expect(within(table).getAllByText("100")).toHaveLength(2);
    expect(within(table).getByText("500")).toBeTruthy();
    expect(within(table).getByText("3")).toBeTruthy();
    expect(within(table).getByText("1000GB")).toBeTruthy();
    expect(within(table).getByText("50,000")).toBeTruthy();
    expect(within(table).getByText("20,000")).toBeTruthy();
  });

  it("gives each plan card its own CTA", () => {
    renderPricing();
    const free = screen.getByRole("article", { name: "Free" });
    const freeCta = within(free).getByRole("link", { name: "무료로 시작하기" });
    expect(freeCta.getAttribute("href")).toBe("/studio/new");
    // 결제 CTA는 두지 않는다 — Free 외 등급 카드는 멤버십 정책 동선만 둔다.
    for (const plan of ["Creator", "Pro", "Team"]) {
      const card = screen.getByRole("article", { name: plan });
      const cta = within(card).getByRole("link", { name: "멤버십 정책 자세히 보기" });
      expect(cta.getAttribute("href")).toBe("/membership");
    }
  });

  it("does not render the pulse ring under reduced motion", () => {
    renderPricing();
    expect(document.querySelectorAll('[data-testid="pulse-ring"]')).toHaveLength(0);
  });

  it("uses semantic text-on-accent on the Pro recommended badge instead of hardcoded text-white (GAP-R4-03)", () => {
    renderPricing();
    const pro = screen.getByRole("article", { name: "Pro" });
    const badge = within(pro).getByText("추천");
    expect(badge.className).toContain("bg-accent");
    expect(badge.className).toContain("text-on-accent");
    expect(badge.className).not.toContain("text-white");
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

  it("작업 스타일 진단기 선택에 따라 아래 4개 플랜 카드 그리드의 data-matched-plan을 실시간 하이라이트한다", () => {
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

    // 혼자 입문 선택 후 마켓 판매·고해상도 토글 시 Creator로 실시간 승격
    fireEvent.click(screen.getByTestId("workstyle-preset-solo-starter"));
    expect(document.querySelector('[data-plan-id="free"]')?.getAttribute("data-matched-plan")).toBe("true");
    fireEvent.click(screen.getByTestId("workstyle-market-hires-toggle"));
    expect(document.querySelector('[data-plan-id="creator"]')?.getAttribute("data-matched-plan")).toBe("true");
  });

  it("구독·크레딧 통합 계산기 카드(#credit-synergy)를 포함하면서도 4개 플랜 article 계약을 유지한다", () => {
    renderPricing();
    expect(screen.getAllByRole("article")).toHaveLength(4);
    const synergy = screen.getByTestId("credit-subscription-synergy-card");
    expect(synergy.getAttribute("id")).toBe("credit-synergy");
    expect(within(synergy).getByTestId("synergy-ranking-fairness-note")).toBeTruthy();
  });
});
