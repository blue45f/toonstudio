/**
 * ToonMesh 제로-리크(Zero-Leak) 3-Tier 연산 라우터, 기기 안전 게이트 및 익명 256×256 타일·카나리 분할기.
 *
 * - Fail-Closed 원고 보안 가드: `unpublished-manuscript`, `private-artist-lora`, `personal-cut`은
 *   어떠한 요청이 와도 공용 P2P(`tier2-community-p2p-split-tile`)로 라우팅하지 않고
 *   `tier1-private-home-farm`(로컬 WebGPU/WASM64 또는 개인 홈팜)으로 강제 우회한다.
 * - `tier3-onpod-burst-optin`은 명시적 옵트인(`onpodBurstOptIn === true`) 없이 기본 차단해 과금/크레딧 소모를 막는다.
 * - 모바일 워커는 충전·Wi-Fi·배터리 80% 이상·정상 발열(`nominal`)·유휴 상태를 모두 충족할 때만 허용한다.
 * - 공용 P2P 분할 패킷은 회차·작가·컷 좌표를 완전 제거하고 10% 이상(최소 1장) 카나리를 무작위 순서로 섞는다.
 */

import { sha256ToonMeshHex } from "./toonmesh-canary-and-credit-ledger";
import type {
  ToonMeshCanarySecretRecord,
  ToonMeshRoutingDecision,
  ToonMeshTilePacket,
  ToonMeshTilePartitionResult,
  ToonMeshWorkloadClassification,
  ToonMeshWorkloadRequest,
  WorkerDeviceTelemetry,
  WorkerEligibilityBlockReason,
  WorkerEligibilityResult,
} from "./toonmesh-types";

const PRIVATE_ONLY_CLASSIFICATIONS: readonly ToonMeshWorkloadClassification[] = [
  "unpublished-manuscript",
  "private-artist-lora",
  "personal-cut",
];

const DEFAULT_TILE_SIZE_PX = 256;
const MIN_TILE_SIZE_PX = 64;
const MAX_TILE_SIZE_PX = 1024;
const MAX_REAL_TILES_PER_BATCH = 64;

function isPrivateWorkloadClassification(classification: ToonMeshWorkloadClassification): boolean {
  for (let i = 0; i < PRIVATE_ONLY_CLASSIFICATIONS.length; i += 1) {
    if (PRIVATE_ONLY_CLASSIFICATIONS[i] === classification) {
      return true;
    }
  }
  return false;
}

function classificationLabelKo(classification: ToonMeshWorkloadClassification): string {
  switch (classification) {
    case "unpublished-manuscript":
      return "미공개 연재 원고";
    case "private-artist-lora":
      return "작가 개인 화풍 LoRA";
    case "personal-cut":
      return "개인 작업 컷";
    case "public-cc0-asset-bake":
      return "공개 CC0 스토어 에셋 베이크";
    case "published-episode-localization":
      return "공개 회차 현지화·대체텍스트";
    case "published-episode-shorts":
      return "공개 회차 숏폼 변환";
    case "anonymized-split-tile-filter":
      return "익명 256×256 분할 타일 픽셀 필터";
  }
}

/**
 * Fail-Closed 원고 유출 방지 라우터.
 * 미공개 원고·개인 화풍 LoRA·개인 컷은 공용 P2P 전송을 무조건 차단하고 Tier 1 로컬·홈팜으로 강제 전환한다.
 */
