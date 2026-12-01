/**
 * 개인 홈 CPU+GPU 암호화 WebRTC P2P 원격 렌더 팜 스케줄러, 3단계 무마찰 페어링(Effortless Pairing),
 * 하드웨어 프리뷰 협상 · TURN 폭주 0원 차단 · 정직한 폴백 영수증 및 Cloudflare KV 쓰기 금지 가드.
 */
import {
  CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS,
  CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT,
  DEFAULT_OFFLOAD_HEARTBEAT_TIMEOUT_MS,
  FREE_PUBLIC_STUN_SERVERS,
  HOME_P2P_CIPHER_SUITE,
  HOME_P2P_MAX_CHUNK_BYTES,
  LAN_DIRECT_ESTIMATED_RTT_MS,
  MAX_CONTROL_ONLY_OVER_TURN_BYTES,
  MAX_PERSONAL_RENDER_POOL_NODES,
  type CloudflareKvGuardResult,
  type EffortlessPairingInput,
  type EffortlessPairingPlan,
  type HardwareViewportPreviewPlan,
  type HardwareViewportPreviewRequest,
  type HomePoolDistributionInput,
  type HomePoolDistributionPlan,
  type HomePoolNodeState,
  type HomePoolSafetyThresholds,
  type IceCandidateKind,
  type IceZeroOverageDecision,
  type ManuscriptBoundaryCheckResult,
  type ManuscriptVisibility,
  type NodeHealthAssessment,
  type RedispatchResult,
  type RenderDestinationKind,
  type RenderTileTask,
  type RenderWorkloadKind,
  type StorageDataCategory,
  type StorageTargetKind,
  type TileNodeAssignment,
  type ViewportPreviewCodec,
} from "./personal-home-gpu-p2p-types";

const HARDWARE_PREVIEW_CODEC_PRIORITY: readonly ViewportPreviewCodec[] = ["AV1", "VP9", "H.264"];
const CPU_PRIMARY_WORKLOADS = new Set<RenderWorkloadKind>([
  "wasm64-raster-composite",
  "audio-mixdown",
  "batch-export-encode",
]);

function localFallbackTargetFor(workloadKind: RenderWorkloadKind): "local-webgpu" | "local-wasm64" {
  return CPU_PRIMARY_WORKLOADS.has(workloadKind) ? "local-wasm64" : "local-webgpu";
}

/** 선택형 저지연 3D 뷰포트 스트림 메타데이터를 AV1 → VP9 → H.264 하드웨어 인코더 우선순위로 협상한다. */
export function buildHardwareViewportPreviewPlan(
  request: HardwareViewportPreviewRequest,
): HardwareViewportPreviewPlan {
  const hwSet = new Set(request.supportedHardwareCodecs);
  const swSet = new Set(request.supportedSoftwareCodecs ?? ["H.264"]);
  const width = Math.max(320, Math.min(3840, Math.round(request.targetWidth)));
  const height = Math.max(180, Math.min(2160, Math.round(request.targetHeight)));
  const fps = Math.max(15, Math.min(120, Math.round(request.targetFps ?? 60)));

  const hwCodec = HARDWARE_PREVIEW_CODEC_PRIORITY.find((codec) => hwSet.has(codec));
  if (hwCodec) {
    const defaultBitrate = hwCodec === "AV1" ? 4500 : hwCodec === "VP9" ? 6000 : 8000;
    const bitrateKbps = Math.min(defaultBitrate, request.maxBitrateKbps ?? defaultBitrate);
    return {
      enabled: true,
      selectedCodec: hwCodec,
      hardwareAccelerated: true,
      width,
      height,
      fps,
      bitrateKbps,
      lowLatencyProfile: "ultra-low-latency-p2p",
      notes: `${hwCodec} 하드웨어 인코더로 저지연 3D 뷰포트 프리뷰(${width}x${height}@${fps}fps)를 전송합니다.`,
    };
  }

  const swCodec = HARDWARE_PREVIEW_CODEC_PRIORITY.find((codec) => swSet.has(codec)) ?? "H.264";
  const cappedFps = Math.min(30, fps);
  return {
    enabled: true,
    selectedCodec: swCodec,
    hardwareAccelerated: false,
    width: Math.min(1920, width),
    height: Math.min(1080, height),
    fps: cappedFps,
    bitrateKbps: Math.min(4000, request.maxBitrateKbps ?? 4000),
    lowLatencyProfile: "ultra-low-latency-p2p",
    notes: `하드웨어 인코더 미감지로 ${swCodec} 소프트웨어 안전 프로파일(최대 1080p@${cappedFps}fps)로 폴백합니다.`,
  };
}

