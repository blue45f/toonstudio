/**
 * 외부 이해관계자용 동적 워터마크 스트리밍 뷰어 토큰 발급·검증 엔진(F2·F3·F6·F7·F8 하드닝 적용).
 */

import {
  canonicalizeJsonDeterministic,
  computeHmacSha256Hex,
  computeSha256Hex,
  constantTimeEqualString,
} from "./cockpit-crypto-hmac";
import {
  RoleCockpitError,
  assertIntegerInRange,
  assertRoleCapabilityAuthorized,
  assertSafeIdentifier,
  assertSafeMachineId,
  formatOklchColor,
  isSafeIdentifier,
  isSafeMachineId,
  resolveAuthoritativeActorGrant,
  type ResolveActorGrantFn,
  type StudioSpecializedRoleId,
} from "./role-cockpit-types";

export const MAX_WATERMARK_SESSION_TTL_SECONDS = 86_400;
export const MIN_WATERMARK_SESSION_TTL_SECONDS = 60;
const MIN_SIGNING_SECRET_LENGTH = 16;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const FINGERPRINT_HEX_PATTERN = /^[0-9a-f]{24}$/u;

export interface WatermarkOverlaySpec {
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly viewedAtIso: string;
  readonly sessionFingerprint: string;
  readonly lines: readonly [string, string, string];
  readonly diagonalAngleDeg: number;
  readonly opacity: number;
  readonly tileSpacingPx: number;
  readonly colorOklch: string;
}

export interface IssueWatermarkedReviewSessionInput {
  readonly issuerId: string;
  readonly issuerRole: StudioSpecializedRoleId | string;
  readonly resolveActorGrant?: ResolveActorGrantFn;
  readonly sessionId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly nonce: string;
  readonly authoritativeIssuedAtMs: number;
  readonly ttlSeconds: number;
  readonly signingSecret: string;
  readonly requestedAllowSourceDownload?: boolean;
}

export interface WatermarkedReviewSessionToken {
  readonly schemaVersion: "tswm-v1";
  readonly sessionId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly issuerId: string;
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly nonce: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly deliveryMode: "watermarked-tile-stream";
  readonly allowSourceDownload: false;
  readonly drmFlags: {
    readonly disableRightClickSave: true;
    readonly disableClipboardExport: true;
    readonly burnWatermarkIntoTiles: true;
  };
  readonly sessionFingerprint: string;
  readonly watermarkOverlay: WatermarkOverlaySpec;
  readonly signature: string;
  readonly serializedToken: string;
}

export type WatermarkRevocationCheckFn = (sessionId: string) => boolean;
export type WatermarkNonceConsumeFn = (
  sessionId: string,
  nonce: string,
  viewerBinding: string,
) => boolean;

export interface VerifyWatermarkedReviewSessionInput {
  readonly token: WatermarkedReviewSessionToken;
  readonly signingSecret: string;
  readonly authoritativeNowMs: number;
  /** F3: 작품·회차·수신자 3중 스코프는 필수 검증 대상이다. */
  readonly expectedTitleId: string;
  readonly expectedEpisodeId: string;
  readonly expectedRecipientId: string;
  /** F6: 명시적 회수 검사 함수 또는 회수 목록 배열 중 하나 이상 필수. */
  readonly isRevoked?: WatermarkRevocationCheckFn;
  readonly revokedSessionIds?: readonly string[];
  /** F6: 일회용 논스 소비·뷰어 바인딩 재사용 차단 가드. */
  readonly consumeNonce?: WatermarkNonceConsumeFn;
  readonly viewerBinding?: string;
  readonly requireReplayGuard?: boolean;
  readonly maxClockSkewMs?: number;
}

export type WatermarkVerificationReasonCode =
  | "VALID"
  | "INVALID_SECRET"
  | "INVALID_SERVER_TIME"
  | "POLICY_TAMPERED"
  | "REVOCATION_UNAVAILABLE"
  | "SESSION_REVOKED"
  | "SESSION_REPLAYED"
  | "SCOPE_MISMATCH"
  | "TTL_POLICY_VIOLATION"
  | "TOKEN_NOT_YET_VALID"
  | "TOKEN_EXPIRED"
  | "FINGERPRINT_MISMATCH"
  | "SIGNATURE_INVALID";

