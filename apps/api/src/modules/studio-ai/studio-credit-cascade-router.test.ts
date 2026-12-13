import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import {
  buildLocalGpuHandoffPlan,
  classifyCreditExhaustionFailure,
  CREDIT_CASCADE_CLOUD_POOL_ORDER,
  LOCAL_GPU_FALLBACK_ORDER,
  planCreditCascadeRoute,
  recommendLocalGpuTier,
  StudioCreditCascadeRouter,
  validateCreditCascadePlanInput,
  type CreditCascadeCloudPoolId,
} from "./studio-credit-cascade-router";

const BASE_NOW_MS = Date.parse("2026-12-06T10:30:00.000Z");
const NEXT_UTC_MIDNIGHT_ISO = "2026-12-07T00:00:00.000Z";

function allCloudPoolsConfiguredEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: "production",
    STUDIO_AI_FREE_POOL_ENABLED: "true",
    STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: "true",
    STUDIO_AI_FREE_GEMINI_API_KEY: "secret-gemini-key-001",
    STUDIO_AI_FREE_GEMINI_CONFIRMED: "true",
    STUDIO_AI_ANTHROPIC_API_KEY: "secret-anthropic-key-002",
    OPENAI_API_KEY: "secret-openai-key-003",
    STUDIO_AI_FREE_OPENAI_CONFIRMED: "true",
    STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN: "secret-cloudflare-token-004",
    STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED: "true",
    STUDIO_AI_FREE_GROQ_API_KEY: "secret-groq-key-005",
    STUDIO_AI_FREE_GROQ_CONFIRMED: "true",
    STUDIO_AI_FREE_QWEN_WORKSPACE_ID: "workspace_qwen_006",
    STUDIO_AI_FREE_QWEN_API_KEY: "secret-qwen-key-006",
    STUDIO_AI_FREE_QWEN_CONFIRMED: "true",
    STUDIO_AI_FREE_SAMBANOVA_API_KEY: "secret-sambanova-key-007",
    STUDIO_AI_FREE_SAMBANOVA_CONFIRMED: "true",
    STUDIO_AI_FREE_ZAI_API_KEY: "secret-zai-key-008",
    STUDIO_AI_FREE_ZAI_CONFIRMED: "true",
    STUDIO_AI_FREE_MISTRAL_API_KEY: "secret-mistral-key-009",
    STUDIO_AI_FREE_MISTRAL_CONFIRMED: "true",
    STUDIO_AI_FREE_OPENROUTER_API_KEY: "secret-openrouter-key-010",
    STUDIO_AI_FREE_OPENROUTER_CONFIRMED: "true",
    STUDIO_AI_FREE_SILICONFLOW_API_KEY: "secret-siliconflow-key-011",
    STUDIO_AI_FREE_SILICONFLOW_CONFIRMED: "true",
    ...overrides,
  };
}