export function classifyAndGuardWorkloadForToonMesh(
  job: ToonMeshWorkloadRequest,
): ToonMeshRoutingDecision {
  const isPrivate = isPrivateWorkloadClassification(job.classification);
  const localTarget = job.hasPrivateHomeFarm ? "private-home-farm" : "local-webgpu-wasm64";
  const labelKo = classificationLabelKo(job.classification);

  if (isPrivate) {
    const blockedPublicP2p = job.requestedTier === "tier2-community-p2p-split-tile";
    const blockedUnoptedBurst = job.requestedTier === "tier3-onpod-burst-optin";
    const wasRerouted = job.requestedTier !== "tier1-private-home-farm";
    return {
      jobId: job.jobId,
      classification: job.classification,
      requestedTier: job.requestedTier,
      effectiveTier: "tier1-private-home-farm",
      executionTarget: localTarget,
      wasReroutedForPrivacy: wasRerouted,
      wasBlockedPublicP2p: blockedPublicP2p,
      wasBlockedUnoptedBurst: blockedUnoptedBurst,
      metadataStripRequired: false,
      securityPolicyCode: wasRerouted ? "PRIVACY_LOCKED_LOCAL" : "PRIVATE_HOME_FARM_DIRECT",
      rationaleKo: blockedPublicP2p
        ? `${labelKo} 작업은 유출 방지를 위해 공용 P2P 전송을 차단하고 ${
            localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
          }(Tier 1)으로 안전 우회했습니다.`
        : blockedUnoptedBurst
          ? `${labelKo} 작업은 외부 버스트 전송을 차단하고 ${
              localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
            }(Tier 1)에서만 실행합니다.`
          : `${labelKo} 작업을 Tier 1 ${
              localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
            } 경로로 직접 배정했습니다.`,
    };
  }

  if (job.requestedTier === "tier3-onpod-burst-optin") {
    if (job.onpodBurstOptIn !== true) {
      return {
        jobId: job.jobId,
        classification: job.classification,
        requestedTier: job.requestedTier,
        effectiveTier: "tier1-private-home-farm",
        executionTarget: localTarget,
        wasReroutedForPrivacy: false,
        wasBlockedPublicP2p: false,
        wasBlockedUnoptedBurst: true,
        metadataStripRequired: false,
        securityPolicyCode: "UNOPTED_BURST_GUARDED",
        rationaleKo:
          "Tier 3 OnPod 버스트는 명시적 동의가 켜져 있을 때만 활성화됩니다. 크레딧 보호를 위해 로컬 Tier 1 경로로 유지했습니다.",
      };
    }
    return {
      jobId: job.jobId,
      classification: job.classification,
      requestedTier: job.requestedTier,
      effectiveTier: "tier3-onpod-burst-optin",
      executionTarget: "onpod-burst",
      wasReroutedForPrivacy: false,
      wasBlockedPublicP2p: false,
      wasBlockedUnoptedBurst: false,
      metadataStripRequired: true,
      securityPolicyCode: "ONPOD_BURST_OPTED_IN",
      rationaleKo: `${labelKo} 작업을 사용자 명시 동의에 따라 Tier 3 OnPod 버스트 경로로 배정했습니다.`,
    };
  }

  if (job.requestedTier === "tier2-community-p2p-split-tile") {
    return {
      jobId: job.jobId,
      classification: job.classification,
      requestedTier: job.requestedTier,
      effectiveTier: "tier2-community-p2p-split-tile",
      executionTarget: "community-p2p-mesh",
      wasReroutedForPrivacy: false,
      wasBlockedPublicP2p: false,
      wasBlockedUnoptedBurst: false,
      metadataStripRequired: true,
      securityPolicyCode: "COMMUNITY_SPLIT_TILE_ALLOWED",
      rationaleKo: `${labelKo} 작업은 메타데이터를 제거한 익명 256×256 분할 타일로 Tier 2 커뮤니티 P2P에 배정할 수 있습니다.`,
    };
  }

  return {
    jobId: job.jobId,
    classification: job.classification,
    requestedTier: job.requestedTier,
    effectiveTier: "tier1-private-home-farm",
    executionTarget: localTarget,
    wasReroutedForPrivacy: false,
    wasBlockedPublicP2p: false,
    wasBlockedUnoptedBurst: false,
    metadataStripRequired: false,
    securityPolicyCode: "PRIVATE_HOME_FARM_DIRECT",
    rationaleKo: `${labelKo} 작업을 Tier 1 ${
      localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
    }에서 직접 실행합니다.`,
  };
}

function blockReasonLabelKo(reason: WorkerEligibilityBlockReason): string {
  switch (reason) {
    case "opt-in-consent-missing":
      return "참여 동의 꺼짐";
    case "device-not-idle":
      return "작업 중(비유휴)";
    case "thermal-critical":
      return "발열 위험(critical)";
    case "mobile-not-charging":
      return "모바일 미충전";
    case "mobile-not-wifi":
      return "모바일 Wi-Fi 미연결";
    case "mobile-battery-below-80":
      return "배터리 80% 미만";
    case "mobile-thermal-not-nominal":
      return "모바일 발열 비정상";
  }
}

/**
 * 유휴 연산 품앗이 워커 기기의 옵트인·배터리·네트워크·발열 안전 게이트를 판정한다.
 */
