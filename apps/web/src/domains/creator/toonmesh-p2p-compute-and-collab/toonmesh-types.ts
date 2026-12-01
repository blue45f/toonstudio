/**
 * ToonMesh 제로-리크(Zero-Leak) P2P 연산 품앗이·카나리 검증·비현금성 스튜디오 크레딧 원장 및
 * Cloudflare Durable Objects(`realtime.toonstudio.cloud`) 컷-락 브리지 도메인 타입 계약.
 *
 * - 3단계 연산 라우팅 및 명시적 공개 Allowlist(미공개·미지 분류는 무조건 Tier 1 Fail-Closed)
 * - 기기별 안전 정책(모바일: 충전·Wi-Fi·80% 이상·정상 발열·유휴 / 데스크톱: 동의·유휴·비위험 발열)
 * - 검증자 전용 카나리 정답·독립 피어 스폿체크 합의·중복 제출 차단·카탈로그 정본 가격 강제 크레딧 원장
 * - 서버 시계·TTL 상한·인증 발신자 결속·단조 seq·펜싱 토큰 비노출 Durable Objects 컷-락 프로토콜
 */

import type {
  AcquireCutStageLeaseRequest,
  AcquireCutStageLeaseResult,
  AssistantCapacityProfile,
  CutLockLeaseState,
  CutStagePatch,
  CutStagePatchMergeResult,
  EpisodeBurndownReport,
  EpisodeCutStageWorkItem,
  MergedCutStageSlotState,
  ReclaimExpiredLeasesResult,
  ReleaseCutStageLeaseRequest,
  ReleaseCutStageLeaseResult,
  RenewCutStageLeaseRequest,
  RenewCutStageLeaseResult,
  StudioProductionStage,
} from "../wasm64-wave164-cut-lock-lease-and-episode-burndown-orchestrator";

export const TOONMESH_COMPUTE_TIERS = [
  "tier1-private-home-farm",
  "tier2-community-p2p-split-tile",
  "tier3-onpod-burst-optin",
] as const;

export type ToonMeshComputeTier = (typeof TOONMESH_COMPUTE_TIERS)[number];

export const PUBLIC_P2P_ALLOWED_WORKLOAD_CLASSIFICATIONS = [
  "public-cc0-asset-bake",
  "published-episode-localization",
  "published-episode-shorts",
  "anonymized-split-tile-filter",
] as const;

export const TOONMESH_WORKLOAD_CLASSIFICATIONS = [
  "unpublished-manuscript",
  "private-artist-lora",
  "personal-cut",
  ...PUBLIC_P2P_ALLOWED_WORKLOAD_CLASSIFICATIONS,
] as const;

export type ToonMeshWorkloadClassification = (typeof TOONMESH_WORKLOAD_CLASSIFICATIONS)[number];

export type ToonMeshExecutionTarget =
  | "local-webgpu-wasm64"
  | "private-home-farm"
  | "community-p2p-mesh"
  | "onpod-burst";

export type ToonMeshSecurityPolicyCode =
  | "PRIVACY_LOCKED_LOCAL"
  | "UNOPTED_BURST_GUARDED"
  | "COMMUNITY_SPLIT_TILE_ALLOWED"
  | "ONPOD_BURST_OPTED_IN"
  | "PRIVATE_HOME_FARM_DIRECT";

export interface ToonMeshWorkloadRequest {
  readonly jobId: string;
  readonly titleKo: string;
  readonly classification: ToonMeshWorkloadClassification;
  readonly requestedTier: ToonMeshComputeTier;
  readonly onpodBurstOptIn?: boolean;
  readonly hasPrivateHomeFarm?: boolean;
  readonly episodeId?: string;
  readonly authorId?: string;
  readonly cutIds?: readonly string[];
  readonly widthPx: number;
  readonly heightPx: number;
  readonly tileSizePx?: number;
  readonly filterKernelId?: string;
  readonly assignedPeerId?: string;
}

export interface PartitionWorkloadOptions {
  /** 테스트 결정론용 명시 시드. 미지정 시 256비트 암호학적 난수(`crypto.getRandomValues`)를 사용한다. */
  readonly seedOverride?: string;
  /** 검증자 전용 비공개 시크릿. 외부 워커 패킷에는 절대 포함되지 않는다. */
  readonly verifierSecret?: string;
  /** 검증자 전용 참조 커널 출력 해시 계산기(지정 시 카나리 정답 생성에 우선 사용). */
  readonly referenceKernelEvaluator?: (packet: Omit<ToonMeshTilePacket, "tileIndex">) => string;
  /** 이 배치를 배정받을 단일 피어 ID(지정 시 타 피어 제출을 거부). */
  readonly assignedPeerId?: string;
}