/** 3단계 무마찰 페어링(동일 계정 원클릭 DO Presence → 10초 QR+6자리 SAS → LAN ICE host 직결 + Wake Lock 안내). */
export function planEffortlessHomePairing(input: EffortlessPairingInput): EffortlessPairingPlan {
  const wakeLockSupported = input.wakeLockApiAvailable ?? true;
  const wakeLockGuidance = {
    supported: wakeLockSupported,
    recommendedAction: wakeLockSupported
      ? "장시간 4K 타일 렌더 중 절전을 막기 위해 Screen Wake Lock을 자동 활성화합니다."
      : "브라우저가 Screen Wake Lock을 미지원하므로 렌더 중 집 PC 화면 절전 해제를 권장합니다.",
    apiCall: wakeLockSupported
      ? ("navigator.wakeLock.request('screen')" as const)
      : ("manual-power-setting-fallback" as const),
  };

  if (input.targetPeerScope === "same-account-device") {
    const matched = input.presenceDevices
      .filter((dev) => dev.accountId === input.localAccountId && dev.online && dev.lastSeenAgeMs <= 30_000)
      .sort((a, b) => Number(Boolean(b.sameLanSubnet)) - Number(Boolean(a.sameLanSubnet)) || a.lastSeenAgeMs - b.lastSeenAgeMs)[0];

    if (matched) {
      const lanDirect = Boolean(input.sameLanDetected || matched.sameLanSubnet);
      return {
        stage: "same-account-one-click",
        discoverySource: "cloudflare-durable-object-presence",
        requiredUserClicks: 1,
        estimatedSetupSeconds: 2,
        requiresPortForwardingOrIpInput: false,
        requiresSasConfirmation: false,
        matchedDeviceId: matched.deviceId,
        lanDirectEligible: lanDirect,
        estimatedLatencyMs: lanDirect ? LAN_DIRECT_ESTIMATED_RTT_MS : 18,
        stunRoundTripRequired: !lanDirect,
        iceServers: lanDirect ? [] : [...FREE_PUBLIC_STUN_SERVERS],
        wakeLockGuidance,
        userInstructionKo: lanDirect
          ? `같은 Wi-Fi(LAN)의 '${matched.displayName}'을(를) 찾았습니다. 버튼 1번으로 외부 서버 경유 없이 1~3ms 직결합니다.`
          : `동일 계정 '${matched.displayName}'을(를) 자동 탐색했습니다. 버튼 1번으로 무료 STUN 직결 P2P를 시작합니다.`,
      };
    }
  }

  const lanDirect = Boolean(input.sameLanDetected);
  return {
    stage: "qr-sas-10s-pairing",
    discoverySource: "qr-sas-handshake",
    requiredUserClicks: 2,
    estimatedSetupSeconds: 10,
    requiresPortForwardingOrIpInput: false,
    requiresSasConfirmation: true,
    matchedDeviceId: null,
    lanDirectEligible: lanDirect,
    estimatedLatencyMs: lanDirect ? LAN_DIRECT_ESTIMATED_RTT_MS : 22,
    stunRoundTripRequired: !lanDirect,
    iceServers: lanDirect ? [] : [...FREE_PUBLIC_STUN_SERVERS],
    wakeLockGuidance,
    userInstructionKo:
      "QR 코드를 스캔하고 양쪽 화면의 6자리 확인 코드(SAS)가 일치하는지만 확인하면 10초 안에 ECDH P-256 + AES-256-GCM 연결이 완료됩니다.",
  };
}

