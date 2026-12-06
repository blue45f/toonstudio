import "reflect-metadata";
import { EventEmitter } from "node:events";

import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAiController } from "./studio-ai.controller";
import { StudioAiModule } from "./studio-ai.module";
import {
  StudioCreditCascadeRouter,
  type StudioCreditCascadePlanDto,
} from "./studio-credit-cascade-router";
import {
  StudioCrossModelOptimizer,
  type StudioCreditBurnRatePlanDto,
  type StudioCrossModelPipelinePlanDto,
} from "./studio-cross-model-optimizer";

import type { StudioAiImageDto } from "./studio-ai-image.dto";
import type { StudioAiImageService } from "./studio-ai-image.service";
import type { StudioAiChatDto } from "./studio-ai.dto";
import type { StudioAiService } from "./studio-ai.service";
import type { Request, Response } from "express";

function requestHarness() {
  const request = new EventEmitter() as EventEmitter & {
    aborted: boolean;
  };
  request.aborted = false;
  const response = new EventEmitter() as EventEmitter & {
    writableEnded: boolean;
    destroyed: boolean;
  };
  response.writableEnded = false;
  response.destroyed = false;
  return {
    request: request as unknown as Request,
    response: response as unknown as Response,
    requestEmitter: request,
    responseEmitter: response,
  };
}

function serviceHarness() {
  const status = vi.fn(() => ({
    configured: true,
    provider: "gemini",
    model: "gemini-3.8-flash",
  }));
  const complete = vi.fn(async () => ({
    content: "완료",
    provider: "gemini",
    model: "gemini-3.8-flash",
  }));
  const service = { status, complete } as unknown as StudioAiService;
  const imageStatus = vi.fn(() => ({ configured: true, provider: "cloudflare", userDailyLimit: 10 }));
  const generate = vi.fn(async () => ({ image: { base64: "aW1n", contentType: "image/jpeg", width: 1024, height: 1024 } }));
  const imageService = { status: imageStatus, generate } as unknown as StudioAiImageService;
  return { service, status, complete, imageService, imageStatus, generate };
}

const IMAGE_BODY: StudioAiImageDto = { promptVersion: 1, prompt: "비 오는 골목" };

const BODY: StudioAiChatDto = {
  task: "composition",
  promptVersion: 1,
  system: "구도를 제안하세요.",
  user: "옥상 장면",
};

describe("StudioAiController free pool", () => {
  it("returns the service free-pool status", () => {
    const { service, status, imageService } = serviceHarness();
    const controller = new StudioAiController(service, imageService);

    expect(controller.status()).toMatchObject({
      configured: true,
      provider: "gemini",
      images: { configured: true, provider: "cloudflare", userDailyLimit: 10 },
    });
    expect(status).toHaveBeenCalledTimes(1);
  });

  it("requires login before shared free-pool use", async () => {
    const { service, imageService } = serviceHarness();
    const controller = new StudioAiController(service, imageService);
    const harness = requestHarness();

    const error = await controller.chat(
      undefined,
      "operation-0000000000001",
      BODY,
      harness.request,
      harness.response,
    ).catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getResponse()).toMatchObject({
      code: "FREE_AI_LOGIN_REQUIRED",
      settingsHref: "/settings/ai",
    });
  });

  it("delegates authenticated requests and removes disconnect listeners", async () => {
    const { service, complete, imageService } = serviceHarness();
    const controller = new StudioAiController(service, imageService);
    const harness = requestHarness();

    await expect(controller.chat(
      "user-1",
      "operation-0000000000001",
      BODY,
      harness.request,
      harness.response,
    )).resolves.toMatchObject({ content: "완료" });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]?.slice(0, 3)).toEqual([
      "user-1",
      BODY,
      "operation-0000000000001",
    ]);
    expect(complete.mock.calls[0]?.[3]).toBeInstanceOf(AbortSignal);
    expect(harness.requestEmitter.listenerCount("aborted")).toBe(0);
    expect(harness.responseEmitter.listenerCount("close")).toBe(0);
  });

  it("무료 이미지 생성은 로그인을 요구하고, 로그인하면 끊김 신호와 함께 이미지 서비스에 맡긴다", async () => {
    const { service, imageService, generate } = serviceHarness();
    const controller = new StudioAiController(service, imageService);
    const harness = requestHarness();

    const error = await controller.images(undefined, "operation-0000000000001", IMAGE_BODY, harness.request, harness.response)
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(generate).not.toHaveBeenCalled();

    await expect(controller.images("user-1", "operation-0000000000001", IMAGE_BODY, harness.request, harness.response))
      .resolves.toMatchObject({ image: { contentType: "image/jpeg" } });
    expect(generate.mock.calls[0]?.slice(0, 3)).toEqual(["user-1", IMAGE_BODY, "operation-0000000000001"]);
    expect(generate.mock.calls[0]?.[3]).toBeInstanceOf(AbortSignal);
    expect(harness.requestEmitter.listenerCount("aborted")).toBe(0);
  });
});

