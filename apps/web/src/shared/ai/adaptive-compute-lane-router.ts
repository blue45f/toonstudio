/**
 * 통합 GPU + NPU + CPU 하드웨어 추상화(HAL) 및 4-레인 크레딧 차등 연산 라우터.
 *
 * 핵심 불변식:
 * - 단독 실행 최우선(Standalone-First): 보조 기기(`hasCompanionDevice: false`)와
 *   로컬 GPU(`hasLocalGpu: false`)가 모두 없는 저사양 단독 웹 사용자도 모든 핵심 작업을
 *   Lane 1 클라우드 GPU 표준 큐(무료 일일 슬로우 큐 포함)로 안전하게 완료할 수 있다.
 * - L0~L3 메모리 상한으로 저사양 기기 OOM을 사전 차단한다.
 * - 사용자 노출 라벨에는 존중하는 평어 한국어만 사용한다.
 */

export type GpuBackendKind = "webgpu" | "metal" | "vulkan" | "directml" | "none";
export type NpuBackendKind =
  | "apple_neural_engine" | "qualcomm_hexagon" | "intel_openvino" | "amd_xdna" | "webnn_npu" | "none";
export type CpuSimdKind = "wasm_simd" | "arm_neon" | "x86_avx512" | "scalar_js";
export type HardwareMemoryTier = "L0" | "L1" | "L2" | "L3";
export type ComputeLaneId =
  | "lane_0_local_device_free"
  | "lane_1_cloud_gpu_standard_queue"
  | "lane_2_cloud_gpu_priority_lora"
  | "lane_3_byok_direct";
export type ComputeAcceleratorTarget =
  | "local_gpu" | "local_npu" | "local_cpu" | "companion_gpu"
  | "cloud_gpu_standard" | "cloud_gpu_priority_lora" | "byok_provider_direct";
export type ComputeWorkloadKind =
  | "local_lut_style_preview" | "lightweight_text_dialogue" | "vision_colorize_cutout"
  | "three_d_lt_extraction" | "upscale_super_res" | "style_lora_inference" | "style_lora_training";
export type ComputeAccountTier = "guest" | "free" | "pro_verified" | "studio_team" | "enterprise_ip";
export type StandardQueueBillingMode =
  | "standard_credit_queue" | "free_daily_slow_queue" | "deferred_free_batch_queue";

export interface LocalGpuCapability {
  readonly available: boolean;
  readonly backend: GpuBackendKind;
  readonly vramMb: number;
  readonly supportsFp16?: boolean;
  readonly supportsSubgroups?: boolean;
}

export interface LocalNpuCapability {
  readonly available: boolean;
  readonly backend: NpuBackendKind;
  readonly topsEstimate: number;
  readonly memoryBudgetMb: number;
}

export interface LocalCpuCapability {
  readonly instructionSet: CpuSimdKind;
  readonly logicalCores: number;
  readonly systemRamMb: number;
  readonly supportsSharedArrayBuffer?: boolean;
}

export interface OptionalCompanionHardware {
  readonly paired: boolean;
  readonly gpuAvailable: boolean;
  readonly gpuBackend?: GpuBackendKind;
  readonly vramMb?: number;
  readonly optInEnabled: boolean;
}

export interface UnifiedHardwareProfile {
  readonly gpu: LocalGpuCapability;
  readonly npu: LocalNpuCapability;
  readonly cpu: LocalCpuCapability;
  readonly hasLocalGpu?: boolean;
  readonly hasCompanionDevice: boolean;
  readonly companion?: OptionalCompanionHardware;
}

export interface HardwareMemoryCapPolicy {
  readonly tier: HardwareMemoryTier;
  readonly labelKo: string;
  readonly minRamMb: number;
  readonly hardLocalModelMemoryCapMb: number;
  readonly maxConcurrentLocalModels: number;
  readonly supportsLocalVisionGpu: boolean;
  readonly supportsLocalLightweightText: boolean;
}

export interface ComputeRoutingRequest {
  readonly workload: ComputeWorkloadKind;
  readonly hardware: UnifiedHardwareProfile;
  readonly accountTier: ComputeAccountTier;
  readonly availableCredits: number;
  readonly freeDailySlowQueueUsedToday: number;
  readonly freeDailySlowQueueDailyCap?: number;
  readonly byokConfigured: boolean;
  readonly preferByokWhenConfigured?: boolean;
  readonly userConfirmedPriorityQuote?: boolean;
  readonly estimatedModelMemoryMb?: number;
  readonly requestedLoraTrainingSamples?: number;
}

