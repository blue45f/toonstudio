import { describe, expect, it } from "vitest";

import {
  DEFAULT_CREDIT_CASCADE_ORDER,
  advanceCascadeOnExhaustion,
  createCreditCascadeState,
  detectBrowserWebGpuSupport,
} from "./credit-cascade-policy";
import {
  BURN_RATE_BUCKET_SPECS,
  CROSS_MODEL_WORKFLOW_PRESETS,
  CROSS_MODEL_WORKFLOW_PRESET_ORDER,
  EXPIRING_SOON_THRESHOLD_DAYS,
  computeCrossModelCreditMultiplier,
  computeDaysRemainingInMonth,
  isExpiringCreditSoon,
  resolveBurnRatePriorityQueue,
  resolveCrossModelPipeline,
} from "./credit-cross-model-optimizer";

describe("credit-cross-model-optimizer — 3모델 교차 연출 파이프라인", () => {
  it("3가지 웹툰 작업 프리셋이 Anthropic → OpenAI → Google Vision 3단계 구성을 정의한다", () => {
    expect(CROSS_MODEL_WORKFLOW_PRESET_ORDER).toEqual([
      "episode-directing",
      "dialogue-localization",
      "cut-continuity-qa",
    ]);

    const state = createCreditCascadeState({
      webGpu: detectBrowserWebGpuSupport(null),
    });

    const directing = resolveCrossModelPipeline("episode-directing", state);
    expect(directing.primaryActiveCount).toBe(3);
    expect(directing.substitutedCount).toBe(0);
    expect(directing.allLocalFallback).toBe(false);
    expect(directing.stages[0].resolvedServiceId).toBe("anthropic-claude");
    expect(directing.stages[0].resolvedModelId).toBe("claude-opus-5-5");
    expect(directing.stages[0].alternateModelId).toBe("claude-fable-5-2");
    expect(directing.stages[1].resolvedServiceId).toBe("openai-gpt");
    expect(directing.stages[1].resolvedModelId).toBe("gpt-5.5-pro");
    expect(directing.stages[2].resolvedServiceId).toBe("google-gemini");
    expect(directing.stages[2].resolvedModelId).toBe("gemini-3.8-flash");
    expect(directing.stages[2].alternateModelId).toBe("gemini-2.5-pro");

    const localization = resolveCrossModelPipeline("dialogue-localization", state);
    expect(localization.stages[0].resolvedModelId).toBe("claude-fable-5-2");
    expect(localization.stages[1].resolvedModelId).toBe("gpt-5.5-pro");
    expect(localization.stages[2].resolvedModelId).toBe("gemini-3.8-flash");

    const continuity = resolveCrossModelPipeline("cut-continuity-qa", state);
    expect(continuity.stages[0].resolvedModelId).toBe("claude-opus-5-5");
    expect(continuity.stages[1].resolvedModelId).toBe("gpt-5.5-pro");
    expect(continuity.stages[2].resolvedModelId).toBe("gemini-2.5-pro");
  });

  it("소진되거나 안전 차단선에 도달한 2순위 서비스는 사용 가능한 다음 2순위 풀로 자동 대체한다", () => {
    const initial = createCreditCascadeState({
      webGpu: detectBrowserWebGpuSupport(null),
    });
    const afterClaudeExhausted = advanceCascadeOnExhaustion(
      initial,
      "anthropic-claude",
      "http_402",
      "2026-12-06T12:00:00.000Z",
    ).nextState;

    const pipeline = resolveCrossModelPipeline("episode-directing", afterClaudeExhausted);
    expect(pipeline.primaryActiveCount).toBe(2);
    expect(pipeline.substitutedCount).toBe(1);
    expect(pipeline.localFallbackCount).toBe(0);

    // 1단계 Anthropic Claude 소진 -> 기본 2순위 첫 가용 풀(Google Gemini)로 자동 대체
    expect(pipeline.stages[0].routeStatus).toBe("tier2-fallback");
    expect(pipeline.stages[0].resolvedTier).toBe(2);
    expect(pipeline.stages[0].resolvedServiceId).toBe("google-gemini");
    expect(pipeline.stages[0].substitutedFromServiceId).toBe("anthropic-claude");
    expect(pipeline.stages[0].substitutionReasonKo).toContain("Claude");
    expect(pipeline.stages[0].substitutionReasonKo).toContain("Gemini");

    // 2단계·3단계는 원래 모델 유지
    expect(pipeline.stages[1].routeStatus).toBe("primary");
    expect(pipeline.stages[2].routeStatus).toBe("primary");

    // 안전 차단선(90%) 도달만으로도 추가 과금 방지를 위해 자동 대체
    const cutoffState = createCreditCascadeState({
      usedPercents: { "openai-gpt": 90 },
      blockPaidOverage: true,
    });
    const cutoffPipeline = resolveCrossModelPipeline("dialogue-localization", cutoffState);
    expect(cutoffPipeline.stages[1].routeStatus).toBe("tier2-fallback");
    expect(cutoffPipeline.stages[1].resolvedServiceId).toBe("google-gemini");
  });

  it("2순위 클라우드 풀이 모두 소진되면 3단계 전체를 3순위 로컬 GPU(₩0)로 안전 전환한다", () => {
    const webGpuExhausted = createCreditCascadeState({
      exhaustedServices: DEFAULT_CREDIT_CASCADE_ORDER,
      webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
    });
    const webGpuPipeline = resolveCrossModelPipeline("cut-continuity-qa", webGpuExhausted);
    expect(webGpuPipeline.allLocalFallback).toBe(true);
    expect(webGpuPipeline.localFallbackCount).toBe(3);
    expect(webGpuPipeline.zeroPaidOverageEnforced).toBe(true);
    for (const stage of webGpuPipeline.stages) {
      expect(stage.routeStatus).toBe("tier3-local-gpu");
      expect(stage.resolvedTier).toBe(3);
      expect(stage.resolvedServiceId).toBeNull();
      expect(stage.resolvedLocalProfile?.id).toBe("webgpu-browser");
    }

    const ollamaExhausted = createCreditCascadeState({
      exhaustedServices: DEFAULT_CREDIT_CASCADE_ORDER,
      localOllamaConnected: true,
      webGpu: detectBrowserWebGpuSupport(null),
    });
    const ollamaPipeline = resolveCrossModelPipeline("episode-directing", ollamaExhausted);
    expect(ollamaPipeline.stages[0].resolvedLocalProfile?.id).toBe("ollama-local-gpu");
    expect(ollamaPipeline.stages[0].resolvedModelId).toContain("qwen2.5:14b");
  });

  it("1순위 사용자 BYOK가 활성 상태일 때 tier1ByokPriorityActive 플래그를 표시한다", () => {
    const byokState = createCreditCascadeState({
      tier1UserByok: {
        configured: true,
        providerId: "anthropic",
        providerLabelKo: "Anthropic Claude",
        modelId: "claude-opus-5-5",
        keyFingerprint: "sk-a••••1010",
        endpointUrl: "https://api.anthropic.com/v1",
        isLocalEndpoint: false,
      },
    });
    const pipeline = resolveCrossModelPipeline("episode-directing", byokState);
    expect(pipeline.tier1ByokPriorityActive).toBe(true);
  });
});

