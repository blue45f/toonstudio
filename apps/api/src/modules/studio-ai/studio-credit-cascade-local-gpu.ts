import type {
  CreditCascadeStepStatus,
  CreditCascadeTaskKind,
  LocalGpuCapabilitiesInput,
  LocalGpuHandoffReasonCode,
  LocalGpuHandoffTarget,
  LocalGpuLane,
  LocalGpuQuantizationRecommendation,
  LocalGpuTargetId,
  Tier3LocalGpuHandoffPlan,
} from "./studio-credit-cascade-types";

/** 클라이언트 GPU 메모리(VRAM 또는 통합 메모리)에 맞는 양자화·모델 등급을 계산한다. */
export function recommendLocalGpuTier(
  capabilities?: LocalGpuCapabilitiesInput,
): LocalGpuQuantizationRecommendation {
  const dedicatedVram = typeof capabilities?.vramGb === "number" && Number.isFinite(capabilities.vramGb)
    ? Math.max(0, capabilities.vramGb)
    : 0;
  const unifiedEquivalent =
    typeof capabilities?.unifiedMemoryGb === "number" && Number.isFinite(capabilities.unifiedMemoryGb)
      ? Math.max(0, Math.floor(capabilities.unifiedMemoryGb * 0.65))
      : 0;
  const effectiveVramGb = Math.max(dedicatedVram, unifiedEquivalent);

  if (effectiveVramGb >= 24) {
    return {
      vramTier: "24gb-plus",
      effectiveVramGb,
      quantization: "Q8_0 / FP16",
      modelClassKo: "14B~32B 고품질 로컬 모델 (Q8_0 / FP16)",
    };
  }
  if (effectiveVramGb >= 16) {
    return {
      vramTier: "16gb",
      effectiveVramGb,
      quantization: "Q6_K / Q8_0",
      modelClassKo: "14B 고품질 로컬 모델 (Q6_K)",
    };
  }
  if (effectiveVramGb >= 12) {
    return {
      vramTier: "12gb",
      effectiveVramGb,
      quantization: "Q4_K_M / Q5_K_M",
      modelClassKo: "8B~14B 균형형 로컬 모델 (Q4_K_M)",
    };
  }
  if (effectiveVramGb >= 8) {
    return {
      vramTier: "8gb",
      effectiveVramGb,
      quantization: "Q4_K_M",
      modelClassKo: "7B~8B 표준 로컬 모델 (Q4_K_M)",
    };
  }
  if (effectiveVramGb >= 4) {
    return {
      vramTier: "4gb",
      effectiveVramGb,
      quantization: "Q4_0 / Q4_K_S",
      modelClassKo: "3B~4B 경량 로컬 모델 (Q4_0)",
    };
  }
  return {
    vramTier: "cpu-or-zero-vram",
    effectiveVramGb,
    quantization: "none-deterministic",
    modelClassKo: "GPU 메모리 불필요 · 결정론적 로컬 창작 코치",
  };
}

function handoffReasonKo(reasonCode: LocalGpuHandoffReasonCode): string {
  switch (reasonCode) {
    case "all_cloud_pools_exhausted":
      return "Tier 1·Tier 2 클라우드 할당량이 안전 한도(90%)에 도달해 유료 초과 과금 없이 로컬 GPU·오프라인 경로로 전환해요.";
    case "all_cloud_pools_unconfigured":
      return "연결된 클라우드 무료·개인 키 풀이 없어 브라우저·로컬 GPU 경로로 안전하게 인계해요.";
    case "cloud_pools_blocked_by_policy":
      return "원고 보호·허용 모델 정책으로 클라우드 풀이 차단되어 로컬 GPU·결정론적 코치로 전환해요.";
    case "cloud_pools_task_unsupported":
      return "요청한 작업을 처리할 활성 클라우드 풀이 없어 클라이언트 직접 실행 경로로 인계해요.";
    case "standby_safety_net":
      return "클라우드 할당량이 소진되면 즉시 넘겨받을 수 있는 로컬 GPU 안전망이 대기 중이에요.";
  }
}

/**
 * Tier 3 클라이언트 직접 실행 로컬 AI / 로컬 GPU 핸드오프 계획을 만든다.
 * 백엔드는 SSRF·클라우드 전용 정책에 따라 localhost를 절대 호출하지 않으며,
 * 브라우저·사용자 PC에서 직접 실행할 순서(`webgpu-browser -> ollama-local-gpu -> comfyui-local-gpu -> deterministic-local-coach`)만 반환한다.
 */
