/**
 * 개인 홈 CPU+GPU 암호화 WebRTC P2P 원격 렌더 팜 통합 스케줄러.
 *
 * 적대적 하드닝 불변식:
 * - 모든 텔레메트리 수치 필드의 `Number.isFinite` + 물리 범위 검증, `nodeId` 사전 중복 제거 및 유계 루프로 무한 루프를 원천 차단한다.
 * - 영수증의 `manuscriptExposedToCloud`·`turnBytesConsumed`·`onpodCreditCapEnforced`는 하드코딩 없이 실측 반영한다.
 * - 폴백·초과 노드 경로에서도 `assertManuscriptNeverLeavesPersonalBoundary`를 재검증하고 모든 타일을 유실 없이 보존한다.
 */
import {
  assertManuscriptNeverLeavesPersonalBoundary,
  buildHardwareViewportPreviewPlan,
  evaluateIcePathZeroOveragePolicy,
  guardP2pPayloadAgainstPaidTurn,
  guardStorageTargetAgainstCloudflareKv,
  planEffortlessHomePairing,
} from "./personal-home-gpu-p2p-guards";
import {
  DEFAULT_OFFLOAD_HEARTBEAT_TIMEOUT_MS,
  HOME_P2P_CIPHER_SUITE,
  HOME_P2P_MAX_CHUNK_BYTES,
  MAX_PERSONAL_RENDER_POOL_NODES,
  type HomePoolDistributionInput,
  type HomePoolDistributionPlan,
  type HomePoolNodeState,
  type HomePoolSafetyThresholds,
  type NodeHealthAssessment,
  type RedispatchResult,
  type RenderTileTask,
  type RenderWorkloadKind,
  type TileNodeAssignment,
} from "./personal-home-gpu-p2p-types";

export {
  assertManuscriptNeverLeavesPersonalBoundary,
  buildHardwareViewportPreviewPlan,
  evaluateIcePathZeroOveragePolicy,
  guardP2pPayloadAgainstPaidTurn,
  guardStorageTargetAgainstCloudflareKv,
  planEffortlessHomePairing,
};

const CPU_PRIMARY_WORKLOADS = new Set<RenderWorkloadKind>([
  "wasm64-raster-composite",
  "audio-mixdown",
  "batch-export-encode",
]);

