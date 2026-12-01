/**
 * 무설치 만료형 PD 핀 리뷰 링크(HMAC-SHA-256) · 공정 전후 스플릿 비교 ·
 * 인간 총감독 승인 게이트(Director Approval Gate) 엔진.
 */

import {
  canonicalSerialize,
  constantTimeEqualHex,
  decodeBase64UrlUtf8,
  encodeBase64UrlUtf8,
  hmacSha256Hex,
  sha256Hex,
} from "./deterministic-crypto";
import type { ProductionStageId } from "./hash-dag-layer-timeline-and-otio";

export type ReviewLinkScope = "view-only" | "pin-comment" | "director-approve";
export type ReviewLinkErrorCode =
  | "MALFORMED_TOKEN"
  | "TOKEN_TAMPERED"
  | "TOKEN_EXPIRED"
  | "TOKEN_NOT_YET_VALID"
  | "TOKEN_REVOKED"
  | "INSUFFICIENT_SCOPE"
  | "CUT_NOT_AUTHORIZED"
  | "WEAK_SECRET";

const SCOPE_RANK: Readonly<Record<ReviewLinkScope, number>> = { "view-only": 1, "pin-comment": 2, "director-approve": 3 };
const VALID_SCOPES: ReadonlySet<string> = new Set(Object.keys(SCOPE_RANK));
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const MIN_SECRET_LENGTH = 16;
const MAX_TTL_MINUTES = 7 * 24 * 60;

export interface IssueReviewLinkInput {
  readonly episodeId: string;
  readonly cutIds: readonly string[];
  readonly viewerId: string;
  readonly viewerDisplayName: string;
  readonly scope: ReviewLinkScope;
  readonly issuedAtMs: number;
  readonly ttlMinutes: number;
  readonly signingSecret: string;
  readonly noTrainWatermark?: boolean;
}
export interface EphemeralReviewTokenPayload {
  readonly linkId: string;
  readonly episodeId: string;
  readonly cutIds: readonly string[];
  readonly viewerId: string;
  readonly viewerDisplayName: string;
  readonly scope: ReviewLinkScope;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly noTrainWatermark: true;
}
export interface EphemeralReviewLink {
  readonly ok: boolean;
  readonly linkId: string;
  readonly token: string;
  readonly sharePath: string;
  readonly payload: EphemeralReviewTokenPayload | null;
  readonly watermarkText: string;
  readonly signatureHex: string;
  readonly errors: readonly string[];
}
export interface ReviewLinkVerificationResult {
  readonly ok: boolean;
  readonly payload: EphemeralReviewTokenPayload | null;
  readonly errorCode: ReviewLinkErrorCode | null;
  readonly message: string;
}

function scopeLabelKo(scope: ReviewLinkScope): string {
  return scope === "view-only" ? "열람 전용" : scope === "pin-comment" ? "핀 코멘트" : "총감독 승인";
}

/** HMAC-SHA-256 서명 기반 무설치 만료 리뷰 링크를 발급한다. */
export function issueEphemeralReviewLink(input: IssueReviewLinkInput): EphemeralReviewLink {
  const errors: string[] = [];
  if (!input.episodeId.trim()) errors.push("episodeId가 비어 있습니다.");
  if (input.cutIds.length === 0) errors.push("리뷰 대상 컷이 1개 이상 필요합니다.");
  if (!input.viewerId.trim() || !input.viewerDisplayName.trim()) errors.push("워터마크 열람자 식별자가 필요합니다.");
  if (!VALID_SCOPES.has(input.scope)) errors.push(`허용되지 않은 권한 스코프입니다: ${String(input.scope)}`);
  if (!Number.isFinite(input.issuedAtMs) || input.issuedAtMs <= 0) errors.push("issuedAtMs는 양의 유한 타임스탬프여야 합니다.");
  if (!Number.isFinite(input.ttlMinutes) || input.ttlMinutes < 5 || input.ttlMinutes > MAX_TTL_MINUTES) {
    errors.push(`만료 시간(ttlMinutes)은 5분~${MAX_TTL_MINUTES}분 범위의 유한수여야 합니다.`);
  }
  if (!input.signingSecret || input.signingSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`서명 키는 최소 ${MIN_SECRET_LENGTH}자 이상이어야 합니다.`);
  }
  if (input.noTrainWatermark === false) errors.push("AI 비학습 워터마크(noTrainWatermark)는 해제할 수 없습니다.");

  if (errors.length > 0) {
    return { ok: false, linkId: "", token: "", sharePath: "", payload: null, watermarkText: "", signatureHex: "", errors };
  }

  const expiresAtMs = Math.round(input.issuedAtMs + input.ttlMinutes * 60_000);
  const linkId = `revlink-${sha256Hex(canonicalSerialize({ episodeId: input.episodeId.trim(), viewerId: input.viewerId.trim(), scope: input.scope, issuedAtMs: input.issuedAtMs, expiresAtMs })).slice(0, 14)}`;
  const payload: EphemeralReviewTokenPayload = {
    linkId, episodeId: input.episodeId.trim(), cutIds: [...new Set(input.cutIds)],
    viewerId: input.viewerId.trim(), viewerDisplayName: input.viewerDisplayName.trim(),
    scope: input.scope, issuedAtMs: input.issuedAtMs, expiresAtMs, noTrainWatermark: true,
  };
  const encodedPayload = encodeBase64UrlUtf8(canonicalSerialize(payload));
  const signatureHex = hmacSha256Hex(input.signingSecret, encodedPayload);
  const token = `${encodedPayload}.${signatureHex}`;
  const expiresIso = new Date(expiresAtMs).toISOString().slice(0, 16).replace("T", " ");
  const watermarkText = `${scopeLabelKo(input.scope)} · ${payload.viewerDisplayName} (${payload.viewerId}) · AI 학습 금지 · 만료 ${expiresIso} UTC`;
  return { ok: true, linkId, token, sharePath: `/review/ephemeral?token=${token}`, payload, watermarkText, signatureHex, errors: [] };
}

