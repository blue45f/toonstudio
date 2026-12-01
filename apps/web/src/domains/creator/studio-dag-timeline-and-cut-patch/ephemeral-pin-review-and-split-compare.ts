/**
 * 무설치 만료형 PD 핀 리뷰 링크(HMAC-SHA-256 + CSPRNG jti + kid + 도메인 분리) ·
 * 공정 전후 스플릿 비교 · 인간 총감독 승인 게이트(Director Approval Gate) 엔진.
 *
 * - P1-1: blocking pin 수 NaN/음수/비정수 차단 + threads 배열 직접 집계.
 * - P1-2: episodeId·cutId 바인딩, 명시적 상태 전이 표(in-pd-review -> approve-release), atMs 유효 창 강제.
 * - P1-3: 모듈 비공개 WeakSet 브랜딩 검증 결과만 수락해 위조 capability 객체 차단.
 * - P1-4: 핀 해결 시 cutId 권한 검증 + blocking pin은 원작성자 또는 director-approve만 해결 가능.
 * - P1-5: revokedLinkIds 필수 인자화, requiredScope 런타임 검증, 페이로드 TTL/시각/cutIds 전수 검증.
 * - P1-6: 128비트 CSPRNG jti 발급으로 재발급 토큰 회전·폐기 보장.
 */

import {
  canonicalSerialize,
  constantTimeEqualHex,
  decodeBase64UrlUtf8,
  encodeBase64UrlUtf8,
  generateCsprngHex,
  hmacSha256Hex,
  isStrictSafeIdentifier,
  sanitizeWatermarkText,
  sha256Hex,
  utf8ByteLength,
} from "./deterministic-crypto";
import type { ProductionStageId } from "./hash-dag-layer-timeline-and-otio";

export type ReviewLinkScope = "view-only" | "pin-comment" | "director-approve";
export type ReviewLinkErrorCode =
  | "MALFORMED_TOKEN" | "TOKEN_TAMPERED" | "TOKEN_EXPIRED" | "TOKEN_NOT_YET_VALID" | "TOKEN_REVOKED"
  | "INSUFFICIENT_SCOPE" | "INVALID_SCOPE" | "REVOCATION_STORE_REQUIRED" | "CUT_NOT_AUTHORIZED"
  | "KEY_ID_MISMATCH" | "WEAK_SECRET";

const SCOPE_RANK: Readonly<Record<ReviewLinkScope, number>> = { "view-only": 1, "pin-comment": 2, "director-approve": 3 };
const VALID_SCOPES: ReadonlySet<string> = new Set(Object.keys(SCOPE_RANK));
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const JTI_HEX_RE = /^[0-9a-f]{32,128}$/;
const MIN_SECRET_BYTES = 32;
const MAX_TTL_MINUTES = 7 * 24 * 60;
const CLOCK_SKEW_MS = 60_000;
const MIN_TIMESTAMP_MS = 946_684_800_000;
const MAX_TIMESTAMP_MS = 4_102_444_800_000;
const TOKEN_HMAC_DOMAIN = "toonstudio:ephemeral-review-token:";
const DEFAULT_KEY_ID = "review-signing-key-primary";

/** P1-3: verifyEphemeralReviewLink가 발행한 검증 결과만 저장하는 모듈 비공개 브랜딩 저장소. */
const VERIFIED_LINK_CAPABILITIES = new WeakSet<ReviewLinkVerificationResult>();

export interface IssueReviewLinkInput {
  readonly episodeId: string; readonly cutIds: readonly string[]; readonly viewerId: string;
  readonly viewerDisplayName: string; readonly scope: ReviewLinkScope; readonly issuedAtMs: number;
  readonly ttlMinutes: number; readonly signingSecret: string; readonly keyId?: string; readonly noTrainWatermark?: boolean;
}
export interface EphemeralReviewTokenPayload {
  readonly jti: string; readonly kid: string; readonly linkId: string; readonly episodeId: string;
  readonly cutIds: readonly string[]; readonly viewerId: string; readonly viewerDisplayName: string;
  readonly scope: ReviewLinkScope; readonly issuedAtMs: number; readonly expiresAtMs: number; readonly noTrainWatermark: true;
}
export interface EphemeralReviewLink {
  readonly ok: boolean; readonly jti: string; readonly kid: string; readonly linkId: string;
  readonly token: string; readonly sharePath: string; readonly payload: EphemeralReviewTokenPayload | null;
  readonly watermarkText: string; readonly signatureHex: string; readonly errors: readonly string[];
}
export interface ReviewLinkVerificationResult {
  readonly ok: boolean; readonly payload: EphemeralReviewTokenPayload | null;
  readonly errorCode: ReviewLinkErrorCode | null; readonly message: string;
}