describe("StudioAiController credit-cascade endpoints", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("StudioAiModule에 StudioCreditCascadeRouter가 등록되고 명시적 @Inject 메타데이터가 유지된다", () => {
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, StudioAiModule) as unknown[];
    const exportsMeta = Reflect.getMetadata(MODULE_METADATA.EXPORTS, StudioAiModule) as unknown[];
    const selfParams = Reflect.getMetadata("self:paramtypes", StudioAiController) as Array<{
      index: number;
      param: unknown;
    }>;

    expect(providers).toContain(StudioCreditCascadeRouter);
    expect(providers).toContain(StudioCrossModelOptimizer);
    expect(exportsMeta).toContain(StudioCreditCascadeRouter);
    expect(exportsMeta).toContain(StudioCrossModelOptimizer);
    expect(selfParams).toContainEqual({ index: 3, param: StudioCreditCascadeRouter });
    expect(selfParams).toContainEqual({ index: 4, param: StudioCrossModelOptimizer });

    const optimizerParams = Reflect.getMetadata("self:paramtypes", StudioCrossModelOptimizer) as Array<{
      index: number;
      param: unknown;
    }>;
    expect(optimizerParams).toContainEqual({ index: 0, param: StudioCreditCascadeRouter });
  });

  it("GET /studio-ai/credit-cascade/status는 비밀 키 없이 3단계 캐스케이드 상태와 약관·₩0 보장을 반환한다", () => {
    process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
    process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
    process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "controller-secret-gemini-key";
    process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_GROQ_API_KEY = "controller-secret-groq-key";
    process.env.STUDIO_AI_FREE_GROQ_CONFIRMED = "true";

    const { service, imageService } = serviceHarness();
    const router = new StudioCreditCascadeRouter();
    const controller = new StudioAiController(service, imageService, undefined, router);

    const status = controller.creditCascadeStatus();
    expect(status.paidOverageBlocked).toBe(true);
    expect(status.serverLocalhostProhibited).toBe(true);
    expect(status.zeroOverageGuaranteed).toBe(true);
    expect(status.tier1Byok.secretKeysAcceptedOnServer).toBe(false);
    expect(status.tier2CloudPool.activePoolIds).toEqual(expect.arrayContaining(["gemini", "groq"]));
    expect(status.tier2CloudPool.pools.every((pool) => pool.dataTermsLabel.length > 0)).toBe(true);
    expect(status.tier3LocalGpu.executionSide).toBe("client-direct");

    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("controller-secret-gemini-key");
    expect(serialized).not.toContain("controller-secret-groq-key");

    // 쿼리로 학습 허용 무료 티어를 명시적으로 끄면 원고 보호 모드로 동작한다.
    const safeStatus = controller.creditCascadeStatus("false");
    expect(safeStatus.trainingProvidersAllowed).toBe(false);
    expect(safeStatus.tier2CloudPool.pools.find((pool) => pool.id === "gemini")).toMatchObject({
      active: false,
      blockReason: "training_consent_required",
    });
  });

  it("POST /studio-ai/credit-cascade/plan은 Tier 1 → Tier 2 → Tier 3 워터폴을 반환하고 비밀 키 입력을 거절한다", () => {
    process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
    process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
    process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "plan-secret-gemini-key";
    process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_GROQ_API_KEY = "plan-secret-groq-key";
    process.env.STUDIO_AI_FREE_GROQ_CONFIRMED = "true";

    const { service, imageService } = serviceHarness();
    const router = new StudioCreditCascadeRouter();
    const controller = new StudioAiController(service, imageService, undefined, router);

    const byokPlan = controller.planCreditCascade({
      taskKind: "vision",
      userByokProviders: ["gemini", "openai"],
      localGpu: { webGpuAvailable: true, vramGb: 8 },
    } as StudioCreditCascadePlanDto);
    expect(byokPlan.activeTier).toBe("tier1-user-byok");
    expect(byokPlan.selectedRoute.providerId).toBe("gemini");
    expect(byokPlan.nextFallback?.providerId).toBe("openai");

    const fallbackToLocal = controller.planCreditCascade({
      taskKind: "chat",
      userByokProviders: [],
      exhaustedProviders: ["gemini", "groq"],
      localGpu: { webGpuAvailable: false, ollamaReachableFromClient: true, vramGb: 16 },
    } as StudioCreditCascadePlanDto);
    expect(fallbackToLocal.activeTier).toBe("tier3-local-gpu");
    expect(fallbackToLocal.selectedRoute.providerId).toBe("ollama-local-gpu");
    expect(fallbackToLocal.localGpuHandoff.activated).toBe(true);
    expect(fallbackToLocal.localGpuHandoff.serverLocalhostProhibited).toBe(true);

    // 비밀 키 필드는 컨트롤러 경계에서 즉시 400 차단한다.
    expect(() =>
      controller.planCreditCascade({
        taskKind: "chat",
        userByokProviders: ["gemini"],
        apiKey: "sk-secret-must-fail",
      } as unknown as StudioCreditCascadePlanDto),
    ).toThrow(BadRequestException);
  });

  it("POST /studio-ai/credit-cascade/cross-pipeline-plan은 3단계 교차 모델 연출 계획·실시간 소진 연동·로컬 GPU 핸드오프를 반환한다", () => {
    process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
    process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
    process.env.STUDIO_AI_ANTHROPIC_API_KEY = "controller-secret-anthropic-key";
    process.env.OPENAI_API_KEY = "controller-secret-openai-key";
    process.env.STUDIO_AI_FREE_OPENAI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "controller-secret-gemini-key";
    process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";

    const { service, imageService } = serviceHarness();
    const router = new StudioCreditCascadeRouter();
    const optimizer = new StudioCrossModelOptimizer(router);
    const controller = new StudioAiController(service, imageService, undefined, router, optimizer);

    const plan = controller.planCrossModelDirectingPipeline({
      workflow: "episode-directing",
      cutCount: 24,
      asyncBatchEligible: true,
      sharedContext: {
        storyBibleTokens: 6_000,
        characterSheetTokens: 2_500,
        glossaryOrStyleTokens: 1_500,
      },
    } as StudioCrossModelPipelinePlanDto);

    expect(plan.pipelineMode).toBe("full-cross-model-cloud");
    expect(plan.stages[0].resolvedProviderId).toBe("anthropic");
    expect(plan.stages[0].promptCaching.cacheControl).toBe("ephemeral");
    expect(plan.stages[1].resolvedProviderId).toBe("openai");
    expect(plan.stages[1].batchApi.discountPct).toBe(50);
    expect(plan.stages[2].resolvedProviderId).toBe("gemini");
    expect(plan.invariants.paidOverageBlocked).toBe(true);
    expect(plan.invariants.serverLocalhostProhibited).toBe(true);

    const serialized = JSON.stringify(plan);
    expect(serialized).not.toContain("controller-secret-anthropic-key");
    expect(serialized).not.toContain("controller-secret-openai-key");
    expect(serialized).not.toContain("controller-secret-gemini-key");

    // router에서 anthropic 소진을 기록하면 컨트롤러 교차 모델 계획에도 즉시 반영된다.
    router.markExhaustedUntilUtcMidnight("anthropic", "http_402");
    const failoverPlan = controller.planCrossModelDirectingPipeline({
      workflow: "episode-directing",
      cutCount: 24,
    } as StudioCrossModelPipelinePlanDto);
    expect(failoverPlan.stages[0].degradedToFallback).toBe(true);
    expect(failoverPlan.stages[0].resolvedProviderId).toBe("gemini");

    // 비밀 키 필드는 즉시 400 차단한다.
    expect(() =>
      controller.planCrossModelDirectingPipeline({
        workflow: "episode-directing",
        secretKey: "must-fail",
      } as unknown as StudioCrossModelPipelinePlanDto),
    ).toThrow(BadRequestException);
  });

  it("POST /studio-ai/credit-cascade/burn-rate-plan은 만료 우선순위·90% 안전선·배치 작업을 계산하고 비밀 키와 초과 안전선을 차단한다", () => {
    const { service, imageService } = serviceHarness();
    const router = new StudioCreditCascadeRouter();
    const optimizer = new StudioCrossModelOptimizer(router);
    const controller = new StudioAiController(service, imageService, undefined, router, optimizer);

    const plan = controller.planCreditBurnRate({
      episodeBacklogCount: 4,
      cutsPerEpisode: 24,
      targetLanguages: ["en", "ja"],
      buckets: [
        {
          serviceId: "meshy-prepaid",
          provider: "meshy",
          resetPolicy: "prepaid-balance",
          unitKind: "credits",
          totalUsdOrUnits: 2_000,
          usedUsdOrUnits: 100,
          daysRemainingInCycle: 365,
        },
        {
          serviceId: "gpt-monthly-292",
          provider: "openai",
          resetPolicy: "monthly-expiring",
          unitKind: "usd",
          totalUsdOrUnits: 292,
          usedUsdOrUnits: 20,
          daysRemainingInCycle: 5,
        },
        {
          serviceId: "gemini-daily-free",
          provider: "gemini",
          resetPolicy: "daily-free",
          unitKind: "requests",
          totalUsdOrUnits: 250,
          usedUsdOrUnits: 25,
          daysRemainingInCycle: 1,
        },
        {
          serviceId: "google-annual-rollover",
          provider: "gemini",
          resetPolicy: "annual-rollover",
          unitKind: "usd",
          totalUsdOrUnits: 300,
          usedUsdOrUnits: 30,
          daysRemainingInCycle: 280,
        },
      ],
    } as StudioCreditBurnRatePlanDto);

    expect(plan.burnOrderServiceIds).toEqual([
      "gemini-daily-free",
      "gpt-monthly-292",
      "google-annual-rollover",
      "meshy-prepaid",
    ]);
    expect(plan.recommendedBatchJobs.length).toBeGreaterThanOrEqual(3);
    expect(plan.invariants.zeroOverageGuaranteed).toBe(true);

    expect(() =>
      controller.planCreditBurnRate({
        buckets: [
          {
            serviceId: "unsafe-cutoff",
            resetPolicy: "monthly-expiring",
            totalUsdOrUnits: 100,
            usedUsdOrUnits: 0,
            daysRemainingInCycle: 10,
            safetyCutoffRatio: 0.99,
          },
        ],
      } as StudioCreditBurnRatePlanDto),
    ).toThrow(BadRequestException);

    expect(() =>
      controller.planCreditBurnRate({
        buckets: [],
        apiKey: "sk-must-reject",
      } as unknown as StudioCreditBurnRatePlanDto),
    ).toThrow(BadRequestException);
  });
});