/** 리뷰 링크 토큰의 HMAC 서명·만료 시각·폐기 목록·권한 스코프를 Fail-Closed 검증한다. */
export function verifyEphemeralReviewLink(
  token: string,
  signingSecret: string,
  nowMs: number,
  requiredScope: ReviewLinkScope,
  options?: { readonly targetCutId?: string; readonly revokedLinkIds?: ReadonlySet<string> },
): ReviewLinkVerificationResult {
  if (!signingSecret || signingSecret.length < MIN_SECRET_LENGTH) {
    return { ok: false, payload: null, errorCode: "WEAK_SECRET", message: "서명 검증 키가 유효하지 않습니다." };
  }
  if (!Number.isFinite(nowMs) || nowMs <= 0) {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "검증 기준 시각(nowMs)이 유한수가 아닙니다." };
  }
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !SHA256_HEX_RE.test(parts[1])) {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "리뷰 토큰 형식이 올바르지 않습니다." };
  }
  const [encodedPayload, providedSig] = parts;
  if (!constantTimeEqualHex(providedSig, hmacSha256Hex(signingSecret, encodedPayload))) {
    return { ok: false, payload: null, errorCode: "TOKEN_TAMPERED", message: "리뷰 토큰 서명이 변조되어 접근을 차단했습니다." };
  }
  const decoded = decodeBase64UrlUtf8(encodedPayload);
  if (!decoded) return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "토큰 페이로드 디코딩에 실패했습니다." };

  let parsed: unknown;
  try { parsed = JSON.parse(decoded); } catch {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "토큰 페이로드 JSON이 손상되었습니다." };
  }
  const data = parsed as Partial<EphemeralReviewTokenPayload>;
  if (
    typeof data.linkId !== "string" || typeof data.episodeId !== "string" || !Array.isArray(data.cutIds) ||
    typeof data.viewerId !== "string" || typeof data.viewerDisplayName !== "string" ||
    typeof data.scope !== "string" || !VALID_SCOPES.has(data.scope) ||
    !Number.isFinite(data.issuedAtMs) || !Number.isFinite(data.expiresAtMs) || data.noTrainWatermark !== true
  ) {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "토큰 필수 필드가 누락되었거나 형식이 잘못되었습니다." };
  }

  const payload = data as EphemeralReviewTokenPayload;
  if (options?.revokedLinkIds?.has(payload.linkId)) return { ok: false, payload: null, errorCode: "TOKEN_REVOKED", message: "폐기된 리뷰 링크입니다." };
  if (nowMs < payload.issuedAtMs - 60_000) return { ok: false, payload: null, errorCode: "TOKEN_NOT_YET_VALID", message: "아직 유효 시각이 도래하지 않았습니다." };
  if (nowMs >= payload.expiresAtMs) return { ok: false, payload: null, errorCode: "TOKEN_EXPIRED", message: "만료된 리뷰 링크입니다." };
  if (SCOPE_RANK[payload.scope] < SCOPE_RANK[requiredScope]) {
    return { ok: false, payload: null, errorCode: "INSUFFICIENT_SCOPE", message: `권한 부족(${scopeLabelKo(payload.scope)} 링크로는 ${scopeLabelKo(requiredScope)} 작업을 수행할 수 없습니다).` };
  }
  if (options?.targetCutId && !payload.cutIds.includes(options.targetCutId)) {
    return { ok: false, payload: null, errorCode: "CUT_NOT_AUTHORIZED", message: `이 링크에는 컷(${options.targetCutId}) 열람 권한이 없습니다.` };
  }
  return { ok: true, payload, errorCode: null, message: "서명·만료·권한 검증 통과" };
}