/** 초과 과금 0원 강제 규칙: 대칭 NAT TURN 릴레이 대용량 타일 전송을 `BLOCKED_LARGE_RENDER_OVER_TURN`으로 차단한다. */
export function evaluateIcePathZeroOveragePolicy(input: {
  readonly iceCandidateType: IceCandidateKind;
  readonly channel: "control" | "tiles";
  readonly payloadBytes: number;
}): IceZeroOverageDecision {
  if (input.iceCandidateType === "host") {
    return {
      allowed: true,
      code: "ALLOWED_LAN_HOST_DIRECT",
      transportPath: "lan-host-direct",
      turnBytesConsumed: 0,
      overageCostKrw: 0,
      reason: "같은 공유기(LAN) ICE host 직결(1~3ms)로 STUN/TURN 비용 0원 전송을 승인합니다.",
    };
  }
  if (input.iceCandidateType === "srflx" || input.iceCandidateType === "prflx") {
    return {
      allowed: true,
      code: "ALLOWED_STUN_DIRECT_P2P",
      transportPath: "stun-direct-p2p",
      turnBytesConsumed: 0,
      overageCostKrw: 0,
      reason: "무제한 무료 STUN 직결 P2P 경로로 대용량 타일 전송(₩0)을 승인합니다.",
    };
  }
  if (input.channel === "control" && input.payloadBytes <= MAX_CONTROL_ONLY_OVER_TURN_BYTES) {
    return {
      allowed: true,
      code: "ALLOWED_CONTROL_ONLY_OVER_TURN",
      transportPath: "turn-control-only",
      turnBytesConsumed: input.payloadBytes,
      overageCostKrw: 0,
      reason: "대칭 NAT 환경에서는 16KB 이하 소용량 control 신호만 제한 허용하며 타일 전송은 금지합니다.",
    };
  }
  return {
    allowed: false,
    code: "BLOCKED_LARGE_RENDER_OVER_TURN",
    transportPath: "local-fallback",
    turnBytesConsumed: 0,
    overageCostKrw: 0,
    reason: "대칭 NAT TURN 릴레이 경유 대용량 렌더 타일 전송을 자동 차단했습니다(월 1TB TURN 한도 보호 · 로컬 WebGPU/WASM64 즉시 폴백).",
  };
}

/** 미공개 원고의 외부 클라우드 미전송 불변식을 검증한다. */
export function assertManuscriptNeverLeavesPersonalBoundary(input: {
  readonly visibility: ManuscriptVisibility;
  readonly destination: RenderDestinationKind;
  readonly e2eeAndSasVerified?: boolean;
}): ManuscriptBoundaryCheckResult {
  if (input.visibility === "public-published") {
    return { allowed: true, code: "ALLOWED_PUBLIC_ASSET", reason: "공개 발행된 에셋은 지정 경로 전송이 허용됩니다." };
  }
  if (input.destination === "local-webgpu" || input.destination === "local-wasm64") {
    return { allowed: true, code: "ALLOWED_PERSONAL_BOUNDARY", reason: "미공개 원고가 작가 본인 기기 내부에서만 처리됩니다." };
  }
  if (input.destination === "home-gpu-p2p" && input.e2eeAndSasVerified) {
    return {
      allowed: true,
      code: "ALLOWED_PERSONAL_BOUNDARY",
      reason: "E2EE·SAS 검증된 작가 본인/NDA 인가 홈 PC 직결 P2P 경계 내에서만 전송됩니다.",
    };
  }
  return {
    allowed: false,
    code: "MANUSCRIPT_CLOUD_EXFILTRATION_BLOCKED",
    reason: `미공개 원고(${input.visibility})는 외부 클라우드/미검증 경로(${input.destination})로 절대 전송할 수 없습니다.`,
  };
}

/** Cloudflare Workers KV 일 1,000 쓰기 한도·60초 최종 일관성 함정을 차단하고 안전 저장소를 강제한다. */
export function guardStorageTargetAgainstCloudflareKv(input: {
  readonly dataCategory: StorageDataCategory;
  readonly targetStore: StorageTargetKind;
  readonly operation: "read" | "write";
}): CloudflareKvGuardResult {
  const recommendedStores: readonly Exclude<StorageTargetKind, "cloudflare-kv">[] = [
    "opfs-indexeddb",
    "signed-stateless-cookie",
    "onpod-pg17-explicit",
  ];
  if (input.targetStore !== "cloudflare-kv") {
    return {
      allowed: true,
      code: "ALLOWED_SAFE_STORE",
      targetStore: input.targetStore,
      dataCategory: input.dataCategory,
      recommendedStores,
      reason: `${input.targetStore}은(는) Cloudflare KV 일일 쓰기 한도와 60초 지연 함정 없이 안전합니다.`,
    };
  }
  if (input.dataCategory === "read-only-edge-manifest" && input.operation === "read") {
    return {
      allowed: true,
      code: "ALLOWED_READ_ONLY_MANIFEST",
      targetStore: input.targetStore,
      dataCategory: input.dataCategory,
      recommendedStores,
      reason: "읽기 전용 엣지 매니페스트 조회는 예외적으로 허용됩니다.",
    };
  }
  return {
    allowed: false,
    code: "FORBIDDEN_CLOUDFLARE_KV_SESSION_OR_SETTINGS_WRITE",
    targetStore: input.targetStore,
    dataCategory: input.dataCategory,
    recommendedStores,
    reason: `Cloudflare Workers KV는 무료 일 ${CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT}회 쓰기 제한($0.50/M 과금)과 최대 ${CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS}초 최종 일관성 지연이 있으므로 '${input.dataCategory}' 저장을 금지합니다. OPFS/IndexedDB(0ms)·서명 Stateless 쿠키·명시적 Onpod PG17을 사용하세요.`,
  };
}

