/**
 * ToonStudio 바이너리 창작 파일 체크아웃 잠금 · 덮어쓰기 Fail-Closed 차단 · 자동 안전 스냅샷 롤백 및
 * 캔버스 레드라인 드로잉 피드백 → 비파괴 부분 수정 패치 제안 루프 엔진.
 */

import { sha256HexPortable } from "../studio-sha256";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type CheckoutAssetKind = "cut-document" | "raster-layer" | "scene-3d" | "rig-package" | "psd-master";
export type SnapshotOriginKind = "committed" | "conflict-auto-branch" | "rollback-restore";
export type LockFailureReasonCode =
  | "INVALID_INPUT" | "LOCKED_BY_OTHER_USER" | "NO_ACTIVE_LOCK" | "LOCK_EXPIRED"
  | "LOCK_OWNER_MISMATCH" | "INVALID_LOCK_TOKEN" | "REVISION_CONFLICT" | "SNAPSHOT_NOT_FOUND";
export type RedlineIntentCategory =
  | "expression-fix" | "anatomy-pose" | "lighting-mood"
  | "composition-crop" | "dialogue-balloon" | "background-prop";
export type RedlineApprovalStatus = "pending-director-approval" | "approved" | "rejected";
export type RedlineReviewerRole = "director" | "studio-pd" | "lead-artist" | "assistant" | "external-reviewer";

export interface AssetCheckoutLock {
  readonly assetId: string; readonly assetKind: CheckoutAssetKind; readonly assetLabelKo: string;
  readonly lockOwnerId: string; readonly lockOwnerNameKo: string; readonly lockToken: string;
  readonly acquiredAtMs: number; readonly expiresAtMs: number; readonly expectedRevision: number;
}
export interface AssetRevisionSnapshot {
  readonly snapshotId: string; readonly assetId: string; readonly revision: number;
  readonly authorId: string; readonly createdAtMs: number; readonly payloadDigest: string;
  readonly summaryKo: string; readonly payloadData: Readonly<Record<string, unknown>>; readonly origin: SnapshotOriginKind;
}
export interface ProtectedBinaryAssetState {
  readonly assetId: string; readonly assetKind: CheckoutAssetKind; readonly assetLabelKo: string;
  readonly currentRevision: number; readonly currentPayloadDigest: string;
  readonly currentPayload: Readonly<Record<string, unknown>>; readonly activeLock: AssetCheckoutLock | null;
  readonly snapshots: readonly AssetRevisionSnapshot[]; readonly conflictBranches: readonly AssetRevisionSnapshot[];
}
export interface CreateProtectedBinaryAssetInput {
  readonly assetId: string; readonly assetKind: CheckoutAssetKind; readonly assetLabelKo: string;
  readonly initialAuthorId: string; readonly createdAtMs: number; readonly initialSummaryKo: string;
  readonly initialPayload: Readonly<Record<string, unknown>>;
}
export interface AcquireCheckoutLockInput {
  readonly lockOwnerId: string; readonly lockOwnerNameKo: string; readonly expectedRevision: number;
  readonly nowMs: number; readonly ttlMs: number; readonly nonce: string;
}
export interface AcquireCheckoutLockResult {
  readonly ok: boolean; readonly reasonCode?: LockFailureReasonCode; readonly messageKo: string;
  readonly lock: AssetCheckoutLock | null; readonly remainingLockMs?: number; readonly nextState: ProtectedBinaryAssetState;
}
export interface SaveProtectedAssetInput {
  readonly actorId: string; readonly lockToken: string; readonly expectedRevision: number;
  readonly nowMs: number; readonly summaryKo: string; readonly nextPayload: Readonly<Record<string, unknown>>;
}
export interface SaveProtectedAssetResult {
  readonly ok: boolean; readonly blocked: boolean; readonly reasonCode?: LockFailureReasonCode;
  readonly messageKo: string; readonly committedSnapshot: AssetRevisionSnapshot | null;
  readonly preservedConflictSnapshot: AssetRevisionSnapshot | null; readonly nextState: ProtectedBinaryAssetState;
}
export interface ReleaseCheckoutLockInput { readonly actorId: string; readonly lockToken: string; readonly nowMs: number; }
export interface ReleaseCheckoutLockResult {
  readonly ok: boolean; readonly reasonCode?: LockFailureReasonCode; readonly messageKo: string;
  readonly nextState: ProtectedBinaryAssetState;
}
export interface RollbackAssetSnapshotInput {
  readonly actorId: string; readonly lockToken: string; readonly snapshotId: string;
  readonly nowMs: number; readonly allowConflictBranchRestore?: boolean;
}
export interface RollbackAssetSnapshotResult {
  readonly ok: boolean; readonly reasonCode?: LockFailureReasonCode; readonly messageKo: string;
  readonly restoredSnapshot: AssetRevisionSnapshot | null; readonly nextState: ProtectedBinaryAssetState;
}
export interface NormalizedPolygonPoint { readonly x: number; readonly y: number; }
export interface RedlineBoundingBox {
  readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number;
  readonly areaRatio: number; readonly centroidX: number; readonly centroidY: number;
}
export interface RedlineNonDestructiveOp {
  readonly opId: string; readonly targetLayer: string; readonly instructionKo: string; readonly strengthPct: number;
}
export interface RedlineApprovalDecision {
  readonly directorId: string; readonly directorRole: "director" | "studio-pd";
  readonly decidedAtMs: number; readonly noteKo: string; readonly decisionDigest: string;
}
export interface RedlinePatchProposal {
  readonly proposalId: string; readonly annotationId: string; readonly cutId: string;
  readonly sourceCutRevision: number; readonly sourceCutDigest: string;
  readonly reviewerId: string; readonly reviewerNameKo: string; readonly createdAtMs: number;
  readonly commentKo: string; readonly polygon: readonly NormalizedPolygonPoint[]; readonly boundingBox: RedlineBoundingBox;
  readonly intentCategory: RedlineIntentCategory; readonly intentLabelKo: string; readonly actionBriefKo: string;
  readonly preserveOutsideMask: true; readonly nonDestructiveOps: readonly RedlineNonDestructiveOp[];
  readonly status: RedlineApprovalStatus; readonly proposalDigest: string; readonly decision: RedlineApprovalDecision | null;
}
export interface CutRedlineWorkspace {
  readonly cutId: string; readonly cutRevision: number; readonly cutPayloadDigest: string;
  readonly cutPayload: Readonly<Record<string, unknown>>; readonly proposals: readonly RedlinePatchProposal[];
  readonly appliedProposalIds: readonly string[];
}
export interface RedlineAnnotationInput {
  readonly annotationId: string; readonly cutId: string; readonly reviewerId: string;
  readonly reviewerNameKo: string; readonly createdAtMs: number;
  readonly polygon: readonly NormalizedPolygonPoint[]; readonly commentKo: string; readonly targetLayerHint?: string;
}
export interface CreateRedlineProposalResult {
  readonly ok: boolean; readonly errorCode?: "INVALID_INPUT" | "CUT_MISMATCH" | "INVALID_POLYGON";
  readonly messageKo: string; readonly proposal: RedlinePatchProposal | null; readonly nextWorkspace: CutRedlineWorkspace;
}
export interface ReviewRedlineProposalInput {
  readonly proposalId: string; readonly expectedProposalDigest: string;
  readonly actorId: string; readonly actorRole: RedlineReviewerRole;
  readonly decision: "approve" | "reject"; readonly expectedCutRevision: number;
  readonly decidedAtMs: number; readonly noteKo: string;
}
export interface ReviewRedlineProposalResult {
  readonly ok: boolean;
  readonly errorCode?:
    | "INVALID_INPUT" | "UNAUTHORIZED_APPROVER" | "SELF_APPROVAL_FORBIDDEN"
    | "PROPOSAL_NOT_FOUND" | "ALREADY_DECIDED" | "PROPOSAL_DIGEST_MISMATCH" | "STALE_CUT_REVISION";
  readonly messageKo: string; readonly updatedProposal: RedlinePatchProposal | null; readonly nextWorkspace: CutRedlineWorkspace;
}