// ---------------------------------------------------------------------------
// 좌표 기반 핀 피드백 스레드 관리
// ---------------------------------------------------------------------------

export type ReviewPinCategory = "composition" | "continuity" | "dialogue" | "color" | "anatomy";
export interface ReviewPinMessage { readonly messageId: string; readonly authorId: string; readonly authorName: string; readonly body: string; readonly createdAtMs: number; }
export interface ReviewPinThread {
  readonly pinId: string;
  readonly cutId: string;
  readonly x: number;
  readonly y: number;
  readonly category: ReviewPinCategory;
  readonly isBlocking: boolean;
  readonly status: "open" | "resolved";
  readonly messages: readonly ReviewPinMessage[];
}
export interface AddPinInput {
  readonly cutId: string;
  readonly x: number;
  readonly y: number;
  readonly category: ReviewPinCategory;
  readonly body: string;
  readonly isBlocking?: boolean;
  readonly createdAtMs: number;
}
export interface PinThreadMutationResult { readonly ok: boolean; readonly threads: readonly ReviewPinThread[]; readonly error: string | null; }

/** 검증된 핀 코멘트 권한으로 정규화 [0, 1] 좌표 핀 스레드를 추가한다. */
export function addReviewPinThread(
  threads: readonly ReviewPinThread[],
  input: AddPinInput,
  verification: ReviewLinkVerificationResult,
): PinThreadMutationResult {
  if (!verification.ok || !verification.payload) return { ok: false, threads, error: verification.message || "유효하지 않은 리뷰 링크입니다." };
  if (SCOPE_RANK[verification.payload.scope] < SCOPE_RANK["pin-comment"]) return { ok: false, threads, error: "열람 전용 링크에서는 핀 피드백을 작성할 수 없습니다." };
  if (!verification.payload.cutIds.includes(input.cutId)) return { ok: false, threads, error: `허용되지 않은 컷(${input.cutId})에 핀을 추가할 수 없습니다.` };
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || input.x < 0 || input.x > 1 || input.y < 0 || input.y > 1) {
    return { ok: false, threads, error: "핀 좌표(x, y)는 [0, 1] 범위의 유한수여야 합니다." };
  }
  if (!input.body.trim()) return { ok: false, threads, error: "핀 코멘트 내용이 비어 있습니다." };
  if (!Number.isFinite(input.createdAtMs) || input.createdAtMs <= 0) return { ok: false, threads, error: "작성 시각이 올바르지 않습니다." };

  const pinId = `pin-${input.cutId}-${threads.length + 1}`;
  const nextThread: ReviewPinThread = {
    pinId, cutId: input.cutId, x: Number(input.x.toFixed(4)), y: Number(input.y.toFixed(4)),
    category: input.category, isBlocking: input.isBlocking ?? false, status: "open",
    messages: [{ messageId: `${pinId}-msg-1`, authorId: verification.payload.viewerId, authorName: verification.payload.viewerDisplayName, body: input.body.trim(), createdAtMs: input.createdAtMs }],
  };
  return { ok: true, threads: [...threads, nextThread], error: null };
}

/** 검증된 권한으로 핀 스레드를 해결(resolved) 처리한다. */
export function resolveReviewPinThread(
  threads: readonly ReviewPinThread[],
  pinId: string,
  verification: ReviewLinkVerificationResult,
): PinThreadMutationResult {
  if (!verification.ok || !verification.payload) return { ok: false, threads, error: verification.message || "유효하지 않은 리뷰 링크입니다." };
  if (SCOPE_RANK[verification.payload.scope] < SCOPE_RANK["pin-comment"]) return { ok: false, threads, error: "열람 전용 링크에서는 핀 상태를 변경할 수 없습니다." };
  if (!threads.some((t) => t.pinId === pinId)) return { ok: false, threads, error: `핀 ID를 찾을 수 없습니다: ${pinId}` };
  return { ok: true, threads: threads.map((t) => (t.pinId === pinId ? { ...t, status: "resolved" as const } : t)), error: null };
}

