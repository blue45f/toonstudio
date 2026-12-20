// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import {
  CreditUtilizationPlaybookSection,
  type CreditUtilizationPlaybookSectionProps,
} from "./CreditUtilizationPlaybookSection";
import {
  CREDIT_PLAYBOOK_RECIPES,
  CREDIT_PLAYBOOK_STORAGE_KEY,
} from "./credit-utilization-playbook";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

function renderSection(props: CreditUtilizationPlaybookSectionProps = {}) {
  return render(
    <MemoryRouter initialEntries={["/studio/ai-lab#ai-credit-playbook"]}>
      <CreditUtilizationPlaybookSection {...props} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.removeItem(CREDIT_PLAYBOOK_STORAGE_KEY);
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(CREDIT_PLAYBOOK_STORAGE_KEY);
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("CreditUtilizationPlaybookSection", () => {
  it("Calm Atelier 마크업(.atelier-surface-card, .ink-frame, .ink-sheen, .fx-swipe-snap-rail, data-ink=panel)과 6종 레시피를 렌더링한다", () => {
    renderSection();

    const section = screen.getByTestId("credit-utilization-playbook-section");
    expect(section.getAttribute("id")).toBe("ai-credit-playbook");
    expect(section.getAttribute("data-ink")).toBe("panel");
    expect(screen.getByTestId("playbook-zero-billing-badge").textContent).toContain("계정 미확인");
    expect(section.getAttribute("data-execution-mode")).toBe("plan-only");
    expect(section.getAttribute("data-account-verified")).toBe("false");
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

    expect(screen.getByTestId("playbook-connection-hint").textContent).toContain("서버 연결됨 · 무료 잔액 미확인");

    fireEvent.click(screen.getByTestId("playbook-filter-semantic-index"));
    expect(screen.getByTestId("playbook-filter-semantic-index").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("표시 1/6종");
    expect(screen.getByTestId("playbook-recipe-cloudflare-workers-ai-neurons")).toBeTruthy();
    expect(screen.queryByTestId("playbook-recipe-claude-prompt-cache-batch")).toBeNull();

    fireEvent.click(screen.getByTestId("playbook-filter-promo-video"));
    expect(screen.getByTestId("playbook-recipe-google-flow-veo-atelier-cut")).toBeTruthy();
    expect(screen.getByTestId("playbook-balance-guard-google-flow-veo-atelier-cut").textContent).toContain(
      "실제 표시 비용과 무료 잔액 확인",
    );

    fireEvent.click(screen.getByTestId("playbook-filter-all"));
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("표시 6/6종");
  });

  it("실행 순서 준비 체크리스트를 토글하고 초기화할 수 있다", () => {
    renderSection({ activeUserByokProvider: "anthropic" });
    expect(screen.getByTestId("playbook-connection-hint").textContent).toContain("내 키(anthropic)");
    expect(screen.getByTestId("playbook-connection-hint").textContent).toContain("무료 잔액 미확인");

    const details = screen.getByTestId("playbook-steps-claude-prompt-cache-batch");
    details.setAttribute("open", "");

    const stepButton = screen.getByTestId("playbook-step-claude-prompt-cache-batch-pin-bible-cache");
    expect(stepButton.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(stepButton);
    expect(stepButton.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 1/20");
    expect(screen.getByTestId("playbook-zero-billing-badge").textContent).toContain("계정 미확인");
    expect(window.localStorage.getItem(CREDIT_PLAYBOOK_STORAGE_KEY)).toContain(
      "claude-prompt-cache-batch:pin-bible-cache",
    );

    fireEvent.click(screen.getByTestId("playbook-reset-steps-btn"));
    expect(stepButton.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 0/20");
    expect(window.localStorage.getItem(CREDIT_PLAYBOOK_STORAGE_KEY)).toBeNull();
  });

  it("준비 체크 상태를 localStorage에 유지해 다시 마운트해도 복원하고, 마크다운 복사를 지원한다", async () => {
    const firstRender = renderSection();
    screen.getByTestId("playbook-steps-google-flow-veo-atelier-cut").setAttribute("open", "");
    fireEvent.click(screen.getByTestId("playbook-step-google-flow-veo-atelier-cut-lock-atelier-keyframe"));
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 1/20");

    firstRender.unmount();
    renderSection();

    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 1/20");
    screen.getByTestId("playbook-steps-google-flow-veo-atelier-cut").setAttribute("open", "");
    expect(
      screen.getByTestId("playbook-step-google-flow-veo-atelier-cut-lock-atelier-keyframe").getAttribute("aria-checked"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("playbook-filter-promo-video"));
    const copyBtn = screen.getByTestId("playbook-copy-markdown-btn");
    expect(copyBtn.className).toContain("min-h-11");
    fireEvent.click(copyBtn);
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const copiedMarkdown = String(copyTextMock.mock.calls[0]?.[0] ?? "");
    expect(copiedMarkdown).toContain("- [x] Flow /image");
    expect(copiedMarkdown).toContain("- [ ] Flow /animate");
    expect(copiedMarkdown).toContain("accountVerified: false");
    expect(screen.getByTestId("playbook-copy-status").textContent).toContain("복사했어요");

    copyTextMock.mockResolvedValueOnce(false);
    fireEvent.click(copyBtn);
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("playbook-copy-status").textContent).toContain("차단됐어요");

    fireEvent.click(screen.getByTestId("playbook-reset-steps-btn"));
    expect(window.localStorage.getItem(CREDIT_PLAYBOOK_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 0/20");
  });

  it("손상된 localStorage 값이나 저장소 접근 오류가 있어도 안전하게 초기 상태로 렌더링한다", () => {
    window.localStorage.setItem(CREDIT_PLAYBOOK_STORAGE_KEY, "{broken-json");
    renderSection();
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 0/20");
    cleanup();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("private-mode");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota-exceeded");
    });
    renderSection();
    screen.getByTestId("playbook-steps-claude-prompt-cache-batch").setAttribute("open", "");
    fireEvent.click(screen.getByTestId("playbook-step-claude-prompt-cache-batch-pin-bible-cache"));
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 1/20");
  });

  it("키·서버 연결과 모든 준비 체크가 있어도 계정 검증·자동 과금 차단으로 승격하지 않는다", () => {
    renderSection({ activeUserByokProvider: "google", serverPoolConnected: true });
    for (const recipe of CREDIT_PLAYBOOK_RECIPES) {
      screen.getByTestId(`playbook-steps-${recipe.id}`).setAttribute("open", "");
      for (const step of recipe.steps) {
        fireEvent.click(screen.getByTestId(`playbook-step-${recipe.id}-${step.id}`));
      }
    }
    const section = screen.getByTestId("credit-utilization-playbook-section");
    expect(screen.getByTestId("playbook-progress-badge").textContent).toContain("준비 체크 20/20");
    expect(section.getAttribute("data-account-verified")).toBe("false");
    expect(screen.getByTestId("playbook-zero-billing-badge").textContent).toContain("계정 미확인");
    expect(section.textContent).not.toMatch(/HTTP 200|Veo 3\.1 Fast|Whisk|자동 충전 꺼짐|95% 안전 차단/u);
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
      "/promo-library",
      "/integrations",
      "/production",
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
    const membershipBridge = screen.getByTestId("playbook-membership-synergy-bridge");
    expect(membershipBridge.textContent).toContain("월간 소모량 예측기");
    expect(membershipBridge.textContent).toContain("로컬 실행과 외부 API 키(BYOK)의 공급자 비용은 별개");
    expect(membershipBridge.textContent).toContain("공급사에서 확인한 무료·구독 포함분만 사용");
    expect(membershipBridge.textContent).toContain("구매 잔액·단건 충전·자동 충전은 제외");
    expect(membershipBridge.textContent).not.toMatch(/0원 로컬·BYOK|만료 없는 단건 충전/u);
    expect(actualHrefs.has("/pricing#credit-synergy")).toBe(true);
    expect(actualHrefs.has("/membership")).toBe(true);

    cleanup();
    useI18n.setState({ lang: "en" });
    renderSection();
    const membershipBridgeEn = screen.getByTestId("playbook-membership-synergy-bridge");
    expect(membershipBridgeEn.textContent).toContain("Local execution is separate from external provider costs");
    expect(membershipBridgeEn.textContent).toContain("free or included allowances verified with the provider");
    expect(membershipBridgeEn.textContent).toContain("excludes purchased balances, one-time top-ups, and auto-recharge");
    expect(membershipBridgeEn.textContent).not.toMatch(/[가-힣]/u);
    expect(within(membershipBridgeEn).getByRole("link", { name: "Monthly usage estimator" }).getAttribute("href")).toBe("/pricing#credit-synergy");
    expect(within(membershipBridgeEn).getByRole("link", { name: "My credits and activity rewards" }).getAttribute("href")).toBe("/membership");
  });
});
