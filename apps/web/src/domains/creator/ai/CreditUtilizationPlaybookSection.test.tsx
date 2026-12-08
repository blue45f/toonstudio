// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import {
  CreditUtilizationPlaybookSection,
  type CreditUtilizationPlaybookSectionProps,
} from "./CreditUtilizationPlaybookSection";
import { CREDIT_PLAYBOOK_RECIPES } from "./credit-utilization-playbook";

function renderSection(props: CreditUtilizationPlaybookSectionProps = {}) {
  return render(
    <MemoryRouter initialEntries={["/studio/ai-lab#ai-credit-playbook"]}>
      <CreditUtilizationPlaybookSection {...props} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

describe("CreditUtilizationPlaybookSection", () => {
  it("Calm Atelier 마크업(.atelier-surface-card, .ink-frame, .ink-sheen, .fx-swipe-snap-rail, data-ink=panel)과 6종 레시피를 렌더링한다", () => {
    renderSection();

    const section = screen.getByTestId("credit-utilization-playbook-section");
    expect(section.getAttribute("id")).toBe("ai-credit-playbook");
    expect(section.getAttribute("data-ink")).toBe("panel");
    expect(screen.getByTestId("playbook-zero-billing-badge").textContent).toContain("추가 과금 ₩0 차단");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("표시 6/6종");
    expect(screen.getByTestId("playbook-connection-hint").textContent).toContain("오프라인");

    const filterRail = screen.getByTestId("playbook-category-filter-rail");
    expect(filterRail.className).toContain("fx-swipe-snap-rail");

    const list = screen.getByTestId("playbook-recipe-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);

    for (const recipe of CREDIT_PLAYBOOK_RECIPES) {
      const card = screen.getByTestId(`playbook-recipe-${recipe.id}`);
      expect(card.getAttribute("data-ink")).toBe("panel");
      expect(card.className).toContain("atelier-surface-card");
      expect(card.className).toContain("ink-frame");
      expect(card.className).toContain("ink-sheen");
    }
  });

  it("카테고리 필터 레일 선택 시 해당 공정 레시피만 남기고 전체 복귀를 지원한다", () => {
    renderSection({ serverPoolConnected: true });

    expect(screen.getByTestId("playbook-connection-hint").textContent).toContain("서버 공용 무료 풀 연결됨");

    fireEvent.click(screen.getByTestId("playbook-filter-semantic-index"));
    expect(screen.getByTestId("playbook-filter-semantic-index").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("표시 1/6종");
    expect(screen.getByTestId("playbook-recipe-cloudflare-workers-ai-neurons")).toBeTruthy();
    expect(screen.queryByTestId("playbook-recipe-claude-prompt-cache-batch")).toBeNull();

    fireEvent.click(screen.getByTestId("playbook-filter-promo-video"));
    expect(screen.getByTestId("playbook-recipe-google-flow-veo-atelier-cut")).toBeTruthy();
    expect(screen.getByTestId("playbook-balance-guard-google-flow-veo-atelier-cut").textContent).toContain(
      "샷당 10크레딧 기준",
    );

    fireEvent.click(screen.getByTestId("playbook-filter-all"));
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("표시 6/6종");
  });

  it("실행 순서 준비 체크리스트를 토글하고 초기화할 수 있다", () => {
    renderSection({ activeUserByokProvider: "anthropic" });
    expect(screen.getByTestId("playbook-connection-hint").textContent).toContain("내 키(anthropic)");

    const details = screen.getByTestId("playbook-steps-claude-prompt-cache-batch");
    details.setAttribute("open", "");

    const stepButton = screen.getByTestId("playbook-step-claude-prompt-cache-batch-pin-bible-cache");
    expect(stepButton.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(stepButton);
    expect(stepButton.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 1/18");

    fireEvent.click(screen.getByTestId("playbook-reset-steps-btn"));
    expect(stepButton.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 0/18");
  });

  it("실제 스튜디오 경로 Link href와 Calm Atelier 접근성·카피 규칙(min-h-11, keep-all, tabular-nums, 번역투 없음)을 지킨다", () => {
    renderSection();
    const section = screen.getByTestId("credit-utilization-playbook-section");
    expect(section.className).toContain("[word-break:keep-all]");
    expect(section.textContent).not.toMatch(
      /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는 것을 가능하게|직관적인 경험을 제공/u,
    );

    const expectedHrefs = [
      "/studio/easy-comic",
      "/studio/generate",
      "/studio/motion-webtoon",
      "/studio/bg3d",
      "/showcase/promo",
    ];
    const links = within(section).getAllByRole("link");
    const actualHrefs = new Set(links.map((link) => link.getAttribute("href")));
    for (const href of expectedHrefs) {
      expect(actualHrefs.has(href)).toBe(true);
    }

    for (const link of links) {
      expect(link.className).toContain("min-h-11");
    }
    for (const button of within(section).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }

    const subsDisclosure = screen.getByTestId("playbook-subscription-lanes-disclosure");
    expect(subsDisclosure.textContent).toContain("Google AI");
    expect(subsDisclosure.textContent).toContain("ChatGPT/Codex");
    expect(subsDisclosure.textContent).toContain("Grok");
    expect(screen.getByTestId("playbook-subscription-lane-grok-xai-supergrok")).toBeTruthy();
    expect(screen.getByTestId("playbook-membership-synergy-bridge").textContent).toContain("월간 소모량 예측기");
    expect(actualHrefs.has("/pricing#credit-synergy")).toBe(true);
    expect(actualHrefs.has("/membership")).toBe(true);
  });
});