export interface VerifyWatermarkedReviewSessionResult {
  readonly valid: boolean;
  readonly reasonCode: WatermarkVerificationReasonCode;
  readonly reasonKo: string;
  readonly allowStreamPlayback: boolean;
  readonly allowSourceDownload: false;
  readonly remainingSeconds: number;
  readonly dynamicOverlayForViewer: WatermarkOverlaySpec | null;
}

/** 세션 논스 재사용을 메모리 내에서 차단하는 결정론적 리플레이 가드를 생성한다(F6). */
export function createWatermarkNonceReplayGuard(): {
  readonly consumeNonce: WatermarkNonceConsumeFn;
  readonly hasConsumed: (sessionId: string, nonce: string) => boolean;
} {
  const consumedKeys = new Set<string>();
  return {
    consumeNonce(sessionId: string, nonce: string, viewerBinding: string): boolean {
      if (!isSafeMachineId(sessionId) || !isSafeMachineId(nonce) || !isSafeIdentifier(viewerBinding)) {
        return false;
      }
      const key = `${sessionId}:${nonce}`;
      if (consumedKeys.has(key)) return false;
      consumedKeys.add(key);
      return true;
    },
    hasConsumed(sessionId: string, nonce: string): boolean {
      return consumedKeys.has(`${sessionId}:${nonce}`);
    },
  };
}

function formatUtcIsoFromMs(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

function buildWatermarkOverlay(params: {
  readonly recipientId: string;
  readonly recipientLabel: string;
  readonly authoritativeTimestampMs: number;
  readonly sessionFingerprint: string;
}): WatermarkOverlaySpec {
  const viewedAtIso = formatUtcIsoFromMs(params.authoritativeTimestampMs);
  return Object.freeze({
    recipientId: params.recipientId,
    recipientLabel: params.recipientLabel,
    viewedAtIso,
    sessionFingerprint: params.sessionFingerprint,
    lines: Object.freeze([
      `${params.recipientLabel} (${params.recipientId})`,
      `열람 시각 ${viewedAtIso}`,
      `세션 지문 ${params.sessionFingerprint}`,
    ] as const),
    diagonalAngleDeg: -28,
    opacity: 0.22,
    tileSpacingPx: 260,
    colorOklch: formatOklchColor({ l: 0.34, c: 0.032, h: 215 }, 0.22),
  });
}

function computeSessionFingerprint(params: {
  readonly sessionId: string;
  readonly titleId: string;
  readonly episodeId: string;
  readonly recipientId: string;
  readonly issuedAtMs: number;
  readonly nonce: string;
}): string {
  return computeSha256Hex(
    canonicalizeJsonDeterministic({
      episodeId: params.episodeId,
      issuedAtMs: params.issuedAtMs,
      nonce: params.nonce,
      recipientId: params.recipientId,
      sessionId: params.sessionId,
      titleId: params.titleId,
    }),
  ).slice(0, 24);
}

function isPlainStrictDrmFlags(value: unknown): value is WatermarkedReviewSessionToken["drmFlags"] {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  if (Object.prototype.hasOwnProperty.call(value, "__proto__")) return false;
  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length !== 3) return false;
  const flags = value as Record<string, unknown>;
  return (
    flags.disableRightClickSave === true &&
    flags.disableClipboardExport === true &&
    flags.burnWatermarkIntoTiles === true
  );
}

function buildWatermarkSignedPayload(token: Pick<
  WatermarkedReviewSessionToken,
  | "schemaVersion"
  | "sessionId"
  | "titleId"
  | "episodeId"
  | "issuerId"
  | "recipientId"
  | "recipientLabel"
  | "nonce"
  | "issuedAtMs"
  | "expiresAtMs"
  | "deliveryMode"
  | "sessionFingerprint"
> & {
  readonly allowSourceDownload: boolean;
  readonly drmFlags: {
    readonly disableRightClickSave: boolean;
    readonly disableClipboardExport: boolean;
    readonly burnWatermarkIntoTiles: boolean;
  };
}): string {
  return canonicalizeJsonDeterministic({
    allowSourceDownload: token.allowSourceDownload,
    deliveryMode: token.deliveryMode,
    drmFlags: {
      burnWatermarkIntoTiles: token.drmFlags.burnWatermarkIntoTiles,
      disableClipboardExport: token.drmFlags.disableClipboardExport,
      disableRightClickSave: token.drmFlags.disableRightClickSave,
    },
    episodeId: token.episodeId,
    expiresAtMs: token.expiresAtMs,
    issuedAtMs: token.issuedAtMs,
    issuerId: token.issuerId,
    nonce: token.nonce,
    recipientId: token.recipientId,
    recipientLabel: token.recipientLabel,
    schemaVersion: token.schemaVersion,
    sessionFingerprint: token.sessionFingerprint,
    sessionId: token.sessionId,
    titleId: token.titleId,
  });
}

