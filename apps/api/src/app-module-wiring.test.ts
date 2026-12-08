import "reflect-metadata";
import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { GUARDS_METADATA, MODULE_METADATA } from "@nestjs/common/constants";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppModule } from "./app.module";
import { AdminMutationGuard } from "./modules/admin/admin-mutation.guard";
import { IncidentAlertsController } from "./modules/incident-alerts/incident-alerts.controller";
import { IncidentAlertsModule } from "./modules/incident-alerts/incident-alerts.module";
import { IncidentAlertsService } from "./modules/incident-alerts/incident-alerts.service";
import { GROWTH_MILESTONES } from "./modules/membership-wallet/growth-milestones";
import { MembershipWalletController } from "./modules/membership-wallet/membership-wallet.controller";
import { MembershipWalletService } from "./modules/membership-wallet/membership-wallet.service";
import { PaidOperationsAdminService } from "./modules/membership-wallet/paid-operations-admin.service";
import { OrganizationController } from "./modules/production-collaboration/organization.controller";
import { OrganizationRepository } from "./modules/production-collaboration/organization.repository";
import { ProductionCollaborationModule } from "./modules/production-collaboration/production-collaboration.module";
import { StageGateController } from "./modules/production-collaboration/stage-gate.controller";
import { StageGateRepository } from "./modules/production-collaboration/stage-gate.repository";
import {
  StudioFreeAiResponseCache,
  StudioFreeAiWeightedScheduler,
} from "./modules/studio-ai/openai-assist/studio-free-ai-weighted-scheduler";
import { Studio3dGenerationController } from "./modules/studio-ai/studio-3d-generation.controller";
import { Studio3dGenerationService } from "./modules/studio-ai/studio-3d-generation.service";
import { MESHY_3D_PROVIDER_ID, type Meshy3dFetch } from "./modules/studio-ai/studio-meshy-provider";
import {
  CROSS_MCP_PIPELINE_IDS,
  STUDIO_3D_SMART_INTENTS,
} from "./modules/studio-ai/studio-3d-smart-broker";
import {
  InMemoryStudioAiCostLedger,
  STUDIO_AI_COST_ESTIMATE_DISCLAIMER,
  STUDIO_AI_COST_LEDGER,
  STUDIO_AI_COST_LEDGER_CAPACITY,
} from "./modules/studio-ai/studio-ai-cost-ledger";
import { StudioAiController } from "./modules/studio-ai/studio-ai.controller";
import { StudioAiModule } from "./modules/studio-ai/studio-ai.module";
import { StudioAiService } from "./modules/studio-ai/studio-ai.service";
import { StudioFreeAiController } from "./modules/studio-ai/studio-openai-creative-assist.controller";
import { StudioOpenAiCreativeAssistService } from "./modules/studio-ai/studio-openai-creative-assist.service";
import { HandoffProofAndGuestController } from "./modules/studio-ecosystem/handoff-proof-and-guest.controller";
import { HandoffProofAndGuestService } from "./modules/studio-ecosystem/handoff-proof-and-guest.service";
import { StudioEcosystemModule } from "./modules/studio-ecosystem/studio-ecosystem.module";
import { dbPool } from "./platform/database";

import type { StudioAiAdmissionGate } from "./modules/studio-ai/studio-ai-admission";
import type { StudioAiImageService } from "./modules/studio-ai/studio-ai-image.service";
import type { StudioAiUsageStore } from "./modules/studio-ai/studio-ai-usage";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