export interface ComputeLaneUxMeta {
  readonly lane: ComputeLaneId;
  readonly labelKo: string;
  readonly shortBadgeKo: string;
  readonly descriptionKo: string;
}

export interface ComputeRoutingDecision {
  readonly allowed: boolean;
  readonly standaloneGuaranteed: boolean;
  readonly lane: ComputeLaneId;
  readonly laneLabelKo: string;
  readonly laneShortBadgeKo: string;
  readonly accelerator: ComputeAcceleratorTarget;
  readonly memoryTier: HardwareMemoryTier;
  readonly hardMemoryCapMb: number;
  readonly estimatedCreditCost: number;
  readonly standardQueueMode: StandardQueueBillingMode | null;
  readonly estimatedWaitSeconds: number;
  readonly remainingFreeSlowQueueToday: number;
  readonly requiresUserConfirmation: boolean;
  readonly fallbackLane: ComputeLaneId | null;
  readonly reasonCode: string;
  readonly guidanceKo: string;
}

export const DEFAULT_FREE_DAILY_SLOW_QUEUE_CAP = 5;

export const HARDWARE_MEMORY_CAP_POLICIES: Readonly<Record<HardwareMemoryTier, HardwareMemoryCapPolicy>> =
  Object.freeze({
    L0: Object.freeze({
      tier: "L0", labelKo: "저사양 메모리 보호 (4GB 미만)", minRamMb: 0,
      hardLocalModelMemoryCapMb: 512, maxConcurrentLocalModels: 1,
      supportsLocalVisionGpu: false, supportsLocalLightweightText: false,
    }),
    L1: Object.freeze({
      tier: "L1", labelKo: "기본 메모리 균형 (4~8GB 미만)", minRamMb: 4_096,
      hardLocalModelMemoryCapMb: 1_536, maxConcurrentLocalModels: 1,
      supportsLocalVisionGpu: false, supportsLocalLightweightText: true,
    }),
    L2: Object.freeze({
      tier: "L2", labelKo: "표준 작업 메모리 (8~16GB 미만)", minRamMb: 8_192,
      hardLocalModelMemoryCapMb: 4_096, maxConcurrentLocalModels: 2,
      supportsLocalVisionGpu: true, supportsLocalLightweightText: true,
    }),
    L3: Object.freeze({
      tier: "L3", labelKo: "고성능 로컬 가속 (16GB 이상)", minRamMb: 16_384,
      hardLocalModelMemoryCapMb: 8_192, maxConcurrentLocalModels: 3,
      supportsLocalVisionGpu: true, supportsLocalLightweightText: true,
    }),
  });

export const COMPUTE_LANE_UX_META: Readonly<Record<ComputeLaneId, ComputeLaneUxMeta>> = Object.freeze({
  lane_0_local_device_free: Object.freeze({
    lane: "lane_0_local_device_free",
    labelKo: "내 기기 가속 (무료)",
    shortBadgeKo: "로컬 0 cr",
    descriptionKo: "현재 기기의 GPU·NPU·CPU 자원으로 크레딧 소모 없이 처리해요.",
  }),
  lane_1_cloud_gpu_standard_queue: Object.freeze({
    lane: "lane_1_cloud_gpu_standard_queue",
    labelKo: "클라우드 GPU 표준 큐 (저사양 기기 권장)",
    shortBadgeKo: "표준 큐",
    descriptionKo: "저사양 기기나 GPU가 없는 환경에서도 끊김 없이 클라우드에서 처리해요.",
  }),
  lane_2_cloud_gpu_priority_lora: Object.freeze({
    lane: "lane_2_cloud_gpu_priority_lora",
    labelKo: "화풍 LoRA 전용 버스트",
    shortBadgeKo: "전용 버스트",
    descriptionKo: "사전 견적 확인과 인증 멤버십을 거쳐 전용 화풍 GPU에서 처리해요.",
  }),
  lane_3_byok_direct: Object.freeze({
    lane: "lane_3_byok_direct",
    labelKo: "내 AI 키 직접 연결 (플랫폼 크레딧 0)",
    shortBadgeKo: "내 키 0 cr",
    descriptionKo: "등록한 개인 공급자 키로 브라우저에서 직접 호출해 플랫폼 크레딧이 들지 않아요.",
  }),
});