function scopeLabelKo(scope: ReviewLinkScope): string {
  return scope === "view-only" ? "열람 전용" : scope === "pin-comment" ? "핀 코멘트" : "총감독 승인";
}

function isValidTimestampMs(ms: unknown): ms is number {
  return typeof ms === "number" && Number.isFinite(ms) && ms >= MIN_TIMESTAMP_MS && ms <= MAX_TIMESTAMP_MS;
}

function isBrandedVerification(verification: ReviewLinkVerificationResult): verification is ReviewLinkVerificationResult & { readonly ok: true; readonly payload: EphemeralReviewTokenPayload } {
  return VERIFIED_LINK_CAPABILITIES.has(verification) && verification.ok && verification.payload !== null;
}

/** CSPRNG 128비트 jti + 도메인 분리 HMAC-SHA-256 서명 기반 무설치 만료 리뷰 링크를 발급한다. */
export function issueEphemeralReviewLink(input: IssueReviewLinkInput): EphemeralReviewLink {
  const errors: string[] = [];
  const keyId = input.keyId ?? DEFAULT_KEY_ID;
  const cleanViewerId = typeof input.viewerId === "string" ? sanitizeWatermarkText(input.viewerId, 64) : "";
  const cleanViewerName = typeof input.viewerDisplayName === "string" ? sanitizeWatermarkText(input.viewerDisplayName, 64) : "";

  if (!isStrictSafeIdentifier(input.episodeId)) errors.push("episodeId가 유효한 식별자가 아닙니다.");
  if (!isStrictSafeIdentifier(keyId)) errors.push("keyId(kid)가 유효한 식별자가 아닙니다.");
  if (!Array.isArray(input.cutIds) || input.cutIds.length === 0 || !input.cutIds.every((c) => isStrictSafeIdentifier(c))) {
    errors.push("리뷰 대상 컷은 1개 이상의 안전한 식별자 배열이어야 합니다.");
  }
  if (!cleanViewerId || !cleanViewerName) errors.push("유효한 워터마크 열람자 식별자(viewerId, viewerDisplayName)가 필요합니다.");
  if (!VALID_SCOPES.has(input.scope)) errors.push(`허용되지 않은 권한 스코프입니다: ${String(input.scope)}`);
  if (!isValidTimestampMs(input.issuedAtMs)) errors.push("issuedAtMs는 유효한 타임스탬프 범위(2000~2100년)의 유한수여야 합니다.");
  if (typeof input.ttlMinutes !== "number" || !Number.isFinite(input.ttlMinutes) || input.ttlMinutes < 5 || input.ttlMinutes > MAX_TTL_MINUTES) {
    errors.push(`만료 시간(ttlMinutes)은 5분~${MAX_TTL_MINUTES}분 범위의 유한수여야 합니다.`);
  }
  if (typeof input.signingSecret !== "string" || utf8ByteLength(input.signingSecret) < MIN_SECRET_BYTES) {
    errors.push(`서명 키는 최소 ${MIN_SECRET_BYTES}바이트 이상이어야 합니다.`);
  }
  if (input.noTrainWatermark !== undefined && input.noTrainWatermark !== true) {
    errors.push("AI 비학습 워터마크(noTrainWatermark)는 true 또는 생략만 허용됩니다.");
  }

  const expiresAtMs = isValidTimestampMs(input.issuedAtMs) && Number.isFinite(input.ttlMinutes)
    ? Math.round(input.issuedAtMs + input.ttlMinutes * 60_000)
    : Number.NaN;
  if (errors.length === 0 && !isValidTimestampMs(expiresAtMs)) {
    errors.push("만료 시각이 허용 범위를 벗어났습니다.");
  }

  if (errors.length > 0) {
    return { ok: false, jti: "", kid: "", linkId: "", token: "", sharePath: "", payload: null, watermarkText: "", signatureHex: "", errors };
  }

  let jti: string;
  try {
    jti = generateCsprngHex(16);
  } catch (err) {
    return {
      ok: false, jti: "", kid: "", linkId: "", token: "", sharePath: "", payload: null, watermarkText: "", signatureHex: "",
      errors: [err instanceof Error ? err.message : "CSPRNG 토큰 ID 생성에 실패했습니다."],
    };
  }

  const linkId = `revlink-${jti}`;
  const payload: EphemeralReviewTokenPayload = Object.freeze({
    jti,
    kid: keyId,
    linkId,
    episodeId: input.episodeId.trim(),
    cutIds: Object.freeze([...new Set(input.cutIds)]),
    viewerId: cleanViewerId,
    viewerDisplayName: cleanViewerName,
    scope: input.scope,
    issuedAtMs: input.issuedAtMs,
    expiresAtMs,
    noTrainWatermark: true,
  });

  const encodedPayload = encodeBase64UrlUtf8(canonicalSerialize(payload));
  const signingInput = `${TOKEN_HMAC_DOMAIN}${keyId}:${encodedPayload}`;
  const signatureHex = hmacSha256Hex(input.signingSecret, signingInput);
  const token = `${encodedPayload}.${signatureHex}`;
  const expiresIso = new Date(expiresAtMs).toISOString().slice(0, 16).replace("T", " ");
  const watermarkText = sanitizeWatermarkText(
    `${scopeLabelKo(input.scope)} · ${payload.viewerDisplayName} (${payload.viewerId}) · AI 학습 금지 · 만료 ${expiresIso} UTC`,
    180,
  );

  // P2: 쿼리스트링(?token=) 대신 URL 프래그먼트(#token=)로 전송해 로그·Referer 유출 방지
  return { ok: true, jti, kid: keyId, linkId, token, sharePath: `/review/ephemeral#token=${token}`, payload, watermarkText, signatureHex, errors: [] };
}