export interface ToonMeshRoutingDecision {
  readonly jobId: string;
  readonly classification: string;
  readonly requestedTier: ToonMeshComputeTier;
  readonly effectiveTier: ToonMeshComputeTier;
  readonly executionTarget: ToonMeshExecutionTarget;
  readonly wasReroutedForPrivacy: boolean;
  readonly wasBlockedPublicP2p: boolean;
  readonly wasBlockedUnoptedBurst: boolean;
  readonly metadataStripRequired: boolean;
  readonly securityPolicyCode: ToonMeshSecurityPolicyCode;
  readonly rationaleKo: string;
}

export type WorkerDeviceKind = "desktop" | "mobile";
export type WorkerThermalState = "nominal" | "fair" | "serious" | "critical";

export interface WorkerDeviceTelemetry {
  readonly deviceId: string;
  readonly kind: WorkerDeviceKind;
  readonly isCharging: boolean;
  readonly isWifi: boolean;
  readonly batteryPercent: number;
  readonly thermalState: WorkerThermalState;
  readonly isIdle: boolean;
  readonly hasWebGpu: boolean;
  readonly optInConsent: boolean;
}

export type WorkerEligibilityBlockReason =
  | "opt-in-consent-missing"
  | "device-not-idle"
  | "thermal-critical"
  | "mobile-not-charging"
  | "mobile-not-wifi"
  | "mobile-battery-below-80"
  | "mobile-thermal-not-nominal";

export interface WorkerEligibilityResult {
  readonly eligible: boolean;
  readonly deviceId: string;
  readonly kind: WorkerDeviceKind;
  readonly computeBackend: "webgpu" | "wasm64-cpu" | "none";
  readonly maxConcurrentTiles: number;
  readonly blockReasons: readonly WorkerEligibilityBlockReason[];
  readonly summaryKo: string;
}

/** 외부 P2P 워커로 전송되는 익명 256×256 분할 타일 패킷(원고 메타데이터·카나리 여부·검증자 시크릿 완전 배제). */
export interface ToonMeshTilePacket {
  readonly packetNonce: string;
  readonly tileIndex: number;
  readonly tileWidthPx: number;
  readonly tileHeightPx: number;
  readonly filterKernelId: string;
  readonly inputPayloadHex: string;
}

/** 검증자 로컬 메모리에만 보관하는 카나리 정답 다이제스트. */
export interface ToonMeshCanaryAnswerRecord {
  readonly packetNonce: string;
  readonly expectedOutputSha256Hex: string;
}

export interface ToonMeshTilePartitionResult {
  readonly batchId: string;
  readonly jobId: string;
  readonly routingDecision: ToonMeshRoutingDecision;
  readonly effectiveTier: ToonMeshComputeTier;
  readonly tileSizePx: number;
  readonly realTileCount: number;
  readonly canaryTileCount: number;
  readonly canaryRatio: number;
  readonly assignedPeerId?: string;
  readonly publicPackets: readonly ToonMeshTilePacket[];
  readonly privateCanaryAnswers: readonly ToonMeshCanaryAnswerRecord[];
  readonly spotCheckPacketNonces: readonly string[];
  readonly strippedMetadataFields: readonly string[];
}

export const STUDIO_CREDIT_REDEMPTION_CATEGORIES = [
  "store-3d-asset",
  "brush-pack",
  "font-license",
  "pro-days",
  "burst-pass",
] as const;

export type StudioCreditRedemptionCategory = (typeof STUDIO_CREDIT_REDEMPTION_CATEGORIES)[number];

export interface StudioCreditGiftCatalogItem {
  readonly itemId: string;
  readonly category: StudioCreditRedemptionCategory;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly costCredits: number;
}

export interface PeerReputationRecord {
  readonly peerId: string;
  readonly reputation: number;
  readonly verifiedBatches: number;
  readonly failedBatches: number;
  readonly totalVerifiedTiles: number;
  readonly banned: boolean;
  readonly lastUpdatedAtMs: number;
}

export interface PeerTileResultItem {
  readonly packetNonce: string;
  readonly outputSha256Hex: string;
  readonly computeMs: number;
}

export interface PeerSpotCheckConsensusItem {
  readonly peerId: string;
  readonly packetNonce: string;
  readonly outputSha256Hex: string;
}

/** 제출 피어가 보낸 배치 결과(신뢰 합의 결과는 절대 여기에 포함하지 않는다). */
export interface PeerTileBatchSubmission {
  readonly submissionId: string;
  readonly batchId: string;
  readonly peerId: string;
  readonly submittedAtMs: number;
  readonly results: readonly PeerTileResultItem[];
}

/** 검증자/호출자가 독립적으로 수집해 전달하는 신뢰 검증 옵션. */
export interface VerifyTileSubmissionOptions {
  readonly trustedPeerConsensusResults?: readonly PeerSpotCheckConsensusItem[];
  readonly assignedPeerId?: string;
}