/** 원본 다운로드를 원천 차단하고 동적 워터마크 오버레이가 바인딩된 스트리밍 검수 토큰을 발급한다. */
export function issueWatermarkedReviewSession(
  input: IssueWatermarkedReviewSessionInput,
): WatermarkedReviewSessionToken {
  const grant = resolveAuthoritativeActorGrant({
    actorId: input.issuerId,
    claimedRole: input.issuerRole,
    resolveActorGrant: input.resolveActorGrant,
  });
  assertRoleCapabilityAuthorized({
    actorId: grant.actorId,
    roleId: grant.roleId,
    capability: "issue-watermark-review-token",
  });
  if (input.requestedAllowSourceDownload === true) {
    throw new RoleCockpitError(
      "WATERMARK_POLICY_VIOLATION",
      "외부 이해관계자 검수 세션에서는 원본 파일 다운로드를 허용할 수 없습니다.",
    );
  }
  if (typeof input.signingSecret !== "string" || input.signingSecret.trim().length < MIN_SIGNING_SECRET_LENGTH) {
    throw new RoleCockpitError(
      "WATERMARK_POLICY_VIOLATION",
      `서명 비밀키는 최소 ${MIN_SIGNING_SECRET_LENGTH}자 이상이어야 합니다.`,
    );
  }

  const issuerId = grant.actorId;
  const sessionId = assertSafeMachineId(input.sessionId, "sessionId");
  const titleId = assertSafeMachineId(input.titleId, "titleId");
  const episodeId = assertSafeMachineId(input.episodeId, "episodeId");
  const recipientId = assertSafeMachineId(input.recipientId, "recipientId");
  const recipientLabel = assertSafeIdentifier(input.recipientLabel, "recipientLabel");
  const nonce = assertSafeMachineId(input.nonce, "nonce");
  const issuedAtMs = assertIntegerInRange(input.authoritativeIssuedAtMs, "authoritativeIssuedAtMs", 1_000_000_000_000, 9_999_999_999_999);
  const ttlSeconds = assertIntegerInRange(input.ttlSeconds, "ttlSeconds", MIN_WATERMARK_SESSION_TTL_SECONDS, MAX_WATERMARK_SESSION_TTL_SECONDS);
  const expiresAtMs = issuedAtMs + ttlSeconds * 1000;
  const sessionFingerprint = computeSessionFingerprint({ sessionId, titleId, episodeId, recipientId, issuedAtMs, nonce });
  const drmFlags = Object.freeze({
    disableRightClickSave: true as const,
    disableClipboardExport: true as const,
    burnWatermarkIntoTiles: true as const,
  });

  const payloadString = buildWatermarkSignedPayload({
    schemaVersion: "tswm-v1",
    sessionId,
    titleId,
    episodeId,
    issuerId,
    recipientId,
    recipientLabel,
    nonce,
    issuedAtMs,
    expiresAtMs,
    deliveryMode: "watermarked-tile-stream",
    allowSourceDownload: false,
    drmFlags,
    sessionFingerprint,
  });
  const signature = computeHmacSha256Hex(input.signingSecret, payloadString);

  return Object.freeze({
    schemaVersion: "tswm-v1",
    sessionId,
    titleId,
    episodeId,
    issuerId,
    recipientId,
    recipientLabel,
    nonce,
    issuedAtMs,
    expiresAtMs,
    deliveryMode: "watermarked-tile-stream",
    allowSourceDownload: false,
    drmFlags,
    sessionFingerprint,
    watermarkOverlay: buildWatermarkOverlay({
      recipientId,
      recipientLabel,
      authoritativeTimestampMs: issuedAtMs,
      sessionFingerprint,
    }),
    signature,
    serializedToken: `tswm1.${sessionId}.${signature}`,
  });
}