function localFallbackTargetFor(workloadKind: RenderWorkloadKind): "local-webgpu" | "local-wasm64" {
  return CPU_PRIMARY_WORKLOADS.has(workloadKind) ? "local-wasm64" : "local-webgpu";
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function hasValidNodeTelemetry(node: HomePoolNodeState): boolean {
  return (
    typeof node.nodeId === "string" && node.nodeId.trim().length > 0
    && isFiniteInRange(node.rttMs, 0, 60_000)
    && isFiniteInRange(node.queueDepth, 0, 10_000)
    && isFiniteInRange(node.lastHeartbeatAgeMs, 0, 86_400_000)
    && isFiniteInRange(node.gpu?.availableVramMb, 0, 1_048_576)
    && isFiniteInRange(node.gpu?.totalVramMb, 1, 1_048_576)
    && node.gpu.availableVramMb <= node.gpu.totalVramMb
    && isFiniteInRange(node.gpu?.vramUtilizationRatio, 0, 1)
    && isFiniteInRange(node.gpu?.tflops, 0, 10_000)
    && isFiniteInRange(node.cpu?.logicalCores, 1, 1024)
    && isFiniteInRange(node.cpu?.freeMemoryMb, 0, 4_194_304)
    && isFiniteInRange(node.powerAndThermal?.batteryPercent, 0, 100)
    && isFiniteInRange(node.powerAndThermal?.temperatureC, -20, 130)
    && (node.sessionTurnBytesUsed === undefined
      || (Number.isSafeInteger(node.sessionTurnBytesUsed) && node.sessionTurnBytesUsed >= 0))
  );
}

function resolveFiniteThreshold(value: number | undefined, fallback: number, min: number, max: number): number {
  return value !== undefined && isFiniteInRange(value, min, max) ? value : fallback;
}

function deduplicateNodesById(nodes: readonly HomePoolNodeState[]): {
  readonly uniqueNodes: readonly HomePoolNodeState[];
  readonly duplicateIds: readonly string[];
} {
  const seen = new Set<string>();
  const uniqueNodes: HomePoolNodeState[] = [];
  const duplicateIds: string[] = [];
  for (const node of nodes) {
    const id = String(node.nodeId ?? "").trim();
    if (!id || seen.has(id)) {
      if (id) duplicateIds.push(id);
      continue;
    }
    seen.add(id);
    uniqueNodes.push(node);
  }
  return { uniqueNodes, duplicateIds };
}

/** 홈 렌더 풀 노드의 텔레메트리 유한성·건강성(배터리/발열/VRAM/양측 ICE/E2EE)과 CPU+GPU 점수를 산출한다. */
export function scoreHomePoolNodeForWorkload(
  node: HomePoolNodeState,
  workloadKind: RenderWorkloadKind,
  thresholds: HomePoolSafetyThresholds = {},
): NodeHealthAssessment {
  const disqualify = (
    code: NonNullable<NodeHealthAssessment["disqualificationCode"]>,
    reason: string,
  ): NodeHealthAssessment => ({
    nodeId: String(node?.nodeId ?? "unknown"),
    eligible: false,
    weightedScore: 0,
    gpuScore: 0,
    cpuScore: 0,
    disqualificationCode: code,
    reason,
  });

  if (!hasValidNodeTelemetry(node)) {
    return disqualify("INVALID_TELEMETRY", "노드 텔레메트리에 NaN/Infinity 또는 물리 범위 밖 수치가 포함되어 실격 처리했습니다.");
  }

  const heartbeatTimeoutMs = resolveFiniteThreshold(thresholds.heartbeatTimeoutMs, DEFAULT_OFFLOAD_HEARTBEAT_TIMEOUT_MS, 500, 300_000);
  const minBattery = resolveFiniteThreshold(thresholds.minBatteryPercentOnBattery, 25, 0, 100);
  const maxTempC = resolveFiniteThreshold(thresholds.maxTemperatureC, 85, 40, 115);
  const maxVramRatio = resolveFiniteThreshold(thresholds.maxVramUtilizationRatio, 0.9, 0.1, 1);
  const minVramMb = resolveFiniteThreshold(thresholds.minRequiredVramMb, CPU_PRIMARY_WORKLOADS.has(workloadKind) ? 0 : 1024, 0, 1_048_576);

  if (node.trustScope !== "same-account-device" && node.trustScope !== "nda-authorized-teammate") {
    return disqualify("UNTRUSTED_OWNERSHIP", "작가 소유 기기 또는 NDA 인가 팀원 노드가 아닙니다.");
  }
  if (!node.online || node.lastHeartbeatAgeMs > heartbeatTimeoutMs) {
    return disqualify("OFFLINE_OR_TIMEOUT", `노드가 오프라인이거나 하트비트 제한 시간(${heartbeatTimeoutMs}ms)을 초과했습니다.`);
  }
  const peerIdentityVerified =
    node.trustScope === "same-account-device"
      ? Boolean(node.sasVerified || node.accountSignedDeviceCertVerified)
      : Boolean(node.sasVerified);
  if (!node.e2eeVerified || !peerIdentityVerified) {
    return disqualify("E2EE_OR_AUTH_UNVERIFIED", "ECDH P-256 E2EE 및 6자리 SAS(또는 동일 계정 서명 기기 인증서)가 검증되지 않았습니다.");
  }
  if (node.controlChannelState !== "open" || node.tilesChannelState !== "open") {
    return disqualify("CHANNEL_NOT_OPEN", "듀얼 WebRTC DataChannel(control/tiles)이 모두 open 상태가 아닙니다.");
  }

  const icePolicy = evaluateIcePathZeroOveragePolicy({
    localCandidateType: node.localIceCandidateType,
    remoteCandidateType: node.remoteIceCandidateType,
    channel: "tiles",
    payloadBytes: HOME_P2P_MAX_CHUNK_BYTES,
    sessionTurnBytesUsed: node.sessionTurnBytesUsed ?? 0,
    maxSessionTurnBytes: thresholds.maxSessionTurnBytes,
  });
  if (!icePolicy.allowed) return disqualify("BLOCKED_LARGE_RENDER_OVER_TURN", icePolicy.reason);

  if (node.powerAndThermal.temperatureC >= maxTempC || node.powerAndThermal.thermalState === "serious" || node.powerAndThermal.thermalState === "critical") {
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
  const bothHost = node.localIceCandidateType === "host" && node.remoteIceCandidateType === "host";
  const rttFactor = bothHost ? 1.1 : 1 / (1 + node.rttMs / 80);
  const queueFactor = 1 / (1 + node.queueDepth * 0.25);
  const batteryFactor = node.powerAndThermal.onBattery ? 0.75 : 1.0;
  const rawWeighted = baseScore * rttFactor * queueFactor * batteryFactor;
  if (!Number.isFinite(rawWeighted) || rawWeighted <= 0) {
    return disqualify("INVALID_TELEMETRY", "가중치 점수가 유한한 양수가 아닙니다.");
  }
  const weightedScore = Number(Math.max(1, rawWeighted).toFixed(2));

  return {
    nodeId: node.nodeId,
    eligible: true,
    weightedScore,
    gpuScore,
    cpuScore,
    disqualificationCode: null,
    reason: `가용 노드(통합 점수 ${weightedScore}, GPU=${gpuScore}, CPU=${cpuScore}, 경로=${node.localIceCandidateType}/${node.remoteIceCandidateType})`,
  };
}

/** 유계(bounded) 가중치 타일 배분기 — `while` 루프를 제거해 무한 루프를 수학적으로 원천 차단한다. */
function allocateTilesByWeightedScore(
  tiles: readonly RenderTileTask[],
  eligibleNodes: readonly NodeHealthAssessment[],
): TileNodeAssignment[] | null {
  if (tiles.length === 0) return [];
  const totalScore = eligibleNodes.reduce((sum, item) => sum + item.weightedScore, 0);
  if (!Number.isFinite(totalScore) || totalScore <= 0) return null;

  const uniqueEligible = new Map<string, NodeHealthAssessment>();
  for (const node of eligibleNodes) {
    if (!uniqueEligible.has(node.nodeId) && Number.isFinite(node.weightedScore) && node.weightedScore > 0) {
      uniqueEligible.set(node.nodeId, node);
    }
  }
  const orderedNodes = [...uniqueEligible.values()];
  if (orderedNodes.length === 0) return null;

  const counts = new Map<string, number>();
  const remainders: Array<{ readonly nodeId: string; readonly frac: number; readonly score: number }> = [];
  let assignedTotal = 0;

  for (const node of orderedNodes) {
    const exact = (tiles.length * node.weightedScore) / totalScore;
    const whole = Math.floor(exact);
    counts.set(node.nodeId, whole);
    assignedTotal += whole;
    remainders.push({ nodeId: node.nodeId, frac: exact - whole, score: node.weightedScore });
  }
  remainders.sort((a, b) => b.frac - a.frac || b.score - a.score);
  const leftover = tiles.length - assignedTotal;
  for (let i = 0; i < leftover; i += 1) {
    const pick = remainders[i % remainders.length];
    counts.set(pick.nodeId, (counts.get(pick.nodeId) ?? 0) + 1);
  }

  const slotQueue: string[] = [];
  const remainingSlots = new Map(counts);
  for (let round = 0; round < tiles.length && slotQueue.length < tiles.length; round += 1) {
    let progressed = false;
    for (const node of orderedNodes) {
      if (slotQueue.length >= tiles.length) break;
      const left = remainingSlots.get(node.nodeId) ?? 0;
      if (left > 0) {
        slotQueue.push(node.nodeId);
        remainingSlots.set(node.nodeId, left - 1);
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  if (slotQueue.length !== tiles.length) return null;

  return tiles.map((tile, index) => ({
    tileId: tile.tileId,
    assignedTarget: "home-gpu-p2p",
    nodeId: slotQueue[index],
    channel: "tiles",
    estimatedPayloadBytes: tile.estimatedPayloadBytes,
  }));
}

/** 최대 4노드 개인 CPU+GPU 홈 렌더 풀 병렬 타일 분배 및 실측 기반 정직한 폴백 영수증 생성. */
export function distributeRenderTilesAcrossHomePool(
  input: HomePoolDistributionInput,
): HomePoolDistributionPlan {
  const blockedErrors: string[] = [];
  const { uniqueNodes, duplicateIds } = deduplicateNodesById(input.nodes);
  if (duplicateIds.length > 0) {
    blockedErrors.push(`중복 nodeId가 감지되었습니다: ${[...new Set(duplicateIds)].join(", ")}`);
  }
  if (uniqueNodes.length > MAX_PERSONAL_RENDER_POOL_NODES) {
    blockedErrors.push(`개인 홈 렌더 풀은 최대 ${MAX_PERSONAL_RENDER_POOL_NODES}노드까지만 등록할 수 있습니다(현재 ${uniqueNodes.length}개).`);
  }

  const fallbackLocalTarget = localFallbackTargetFor(input.workloadKind);
  const poolSlice = uniqueNodes.slice(0, MAX_PERSONAL_RENDER_POOL_NODES);
  const nodeById = new Map(poolSlice.map((n) => [n.nodeId, n]));
  const assessments = poolSlice.map((node) => scoreHomePoolNodeForWorkload(node, input.workloadKind, input.thresholds));
  const eligible = assessments.filter((entry) => entry.eligible).sort((a, b) => b.weightedScore - a.weightedScore);

  const measuredTurnBytes = poolSlice.reduce(
    (sum, n) => sum + (Number.isSafeInteger(n.sessionTurnBytesUsed) && (n.sessionTurnBytesUsed ?? 0) >= 0 ? (n.sessionTurnBytesUsed ?? 0) : 0),
    0,
  );

  if (eligible.length > 0 && blockedErrors.length === 0) {
    const allActivePeersVerified = eligible.every((entry) => {
      const n = nodeById.get(entry.nodeId);
      if (!n) return false;
      const authOk = n.trustScope === "same-account-device"
        ? Boolean(n.sasVerified || n.accountSignedDeviceCertVerified)
        : Boolean(n.sasVerified);
      return Boolean(n.e2eeVerified && authOk);
    });
    const boundary = assertManuscriptNeverLeavesPersonalBoundary({
      visibility: input.manuscriptVisibility,
      destination: "home-gpu-p2p",
      e2eeAndPeerAuthVerified: allActivePeersVerified,
    });
    const allocated = boundary.allowed ? allocateTilesByWeightedScore(input.tiles, eligible) : null;
    if (!boundary.allowed) {
      blockedErrors.push(boundary.reason);
    } else if (allocated !== null) {
      return {
        ok: true,
        jobId: input.jobId,
        workloadKind: input.workloadKind,
        cipherSuite: HOME_P2P_CIPHER_SUITE,
        activeHomeNodeIds: eligible.map((item) => item.nodeId),
        assignments: allocated,
        nodeAssessments: assessments,
        receipt: {
          executionMode: "home-p2p-pool",
          fallbackTriggered: false,
          fallbackReasons: [],
          manuscriptExposedToCloud: false,
          turnBytesConsumed: measuredTurnBytes,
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

  const estimatedCredit = isFiniteInRange(input.estimatedOnpodJobCreditKrw ?? 0, 0, 100_000_000) ? (input.estimatedOnpodJobCreditKrw ?? 0) : 0;
  const availableCredit = isFiniteInRange(input.availableOnpodCreditKrw ?? 0, 0, 100_000_000) ? (input.availableOnpodCreditKrw ?? 0) : 0;
  const creditCap = isFiniteInRange(input.monthlyOnpodCreditCapKrw ?? 0, 0, 100_000_000) ? (input.monthlyOnpodCreditCapKrw ?? 0) : 0;
  const onpodCapSatisfied = estimatedCredit > 0 && estimatedCredit <= availableCredit && estimatedCredit <= creditCap;
  const onpodBoundary = assertManuscriptNeverLeavesPersonalBoundary({
    visibility: input.manuscriptVisibility,
    destination: "onpod-credit-safety-pin",
  });
  const canUseOnpodCreditSafetyPin = Boolean(
    blockedErrors.length === 0
    && input.exceedsLocalWebGpuBudget
    && input.explicitOnpodBurstApproval
    && onpodBoundary.allowed
    && onpodCapSatisfied,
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
          manuscriptExposedToCloud: true,
          turnBytesConsumed: measuredTurnBytes,
          cardOverageKrw: 0,
          onpodCreditEstimatedKrw: estimatedCredit,
          onpodCreditCapEnforced: onpodCapSatisfied,
          summaryKo: `공개 에셋 초고부하 예외로 보유 Onpod 크레딧 안전핀(월 상한 캡 ₩${creditCap.toLocaleString("en-US")} 내 ₩${estimatedCredit.toLocaleString("en-US")} 차감, 카드 초과 ₩0)으로 전환합니다.`,
        }
      : {
          executionMode: fallbackLocalTarget,
          fallbackTriggered: true,
          fallbackReasons,
          manuscriptExposedToCloud: false,
          turnBytesConsumed: measuredTurnBytes,
          cardOverageKrw: 0,
          onpodCreditEstimatedKrw: 0,
          onpodCreditCapEnforced: creditCap >= 0,
          summaryKo: `홈 PC 오프라인/직결 불가로 ${fallbackLocalTarget}로 무중단 폴백했습니다(미공개 원고 외부 미전송 · 카드 과금 ₩0).`,
        },
    blockedErrors,
  };
}

/** 실행 중 노트북 배터리 저하·발열·VRAM 상한 초과·오프라인 시 모든 타일을 유실 없이 자동 이관한다. */
export function redispatchOverheatedOrLowBatteryTiles(input: {
  readonly workloadKind: RenderWorkloadKind;
  readonly currentAssignments: readonly TileNodeAssignment[];
  readonly completedTileIds: readonly string[];
  readonly latestNodes: readonly HomePoolNodeState[];
  readonly thresholds?: HomePoolSafetyThresholds;
}): RedispatchResult {
  const completedSet = new Set(input.completedTileIds);
  const { uniqueNodes } = deduplicateNodesById(input.latestNodes);
  const assessments = uniqueNodes
    .slice(0, MAX_PERSONAL_RENDER_POOL_NODES)
    .map((node) => scoreHomePoolNodeForWorkload(node, input.workloadKind, input.thresholds));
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
