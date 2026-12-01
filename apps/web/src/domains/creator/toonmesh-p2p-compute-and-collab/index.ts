/**
 * ToonMesh 제로-리크(Zero-Leak) P2P 연산 품앗이 · 카나리 검증 크레딧 원장 ·
 * Cloudflare Durable Objects(`realtime.toonstudio.cloud`) 컷-락 브리지 공개 배럴.
 */

export {
  MAX_CUTLOCK_LEASE_TTL_MS,
  PUBLIC_P2P_ALLOWED_WORKLOAD_CLASSIFICATIONS,
  REALTIME_CUTLOCK_HOST,
  REALTIME_CUTLOCK_MAX_FRAME_BYTES,
  REALTIME_CUTLOCK_PROTOCOL_VERSION,
  REALTIME_CUTLOCK_SUBPROTOCOL,
  STUDIO_CREDIT_REDEMPTION_CATEGORIES,
  TOONMESH_COMPUTE_TIERS,
  TOONMESH_WORKLOAD_CLASSIFICATIONS,
} from "./toonmesh-types";

export type {
  CreateCutLockDoRoomOptions,
  CutLockDoBroadcastEnvelope,
  CutLockDoDecodeResult,
  CutLockDoEnvelope,
  CutLockDoEnvelopeBase,
  CutLockDoErrorCode,
  CutLockDoMessageKind,
  CutLockDoProcessResult,
  CutLockDoRoomState,
  PartitionWorkloadOptions,
  PeerReputationRecord,
  PeerSpotCheckConsensusItem,
  PeerTileBatchSubmission,
  PeerTileResultItem,
  ProcessCutLockRoomOptions,
  RedeemStudioCreditReason,
  RedeemStudioCreditRequest,
  RedeemStudioCreditResult,
  StudioCreditGiftCatalogItem,
  StudioCreditLedgerEntry,
  StudioCreditLedgerEntryKind,
  StudioCreditLedgerState,
  StudioCreditRedemptionCategory,
  TileSubmissionRejectionReason,
  ToonMeshCanaryAnswerRecord,
  ToonMeshComputeTier,
  ToonMeshExecutionTarget,
  ToonMeshRoutingDecision,
  ToonMeshSecurityPolicyCode,
  ToonMeshTilePacket,
  ToonMeshTilePartitionResult,
  ToonMeshWorkloadClassification,
  ToonMeshWorkloadRequest,
  VerifyAndSettleSubmissionResult,
  VerifyTileSubmissionOptions,
  WorkerDeviceKind,
  WorkerDeviceTelemetry,
  WorkerEligibilityBlockReason,
  WorkerEligibilityResult,
  WorkerThermalState,
} from "./toonmesh-types";

export {
  classifyAndGuardWorkloadForToonMesh,
  computeReferenceTileOutputDigestHex,
  evaluateWorkerNodeEligibility,
  partitionWorkloadIntoAnonymousTiles,
} from "./toonmesh-zero-leak-router";

export {
  CREDITS_PER_VERIFIED_CANARY_TILE,
  CREDITS_PER_VERIFIED_REAL_TILE,
  DEFAULT_PEER_INITIAL_REPUTATION,
  PEER_QUARANTINE_THRESHOLD,
  STUDIO_CREDIT_GIFT_CATALOG,
  canonicalizeToonMeshJson,
  createStudioCreditLedgerState,
  redeemStudioComputeCredits,
  sha256ToonMeshHex,
  verifyCreditLedgerHashChain,
  verifyP2pTileSubmissionAndSettleCredits,
} from "./toonmesh-canary-and-credit-ledger";

export {
  buildRealtimeCutLockWebSocketUrl,
  createCutLockDoRoomState,
  createSampleCutLockDoRoomState,
  decodeCutLockDoEnvelope,
  encodeCutLockDoEnvelope,
  makeCutLockDoRoomKey,
  processCutLockRoomEnvelope,
} from "./realtime-cutlock-do-bridge";

export {
  StudioToonMeshAndCutLockPanel,
  type StudioToonMeshAndCutLockPanelProps,
} from "./StudioToonMeshAndCutLockPanel";
