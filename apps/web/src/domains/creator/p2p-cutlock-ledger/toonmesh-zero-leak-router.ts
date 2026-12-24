/**
 * ToonMesh 제로-리크(Zero-Leak) 3-Tier Allowlist 라우터, 기기 안전 게이트 및
 * 암호학적 엔트로피 기반 익명 256×256 타일·비공개 카나리 분할기.
 *
 * - 명시적 공개 4종 Allowlist: 허용 목록에 정확히 일치하지 않는 모든 작업(미공개 원고·개인 LoRA·오타·대소문자·미지 값)은
 *   무조건 Tier 1(`PRIVACY_LOCKED_LOCAL`)로 Fail-Closed 우회한다.
 * - 분할기는 `effectiveTier === "tier2-community-p2p-split-tile"`가 아니면 즉시 빈 패킷(`publicPackets: []`)을 반환한다.
 * - 기본 시드와 검증자 시크릿은 `crypto.getRandomValues` 256비트 엔트로피를 우선 사용하며,
 *   카나리 정답은 공개 패킷 필드만으로 역산할 수 없도록 검증자 시크릿/참조 커널 출력에 결속한다.
 */

import { sha256ToonMeshHex } from "./toonmesh-canary-and-credit-ledger";
import {
  PUBLIC_P2P_ALLOWED_WORKLOAD_CLASSIFICATIONS,
  type PartitionWorkloadOptions,
  type ToonMeshCanaryAnswerRecord,
  type ToonMeshRoutingDecision,
  type ToonMeshTilePacket,
  type ToonMeshTilePartitionResult,
  type ToonMeshWorkloadRequest,
  type WorkerDeviceTelemetry,
  type WorkerEligibilityBlockReason,
  type WorkerEligibilityResult,
} from "./toonmesh-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

const DEFAULT_TILE_SIZE_PX = 256;
const MIN_TILE_SIZE_PX = 64;
const MAX_TILE_SIZE_PX = 1024;
const MAX_REAL_TILES_PER_BATCH = 64;

let fallbackEntropyCounter = 0;

function generate256BitEntropyHex(): string {
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(32);
    cryptoObj.getRandomValues(bytes);
    let hex = "";
    for (let i = 0; i < bytes.length; i += 1) {
      const part = bytes[i].toString(16);
      hex += part.length < 2 ? `0${part}` : part;
    }
    return hex;
  }
  fallbackEntropyCounter += 1;
  return sha256ToonMeshHex(`fallback-entropy|${Date.now()}|${fallbackEntropyCounter}|${Math.random()}`);
}

function isPublicP2pAllowedClassification(classification: unknown): boolean {
  if (typeof classification !== "string") return false;
  for (let i = 0; i < PUBLIC_P2P_ALLOWED_WORKLOAD_CLASSIFICATIONS.length; i += 1) {
    if (PUBLIC_P2P_ALLOWED_WORKLOAD_CLASSIFICATIONS[i] === classification) return true;
  }
  return false;
}

function classificationLabelKo(classification: unknown): string {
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
    default:
      return "미확인 보안 분류";
  }
}

/**
 * Fail-Closed Allowlist 원고 유출 방지 라우터.
 * 명시적 공개 4종 Allowlist에 정확히 일치하지 않는 모든 분류(미공개 원고·개인 LoRA·오타·미지 값)는
 * 공용 P2P·외부 버스트 전송을 무조건 차단하고 Tier 1 로컬·홈팜으로 강제 전환한다.
 */