export function evaluateWorkerNodeEligibility(
  telemetry: WorkerDeviceTelemetry,
): WorkerEligibilityResult {
  const blockReasons: WorkerEligibilityBlockReason[] = [];

  if (!telemetry.optInConsent) {
    blockReasons.push("opt-in-consent-missing");
  }
  if (!telemetry.isIdle) {
    blockReasons.push("device-not-idle");
  }

  if (telemetry.kind === "mobile") {
    if (!telemetry.isCharging) {
      blockReasons.push("mobile-not-charging");
    }
    if (!telemetry.isWifi) {
      blockReasons.push("mobile-not-wifi");
    }
    if (!Number.isFinite(telemetry.batteryPercent) || telemetry.batteryPercent < 80) {
      blockReasons.push("mobile-battery-below-80");
    }
    if (telemetry.thermalState !== "nominal") {
      blockReasons.push("mobile-thermal-not-nominal");
    }
  } else if (telemetry.thermalState === "critical") {
    blockReasons.push("thermal-critical");
  }

  if (blockReasons.length > 0) {
    const labels: string[] = [];
    for (let i = 0; i < blockReasons.length; i += 1) {
      labels.push(blockReasonLabelKo(blockReasons[i]));
    }
    return {
      eligible: false,
      deviceId: telemetry.deviceId,
      kind: telemetry.kind,
      computeBackend: "none",
      maxConcurrentTiles: 0,
      blockReasons,
      summaryKo: `품앗이 대기 중 — ${labels.join(", ")} 조건으로 연산을 일시 중지했습니다.`,
    };
  }

  const computeBackend = telemetry.hasWebGpu ? "webgpu" : "wasm64-cpu";
  const maxConcurrentTiles =
    telemetry.kind === "desktop"
      ? telemetry.hasWebGpu
        ? telemetry.thermalState === "serious"
          ? 4
          : telemetry.thermalState === "fair"
            ? 6
            : 8
        : telemetry.thermalState === "serious"
          ? 2
          : 4
      : telemetry.hasWebGpu
        ? 2
        : 1;

  return {
    eligible: true,
    deviceId: telemetry.deviceId,
    kind: telemetry.kind,
    computeBackend,
    maxConcurrentTiles,
    blockReasons: [],
    summaryKo: `${
      telemetry.kind === "desktop" ? "데스크톱" : "모바일"
    } 안전 게이트 통과 — ${
      computeBackend === "webgpu" ? "WebGPU" : "WASM64 CPU"
    }로 최대 ${maxConcurrentTiles}타일 병렬 품앗이 가능.`,
  };
}

/**
 * 익명 타일 패킷의 결정론적 기대 출력 SHA-256 다이제스트를 계산한다.
 * 검증자의 카나리 정답 생성과 정직한 워커 출력 검증에 동일하게 사용한다.
 */
export function computeExpectedTileOutputDigestHex(
  packet: Pick<
    ToonMeshTilePacket,
    "packetNonce" | "filterKernelId" | "inputPayloadHex" | "tileWidthPx" | "tileHeightPx"
  >,
): string {
  return sha256ToonMeshHex(
    `toonmesh-tile-out/v1|${packet.packetNonce}|${packet.filterKernelId}|${packet.tileWidthPx}x${packet.tileHeightPx}|${packet.inputPayloadHex}`,
  );
}

interface InternalTaggedTile {
  readonly sortKey: string;
  readonly packet: Omit<ToonMeshTilePacket, "tileIndex">;
  readonly canarySecret: ToonMeshCanarySecretRecord | null;
  readonly isSpotCheckCandidate: boolean;
}

/**
 * 워크로드를 회차·작가·컷 좌표가 완전 제거된 익명 256×256 분할 타일 패킷으로 나누고,
 * 배치의 10% 이상(최소 1장)의 결정론적 카나리 정답 타일을 구분 불가능하게 섞어 넣는다.
 */
