import { describe, expect, it } from "vitest";

import {
  COMPUTE_LANE_UX_META,
  HARDWARE_MEMORY_CAP_POLICIES,
  classifyHardwareMemoryTier,
  quotePriorityLoraCredits,
  resolveHardwareMemoryCapPolicy,
  routeComputeWorkload,
  type ComputeWorkloadKind,
  type UnifiedHardwareProfile,
} from "./adaptive-compute-lane-router";

const LOW_SPEC_STANDALONE_L0: UnifiedHardwareProfile = {
  gpu: { available: false, backend: "none", vramMb: 0 },
  npu: { available: false, backend: "none", topsEstimate: 0, memoryBudgetMb: 0 },
  cpu: { instructionSet: "scalar_js", logicalCores: 2, systemRamMb: 2_048 },
  hasLocalGpu: false,
  hasCompanionDevice: false,
};

const ENTRY_NPU_LAPTOP_L1: UnifiedHardwareProfile = {
  gpu: { available: false, backend: "none", vramMb: 0 },
  npu: {
    available: true,
    backend: "qualcomm_hexagon",
    topsEstimate: 45,
    memoryBudgetMb: 1_536,
  },
  cpu: { instructionSet: "arm_neon", logicalCores: 8, systemRamMb: 6_144 },
  hasLocalGpu: false,
  hasCompanionDevice: false,
};

const ENTRY_CPU_SIMD_L1: UnifiedHardwareProfile = {
  gpu: { available: false, backend: "none", vramMb: 0 },
  npu: { available: false, backend: "none", topsEstimate: 0, memoryBudgetMb: 0 },
  cpu: { instructionSet: "wasm_simd", logicalCores: 4, systemRamMb: 4_096 },
  hasLocalGpu: false,
  hasCompanionDevice: false,
};

const MID_GPU_DESKTOP_L2: UnifiedHardwareProfile = {
  gpu: { available: true, backend: "webgpu", vramMb: 4_096, supportsFp16: true },
  npu: { available: false, backend: "none", topsEstimate: 0, memoryBudgetMb: 0 },
  cpu: { instructionSet: "x86_avx512", logicalCores: 8, systemRamMb: 12_288 },
  hasLocalGpu: true,
  hasCompanionDevice: false,
};

const HIGH_SPEC_APPLE_L3: UnifiedHardwareProfile = {
  gpu: {
    available: true,
    backend: "metal",
    vramMb: 16_384,
    supportsFp16: true,
    supportsSubgroups: true,
  },
  npu: {
    available: true,
    backend: "apple_neural_engine",
    topsEstimate: 38,
    memoryBudgetMb: 4_096,
  },
  cpu: {
    instructionSet: "arm_neon",
    logicalCores: 12,
    systemRamMb: 32_768,
    supportsSharedArrayBuffer: true,
  },
  hasLocalGpu: true,
  hasCompanionDevice: false,
};