export function classifyAndGuardWorkloadForToonMesh(
  job: ToonMeshWorkloadRequest,
): ToonMeshRoutingDecision {
  const isAllowedPublic = isPublicP2pAllowedClassification(job.classification);
  const localTarget = job.hasPrivateHomeFarm ? "private-home-farm" : "local-webgpu-wasm64";
  const labelKo = classificationLabelKo(job.classification);

  if (!isAllowedPublic) {
    const blockedPublicP2p = job.requestedTier === "tier2-community-p2p-split-tile";
    const blockedUnoptedBurst = job.requestedTier === "tier3-onpod-burst-optin";
    const wasRerouted = job.requestedTier !== "tier1-private-home-farm";
    return {
      jobId: job.jobId,
      classification: String(job.classification ?? ""),
      requestedTier: job.requestedTier,
      effectiveTier: "tier1-private-home-farm",
      executionTarget: localTarget,
      wasReroutedForPrivacy: wasRerouted,
      wasBlockedPublicP2p: blockedPublicP2p,
      wasBlockedUnoptedBurst: blockedUnoptedBurst,
      metadataStripRequired: false,
      securityPolicyCode: "PRIVACY_LOCKED_LOCAL",
      rationaleKo: blockedPublicP2p
        ? resolveJosa(`${labelKo} 작업은 공개 Allowlist 대상이 아니므로 공용 P2P 전송을 차단하고 ${
            localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
          }(Tier 1)(으)로 안전 우회했습니다.`)
        : blockedUnoptedBurst
          ? `${labelKo} 작업은 외부 버스트 전송을 차단하고 ${
              localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
            }(Tier 1)에서만 실행합니다.`
          : `${labelKo} 작업을 Tier 1 ${
              localTarget === "private-home-farm" ? "개인 홈팜" : "로컬 WebGPU/WASM64"
            } 보호 경로로 고정했습니다.`,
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
    case "opt-in-consent-missing": return "참여 동의 꺼짐";
    case "device-not-idle": return "작업 중(비유휴)";
    case "thermal-critical": return "발열 위험(critical)";
    case "mobile-not-charging": return "모바일 미충전";
    case "mobile-not-wifi": return "모바일 Wi-Fi 미연결";
    case "mobile-battery-below-80": return "배터리 80% 미만";
    case "mobile-thermal-not-nominal": return "모바일 발열 비정상";
  }
}

/** 유휴 연산 품앗이 워커 기기의 옵트인·배터리·네트워크·발열 안전 게이트를 판정한다. */
export function evaluateWorkerNodeEligibility(telemetry: WorkerDeviceTelemetry): WorkerEligibilityResult {
  const blockReasons: WorkerEligibilityBlockReason[] = [];
  if (!telemetry.optInConsent) blockReasons.push("opt-in-consent-missing");
  if (!telemetry.isIdle) blockReasons.push("device-not-idle");

  if (telemetry.kind === "mobile") {
    if (!telemetry.isCharging) blockReasons.push("mobile-not-charging");
    if (!telemetry.isWifi) blockReasons.push("mobile-not-wifi");
    if (!Number.isFinite(telemetry.batteryPercent) || telemetry.batteryPercent < 80) {
      blockReasons.push("mobile-battery-below-80");
    }
    if (telemetry.thermalState !== "nominal") blockReasons.push("mobile-thermal-not-nominal");
  } else if (telemetry.thermalState === "critical") {
    blockReasons.push("thermal-critical");
  }

  if (blockReasons.length > 0) {
    const labels: string[] = [];
    for (let i = 0; i < blockReasons.length; i += 1) labels.push(blockReasonLabelKo(blockReasons[i]));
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
        ? telemetry.thermalState === "serious" ? 4 : telemetry.thermalState === "fair" ? 6 : 8
        : telemetry.thermalState === "serious" ? 2 : 4
      : telemetry.hasWebGpu ? 2 : 1;

  return {
    eligible: true,
    deviceId: telemetry.deviceId,
    kind: telemetry.kind,
    computeBackend,
    maxConcurrentTiles,
    blockReasons: [],
    summaryKo: `${telemetry.kind === "desktop" ? "데스크톱" : "모바일"} 안전 게이트 통과 — ${
      computeBackend === "webgpu" ? "WebGPU" : "WASM64 CPU"
    }로 최대 ${maxConcurrentTiles}타일 병렬 품앗이 가능.`,
  };
}

/**
 * 검증자 전용 참조 커널 비밀 키(또는 참조 출력 바인딩)를 결합한 기대 타일 출력 SHA-256 다이제스트.
 * 공개 패킷 필드만으로는 계산할 수 없도록 비어 있지 않은 `verifierSecret`을 강제한다.
 */
export function computeReferenceTileOutputDigestHex(
  packet: Pick<ToonMeshTilePacket, "packetNonce" | "filterKernelId" | "inputPayloadHex" | "tileWidthPx" | "tileHeightPx">,
  verifierSecret: string,
): string {
  if (typeof verifierSecret !== "string" || verifierSecret.trim().length < 8) {
    throw new Error("검증자 전용 시크릿(verifierSecret)이 누락되거나 너무 짧습니다.");
  }
  return sha256ToonMeshHex(
    `toonmesh-ref-kernel-out/v2|${verifierSecret}|${packet.packetNonce}|${packet.filterKernelId}|${packet.tileWidthPx}x${packet.tileHeightPx}|${packet.inputPayloadHex}`,
  );
}

interface InternalTaggedTile {
  readonly sortKey: string;
  readonly packet: Omit<ToonMeshTilePacket, "tileIndex">;
  readonly canaryAnswer: ToonMeshCanaryAnswerRecord | null;
  readonly isSpotCheckCandidate: boolean;
}

/**
 * 공개 Allowlist + Tier 2 통과 작업에 한해 익명 256×256 분할 타일과 비공개 카나리 정답을 생성한다.
 * `effectiveTier !== "tier2-community-p2p-split-tile"`이면 `publicPackets: []`로 즉시 차단 반환한다.
 */
export function partitionWorkloadIntoAnonymousTiles(
  workload: ToonMeshWorkloadRequest,
  options?: PartitionWorkloadOptions,
): ToonMeshTilePartitionResult {
  const routingDecision = classifyAndGuardWorkloadForToonMesh(workload);
  const requestedTileSize = workload.tileSizePx ?? DEFAULT_TILE_SIZE_PX;
  const tileSizePx = Number.isFinite(requestedTileSize)
    ? Math.max(MIN_TILE_SIZE_PX, Math.min(MAX_TILE_SIZE_PX, Math.floor(requestedTileSize)))
    : DEFAULT_TILE_SIZE_PX;

  const assignedPeerId = options?.assignedPeerId ?? workload.assignedPeerId;

  // Fail-Closed 티어 강제: Tier 2 공용 P2P 허용 작업이 아니면 공용 패킷을 단 1개도 생성하지 않는다.
  if (routingDecision.effectiveTier !== "tier2-community-p2p-split-tile") {
    return {
      batchId: `tm-blocked-${sha256ToonMeshHex(`blocked|${workload.jobId}|${generate256BitEntropyHex()}`).slice(0, 12)}`,
      jobId: workload.jobId,
      routingDecision,
      effectiveTier: routingDecision.effectiveTier,
      tileSizePx,
      realTileCount: 0,
      canaryTileCount: 0,
      canaryRatio: 0,
      ...(assignedPeerId !== undefined ? { assignedPeerId } : {}),
      publicPackets: [],
      privateCanaryAnswers: [],
      spotCheckPacketNonces: [],
      strippedMetadataFields: [],
    };
  }

  const safeWidth = Number.isFinite(workload.widthPx) && workload.widthPx > 0 ? workload.widthPx : tileSizePx;
  const safeHeight = Number.isFinite(workload.heightPx) && workload.heightPx > 0 ? workload.heightPx : tileSizePx;
  const cols = Math.max(1, Math.ceil(safeWidth / tileSizePx));
  const rows = Math.max(1, Math.ceil(safeHeight / tileSizePx));
  const realTileCount = Math.min(MAX_REAL_TILES_PER_BATCH, cols * rows);
  const canaryTileCount = Math.max(1, Math.ceil(realTileCount / 9));

  const filterKernelId = workload.filterKernelId ?? "screentone-halftone-256";
  // 기본 시드는 256비트 암호학적 난수 사용(테스트용 seedOverride만 결정론 허용).
  const seed = options?.seedOverride && options.seedOverride.length > 0 ? options.seedOverride : generate256BitEntropyHex();
  const verifierSecret =
    options?.verifierSecret && options.verifierSecret.trim().length >= 8
      ? options.verifierSecret
      : generate256BitEntropyHex();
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
      packet: { packetNonce, tileWidthPx: tileSizePx, tileHeightPx: tileSizePx, filterKernelId, inputPayloadHex },
      canaryAnswer: null,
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
    const expectedOutputSha256Hex = options?.referenceKernelEvaluator
      ? options.referenceKernelEvaluator(packet)
      : computeReferenceTileOutputDigestHex(packet, verifierSecret);
    tagged.push({
      sortKey,
      packet,
      canaryAnswer: { packetNonce, expectedOutputSha256Hex },
      isSpotCheckCandidate: false,
    });
  }

  tagged.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const publicPackets: ToonMeshTilePacket[] = [];
  const privateCanaryAnswers: ToonMeshCanaryAnswerRecord[] = [];
  const spotCheckPacketNonces: string[] = [];

  for (let idx = 0; idx < tagged.length; idx += 1) {
    const entry = tagged[idx];
    publicPackets.push({ ...entry.packet, tileIndex: idx });
    if (entry.canaryAnswer !== null) privateCanaryAnswers.push(entry.canaryAnswer);
    if (entry.isSpotCheckCandidate) spotCheckPacketNonces.push(entry.packet.packetNonce);
  }

  return {
    batchId,
    jobId: workload.jobId,
    routingDecision,
    effectiveTier: routingDecision.effectiveTier,
    tileSizePx,
    realTileCount,
    canaryTileCount,
    canaryRatio: Math.round((canaryTileCount / publicPackets.length) * 10000) / 10000,
    ...(assignedPeerId !== undefined ? { assignedPeerId } : {}),
    publicPackets,
    privateCanaryAnswers,
    spotCheckPacketNonces,
    strippedMetadataFields,
  };
}