export type StudioCreditLedgerEntryKind =
  | "earn-p2p-compute"
  | "redeem-studio-gift"
  | "slash-byzantine";

export interface StudioCreditLedgerEntry {
  readonly seq: number;
  readonly entryId: string;
  readonly kind: StudioCreditLedgerEntryKind;
  readonly accountId: string;
  readonly deltaCredits: number;
  readonly balanceAfter: number;
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly category?: StudioCreditRedemptionCategory;
  readonly itemLabelKo: string;
  readonly timestampMs: number;
  readonly prevReceiptSha256Hex: string;
  readonly receiptSha256Hex: string;
}

export interface StudioCreditLedgerState {
  readonly schemaVersion: "toonmesh-credit-ledger/v1";
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly balancesByAccount: Readonly<Record<string, number>>;
  readonly peers: Readonly<Record<string, PeerReputationRecord>>;
  readonly settledBatchPeerKeys: Readonly<Record<string, true>>;
  readonly settledSubmissionIds: Readonly<Record<string, true>>;
  readonly entries: readonly StudioCreditLedgerEntry[];
  readonly headReceiptSha256Hex: string;
  readonly nextSeq: number;
}

export type TileSubmissionRejectionReason =
  | "none"
  | "peer-banned"
  | "batch-mismatch"
  | "unassigned-peer"
  | "duplicate-submission"
  | "spot-check-consensus-missing"
  | "batch-verification-failed";

export interface VerifyAndSettleSubmissionResult {
  readonly accepted: boolean;
  readonly rejectionReason: TileSubmissionRejectionReason;
  readonly spotCheckVerifiedCount: number;
  readonly creditsAwarded: number;
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly peerReputationAfter: PeerReputationRecord;
  readonly receipt: StudioCreditLedgerEntry | null;
  readonly state: StudioCreditLedgerState;
  readonly summaryKo: string;
}

/**
 * 스튜디오 크레딧 교환 요청.
 * `costCredits`·`category`·`itemLabelKo`는 호환성용 선택 필드이며 차감·검증 시 항상 무시하고
 * `STUDIO_CREDIT_GIFT_CATALOG`에서 `itemId`로 조회한 정본 값만 사용한다.
 */
export interface RedeemStudioCreditRequest {
  readonly accountId: string;
  readonly itemId: string;
  readonly timestampMs: number;
  readonly category?: StudioCreditRedemptionCategory;
  readonly itemLabelKo?: string;
  readonly costCredits?: number;
}

export type RedeemStudioCreditReason =
  | "redeemed"
  | "unknown-item"
  | "insufficient-balance";

export interface RedeemStudioCreditResult {
  readonly ok: boolean;
  readonly reason: RedeemStudioCreditReason;
  readonly balanceAfter: number;
  readonly chargedCredits: number;
  readonly isCashRedeemable: false;
  readonly isCryptoToken: false;
  readonly receipt: StudioCreditLedgerEntry | null;
  readonly state: StudioCreditLedgerState;
  readonly summaryKo: string;
}

export const REALTIME_CUTLOCK_HOST = "realtime.toonstudio.cloud" as const;
export const REALTIME_CUTLOCK_SUBPROTOCOL = "toonstudio-realtime-v1" as const;
export const REALTIME_CUTLOCK_PROTOCOL_VERSION = "cutlock-do/v1" as const;
export const REALTIME_CUTLOCK_MAX_FRAME_BYTES = 16_384 as const;
export const MAX_CUTLOCK_LEASE_TTL_MS = 30 * 60 * 1000;

export type CutLockDoMessageKind =
  | "acquire-lease"
  | "renew-lease"
  | "release-lease"
  | "reclaim-expired"
  | "merge-patches"
  | "sync-snapshot";

export interface CutLockDoEnvelopeBase<TKind extends CutLockDoMessageKind, TPayload> {
  readonly protocol: typeof REALTIME_CUTLOCK_PROTOCOL_VERSION;
  readonly host: typeof REALTIME_CUTLOCK_HOST;
  readonly workId: string;
  readonly roomId: string;
  readonly roomKey: string;
  readonly episodeId: string;
  readonly senderId: string;
  readonly seq: number;
  readonly sentAtMs: number;
  readonly kind: TKind;
  readonly payload: TPayload;
}

export type CutLockDoEnvelope =
  | CutLockDoEnvelopeBase<"acquire-lease", AcquireCutStageLeaseRequest>
  | CutLockDoEnvelopeBase<"renew-lease", RenewCutStageLeaseRequest>
  | CutLockDoEnvelopeBase<"release-lease", ReleaseCutStageLeaseRequest>
  | CutLockDoEnvelopeBase<"reclaim-expired", { readonly nowMs: number }>
  | CutLockDoEnvelopeBase<"merge-patches", { readonly nowMs: number; readonly patches: readonly CutStagePatch[] }>
  | CutLockDoEnvelopeBase<"sync-snapshot", { readonly nowMs: number }>;