/**
 * 리뷰 링크 토큰의 HMAC 서명·필수 폐기 목록·만료/TTL·권한 스코프를 Fail-Closed 검증하고
 * 위조 불가능한 WeakSet 브랜딩 검증 결과를 반환한다.
 */
export function verifyEphemeralReviewLink(
  token: string,
  signingSecret: string,
  nowMs: number,
  requiredScope: ReviewLinkScope,
  revokedLinkIds: ReadonlySet<string>,
  options?: { readonly targetCutId?: string; readonly expectedKeyId?: string },
): ReviewLinkVerificationResult {
  if (!(revokedLinkIds instanceof Set)) {
    return { ok: false, payload: null, errorCode: "REVOCATION_STORE_REQUIRED", message: "폐기 목록(revokedLinkIds Set)이 누락되어 검증을 차단했습니다." };
  }
  if (!VALID_SCOPES.has(requiredScope)) {
    return { ok: false, payload: null, errorCode: "INVALID_SCOPE", message: `허용되지 않은 요구 권한 스코프입니다: ${String(requiredScope)}` };
  }
  if (typeof signingSecret !== "string" || utf8ByteLength(signingSecret) < MIN_SECRET_BYTES) {
    return { ok: false, payload: null, errorCode: "WEAK_SECRET", message: `서명 검증 키는 최소 ${MIN_SECRET_BYTES}바이트 이상이어야 합니다.` };
  }
  if (!isValidTimestampMs(nowMs)) {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "검증 기준 시각(nowMs)이 유효 범위의 유한수가 아닙니다." };
  }
  if (typeof token !== "string") {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "리뷰 토큰이 문자열이 아닙니다." };
  }

  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !SHA256_HEX_RE.test(parts[1])) {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "리뷰 토큰 형식이 올바르지 않습니다." };
  }
  const [encodedPayload, providedSig] = parts;
  const decoded = decodeBase64UrlUtf8(encodedPayload);
  if (!decoded) return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "토큰 페이로드 디코딩에 실패했습니다." };

  let parsed: unknown;
  try { parsed = JSON.parse(decoded); } catch {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "토큰 페이로드 JSON이 손상되었습니다." };
  }
  const data = parsed as Partial<EphemeralReviewTokenPayload>;
  if (
    typeof data.jti !== "string" || !JTI_HEX_RE.test(data.jti) ||
    !isStrictSafeIdentifier(data.kid) ||
    !isStrictSafeIdentifier(data.linkId) ||
    data.linkId !== `revlink-${data.jti}` ||
    !isStrictSafeIdentifier(data.episodeId) ||
    !Array.isArray(data.cutIds) || data.cutIds.length === 0 || !data.cutIds.every((c) => isStrictSafeIdentifier(c)) ||
    typeof data.viewerId !== "string" || !data.viewerId.trim() ||
    typeof data.viewerDisplayName !== "string" || !data.viewerDisplayName.trim() ||
    typeof data.scope !== "string" || !VALID_SCOPES.has(data.scope) ||
    !isValidTimestampMs(data.issuedAtMs) || !isValidTimestampMs(data.expiresAtMs) ||
    data.expiresAtMs <= data.issuedAtMs ||
    data.expiresAtMs - data.issuedAtMs > MAX_TTL_MINUTES * 60_000 ||
    data.noTrainWatermark !== true
  ) {
    return { ok: false, payload: null, errorCode: "MALFORMED_TOKEN", message: "토큰 페이로드 필수 필드·TTL·컷 목록 검증에 실패했습니다." };
  }

  if (options?.expectedKeyId !== undefined && data.kid !== options.expectedKeyId) {
    return { ok: false, payload: null, errorCode: "KEY_ID_MISMATCH", message: "토큰 서명 키 ID(kid)가 기대값과 일치하지 않습니다." };
  }

  const expectedSig = hmacSha256Hex(signingSecret, `${TOKEN_HMAC_DOMAIN}${data.kid}:${encodedPayload}`);
  if (!constantTimeEqualHex(providedSig, expectedSig)) {
    return { ok: false, payload: null, errorCode: "TOKEN_TAMPERED", message: "리뷰 토큰 서명이 변조되어 접근을 차단했습니다." };
  }

  const payload: EphemeralReviewTokenPayload = Object.freeze({
    jti: data.jti,
    kid: data.kid,
    linkId: data.linkId,
    episodeId: data.episodeId,
    cutIds: Object.freeze([...data.cutIds]),
    viewerId: sanitizeWatermarkText(data.viewerId, 64),
    viewerDisplayName: sanitizeWatermarkText(data.viewerDisplayName, 64),
    scope: data.scope as ReviewLinkScope,
    issuedAtMs: data.issuedAtMs,
    expiresAtMs: data.expiresAtMs,
    noTrainWatermark: true,
  });

  if (revokedLinkIds.has(payload.jti) || revokedLinkIds.has(payload.linkId)) {
    return { ok: false, payload: null, errorCode: "TOKEN_REVOKED", message: "폐기된 리뷰 링크입니다." };
  }
  if (nowMs < payload.issuedAtMs - CLOCK_SKEW_MS) {
    return { ok: false, payload: null, errorCode: "TOKEN_NOT_YET_VALID", message: "아직 유효 시각이 도래하지 않았습니다." };
  }
  if (nowMs >= payload.expiresAtMs) {
    return { ok: false, payload: null, errorCode: "TOKEN_EXPIRED", message: "만료된 리뷰 링크입니다." };
  }
  if (SCOPE_RANK[payload.scope] < SCOPE_RANK[requiredScope]) {
    return { ok: false, payload: null, errorCode: "INSUFFICIENT_SCOPE", message: `권한 부족(${scopeLabelKo(payload.scope)} 링크로는 ${scopeLabelKo(requiredScope)} 작업을 수행할 수 없습니다).` };
  }
  if (options?.targetCutId !== undefined && !payload.cutIds.includes(options.targetCutId)) {
    return { ok: false, payload: null, errorCode: "CUT_NOT_AUTHORIZED", message: `이 링크에는 컷(${options.targetCutId}) 열람 권한이 없습니다.` };
  }

  const verifiedResult: ReviewLinkVerificationResult = Object.freeze({
    ok: true,
    payload,
    errorCode: null,
    message: "서명·폐기·만료·권한 검증 통과",
  });
  VERIFIED_LINK_CAPABILITIES.add(verifiedResult);
  return verifiedResult;
}