describe("NestJS API module wiring verification", () => {
  it("registers IncidentAlertsModule in AppModule with AdminMutationGuard and explicit DI metadata", () => {
    const appImports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule) as unknown[];
    expect(appImports).toContain(IncidentAlertsModule);

    const guards = Reflect.getMetadata(GUARDS_METADATA, IncidentAlertsController) as unknown[];
    expect(guards).toContain(AdminMutationGuard);

    const selfParams = Reflect.getMetadata("self:paramtypes", IncidentAlertsController) as Array<{
      index: number;
      param: unknown;
    }>;
    expect(selfParams).toContainEqual({ index: 0, param: IncidentAlertsService });
  });

  it("registers OrganizationController, StageGateController, and repositories in ProductionCollaborationModule", () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      ProductionCollaborationModule,
    ) as unknown[];
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      ProductionCollaborationModule,
    ) as unknown[];

    expect(controllers).toContain(OrganizationController);
    expect(controllers).toContain(StageGateController);
    expect(providers).toContain(OrganizationRepository);
    expect(providers).toContain(StageGateRepository);
  });

  it("registers HandoffProofAndGuestController and service in StudioEcosystemModule", () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      StudioEcosystemModule,
    ) as unknown[];
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      StudioEcosystemModule,
    ) as unknown[];
    const exportsMeta = Reflect.getMetadata(
      MODULE_METADATA.EXPORTS,
      StudioEcosystemModule,
    ) as unknown[];

    expect(controllers).toContain(HandoffProofAndGuestController);
    expect(providers).toContain(HandoffProofAndGuestService);
    expect(exportsMeta).toContain(HandoffProofAndGuestService);
  });

  it("exposes growthMilestones in policy catalog and GET /membership/growth-milestones for guests and signed-in creators", async () => {
    const querySpy = vi.spyOn(dbPool, "query");
    querySpy.mockImplementation(async (sql: unknown) => {
      const text = String(sql);
      if (text.includes("membership_policy_override")) {
        return { rows: [] } as never;
      }
      if (text.includes("creator_work") && text.includes("creator_asset")) {
        return {
          rows: [
            {
              publishedWorkCount: 2,
              publishedEpisodeCount: 1,
              marketListingCount: 0,
            },
          ],
        } as never;
      }
      return { rows: [] } as never;
    });

    const service = new MembershipWalletService();
    const controller = new MembershipWalletController(
      service,
      {} as unknown as PaidOperationsAdminService,
    );

    const catalog = await controller.getCatalog();
    expect(catalog.growthMilestones).toEqual(GROWTH_MILESTONES);

    const guestResult = await controller.getGrowthMilestones(undefined);
    expect(guestResult.authenticated).toBe(false);
    expect(guestResult.milestones).toEqual(GROWTH_MILESTONES);
    expect(guestResult.rewardLinksValid).toBe(true);
    expect(guestResult.evaluation.every((entry) => entry.completed === false)).toBe(true);

    const signedInResult = await controller.getGrowthMilestones("creator-42");
    expect(signedInResult.authenticated).toBe(true);
    expect(signedInResult.rewardLinksValid).toBe(true);
    expect(signedInResult.evaluation).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          completed: true,
          evidenceCount: 2,
          resolvedReward: { category: "serialization", activityKey: "creator.work.published" },
        }),
        expect.objectContaining({
          completed: true,
          evidenceCount: 1,
          resolvedReward: { category: "serialization", activityKey: "creator.work.published" },
        }),
        expect.objectContaining({
          completed: false,
          evidenceCount: 0,
          resolvedReward: null,
        }),
      ]),
    );
  });

  it("registers weighted scheduler, response cache, AdminMutationGuard, and exported cost ledger in StudioAiModule", () => {
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, StudioAiModule) as unknown[];
    const exportsMeta = Reflect.getMetadata(MODULE_METADATA.EXPORTS, StudioAiModule) as unknown[];

    expect(providers).toContain(StudioFreeAiWeightedScheduler);
    expect(providers).toContain(StudioFreeAiResponseCache);
    expect(providers).toContain(AdminMutationGuard);
    expect(
      providers.some(
        (provider) =>
          typeof provider === "object"
          && provider !== null
          && "provide" in provider
          && (provider as { provide: unknown }).provide === STUDIO_AI_COST_LEDGER,
      ),
    ).toBe(true);
    expect(exportsMeta).toContain(STUDIO_AI_COST_LEDGER);
  });

  it("exposes GET /api/studio/ai/scheduler-status via StudioFreeAiController with live pool status", () => {
    const scheduler = new StudioFreeAiWeightedScheduler();
    scheduler.recordSuccess("groq-free", 420);
    const service = new StudioOpenAiCreativeAssistService();
    const controller = new StudioFreeAiController(service, undefined, scheduler);

    const status = controller.schedulerStatus();
    expect(status.costGuaranteedZeroUsd).toBe(0);
    expect(status.paidBillingBlocked).toBe(true);
    expect(status.scores.length).toBeGreaterThanOrEqual(2);
    expect(status.scores.find((item) => item.providerId === "groq-free")?.ewmaLatencyMs).toBeLessThan(1_200);
    expect(status.cache?.costGuaranteedZeroUsd).toBe(0);
  });

  it("exposes Studio 3D smart-broker presets, route/cross-mcp planners, and Rights BOM attest/verify endpoints", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "wiring-rights-bom-hmac-secret-0123456789";
    const glbBuf = new ArrayBuffer(28);
    const glbView = new DataView(glbBuf);
    glbView.setUint32(0, 0x46546c67, true);
    glbView.setUint32(4, 2, true);
    glbView.setUint32(8, 28, true);
    glbView.setUint32(12, 8, true);
    glbView.setUint32(16, 0x4e4f534a, true);
    const glbBytes = new Uint8Array(glbBuf);
    glbBytes.set(new TextEncoder().encode('{"a":1} '), 20);
    const mockFetch: Meshy3dFetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/openapi/v2/text-to-3d") && init?.method === "POST") {
        return Response.json({ id: "wiring-meshy-1", status: "PENDING", output: null }, { status: 202 });
      }
      if (url.endsWith("/openapi/v2/tasks/wiring-meshy-1") && init?.method === "GET") {
        return Response.json({
          id: "wiring-meshy-1",
          status: "SUCCEEDED",
          progress: 100,
          output: { model_urls: { glb: "https://assets.meshy.ai/models/wiring-meshy-1.glb" } },
        });
      }
      if (url === "https://assets.meshy.ai/models/wiring-meshy-1.glb") {
        return new Response(glbBytes, { status: 200, headers: { "Content-Type": "model/gltf-binary" } });
      }
      return new Response("Not Found", { status: 404 });
    };
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(mockFetch);
    const controller = new Studio3dGenerationController(service);

    const presets = controller.smartBrokerPresets();
    expect(presets.intents).toEqual(STUDIO_3D_SMART_INTENTS);
    expect(presets.crossMcpPipelineIds).toEqual(CROSS_MCP_PIPELINE_IDS);

    expect(() =>
      controller.planSmartRoute(undefined, {
        intent: "part-prop-background",
        r2SemanticCacheHit: true,
        monthlyBaseCreditsRemaining: 100,
        monthlyPoolTotalCredits: 1000,
        userMonthlyConsumedCredits: 0,
        providers: {
          meshy: { available: true },
          tripo: { available: true },
          localParametric: { available: true },
        },
      }),
    ).toThrow(UnauthorizedException);

    const routePlan = controller.planSmartRoute("creator-1", {
      intent: "part-prop-background",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 100,
      monthlyPoolTotalCredits: 1000,
      userMonthlyConsumedCredits: 0,
      providers: {
        meshy: { available: true },
        tripo: { available: true },
        localParametric: { available: true },
      },
    });
    expect(routePlan.allowed).toBe(true);
    expect(routePlan.target).toBe("meshy-3d");

    const crossMcpPlan = controller.planCrossMcp("creator-1", {
      pipelineId: "multiview-character-rig",
      r2SemanticCacheHit: false,
      monthlyBaseCreditsRemaining: 200,
      monthlyPoolTotalCredits: 2000,
      userMonthlyConsumedCredits: 0,
      providers: {
        meshy: { available: true },
        tripo: { available: true },
        localParametric: { available: true },
      },
    });
    expect(crossMcpPlan.allowed).toBe(true);
    expect(crossMcpPlan.status).toBe("planned");

    const fakeReq = { once: () => undefined, off: () => undefined, aborted: false } as never;
    const fakeRes = { once: () => undefined, off: () => undefined, writableEnded: false, destroyed: false } as never;
    const created = await controller.create(
      "creator-1",
      "wiring-idem-1",
      "meshy:valid-user-key-123456",
      {
        mode: "text-to-3d",
        prompt: "studio chair",
        transport: "byok",
        options: { provider: MESHY_3D_PROVIDER_ID },
      },
      fakeReq,
      fakeRes,
    );
    const ready = await controller.advance("creator-1", "meshy:valid-user-key-123456", created.id, fakeReq, fakeRes);
    expect(ready.state).toBe("ready");

    const attestation = await controller.attestRightsBom("creator-1", {
      jobId: ready.id,
      assetId: ready.artifactRevision!.id,
      providerId: MESHY_3D_PROVIDER_ID,
      licenseTier: "paid-api-commercial",
      sourceArtworkSha256: "a".repeat(64),
      outputGlbSha256: ready.artifactRevision!.contentHashSha256,
      no3dAiTrainingClause: true,
    });
    expect(attestation.clearanceStatus).toBe("cleared");
    expect(attestation.creatorId).toBe("creator-1");

    expect(controller.verifyRightsBom("creator-1", attestation)).toEqual({
      valid: true,
      schemaVersion: attestation.schemaVersion,
      signatureAlgorithm: "HMAC-SHA256",
    });
    expect(
      controller.verifyRightsBom("creator-1", {
        ...attestation,
        assetId: "tampered-asset",
      }).valid,
    ).toBe(false);

    expect(() =>
      controller.planSmartRoute("creator-1", {
        intent: "invalid-intent" as never,
        r2SemanticCacheHit: false,
        monthlyBaseCreditsRemaining: 100,
        monthlyPoolTotalCredits: 1000,
        userMonthlyConsumedCredits: 0,
        providers: {
          meshy: { available: true },
          tripo: { available: true },
          localParametric: { available: true },
        },
      }),
    ).toThrow(BadRequestException);
  });

  it("guards GET /api/studio-ai/admin/cost-ledger and never blocks user AI completions when cost ledger cap is reached", async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      StudioAiController.prototype.adminCostLedger,
    ) as unknown[];
    expect(guards).toContain(AdminMutationGuard);

    const ledger = new InMemoryStudioAiCostLedger();
    ledger.record({
      callId: "call-1",
      provider: "gemini",
      model: "gemini-3.8-flash",
      promptTokens: 10,
      completionTokens: 20,
      totalTokens: 30,
      estimatedCostAmount: 0,
      estimatedCostCurrency: "USD",
      estimateBasis: "테스트 추정치",
      occurredAt: new Date("2026-12-02T00:00:00.000Z"),
    });

    const controller = new StudioAiController(
      {} as unknown as StudioAiService,
      {} as unknown as StudioAiImageService,
      ledger,
    );
    const summary = controller.adminCostLedger("gemini");
    expect(summary.calls).toBe(1);
    expect(summary.disclaimer).toBe(STUDIO_AI_COST_ESTIMATE_DISCLAIMER);
    expect(summary.storedRecords).toBe(1);

    // Fill a dedicated ledger to its exact 10,000-entry cap and confirm StudioAiService still returns 200.
    const fullLedger = new InMemoryStudioAiCostLedger();
    for (let i = 0; i < STUDIO_AI_COST_LEDGER_CAPACITY; i += 1) {
      fullLedger.record({
        callId: `cap-${i}`,
        provider: "gemini",
        model: "gemini-3.8-flash",
        estimatedCostAmount: 0,
        estimatedCostCurrency: "USD",
        estimateBasis: "상한 테스트",
      });
    }
    expect(fullLedger.size).toBe(STUDIO_AI_COST_LEDGER_CAPACITY);

    process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
    process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
    process.env.STUDIO_AI_FREE_PROVIDER_ORDER = "gemini";
    process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "gemini-test-key";
    process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_GEMINI_MODEL = "gemini-3.8-flash";

    const usageStore = {
      reserve: vi.fn().mockResolvedValue({ allowed: true, usageDay: "2026-12-02" }),
      finalize: vi.fn().mockResolvedValue(undefined),
    } as unknown as StudioAiUsageStore;
    const admissionGate = {
      acquire: vi.fn().mockResolvedValue({
        status: "acquired",
        lease: { token: "tok", fence: "1", expiresAt: new Date("2026-12-03T00:00:00.000Z") },
        receipt: {
          userKeyHash: new Uint8Array(32).fill(1),
          requestHash: new Uint8Array(32).fill(2),
          fence: "1",
        },
      }),
      renew: vi.fn().mockResolvedValue({
        token: "tok",
        fence: "1",
        expiresAt: new Date("2026-12-03T00:00:00.000Z"),
      }),
      markSent: vi.fn().mockResolvedValue(true),
      markSucceeded: vi.fn().mockResolvedValue(true),
      markAmbiguous: vi.fn().mockResolvedValue(true),
      abandonBeforeSend: vi.fn().mockResolvedValue(true),
      abandonSafeRejection: vi.fn().mockResolvedValue(true),
      release: vi.fn().mockResolvedValue(true),
    } as unknown as StudioAiAdmissionGate;

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "gemini-3.8-flash",
          choices: [{ message: { content: "구도 제안 결과입니다." } }],
          usage: { prompt_tokens: 12, completion_tokens: 18, total_tokens: 30 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const aiService = new StudioAiService(
      usageStore,
      admissionGate,
      null,
      null,
      null,
      null,
      fullLedger,
    );
    const completion = await aiService.complete(
      "user-cap-check",
      {
        task: "composition",
        promptVersion: 1,
        system: "구도 제안",
        user: "옥상 장면",
      },
      "cost-ledger-cap-key-0000000001",
    );
    expect(completion.content).toBe("구도 제안 결과입니다.");
    expect(fullLedger.size).toBe(STUDIO_AI_COST_LEDGER_CAPACITY);
  });
});