describe("credit-cross-model-optimizer — 프롬프트 캐싱 · 배치 API 배율 계산", () => {
  it("기본 1x → 배치 API 2x → 캐싱 2x~5x → 캐싱+배치 4x~10x 순서로 실효 작업량 배율을 계산한다", () => {
    const base = computeCrossModelCreditMultiplier({
      promptCachingEnabled: false,
      batchApiEnabled: false,
      presetId: "episode-directing",
    });
    expect(base.effectiveMultiplier).toBe(1);
    expect(base.rangeLabelKo).toBe("1x");
    expect(base.costReductionPercent).toBe(0);
    expect(base.estimatedCutsPerBaseBudget).toBe(10);

    const batchOnly = computeCrossModelCreditMultiplier({
      promptCachingEnabled: false,
      batchApiEnabled: true,
      presetId: "episode-directing",
    });
    expect(batchOnly.effectiveMultiplier).toBe(2);
    expect(batchOnly.rangeLabelKo).toBe("2x");
    expect(batchOnly.costReductionPercent).toBe(50);
    expect(batchOnly.estimatedCutsPerBaseBudget).toBe(20);

    const cacheOnly = computeCrossModelCreditMultiplier({
      promptCachingEnabled: true,
      batchApiEnabled: false,
      presetId: "episode-directing",
    });
    expect(cacheOnly.effectiveMultiplier).toBeGreaterThanOrEqual(2);
    expect(cacheOnly.effectiveMultiplier).toBeLessThanOrEqual(5);
    expect(cacheOnly.rangeLabelKo).toBe("2x~5x");
    expect(cacheOnly.costReductionPercent).toBeGreaterThanOrEqual(65);

    const combined = computeCrossModelCreditMultiplier({
      promptCachingEnabled: true,
      batchApiEnabled: true,
      presetId: "episode-directing",
    });
    expect(combined.effectiveMultiplier).toBeGreaterThanOrEqual(4);
    expect(combined.effectiveMultiplier).toBeLessThanOrEqual(10);
    expect(combined.rangeLabelKo).toBe("4x~10x");
    expect(combined.costReductionPercent).toBeGreaterThanOrEqual(80);
    expect(combined.estimatedCutsPerBaseBudget).toBeGreaterThan(cacheOnly.estimatedCutsPerBaseBudget);
  });

  it("모든 작업 프리셋에서 캐싱+배치 결합 배율이 4x~10x 범위 안에 안정적으로 산출된다", () => {
    for (const presetId of CROSS_MODEL_WORKFLOW_PRESET_ORDER) {
      expect(CROSS_MODEL_WORKFLOW_PRESETS[presetId].stages).toHaveLength(3);
      const summary = computeCrossModelCreditMultiplier({
        promptCachingEnabled: true,
        batchApiEnabled: true,
        presetId,
      });
      expect(summary.effectiveMultiplier).toBeGreaterThanOrEqual(4);
      expect(summary.effectiveMultiplier).toBeLessThanOrEqual(10);
      expect(summary.rangeLabelKo).toBe("4x~10x");
    }
  });
});