// ---------------------------------------------------------------------------
// 좌표 기반 핀 피드백 스레드 관리
// ---------------------------------------------------------------------------

export type ReviewPinCategory = "composition" | "continuity" | "dialogue" | "color" | "anatomy";
export interface ReviewPinMessage { readonly messageId: string; readonly authorId: string; readonly authorName: string; readonly body: string; readonly createdAtMs: number; }
export interface ReviewPinThread { readonly pinId: string; readonly cutId: string; readonly x: number; readonly y: number; readonly category: ReviewPinCategory; readonly isBlocking: boolean; readonly status: "open" | "resolved"; readonly messages: readonly ReviewPinMessage[]; }
export interface AddPinInput { readonly cutId: string; readonly x: number; readonly y: number; readonly category: ReviewPinCategory; readonly body: string; readonly isBlocking?: boolean; readonly createdAtMs: number; }
export interface PinThreadMutationResult { readonly ok: boolean; readonly threads: readonly ReviewPinThread[]; readonly error: string | null; }

/** 특정 컷에 남아 있는 미해결 필수 수정(blocking) 핀 개수를 권위 집계한다. */
export function countOpenBlockingPins(threads: readonly ReviewPinThread[], cutId: string): number {
  return threads.filter((t) => t.cutId === cutId && t.isBlocking && t.status === "open").length;
}