export function partitionWorkloadIntoAnonymousTiles(
  workload: ToonMeshWorkloadRequest,
): ToonMeshTilePartitionResult {
  const routingDecision = classifyAndGuardWorkloadForToonMesh(workload);
  const requestedTileSize = workload.tileSizePx ?? DEFAULT_TILE_SIZE_PX;
  const tileSizePx = Number.isFinite(requestedTileSize)
    ? Math.max(MIN_TILE_SIZE_PX, Math.min(MAX_TILE_SIZE_PX, Math.floor(requestedTileSize)))
    : DEFAULT_TILE_SIZE_PX;

  const safeWidth = Number.isFinite(workload.widthPx) && workload.widthPx > 0 ? workload.widthPx : tileSizePx;
  const safeHeight = Number.isFinite(workload.heightPx) && workload.heightPx > 0 ? workload.heightPx : tileSizePx;
  const cols = Math.max(1, Math.ceil(safeWidth / tileSizePx));
  const rows = Math.max(1, Math.ceil(safeHeight / tileSizePx));
  const realTileCount = Math.min(MAX_REAL_TILES_PER_BATCH, cols * rows);
  // canary / (real + canary) >= 0.10 을 모든 realTileCount >= 1 에서 수학적으로 보장한다.
  const canaryTileCount = Math.max(1, Math.ceil(realTileCount / 9));

  const filterKernelId = workload.filterKernelId ?? "screentone-halftone-256";
  const seed = workload.seedHex ?? sha256ToonMeshHex(`seed|${workload.jobId}|${filterKernelId}`);
  const batchId = `tm-batch-${sha256ToonMeshHex(`batch|${workload.jobId}|${seed}`).slice(0, 12)}`;

  const strippedMetadataFields: string[] = ["cutCoordinates"];
  if (workload.episodeId) strippedMetadataFields.push("episodeId");
  if (workload.authorId) strippedMetadataFields.push("authorId");
  if (workload.cutIds && workload.cutIds.length > 0) strippedMetadataFields.push("cutIds");

  const tagged: InternalTaggedTile[] = [];

  for (let i = 0; i < realTileCount; i += 1) {
    const packetNonce = `tm-${sha256ToonMeshHex(`nonce|${seed}|r|${i}`).slice(0, 20)}`;
    const inputPayloadHex = sha256ToonMeshHex(`payload|${seed}|r|${i}|${filterKernelId}`).slice(0, 32);
    const sortKey = sha256ToonMeshHex(`shuffle|${seed}|${packetNonce}`);
    tagged.push({
      sortKey,
      packet: {
        packetNonce,
        tileWidthPx: tileSizePx,
        tileHeightPx: tileSizePx,
        filterKernelId,
        inputPayloadHex,
      },
      canarySecret: null,
      isSpotCheckCandidate: i === 0 || i === Math.floor(realTileCount / 2),
    });
  }

  for (let c = 0; c < canaryTileCount; c += 1) {
    const packetNonce = `tm-${sha256ToonMeshHex(`nonce|${seed}|c|${c}`).slice(0, 20)}`;
    const inputPayloadHex = sha256ToonMeshHex(`payload|${seed}|c|${c}|${filterKernelId}`).slice(0, 32);
    const sortKey = sha256ToonMeshHex(`shuffle|${seed}|${packetNonce}`);
    const packet: Omit<ToonMeshTilePacket, "tileIndex"> = {
      packetNonce,
      tileWidthPx: tileSizePx,
      tileHeightPx: tileSizePx,
      filterKernelId,
      inputPayloadHex,
    };
    const expectedOutputSha256Hex = computeExpectedTileOutputDigestHex(packet);
    tagged.push({
      sortKey,
      packet,
      canarySecret: {
        packetNonce,
        expectedOutputSha256Hex,
      },
      isSpotCheckCandidate: false,
    });
  }

  tagged.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const publicPackets: ToonMeshTilePacket[] = [];
  const canarySecrets: ToonMeshCanarySecretRecord[] = [];
  const spotCheckPacketNonces: string[] = [];

  for (let idx = 0; idx < tagged.length; idx += 1) {
    const entry = tagged[idx];
    publicPackets.push({
      ...entry.packet,
      tileIndex: idx,
    });
    if (entry.canarySecret !== null) {
      canarySecrets.push(entry.canarySecret);
    }
    if (entry.isSpotCheckCandidate) {
      spotCheckPacketNonces.push(entry.packet.packetNonce);
    }
  }

  const totalBatchSize = publicPackets.length;
  return {
    batchId,
    jobId: workload.jobId,
    routingDecision,
    effectiveTier: routingDecision.effectiveTier,
    tileSizePx,
    realTileCount,
    canaryTileCount,
    canaryRatio: Math.round((canaryTileCount / totalBatchSize) * 10000) / 10000,
    publicPackets,
    canarySecrets,
    spotCheckPacketNonces,
    strippedMetadataFields,
  };
}
