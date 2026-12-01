/**
 * P1-4 하드닝 CQRS Read-Your-Writes(RYW) 10초 고정 토큰 발급·검증 라우터.
 * - 서버 비밀키(>= 32B) HMAC-SHA-256 + 세션 바인딩 + 상수 시간 비교
 * - `^[1-9]\d*$` 엄격 정수 파싱 (`1e3`, `0x10`, 음수, 소수 거부)
 * - `exp <= now + 30s + skew` 상한 강제
 * - 미확인 복제본 LSN 시 서울 PG17 정본 Fail-Closed 고정
 * - 정적 JSON 샤드도 `staticShardLsn >= token.lsn` 검증 필수
 * - 토큰 만료 + 복제본 지연 시 `staleReadRisk: true` 정직 보고
 */

import {
  constantTimeEqualHex,
  encodeLengthPrefixedFields,
  hmacSha256Hex,
} from "./fastcdc-crypto-primitives";

export const RYW_STICKY_HEADER = "x-toonstudio-ryw-lsn";
export const RYW_STICKY_TTL_MS = 10_000;
export const RYW_MAX_TTL_MS = 30_000;
export const RYW_MIN_SECRET_BYTES = 32;
export const RYW_DEFAULT_CLOCK_SKEW_MS = 2_000;

const TEXT_ENCODER = new TextEncoder();
const STRICT_POSITIVE_INT_RE = /^[1-9]\d*$/u;

export interface IssueRywTokenInput {
  readonly lsn: number;
  readonly sessionId: string;
  readonly serverSecret: string;
  readonly nowMs: number;
  readonly ttlMs?: number;
}