/** WeakSet 브랜딩 검증된 핀 코멘트 권한으로 정규화 [0, 1] 좌표 핀 스레드를 추가한다. */
export function addReviewPinThread(
  threads: readonly ReviewPinThread[],
  input: AddPinInput,
  verification: ReviewLinkVerificationResult,
): PinThreadMutationResult {
  if (!isBrandedVerification(verification)) {
    return { ok: false, threads, error: "서명 검증을 통과하지 않았거나 위조된 리뷰 권한 객체입니다." };
  }
  const actor = verification.payload;
  if (SCOPE_RANK[actor.scope] < SCOPE_RANK["pin-comment"]) return { ok: false, threads, error: "열람 전용 링크에서는 핀 피드백을 작성할 수 없습니다." };
  if (!actor.cutIds.includes(input.cutId)) return { ok: false, threads, error: `허용되지 않은 컷(${input.cutId})에 핀을 추가할 수 없습니다.` };
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || input.x < 0 || input.x > 1 || input.y < 0 || input.y > 1) {
    return { ok: false, threads, error: "핀 좌표(x, y)는 [0, 1] 범위의 유한수여야 합니다." };
  }
  if (typeof input.body !== "string" || !input.body.trim()) return { ok: false, threads, error: "핀 코멘트 내용이 비어 있습니다." };
  if (!isValidTimestampMs(input.createdAtMs) || input.createdAtMs < actor.issuedAtMs - CLOCK_SKEW_MS || input.createdAtMs >= actor.expiresAtMs) {
    return { ok: false, threads, error: "핀 작성 시각이 토큰 유효 기간을 벗어났습니다." };
  }

  const pinId = `pin-${input.cutId}-${threads.length + 1}`;
  const nextThread: ReviewPinThread = {
    pinId, cutId: input.cutId, x: Number(input.x.toFixed(4)), y: Number(input.y.toFixed(4)),
    category: input.category, isBlocking: input.isBlocking ?? false, status: "open",
    messages: [{ messageId: `${pinId}-msg-1`, authorId: actor.viewerId, authorName: actor.viewerDisplayName, body: input.body.trim(), createdAtMs: input.createdAtMs }],
  };
  return { ok: true, threads: [...threads, nextThread], error: null };
}

/** P1-4: 컷 열람 권한을 검증하고, blocking pin은 원작성자 본인 또는 총감독 권한만 해결 허용한다. */
export function resolveReviewPinThread(
  threads: readonly ReviewPinThread[],
  pinId: string,
  verification: ReviewLinkVerificationResult,
): PinThreadMutationResult {
  if (!isBrandedVerification(verification)) {
    return { ok: false, threads, error: "서명 검증을 통과하지 않았거나 위조된 리뷰 권한 객체입니다." };
  }
  const actor = verification.payload;
  if (SCOPE_RANK[actor.scope] < SCOPE_RANK["pin-comment"]) return { ok: false, threads, error: "열람 전용 링크에서는 핀 상태를 변경할 수 없습니다." };
  const target = threads.find((t) => t.pinId === pinId);
  if (!target) return { ok: false, threads, error: `핀 ID를 찾을 수 없습니다: ${pinId}` };
  if (!actor.cutIds.includes(target.cutId)) {
    return { ok: false, threads, error: `컷(${target.cutId}) 권한이 없는 링크로 핀을 해결할 수 없습니다.` };
  }
  if (target.isBlocking) {
    const authorId = target.messages[0]?.authorId;
    if (actor.scope !== "director-approve" && actor.viewerId !== authorId) {
      return { ok: false, threads, error: "필수 수정(blocking) 핀은 작성자 본인 또는 총감독 승인 권한만 해결할 수 있습니다." };
    }
  }
  return { ok: true, threads: threads.map((t) => (t.pinId === pinId ? { ...t, status: "resolved" as const } : t)), error: null };
}

// ---------------------------------------------------------------------------
// 공정 전후 버전 스플릿 비교 + 인간 총감독 승인 게이트
// ---------------------------------------------------------------------------

export interface StageSnapshotVersion { readonly stage: ProductionStageId; readonly revisionLabel: string; readonly checksumSha256: string; readonly generatedBy: "human" | "ai-assisted"; readonly summaryNote: string; }
export interface StageSplitCompareState { readonly cutId: string; readonly beforeStage: StageSnapshotVersion; readonly afterStage: StageSnapshotVersion; readonly sliderPosition: number; readonly beforeVisibilityPercent: number; readonly afterVisibilityPercent: number; readonly checksumFormatValid: boolean; readonly checksumExpectedMatched: boolean; readonly contentChanged: boolean; }

