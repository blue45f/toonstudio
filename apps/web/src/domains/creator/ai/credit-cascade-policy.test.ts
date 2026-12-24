import { describe, expect, it, vi } from "vitest";

import { findJosaMarks } from "@/shared/lib/josa-mark-diagnostics";

import {
  CREDIT_CASCADE_SERVICES,
  CREDIT_CASCADE_STORAGE_KEY,
  DEFAULT_CREDIT_CASCADE_ORDER,
  LOCAL_GPU_TIER_PROFILES,
  LOCAL_GPU_VRAM_GUIDES,
  advanceCascadeOnExhaustion,
  clampSafetyCutoffPercent,
  createCreditCascadeState,
  detectBrowserWebGpuSupport,
  extractCreditCascadePreferences,
  loadCreditCascadePreferences,
  reorderCreditService,
  resetCreditCascadeExhaustion,
  resolveThreeTierExecutionPlan,
  saveCreditCascadePreferences,
  setCreditServiceSafetyCutoff,
  type CreditCascadeServiceId,
} from "./credit-cascade-policy";
import {
  CLOUD_BYOK_ENDPOINT_SPECS,
  CLOUD_BYOK_TIER_ORDER,
  describeByokForCreditCascade,
  isLocalOllamaByok,
} from "./personal-inference-byok";