/** 홈 렌더 풀 노드의 건강성(배터리/발열/VRAM/TURN/E2EE)과 CPU+GPU 통합 가중치 점수를 산출한다. */
export function scoreHomePoolNodeForWorkload(
  node: HomePoolNodeState,
  workloadKind: RenderWorkloadKind,
  thresholds: HomePoolSafetyThresholds = {},
): NodeHealthAssessment {
  const heartbeatTimeoutMs = thresholds.heartbeatTimeoutMs ?? DEFAULT_OFFLOAD_HEARTBEAT_TIMEOUT_MS;
  const minBattery = thresholds.minBatteryPercentOnBattery ?? 25;
  const maxTempC = thresholds.maxTemperatureC ?? 85;
  const maxVramRatio = thresholds.maxVramUtilizationRatio ?? 0.9;
  const minVramMb = thresholds.minRequiredVramMb ?? (CPU_PRIMARY_WORKLOADS.has(workloadKind) ? 0 : 1024);

  const disqualify = (
    code: NonNullable<NodeHealthAssessment["disqualificationCode"]>,
    reason: string,
  ): NodeHealthAssessment => ({
    nodeId: node.nodeId,
    eligible: false,
    weightedScore: 0,
    gpuScore: 0,
    cpuScore: 0,
    disqualificationCode: code,
    reason,
  });

  if (node.trustScope !== "same-account-device" && node.trustScope !== "nda-authorized-teammate") {
    return disqualify("UNTRUSTED_OWNERSHIP", "작가 소유 기기 또는 NDA 인가 팀원 노드가 아닙니다.");
  }
  if (!node.online || node.lastHeartbeatAgeMs > heartbeatTimeoutMs) {
    return disqualify("OFFLINE_OR_TIMEOUT", `노드가 오프라인이거나 하트비트 제한 시간(${heartbeatTimeoutMs}ms)을 초과했습니다.`);
  }
  if (!node.e2eeVerified || !node.sasVerified) {
    return disqualify("E2EE_OR_SAS_UNVERIFIED", "ECDH P-256 E2EE 또는 6자리 SAS 검증이 완료되지 않았습니다.");
  }
  if (node.controlChannelState !== "open" || node.tilesChannelState !== "open") {
    return disqualify("CHANNEL_NOT_OPEN", "듀얼 WebRTC DataChannel(control/tiles)이 모두 open 상태가 아닙니다.");
  }

  const icePolicy = evaluateIcePathZeroOveragePolicy({
    iceCandidateType: node.iceCandidateType,
    channel: "tiles",
    payloadBytes: HOME_P2P_MAX_CHUNK_BYTES,
  });
  if (!icePolicy.allowed) return disqualify("BLOCKED_LARGE_RENDER_OVER_TURN", icePolicy.reason);

  if (
    node.powerAndThermal.temperatureC >= maxTempC
    || node.powerAndThermal.thermalState === "serious"
    || node.powerAndThermal.thermalState === "critical"
  ) {
    return disqualify("THERMAL_LIMIT_EXCEEDED", `노드 발열 한계 도달(${node.powerAndThermal.temperatureC}℃, 상태=${node.powerAndThermal.thermalState}).`);
  }
  if (node.powerAndThermal.onBattery && node.powerAndThermal.batteryPercent < minBattery) {
    return disqualify("LOW_BATTERY_LIMIT", `노트북 배터리 잔량(${node.powerAndThermal.batteryPercent}%)이 안전 하한(${minBattery}%) 미만입니다.`);
  }
  if (!CPU_PRIMARY_WORKLOADS.has(workloadKind) && (node.gpu.vramUtilizationRatio >= maxVramRatio || node.gpu.availableVramMb < minVramMb)) {
    return disqualify("VRAM_LIMIT_EXCEEDED", `VRAM 여유(${node.gpu.availableVramMb}MB, 사용률 ${Math.round(node.gpu.vramUtilizationRatio * 100)}%)가 안전 상한을 초과했습니다.`);
  }
  if (workloadKind === "blender-cycles-render" && !node.gpu.supportsBlenderCycles) {
    return disqualify("MISSING_WORKLOAD_CAPABILITY", "노드에 Blender Cycles 지원이 없습니다.");
  }
  if (workloadKind === "onnx-inference" && !node.gpu.supportsOnnx) {
    return disqualify("MISSING_WORKLOAD_CAPABILITY", "노드에 ONNX 추론 가속 지원이 없습니다.");
  }
  if ((workloadKind === "npr-3d-pass" || workloadKind === "webgpu-upscale") && !node.gpu.supportsWebGpu) {
    return disqualify("MISSING_WORKLOAD_CAPABILITY", "노드에 WebGPU 지원이 없습니다.");
  }

  const gpuScore = Number(
    (Math.max(1, node.gpu.tflops) * 4 + Math.min(24, node.gpu.availableVramMb / 1024) * 3 * (1 - Math.min(0.95, node.gpu.vramUtilizationRatio))).toFixed(2),
  );
  const cpuScore = Number(
    (Math.max(1, node.cpu.logicalCores) * (node.cpu.supportsWasm64Simd ? 3.2 : 2.0) + Math.min(32, node.cpu.freeMemoryMb / 1024) * 1.5).toFixed(2),
  );
  const weights = CPU_PRIMARY_WORKLOADS.has(workloadKind)
    ? { gpu: 0.15, cpu: 0.85 }
    : workloadKind === "hybrid-scene-tile-render"
      ? { gpu: 0.55, cpu: 0.45 }
      : { gpu: 0.82, cpu: 0.18 };

  const baseScore = gpuScore * weights.gpu + cpuScore * weights.cpu;
  const rttFactor = node.iceCandidateType === "host" ? 1.1 : 1 / (1 + Math.max(0, node.rttMs) / 80);
  const queueFactor = 1 / (1 + Math.max(0, node.queueDepth) * 0.25);
  const batteryFactor = node.powerAndThermal.onBattery ? 0.75 : 1.0;
  const weightedScore = Number(Math.max(1, baseScore * rttFactor * queueFactor * batteryFactor).toFixed(2));

  return {
    nodeId: node.nodeId,
    eligible: true,
    weightedScore,
    gpuScore,
    cpuScore,
    disqualificationCode: null,
    reason: `가용 노드(통합 점수 ${weightedScore}, GPU=${gpuScore}, CPU=${cpuScore}, 경로=${node.iceCandidateType})`,
  };
}