// ---------------------------------------------------------------------------
// 공정 전후 버전 스플릿 비교 + 인간 총감독 승인 게이트
// ---------------------------------------------------------------------------

export interface StageSnapshotVersion {
  readonly stage: ProductionStageId;
  readonly revisionLabel: string;
  readonly checksumSha256: string;
  readonly generatedBy: "human" | "ai-assisted";
  readonly summaryNote: string;
}
export interface StageSplitCompareState {
  readonly cutId: string;
  readonly beforeStage: StageSnapshotVersion;
  readonly afterStage: StageSnapshotVersion;
  readonly sliderPosition: number;
  readonly beforeVisibilityPercent: number;
  readonly afterVisibilityPercent: number;
  readonly checksumFormatValid: boolean;
  readonly checksumExpectedMatched: boolean;
  readonly contentChanged: boolean;
}

/** 스플릿 슬라이더 위치를 [0, 1]로 안전하게 클램핑한다(NaN/Infinity → 0.5). */
export function clampSplitSliderPosition(position: number): number {
  if (!Number.isFinite(position)) return 0.5;
  return position <= 0 ? 0 : position >= 1 ? 1 : Number(position.toFixed(4));
}

/** 공정 전후 버전 스플릿 비교 상태와 체크섬 대조 결과를 생성한다. */
export function createStageSplitCompare(
  cutId: string,
  beforeStage: StageSnapshotVersion,
  afterStage: StageSnapshotVersion,
  sliderPosition = 0.5,
  expectedChecksums?: { readonly beforeSha256?: string; readonly afterSha256?: string },
): StageSplitCompareState {
  const clamped = clampSplitSliderPosition(sliderPosition);
  const checksumFormatValid = SHA256_HEX_RE.test(beforeStage.checksumSha256) && SHA256_HEX_RE.test(afterStage.checksumSha256);
  const beforeMatched = expectedChecksums?.beforeSha256 ? constantTimeEqualHex(beforeStage.checksumSha256, expectedChecksums.beforeSha256) : true;
  const afterMatched = expectedChecksums?.afterSha256 ? constantTimeEqualHex(afterStage.checksumSha256, expectedChecksums.afterSha256) : true;
  return {
    cutId, beforeStage, afterStage, sliderPosition: clamped,
    beforeVisibilityPercent: Math.round(clamped * 100), afterVisibilityPercent: Math.round((1 - clamped) * 100),
    checksumFormatValid, checksumExpectedMatched: checksumFormatValid && beforeMatched && afterMatched,
    contentChanged: !constantTimeEqualHex(beforeStage.checksumSha256, afterStage.checksumSha256),
  };
}

/** 기존 스플릿 비교 상태의 슬라이더 위치만 안전하게 갱신한다. */
export function updateSplitCompareSlider(state: StageSplitCompareState, nextPosition: number): StageSplitCompareState {
  const clamped = clampSplitSliderPosition(nextPosition);
  return { ...state, sliderPosition: clamped, beforeVisibilityPercent: Math.round(clamped * 100), afterVisibilityPercent: Math.round((1 - clamped) * 100) };
}

export type DirectorGateStatus = "draft-ai-unreviewed" | "in-pd-review" | "changes-requested" | "director-approved" | "export-blocked";
export type DirectorGateAction = "submit-for-review" | "request-changes" | "approve-release" | "block-export";
export interface DirectorGateTransitionRecord {
  readonly action: DirectorGateAction;
  readonly actorId: string;
  readonly actorName: string;
  readonly fromStatus: DirectorGateStatus;
  readonly toStatus: DirectorGateStatus;
  readonly note: string;
  readonly atMs: number;
}
export interface DirectorApprovalGateState {
  readonly episodeId: string;
  readonly cutId: string;
  readonly status: DirectorGateStatus;
  readonly containsAiDraft: boolean;
  readonly openBlockingPinCount: number;
  readonly approvedByDirectorId: string | null;
  readonly approvedByDirectorName: string | null;
  readonly approvedChecksumSha256: string | null;
  readonly exportAllowed: boolean;
  readonly blockReasons: readonly string[];
  readonly auditTrail: readonly DirectorGateTransitionRecord[];
}
export interface DirectorGateTransitionResult { readonly ok: boolean; readonly state: DirectorApprovalGateState; readonly error: string | null; }

