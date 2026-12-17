// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";

import { PricingPage } from "./pricing-page";

// 폴리시 컴포넌트(TiltCard/CountUp/PulseCta)의 reduced-motion 분기를
// live 페이지 구조에서도 검증하기 위해 reduced-motion 환경을 강제한다.
// 기존 계약 테스트는 모션과 무관한 단언만 하므로 영향을 받지 않는다.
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
  it("presents all four plan cards with a full tier comparison", () => {
    renderPricing();
    expect(screen.getByRole("heading", { level: 1, name: "베타 기간에는 무료로 써요" })).toBeTruthy();
    // 플랜 카드는 4개 등급(Free·Creator·Pro·Team)을 모두 카드 그리드로 노출한다.
    expect(screen.getAllByRole("article")).toHaveLength(4);
    for (const plan of ["Free", "Creator", "Pro", "Team"]) {
      expect(screen.getByRole("article", { name: plan })).toBeTruthy();
    }
    // 베타 혜택 등급 비교 표에서는 4개 등급을 모두 보여준다.
    expect(screen.getByRole("heading", { name: "베타 혜택 등급" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "베타 혜택 등급 비교" })).toBeTruthy();
    const table = screen.getByRole("table", { name: "베타 혜택 등급 비교" });
    for (const plan of ["Free", "Creator", "Pro", "Team"]) {
      expect(within(table).getByRole("columnheader", { name: plan })).toBeTruthy();
    }
    // Free 위 등급을 받는 방법은 코드가 하는 일(베타 혜택·운영 정책 부여)대로 적는다.
    expect(screen.getByText("그 위 등급은 아직 결제로 열 수 없고", { exact: false })).toBeTruthy();
    expect(document.body.textContent).not.toContain("특정 활동이나 역할에 맞춰 열려요");
  });

  it("keeps the beta free while showing the business-plan regular pricing separately", () => {
    renderPricing();
    const main = document.body.textContent ?? "";
    expect(screen.getByRole("heading", { level: 1, name: "베타 기간에는 무료로 써요" })).toBeTruthy();
    // 사업계획서 정식 요금은 베타 혜택 등급과 분리해 병기하고 과금 시작 시점을 적는다.
    expect(screen.getByRole("heading", { name: "정식 요금 (사업계획서 기준)" })).toBeTruthy();
    for (const price of ["9,900원/월", "29,000원/월", "79,000원/월", "990,000원/월"]) {
      expect(main).toContain(price);
    }
    expect(main).toContain("2027년 6월부터");
    expect(main).toContain("부가세 별도");
    expect(main).not.toContain("정식 요금은 추후 안내");
    expect(main).not.toContain("절감");
    // 실결제는 연결하지 않는다.
    expect(screen.queryByRole("button", { name: /결제|구매하기/u })).toBeNull();
  });

  it("drops the decorative kickers that repeat the headings", () => {
    renderPricing();
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("질문과 답변");
    expect(screen.queryByText("요금제", { exact: true, selector: "p" })).toBeNull();
    expect(screen.queryByText("등급 비교", { exact: true })).toBeNull();
  });

  it("gives the scrollable comparison table its own landmark name", () => {
    renderPricing();
    const compare = document.querySelector("section#compare");
    expect(compare?.getAttribute("aria-labelledby")).toBe("compare-title");
    const region = within(compare as HTMLElement).getByRole("region", { name: "등급 비교 표" });
    expect(region.getAttribute("aria-label")).not.toBe(document.getElementById("compare-title")?.textContent);
  });

  it("keeps the English page free of Korean", () => {
    useI18n.setState({ lang: "en" });
    renderPricing();
    expect(screen.getByRole("heading", { level: 1, name: "Free to use during the beta" })).toBeTruthy();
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

  it("links the membership policy, support, and studio entry", () => {
    renderPricing();
    const hrefs = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/membership");
    expect(hrefs).toContain("/support-us");
    expect(hrefs).toContain("/create");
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
    expect(screen.getByRole("article", { name: "Team" }).getAttribute("data-spectrum-domain")).toBe("collab");
  });

  it("does not push a fixed recommended tier — only the tier the finder picked is marked", () => {
    renderPricing();
    expect(screen.queryByText("추천")).toBeNull();
    for (const plan of ["Free", "Creator", "Pro", "Team"]) {
      const card = screen.getByRole("article", { name: plan });
      expect(card.getAttribute("data-emphasis")).toBeNull();
      expect(card.className).not.toContain("border-accent");
    }
    expect(screen.getAllByText("내 작업에 맞음")).toHaveLength(1);
    const free = screen.getByRole("article", { name: "Free" });
    expect(within(free).getByText("내 작업에 맞음")).toBeTruthy();
    fireEvent.click(screen.getByTestId("workstyle-preset-pro-market"));
    expect(screen.getAllByText("내 작업에 맞음")).toHaveLength(1);
    expect(within(screen.getByRole("article", { name: "Pro" })).getByText("내 작업에 맞음")).toBeTruthy();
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
    expect(within(team).getByText("1,000GB")).toBeTruthy();
  });

  it("비교 표에서도 네 등급의 실제 한도를 표시한다", () => {
    renderPricing();
    const table = screen.getByRole("table", { name: "베타 혜택 등급 비교" });
    expect(within(table).getByText("10GB")).toBeTruthy();
    // "100"은 Free AI 토큰 100과 Team 협업 100 두 셀에 나온다.
    expect(within(table).getAllByText("100")).toHaveLength(2);
    expect(within(table).getByText("500")).toBeTruthy();
    expect(within(table).getByText("3")).toBeTruthy();
    expect(within(table).getByText("1,000GB")).toBeTruthy();
    expect(document.body.textContent).not.toContain("1000GB");
    expect(within(table).getByText("50,000")).toBeTruthy();
    expect(within(table).getByText("20,000")).toBeTruthy();
  });

  it("gives each plan card its own CTA", () => {
    renderPricing();
    const free = screen.getByRole("article", { name: "Free" });
    const freeCta = within(free).getByRole("link", { name: "Free로 시작하기" });
    expect(freeCta.getAttribute("href")).toBe("/create");
    // 결제 CTA는 두지 않는다 — Free 외 등급 카드는 받는 방법을 설명하는 멤버십 정책 동선만 둔다.
    for (const plan of ["Creator", "Pro", "Team"]) {
      const card = screen.getByRole("article", { name: plan });
      expect(within(card).getByText("베타 혜택으로 제공")).toBeTruthy();
      const cta = within(card).getByRole("link", { name: `${plan} 받는 방법 보기` });
      expect(cta.getAttribute("href")).toBe("/membership");
    }
  });

  it("does not render the pulse ring under reduced motion", () => {
    renderPricing();
    expect(document.querySelectorAll('[data-testid="pulse-ring"]')).toHaveLength(0);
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
    expect(screen.getByTestId("pricing-matcher-pilot-cta").getAttribute("href")).toBe("#team-pilot-demand");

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

  it("히어로 비주얼 스테이지와 4등급 용량 미니 스펙트럼 바를 렌더하면서도 article 4개와 EN 한글 0건 계약을 지킨다", () => {
    renderPricing();
    const heroStage = screen.getByTestId("pricing-visual-hero-stage");
    expect(heroStage.querySelector("article")).toBeNull();
    expect(heroStage.querySelector('img[src="/brand/pricing-hero-atelier.webp"]')).toBeTruthy();
    expect(heroStage.querySelector('img[src="/assets/studio/vibrant-sprites/emblem-pricing.webp"]')).toBeTruthy();
    expect(within(screen.getByTestId("pricing-hero-log-bars")).getAllByRole("listitem")).toHaveLength(4);
    for (const planId of ["free", "creator", "pro", "team"]) {
      expect(screen.getByTestId(`pricing-plan-capacity-bar-${planId}`)).toBeTruthy();
    }
    expect(screen.getAllByRole("article")).toHaveLength(4);

    cleanup();
    useI18n.setState({ lang: "en" });
    renderPricing();
    expect(screen.getByTestId("pricing-visual-hero-stage").textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const planId of ["free", "creator", "pro", "team"]) {
      expect(screen.getByTestId(`pricing-plan-capacity-bar-${planId}`).textContent ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});