function allocateTilesByWeightedScore(
  tiles: readonly RenderTileTask[],
  eligibleNodes: readonly NodeHealthAssessment[],
): TileNodeAssignment[] {
  const totalScore = eligibleNodes.reduce((sum, item) => sum + item.weightedScore, 0);
  const counts = new Map<string, number>();
  const remainders: Array<{ readonly nodeId: string; readonly frac: number; readonly score: number }> = [];
  let assignedTotal = 0;

  for (const node of eligibleNodes) {
    const exact = (tiles.length * node.weightedScore) / totalScore;
    const whole = Math.floor(exact);
    counts.set(node.nodeId, whole);
    assignedTotal += whole;
    remainders.push({ nodeId: node.nodeId, frac: exact - whole, score: node.weightedScore });
  }
  remainders.sort((a, b) => b.frac - a.frac || b.score - a.score);
  for (let i = 0; i < tiles.length - assignedTotal; i += 1) {
    const pick = remainders[i % remainders.length];
    counts.set(pick.nodeId, (counts.get(pick.nodeId) ?? 0) + 1);
  }

  const slotQueue: string[] = [];
  const remainingSlots = new Map(counts);
  while (slotQueue.length < tiles.length) {
    for (const node of eligibleNodes) {
      const left = remainingSlots.get(node.nodeId) ?? 0;
      if (left > 0) {
        slotQueue.push(node.nodeId);
        remainingSlots.set(node.nodeId, left - 1);
      }
    }
  }
  return tiles.map((tile, index) => ({
    tileId: tile.tileId,
    assignedTarget: "home-gpu-p2p",
    nodeId: slotQueue[index],
    channel: "tiles",
    estimatedPayloadBytes: tile.estimatedPayloadBytes,
  }));
}