interface WorkloadSpec {
  readonly coreStandaloneWorkload: boolean;
  readonly defaultMemoryMb: number;
  readonly standardQueueCredits: number;
  readonly byokSupported: boolean;
  readonly requiresGpuForLocal: boolean;
  readonly prefersNpuThenCpu: boolean;
}

const WORKLOAD_SPECS: Readonly<Record<ComputeWorkloadKind, WorkloadSpec>> = Object.freeze({
  local_lut_style_preview: Object.freeze({
    coreStandaloneWorkload: true, defaultMemoryMb: 64, standardQueueCredits: 0,
    byokSupported: false, requiresGpuForLocal: false, prefersNpuThenCpu: false,
  }),
  lightweight_text_dialogue: Object.freeze({
    coreStandaloneWorkload: true, defaultMemoryMb: 1_200, standardQueueCredits: 1,
    byokSupported: true, requiresGpuForLocal: false, prefersNpuThenCpu: true,
  }),
  vision_colorize_cutout: Object.freeze({
    coreStandaloneWorkload: true, defaultMemoryMb: 1_800, standardQueueCredits: 2,
    byokSupported: true, requiresGpuForLocal: true, prefersNpuThenCpu: false,
  }),
  three_d_lt_extraction: Object.freeze({
    coreStandaloneWorkload: true, defaultMemoryMb: 2_400, standardQueueCredits: 2,
    byokSupported: false, requiresGpuForLocal: true, prefersNpuThenCpu: false,
  }),
  upscale_super_res: Object.freeze({
    coreStandaloneWorkload: true, defaultMemoryMb: 2_800, standardQueueCredits: 3,
    byokSupported: false, requiresGpuForLocal: true, prefersNpuThenCpu: false,
  }),
  style_lora_inference: Object.freeze({
    coreStandaloneWorkload: false, defaultMemoryMb: 6_144, standardQueueCredits: 3,
    byokSupported: false, requiresGpuForLocal: true, prefersNpuThenCpu: false,
  }),
  style_lora_training: Object.freeze({
    coreStandaloneWorkload: false, defaultMemoryMb: 16_384, standardQueueCredits: 50,
    byokSupported: false, requiresGpuForLocal: true, prefersNpuThenCpu: false,
  }),
});

const VERIFIED_LORA_TIERS: ReadonlySet<ComputeAccountTier> = new Set([
  "pro_verified", "studio_team", "enterprise_ip",
]);