describe("adaptive-compute-lane-router", () => {
  it("메모리 상한 티어(L0~L3)를 RAM과 GPU·NPU 사양에 따라 투명하게 분류한다", () => {
    expect(classifyHardwareMemoryTier(LOW_SPEC_STANDALONE_L0)).toBe("L0");
    expect(classifyHardwareMemoryTier(ENTRY_NPU_LAPTOP_L1)).toBe("L1");
    expect(classifyHardwareMemoryTier(MID_GPU_DESKTOP_L2)).toBe("L2");
    expect(classifyHardwareMemoryTier(HIGH_SPEC_APPLE_L3)).toBe("L3");

    expect(resolveHardwareMemoryCapPolicy(LOW_SPEC_STANDALONE_L0).hardLocalModelMemoryCapMb).toBe(512);
    expect(HARDWARE_MEMORY_CAP_POLICIES.L3.hardLocalModelMemoryCapMb).toBe(8_192);
  });

  it("단독 실행 불변식: 저사양·무GPU·무동반기기 무료 사용자도 모든 핵심 작업을 차단 없이 수행한다", () => {
    const coreWorkloads: readonly ComputeWorkloadKind[] = [
      "local_lut_style_preview",
      "lightweight_text_dialogue",
      "vision_colorize_cutout",
      "three_d_lt_extraction",
      "upscale_super_res",
    ];

    for (const workload of coreWorkloads) {
      const decision = routeComputeWorkload({
        workload,
        hardware: LOW_SPEC_STANDALONE_L0,
        accountTier: "guest",
        availableCredits: 0,
        freeDailySlowQueueUsedToday: 0,
        byokConfigured: false,
      });

      expect(decision.allowed).toBe(true);
      expect(decision.standaloneGuaranteed).toBe(true);
      expect(decision.memoryTier).toBe("L0");
      if (workload === "local_lut_style_preview") {
        expect(decision.lane).toBe("lane_0_local_device_free");
        expect(decision.estimatedCreditCost).toBe(0);
      } else {
        expect(decision.lane).toBe("lane_1_cloud_gpu_standard_queue");
        expect(decision.standardQueueMode).toBe("free_daily_slow_queue");
        expect(decision.estimatedCreditCost).toBe(0);
        expect(decision.estimatedWaitSeconds).toBeGreaterThan(0);
      }
    }
  });

  it("저사양 기기 무료 일일 슬로우 큐를 모두 소진해도 핵심 작업을 강제 차단하지 않고 여유 배치 큐로 접수한다", () => {
    const decision = routeComputeWorkload({
      workload: "three_d_lt_extraction",
      hardware: LOW_SPEC_STANDALONE_L0,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 5,
      byokConfigured: false,
    });

    expect(decision.allowed).toBe(true);
    expect(decision.lane).toBe("lane_1_cloud_gpu_standard_queue");
    expect(decision.standardQueueMode).toBe("deferred_free_batch_queue");
    expect(decision.estimatedCreditCost).toBe(0);
    expect(decision.remainingFreeSlowQueueToday).toBe(0);
  });

  it("저사양 단독 사용자가 크레딧을 보유하면 Lane 1 표준 크레딧 큐(1~3 cr)로 빠르게 라우팅한다", () => {
    const decision = routeComputeWorkload({
      workload: "upscale_super_res",
      hardware: LOW_SPEC_STANDALONE_L0,
      accountTier: "free",
      availableCredits: 10,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
    });

    expect(decision.allowed).toBe(true);
    expect(decision.lane).toBe("lane_1_cloud_gpu_standard_queue");
    expect(decision.standardQueueMode).toBe("standard_credit_queue");
    expect(decision.estimatedCreditCost).toBe(3);
    expect(decision.laneLabelKo).toBe("클라우드 GPU 표준 큐 (저사양 기기 권장)");
  });

  it("Lane 0: 3D/LT·비전은 로컬 GPU로, 1B~3B 경량 텍스트는 NPU->CPU 순서로 무료 실행한다", () => {
    const gpuDecision = routeComputeWorkload({
      workload: "three_d_lt_extraction",
      hardware: HIGH_SPEC_APPLE_L3,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
    });
    expect(gpuDecision.lane).toBe("lane_0_local_device_free");
    expect(gpuDecision.accelerator).toBe("local_gpu");
    expect(gpuDecision.estimatedCreditCost).toBe(0);
    expect(gpuDecision.laneLabelKo).toBe("내 기기 가속 (무료)");

    const npuDecision = routeComputeWorkload({
      workload: "lightweight_text_dialogue",
      hardware: ENTRY_NPU_LAPTOP_L1,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
    });
    expect(npuDecision.lane).toBe("lane_0_local_device_free");
    expect(npuDecision.accelerator).toBe("local_npu");
    expect(npuDecision.estimatedCreditCost).toBe(0);

    const cpuDecision = routeComputeWorkload({
      workload: "lightweight_text_dialogue",
      hardware: ENTRY_CPU_SIMD_L1,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
    });
    expect(cpuDecision.lane).toBe("lane_0_local_device_free");
    expect(cpuDecision.accelerator).toBe("local_cpu");
    expect(cpuDecision.estimatedCreditCost).toBe(0);
  });

  it("선택형 동반 기기 GPU 부스트는 사용자가 명시적으로 켜고 페어링했을 때만 Lane 0 가속에 참여한다", () => {
    const optedInHardware: UnifiedHardwareProfile = {
      ...LOW_SPEC_STANDALONE_L0,
      hasCompanionDevice: true,
      companion: {
        paired: true,
        gpuAvailable: true,
        gpuBackend: "metal",
        vramMb: 8_192,
        optInEnabled: true,
      },
    };
    const boosted = routeComputeWorkload({
      workload: "three_d_lt_extraction",
      hardware: optedInHardware,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
    });
    expect(boosted.lane).toBe("lane_0_local_device_free");
    expect(boosted.accelerator).toBe("companion_gpu");
    expect(boosted.estimatedCreditCost).toBe(0);

    const optedOutHardware: UnifiedHardwareProfile = {
      ...optedInHardware,
      companion: { ...optedInHardware.companion!, optInEnabled: false },
    };
    const standalone = routeComputeWorkload({
      workload: "three_d_lt_extraction",
      hardware: optedOutHardware,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
    });
    expect(standalone.lane).toBe("lane_1_cloud_gpu_standard_queue");
  });

  it("Lane 3: BYOK가 설정된 지원 작업은 플랫폼 크레딧 0으로 직접 연결한다", () => {
    const decision = routeComputeWorkload({
      workload: "lightweight_text_dialogue",
      hardware: LOW_SPEC_STANDALONE_L0,
      accountTier: "guest",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 5,
      byokConfigured: true,
    });

    expect(decision.allowed).toBe(true);
    expect(decision.lane).toBe("lane_3_byok_direct");
    expect(decision.accelerator).toBe("byok_provider_direct");
    expect(decision.estimatedCreditCost).toBe(0);
  });

  it("Lane 2 화풍 LoRA 전용 버스트는 인증 티어·선불 크레딧·명시적 사전 확인이 모두 갖춰져야 승인한다", () => {
    expect(quotePriorityLoraCredits("style_lora_inference", 1)).toBe(2);
    expect(quotePriorityLoraCredits("style_lora_inference", 6)).toBe(5);
    expect(quotePriorityLoraCredits("style_lora_training", 5)).toBe(50);
    expect(quotePriorityLoraCredits("style_lora_training", 40)).toBe(100);

    const freeRejected = routeComputeWorkload({
      workload: "style_lora_training",
      hardware: HIGH_SPEC_APPLE_L3,
      accountTier: "free",
      availableCredits: 500,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
      userConfirmedPriorityQuote: true,
    });
    expect(freeRejected.allowed).toBe(false);
    expect(freeRejected.reasonCode).toBe("lora_verified_tier_required");
    expect(freeRejected.fallbackLane).toBe("lane_0_local_device_free");

    const needsConfirm = routeComputeWorkload({
      workload: "style_lora_training",
      hardware: HIGH_SPEC_APPLE_L3,
      accountTier: "pro_verified",
      availableCredits: 100,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
      userConfirmedPriorityQuote: false,
      requestedLoraTrainingSamples: 20,
    });
    expect(needsConfirm.allowed).toBe(false);
    expect(needsConfirm.requiresUserConfirmation).toBe(true);
    expect(needsConfirm.estimatedCreditCost).toBeGreaterThanOrEqual(50);
    expect(needsConfirm.estimatedCreditCost).toBeLessThanOrEqual(100);

    const approved = routeComputeWorkload({
      workload: "style_lora_training",
      hardware: HIGH_SPEC_APPLE_L3,
      accountTier: "pro_verified",
      availableCredits: 100,
      freeDailySlowQueueUsedToday: 0,
      byokConfigured: false,
      userConfirmedPriorityQuote: true,
      requestedLoraTrainingSamples: 20,
    });
    expect(approved.allowed).toBe(true);
    expect(approved.lane).toBe("lane_2_cloud_gpu_priority_lora");
    expect(approved.laneLabelKo).toBe("화풍 LoRA 전용 버스트");
  });

  it("모든 사용자 노출 UX 라벨과 안내 문구에 부정적 표현('페널티')을 절대 포함하지 않는다", () => {
    for (const meta of Object.values(COMPUTE_LANE_UX_META)) {
      expect(meta.labelKo).not.toMatch(/페널티|패널티/u);
      expect(meta.shortBadgeKo).not.toMatch(/페널티|패널티/u);
      expect(meta.descriptionKo).not.toMatch(/페널티|패널티/u);
    }
    const lowSpecDecision = routeComputeWorkload({
      workload: "vision_colorize_cutout",
      hardware: LOW_SPEC_STANDALONE_L0,
      accountTier: "free",
      availableCredits: 0,
      freeDailySlowQueueUsedToday: 5,
      byokConfigured: false,
    });
    expect(lowSpecDecision.guidanceKo).not.toMatch(/페널티|패널티/u);
  });
});