/** 최대 4노드 개인 CPU+GPU 홈 렌더 풀 병렬 타일 분배 및 정직한 폴백 영수증 생성. */
export function distributeRenderTilesAcrossHomePool(
  input: HomePoolDistributionInput,
): HomePoolDistributionPlan {
  const blockedErrors: string[] = [];
  if (input.nodes.length > MAX_PERSONAL_RENDER_POOL_NODES) {
    blockedErrors.push(`개인 홈 렌더 풀은 최대 ${MAX_PERSONAL_RENDER_POOL_NODES}노드까지만 등록할 수 있습니다(현재 ${input.nodes.length}개).`);
  }

  const fallbackLocalTarget = localFallbackTargetFor(input.workloadKind);
  const assessments = input.nodes
    .slice(0, MAX_PERSONAL_RENDER_POOL_NODES)
    .map((node) => scoreHomePoolNodeForWorkload(node, input.workloadKind, input.thresholds));
  const eligible = assessments.filter((entry) => entry.eligible).sort((a, b) => b.weightedScore - a.weightedScore);

  if (eligible.length > 0 && blockedErrors.length === 0) {
    const boundary = assertManuscriptNeverLeavesPersonalBoundary({
      visibility: input.manuscriptVisibility,
      destination: "home-gpu-p2p",
      e2eeAndSasVerified: true,
    });
    if (!boundary.allowed) {
      blockedErrors.push(boundary.reason);
    } else {
      return {
        ok: true,
        jobId: input.jobId,
        workloadKind: input.workloadKind,
        cipherSuite: HOME_P2P_CIPHER_SUITE,
        activeHomeNodeIds: eligible.map((item) => item.nodeId),
        assignments: allocateTilesByWeightedScore(input.tiles, eligible),
        nodeAssessments: assessments,
        receipt: {
          executionMode: "home-p2p-pool",
          fallbackTriggered: false,
          fallbackReasons: [],
          manuscriptExposedToCloud: false,
          turnBytesConsumed: 0,
          cardOverageKrw: 0,
          onpodCreditEstimatedKrw: 0,
          onpodCreditCapEnforced: true,
          summaryKo: `개인 홈 CPU+GPU 풀 ${eligible.length}개 노드에 4K 타일 ${input.tiles.length}개를 E2EE 직결 분배했습니다(클라우드 과금 ₩0).`,
        },
        blockedErrors: [],
      };
    }
  }

  const fallbackReasons = assessments.filter((item) => !item.eligible).map((item) => `${item.nodeId}: ${item.reason}`);
  if (fallbackReasons.length === 0) fallbackReasons.push("연결된 개인 홈 PC 노드가 없어 로컬 기기로 즉시 폴백합니다.");

  const estimatedCredit = Math.max(0, input.estimatedOnpodJobCreditKrw ?? 0);
  const availableCredit = Math.max(0, input.availableOnpodCreditKrw ?? 0);
  const creditCap = Math.max(0, input.monthlyOnpodCreditCapKrw ?? 0);
  const canUseOnpodCreditSafetyPin = Boolean(
    input.exceedsLocalWebGpuBudget
    && input.explicitOnpodBurstApproval
    && input.manuscriptVisibility === "public-published"
    && estimatedCredit > 0
    && estimatedCredit <= availableCredit
    && estimatedCredit <= creditCap,
  );

  const localAssignments: TileNodeAssignment[] = input.tiles.map((tile) => ({
    tileId: tile.tileId,
    assignedTarget: fallbackLocalTarget,
    nodeId: null,
    channel: "local",
    estimatedPayloadBytes: tile.estimatedPayloadBytes,
  }));

  return {
    ok: blockedErrors.length === 0,
    jobId: input.jobId,
    workloadKind: input.workloadKind,
    cipherSuite: HOME_P2P_CIPHER_SUITE,
    activeHomeNodeIds: [],
    assignments: localAssignments,
    nodeAssessments: assessments,
    receipt: canUseOnpodCreditSafetyPin
      ? {
          executionMode: "onpod-credit-safety-pin",
          fallbackTriggered: true,
          fallbackReasons,
          manuscriptExposedToCloud: false,
          turnBytesConsumed: 0,
          cardOverageKrw: 0,
          onpodCreditEstimatedKrw: estimatedCredit,
          onpodCreditCapEnforced: true,
          summaryKo: `홈 PC 직결 불가 및 초고부하 예외로 보유 Onpod 크레딧 안전핀(월 상한 캡 ₩${creditCap.toLocaleString("en-US")} 내 ₩${estimatedCredit.toLocaleString("en-US")} 차감, 카드 초과 ₩0)으로 전환합니다.`,
        }
      : {
          executionMode: fallbackLocalTarget,
          fallbackTriggered: true,
          fallbackReasons,
          manuscriptExposedToCloud: false,
          turnBytesConsumed: 0,
          cardOverageKrw: 0,
          onpodCreditEstimatedKrw: 0,
          onpodCreditCapEnforced: true,
          summaryKo: `홈 PC 오프라인/직결 불가로 ${fallbackLocalTarget}로 무중단 폴백했습니다(미공개 원고 외부 미전송 · TURN 0B · 과금 ₩0).`,
        },
    blockedErrors,
  };
}

