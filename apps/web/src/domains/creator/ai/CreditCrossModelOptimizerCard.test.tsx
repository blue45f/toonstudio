// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CreditCascadePriorityPanel } from "./CreditCascadePriorityPanel";
import {
  CreditCrossModelOptimizerCard,
  type CreditCrossModelOptimizerCardProps,
} from "./CreditCrossModelOptimizerCard";
import {
  CREDIT_CASCADE_STORAGE_KEY,
  DEFAULT_CREDIT_CASCADE_ORDER,
  createCreditCascadeState,
  detectBrowserWebGpuSupport,
  resolveThreeTierExecutionPlan,
} from "./credit-cascade-policy";

function renderCard(overrides: Partial<CreditCrossModelOptimizerCardProps> = {}) {
  const state =
    overrides.state
    ?? createCreditCascadeState({
      webGpu: detectBrowserWebGpuSupport(null),
    });
  const plan = overrides.plan ?? resolveThreeTierExecutionPlan(state);
  return render(
    <CreditCrossModelOptimizerCard
      state={state}
      plan={plan}
      defaultOpen
      referenceDate={new Date("2026-12-06T00:00:00.000Z")}
      {...overrides}
    />,
  );
}

beforeEach(() => {
  localStorage.removeItem(CREDIT_CASCADE_STORAGE_KEY);
});

afterEach(() => {
  cleanup();
  localStorage.removeItem(CREDIT_CASCADE_STORAGE_KEY);
});