export interface RywStickyToken {
  readonly headerName: typeof RYW_STICKY_HEADER;
  readonly headerValue: string;
  readonly lsn: number;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

export function issueRywStickyToken(input: IssueRywTokenInput): RywStickyToken {
  if (!Number.isSafeInteger(input.lsn) || input.lsn < 1) {
    throw new RangeError("INVALID_RYW_LSN: LSN은 1 이상의 안전한 정수여야 합니다.");
  }
  if (!Number.isSafeInteger(input.nowMs) || input.nowMs < 0) {
    throw new RangeError("INVALID_RYW_NOW_MS: 기준 시각이 유효하지 않습니다.");
  }
  if (!input.sessionId.trim()) {
    throw new RangeError("INVALID_RYW_SESSION_ID: 세션 식별자가 필수입니다.");
  }
  if (TEXT_ENCODER.encode(input.serverSecret).byteLength < RYW_MIN_SECRET_BYTES) {
    throw new RangeError("WEAK_RYW_SERVER_SECRET: 서버 비밀키는 32바이트 이상이어야 합니다.");
  }
  const rawTtl = input.ttlMs ?? RYW_STICKY_TTL_MS;
  if (!Number.isSafeInteger(rawTtl) || rawTtl < 1_000 || rawTtl > RYW_MAX_TTL_MS) {
    throw new RangeError("INVALID_RYW_TTL_MS: TTL은 1,000~30,000ms 범위의 정수여야 합니다.");
  }
  const expiresAtMs = input.nowMs + rawTtl;
  const payload = encodeLengthPrefixedFields([
    "ryw-v2",
    input.sessionId,
    String(input.lsn),
    String(expiresAtMs),
  ]);
  const tag = hmacSha256Hex(input.serverSecret, payload);

  return {
    headerName: RYW_STICKY_HEADER,
    headerValue: `${input.lsn}.${expiresAtMs}.${tag}`,
    lsn: input.lsn,
    issuedAtMs: input.nowMs,
    expiresAtMs,
  };
}

export interface RywReadRouteDecision {
  readonly target: "seoul-onpod-pg17-core" | "static-json-shard" | "edge-d1-turso-replica";
  readonly rywPinned: boolean;
  readonly staleReadRisk: boolean;
  readonly tokenAuthenticated: boolean;
  readonly reasonKo: string;
}

export function routeReadWithRywGuarantee(params: {
  readonly headerValue: string | null | undefined;
  readonly sessionId: string;
  readonly serverSecret: string;
  readonly nowMs: number;
  readonly replicaObservedLsn: number | null | undefined;
  readonly staticShardFresh: boolean;
  readonly staticShardLsn?: number | null;
  readonly maxClockSkewMs?: number;
}): RywReadRouteDecision {
  const skewMs =
    typeof params.maxClockSkewMs === "number"
    && Number.isFinite(params.maxClockSkewMs)
    && params.maxClockSkewMs >= 0
      ? params.maxClockSkewMs
      : RYW_DEFAULT_CLOCK_SKEW_MS;
  const replicaLsnKnown =
    typeof params.replicaObservedLsn === "number"
    && Number.isSafeInteger(params.replicaObservedLsn)
    && params.replicaObservedLsn >= 0;
  const shardLsnKnown =
    typeof params.staticShardLsn === "number"
    && Number.isSafeInteger(params.staticShardLsn)
    && params.staticShardLsn >= 0;

  let authenticatedLsn: number | null = null;
  let tokenExpired = false;

  const raw = params.headerValue?.trim();
  if (
    raw
    && params.sessionId.trim().length > 0
    && TEXT_ENCODER.encode(params.serverSecret).byteLength >= RYW_MIN_SECRET_BYTES
    && Number.isSafeInteger(params.nowMs)
  ) {
    const parts = raw.split(".");
    if (
      parts.length === 3
      && STRICT_POSITIVE_INT_RE.test(parts[0]!)
      && STRICT_POSITIVE_INT_RE.test(parts[1]!)
      && /^[0-9a-f]{64}$/u.test(parts[2]!)
    ) {
      const lsn = Number(parts[0]);
      const expiresAtMs = Number(parts[1]);
      if (Number.isSafeInteger(lsn) && Number.isSafeInteger(expiresAtMs)) {
        const expected = hmacSha256Hex(
          params.serverSecret,
          encodeLengthPrefixedFields(["ryw-v2", params.sessionId, String(lsn), String(expiresAtMs)]),
        );
        const withinMaxExpiryWindow = expiresAtMs <= params.nowMs + RYW_MAX_TTL_MS + skewMs;
        if (constantTimeEqualHex(parts[2]!, expected) && withinMaxExpiryWindow) {
          authenticatedLsn = lsn;
          tokenExpired = params.nowMs > expiresAtMs + skewMs;
        }
      }
    }
  }

  if (authenticatedLsn !== null && !tokenExpired) {
    if (!replicaLsnKnown || params.replicaObservedLsn! < authenticatedLsn) {
      return {
        target: "seoul-onpod-pg17-core",
        rywPinned: true,
        staleReadRisk: false,
        tokenAuthenticated: true,
        reasonKo: !replicaLsnKnown
          ? "복제본 LSN 계측값이 불확실해 Fail-Closed 정책으로 서울 Onpod PG17 정본에서 즉시 읽습니다."
          : `직전 쓰기 LSN(${authenticatedLsn})이 복제본 LSN(${params.replicaObservedLsn})보다 앞서 있어 서울 Onpod PG17 정본에서 즉시 읽습니다.`,
      };
    }
  }

  const shardCaughtUp =
    params.staticShardFresh
    && shardLsnKnown
    && (authenticatedLsn === null || params.staticShardLsn! >= authenticatedLsn);

  if (shardCaughtUp) {
    return {
      target: "static-json-shard",
      rywPinned: false,
      staleReadRisk: false,
      tokenAuthenticated: authenticatedLsn !== null,
      reasonKo: "LSN 검증을 통과한 Static Assets JSON 샤드(/data/api-read-model)에서 15ms 이내로 응답합니다.",
    };
  }

  const staleReadRisk =
    authenticatedLsn !== null
    && tokenExpired
    && (!replicaLsnKnown || params.replicaObservedLsn! < authenticatedLsn);

  return {
    target: "edge-d1-turso-replica",
    rywPinned: false,
    staleReadRisk,
    tokenAuthenticated: authenticatedLsn !== null,
    reasonKo: staleReadRisk
      ? "RYW 10초 고정 토큰이 만료되었고 복제본 LSN이 아직 뒤처져 있어 지연 읽기 위험이 있습니다."
      : "Edge Cache Coalescer(SWR) 및 D1/Turso 읽기 복제본에서 서울 코어 DB를 깨우지 않고 응답합니다.",
  };
}