describe("credit-cascade-policy — 3단계 실행 계획 및 추가 과금 차단", () => {
  it("사용자 API 키(Tier 1)가 연결되어 있으면 최우선으로 선택하고 2순위 풀을 예비로 유지한다", () => {
    const state = createCreditCascadeState({
      tier1UserByok: {
        configured: true,
        providerId: "anthropic",
        providerLabelKo: "Anthropic Claude",
        modelId: "claude-sonnet-4-5",
        keyFingerprint: "sk-a••••9912",
        endpointUrl: "https://api.anthropic.com/v1",
        isLocalEndpoint: false,
      },
      webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
    });

    const plan = resolveThreeTierExecutionPlan(state);

    expect(plan.activeTier).toBe(1);
    expect(plan.activeProviderLabelKo).toBe("Anthropic Claude");
    expect(plan.activeModelId).toBe("claude-sonnet-4-5");
    expect(plan.activeServiceId).toBeNull();
    expect(plan.zeroPaidOverageEnforced).toBe(true);
    expect(plan.availableTier2Count).toBe(6);
    expect(plan.tierSummaries[0].status).toBe("active");
    expect(plan.tierSummaries[1].status).toBe("standby");
    expect(plan.tierSummaries[2].status).toBe("standby");
  });

  it("사용자 키가 없으면 2순위 기본 순서대로 Google Gemini 최상위 모델부터 선택한다", () => {
    const state = createCreditCascadeState({
      webGpu: detectBrowserWebGpuSupport(null),
    });

    const plan = resolveThreeTierExecutionPlan(state);

    expect(plan.activeTier).toBe(2);
    expect(plan.activeServiceId).toBe("google-gemini");
    expect(plan.activeModelId).toBe(CREDIT_CASCADE_SERVICES["google-gemini"].bestQualityModel);
    expect(plan.safetyCutoffPercent).toBe(90);
    expect(plan.nextFallbackLabelKo).toContain("Anthropic Claude");
  });

  it("다음 순서가 영문 이름이어도 안내에 두 벌 조사가 남지 않는다", () => {
    const order: readonly CreditCascadeServiceId[] = ["google-gemini", "anthropic-claude"];
    const state = createCreditCascadeState({ webGpu: detectBrowserWebGpuSupport(null), tier2Order: order });
    const withOwnKey = createCreditCascadeState({
      webGpu: detectBrowserWebGpuSupport(null), tier2Order: ["anthropic-claude", "google-gemini"],
      tier1UserByok: {
        configured: true, providerId: "openai", providerLabelKo: "OpenAI", modelId: "gpt", keyFingerprint: "sk-••••1",
        endpointUrl: "https://api.openai.com/v1", isLocalEndpoint: false,
      },
    });
    const advanced = advanceCascadeOnExhaustion(state, "google-gemini", "quota_exhausted", "2026-12-24T00:00:00.000Z");
    const copies = [resolveThreeTierExecutionPlan(state).sublineKo, resolveThreeTierExecutionPlan(withOwnKey).sublineKo, advanced.transition.summaryKo];
    for (const copy of copies) {
      expect(copy).toMatch(/Claude.* 쪽으로/u);
      expect(findJosaMarks(copy), copy).toEqual([]);
    }
  });

  it("안전 차단선(90%)에 도달한 서비스는 exhausted 플래그가 없어도 추가 과금 방지를 위해 건너뛴다", () => {
    const state = createCreditCascadeState({
      usedPercents: {
        "google-gemini": 90,
        "anthropic-claude": 92,
      },
      blockPaidOverage: true,
    });

    const plan = resolveThreeTierExecutionPlan(state);

    expect(plan.activeTier).toBe(2);
    expect(plan.activeServiceId).toBe("openai-gpt");
    expect(plan.availableTier2Count).toBe(4);
  });

  it("2순위 전체 풀 소진 시 402/429/safety_cutoff를 거쳐 3순위 로컬 GPU로 자동 전환한다", () => {
    let state = createCreditCascadeState({
      webGpu: detectBrowserWebGpuSupport({ gpu: { requestAdapter: vi.fn() } }),
    });

    const expectedSequence: readonly { id: CreditCascadeServiceId; reason: "http_429" | "http_402" | "safety_cutoff" | "quota_exhausted" }[] = [
      { id: "google-gemini", reason: "http_429" },
      { id: "anthropic-claude", reason: "http_402" },
      { id: "openai-gpt", reason: "safety_cutoff" },
      { id: "cloudflare-free", reason: "quota_exhausted" },
      { id: "groq-free", reason: "http_429" },
      { id: "openrouter-free", reason: "quota_exhausted" },
    ];

    for (let i = 0; i < expectedSequence.length; i += 1) {
      const step = expectedSequence[i];
      if (!step) throw new Error("missing step");
      const result = advanceCascadeOnExhaustion(state, step.id, step.reason, "2026-12-06T10:00:00.000Z");
      state = result.nextState;

      expect(result.transition.blockedPaidOverage).toBe(true);
      expect(result.nextState.tier2Pools[step.id].exhausted).toBe(true);
      expect(result.nextState.tier2Pools[step.id].exhaustedReason).toBe(step.reason);

      if (i < expectedSequence.length - 1) {
        const nextExpected = expectedSequence[i + 1];
        expect(result.transitionedToTier3).toBe(false);
        expect(result.nextPlan.activeTier).toBe(2);
        expect(result.nextPlan.activeServiceId).toBe(nextExpected?.id);
      } else {
        expect(result.transitionedToTier3).toBe(true);
        expect(result.nextPlan.activeTier).toBe(3);
        expect(result.nextPlan.activeLocalProfile?.id).toBe("webgpu-browser");
        expect(result.nextPlan.allCloudExhausted).toBe(true);
        expect(result.nextPlan.zeroPaidOverageEnforced).toBe(true);
      }
    }
  });

  it("3순위 로컬 전환 시 Ollama > ComfyUI > WebGPU > 결정론 로컬 코치 우선순위를 따른다", () => {
    const allExhausted = DEFAULT_CREDIT_CASCADE_ORDER;

    const ollamaPlan = resolveThreeTierExecutionPlan(
      createCreditCascadeState({
        exhaustedServices: allExhausted,
        localOllamaConnected: true,
        localComfyUiConnected: true,
        webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
      }),
    );
    expect(ollamaPlan.activeTier).toBe(3);
    expect(ollamaPlan.activeLocalProfile?.id).toBe("ollama-local-gpu");

    const comfyPlan = resolveThreeTierExecutionPlan(
      createCreditCascadeState({
        exhaustedServices: allExhausted,
        localOllamaConnected: false,
        localComfyUiConnected: true,
        webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
      }),
    );
    expect(comfyPlan.activeLocalProfile?.id).toBe("comfyui-local-gpu");

    const webGpuPlan = resolveThreeTierExecutionPlan(
      createCreditCascadeState({
        exhaustedServices: allExhausted,
        localOllamaConnected: false,
        localComfyUiConnected: false,
        webGpu: detectBrowserWebGpuSupport({ gpu: {} }),
      }),
    );
    expect(webGpuPlan.activeLocalProfile?.id).toBe("webgpu-browser");

    const coachPlan = resolveThreeTierExecutionPlan(
      createCreditCascadeState({
        exhaustedServices: allExhausted,
        localOllamaConnected: false,
        localComfyUiConnected: false,
        webGpu: detectBrowserWebGpuSupport(null),
      }),
    );
    expect(coachPlan.activeLocalProfile?.id).toBe("deterministic-local");
    expect(coachPlan.activeModelId).toBe(LOCAL_GPU_TIER_PROFILES["deterministic-local"].recommendedModel);
  });

  it("우선순위 재정렬, 차단선 조정, 소진 초기화를 순수 함수로 처리한다", () => {
    const movedUp = reorderCreditService(DEFAULT_CREDIT_CASCADE_ORDER, "anthropic-claude", "up");
    expect(movedUp[0]).toBe("anthropic-claude");
    expect(movedUp[1]).toBe("google-gemini");

    // 경계(맨 위/맨 아래)에서는 순서가 유지된다
    expect(reorderCreditService(movedUp, "anthropic-claude", "up")).toEqual(movedUp);
    expect(reorderCreditService(movedUp, "openrouter-free", "down")).toEqual(movedUp);

    const reorderedState = createCreditCascadeState({ tier2Order: movedUp });
    expect(resolveThreeTierExecutionPlan(reorderedState).activeServiceId).toBe("anthropic-claude");

    // 안전 차단선은 [50, 95] 범위로 제한해 100% 유료 초과를 막는다
    expect(clampSafetyCutoffPercent(100)).toBe(95);
    expect(clampSafetyCutoffPercent(20)).toBe(50);
    expect(clampSafetyCutoffPercent(Number.NaN)).toBe(90);

    const usedState = createCreditCascadeState({ usedPercents: { "google-gemini": 82 } });
    const tightened = setCreditServiceSafetyCutoff(usedState, "google-gemini", 80);
    expect(tightened.tier2Pools["google-gemini"].safetyCutoffPercent).toBe(80);
    expect(tightened.tier2Pools["google-gemini"].exhausted).toBe(true);
    expect(tightened.tier2Pools["google-gemini"].exhaustedReason).toBe("safety_cutoff");

    const restored = resetCreditCascadeExhaustion(tightened);
    expect(restored.tier2Pools["google-gemini"].exhausted).toBe(false);
    expect(restored.tier2Pools["google-gemini"].usedPercent).toBe(0);
    expect(restored.lastTransition).toBeNull();
  });

  it("WebGPU 프로브가 SSR/jsdom/지원 환경 모두에서 예외 없이 동작하고 VRAM 가이드를 제공한다", () => {
    expect(detectBrowserWebGpuSupport(null).supported).toBe(false);
    expect(detectBrowserWebGpuSupport({}).supported).toBe(false);
    expect(detectBrowserWebGpuSupport({ gpu: {} }).supported).toBe(true);
    expect(LOCAL_GPU_VRAM_GUIDES.map((g) => g.id)).toEqual(["8gb", "12gb", "24gb-plus"]);
  });

  it("localStorage 저장·복원 시 손상된 JSON과 QuotaExceededError를 안전하게 방어한다", () => {
    const store = new Map<string, string>();
    const memoryStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    };

    const customState = createCreditCascadeState({
      tier2Order: ["openai-gpt", "google-gemini", "anthropic-claude", "cloudflare-free", "groq-free", "openrouter-free"],
      safetyCutoffs: { "openai-gpt": 85 },
      exhaustedServices: ["groq-free"],
      preferredVramTier: "24gb-plus",
    });

    expect(saveCreditCascadePreferences(extractCreditCascadePreferences(customState), memoryStorage)).toBe(true);
    const loaded = loadCreditCascadePreferences(memoryStorage);
    expect(loaded.tier2Order[0]).toBe("openai-gpt");
    expect(loaded.safetyCutoffs["openai-gpt"]).toBe(85);
    expect(loaded.exhaustedServices).toEqual(["groq-free"]);
    expect(loaded.preferredVramTier).toBe("24gb-plus");

    // 손상된 JSON 및 알 수 없는 ID 복구
    store.set(CREDIT_CASCADE_STORAGE_KEY, "{broken-json");
    const recoveredCorrupt = loadCreditCascadePreferences(memoryStorage);
    expect(recoveredCorrupt.tier2Order).toEqual(DEFAULT_CREDIT_CASCADE_ORDER);

    store.set(
      CREDIT_CASCADE_STORAGE_KEY,
      JSON.stringify({
        tier2Order: ["invalid-provider", "groq-free"],
        safetyCutoffs: { "groq-free": 120, "google-gemini": 10 },
        exhaustedServices: ["unknown", "openai-gpt"],
        preferredVramTier: "999gb",
      }),
    );
    const sanitized = loadCreditCascadePreferences(memoryStorage);
    expect(sanitized.tier2Order[0]).toBe("groq-free");
    expect(sanitized.tier2Order).toHaveLength(6);
    expect(sanitized.safetyCutoffs["groq-free"]).toBe(95);
    expect(sanitized.safetyCutoffs["google-gemini"]).toBe(50);
    expect(sanitized.exhaustedServices).toEqual(["openai-gpt"]);
    expect(sanitized.preferredVramTier).toBe("12gb");

    // 저장 거부(QuotaExceededError) 시 false 반환
    const throwingStorage: Pick<Storage, "setItem"> = {
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(saveCreditCascadePreferences(loaded, throwingStorage)).toBe(false);
    expect(saveCreditCascadePreferences(loaded, null)).toBe(false);
    expect(loadCreditCascadePreferences(null).tier2Order).toEqual(DEFAULT_CREDIT_CASCADE_ORDER);
  });

  it("personal-inference-byok 메타데이터와 3단계 캐스케이드 바인딩이 정확히 연결된다", () => {
    expect(CLOUD_BYOK_TIER_ORDER).toEqual(["gemini", "anthropic", "openai", "openrouter"]);
    expect(CLOUD_BYOK_ENDPOINT_SPECS.gemini.cascadeServiceId).toBe("google-gemini");
    expect(CLOUD_BYOK_ENDPOINT_SPECS.anthropic.cascadeServiceId).toBe("anthropic-claude");
    expect(CLOUD_BYOK_ENDPOINT_SPECS.openai.cascadeServiceId).toBe("openai-gpt");
    expect(CLOUD_BYOK_ENDPOINT_SPECS.openrouter.cascadeServiceId).toBe("openrouter-free");

    const cloudBinding = describeByokForCreditCascade({
      providerId: "openai",
      configured: true,
      keyFingerprint: "sk-p••••1234",
      endpointUrl: "https://api.openai.com/v1",
      modelOverride: "gpt-4.1",
    });
    expect(cloudBinding).toMatchObject({
      configured: true,
      providerId: "openai",
      providerLabelKo: "OpenAI GPT",
      modelId: "gpt-4.1",
      isLocalEndpoint: false,
    });

    const ollamaState = {
      providerId: "ollama" as const,
      configured: true,
      keyFingerprint: "local(127.0.0.1:11434)",
      endpointUrl: "http://127.0.0.1:11434",
      modelOverride: "qwen2.5:14b",
    };
    expect(isLocalOllamaByok(ollamaState)).toBe(true);
    expect(describeByokForCreditCascade(ollamaState)).toBeNull();
  });
});