describe("CreditCrossModelOptimizerCard", () => {
  it("3가지 웹툰 프리셋(회차 연출 · 다국어 식자 · 컷 연속성 검수)을 전환하며 3단계 모델을 표시한다", () => {
    renderCard();

    expect(screen.getByTestId("cross-model-preset-episode-directing").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("cross-model-stage-model-1").textContent).toBe("claude-opus-5-5");
    expect(screen.getByTestId("cross-model-stage-model-2").textContent).toBe("gpt-5.5-pro");
    expect(screen.getByTestId("cross-model-stage-model-3").textContent).toBe("gemini-3.8-flash");

    fireEvent.click(screen.getByTestId("cross-model-preset-dialogue-localization"));
    expect(screen.getByTestId("cross-model-preset-dialogue-localization").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("cross-model-stage-model-1").textContent).toBe("claude-fable-5-2");
    expect(screen.getByTestId("cross-model-summary-status-badge").textContent).toContain("다국어 식자");

    fireEvent.click(screen.getByTestId("cross-model-preset-cut-continuity-qa"));
    expect(screen.getByTestId("cross-model-preset-cut-continuity-qa").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("cross-model-stage-model-3").textContent).toBe("gemini-2.5-pro");
    expect(screen.getByTestId("cross-model-summary-status-badge").textContent).toContain("컷 연속성 검수");
  });

  it("프롬프트 캐싱과 배치 API 토글 시 실효 크레딧 배율(1x → 2x → 4x~10x)을 실시간 갱신한다", () => {
    renderCard();

    expect(screen.getByTestId("cross-model-multiplier-value").textContent).toBe("1.0x");
    expect(screen.getByTestId("cross-model-multiplier-range").textContent).toContain("1x");
    expect(screen.getByTestId("cross-model-cost-reduction").textContent).toContain("0%");

    // 배치 API 단독 활성화 -> 2.0x (50% 절감)
    fireEvent.click(screen.getByTestId("cross-model-toggle-batch"));
    expect(screen.getByTestId("cross-model-toggle-batch").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("cross-model-multiplier-value").textContent).toBe("2.0x");
    expect(screen.getByTestId("cross-model-multiplier-range").textContent).toContain("2x");
    expect(screen.getByTestId("cross-model-cost-reduction").textContent).toContain("50%");

    // 프롬프트 캐싱 추가 활성화 -> 4x~10x 결합 구간
    fireEvent.click(screen.getByTestId("cross-model-toggle-cache"));
    expect(screen.getByTestId("cross-model-toggle-cache").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("cross-model-multiplier-range").textContent).toContain("4x~10x");
    expect(screen.getByTestId("cross-model-summary-multiplier-badge").textContent).toContain("4x~10x");
    expect(screen.getByTestId("cross-model-cuts-estimate").textContent).toContain("기준 10컷 예산");
  });

  it("2순위 서비스 소진 시 대체 풀 또는 3순위 로컬 GPU로 자동 전환된 상태를 보여준다", () => {
    const partialState = createCreditCascadeState({
      exhaustedServices: ["anthropic-claude"],
      webGpu: detectBrowserWebGpuSupport(null),
    });
    const { rerender } = renderCard({ state: partialState });

    expect(screen.getByTestId("cross-model-stage-1").getAttribute("data-route-status")).toBe("tier2-fallback");
    expect(screen.getByTestId("cross-model-stage-substitution-1").textContent).toContain("Gemini");
    expect(screen.getByTestId("cross-model-stage-2").getAttribute("data-route-status")).toBe("primary");

    const allExhaustedState = createCreditCascadeState({
      exhaustedServices: DEFAULT_CREDIT_CASCADE_ORDER,
      webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
    });
    const allExhaustedPlan = resolveThreeTierExecutionPlan(allExhaustedState);
    rerender(
      <CreditCrossModelOptimizerCard
        state={allExhaustedState}
        plan={allExhaustedPlan}
        defaultOpen
        referenceDate={new Date("2026-12-06T00:00:00.000Z")}
      />,
    );

    expect(screen.getByTestId("cross-model-stage-1").getAttribute("data-route-status")).toBe("tier3-local-gpu");
    expect(screen.getByTestId("cross-model-stage-2").getAttribute("data-route-status")).toBe("tier3-local-gpu");
    expect(screen.getByTestId("cross-model-stage-3").getAttribute("data-route-status")).toBe("tier3-local-gpu");
    expect(screen.getByTestId("cross-model-summary-status-badge").textContent).toContain("로컬 GPU 3/3");
  });

  it("만료 임박(D-7 이하) 크레딧이 있으면 경고 배너와 만료 배지를 표시하고 5단계 소진 순서를 노출한다", () => {
    renderCard({
      referenceDate: new Date("2026-12-26T00:00:00.000Z"),
    });

    expect(screen.getByTestId("cross-model-summary-expiring-badge").textContent).toContain("만료 임박 1건");
    expect(screen.getByTestId("burn-rate-expiring-alert").textContent).toContain("월말 만료 구독 크레딧");
    expect(
      screen.getByTestId("burn-rate-bucket-monthly-expiring-subscription").getAttribute("data-expiring-soon"),
    ).toBe("true");
    expect(
      screen.getByTestId("burn-rate-expiry-badge-monthly-expiring-subscription").textContent,
    ).toBe("만료 임박 · D-5");

    const rows = within(screen.getByTestId("cross-model-burn-rate-list")).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[0]?.getAttribute("data-testid")).toBe("burn-rate-bucket-daily-free-pool");
    expect(rows[4]?.getAttribute("data-testid")).toBe("burn-rate-bucket-local-gpu-fallback");
  });

  it("CreditCascadePriorityPanel 안에서 소진 전환 테스트와 실시간 연동되고 Calm Atelier 기준을 충족한다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/ai-lab"]}>
        <CreditCascadePriorityPanel webGpuOverride={detectBrowserWebGpuSupport({ gpu: {} })} />
      </MemoryRouter>,
    );

    const details = screen.getByTestId("cross-model-optimizer-details");
    expect(details.hasAttribute("open")).toBe(false);
    details.setAttribute("open", "");

    // 1회 소진(Google Gemini) → 3단계 Vision이 대체 풀로 전환됨
    fireEvent.click(screen.getByTestId("cascade-simulate-next-btn"));
    expect(screen.getByTestId("cross-model-stage-3").getAttribute("data-route-status")).toBe("tier2-fallback");

    // 2회 소진(Anthropic Claude) → 1단계 연출도 대체 풀로 전환됨
    fireEvent.click(screen.getByTestId("cascade-simulate-next-btn"));
    expect(screen.getByTestId("cross-model-stage-1").getAttribute("data-route-status")).toBe("tier2-fallback");

    // 접근성 및 Calm Atelier 검증: 모든 버튼·스위치 >= 44px(min-h-11), keep-all, 번역투 없음
    expect(details.className).toContain("[word-break:keep-all]");
    expect(details.textContent).not.toMatch(/하는 것을 가능하게|직관적인 경험을 제공|원활한 워크플로우를 보장/u);
    for (const control of [
      ...within(details).getAllByRole("button"),
      ...within(details).getAllByRole("switch"),
    ]) {
      expect(control.className).toContain("min-h-11");
    }
  });
});