export function buildLocalGpuHandoffPlan(
  taskKind: CreditCascadeTaskKind,
  capabilities?: LocalGpuCapabilitiesInput,
  reasonCode: LocalGpuHandoffReasonCode = "standby_safety_net",
  activated = false,
): Tier3LocalGpuHandoffPlan {
  const quantization = recommendLocalGpuTier(capabilities);
  const vramProvided =
    typeof capabilities?.vramGb === "number" || typeof capabilities?.unifiedMemoryGb === "number";
  const isImageTask = taskKind === "image-generation";
  const isTranscriptionTask = taskKind === "transcription";

  const webGpuSupportedTask = !isImageTask && !isTranscriptionTask;
  const webGpuVramOk = !vramProvided || quantization.effectiveVramGb >= 4;
  const webGpuEligible = Boolean(capabilities?.webGpuAvailable) && webGpuSupportedTask && webGpuVramOk;

  const ollamaSupportedTask = !isImageTask && !isTranscriptionTask;
  const ollamaVramOk = !vramProvided || quantization.effectiveVramGb >= 4;
  const ollamaEligible =
    Boolean(capabilities?.ollamaReachableFromClient) && ollamaSupportedTask && ollamaVramOk;

  const comfySupportedTask = isImageTask;
  const comfyVramOk = !vramProvided || quantization.effectiveVramGb >= 6;
  const comfyEligible =
    Boolean(capabilities?.comfyUiReachableFromClient) && comfySupportedTask && comfyVramOk;

  const rawTargets: Array<{
    readonly id: LocalGpuTargetId;
    readonly lane: LocalGpuLane;
    readonly labelKo: string;
    readonly eligible: boolean;
    readonly minVramGb: number;
    readonly recommendedQuantization: string;
    readonly recommendedModelKo: string;
    readonly reasonCode: string;
    readonly reasonKo: string;
  }> = [
    {
      id: "webgpu-browser",
      lane: "webgpu",
      labelKo: "브라우저 WebGPU 추론 (무설치)",
      eligible: webGpuEligible,
      minVramGb: 4,
      recommendedQuantization:
        quantization.vramTier === "cpu-or-zero-vram" ? "Q4_0 (4GB 기준)" : quantization.quantization,
      recommendedModelKo:
        quantization.vramTier === "cpu-or-zero-vram"
          ? "3B~4B 브라우저 WebGPU 경량 모델 (Q4_0)"
          : quantization.modelClassKo,
      reasonCode: !webGpuSupportedTask
        ? "task_not_supported"
        : !capabilities?.webGpuAvailable
          ? "webgpu_unavailable"
          : !webGpuVramOk
            ? "insufficient_vram"
            : "client_webgpu_ready",
      reasonKo: !webGpuSupportedTask
        ? "현재 작업은 브라우저 WebGPU 텍스트 경로가 지원하지 않아요."
        : !capabilities?.webGpuAvailable
          ? "브라우저 WebGPU 가속이 감지되지 않아 다음 로컬 경로를 확인해요."
          : !webGpuVramOk
            ? "WebGPU 추론에 필요한 최소 4GB VRAM이 부족해 다음 경로로 넘겨요."
            : "브라우저 WebGPU로 설치 없이 즉시 로컬 추론을 실행할 수 있어요.",
    },
    {
      id: "ollama-local-gpu",
      lane: "local-llm-gpu",
      labelKo: "사용자 PC 로컬 GPU LLM (클라이언트 직접 연결)",
      eligible: ollamaEligible,
      minVramGb: 4,
      recommendedQuantization:
        quantization.vramTier === "cpu-or-zero-vram" ? "Q4_K_M (8GB 권장)" : quantization.quantization,
      recommendedModelKo:
        quantization.vramTier === "cpu-or-zero-vram"
          ? "7B~8B 로컬 GPU LLM (Q4_K_M)"
          : quantization.modelClassKo,
      reasonCode: !ollamaSupportedTask
        ? "task_not_supported"
        : !capabilities?.ollamaReachableFromClient
          ? "local_llm_runtime_not_connected"
          : !ollamaVramOk
            ? "insufficient_vram"
            : "client_local_llm_gpu_ready",
      reasonKo: !ollamaSupportedTask
        ? "이미지·음성 작업은 로컬 LLM 경로가 아니라 미디어 GPU 경로로 처리해요."
        : !capabilities?.ollamaReachableFromClient
          ? "사용자 PC의 로컬 LLM 런타임 연결이 확인되지 않았어요(서버는 localhost를 호출하지 않아요)."
          : !ollamaVramOk
            ? "로컬 LLM 실행에 필요한 최소 4GB VRAM이 부족해요."
            : "사용자 브라우저에서 로컬 GPU LLM 런타임으로 직접 연결해 무과금으로 이어갈 수 있어요.",
    },
    {
      id: "comfyui-local-gpu",
      lane: "local-media-gpu",
      labelKo: "사용자 PC 로컬 GPU 이미지 워크플로 (클라이언트 직접 연결)",
      eligible: comfyEligible,
      minVramGb: 6,
      recommendedQuantization:
        quantization.effectiveVramGb >= 16
          ? "FP16 / BF16"
          : quantization.effectiveVramGb >= 8
            ? "FP8 / Q8"
            : "GGUF Q4_K_M",
      recommendedModelKo:
        quantization.effectiveVramGb >= 12
          ? "로컬 GPU 확산 모델 (FP8/FP16)"
          : "경량 로컬 GPU 이미지 모델 (6GB~8GB VRAM)",
      reasonCode: !comfySupportedTask
        ? "task_not_supported"
        : !capabilities?.comfyUiReachableFromClient
          ? "local_media_runtime_not_connected"
          : !comfyVramOk
            ? "insufficient_vram"
            : "client_local_media_gpu_ready",
      reasonKo: !comfySupportedTask
        ? "이미지 생성 작업 전용 로컬 미디어 GPU 경로예요."
        : !capabilities?.comfyUiReachableFromClient
          ? "사용자 PC의 로컬 미디어 GPU 워크플로 연결이 확인되지 않았어요(서버는 localhost를 호출하지 않아요)."
          : !comfyVramOk
            ? "로컬 이미지 생성에 필요한 최소 6GB VRAM이 부족해요."
            : "사용자 PC의 로컬 GPU 이미지 워크플로로 직접 연결해 추가 비용 없이 생성할 수 있어요.",
    },
    {
      id: "deterministic-local-coach",
      lane: "local-deterministic",
      labelKo: "로컬 결정론적 창작 코치 (0 VRAM 상시 보장)",
      eligible: true,
      minVramGb: 0,
      recommendedQuantization: "none-deterministic",
      recommendedModelKo: "규칙 기반 무과금 로컬 창작 코치",
      reasonCode: "deterministic_local_always_ready",
      reasonKo: "GPU나 네트워크 없이도 ₩0으로 즉시 동작하는 상시 안전 경로예요.",
    },
  ];

  let selectedAssigned = false;
  const targets: LocalGpuHandoffTarget[] = rawTargets.map((target) => {
    let status: CreditCascadeStepStatus;
    if (target.eligible) {
      if (activated && !selectedAssigned) {
        status = "selected";
        selectedAssigned = true;
      } else {
        status = "standby";
      }
    } else {
      status = "skipped";
    }
    return {
      id: target.id,
      lane: target.lane,
      labelKo: target.labelKo,
      executionSide: "client-direct",
      serverLocalhostProhibited: true,
      eligible: target.eligible,
      status,
      minVramGb: target.minVramGb,
      recommendedQuantization: target.recommendedQuantization,
      recommendedModelKo: target.recommendedModelKo,
      reasonCode: target.reasonCode,
      reasonKo: target.reasonKo,
    };
  });

  const primary = targets.find((target) => target.eligible) ?? targets[targets.length - 1];
  return {
    activated,
    executionSide: "client-direct",
    serverLocalhostProhibited: true,
    reasonCode,
    reasonKo: handoffReasonKo(reasonCode),
    ssrfPolicyNote:
      "백엔드 서버는 localhost와 사설망을 절대 호출하지 않아요. 로컬 GPU 추론은 사용자 브라우저·PC에서 직접 실행해요.",
    quantization,
    selectedTargetId: primary.id,
    selectedLane: primary.lane,
    targets,
  };
}