/** 스플릿 슬라이더 위치를 [0, 1]로 안전하게 클램핑한다(NaN/Infinity → 0.5). */
export function clampSplitSliderPosition(position: number): number {
  if (!Number.isFinite(position)) return 0.5;
  return position <= 0 ? 0 : position >= 1 ? 1 : Number(position.toFixed(4));
}

/** 공정 전후 버전 스플릿 비교 상태와 SHA-256 체크섬 대조 결과를 생성한다(빈 기대값도 불일치 처리). */
export function createStageSplitCompare(
  cutId: string,
  beforeStage: StageSnapshotVersion,
  afterStage: StageSnapshotVersion,
  sliderPosition = 0.5,
  expectedChecksums?: { readonly beforeSha256?: string; readonly afterSha256?: string },
): StageSplitCompareState {
  const clamped = clampSplitSliderPosition(sliderPosition);
  const checksumFormatValid = SHA256_HEX_RE.test(beforeStage.checksumSha256) && SHA256_HEX_RE.test(afterStage.checksumSha256);
  const beforeMatched =
    expectedChecksums?.beforeSha256 !== undefined
      ? SHA256_HEX_RE.test(expectedChecksums.beforeSha256) && constantTimeEqualHex(beforeStage.checksumSha256, expectedChecksums.beforeSha256)
      : true;
  const afterMatched =
    expectedChecksums?.afterSha256 !== undefined
      ? SHA256_HEX_RE.test(expectedChecksums.afterSha256) && constantTimeEqualHex(afterStage.checksumSha256, expectedChecksums.afterSha256)
      : true;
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
export interface DirectorGateTransitionRecord { readonly action: DirectorGateAction; readonly actorId: string; readonly actorName: string; readonly fromStatus: DirectorGateStatus; readonly toStatus: DirectorGateStatus; readonly note: string; readonly atMs: number; }
export interface DirectorApprovalGateState { readonly episodeId: string; readonly cutId: string; readonly status: DirectorGateStatus; readonly containsAiDraft: boolean; readonly openBlockingPinCount: number; readonly approvedByDirectorId: string | null; readonly approvedByDirectorName: string | null; readonly approvedChecksumSha256: string | null; readonly exportAllowed: boolean; readonly blockReasons: readonly string[]; readonly auditTrail: readonly DirectorGateTransitionRecord[]; }
export interface DirectorGateTransitionResult { readonly ok: boolean; readonly state: DirectorApprovalGateState; readonly error: string | null; }

const ALLOWED_FROM_STATUS: Readonly<Record<DirectorGateAction, ReadonlySet<DirectorGateStatus>>> = {
  "submit-for-review": new Set<DirectorGateStatus>(["draft-ai-unreviewed", "changes-requested"]),
  "request-changes": new Set<DirectorGateStatus>(["draft-ai-unreviewed", "in-pd-review", "director-approved"]),
  "approve-release": new Set<DirectorGateStatus>(["in-pd-review"]),
  "block-export": new Set<DirectorGateStatus>(["draft-ai-unreviewed", "in-pd-review", "changes-requested", "director-approved", "export-blocked"]),
};

function resolveStrictBlockingCount(
  cutId: string,
  threads: readonly ReviewPinThread[] | undefined,
  openBlockingPinCount: number | undefined,
): number | null {
  if (threads !== undefined) {
    if (!Array.isArray(threads)) return null;
    return countOpenBlockingPins(threads, cutId);
  }
  if (typeof openBlockingPinCount === "number" && Number.isInteger(openBlockingPinCount) && openBlockingPinCount >= 0) {
    return openBlockingPinCount;
  }
  return null;
}

/** 인간 총감독 승인 게이트 초기 상태를 생성한다(비정상 blocking pin 입력 시 즉시 export-blocked). */
export function createDirectorApprovalGate(options: {
  readonly episodeId: string;
  readonly cutId: string;
  readonly containsAiDraft: boolean;
  readonly openBlockingPinCount?: number;
  readonly threads?: readonly ReviewPinThread[];
}): DirectorApprovalGateState {
  const resolvedCount = resolveStrictBlockingCount(options.cutId, options.threads, options.openBlockingPinCount);
  if (resolvedCount === null) {
    return {
      episodeId: options.episodeId, cutId: options.cutId, status: "export-blocked",
      containsAiDraft: options.containsAiDraft, openBlockingPinCount: -1,
      approvedByDirectorId: null, approvedByDirectorName: null, approvedChecksumSha256: null,
      exportAllowed: false, blockReasons: ["유효하지 않은 blocking pin 수(NaN/음수/비정수)가 감지되어 출고를 차단했습니다."],
      auditTrail: [],
    };
  }
  const blockReasons: string[] = [];
  if (options.containsAiDraft) blockReasons.push("AI 보조 초안이 포함되어 검수 회부 후 인간 총감독의 최종 승인이 필요합니다.");
  if (resolvedCount > 0) blockReasons.push(`미해결 필수 수정 핀 ${resolvedCount}건이 남아 있습니다.`);
  return {
    episodeId: options.episodeId, cutId: options.cutId,
    status: options.containsAiDraft ? "draft-ai-unreviewed" : "in-pd-review",
    containsAiDraft: options.containsAiDraft, openBlockingPinCount: resolvedCount,
    approvedByDirectorId: null, approvedByDirectorName: null, approvedChecksumSha256: null,
    exportAllowed: false, blockReasons, auditTrail: [],
  };
}

/**
 * 인간 총감독 승인 게이트 상태 전이를 검증·실행한다.
 * 실패 시 기존 `state`를 변경하지 않고 그대로 반환한다.
 */
export function transitionDirectorApprovalGate(
  state: DirectorApprovalGateState,
  input: {
    readonly action: DirectorGateAction;
    readonly verification: ReviewLinkVerificationResult;
    readonly currentChecksumSha256: string;
    readonly threads?: readonly ReviewPinThread[];
    readonly openBlockingPinCount?: number;
    readonly splitCompare?: StageSplitCompareState;
    readonly note: string;
    readonly atMs: number;
  },
): DirectorGateTransitionResult {
  if (!isBrandedVerification(input.verification)) {
    return { ok: false, state, error: "서명 검증을 통과하지 않았거나 위조된 리뷰 권한 객체로는 게이트를 조작할 수 없습니다." };
  }
  const actor = input.verification.payload;
  if (actor.episodeId !== state.episodeId || !actor.cutIds.includes(state.cutId)) {
    return { ok: false, state, error: `토큰 범위(${actor.episodeId})가 대상 에피소드/컷(${state.episodeId}/${state.cutId})과 일치하지 않습니다.` };
  }
  if (!isValidTimestampMs(input.atMs) || input.atMs < actor.issuedAtMs - CLOCK_SKEW_MS || input.atMs >= actor.expiresAtMs) {
    return { ok: false, state, error: "전이 요청 시각(atMs)이 유효하지 않거나 토큰 만료 범위를 벗어났습니다." };
  }

  const allowedFrom = ALLOWED_FROM_STATUS[input.action];
  if (!allowedFrom || !allowedFrom.has(state.status)) {
    return { ok: false, state, error: `현재 상태(${state.status})에서는 ${input.action} 전이를 수행할 수 없습니다.` };
  }

  const openBlocking = resolveStrictBlockingCount(state.cutId, input.threads, input.openBlockingPinCount);
  if (openBlocking === null) {
    return { ok: false, state, error: "미해결 필수 수정 핀 개수(NaN/음수/비정수)가 유효하지 않아 전이를 차단했습니다." };
  }

  if (input.action === "approve-release") {
    if (SCOPE_RANK[actor.scope] < SCOPE_RANK["director-approve"]) {
      return { ok: false, state, error: "총감독 승인(director-approve) 권한이 없는 링크는 최종 출고를 승인할 수 없습니다." };
    }
    if (openBlocking > 0) {
      return { ok: false, state, error: `미해결 필수 수정 핀 ${openBlocking}건이 남아 승인을 차단했습니다.` };
    }
    if (!SHA256_HEX_RE.test(input.currentChecksumSha256)) {
      return { ok: false, state, error: "승인 대상 산출물의 SHA-256 체크섬이 유효하지 않습니다." };
    }
    if (input.splitCompare !== undefined) {
      const sc = input.splitCompare;
      if (
        sc.cutId !== state.cutId ||
        !sc.checksumFormatValid ||
        !sc.checksumExpectedMatched ||
        !constantTimeEqualHex(sc.afterStage.checksumSha256, input.currentChecksumSha256)
      ) {
        return { ok: false, state, error: "스플릿 비교 체크섬 검증을 통과하지 않아 총감독 승인을 차단했습니다." };
      }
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

/** 출고 직전 총감독 승인 여부·유효 blocking pin 수·체크섬 일치(승인 후 변조 방지)를 최종 판정한다. */
export function evaluateExportEligibility(
  gate: DirectorApprovalGateState,
  currentAssetChecksumSha256: string,
  openBlockingPinCountOrThreads: number | readonly ReviewPinThread[],
): { readonly allowed: boolean; readonly reasons: readonly string[] } {
  const reasons: string[] = [];
  if (gate.status !== "director-approved" || !gate.exportAllowed) {
    reasons.push("인간 총감독 승인이 완료되지 않아 출고가 차단되었습니다.");
  }
  const blockingCount: number | null =
    typeof openBlockingPinCountOrThreads === "number"
      ? Number.isInteger(openBlockingPinCountOrThreads) && openBlockingPinCountOrThreads >= 0
        ? openBlockingPinCountOrThreads
        : null
      : Array.isArray(openBlockingPinCountOrThreads)
        ? countOpenBlockingPins(openBlockingPinCountOrThreads, gate.cutId)
        : null;
  if (blockingCount === null) {
    reasons.push("blocking pin 집계값이 유효하지 않아(NaN/음수/비정수) 출고를 차단했습니다.");
  } else if (blockingCount > 0) {
    reasons.push(`미해결 필수 수정 핀 ${blockingCount}건이 남아 있습니다.`);
  }
  if (!gate.approvedChecksumSha256 || !SHA256_HEX_RE.test(currentAssetChecksumSha256) || !constantTimeEqualHex(gate.approvedChecksumSha256, currentAssetChecksumSha256)) {
    reasons.push("승인 시점 체크섬과 현재 산출물 해시가 달라 재승인이 필요합니다.");
  }
  return { allowed: reasons.length === 0, reasons };
}

/** 클라이언트 번들에 비밀키를 두지 않는 미리보기용 스플릿·게이트·핀 초기 데이터(토큰 미발급). */
export function createUnsignedPreviewReviewWorkspace(baseTimeMs = 1_780_000_000_000): {
  readonly threads: readonly ReviewPinThread[];
  readonly splitCompare: StageSplitCompareState;
  readonly gate: DirectorApprovalGateState;
} {
  const threads: readonly ReviewPinThread[] = [
    {
      pinId: "pin-cut-02-1",
      cutId: "cut-02",
      x: 0.62,
      y: 0.48,
      category: "anatomy",
      isBlocking: true,
      status: "open",
      messages: [
        {
          messageId: "pin-cut-02-1-msg-1",
          authorId: "director-han-01",
          authorName: "한지윤 총감독",
          body: "찻잔 손잡이를 쥔 오른손 검지 각도를 5도 정도 완화해 주세요.",
          createdAtMs: baseTimeMs,
        },
      ],
    },
  ];
  const beforeStage: StageSnapshotVersion = {
    stage: "bg3d-layout", revisionLabel: "3D 무대 배치 기준본", checksumSha256: sha256Hex("ep-01:cut-02:bg3d-layout:baseline"),
    generatedBy: "human", summaryNote: "카페 창가 3D 프러스텀 및 Depth/Normal 패스 추출 완료",
  };
  const afterStage: StageSnapshotVersion = {
    stage: "line-color", revisionLabel: "부분 패치 반영 채색본", checksumSha256: sha256Hex("ep-01:cut-02:line-color:patched"),
    generatedBy: "ai-assisted", summaryNote: "오른손 영역 비파괴 부분 패치 및 셀 3단 채색 적용",
  };
  const splitCompare = createStageSplitCompare("cut-02", beforeStage, afterStage, 0.5);
  const gate = createDirectorApprovalGate({ episodeId: "ep-01-rainy-atelier", cutId: "cut-02", containsAiDraft: true, threads });
  return { threads, splitCompare, gate };
}

/** 테스트·로컬 시뮬레이션 전용: 호출자가 명시 주입한 32바이트+ 키로 리뷰 워크스페이스를 초기화한다. */
export function createSampleReviewWorkspace(options: {
  readonly signingSecret: string;
  readonly nowMs?: number;
}): {
  readonly baseTimeMs: number;
  readonly link: EphemeralReviewLink;
  readonly revokedLinkIds: ReadonlySet<string>;
  readonly threads: readonly ReviewPinThread[];
  readonly splitCompare: StageSplitCompareState;
  readonly gate: DirectorApprovalGateState;
} {
  const baseTimeMs = options.nowMs ?? 1_780_000_000_000;
  const preview = createUnsignedPreviewReviewWorkspace(baseTimeMs);
  const link = issueEphemeralReviewLink({
    episodeId: "ep-01-rainy-atelier", cutIds: ["cut-01", "cut-02", "cut-03"],
    viewerId: "director-han-01", viewerDisplayName: "한지윤 총감독", scope: "director-approve",
    issuedAtMs: baseTimeMs, ttlMinutes: 120, signingSecret: options.signingSecret, noTrainWatermark: true,
  });
  return {
    baseTimeMs,
    link,
    revokedLinkIds: new Set<string>(),
    threads: preview.threads,
    splitCompare: preview.splitCompare,
    gate: preview.gate,
  };
}