export interface CutLockDoRoomState {
  readonly workId: string;
  readonly roomId: string;
  readonly roomKey: string;
  readonly endpointUrl: string;
  readonly episodeTitleKo: string;
  readonly totalWindowHours: number;
  readonly elapsedHours: number;
  readonly deadlineRemainingHours: number;
  readonly workdayHours: number;
  readonly assistants: readonly AssistantCapacityProfile[];
  readonly workItems: readonly EpisodeCutStageWorkItem[];
  readonly leaseState: CutLockLeaseState;
  readonly mergedSlots: Readonly<Record<string, MergedCutStageSlotState>>;
  readonly lastSeqBySender: Readonly<Record<string, number>>;
  readonly lastBroadcastSeq: number;
  readonly stateSha256Hex: string;
}

export interface CreateCutLockDoRoomOptions {
  readonly workId: string;
  readonly roomId: string;
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly totalWindowHours: number;
  readonly elapsedHours: number;
  readonly deadlineRemainingHours: number;
  readonly workdayHours?: number;
  readonly defaultLeaseTtlMs?: number;
  readonly enforceSkillMatch?: boolean;
  readonly assistants: readonly AssistantCapacityProfile[];
  readonly workItems: readonly EpisodeCutStageWorkItem[];
}

export interface ProcessCutLockRoomOptions {
  /** 서버 권위 시각(ms). 클라이언트 payload `nowMs`를 덮어써 시계 조작을 원천 차단한다. */
  readonly serverNowMs?: number;
  /** WebSocket 티켓으로 인증된 발신자 어시스턴트 ID. 불일치 시 `unauthorized-sender`로 거부한다. */
  readonly sessionAssistantId?: string;
}

export type CutLockDoErrorCode =
  | "none"
  | "malformed-json"
  | "frame-too-large"
  | "invalid-protocol"
  | "invalid-envelope"
  | "invalid-payload"
  | "invalid-ttl"
  | "binary-media-forbidden"
  | "room-mismatch"
  | "unauthorized-sender"
  | "replayed-sequence"
  | "lease-rejected"
  | "stale-fencing-token"
  | "patch-rejected";

export type CutLockDoDecodeResult =
  | { readonly ok: true; readonly envelope: CutLockDoEnvelope }
  | {
      readonly ok: false;
      readonly errorCode:
        | "malformed-json"
        | "frame-too-large"
        | "invalid-protocol"
        | "invalid-envelope"
        | "invalid-payload"
        | "invalid-ttl"
        | "binary-media-forbidden";
      readonly reasonKo: string;
    };

/** 공개 룸 브로드캐스트 봉투(타 참가자에게 `fencingToken`을 절대 노출하지 않는다). */
export interface CutLockDoBroadcastEnvelope {
  readonly protocol: typeof REALTIME_CUTLOCK_PROTOCOL_VERSION;
  readonly host: typeof REALTIME_CUTLOCK_HOST;
  readonly roomKey: string;
  readonly episodeId: string;
  readonly broadcastSeq: number;
  readonly sourceKind: CutLockDoMessageKind;
  readonly emittedAtMs: number;
  readonly activeLeaseCount: number;
  readonly activeLeases: readonly {
    readonly cutId: string;
    readonly stage: StudioProductionStage;
    readonly holderId: string;
    readonly expiresAtMs: number;
  }[];
  readonly mergedSlotCount: number;
  readonly mergeStateSha256Hex: string | null;
  readonly roomStateSha256Hex: string;
  readonly burndownSummary: {
    readonly completionRatio: number;
    readonly remainingEffortHours: number;
    readonly projectedFinishHours: number;
    readonly riskTier: EpisodeBurndownReport["riskTier"];
    readonly bottleneckStages: readonly StudioProductionStage[];
  };
}

export interface CutLockDoProcessResult {
  readonly ok: boolean;
  readonly errorCode: CutLockDoErrorCode;
  readonly reasonKo: string;
  readonly authoritativeNowMs: number;
  readonly holderFencingToken: number | null;
  readonly roomState: CutLockDoRoomState;
  readonly broadcastEnvelope: CutLockDoBroadcastEnvelope | null;
  readonly burndownReport: EpisodeBurndownReport;
  readonly acquireResult?: AcquireCutStageLeaseResult;
  readonly renewResult?: RenewCutStageLeaseResult;
  readonly releaseResult?: ReleaseCutStageLeaseResult;
  readonly reclaimResult?: ReclaimExpiredLeasesResult;
  readonly mergeResult?: CutStagePatchMergeResult;
}