function clampNonNegativeInt(value: number, fallback = 0): number {
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** 실제 가용 로컬 GPU 존재 여부를 정규화한다. */
export function hasUsableLocalGpu(profile: UnifiedHardwareProfile): boolean {
  if (profile.hasLocalGpu === false) return false;
  return profile.gpu.available && profile.gpu.backend !== "none" && clampNonNegativeInt(profile.gpu.vramMb) >= 1_024;
}

/** 실제 가용 로컬 NPU 존재 여부를 정규화한다. */
export function hasUsableLocalNpu(profile: UnifiedHardwareProfile): boolean {
  return profile.npu.available && profile.npu.backend !== "none" && clampNonNegativeInt(profile.npu.memoryBudgetMb) >= 512;
}

/** 시스템 RAM과 가속기 사양을 기준으로 L0~L3 메모리 상한 티어를 판정한다. */
export function classifyHardwareMemoryTier(profile: UnifiedHardwareProfile): HardwareMemoryTier {
  const ramMb = clampNonNegativeInt(profile.cpu.systemRamMb);
  const vramMb = hasUsableLocalGpu(profile) ? clampNonNegativeInt(profile.gpu.vramMb) : 0;
  if (ramMb < 4_096) return "L0";
  if (ramMb < 8_192) return "L1";
  return ramMb >= 16_384 && (vramMb >= 6_144 || hasUsableLocalNpu(profile)) ? "L3" : "L2";
}

/** 현재 하드웨어 프로필에 적용되는 메모리 상한 정책을 반환한다. */
export function resolveHardwareMemoryCapPolicy(profile: UnifiedHardwareProfile): HardwareMemoryCapPolicy {
  return HARDWARE_MEMORY_CAP_POLICIES[classifyHardwareMemoryTier(profile)];
}

/** 화풍 LoRA 전용 버스트 작업의 선불 크레딧 견적(추론 2~5 cr, 학습 50~100 cr)을 산출한다. */
export function quotePriorityLoraCredits(
  workload: "style_lora_inference" | "style_lora_training",
  requestedSamples = 12,
): number {
  if (workload === "style_lora_inference") {
    return requestedSamples > 4 ? 5 : requestedSamples > 1 ? 3 : 2;
  }
  const safeSamples = Math.max(5, Math.min(40, clampNonNegativeInt(requestedSamples, 12)));
  return Math.max(50, Math.min(100, 50 + Math.round(((safeSamples - 5) / 35) * 50)));
}

function canUseOptionalCompanionGpu(profile: UnifiedHardwareProfile, requiredMemoryMb: number): boolean {
  const comp = profile.companion;
  if (!profile.hasCompanionDevice || !comp || !comp.paired || !comp.optInEnabled || !comp.gpuAvailable) {
    return false;
  }
  return clampNonNegativeInt(comp.vramMb ?? 0) >= requiredMemoryMb;
}

function resolveLocalLane0Accelerator(
  workload: ComputeWorkloadKind,
  spec: WorkloadSpec,
  profile: UnifiedHardwareProfile,
  cap: HardwareMemoryCapPolicy,
  requiredMemoryMb: number,
): ComputeAcceleratorTarget | null {
  if (workload === "local_lut_style_preview") {
    return hasUsableLocalGpu(profile) ? "local_gpu" : "local_cpu";
  }
  if (spec.prefersNpuThenCpu) {
    if (
      hasUsableLocalNpu(profile) &&
      requiredMemoryMb <= cap.hardLocalModelMemoryCapMb &&
      requiredMemoryMb <= clampNonNegativeInt(profile.npu.memoryBudgetMb)
    ) {
      return "local_npu";
    }
    const cpuReady =
      cap.supportsLocalLightweightText &&
      requiredMemoryMb <= cap.hardLocalModelMemoryCapMb &&
      profile.cpu.instructionSet !== "scalar_js" &&
      clampNonNegativeInt(profile.cpu.logicalCores) >= 4;
    return cpuReady ? "local_cpu" : null;
  }
  if (spec.requiresGpuForLocal) {
    if (
      cap.supportsLocalVisionGpu &&
      hasUsableLocalGpu(profile) &&
      requiredMemoryMb <= cap.hardLocalModelMemoryCapMb &&
      requiredMemoryMb <= clampNonNegativeInt(profile.gpu.vramMb)
    ) {
      return "local_gpu";
    }
    if (canUseOptionalCompanionGpu(profile, requiredMemoryMb)) return "companion_gpu";
  }
  return null;
}

function buildDecision(
  lane: ComputeLaneId,
  partial: Omit<ComputeRoutingDecision, "lane" | "laneLabelKo" | "laneShortBadgeKo">,
): ComputeRoutingDecision {
  const meta = COMPUTE_LANE_UX_META[lane];
  return Object.freeze({ lane, laneLabelKo: meta.labelKo, laneShortBadgeKo: meta.shortBadgeKo, ...partial });
}

function routePriorityLoraLane(
  request: ComputeRoutingRequest,
  workload: "style_lora_inference" | "style_lora_training",
  cap: HardwareMemoryCapPolicy,
  availableCredits: number,
  remainingFreeSlowQueueToday: number,
): ComputeRoutingDecision {
  const quotedCredits = quotePriorityLoraCredits(workload, request.requestedLoraTrainingSamples);
  const base = {
    accelerator: "cloud_gpu_priority_lora" as const,
    memoryTier: cap.tier,
    hardMemoryCapMb: cap.hardLocalModelMemoryCapMb,
    estimatedCreditCost: quotedCredits,
    standardQueueMode: null,
    remainingFreeSlowQueueToday,
    fallbackLane: "lane_0_local_device_free" as const,
  };
  if (!VERIFIED_LORA_TIERS.has(request.accountTier)) {
    return buildDecision("lane_2_cloud_gpu_priority_lora", {
      ...base, allowed: false, standaloneGuaranteed: false, estimatedWaitSeconds: 0,
      requiresUserConfirmation: false, reasonCode: "lora_verified_tier_required",
      guidanceKo: "화풍 LoRA 전용 버스트는 인증된 프로·스튜디오 멤버십에서 사용할 수 있어요. 로컬 무료 LUT 미리보기는 바로 이용할 수 있어요.",
    });
  }
  if (availableCredits < quotedCredits) {
    return buildDecision("lane_2_cloud_gpu_priority_lora", {
      ...base, allowed: false, standaloneGuaranteed: false, estimatedWaitSeconds: 0,
      requiresUserConfirmation: false, reasonCode: "lora_insufficient_prepaid_credits",
      guidanceKo: `예상 ${quotedCredits} 크레딧이 필요해요(현재 보유 ${availableCredits} cr). 크레딧 충전 전에는 로컬 무료 색감 미리보기를 사용해 보세요.`,
    });
  }
  const waitSec = workload === "style_lora_training" ? 420 : 12;
  if (!request.userConfirmedPriorityQuote) {
    return buildDecision("lane_2_cloud_gpu_priority_lora", {
      ...base, allowed: false, standaloneGuaranteed: false, estimatedWaitSeconds: waitSec,
      requiresUserConfirmation: true, reasonCode: "lora_explicit_quote_confirmation_required",
      guidanceKo: `화풍 LoRA 전용 버스트 실행 전 예상 ${quotedCredits} 크레딧 사용을 먼저 확인해 주세요.`,
    });
  }
  return buildDecision("lane_2_cloud_gpu_priority_lora", {
    ...base, allowed: true, standaloneGuaranteed: true, estimatedWaitSeconds: waitSec,
    requiresUserConfirmation: false, reasonCode: "lora_priority_burst_ready",
    guidanceKo: `사전 확인된 ${quotedCredits} 크레딧으로 화풍 LoRA 전용 버스트를 시작해요.`,
  });
}

/** 4-레인 연산 라우팅 결정기: 저사양 단독 웹 사용자도 핵심 작업을 절대 차단하지 않는다. */
export function routeComputeWorkload(request: ComputeRoutingRequest): ComputeRoutingDecision {
  const spec = WORKLOAD_SPECS[request.workload];
  const cap = resolveHardwareMemoryCapPolicy(request.hardware);
  const requiredMemoryMb = clampNonNegativeInt(request.estimatedModelMemoryMb ?? spec.defaultMemoryMb, spec.defaultMemoryMb);
  const availableCredits = clampNonNegativeInt(request.availableCredits);
  const dailyCap = Math.max(1, clampNonNegativeInt(request.freeDailySlowQueueDailyCap ?? DEFAULT_FREE_DAILY_SLOW_QUEUE_CAP, DEFAULT_FREE_DAILY_SLOW_QUEUE_CAP));
  const remainingFreeSlowQueueToday = Math.max(0, dailyCap - clampNonNegativeInt(request.freeDailySlowQueueUsedToday));

  if (request.workload === "style_lora_inference" || request.workload === "style_lora_training") {
    return routePriorityLoraLane(request, request.workload, cap, availableCredits, remainingFreeSlowQueueToday);
  }

  if (request.byokConfigured && spec.byokSupported && request.preferByokWhenConfigured !== false) {
    return buildDecision("lane_3_byok_direct", {
      allowed: true, standaloneGuaranteed: true, accelerator: "byok_provider_direct",
      memoryTier: cap.tier, hardMemoryCapMb: cap.hardLocalModelMemoryCapMb, estimatedCreditCost: 0,
      standardQueueMode: null, estimatedWaitSeconds: 4, remainingFreeSlowQueueToday,
      requiresUserConfirmation: false, fallbackLane: "lane_1_cloud_gpu_standard_queue",
      reasonCode: "byok_direct_zero_platform_credit",
      guidanceKo: "등록한 개인 AI 키로 직접 연결해요. 플랫폼 크레딧은 차감되지 않아요.",
    });
  }

  const localAccel = resolveLocalLane0Accelerator(request.workload, spec, request.hardware, cap, requiredMemoryMb);
  if (localAccel) {
    const guidanceMap: Readonly<Record<"local_gpu" | "local_npu" | "local_cpu" | "companion_gpu", string>> = {
      companion_gpu: "연결한 보조 기기 GPU 가속을 선택해 무료로 처리해요.",
      local_npu: "내 기기 NPU 가속으로 크레딧 없이 빠르게 처리해요.",
      local_gpu: "내 기기 GPU 가속으로 크레딧 없이 바로 처리해요.",
      local_cpu: "내 기기 CPU 가속으로 크레딧 없이 안전하게 처리해요.",
    };
    return buildDecision("lane_0_local_device_free", {
      allowed: true, standaloneGuaranteed: true, accelerator: localAccel,
      memoryTier: cap.tier, hardMemoryCapMb: cap.hardLocalModelMemoryCapMb, estimatedCreditCost: 0,
      standardQueueMode: null, estimatedWaitSeconds: localAccel === "local_cpu" ? 6 : 2,
      remainingFreeSlowQueueToday, requiresUserConfirmation: false,
      fallbackLane: "lane_1_cloud_gpu_standard_queue", reasonCode: `local_${localAccel}_selected`,
      guidanceKo: guidanceMap[localAccel as keyof typeof guidanceMap],
    });
  }

  // Lane 1: 클라우드 GPU 표준 큐 (저사양·무GPU 단독 웹 사용자 구제 경로)
  if (availableCredits >= spec.standardQueueCredits) {
    return buildDecision("lane_1_cloud_gpu_standard_queue", {
      allowed: true, standaloneGuaranteed: spec.coreStandaloneWorkload, accelerator: "cloud_gpu_standard",
      memoryTier: cap.tier, hardMemoryCapMb: cap.hardLocalModelMemoryCapMb,
      estimatedCreditCost: spec.standardQueueCredits, standardQueueMode: "standard_credit_queue",
      estimatedWaitSeconds: 15, remainingFreeSlowQueueToday, requiresUserConfirmation: false,
      fallbackLane: "lane_0_local_device_free", reasonCode: "cloud_standard_credit_queue_ready",
      guidanceKo: `현재 기기 메모리 보호 기준(${cap.tier})에 맞춰 클라우드 GPU 표준 큐(${spec.standardQueueCredits} cr, 약 15초 대기)로 처리해요.`,
    });
  }
  if (remainingFreeSlowQueueToday > 0) {
    return buildDecision("lane_1_cloud_gpu_standard_queue", {
      allowed: true, standaloneGuaranteed: spec.coreStandaloneWorkload, accelerator: "cloud_gpu_standard",
      memoryTier: cap.tier, hardMemoryCapMb: cap.hardLocalModelMemoryCapMb, estimatedCreditCost: 0,
      standardQueueMode: "free_daily_slow_queue", estimatedWaitSeconds: 45,
      remainingFreeSlowQueueToday: remainingFreeSlowQueueToday - 1, requiresUserConfirmation: false,
      fallbackLane: "lane_0_local_device_free", reasonCode: "cloud_free_daily_slow_queue_standalone_rescue",
      guidanceKo: `무료 일일 슬로우 큐(오늘 잔여 ${remainingFreeSlowQueueToday - 1}회, 약 45초 대기)로 저사양 기기에서도 바로 이어서 작업할 수 있어요.`,
    });
  }
  return buildDecision("lane_1_cloud_gpu_standard_queue", {
    allowed: true, standaloneGuaranteed: spec.coreStandaloneWorkload, accelerator: "cloud_gpu_standard",
    memoryTier: cap.tier, hardMemoryCapMb: cap.hardLocalModelMemoryCapMb, estimatedCreditCost: 0,
    standardQueueMode: "deferred_free_batch_queue", estimatedWaitSeconds: 180,
    remainingFreeSlowQueueToday: 0, requiresUserConfirmation: false, fallbackLane: "lane_3_byok_direct",
    reasonCode: "cloud_deferred_free_batch_queue_ready",
    guidanceKo: "오늘의 우선 무료 슬로우 큐를 모두 사용해 여유 배치 대기열(약 3분 예상)로 접수해요. 내 AI 키를 연결하면 대기 없이 바로 실행할 수 있어요.",
  });
}