/** 실행 중 노트북 배터리 저하·발열·VRAM 상한 초과·오프라인 시 미완료 타일만 건강한 노드(또는 로컬)로 자동 이관한다. */
export function redispatchOverheatedOrLowBatteryTiles(input: {
  readonly workloadKind: RenderWorkloadKind;
  readonly currentAssignments: readonly TileNodeAssignment[];
  readonly completedTileIds: readonly string[];
  readonly latestNodes: readonly HomePoolNodeState[];
  readonly thresholds?: HomePoolSafetyThresholds;
}): RedispatchResult {
  const completedSet = new Set(input.completedTileIds);
  const assessments = input.latestNodes.map((node) => scoreHomePoolNodeForWorkload(node, input.workloadKind, input.thresholds));
  const assessmentMap = new Map(assessments.map((item) => [item.nodeId, item]));
  const healthyNodes = assessments.filter((item) => item.eligible).sort((a, b) => b.weightedScore - a.weightedScore);

  const preservedCompletedTileIds: string[] = [];
  const redispatchedTileIds: string[] = [];
  const localFallbackTileIds: string[] = [];
  const evacuatedSet = new Set<string>();
  const reasons: string[] = [];
  const updatedAssignments: TileNodeAssignment[] = [];
  const localFallback = localFallbackTargetFor(input.workloadKind);
  let healthyCursor = 0;

  for (const assignment of input.currentAssignments) {
    if (completedSet.has(assignment.tileId)) {
      preservedCompletedTileIds.push(assignment.tileId);
      updatedAssignments.push(assignment);
      continue;
    }
    if (assignment.assignedTarget !== "home-gpu-p2p" || !assignment.nodeId) {
      updatedAssignments.push(assignment);
      continue;
    }
    const nodeHealth = assessmentMap.get(assignment.nodeId);
    if (nodeHealth?.eligible) {
      updatedAssignments.push(assignment);
      continue;
    }

    evacuatedSet.add(assignment.nodeId);
    if (nodeHealth && !reasons.some((r) => r.startsWith(`${assignment.nodeId}:`))) {
      reasons.push(`${assignment.nodeId}: ${nodeHealth.reason}`);
    }
    redispatchedTileIds.push(assignment.tileId);
    if (healthyNodes.length > 0) {
      const targetNode = healthyNodes[healthyCursor % healthyNodes.length];
      healthyCursor += 1;
      updatedAssignments.push({ ...assignment, assignedTarget: "home-gpu-p2p", nodeId: targetNode.nodeId, channel: "tiles" });
    } else {
      localFallbackTileIds.push(assignment.tileId);
      updatedAssignments.push({ ...assignment, assignedTarget: localFallback, nodeId: null, channel: "local" });
    }
  }

  return {
    redispatchedTileIds,
    preservedCompletedTileIds,
    evacuatedNodeIds: [...evacuatedSet],
    updatedAssignments,
    localFallbackTileIds,
    reasons,
  };
}