function rejectWatermarkSession(
  reasonCode: Exclude<WatermarkVerificationReasonCode, "VALID">,
  reasonKo: string,
): VerifyWatermarkedReviewSessionResult {
  return Object.freeze({
    valid: false,
    reasonCode,
    reasonKo,
    allowStreamPlayback: false,
    allowSourceDownload: false,
    remainingSeconds: 0,
    dynamicOverlayForViewer: null,
  });
}

/** 서버 권위 시각·필수 3중 스코프·회수·리플레이·HMAC 서명을 Fail-Closed 검증한다(F3·F6·F7). */
export function verifyWatermarkedReviewSession(
  input: VerifyWatermarkedReviewSessionInput,
): VerifyWatermarkedReviewSessionResult {
  try {
    if (!input || typeof input !== "object") {
      return rejectWatermarkSession("POLICY_TAMPERED", "검증 요청 페이로드가 비어 있어 차단했습니다.");
    }
    if (typeof input.signingSecret !== "string" || input.signingSecret.trim().length < MIN_SIGNING_SECRET_LENGTH) {
      return rejectWatermarkSession("INVALID_SECRET", "검증 서명 키가 유효하지 않아 열람을 차단했습니다.");
    }
    if (
      typeof input.authoritativeNowMs !== "number" ||
      !Number.isInteger(input.authoritativeNowMs) ||
      input.authoritativeNowMs < 1_000_000_000_000
    ) {
      return rejectWatermarkSession("INVALID_SERVER_TIME", "서버 권위 시각이 유효하지 않아 스트리밍 열람을 차단했습니다.");
    }
    const maxSkewMs =
      input.maxClockSkewMs === undefined
        ? 5_000
        : Number.isFinite(input.maxClockSkewMs) && input.maxClockSkewMs >= 0 && input.maxClockSkewMs <= 60_000
          ? input.maxClockSkewMs
          : -1;
    if (maxSkewMs < 0) {
      return rejectWatermarkSession("INVALID_SERVER_TIME", "허용 시계 오차 범위가 잘못되었습니다.");
    }

    const token = input.token;
    if (
      !token ||
      typeof token !== "object" ||
      token.schemaVersion !== "tswm-v1" ||
      token.allowSourceDownload !== false ||
      token.deliveryMode !== "watermarked-tile-stream" ||
      !isPlainStrictDrmFlags(token.drmFlags) ||
      !isSafeMachineId(token.issuerId) ||
      !isSafeMachineId(token.sessionId) ||
      !isSafeMachineId(token.titleId) ||
      !isSafeMachineId(token.episodeId) ||
      !isSafeMachineId(token.recipientId) ||
      !isSafeIdentifier(token.recipientLabel) ||
      !isSafeMachineId(token.nonce) ||
      typeof token.signature !== "string" ||
      !SHA256_HEX_PATTERN.test(token.signature) ||
      typeof token.sessionFingerprint !== "string" ||
      !FINGERPRINT_HEX_PATTERN.test(token.sessionFingerprint) ||
      typeof token.serializedToken !== "string" ||
      token.serializedToken.length > 256
    ) {
      return rejectWatermarkSession(
        "POLICY_TAMPERED",
        "다운로드 차단 정책 또는 토큰 메타데이터가 변조되어 열람을 차단했습니다.",
      );
    }

    // F3: 작품·회차·수신자 3중 스코프 필수 엄격 검증
    if (
      !isSafeMachineId(input.expectedTitleId) ||
      !isSafeMachineId(input.expectedEpisodeId) ||
      !isSafeMachineId(input.expectedRecipientId) ||
      token.titleId !== input.expectedTitleId ||
      token.episodeId !== input.expectedEpisodeId ||
      token.recipientId !== input.expectedRecipientId
    ) {
      return rejectWatermarkSession(
        "SCOPE_MISMATCH",
        "요청 작품·회차·수신자 범위가 토큰 서명 스코프와 일치하지 않아 열람을 차단했습니다.",
      );
    }

    // F6: 명시적 회수 검사 필수(미제공 시 Fail-Closed)
    const hasRevocationFn = typeof input.isRevoked === "function";
    const hasRevocationList = Array.isArray(input.revokedSessionIds);
    if (!hasRevocationFn && !hasRevocationList) {
      return rejectWatermarkSession(
        "REVOCATION_UNAVAILABLE",
        "세션 회수 검증기 또는 회수 목록이 제공되지 않아 Fail-Closed로 열람을 차단했습니다.",
      );
    }
    const revokedByFn = hasRevocationFn ? input.isRevoked!(token.sessionId) === true : false;
    const revokedByList = hasRevocationList ? new Set(input.revokedSessionIds).has(token.sessionId) : false;
    if (revokedByFn || revokedByList) {
      return rejectWatermarkSession("SESSION_REVOKED", "PD가 회수한 세션이므로 스트리밍을 차단했습니다.");
    }

    if (
      !Number.isInteger(token.issuedAtMs) ||
      !Number.isInteger(token.expiresAtMs) ||
      token.expiresAtMs <= token.issuedAtMs ||
      token.expiresAtMs - token.issuedAtMs > MAX_WATERMARK_SESSION_TTL_SECONDS * 1000
    ) {
      return rejectWatermarkSession("TTL_POLICY_VIOLATION", "토큰 유효기간 정책이 위반되었습니다.");
    }
    if (input.authoritativeNowMs + maxSkewMs < token.issuedAtMs) {
      return rejectWatermarkSession(
        "TOKEN_NOT_YET_VALID",
        "발급 시각이 서버 기준 시각보다 미래이므로 열람을 차단했습니다.",
      );
    }
    if (input.authoritativeNowMs >= token.expiresAtMs) {
      return rejectWatermarkSession("TOKEN_EXPIRED", "스트리밍 검수 세션이 만료되어 열람을 차단했습니다.");
    }

    const expectedFingerprint = computeSessionFingerprint({
      sessionId: token.sessionId,
      titleId: token.titleId,
      episodeId: token.episodeId,
      recipientId: token.recipientId,
      issuedAtMs: token.issuedAtMs,
      nonce: token.nonce,
    });
    if (!constantTimeEqualString(expectedFingerprint, token.sessionFingerprint)) {
      return rejectWatermarkSession(
        "FINGERPRINT_MISMATCH",
        "세션 지문이 원본 페이로드와 일치하지 않아 열람을 차단했습니다.",
      );
    }

    const expectedSignature = computeHmacSha256Hex(input.signingSecret, buildWatermarkSignedPayload(token));
    const expectedSerialized = `tswm1.${token.sessionId}.${expectedSignature}`;
    if (
      !constantTimeEqualString(expectedSignature, token.signature) ||
      !constantTimeEqualString(expectedSerialized, token.serializedToken)
    ) {
      return rejectWatermarkSession(
        "SIGNATURE_INVALID",
        "HMAC 서명 위변조가 감지되어 스트리밍을 즉시 차단했습니다.",
      );
    }

    // F6: 리플레이 가드(논스 소비)는 서명·만료 검증 통과 후 실행
    if (input.requireReplayGuard === true && typeof input.consumeNonce !== "function") {
      return rejectWatermarkSession(
        "SESSION_REPLAYED",
        "필수 리플레이 방지 가드가 연결되지 않아 열람을 차단했습니다.",
      );
    }
    if (typeof input.consumeNonce === "function") {
      const binding = input.viewerBinding ?? token.recipientId;
      if (!isSafeIdentifier(binding) || input.consumeNonce(token.sessionId, token.nonce, binding) !== true) {
        return rejectWatermarkSession(
          "SESSION_REPLAYED",
          "이미 사용되었거나 재전송된 스트리밍 토큰이므로 열람을 차단했습니다.",
        );
      }
    }

    const remainingSeconds = Math.max(0, Math.floor((token.expiresAtMs - input.authoritativeNowMs) / 1000));
    return Object.freeze({
      valid: true,
      reasonCode: "VALID",
      reasonKo: `정상 검증 완료(잔여 ${remainingSeconds}초, 원본 다운로드 차단 유지).`,
      allowStreamPlayback: true,
      allowSourceDownload: false,
      remainingSeconds,
      dynamicOverlayForViewer: buildWatermarkOverlay({
        recipientId: token.recipientId,
        recipientLabel: token.recipientLabel,
        authoritativeTimestampMs: input.authoritativeNowMs,
        sessionFingerprint: expectedFingerprint,
      }),
    });
  } catch {
    return rejectWatermarkSession(
      "POLICY_TAMPERED",
      "비정상 토큰 구조 또는 직렬화 예외가 감지되어 Fail-Closed로 차단했습니다.",
    );
  }
}