describe("StudioCreditCascadeRouter — 3단계 크레딧 소진 워터폴", () => {
  it("Tier 1 사용자 개인 API 키(BYOK)를 설정 순서대로 최우선 선택하고 예산·소진 시 다음 키 → Tier 2로 자동 전환한다", () => {
    const env = allCloudPoolsConfiguredEnv();
    const router = new StudioCreditCascadeRouter();

    const primaryPlan = router.planCreditCascadeRoute(
      {
        taskKind: "chat",
        userByokProviders: ["anthropic", "gemini"],
      },
      { env, nowMs: BASE_NOW_MS },
    );

    expect(primaryPlan.activeTier).toBe("tier1-user-byok");
    expect(primaryPlan.selectedRoute).toMatchObject({
      tier: "tier1-user-byok",
      providerId: "anthropic",
      executionSide: "client-byok",
      status: "selected",
      budgetGuard: { safetyCutoffPct: 90, dailyBudgetUsedPct: 0, rateLimitRpm: 30 },
    });
    expect(primaryPlan.nextFallback).toMatchObject({
      tier: "tier1-user-byok",
      providerId: "gemini",
      status: "standby",
    });
    expect(primaryPlan.localGpuHandoff.activated).toBe(false);
    expect(primaryPlan.invariants).toMatchObject({
      paidOverageBlocked: true,
      serverLocalhostProhibited: true,
      zeroOverageGuaranteed: true,
    });

    // 1순위 BYOK가 일일 예산 가드(90%)에 도달하면 2순위 BYOK로 전환한다.
    const budgetGuardPlan = router.planCreditCascadeRoute(
      {
        taskKind: "chat",
        userByokDescriptors: [
          { provider: "anthropic", configured: true, dailyBudgetUsedPct: 92, safetyCutoffPct: 90 },
          { provider: "gemini", configured: true, dailyBudgetUsedPct: 10, rateLimitRpm: 45 },
        ],
      },
      { env, nowMs: BASE_NOW_MS },
    );
    expect(budgetGuardPlan.activeTier).toBe("tier1-user-byok");
    expect(budgetGuardPlan.selectedRoute.providerId).toBe("gemini");
    expect(budgetGuardPlan.waterfall[0]).toMatchObject({
      providerId: "anthropic",
      status: "exhausted",
      reasonCode: "byok_budget_guard_cutoff",
    });

    // 모든 BYOK가 소진되면 자동으로 Tier 2 1순위(gemini)로 전환한다.
    const cascadeToTier2 = router.planCreditCascadeRoute(
      {
        taskKind: "chat",
        userByokProviders: ["anthropic", "gemini"],
        exhaustedByokProviders: ["anthropic"],
        exhaustedProviders: ["byok:gemini"],
      },
      { env, nowMs: BASE_NOW_MS },
    );
    expect(cascadeToTier2.activeTier).toBe("tier2-cloud-pool");
    expect(cascadeToTier2.selectedRoute).toMatchObject({
      tier: "tier2-cloud-pool",
      providerId: "gemini",
      model: "gemini-3.8-flash",
      status: "selected",
    });
    expect(cascadeToTier2.nextFallback).toMatchObject({
      tier: "tier2-cloud-pool",
      providerId: "anthropic",
      status: "standby",
    });
  });

  it("Tier 2 클라우드 풀 11종은 품질 우선순위 순서대로 402/429·할당량 소진·안전선 차단 시 자동 페일오버한다", () => {
    const env = allCloudPoolsConfiguredEnv();
    const router = new StudioCreditCascadeRouter();

    const status = router.getCreditCascadeStatus({ env, nowMs: BASE_NOW_MS });
    expect(status.tier2CloudPool.defaultOrder).toEqual([...CREDIT_CASCADE_CLOUD_POOL_ORDER]);
    expect(status.tier2CloudPool.activePoolIds).toEqual([...CREDIT_CASCADE_CLOUD_POOL_ORDER]);
    expect(status.paidOverageBlocked).toBe(true);
    expect(status.serverLocalhostProhibited).toBe(true);

    // 11개 풀을 순서대로 소진시키며 매 단계 다음 품질 풀로 정확히 전환되는지 확인한다.
    const exhaustionReasons = [
      "http_402",
      "billing_hard_limit",
      "insufficient_quota",
      "safety_cutoff",
      "http_429",
      "insufficient_quota",
      "http_429",
      "http_402",
      "safety_cutoff",
      "http_429",
      "insufficient_quota",
    ] as const;

    for (let index = 0; index < CREDIT_CASCADE_CLOUD_POOL_ORDER.length; index += 1) {
      const expectedPool = CREDIT_CASCADE_CLOUD_POOL_ORDER[index];
      const plan = router.planCreditCascadeRoute({ taskKind: "chat" }, { env, nowMs: BASE_NOW_MS });
      expect(plan.activeTier).toBe("tier2-cloud-pool");
      expect(plan.selectedRoute.providerId).toBe(expectedPool);

      const marked = router.markExhaustedUntilUtcMidnight(expectedPool, exhaustionReasons[index], BASE_NOW_MS);
      expect(marked.blockedUntilUtc).toBe(NEXT_UTC_MIDNIGHT_ISO);
    }

    // 11개 클라우드 풀이 모두 소진되면 Tier 3 로컬 GPU 핸드오프로 자동 진입한다.
    const tier3Plan = router.planCreditCascadeRoute(
      {
        taskKind: "chat",
        localGpu: { webGpuAvailable: true, vramGb: 8, ollamaReachableFromClient: true },
      },
      { env, nowMs: BASE_NOW_MS },
    );
    expect(tier3Plan.activeTier).toBe("tier3-local-gpu");
    expect(tier3Plan.selectedRoute).toMatchObject({
      tier: "tier3-local-gpu",
      providerId: "webgpu-browser",
      lane: "webgpu",
      executionSide: "client-direct",
    });
    expect(tier3Plan.nextFallback).toMatchObject({
      tier: "tier3-local-gpu",
      providerId: "ollama-local-gpu",
      lane: "local-llm-gpu",
    });
    expect(tier3Plan.localGpuHandoff).toMatchObject({
      activated: true,
      serverLocalhostProhibited: true,
      reasonCode: "all_cloud_pools_exhausted",
      selectedTargetId: "webgpu-browser",
      selectedLane: "webgpu",
    });

    // UTC 자정 이후에는 일일 소진 차단이 자동 해제되어 다시 gemini가 1순위로 복구된다.
    const afterMidnightMs = Date.parse("2026-12-07T00:00:01.000Z");
    const recoveredPlan = router.planCreditCascadeRoute({ taskKind: "chat" }, { env, nowMs: afterMidnightMs });
    expect(recoveredPlan.activeTier).toBe("tier2-cloud-pool");
    expect(recoveredPlan.selectedRoute.providerId).toBe("gemini");
  });

  it("일일 90% 안전선(요청·토큰·Cloudflare 10,000 Neurons) 및 Anthropic 월간 상한 도달 시 즉시 fail-closed 차단한다", () => {
    const env = allCloudPoolsConfiguredEnv({
      STUDIO_AI_PREMIUM_GLOBAL_DAILY_REQUEST_LIMIT: "100",
      STUDIO_AI_PREMIUM_GLOBAL_MONTHLY_REQUEST_LIMIT: "120",
      STUDIO_FREE_AI_GEMINI_DAILY_REQUEST_CAP: "10",
    });
    const router = new StudioCreditCascadeRouter();

    // Gemini: 일일 10회 × 90% = 9회 도달 시 safety_cutoff 발동
    const geminiLow = router.recordPoolUsage("gemini", { requests: 8, tokens: 1_000 }, env, BASE_NOW_MS);
    expect(geminiLow.safetyCutoffTriggered).toBe(false);
    const geminiCutoff = router.recordPoolUsage("gemini", { requests: 1, tokens: 500 }, env, BASE_NOW_MS);
    expect(geminiCutoff.safetyCutoffTriggered).toBe(true);
    expect(geminiCutoff.blockedUntilUtc).toBe(NEXT_UTC_MIDNIGHT_ISO);
    expect(router.isPoolExhausted("gemini", BASE_NOW_MS)).toMatchObject({
      exhausted: true,
      reason: "safety_cutoff",
    });

    // Cloudflare: 10,000 Neurons/일 × 90% = 9,000 Neurons 도달 시 safety_cutoff 발동
    const cfCutoff = router.recordPoolUsage("cloudflare", { requests: 1, neurons: 9_000 }, env, BASE_NOW_MS);
    expect(cfCutoff.safetyCutoffTriggered).toBe(true);
    expect(router.isPoolExhausted("cloudflare", BASE_NOW_MS)).toMatchObject({
      exhausted: true,
      reason: "safety_cutoff",
    });

    // Anthropic: 일일 한도(90회)를 넘지 않더라도 월간 상한(120 × 90% = 108회)에 도달하면 월말까지 차단한다.
    const day1 = Date.parse("2026-12-05T12:00:00.000Z");
    const day2 = Date.parse("2026-12-06T12:00:00.000Z");
    expect(router.recordPoolUsage("anthropic", { requests: 60 }, env, day1).safetyCutoffTriggered).toBe(false);
    const anthropicMonthly = router.recordPoolUsage("anthropic", { requests: 48 }, env, day2);
    expect(anthropicMonthly.safetyCutoffTriggered).toBe(true);
    expect(anthropicMonthly.blockedUntilUtc).toBe("2027-01-01T00:00:00.000Z");
  });

  it("업스트림 오류 분류기는 402/429·insufficient_quota·billing_hard_limit만 차단하고 일시적 5xx는 오탐 차단하지 않는다", () => {
    expect(classifyCreditExhaustionFailure(402, "")).toBe("http_402");
    expect(classifyCreditExhaustionFailure(429, "rate limit exceeded")).toBe("http_429");
    expect(classifyCreditExhaustionFailure(429, '{"error":{"code":"insufficient_quota"}}')).toBe("insufficient_quota");
    expect(classifyCreditExhaustionFailure(400, '{"error":{"code":"billing_hard_limit"}}')).toBe("billing_hard_limit");
    expect(classifyCreditExhaustionFailure(403, '{"code":"AllocationQuota.FreeTierOnly"}')).toBe("insufficient_quota");
    expect(classifyCreditExhaustionFailure(403, '{"errors":[{"code":5035}]}')).toBe("insufficient_quota");
    expect(classifyCreditExhaustionFailure(503, "upstream temporarily unavailable")).toBeNull();

    const router = new StudioCreditCascadeRouter();
    expect(router.recordUpstreamFailure("openai", 503, "service unavailable", BASE_NOW_MS)).toEqual({
      exhausted: false,
      reason: null,
      blockedUntilUtc: null,
    });
    expect(router.isPoolExhausted("openai", BASE_NOW_MS).exhausted).toBe(false);

    const locked = router.recordUpstreamFailure("openai", 429, "insufficient_quota", BASE_NOW_MS);
    expect(locked).toEqual({
      exhausted: true,
      reason: "insufficient_quota",
      blockedUntilUtc: NEXT_UTC_MIDNIGHT_ISO,
    });
  });

  it("허용 목록 밖 유료 모델·종료 모델·미확인 계정·원고 보호 미동의 무료 티어는 fail-closed로 차단한다", () => {
    // 1. 유료·종료 모델 override 차단
    const paidOverrideEnv = allCloudPoolsConfiguredEnv({
      STUDIO_AI_FREE_GEMINI_MODEL: "gemini-2.5-pro",
      STUDIO_AI_ANTHROPIC_MODEL: "claude-unapproved-99",
      OPENAI_MODEL: "gpt-4.1-nano",
      STUDIO_AI_FREE_CLOUDFLARE_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      STUDIO_AI_FREE_OPENROUTER_MODEL: "openai/gpt-4o",
    });
    const paidPlan = planCreditCascadeRoute({ taskKind: "chat" }, { env: paidOverrideEnv, nowMs: BASE_NOW_MS });
    expect(paidPlan.selectedRoute.providerId).toBe("groq");
    const byId = new Map(paidPlan.waterfall.map((step) => [step.providerId, step]));
    expect(byId.get("gemini")).toMatchObject({ status: "blocked", reasonCode: "paid_model_blocked" });
    expect(byId.get("anthropic")).toMatchObject({ status: "blocked", reasonCode: "paid_model_blocked" });
    expect(byId.get("openai")).toMatchObject({ status: "blocked", reasonCode: "retired_model_blocked" });
    expect(byId.get("cloudflare")).toMatchObject({ status: "blocked", reasonCode: "paid_model_blocked" });
    expect(byId.get("openrouter")).toMatchObject({ status: "blocked", reasonCode: "paid_model_blocked" });

    // 2. 원고 보호 기본 모드(STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS 미설정): no-training 풀만 활성
    const safeOnlyEnv = allCloudPoolsConfiguredEnv({
      STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: undefined,
    });
    const safePlan = planCreditCascadeRoute({ taskKind: "chat" }, { env: safeOnlyEnv, nowMs: BASE_NOW_MS });
    expect(safePlan.trainingProvidersAllowed).toBe(false);
    expect(safePlan.selectedRoute.providerId).toBe("anthropic");
    expect(safePlan.nextFallback?.providerId).toBe("cloudflare");
    expect(safePlan.waterfall.find((step) => step.providerId === "gemini")).toMatchObject({
      status: "blocked",
      reasonCode: "training_consent_required",
    });

    // 3. 무료 자격 미확인(CONFIRMED 누락) 계정은 차단
    const unconfirmedEnv = allCloudPoolsConfiguredEnv({
      STUDIO_AI_FREE_GEMINI_CONFIRMED: undefined,
      STUDIO_AI_ANTHROPIC_API_KEY: undefined,
      STUDIO_AI_FREE_OPENAI_CONFIRMED: undefined,
    });
    const unconfirmedPlan = planCreditCascadeRoute({ taskKind: "chat" }, { env: unconfirmedEnv, nowMs: BASE_NOW_MS });
    expect(unconfirmedPlan.selectedRoute.providerId).toBe("cloudflare");
    expect(unconfirmedPlan.waterfall.find((step) => step.providerId === "gemini")).toMatchObject({
      status: "blocked",
      reasonCode: "free_billing_unconfirmed",
    });
    // 4. STUDIO_AI_PREMIUM_ALLOWED_MODELS 오타(유효 모델 0건) 또는 명시 제한 시 기본 모델 우회 없이 fail-closed 차단
    const restrictedAllowlistEnv = allCloudPoolsConfiguredEnv({
      STUDIO_AI_PREMIUM_ALLOWED_MODELS: "claude-haiku-5-5",
      STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: "true",
    });
    const restrictedPlan = planCreditCascadeRoute({ taskKind: "chat" }, { env: restrictedAllowlistEnv, nowMs: BASE_NOW_MS });
    expect(restrictedPlan.waterfall.find((step) => step.providerId === "anthropic")).toMatchObject({
      status: "blocked",
      reasonCode: "paid_model_blocked",
    });

    const typoAllowlistEnv = allCloudPoolsConfiguredEnv({
      STUDIO_AI_PREMIUM_ALLOWED_MODELS: "nonexistent-typo-model",
      STUDIO_AI_ANTHROPIC_MODEL: "claude-sonnet-5-5",
      STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS: "true",
    });
    const typoPlan = planCreditCascadeRoute({ taskKind: "chat" }, { env: typoAllowlistEnv, nowMs: BASE_NOW_MS });
    expect(typoPlan.waterfall.find((step) => step.providerId === "anthropic")).toMatchObject({
      status: "blocked",
      reasonCode: "paid_model_blocked",
    });

    // 5. 신규 키에서 HTTP 200 검증된 Google AI Studio 무료 모델(gemini-3.5-flash-lite, gemma-4-31b-it) 허용
    for (const verifiedFreeGeminiModel of ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemma-4-31b-it"]) {
      const geminiVerifiedPlan = planCreditCascadeRoute(
        { taskKind: "chat" },
        {
          env: allCloudPoolsConfiguredEnv({ STUDIO_AI_FREE_GEMINI_MODEL: verifiedFreeGeminiModel }),
          nowMs: BASE_NOW_MS,
        },
      );
      expect(geminiVerifiedPlan.selectedRoute).toMatchObject({
        providerId: "gemini",
        model: verifiedFreeGeminiModel,
      });
    }
  });

  it("모달리티 작업(vision·embedding·image-generation·transcription)과 preferredServiceOrder에 맞춰 풀을 정확히 고른다", () => {
    const env = allCloudPoolsConfiguredEnv();

    const visionPlan = planCreditCascadeRoute(
      { taskKind: "vision", preferredServiceOrder: ["groq", "gemini"] },
      { env, nowMs: BASE_NOW_MS },
    );
    expect(visionPlan.selectedRoute).toMatchObject({
      tier: "tier2-cloud-pool",
      providerId: "groq",
      model: "qwen/qwen3.8-27b",
    });
    expect(visionPlan.nextFallback).toMatchObject({
      tier: "tier2-cloud-pool",
      providerId: "gemini",
      model: "gemini-3.8-flash",
    });

    const embeddingPlan = planCreditCascadeRoute({ taskKind: "embedding" }, { env, nowMs: BASE_NOW_MS });
    expect(embeddingPlan.selectedRoute).toMatchObject({
      providerId: "gemini",
      model: "gemini-embedding-001",
    });
    expect(embeddingPlan.nextFallback).toMatchObject({
      providerId: "cloudflare",
      model: "@cf/baai/bge-m3",
    });

    const imagePlan = planCreditCascadeRoute({ taskKind: "image-generation" }, { env, nowMs: BASE_NOW_MS });
    expect(imagePlan.selectedRoute).toMatchObject({
      providerId: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
    });

    const transcriptionPlan = planCreditCascadeRoute({ taskKind: "transcription" }, { env, nowMs: BASE_NOW_MS });
    expect(transcriptionPlan.selectedRoute).toMatchObject({
      providerId: "groq",
      model: "whisper-large-v3",
    });
  });

  it("Tier 3 로컬 GPU 핸드오프는 VRAM별 양자화 등급과 4단계 클라이언트 직접 실행 순서를 정확히 계산한다", () => {
    expect(recommendLocalGpuTier({ vramGb: 24 })).toMatchObject({ vramTier: "24gb-plus", quantization: "Q8_0 / FP16" });
    expect(recommendLocalGpuTier({ vramGb: 16 })).toMatchObject({ vramTier: "16gb", quantization: "Q6_K / Q8_0" });
    expect(recommendLocalGpuTier({ vramGb: 12 })).toMatchObject({ vramTier: "12gb", quantization: "Q4_K_M / Q5_K_M" });
    expect(recommendLocalGpuTier({ vramGb: 8 })).toMatchObject({ vramTier: "8gb", quantization: "Q4_K_M" });
    expect(recommendLocalGpuTier({ vramGb: 4 })).toMatchObject({ vramTier: "4gb", quantization: "Q4_0 / Q4_K_S" });
    expect(recommendLocalGpuTier({ vramGb: 0 })).toMatchObject({
      vramTier: "cpu-or-zero-vram",
      quantization: "none-deterministic",
    });
    // Apple Silicon 통합 메모리 32GB -> 20GB 유효 VRAM -> 16gb 등급
    expect(recommendLocalGpuTier({ unifiedMemoryGb: 32 })).toMatchObject({
      vramTier: "16gb",
      effectiveVramGb: 20,
    });

    // WebGPU 불가 + Ollama 로컬 GPU 가능 -> ollama-local-gpu 선택
    const ollamaHandoff = buildLocalGpuHandoffPlan(
      "chat",
      { webGpuAvailable: false, ollamaReachableFromClient: true, vramGb: 12 },
      "all_cloud_pools_exhausted",
      true,
    );
    expect(ollamaHandoff.targets.map((target) => target.id)).toEqual([...LOCAL_GPU_FALLBACK_ORDER]);
    expect(ollamaHandoff.selectedTargetId).toBe("ollama-local-gpu");
    expect(ollamaHandoff.selectedLane).toBe("local-llm-gpu");
    expect(ollamaHandoff.serverLocalhostProhibited).toBe(true);

    // 이미지 생성 + ComfyUI 로컬 GPU 가능(12GB VRAM) -> comfyui-local-gpu 선택
    const comfyHandoff = buildLocalGpuHandoffPlan(
      "image-generation",
      { webGpuAvailable: true, ollamaReachableFromClient: true, comfyUiReachableFromClient: true, vramGb: 12 },
      "all_cloud_pools_exhausted",
      true,
    );
    expect(comfyHandoff.selectedTargetId).toBe("comfyui-local-gpu");
    expect(comfyHandoff.selectedLane).toBe("local-media-gpu");

    // GPU 없음 -> 항상 deterministic-local-coach 보장
    const zeroVramPlan = planCreditCascadeRoute(
      {
        taskKind: "chat",
        localGpu: { webGpuAvailable: false, ollamaReachableFromClient: false, vramGb: 0 },
      },
      { env: {}, nowMs: BASE_NOW_MS },
    );
    expect(zeroVramPlan.activeTier).toBe("tier3-local-gpu");
    expect(zeroVramPlan.selectedRoute).toMatchObject({
      providerId: "deterministic-local-coach",
      lane: "local-deterministic",
      executionSide: "client-direct",
    });
    expect(zeroVramPlan.nextFallback).toBeNull();
  });

  it("상태·계획 응답에는 어떤 비밀 키도 포함되지 않으며, 입력에 API 키를 보내면 즉시 거절한다", () => {
    const env = allCloudPoolsConfiguredEnv();
    const router = new StudioCreditCascadeRouter();

    const status = router.getCreditCascadeStatus({ env, nowMs: BASE_NOW_MS });
    const plan = router.planCreditCascadeRoute(
      { taskKind: "chat", userByokProviders: ["gemini", "openai"] },
      { env, nowMs: BASE_NOW_MS },
    );

    const serialized = JSON.stringify({ status, plan });
    for (const [key, value] of Object.entries(env)) {
      if (
        (key.includes("KEY") || key.includes("TOKEN") || key.includes("ACCOUNT_ID") || key.includes("WORKSPACE_ID"))
        && value
      ) {
        expect(serialized).not.toContain(value);
      }
    }

    // 비밀 키 필드가 들어오면 즉시 BadRequestException(CREDIT_CASCADE_SECRET_REJECTED)
    expect(() =>
      validateCreditCascadePlanInput({
        taskKind: "chat",
        userByokProviders: ["gemini"],
        apiKey: "AIza-must-never-be-accepted",
      }),
    ).toThrow(BadRequestException);

    // 중복 BYOK·선호 순서·잘못된 taskKind 차단
    expect(() =>
      validateCreditCascadePlanInput({
        taskKind: "chat",
        userByokProviders: ["gemini", "gemini"],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateCreditCascadePlanInput({
        taskKind: "chat",
        preferredServiceOrder: ["cloudflare", "cloudflare"] as CreditCascadeCloudPoolId[],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateCreditCascadePlanInput({
        taskKind: "unsupported-mode",
      }),
    ).toThrow(BadRequestException);
  });
});