const TEXT_ENCODER = new TextEncoder();
const MIN_LOCK_TTL_MS = 1_000;
const MAX_LOCK_TTL_MS = 86_400_000;
const MIN_POLYGON_AREA = 0.0001;
const MAX_POLYGON_VERTICES = 256;
const VERTEX_EPSILON = 1e-6;
const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = Object.freeze(new Set(["__proto__", "constructor", "prototype"]));
const ASSET_KIND_SET: ReadonlySet<string> = Object.freeze(
  new Set<CheckoutAssetKind>(["cut-document", "raster-layer", "scene-3d", "rig-package", "psd-master"]),
);

const INTENT_RULES = Object.freeze([
  { category: "expression-fix" as const, labelKo: "표정·감정 보정", defaultLayer: "character-face-line", keywords: ["표정", "눈빛", "입꼬리", "눈썹", "시선", "울먹", "미소", "감정", "얼굴"], opSummaryKo: "마스크 영역 내부의 눈썹·눈빛·입매 선화만 비파괴 보정 레이어로 조정" },
  { category: "anatomy-pose" as const, labelKo: "인체 비율·포즈 보정", defaultLayer: "character-body-line", keywords: ["손", "손가락", "어깨", "팔", "다리", "비율", "자세", "포즈", "목", "관절"], opSummaryKo: "지정 부위 실루엣과 관절 기울기만 부분 워프·리드로잉 시안으로 제안" },
  { category: "lighting-mood" as const, labelKo: "조명·역광·명암 보정", defaultLayer: "lighting-overlay", keywords: ["역광", "조명", "그림자", "명암", "색감", "하이라이트", "빛", "어둡", "밝"], opSummaryKo: "광원 방향과 명암 경계를 비파괴 곱하기·스크린 보정 레이어로 구성" },
  { category: "composition-crop" as const, labelKo: "구도·카메라·여백 보정", defaultLayer: "cut-camera-guide", keywords: ["구도", "크롭", "화각", "카메라", "여백", "배치", "시점", "원근"], opSummaryKo: "프레임 중심점과 시선 유도선만 비파괴 구도 가이드 시안으로 제안" },
  { category: "dialogue-balloon" as const, labelKo: "말풍선·대사 배치 보정", defaultLayer: "lettering-balloons", keywords: ["말풍선", "대사", "식자", "꼬리", "글자", "줄바꿈", "효과음"], opSummaryKo: "말풍선 위치와 꼬리 방향만 텍스트 레이어 사본으로 재배치" },
]);

function normalizeId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 160) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return trimmed;
}