describe("credit-cross-model-optimizer — 만료 인지 소진 우선순위 및 D-7 경고", () => {
  it("5단계 만료 인지 소진 순서를 정확히 유지한다", () => {
    expect(BURN_RATE_BUCKET_SPECS.map((item) => item.id)).toEqual([
      "daily-free-pool",
      "monthly-expiring-subscription",
      "annual-credit-pool",
      "prepaid-retained-credit",
      "local-gpu-fallback",
    ]);
    expect(BURN_RATE_BUCKET_SPECS.map((item) => item.labelKo)).toEqual([
      "일일 리셋 무료 풀",
      "월말 만료 구독 크레딧 (GPT · Claude, 이월 불가)",
      "12개월 유효 크레딧 (Google AI Studio)",
      "선불 보유 크레딧 (Meshy)",
      "로컬 AI·GPU 폴백",
    ]);
  });

  it("월말 잔여 일수와 D-7 만료 임박 경계값을 정확히 판정한다", () => {
    expect(EXPIRING_SOON_THRESHOLD_DAYS).toBe(7);
    expect(computeDaysRemainingInMonth(new Date("2026-12-06T00:00:00.000Z"))).toBe(25);
    expect(computeDaysRemainingInMonth(new Date("2026-12-24T00:00:00.000Z"))).toBe(7);
    expect(computeDaysRemainingInMonth(new Date("2026-12-31T00:00:00.000Z"))).toBe(0);
    expect(computeDaysRemainingInMonth(new Date("2028-02-20T00:00:00.000Z"))).toBe(9);

    expect(isExpiringCreditSoon(7)).toBe(true);
    expect(isExpiringCreditSoon(0)).toBe(true);
    expect(isExpiringCreditSoon(8)).toBe(false);
    expect(isExpiringCreditSoon(-1)).toBe(false);
    expect(isExpiringCreditSoon(null)).toBe(false);
    expect(isExpiringCreditSoon(Number.NaN)).toBe(false);
  });

  it("남은 기간이 7일 이하인 만료성 크레딧을 자동 플래그하고 초과 시 경고를 해제한다", () => {
    const midMonthQueue = resolveBurnRatePriorityQueue({
      referenceDate: new Date("2026-12-06T00:00:00.000Z"),
    });
    expect(midMonthQueue.expiringSoonCount).toBe(0);
    expect(midMonthQueue.alertMessageKo).toBeNull();
    expect(midMonthQueue.buckets[1].daysRemaining).toBe(25);
    expect(midMonthQueue.buckets[1].isExpiringSoon).toBe(false);

    const monthEndQueue = resolveBurnRatePriorityQueue({
      referenceDate: new Date("2026-12-26T00:00:00.000Z"),
    });
    expect(monthEndQueue.expiringSoonCount).toBe(1);
    expect(monthEndQueue.buckets[1].daysRemaining).toBe(5);
    expect(monthEndQueue.buckets[1].isExpiringSoon).toBe(true);
    expect(monthEndQueue.buckets[1].expiryBadgeKo).toBe("만료 임박 · D-5");
    expect(monthEndQueue.alertMessageKo).toContain("월말 만료 구독 크레딧");

    const multiExpiringQueue = resolveBurnRatePriorityQueue({
      daysRemainingOverrides: {
        "monthly-expiring-subscription": 0,
        "annual-credit-pool": 7,
      },
    });
    expect(multiExpiringQueue.expiringSoonCount).toBe(2);
    expect(multiExpiringQueue.buckets[1].expiryBadgeKo).toBe("오늘 만료 · 우선 소진");
    expect(multiExpiringQueue.buckets[2].isExpiringSoon).toBe(true);
    expect(multiExpiringQueue.buckets[2].expiryBadgeKo).toBe("만료 임박 · D-7");
  });

  it("캐스케이드 풀 소진 상태를 만료 인지 큐 상태 배지에 실시간 반영한다", () => {
    const partialState = createCreditCascadeState({
      exhaustedServices: ["anthropic-claude"],
    });
    const partialQueue = resolveBurnRatePriorityQueue({
      cascadeState: partialState,
      referenceDate: new Date("2026-12-10T00:00:00.000Z"),
    });
    expect(partialQueue.buckets[1].poolAvailability).toBe("partial");
    expect(partialQueue.buckets[1].poolStatusLabelKo).toBe("1/2 남음");

    const allExhaustedState = createCreditCascadeState({
      exhaustedServices: DEFAULT_CREDIT_CASCADE_ORDER,
      webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
    });
    const exhaustedQueue = resolveBurnRatePriorityQueue({
      cascadeState: allExhaustedState,
      referenceDate: new Date("2026-12-10T00:00:00.000Z"),
    });
    expect(exhaustedQueue.buckets[0].poolAvailability).toBe("exhausted");
    expect(exhaustedQueue.buckets[1].poolAvailability).toBe("exhausted");
    expect(exhaustedQueue.buckets[2].poolAvailability).toBe("exhausted");
    expect(exhaustedQueue.buckets[4].poolAvailability).toBe("active");
    expect(exhaustedQueue.buckets[4].poolStatusLabelKo).toContain("WebGPU 브라우저");
  });
});