/** 인간 총감독 승인 게이트 초기 상태를 생성한다(AI 초안 포함 시 기본 출고 차단). */
export function createDirectorApprovalGate(options: {
  readonly episodeId: string;
  readonly cutId: string;
  readonly containsAiDraft: boolean;
  readonly openBlockingPinCount: number;
}): DirectorApprovalGateState {
  const blockReasons: string[] = [];
  if (options.containsAiDraft) blockReasons.push("AI 보조 초안이 포함되어 인간 총감독의 최종 승인이 필요합니다.");
  if (options.openBlockingPinCount > 0) blockReasons.push(`미해결 필수 수정 핀 ${options.openBlockingPinCount}건이 남아 있습니다.`);
  return {
    episodeId: options.episodeId, cutId: options.cutId,
    status: options.containsAiDraft ? "draft-ai-unreviewed" : "in-pd-review",
    containsAiDraft: options.containsAiDraft, openBlockingPinCount: Math.max(0, Math.floor(options.openBlockingPinCount)),
    approvedByDirectorId: null, approvedByDirectorName: null, approvedChecksumSha256: null,
    exportAllowed: false, blockReasons, auditTrail: [],
  };
}

/** 인간 총감독 승인 게이트 상태 전이를 검증·실행한다. */
export function transitionDirectorApprovalGate(
  state: DirectorApprovalGateState,
  input: {
    readonly action: DirectorGateAction;
    readonly verification: ReviewLinkVerificationResult;
    readonly currentChecksumSha256: string;
    readonly openBlockingPinCount: number;
    readonly note: string;
    readonly atMs: number;
  },
): DirectorGateTransitionResult {
  if (!input.verification.ok || !input.verification.payload) {
    return { ok: false, state, error: input.verification.message || "검증되지 않은 링크로는 승인 게이트를 조작할 수 없습니다." };
  }
  const actor = input.verification.payload;
  const openBlocking = Math.max(0, Math.floor(input.openBlockingPinCount));

  if (input.action === "approve-release") {
    if (SCOPE_RANK[actor.scope] < SCOPE_RANK["director-approve"]) {
      return { ok: false, state, error: "총감독 승인(director-approve) 권한이 없는 링크는 최종 출고를 승인할 수 없습니다." };
    }
    if (openBlocking > 0) {
      return {
        ok: false,
        state: { ...state, openBlockingPinCount: openBlocking, exportAllowed: false, blockReasons: [`미해결 필수 수정 핀 ${openBlocking}건을 먼저 해결해야 승인할 수 있습니다.`] },
        error: `미해결 필수 수정 핀 ${openBlocking}건이 남아 승인을 차단했습니다.`,
      };
    }
    if (!SHA256_HEX_RE.test(input.currentChecksumSha256)) {
      return { ok: false, state, error: "승인 대상 산출물의 SHA-256 체크섬이 유효하지 않습니다." };
    }
    const record: DirectorGateTransitionRecord = {
      action: input.action, actorId: actor.viewerId, actorName: actor.viewerDisplayName,
      fromStatus: state.status, toStatus: "director-approved", note: input.note.trim() || "인간 총감독 최종 승인 완료", atMs: input.atMs,
    };
    return {
      ok: true,
      state: {
        ...state, status: "director-approved", openBlockingPinCount: 0,
        approvedByDirectorId: actor.viewerId, approvedByDirectorName: actor.viewerDisplayName,
        approvedChecksumSha256: input.currentChecksumSha256, exportAllowed: true, blockReasons: [],
        auditTrail: [...state.auditTrail, record],
      },
      error: null,
    };
  }

  if (SCOPE_RANK[actor.scope] < SCOPE_RANK["pin-comment"]) {
    return { ok: false, state, error: "열람 전용 링크로는 게이트 상태를 전환할 수 없습니다." };
  }
  const nextStatus: DirectorGateStatus =
    input.action === "submit-for-review" ? "in-pd-review" : input.action === "request-changes" ? "changes-requested" : "export-blocked";
  const reasons: string[] = [];
  if (state.containsAiDraft) reasons.push("총감독 최종 승인 전 AI 초안 출고 차단");
  if (openBlocking > 0) reasons.push(`미해결 필수 수정 핀 ${openBlocking}건 존재`);
  if (nextStatus === "export-blocked") reasons.push("출고가 잠금되었습니다.");
  const record: DirectorGateTransitionRecord = {
    action: input.action, actorId: actor.viewerId, actorName: actor.viewerDisplayName,
    fromStatus: state.status, toStatus: nextStatus, note: input.note.trim() || nextStatus, atMs: input.atMs,
  };
  return {
    ok: true,
    state: {
      ...state, status: nextStatus, openBlockingPinCount: openBlocking,
      approvedByDirectorId: null, approvedByDirectorName: null, approvedChecksumSha256: null,
      exportAllowed: false, blockReasons: reasons, auditTrail: [...state.auditTrail, record],
    },
    error: null,
  };
}