const isValidEpochMs = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const isValidRevision = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
const isValidTtlMs = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= MIN_LOCK_TTL_MS && v <= MAX_LOCK_TTL_MS;
function isPlainRecord(v: unknown): v is Readonly<Record<string, unknown>> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** 키 정렬·비유한수 거부·프로토타입 오염 키 차단을 보장하는 결정론적 직렬화 유틸리티. */
export function canonicalSerialize(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError("비유한 숫자는 스냅샷 직렬화에 포함할 수 없다.");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalSerialize(item)).join(",")}]`;
  if (typeof value === "object") {
    if (!isPlainRecord(value)) throw new TypeError("일반 객체만 직렬화할 수 있습니다.");
    const rec = value as Record<string, unknown>;
    const ownKeys = Object.keys(rec).filter((k) => Object.hasOwn(rec, k)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs: string[] = [];
    for (const k of ownKeys) {
      if (FORBIDDEN_PROTO_KEYS.has(k)) throw new Error(`프로토타입 오염 위험 키(${k})는 허용되지 않습니다.`);
      if (rec[k] !== undefined) pairs.push(`${JSON.stringify(k)}:${canonicalSerialize(rec[k])}`);
    }
    return `{${pairs.join(",")}}`;
  }
  return "null";
}

function sanitizeAndFreezeValue(value: unknown): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError("비유한 숫자는 스냅샷 페이로드에 포함할 수 없다.");
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) return Object.freeze(value.map((item) => sanitizeAndFreezeValue(item)));
  if (typeof value === "object") {
    if (!isPlainRecord(value)) throw new TypeError("일반 객체만 페이로드에 포함할 수 있습니다.");
    const rec = value as Record<string, unknown>;
    const clean = Object.create(null) as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      if (!Object.hasOwn(rec, k)) continue;
      if (FORBIDDEN_PROTO_KEYS.has(k)) throw new Error(`프로토타입 오염 위험 키(${k})는 허용되지 않습니다.`);
      if (rec[k] !== undefined) clean[k] = sanitizeAndFreezeValue(rec[k]);
    }
    return Object.freeze(clean);
  }
  return null;
}

const cloneFrozenPayload = (payload: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
  sanitizeAndFreezeValue(payload) as Readonly<Record<string, unknown>>;

function buildSnapshot(
  snapshotId: string, assetId: string, revision: number, authorId: string, createdAtMs: number,
  payloadDigest: string, summaryKo: string, payloadData: Readonly<Record<string, unknown>>, origin: SnapshotOriginKind,
): AssetRevisionSnapshot {
  return Object.freeze({ snapshotId, assetId, revision, authorId, createdAtMs, payloadDigest, summaryKo, payloadData, origin });
}

/** 상수 시간 문자열 비교로 잠금 토큰·다이제스트 타이밍 누출을 차단한다. */
export function constantTimeEqualToken(left: string, right: string): boolean {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (i < left.length ? left.charCodeAt(i) : 0) ^ (i < right.length ? right.charCodeAt(i) : 0);
  }
  return diff === 0;
}

/** 자산 ID와 정규화 페이로드의 구조화 JSON 배열 기반 SHA-256 다이제스트를 산출한다(구분자 주입 차단). */
export function computeAssetPayloadDigest(assetId: string, payload: Readonly<Record<string, unknown>>): string {
  const cleanId = normalizeId(assetId);
  if (!cleanId) throw new Error("유효한 자산 ID가 필요합니다.");
  const structured = JSON.stringify(["toonstudio-asset-payload", cleanId, canonicalSerialize(payload)]);
  return `sha256:${sha256HexPortable(TEXT_ENCODER.encode(structured))}`;
}

function deriveLockToken(assetId: string, lockOwnerId: string, rev: number, acquiredAtMs: number, nonce: string): string {
  const structured = JSON.stringify(["toonstudio-checkout-lock", assetId, lockOwnerId, rev, acquiredAtMs, nonce]);
  return `chk_${sha256HexPortable(TEXT_ENCODER.encode(structured)).slice(0, 32)}`;
}

/** 보호 대상 바이너리 창작 파일 초기 상태와 기준 스냅샷을 생성한다. */
export function createProtectedBinaryAsset(input: CreateProtectedBinaryAssetInput): ProtectedBinaryAssetState {
  const assetId = normalizeId(input.assetId);
  const assetLabelKo = normalizeId(input.assetLabelKo);
  const initialAuthorId = normalizeId(input.initialAuthorId);
  const initialSummaryKo = normalizeId(input.initialSummaryKo);
  if (!assetId || !assetLabelKo || !initialAuthorId || !initialSummaryKo || !ASSET_KIND_SET.has(input.assetKind) || !isValidEpochMs(input.createdAtMs) || !isPlainRecord(input.initialPayload)) {
    throw new Error("유효하지 않은 보호 자산 초기화 입력입니다.");
  }
  const frozenPayload = cloneFrozenPayload(input.initialPayload);
  const payloadDigest = computeAssetPayloadDigest(assetId, frozenPayload);
  const snap = buildSnapshot(`snap-${assetId}-r1-${input.createdAtMs}`, assetId, 1, initialAuthorId, input.createdAtMs, payloadDigest, initialSummaryKo, frozenPayload, "committed");
  return Object.freeze({
    assetId, assetKind: input.assetKind, assetLabelKo, currentRevision: 1,
    currentPayloadDigest: payloadDigest, currentPayload: frozenPayload, activeLock: null,
    snapshots: Object.freeze([snap]), conflictBranches: Object.freeze([]),
  });
}

/** 컷·레이어·3D 씬 단위 배타적 체크아웃 잠금을 획득하거나 동일 소유자의 잠금을 갱신한다. */
export function acquireAssetCheckoutLock(state: ProtectedBinaryAssetState, input: AcquireCheckoutLockInput): AcquireCheckoutLockResult {
  const lockOwnerId = normalizeId(input.lockOwnerId);
  const lockOwnerNameKo = normalizeId(input.lockOwnerNameKo);
  const nonce = normalizeId(input.nonce);
  if (!lockOwnerId || !lockOwnerNameKo || !nonce || !isValidRevision(input.expectedRevision) || !isValidEpochMs(input.nowMs) || !isValidTtlMs(input.ttlMs)) {
    return { ok: false, reasonCode: "INVALID_INPUT", messageKo: "잠금 소유자 ID, 만료 시간, 기준 리비전 형식이 올바르지 않습니다.", lock: null, nextState: state };
  }
  if (input.expectedRevision !== state.currentRevision) {
    return { ok: false, reasonCode: "REVISION_CONFLICT", messageKo: `최신 리비전(r${state.currentRevision})과 요청 리비전(r${input.expectedRevision})이 일치하지 않습니다.`, lock: null, nextState: state };
  }
  const existing = state.activeLock;
  if (existing !== null && existing.expiresAtMs > input.nowMs && existing.lockOwnerId !== lockOwnerId) {
    return {
      ok: false, reasonCode: "LOCKED_BY_OTHER_USER",
      messageKo: `${existing.lockOwnerNameKo}(${existing.lockOwnerId}) 작업자가 체크아웃 잠금을 보유 중입니다.`,
      lock: null, remainingLockMs: existing.expiresAtMs - input.nowMs, nextState: state,
    };
  }
  const nextLock: AssetCheckoutLock = Object.freeze({
    assetId: state.assetId, assetKind: state.assetKind, assetLabelKo: state.assetLabelKo,
    lockOwnerId, lockOwnerNameKo,
    lockToken: deriveLockToken(state.assetId, lockOwnerId, state.currentRevision, input.nowMs, nonce),
    acquiredAtMs: input.nowMs, expiresAtMs: input.nowMs + input.ttlMs, expectedRevision: state.currentRevision,
  });
  return {
    ok: true, messageKo: `${lockOwnerNameKo} 작업자에게 r${state.currentRevision} 배타적 체크아웃 잠금을 발급했습니다.`,
    lock: nextLock, remainingLockMs: input.ttlMs, nextState: Object.freeze({ ...state, activeLock: nextLock }),
  };
}

/**
 * 보호 자산 저장을 검증한다.
 * 빈/유효하지 않은 잠금 토큰은 페이로드 직렬화·해싱 전 즉시 단락 거부하며,
 * 동시 작업 충돌(잠금 미보유·만료·타 작업자·리비전 불일치) 시 원본 덮어쓰기를 차단하고 안전 스냅샷 분기에 보존한다.
 */
export function saveProtectedBinaryAsset(state: ProtectedBinaryAssetState, input: SaveProtectedAssetInput): SaveProtectedAssetResult {
  const actorId = normalizeId(input.actorId);
  const summaryKo = normalizeId(input.summaryKo);
  if (!actorId || !summaryKo || !isValidEpochMs(input.nowMs) || !isValidRevision(input.expectedRevision) || !isPlainRecord(input.nextPayload)) {
    return { ok: false, blocked: true, reasonCode: "INVALID_INPUT", messageKo: "저장 요청의 작업자 ID, 시각, 리비전 또는 페이로드가 유효하지 않습니다.", committedSnapshot: null, preservedConflictSnapshot: null, nextState: state };
  }
  const lockToken = normalizeId(input.lockToken);
  if (!lockToken) {
    return { ok: false, blocked: true, reasonCode: "INVALID_LOCK_TOKEN", messageKo: "체크아웃 잠금 토큰이 비어 있거나 형식이 올바르지 않아 저장을 즉시 차단했습니다.", committedSnapshot: null, preservedConflictSnapshot: null, nextState: state };
  }

  const activeLock = state.activeLock;
  let conflictCode: LockFailureReasonCode | null = null;
  let conflictMessageKo = "";
  if (activeLock === null) {
    conflictCode = "NO_ACTIVE_LOCK";
    conflictMessageKo = "체크아웃 잠금 없이 덮어쓰기를 차단했습니다. 작업본은 안전 스냅샷 분기에 보존했습니다.";
  } else if (activeLock.expiresAtMs <= input.nowMs) {
    conflictCode = "LOCK_EXPIRED";
    conflictMessageKo = "체크아웃 잠금이 만료되어 원본 덮어쓰기를 차단하고 작업본을 안전 스냅샷으로 분기했습니다.";
  } else if (activeLock.lockOwnerId !== actorId) {
    conflictCode = "LOCK_OWNER_MISMATCH";
    conflictMessageKo = `${activeLock.lockOwnerNameKo} 작업자의 잠금과 충돌해 덮어쓰기를 차단하고 작업본을 안전 스냅샷으로 분기했습니다.`;
  } else if (!constantTimeEqualToken(activeLock.lockToken, lockToken)) {
    return { ok: false, blocked: true, reasonCode: "INVALID_LOCK_TOKEN", messageKo: "체크아웃 잠금 토큰 검증에 실패해 저장을 즉시 차단했습니다.", committedSnapshot: null, preservedConflictSnapshot: null, nextState: state };
  } else if (input.expectedRevision !== state.currentRevision || activeLock.expectedRevision !== state.currentRevision) {
    conflictCode = "REVISION_CONFLICT";
    conflictMessageKo = `리비전 충돌(기준 r${state.currentRevision} / 요청 r${input.expectedRevision})로 덮어쓰기를 차단하고 안전 스냅샷으로 분기했습니다.`;
  }

  let frozenNextPayload: Readonly<Record<string, unknown>>;
  let candidateDigest: string;
  try {
    frozenNextPayload = cloneFrozenPayload(input.nextPayload);
    candidateDigest = computeAssetPayloadDigest(state.assetId, frozenNextPayload);
  } catch {
    return { ok: false, blocked: true, reasonCode: "INVALID_INPUT", messageKo: "허용되지 않는 키 또는 비유한 숫자가 포함된 페이로드는 저장할 수 없습니다.", committedSnapshot: null, preservedConflictSnapshot: null, nextState: state };
  }

  if (conflictCode !== null) {
    const branchSnap = buildSnapshot(
      `branch-${state.assetId}-${state.conflictBranches.length + 1}-${input.nowMs}`,
      state.assetId, state.currentRevision, actorId, input.nowMs, candidateDigest,
      `[충돌 분기 보존] ${summaryKo}`, frozenNextPayload, "conflict-auto-branch",
    );
    return {
      ok: false, blocked: true, reasonCode: conflictCode, messageKo: conflictMessageKo,
      committedSnapshot: null, preservedConflictSnapshot: branchSnap,
      nextState: Object.freeze({ ...state, conflictBranches: Object.freeze([...state.conflictBranches, branchSnap]) }),
    };
  }

  const nextRevision = state.currentRevision + 1;
  const committedSnap = buildSnapshot(
    `snap-${state.assetId}-r${nextRevision}-${input.nowMs}`,
    state.assetId, nextRevision, actorId, input.nowMs, candidateDigest, summaryKo, frozenNextPayload, "committed",
  );
  return {
    ok: true, blocked: false, messageKo: `r${nextRevision} 리비전으로 안전하게 저장하고 스냅샷을 기록했습니다.`,
    committedSnapshot: committedSnap, preservedConflictSnapshot: null,
    nextState: Object.freeze({
      ...state, currentRevision: nextRevision, currentPayloadDigest: candidateDigest, currentPayload: frozenNextPayload,
      activeLock: activeLock ? Object.freeze({ ...activeLock, expectedRevision: nextRevision }) : null,
      snapshots: Object.freeze([...state.snapshots, committedSnap]),
    }),
  };
}

/** 활성 체크아웃 잠금을 해제한다(토큰 상수 시간 검증 또는 만료된 잠금 정리). */
export function releaseAssetCheckoutLock(state: ProtectedBinaryAssetState, input: ReleaseCheckoutLockInput): ReleaseCheckoutLockResult {
  const actorId = normalizeId(input.actorId);
  const lockToken = normalizeId(input.lockToken);
  if (!actorId || !isValidEpochMs(input.nowMs)) {
    return { ok: false, reasonCode: "INVALID_INPUT", messageKo: "잠금 해제 요청 형식이 올바르지 않습니다.", nextState: state };
  }
  const activeLock = state.activeLock;
  if (activeLock === null) return { ok: true, messageKo: "활성 체크아웃 잠금이 이미 해제되어 있습니다.", nextState: state };
  const expired = activeLock.expiresAtMs <= input.nowMs;
  if (!expired) {
    if (activeLock.lockOwnerId !== actorId) {
      return { ok: false, reasonCode: "LOCK_OWNER_MISMATCH", messageKo: "다른 작업자의 유효한 체크아웃 잠금은 해제할 수 없습니다.", nextState: state };
    }
    if (!lockToken || !constantTimeEqualToken(activeLock.lockToken, lockToken)) {
      return { ok: false, reasonCode: "INVALID_LOCK_TOKEN", messageKo: "잠금 토큰이 일치하지 않아 해제할 수 없습니다.", nextState: state };
    }
  }
  return {
    ok: true,
    messageKo: expired ? "만료된 체크아웃 잠금을 정리했습니다." : `${activeLock.lockOwnerNameKo} 작업자의 체크아웃 잠금을 해제했습니다.`,
    nextState: Object.freeze({ ...state, activeLock: null }),
  };
}

/** 지정 스냅샷 또는 충돌 분기 스냅샷으로 1클릭 비파괴 롤백을 수행한다. */
export function rollbackAssetToSnapshot(state: ProtectedBinaryAssetState, input: RollbackAssetSnapshotInput): RollbackAssetSnapshotResult {
  const actorId = normalizeId(input.actorId);
  const lockToken = normalizeId(input.lockToken);
  const snapshotId = normalizeId(input.snapshotId);
  if (!actorId || !snapshotId || !isValidEpochMs(input.nowMs)) {
    return { ok: false, reasonCode: "INVALID_INPUT", messageKo: "롤백 요청의 작업자 ID, 스냅샷 ID 또는 시각이 유효하지 않습니다.", restoredSnapshot: null, nextState: state };
  }
  const activeLock = state.activeLock;
  if (activeLock !== null && activeLock.expiresAtMs > input.nowMs) {
    if (activeLock.lockOwnerId !== actorId) {
      return { ok: false, reasonCode: "LOCKED_BY_OTHER_USER", messageKo: `${activeLock.lockOwnerNameKo} 작업자가 잠금을 보유 중이어서 롤백을 차단했습니다.`, restoredSnapshot: null, nextState: state };
    }
    if (!lockToken || !constantTimeEqualToken(activeLock.lockToken, lockToken)) {
      return { ok: false, reasonCode: "INVALID_LOCK_TOKEN", messageKo: "유효한 체크아웃 잠금 토큰 없이 롤백할 수 없습니다.", restoredSnapshot: null, nextState: state };
    }
  }
  const pool = input.allowConflictBranchRestore ? [...state.snapshots, ...state.conflictBranches] : state.snapshots;
  const target = pool.find((item) => item.snapshotId === snapshotId);
  if (!target) {
    return { ok: false, reasonCode: "SNAPSHOT_NOT_FOUND", messageKo: `지정한 스냅샷(${snapshotId})을 찾을 수 없습니다.`, restoredSnapshot: null, nextState: state };
  }
  const nextRevision = state.currentRevision + 1;
  const restoredPayload = cloneFrozenPayload(target.payloadData);
  const restoredDigest = computeAssetPayloadDigest(state.assetId, restoredPayload);
  const restoredSnap = buildSnapshot(
    `rollback-${state.assetId}-r${nextRevision}-${input.nowMs}`,
    state.assetId, nextRevision, actorId, input.nowMs, restoredDigest,
    `[1클릭 롤백] ${target.snapshotId} 기준 복원`, restoredPayload, "rollback-restore",
  );
  return {
    ok: true, messageKo: `스냅샷(${target.snapshotId})으로 r${nextRevision} 복원을 완료했습니다.`, restoredSnapshot: restoredSnap,
    nextState: Object.freeze({
      ...state, currentRevision: nextRevision, currentPayloadDigest: restoredDigest, currentPayload: restoredPayload,
      activeLock: activeLock && activeLock.expiresAtMs > input.nowMs ? Object.freeze({ ...activeLock, expectedRevision: nextRevision }) : activeLock,
      snapshots: Object.freeze([...state.snapshots, restoredSnap]),
    }),
  };
}

/** 컷 단위 레드라인 패치 워크스페이스를 초기화한다. */
export function createCutRedlineWorkspace(input: {
  readonly cutId: string; readonly cutRevision?: number; readonly cutPayload: Readonly<Record<string, unknown>>;
}): CutRedlineWorkspace {
  const cutId = normalizeId(input.cutId);
  const revision = input.cutRevision ?? 1;
  if (!cutId || !isValidRevision(revision) || !isPlainRecord(input.cutPayload)) {
    throw new Error("유효하지 않은 레드라인 워크스페이스 입력입니다.");
  }
  const frozenPayload = cloneFrozenPayload(input.cutPayload);
  return Object.freeze({
    cutId, cutRevision: revision, cutPayloadDigest: computeAssetPayloadDigest(cutId, frozenPayload),
    cutPayload: frozenPayload, proposals: Object.freeze([]), appliedProposalIds: Object.freeze([]),
  });
}

function segmentCross(a: NormalizedPolygonPoint, b: NormalizedPolygonPoint, c: NormalizedPolygonPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function pointOnSegment(a: NormalizedPolygonPoint, b: NormalizedPolygonPoint, p: NormalizedPolygonPoint): boolean {
  return (
    Math.abs(segmentCross(a, b, p)) <= 1e-9 &&
    p.x >= Math.min(a.x, b.x) - 1e-9 && p.x <= Math.max(a.x, b.x) + 1e-9 &&
    p.y >= Math.min(a.y, b.y) - 1e-9 && p.y <= Math.max(a.y, b.y) + 1e-9
  );
}

function segmentsIntersect(
  a1: NormalizedPolygonPoint, a2: NormalizedPolygonPoint,
  b1: NormalizedPolygonPoint, b2: NormalizedPolygonPoint,
): boolean {
  const o1 = segmentCross(a1, a2, b1);
  const o2 = segmentCross(a1, a2, b2);
  const o3 = segmentCross(b1, b2, a1);
  const o4 = segmentCross(b1, b2, a2);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  return pointOnSegment(a1, a2, b1) || pointOnSegment(a1, a2, b2) || pointOnSegment(b1, b2, a1) || pointOnSegment(b1, b2, a2);
}

function computeNormalizedPolygonMetrics(polygon: readonly NormalizedPolygonPoint[]): RedlineBoundingBox | null {
  if (!Array.isArray(polygon) || polygon.length < 3 || polygon.length > MAX_POLYGON_VERTICES) return null;
  let minX = 1; let minY = 1; let maxX = 0; let maxY = 0; let sumX = 0; let sumY = 0; let signedDoubleArea = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const pt = polygon[i];
    if (typeof pt?.x !== "number" || typeof pt?.y !== "number" || !Number.isFinite(pt.x) || !Number.isFinite(pt.y) || pt.x < 0 || pt.x > 1 || pt.y < 0 || pt.y > 1) return null;
    const next = polygon[(i + 1) % polygon.length];
    if (typeof next?.x !== "number" || typeof next?.y !== "number" || !Number.isFinite(next.x) || !Number.isFinite(next.y)) return null;
    if (Math.hypot(pt.x - next.x, pt.y - next.y) <= VERTEX_EPSILON) return null;
    minX = Math.min(minX, pt.x); minY = Math.min(minY, pt.y); maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y);
    sumX += pt.x; sumY += pt.y; signedDoubleArea += pt.x * next.y - next.x * pt.y;
  }
  const n = polygon.length;
  for (let i = 0; i < n; i += 1) {
    const a1 = polygon[i];
    const a2 = polygon[(i + 1) % n];
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsIntersect(a1, a2, polygon[j], polygon[(j + 1) % n])) return null;
    }
  }
  const areaRatio = Math.abs(signedDoubleArea) / 2;
  if (!Number.isFinite(areaRatio) || areaRatio < MIN_POLYGON_AREA) return null;
  return Object.freeze({
    minX: Number(minX.toFixed(4)), minY: Number(minY.toFixed(4)), maxX: Number(maxX.toFixed(4)), maxY: Number(maxY.toFixed(4)),
    areaRatio: Number(areaRatio.toFixed(4)), centroidX: Number((sumX / n).toFixed(4)), centroidY: Number((sumY / n).toFixed(4)),
  });
}

/** 캔버스 위 정규화 폴리곤([0..1]) 레드라인 영역과 코멘트를 비파괴 부분 수정 패치 제안으로 변환한다. */
export function createRedlinePatchProposal(workspace: CutRedlineWorkspace, input: RedlineAnnotationInput): CreateRedlineProposalResult {
  const annotationId = normalizeId(input.annotationId);
  const cutId = normalizeId(input.cutId);
  const reviewerId = normalizeId(input.reviewerId);
  const reviewerNameKo = normalizeId(input.reviewerNameKo);
  const commentKo = normalizeId(input.commentKo);
  if (!annotationId || !cutId || !reviewerId || !reviewerNameKo || !commentKo || !isValidEpochMs(input.createdAtMs)) {
    return { ok: false, errorCode: "INVALID_INPUT", messageKo: "레드라인 주석 ID, 작성자, 코멘트 또는 생성 시각이 올바르지 않습니다.", proposal: null, nextWorkspace: workspace };
  }
  if (cutId !== workspace.cutId) {
    return { ok: false, errorCode: "CUT_MISMATCH", messageKo: `워크스페이스 컷(${workspace.cutId})과 레드라인 대상 컷(${cutId})이 다릅니다.`, proposal: null, nextWorkspace: workspace };
  }
  const boundingBox = computeNormalizedPolygonMetrics(input.polygon);
  if (boundingBox === null) {
    return { ok: false, errorCode: "INVALID_POLYGON", messageKo: "레드라인 영역은 자기교차·중복 꼭짓점이 없는 [0..1] 범위의 단순 폴리곤이어야 합니다.", proposal: null, nextWorkspace: workspace };
  }
  const intent = INTENT_RULES.find((rule) => rule.keywords.some((kw) => commentKo.includes(kw))) ?? {
    category: "background-prop" as const, labelKo: "배경·소품 부분 보정", defaultLayer: "background-props",
    opSummaryKo: "지정 마스크 영역의 소품·배경 요소만 비파괴 패치 레이어로 교체",
  };
  const targetLayer = normalizeId(input.targetLayerHint) ?? intent.defaultLayer;
  const areaPct = Math.round(boundingBox.areaRatio * 1000) / 10;
  const frozenPolygon = Object.freeze(input.polygon.map((pt) => Object.freeze({ x: Number(pt.x.toFixed(4)), y: Number(pt.y.toFixed(4)) })));
  const proposalId = `patch-${workspace.cutId}-${workspace.proposals.length + 1}-${annotationId}`;
  const proposalDigest = `sha256:${sha256HexPortable(TEXT_ENCODER.encode(JSON.stringify(["toonstudio-redline-proposal", canonicalSerialize({ proposalId, annotationId, cutId: workspace.cutId, sourceCutRevision: workspace.cutRevision, sourceCutDigest: workspace.cutPayloadDigest, polygon: frozenPolygon, commentKo, intentCategory: intent.category })])))}`;
  const proposal: RedlinePatchProposal = Object.freeze({
    proposalId, annotationId, cutId: workspace.cutId, sourceCutRevision: workspace.cutRevision, sourceCutDigest: workspace.cutPayloadDigest,
    reviewerId, reviewerNameKo, createdAtMs: input.createdAtMs, commentKo, polygon: frozenPolygon, boundingBox,
    intentCategory: intent.category, intentLabelKo: intent.labelKo, actionBriefKo: `${intent.labelKo} 비파괴 시안(면적 ${areaPct}%): ${commentKo}`,
    preserveOutsideMask: true,
    nonDestructiveOps: Object.freeze([
      Object.freeze({ opId: `op-mask-${annotationId}`, targetLayer, instructionKo: `[마스크 ${Math.round(boundingBox.minX * 100)}%~${Math.round(boundingBox.maxX * 100)}%, 면적 ${areaPct}%] ${intent.opSummaryKo}`, strengthPct: 68 }),
      Object.freeze({ opId: `op-brief-${annotationId}`, targetLayer, instructionKo: `리뷰 의도 반영: "${commentKo}" (마스크 바깥 원본 픽셀 100% 보존)`, strengthPct: 100 }),
    ]),
    status: "pending-director-approval", proposalDigest, decision: null,
  });
  return {
    ok: true, messageKo: `비파괴 부분 수정 패치 제안(${proposalId})을 생성했습니다. 감독 승인 전까지 원본 컷은 변경되지 않습니다.`,
    proposal, nextWorkspace: Object.freeze({ ...workspace, proposals: Object.freeze([...workspace.proposals, proposal]) }),
  };
}

/** 감독·총괄 PD의 명시 승인·반려로 레드라인 수정 패치를 확정한다(자가 승인·리플레이·비인가 Fail-Closed). */
export function reviewRedlinePatchProposal(workspace: CutRedlineWorkspace, input: ReviewRedlineProposalInput): ReviewRedlineProposalResult {
  const proposalId = normalizeId(input.proposalId);
  const expectedProposalDigest = normalizeId(input.expectedProposalDigest);
  const actorId = normalizeId(input.actorId);
  const noteKo = normalizeId(input.noteKo);
  if (!proposalId || !expectedProposalDigest || !actorId || !noteKo || !isValidRevision(input.expectedCutRevision) || !isValidEpochMs(input.decidedAtMs) || (input.decision !== "approve" && input.decision !== "reject")) {
    return { ok: false, errorCode: "INVALID_INPUT", messageKo: "승인·반려 요청의 항목(제안 다이제스트 포함)이 올바르지 않습니다.", updatedProposal: null, nextWorkspace: workspace };
  }
  if (input.actorRole !== "director" && input.actorRole !== "studio-pd") {
    return { ok: false, errorCode: "UNAUTHORIZED_APPROVER", messageKo: "감독 또는 총괄 PD 권한만 레드라인 패치를 원본 컷에 승인 반영할 수 있습니다.", updatedProposal: null, nextWorkspace: workspace };
  }
  const targetIndex = workspace.proposals.findIndex((item) => item.proposalId === proposalId);
  if (targetIndex === -1) {
    return { ok: false, errorCode: "PROPOSAL_NOT_FOUND", messageKo: `수정 패치 제안(${proposalId})을 찾을 수 없습니다.`, updatedProposal: null, nextWorkspace: workspace };
  }
  const target = workspace.proposals[targetIndex];
  if (actorId === target.reviewerId) {
    return { ok: false, errorCode: "SELF_APPROVAL_FORBIDDEN", messageKo: "레드라인 제안 작성자는 본인 제안을 자가 승인·확정할 수 없습니다.", updatedProposal: target, nextWorkspace: workspace };
  }
  if (target.status !== "pending-director-approval") {
    return { ok: false, errorCode: "ALREADY_DECIDED", messageKo: "이미 승인 또는 반려 처리가 끝난 레드라인 제안입니다.", updatedProposal: target, nextWorkspace: workspace };
  }
  if (!constantTimeEqualToken(target.proposalDigest, expectedProposalDigest)) {
    return { ok: false, errorCode: "PROPOSAL_DIGEST_MISMATCH", messageKo: "제출된 제안 다이제스트가 일치하지 않아 승인 리플레이를 차단했습니다.", updatedProposal: target, nextWorkspace: workspace };
  }
  if (input.expectedCutRevision !== workspace.cutRevision || target.sourceCutDigest !== workspace.cutPayloadDigest) {
    return { ok: false, errorCode: "STALE_CUT_REVISION", messageKo: `원본 컷 리비전이 변경되어(현재 r${workspace.cutRevision}) 기존 제안을 적용할 수 없습니다.`, updatedProposal: target, nextWorkspace: workspace };
  }
  const decisionDigest = `sha256:${sha256HexPortable(TEXT_ENCODER.encode(JSON.stringify(["toonstudio-redline-decision", canonicalSerialize({ proposalId: target.proposalId, proposalDigest: target.proposalDigest, actorId, actorRole: input.actorRole, decision: input.decision, decidedAtMs: input.decidedAtMs, noteKo })])))}`;
  const updatedProposal: RedlinePatchProposal = Object.freeze({
    ...target, status: input.decision === "approve" ? "approved" : "rejected",
    decision: Object.freeze({ directorId: actorId, directorRole: input.actorRole, decidedAtMs: input.decidedAtMs, noteKo, decisionDigest }),
  });
  const updatedProposals = Object.freeze(workspace.proposals.map((item, idx) => (idx === targetIndex ? updatedProposal : item)));
  if (input.decision === "reject") {
    return { ok: true, messageKo: resolveJosa(`레드라인 제안(${proposalId})을 반려했습니다. 원본 컷 r${workspace.cutRevision}은(는) 그대로 유지됩니다.`), updatedProposal, nextWorkspace: Object.freeze({ ...workspace, proposals: updatedProposals }) };
  }
  const existingApplied = Array.isArray(workspace.cutPayload.appliedRedlinePatches) ? workspace.cutPayload.appliedRedlinePatches : [];
  const nextCutPayload = cloneFrozenPayload({
    ...workspace.cutPayload,
    appliedRedlinePatches: [...existingApplied, { proposalId: updatedProposal.proposalId, intentCategory: updatedProposal.intentCategory, boundingBox: updatedProposal.boundingBox, approvedBy: actorId, decidedAtMs: input.decidedAtMs }],
  });
  const nextCutRevision = workspace.cutRevision + 1;
  return {
    ok: true, messageKo: `감독 승인으로 레드라인 패치(${proposalId})를 원본 컷 r${nextCutRevision}에 반영했습니다.`, updatedProposal,
    nextWorkspace: Object.freeze({
      ...workspace, cutRevision: nextCutRevision, cutPayloadDigest: computeAssetPayloadDigest(workspace.cutId, nextCutPayload),
      cutPayload: nextCutPayload, proposals: updatedProposals, appliedProposalIds: Object.freeze([...workspace.appliedProposalIds, updatedProposal.proposalId]),
    }),
  };
}
