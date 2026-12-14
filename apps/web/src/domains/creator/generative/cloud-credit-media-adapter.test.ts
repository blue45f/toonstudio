import { describe, expect, it, vi } from "vitest";

import { creditDestinations } from "./cloud-credit-destinations";
import {
  buildGenerativeHandoffJson,
  downloadGenerativeHandoffJson,
  GENERATIVE_TIER_ORDER,
  hasConfiguredUserApiKey,
  LOCAL_GPU_VRAM_GUIDE,
  planGenerativeMediaRoute,
} from "./cloud-credit-media-adapter";

const approval = { provider: "google-flow-veo", privacyAccepted: true, freeBalanceConfirmed: true } as const;
const manualSpendingPolicy = {
  spendScope: "free-or-included",
  requestedMaxOverageUsd: 0,
  paidTopUpAllowed: false,
  billingGuardEnforced: false,
  providerBalanceVerified: false,
} as const;

describe("cloud-credit-media-adapter", () => {
  it("우선순위 계획과 무료·구독 포함 요청 조건을 실제 과금 차단 상태와 구분한다", () => {
    expect(GENERATIVE_TIER_ORDER).toEqual(["user-key", "cloud-free-credit", "local-gpu"]);

    const tier1Plan = planGenerativeMediaRoute({
      manuscriptVisibility: "published",
      kind: "image-to-video",
      prompt: "주인공이 바람에 머리카락을 날리며 미소 지어요.",
      negative: "배경 왜곡",
      aspect: "landscape",
      frames: 81,
      strength: 0.45,
      hasUserApiKey: true,
      exhaustedTiers: [],
      managedRuntimeReady: true,
    });

    expect(tier1Plan.activeTier).toBe("user-key");
    expect(tier1Plan.spendingPolicy).toMatchObject(manualSpendingPolicy);
    expect(tier1Plan.unblockedWithoutLocalGpu).toBe(true);
    expect(tier1Plan.tiers.map((item) => item.status)).toEqual(["active", "standby", "standby"]);
    expect(tier1Plan.tiers[0].providers).toEqual(["Google Veo API", "OpenAI Sora"]);

    const tier2Plan = planGenerativeMediaRoute({
      manuscriptVisibility: "published",
      kind: "image-to-video",
      prompt: "주인공이 바람에 머리카락을 날리며 미소 지어요.",
      negative: "",
      aspect: "portrait",
      frames: 49,
      strength: 0.45,
      hasUserApiKey: true,
      exhaustedTiers: ["user-key"],
      managedRuntimeReady: true,
    });

    expect(tier2Plan.activeTier).toBe("cloud-free-credit");
    expect(tier2Plan.spendingPolicy).toMatchObject(manualSpendingPolicy);
    expect(tier2Plan.tiers.map((item) => item.status)).toEqual(["exhausted", "active", "standby"]);

    const tier3ReadyPlan = planGenerativeMediaRoute({
      manuscriptVisibility: "published",
      kind: "image-to-video",
      prompt: "주인공이 바람에 머리카락을 날리며 미소 지어요.",
      negative: "",
      aspect: "square",
      frames: 121,
      strength: 0.45,
      hasUserApiKey: true,
      exhaustedTiers: ["user-key", "cloud-free-credit"],
      managedRuntimeReady: true,
    });

    expect(tier3ReadyPlan.activeTier).toBe("local-gpu");
    expect(tier3ReadyPlan.localGpuReady).toBe(true);
    expect(tier3ReadyPlan.unblockedWithoutLocalGpu).toBe(false);
    expect(tier3ReadyPlan.spendingPolicy).toMatchObject(manualSpendingPolicy);
    expect(tier3ReadyPlan.tiers.map((item) => item.status)).toEqual(["exhausted", "exhausted", "active"]);
  });

  it("unblocks creators without personal keys or local GPU by prioritizing Tier 2 free credit pools", () => {
    const videoPlan = planGenerativeMediaRoute({
      handoffApproval: approval,
      manuscriptVisibility: "published",
      kind: "image-to-video",
      prompt: "   ",
      negative: "깜빡임 과다",
      aspect: "portrait",
      frames: 81,
      strength: 0.45,
      hasUserApiKey: false,
      exhaustedTiers: [],
      managedRuntimeReady: false,
    });

    expect(videoPlan.activeTier).toBe("cloud-free-credit");
    expect(videoPlan.unblockedWithoutLocalGpu).toBe(true);
    expect(videoPlan.localGpuReady).toBe(false);
    expect(videoPlan.tiers[0].status).toBe("unconfigured");
    expect(videoPlan.tiers[1].status).toBe("active");
    expect(videoPlan.tiers[2].status).toBe("setup-required");
    expect(videoPlan.payload.targetId).toBe("google-flow-veo");
    expect(videoPlan.payload.externalUrl).toBe("https://flow.google.com");
    expect(videoPlan.payload.copyablePrompt).toContain("Google Flow");
    expect(videoPlan.payload.copyablePrompt).toContain("Veo 3.1");
    expect(videoPlan.payload.copyablePrompt).toContain("9:16");
    expect(videoPlan.payload.copyablePrompt).toContain("Avoid: 깜빡임 과다");
    expect(videoPlan.normalizedParams.prompt.length).toBeGreaterThan(0);
  });

  it("builds mode-specific BYOK, free pool, and payload packs for render-to-2d and image-to-3d", () => {
    const render2d = planGenerativeMediaRoute({
      handoffApproval: { ...approval, provider: "cloudflare-flux" },
      manuscriptVisibility: "published",
      kind: "render-to-2d",
      prompt: "깔끔한 웹툰 선화",
      negative: "과도한 광택",
      aspect: "landscape",
      frames: 81,
      strength: 0.95,
      hasUserApiKey: false,
      exhaustedTiers: [],
      managedRuntimeReady: false,
    });

    expect(render2d.tiers[0].providers).toEqual(["Google Gemini Image", "Imagen", "OpenAI gpt-image-1"]);
    expect(render2d.tiers[1].providers.join(" ")).toContain("FLUX.1-schnell");
    expect(render2d.tiers[1].providers.join(" ")).toContain("FLUX.2-klein-4b");
    expect(render2d.tiers[1].quotaSummary.ko).toContain("10,000 Neurons");
    expect(render2d.payload.targetId).toBe("cloudflare-flux");
    expect(render2d.payload.copyablePrompt).toContain("FLUX.2-klein");
    expect(render2d.payload.copyablePrompt).toContain("0.80");
    expect(render2d.normalizedParams.strength).toBe(0.8);
    expect(render2d.recommendedVramGb).toBe(8);

    const mesh3d = planGenerativeMediaRoute({
      handoffApproval: { ...approval, provider: "meshy-credit-3d" },
      manuscriptVisibility: "published",
      kind: "image-to-3d",
      prompt: "정면 캐릭터 실루엣 유지",
      negative: "비대칭 누락",
      aspect: "square",
      frames: 81,
      strength: 0.1,
      hasUserApiKey: false,
      exhaustedTiers: [],
      managedRuntimeReady: false,
    });

    expect(mesh3d.tiers[0].providers).toEqual(["Meshy BYOK", "Tripo BYOK"]);
    expect(mesh3d.tiers[1].providers.join(" ")).toContain("Meshy");
    expect(mesh3d.tiers[1].providers.join(" ")).toContain("절차적 3D");
    expect(mesh3d.tiers[2].providers.join(" ")).toContain("Hunyuan3D");
    expect(mesh3d.payload.targetId).toBe("meshy-credit-3d");
    expect(mesh3d.payload.copyablePrompt).toContain("Meshy");
    expect(mesh3d.payload.copyablePrompt).toContain("Y=0");
    expect(mesh3d.normalizedParams.strength).toBe(0.15);
    expect(mesh3d.recommendedVramGb).toBe(12);
  });

  it("Flow 이미지를 별도 일일 한도의 수동 전달 팩으로 만들고 잔액 조회를 주장하지 않는다", () => {
    const plan = planGenerativeMediaRoute({
      handoffApproval: { ...approval, provider: "google-flow-image" },
      manuscriptVisibility: "published",
      kind: "render-to-2d",
      prompt: "공개 캐릭터의 포즈와 카메라를 유지한 웹툰 선화",
      negative: "의상 변경",
      aspect: "portrait",
      frames: 81,
      strength: 0.45,
      hasUserApiKey: false,
      managedRuntimeReady: false,
    });
    expect(creditDestinations("render-to-2d")[0].id).toBe("google-flow-image");
    expect(creditDestinations("image-to-video").map((destination) => destination.id)).not.toContain("google-flow-image");
    expect(plan.payload.targetId).toBe("google-flow-image");
    expect(plan.payload.externalUrl).toBe("https://flow.google.com");
    expect(plan.payload.copyablePrompt).toContain("Nano Banana 3");
    expect(plan.payload.copyablePrompt).toContain("daily image quota");
    expect(plan.payload.copyablePrompt).not.toMatch(/Meshy|Keyframe Pack/u);
    expect(plan.tiers[1].providers).toContain("Google Flow · Nano Banana 3");
    expect(plan.tiers[1].quotaSummary.ko).toContain("별도 일일 이미지 한도");
    expect(plan.payload.structuredPayload.allowance).toEqual({
      kind: "daily-image-quota",
      expectedCreditCost: 0,
      remaining: null,
      resetAt: null,
      verification: "user-declared",
      providerBalanceQueried: false,
      confirmInProvider: true,
    });
    const parsed = JSON.parse(buildGenerativeHandoffJson(plan)) as { payload: Record<string, unknown> };
    expect(parsed.payload).toMatchObject({
      kind: "render-to-2d",
      target: "google-flow-image",
      manualOnly: true,
      allowance: { kind: "daily-image-quota", expectedCreditCost: 0, providerBalanceQueried: false },
    });
    expect(parsed.payload.frames).toBeUndefined();
    expect(parsed.payload.keyframes).toBeUndefined();
    expect(parsed.payload.durationSeconds).toBeUndefined();
  });

  it("Flow 영상의 확인을 이미지에 재사용하거나 0크레딧을 이유로 확인 절차를 건너뛰지 않는다", () => {
    const input = {
      kind: "render-to-2d", prompt: "공개 배경의 조명 변형", negative: "",
      aspect: "landscape", frames: 81, strength: 0.45, hasUserApiKey: false,
      managedRuntimeReady: false, manuscriptVisibility: "published",
    } as const;
    const imageApproval = { ...approval, provider: "google-flow-image" } as const;
    for (const plan of [
      planGenerativeMediaRoute({ ...input, handoffApproval: approval }),
      planGenerativeMediaRoute({ ...input, handoffApproval: { ...imageApproval, privacyAccepted: false } }),
      planGenerativeMediaRoute({ ...input, handoffApproval: { ...imageApproval, freeBalanceConfirmed: false } }),
      planGenerativeMediaRoute({ ...input, kind: "image-to-video", handoffApproval: imageApproval }),
      planGenerativeMediaRoute({ ...input, handoffApproval: imageApproval, exhaustedTiers: ["cloud-free-credit"] }),
    ]) {
      expect(plan.payload.copyablePrompt).toBe("");
      expect(plan.payload.externalUrl).toBe("");
      expect(JSON.stringify(plan)).not.toContain(input.prompt);
      expect(() => buildGenerativeHandoffJson(plan)).toThrow(/원고/u);
    }
  });

  it("모든 단계 소진 시 전달만 중단하며 외부 결제 차단을 주장하지 않는다", () => {
    const exhaustedAll = planGenerativeMediaRoute({
      handoffApproval: { ...approval, provider: "meshy-credit-3d" },
      manuscriptVisibility: "published",
      kind: "image-to-3d",
      prompt: "캐릭터 메시",
      negative: "",
      aspect: "square",
      frames: 81,
      strength: 0.45,
      hasUserApiKey: true,
      exhaustedTiers: ["user-key", "cloud-free-credit", "local-gpu"],
      managedRuntimeReady: true,
    });

    expect(exhaustedAll.allTiersExhausted).toBe(true);
    expect(exhaustedAll.handoffBlock).toBe("exhausted");
    expect(JSON.stringify(exhaustedAll)).not.toContain("캐릭터 메시");
    expect(() => downloadGenerativeHandoffJson(exhaustedAll)).toThrow(/원고/u);
    expect(exhaustedAll.localGpuReady).toBe(false);
    expect(exhaustedAll.spendingPolicy).toMatchObject(manualSpendingPolicy);
    expect(exhaustedAll.activeTierItem.detail.ko).toContain("외부 전달을 중단");
    expect(exhaustedAll.activeTierItem.detail.en).not.toContain("billing stays locked");
    expect(exhaustedAll.tiers.map((tier) => tier.status)).toEqual(["exhausted", "exhausted", "exhausted"]);

    expect(LOCAL_GPU_VRAM_GUIDE.map((entry) => entry.vramGb)).toEqual([8, 12, 24]);
    expect(LOCAL_GPU_VRAM_GUIDE.flatMap((entry) => entry.engines).join(" ")).toContain("SDXL");
    expect(LOCAL_GPU_VRAM_GUIDE.flatMap((entry) => entry.engines).join(" ")).toContain("Wan 2.1");
    expect(LOCAL_GPU_VRAM_GUIDE.flatMap((entry) => entry.engines).join(" ")).toContain("Hunyuan3D");
  });

  it("serializes and downloads JSON handoff packs and detects configured user API keys cleanly", () => {
    const plan = planGenerativeMediaRoute({
      handoffApproval: approval,
      manuscriptVisibility: "published",
      kind: "image-to-video",
      prompt: "컷 연출 테스트",
      negative: "",
      aspect: "landscape",
      frames: 81,
      strength: 0.45,
      hasUserApiKey: false,
      exhaustedTiers: [],
      managedRuntimeReady: false,
    });

    const parsed = JSON.parse(buildGenerativeHandoffJson(plan)) as Record<string, unknown>;
    expect(parsed.schema).toBe("toonstudio.generative-cloud-handoff/2");
    expect(parsed.spendingPolicy).toEqual(manualSpendingPolicy);
    expect(parsed.activeTier).toBe("cloud-free-credit");
    expect(parsed.cascadeOrder).toEqual(["user-key", "cloud-free-credit", "local-gpu"]);
    expect(Array.isArray(parsed.localGpuVramGuide)).toBe(true);

    expect(hasConfiguredUserApiKey([])).toBe(false);
    expect(hasConfiguredUserApiKey([{ enabled: false, apiKey: "sk-ignored" }])).toBe(false);
    expect(hasConfiguredUserApiKey([{ enabled: true, apiKey: "   " }])).toBe(false);
    expect(hasConfiguredUserApiKey([{ apiKey: "default-enabled-key" }])).toBe(true);
    expect(hasConfiguredUserApiKey([{ enabled: true, apiKey: "key-present" }])).toBe(true);
    expect(
      hasConfiguredUserApiKey([
        { enabled: true, apiKey: "", apiKeys: [{ enabled: true, apiKey: "profile-key" }] },
      ]),
    ).toBe(true);
    expect(
      hasConfiguredUserApiKey(
        [{ enabled: true, apiKey: "sk-ant-chat", provider: "anthropic", id: "anthropic-1" }],
        "image-to-video",
      ),
    ).toBe(false);
    expect(
      hasConfiguredUserApiKey(
        [{ enabled: true, apiKey: "msy_test", provider: "meshy" }],
        "image-to-3d",
      ),
    ).toBe(true);

    const protectedUnpublished = planGenerativeMediaRoute({
      kind: "image-to-video",
      prompt: "미공개 원고 액션 컷",
      negative: "",
      aspect: "portrait",
      frames: 49,
      strength: 0.45,
      hasUserApiKey: false,
      managedRuntimeReady: true,
      manuscriptVisibility: "unpublished",
    });
    expect(protectedUnpublished.activeTier).toBe("local-gpu");
    expect(protectedUnpublished.tiers[1].status).toBe("privacy-blocked");
    expect(protectedUnpublished.payload.externalUrl).toBe("");
    expect(protectedUnpublished.payload.structuredPayload.privacyBlocked).toBe(true);
  });

  it.each(["image-to-video", "render-to-2d", "image-to-3d"] as const)(
    "%s에서 공개 확인이 없으면 개인 키 유무와 소진에 관계없이 외부 전달용 원고를 만들지 않는다",
    (kind) => {
      const input = {
        kind, prompt: "미공개 결말", negative: "비공개 설정", aspect: "portrait",
        frames: 49, strength: 0.45, managedRuntimeReady: false,
      } as const;
      for (const plan of [
        planGenerativeMediaRoute({ ...input, hasUserApiKey: false }),
        planGenerativeMediaRoute({ ...input, hasUserApiKey: true, manuscriptVisibility: "unpublished" }),
        planGenerativeMediaRoute({ ...input, hasUserApiKey: true, exhaustedTiers: ["user-key"] }),
      ]) {
        expect(plan.activeTier).toBe("local-gpu");
        expect(plan.tiers[0].status).not.toBe("active");
        expect(plan.unblockedWithoutLocalGpu).toBe(false);
        expect(plan.tiers[1].status).toBe("privacy-blocked");
        expect(plan.tiers[1].externalUrl).toBeUndefined();
        expect(plan.payload.externalUrl).toBe("");
        expect(plan.payload.copyablePrompt).toBe("");
        expect(JSON.stringify(plan)).not.toContain(input.prompt);
        expect(JSON.stringify(plan)).not.toContain(input.negative);
        expect(plan.payload.structuredPayload).toEqual({ privacyBlocked: true });
        expect(() => buildGenerativeHandoffJson(plan)).toThrow(/원고/u);
        expect(() => downloadGenerativeHandoffJson(plan)).toThrow(/원고/u);
      }
    },
  );

  it("미확인 공개 상태·공급자 불일치·과금 조건·잔액 소진과 민감 입력을 직렬화 전에 차단한다", () => {
    const input = {
      kind: "image-to-video", prompt: "공개 예고편", negative: "마지막 컷",
      aspect: "portrait", frames: 49, strength: 0.45, hasUserApiKey: true, managedRuntimeReady: true,
      manuscriptVisibility: "published", handoffApproval: approval,
    } as const;
    for (const plan of [
      planGenerativeMediaRoute({ ...input, manuscriptVisibility: "unknown" }),
      planGenerativeMediaRoute({ ...input, handoffApproval: undefined }),
      planGenerativeMediaRoute({ ...input, handoffApproval: { ...approval, provider: "meshy-credit-3d" } }),
      planGenerativeMediaRoute({ ...input, handoffApproval: { ...approval, privacyAccepted: false } }),
      planGenerativeMediaRoute({ ...input, handoffApproval: { ...approval, freeBalanceConfirmed: false } }),
      planGenerativeMediaRoute({ ...input, prompt: "작가 author@example.test" }),
      planGenerativeMediaRoute({ ...input, negative: "password=fixture-only" }),
      planGenerativeMediaRoute({ ...input, exhaustedTiers: ["cloud-free-credit"] }),
      planGenerativeMediaRoute({ ...input, simulation: true }),
    ]) {
      expect(plan.payload.externalUrl).toBe("");
      expect(plan.tiers[1].externalUrl).toBeUndefined();
      expect(plan.payload.copyablePrompt).toBe("");
      expect(JSON.stringify(plan)).not.toMatch(/공개 예고편|마지막 컷|example\.test|fixture-only/u);
      expect(() => buildGenerativeHandoffJson(plan)).toThrow(/원고/u);
      expect(() => downloadGenerativeHandoffJson(plan)).toThrow(/원고/u);
    }
    const valid = planGenerativeMediaRoute(input);
    for (const policyOverride of [
      { spendScope: "all-credits" },
      { requestedMaxOverageUsd: 1 },
      { paidTopUpAllowed: true },
      { billingGuardEnforced: true },
      { providerBalanceVerified: true },
    ]) {
      const altered = JSON.parse(JSON.stringify(valid));
      Object.assign(altered.spendingPolicy, policyOverride);
      expect(() => buildGenerativeHandoffJson(altered)).toThrow(/원고/u);
    }
    const missingPolicy = JSON.parse(JSON.stringify(valid));
    delete missingPolicy.spendingPolicy;
    expect(() => buildGenerativeHandoffJson(missingPolicy)).toThrow(/원고/u);
    const json = buildGenerativeHandoffJson(valid);
    expect(JSON.parse(json)).toMatchObject({
      manualOnly: true, spendingPolicy: manualSpendingPolicy,
      payload: { target: "google-flow-veo", manualOnly: true, spendingPolicy: manualSpendingPolicy },
    });
    expect(json).not.toMatch(/Sora|Canva|Meshy|Cloudflare/u);
  });

  it("모든 전달 팩은 구매분을 제외하는 요청 정책만 내보내고 검증·강제 차단 상태를 만들어내지 않는다", () => {
    for (const kind of ["image-to-video", "render-to-2d", "image-to-3d"] as const) {
      for (const destination of creditDestinations(kind)) {
        const plan = planGenerativeMediaRoute({
          kind, prompt: "공개 장면의 연출", negative: "", aspect: "landscape", frames: 81,
          strength: 0.45, hasUserApiKey: true, managedRuntimeReady: false,
          manuscriptVisibility: "published", handoffApproval: { ...approval, provider: destination.id },
        });
        const json = buildGenerativeHandoffJson(plan);
        const parsed = JSON.parse(json);
        expect(parsed).toMatchObject({
          schema: "toonstudio.generative-cloud-handoff/2", manualOnly: true,
          spendingPolicy: manualSpendingPolicy,
          payload: { schema: "toonstudio.generative-handoff/2", spendingPolicy: manualSpendingPolicy },
        });
        expect(json).not.toMatch(/paidOverageBlocked|autoPaidUpgradeBlocked|zeroOverageGuard/u);
        expect(plan.payload.copyablePrompt).toContain("free or subscription-included allowance only");
        expect(plan.payload.copyablePrompt).toContain("Do not use purchased credits, paid top-ups, auto-recharge, or postpaid usage");
        expect(plan.payload.copyablePrompt).toContain("does not enforce billing limits");
      }
    }
  });

  it("triggers a JSON file download when running in a DOM environment", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:handoff-json");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const fakeAnchor = {
      href: "",
      download: "",
      rel: "",
      click: vi.fn(),
    };
    const originalDoc = globalThis.document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { createElement: vi.fn(() => fakeAnchor) },
    });

    try {
      const plan = planGenerativeMediaRoute({
        handoffApproval: { ...approval, provider: "google-ai-studio" },
        manuscriptVisibility: "published",
        kind: "render-to-2d",
        prompt: "웹툰 셀 채색",
        negative: "",
        aspect: "landscape",
        frames: 81,
        strength: 0.45,
        hasUserApiKey: false,
        managedRuntimeReady: false,
      });

      const filename = downloadGenerativeHandoffJson(plan);
      expect(filename).toBe("toonstudio-cloud-handoff-render-to-2d.json");
      expect(createObjectUrlSpy).toHaveBeenCalledOnce();
      expect(fakeAnchor.download).toBe("toonstudio-cloud-handoff-render-to-2d.json");
      expect(fakeAnchor.click).toHaveBeenCalledOnce();
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: originalDoc,
      });
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
    }
  });
});