/** 출고 직전 총감독 승인 여부·미해결 핀·체크섬 일치(승인 후 변조 방지)를 최종 판정한다. */
export function evaluateExportEligibility(
  gate: DirectorApprovalGateState,
  currentAssetChecksumSha256: string,
  openBlockingPinCount: number,
): { readonly allowed: boolean; readonly reasons: readonly string[] } {
  const reasons: string[] = [];
  if (gate.status !== "director-approved" || !gate.exportAllowed) reasons.push("인간 총감독 승인이 완료되지 않아 출고가 차단되었습니다.");
  if (openBlockingPinCount > 0) reasons.push(`미해결 필수 수정 핀 ${openBlockingPinCount}건이 남아 있습니다.`);
  if (!gate.approvedChecksumSha256 || !SHA256_HEX_RE.test(currentAssetChecksumSha256) || !constantTimeEqualHex(gate.approvedChecksumSha256, currentAssetChecksumSha256)) {
    reasons.push("승인 시점 체크섬과 현재 산출물 해시가 달라 재승인이 필요합니다.");
  }
  return { allowed: reasons.length === 0, reasons };
}

/** 스튜디오 패널 즉시 체험용 만료 링크·핀 스레드·스플릿 비교·승인 게이트 샘플을 생성한다. */
export function createSampleReviewWorkspace(): {
  readonly signingSecret: string;
  readonly baseTimeMs: number;
  readonly link: EphemeralReviewLink;
  readonly threads: readonly ReviewPinThread[];
  readonly splitCompare: StageSplitCompareState;
  readonly gate: DirectorApprovalGateState;
} {
  const signingSecret = ["toonstudio", "ephemeral", "review", "local", "hmac", "session"].join("-");
  const baseTimeMs = 1_780_000_000_000;
  const link = issueEphemeralReviewLink({
    episodeId: "ep-01-rainy-atelier", cutIds: ["cut-01", "cut-02", "cut-03"],
    viewerId: "director-han-01", viewerDisplayName: "한지윤 총감독", scope: "director-approve",
    issuedAtMs: baseTimeMs, ttlMinutes: 120, signingSecret, noTrainWatermark: true,
  });
  const verification = verifyEphemeralReviewLink(link.token, signingSecret, baseTimeMs + 60_000, "pin-comment");
  const firstPin = addReviewPinThread(
    [],
    { cutId: "cut-02", x: 0.62, y: 0.48, category: "anatomy", body: "찻잔 손잡이를 쥔 오른손 검지 각도를 5도 정도 완화해 주세요.", isBlocking: true, createdAtMs: baseTimeMs + 120_000 },
    verification,
  );
  const beforeStage: StageSnapshotVersion = {
    stage: "bg3d-layout", revisionLabel: "3D 무대 배치 기준본", checksumSha256: sha256Hex("ep-01:cut-02:bg3d-layout:baseline"),
    generatedBy: "human", summaryNote: "카페 창가 3D 프러스텀 및 Depth/Normal 패스 추출 완료",
  };
  const afterStage: StageSnapshotVersion = {
    stage: "line-color", revisionLabel: "부분 패치 반영 채색본", checksumSha256: sha256Hex("ep-01:cut-02:line-color:patched"),
    generatedBy: "ai-assisted", summaryNote: "오른손 영역 비파괴 부분 패치 및 셀 3단 채색 적용",
  };
  const splitCompare = createStageSplitCompare("cut-02", beforeStage, afterStage, 0.5);
  const gate = createDirectorApprovalGate({
    episodeId: "ep-01-rainy-atelier", cutId: "cut-02", containsAiDraft: true,
    openBlockingPinCount: firstPin.threads.filter((t) => t.isBlocking && t.status === "open").length,
  });
  return { signingSecret, baseTimeMs, link, threads: firstPin.threads, splitCompare, gate };
}
