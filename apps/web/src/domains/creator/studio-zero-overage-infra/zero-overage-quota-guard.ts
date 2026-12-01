/**
 * 0원 초과과금 Fail-Closed 하드 차단 엔진.
 *
 * - P0-1: 비유한(NaN/Infinity)·음수 수치는 `toSafeNonNegative`로 즉시 차단하고,
 *   모든 한도 검사를 `if (!(projected < limit))` 형태로 강제한다.
 * - P1-5: TURN 허용 프로파일 allowlist(`opus-voice`, `crdt-delta`), 대역폭 상한,
 *   서버 측 최악 예약량 계산, 동시 티켓 상한 및 원자적 예약 원장(즉시 자격 폐기 트리거)을 제공한다.
 * - P2: R2 저장소·Class A·Class B 전 연산에서 `storageClass: "standard"` 명시를 강제하고
 *   누락 또는 Infrequent Access를 차단한다.
 */

import type { BillingSafetyTier } from "./commercial-free-infra-catalog";
import {
  CLOUDFLARE_STUN_URL,
  ONPOD_MONTHLY_CREDIT_CAP_KRW,
  ONPOD_TOTAL_CREDIT_POOL_KRW,
  R2_PROVIDER_IDS,
  TURN_FREE_MONTHLY_GIB,
  TURN_HARD_CUTOFF_GIB,
  TURN_MAX_CRDT_DELTA_KBPS,
  TURN_MAX_OPUS_KBPS,
  TURN_SOFT_ALERT_THRESHOLDS_PERCENT,
  TURN_TICKET_TTL_SECONDS,
  ZERO_OVERAGE_PROVIDER_POLICIES,
  type ProviderQuotaPolicy,
  type QuotaProviderId,
} from "./zero-overage-quota-policies";

export {
  CLOUDFLARE_STUN_URL,
  ONPOD_MONTHLY_CREDIT_CAP_KRW,
  ONPOD_TOTAL_CREDIT_POOL_KRW,
  R2_PROVIDER_IDS,
  TURN_FREE_MONTHLY_GIB,
  TURN_HARD_CUTOFF_GIB,
  TURN_MAX_CRDT_DELTA_KBPS,
  TURN_MAX_OPUS_KBPS,
  TURN_SOFT_ALERT_THRESHOLDS_PERCENT,
  TURN_TICKET_TTL_SECONDS,
  ZERO_OVERAGE_PROVIDER_POLICIES,
  type ProviderQuotaPolicy,
  type QuotaProviderId,
};

/**
 * 유한한 0 이상 숫자만 통과시킨다. NaN·Infinity·음수·비숫자 입력은 null 반환(Fail-Closed).
 */
export function toSafeNonNegative(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

export type TurnAllowedMediaProfile = "opus-voice" | "crdt-delta";
export type TurnMediaProfile = TurnAllowedMediaProfile | "hd-screenshare" | "hd-video";

const TURN_PROFILE_MAX_KBPS: Readonly<Record<TurnAllowedMediaProfile, number>> = Object.freeze({
  "opus-voice": TURN_MAX_OPUS_KBPS,
  "crdt-delta": TURN_MAX_CRDT_DELTA_KBPS,
});

function isAllowedTurnMediaProfile(value: unknown): value is TurnAllowedMediaProfile {
  return value === "opus-voice" || value === "crdt-delta";
}

/**
 * 300초 단기 TURN 티켓 1건의 서버 측 최악 송신 예약량(GiB)을 산출한다.
 * 프로토콜 오버헤드(DTLS/SRTP/TURN Framing 25% 여유)를 반영해 보수적으로 예약한다.
 */
export function computeServerWorstCaseTurnReservationGiB(
  profile: TurnAllowedMediaProfile,
  ttlSeconds = TURN_TICKET_TTL_SECONDS,
): number {
  const safeTtl = toSafeNonNegative(ttlSeconds);
  const effectiveTtl = safeTtl !== null && safeTtl > 0 ? safeTtl : TURN_TICKET_TTL_SECONDS;
  const maxKbps = TURN_PROFILE_MAX_KBPS[profile];
  const bytesPerSecond = (maxKbps * 1000) / 8;
  const overheadMultiplier = 1.25;
  const gib = (bytesPerSecond * effectiveTtl * overheadMultiplier) / (1024 ** 3);
  return Number(gib.toFixed(6));
}

export interface TurnRelayTicketRequest {
  readonly authenticated: boolean;
  readonly stunDirectIceFailed: boolean;
  readonly mediaProfile: TurnMediaProfile | (string & {});
  readonly requestedBitrateKbps?: number;
  readonly graphqlActualUsedGiB: number;
  readonly doReservedGiB: number;
  readonly projectedSessionGiB: number;
}

export interface TurnRelayDecision {
  readonly allowed: boolean;
  readonly statusCode: 200 | 400 | 401 | 403 | 429;
  readonly reasonCode:
    | "STUN_DIRECT_P2P_USED"
    | "TURN_TICKET_ISSUED"
    | "TURN_INVALID_QUOTA_INPUT"
    | "TURN_AUTH_REQUIRED"
    | "TURN_MEDIA_PROFILE_BLOCKED"
    | "TURN_BITRATE_EXCEEDED"
    | "TURN_CONCURRENT_TICKET_LIMIT_REACHED"
    | "TURN_FREE_QUOTA_EXHAUSTED";
  readonly iceServers: readonly string[];
  readonly ticketTtlSeconds: number;
  readonly serverReservedGiB: number;
  readonly effectiveUsedGiB: number;
  readonly utilizationPercent: number;
  readonly hardCutoffGiB: number;
  readonly overageChargeKrw: 0;
  readonly alertLevelPercent: 0 | 50 | 75 | 85;
  readonly triggerCredentialRevocation: boolean;
  readonly fallbackTransport: "stun-direct-p2p" | "stun-p2p-and-do-hibernation-crdt" | "turn-relay-scoped";
  readonly userNoticeKo: string;
}

function resolveTurnAlertLevel(utilizationPercent: number): 0 | 50 | 75 | 85 {
  if (!Number.isFinite(utilizationPercent)) return 85;
  if (!(utilizationPercent < 85)) return 85;
  if (!(utilizationPercent < 75)) return 75;
  if (!(utilizationPercent < 50)) return 50;
  return 0;
}

/** Cloudflare Realtime TURN 5중 Fail-Closed 하드 방어 판정기. */
export function evaluateTurnRelayGuard(request: TurnRelayTicketRequest): TurnRelayDecision {
  const actualGiB = toSafeNonNegative(request.graphqlActualUsedGiB);
  const reservedGiB = toSafeNonNegative(request.doReservedGiB);
  const callerProjectedGiB = toSafeNonNegative(request.projectedSessionGiB);

  if (!request.stunDirectIceFailed) {
    const safeUsed = actualGiB !== null && reservedGiB !== null
      ? Number((actualGiB + reservedGiB).toFixed(4))
      : TURN_HARD_CUTOFF_GIB;
    const util = Number(((safeUsed / TURN_FREE_MONTHLY_GIB) * 100).toFixed(2));
    return {
      allowed: true,
      statusCode: 200,
      reasonCode: "STUN_DIRECT_P2P_USED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      serverReservedGiB: 0,
      effectiveUsedGiB: safeUsed,
      utilizationPercent: util,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent: resolveTurnAlertLevel(util),
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-direct-p2p",
      userNoticeKo: "Cloudflare STUN 직접 P2P 연결을 사용합니다. 무료 릴레이 쿼터를 소모하지 않습니다.",
    };
  }

  // P0-1: 비유한/음수 계량 입력은 즉시 Fail-Closed 차단
  if (actualGiB === null || reservedGiB === null || callerProjectedGiB === null) {
    return {
      allowed: false,
      statusCode: 400,
      reasonCode: "TURN_INVALID_QUOTA_INPUT",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      serverReservedGiB: 0,
      effectiveUsedGiB: TURN_HARD_CUTOFF_GIB,
      utilizationPercent: 100,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent: 85,
      triggerCredentialRevocation: true,
      fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
      userNoticeKo:
        "TURN 사용량 계측 값이 유효하지 않아 초과 과금 방지를 위해 릴레이 티켓 발급을 즉시 차단했습니다.",
    };
  }

  const effectiveUsedGiB = Number((actualGiB + reservedGiB).toFixed(6));
  const currentUtilPercent = Number(((effectiveUsedGiB / TURN_FREE_MONTHLY_GIB) * 100).toFixed(2));

  if (!request.authenticated) {
    return {
      allowed: false,
      statusCode: 401,
      reasonCode: "TURN_AUTH_REQUIRED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      serverReservedGiB: 0,
      effectiveUsedGiB,
      utilizationPercent: currentUtilPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent: resolveTurnAlertLevel(currentUtilPercent),
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
      userNoticeKo: "NAT 우회 TURN 릴레이 티켓은 로그인한 협업 참여자에게만 300초 단위로 발급됩니다.",
    };
  }

  // P1-5: 허용 목록(allowlist) 기반 미디어 프로파일 검증
  if (!isAllowedTurnMediaProfile(request.mediaProfile)) {
    return {
      allowed: false,
      statusCode: 403,
      reasonCode: "TURN_MEDIA_PROFILE_BLOCKED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      serverReservedGiB: 0,
      effectiveUsedGiB,
      utilizationPercent: currentUtilPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent: resolveTurnAlertLevel(currentUtilPercent),
      triggerCredentialRevocation: false,
      fallbackTransport: "stun-direct-p2p",
      userNoticeKo:
        "허용되지 않은 TURN 미디어 프로파일입니다. HD 화면 공유와 영상은 STUN 직접 P2P 전용이며, TURN은 Opus 음성(32kbps 이하)과 CRDT 델타(64kbps 이하)만 허용합니다.",
    };
  }

  // P0-1 & P1-5: 비트레이트 검증(NaN/음수/초과 전부 차단, crdt-delta도 64kbps 상한 적용)
  const maxBitrateKbps = TURN_PROFILE_MAX_KBPS[request.mediaProfile];
  if (request.requestedBitrateKbps !== undefined) {
    const safeBitrate = toSafeNonNegative(request.requestedBitrateKbps);
    if (safeBitrate === null || !(safeBitrate <= maxBitrateKbps)) {
      return {
        allowed: false,
        statusCode: 403,
        reasonCode: "TURN_BITRATE_EXCEEDED",
        iceServers: [CLOUDFLARE_STUN_URL],
        ticketTtlSeconds: 0,
        serverReservedGiB: 0,
        effectiveUsedGiB,
        utilizationPercent: currentUtilPercent,
        hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
        overageChargeKrw: 0,
        alertLevelPercent: resolveTurnAlertLevel(currentUtilPercent),
        triggerCredentialRevocation: false,
        fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
        userNoticeKo:
          `TURN ${request.mediaProfile} 비트레이트 상한(${maxBitrateKbps}kbps)을 초과했거나 유효하지 않은 값입니다.`,
      };
    }
  }

  // P1-5: 호출자 선언값과 서버 측 최악 300초 예약량 중 큰 값을 예약
  const serverWorstCaseGiB = computeServerWorstCaseTurnReservationGiB(request.mediaProfile);
  const serverReservedGiB = Math.max(callerProjectedGiB, serverWorstCaseGiB);
  const projectedTotalGiB = Number((effectiveUsedGiB + serverReservedGiB).toFixed(6));
  const projectedPercent = Number(((projectedTotalGiB / TURN_FREE_MONTHLY_GIB) * 100).toFixed(2));

  // P0-1: !(projected < limit) 형태로 NaN·경계값 Fail-Closed 차단
  if (!(projectedTotalGiB < TURN_HARD_CUTOFF_GIB)) {
    return {
      allowed: false,
      statusCode: 429,
      reasonCode: "TURN_FREE_QUOTA_EXHAUSTED",
      iceServers: [CLOUDFLARE_STUN_URL],
      ticketTtlSeconds: 0,
      serverReservedGiB: 0,
      effectiveUsedGiB,
      utilizationPercent: currentUtilPercent,
      hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
      overageChargeKrw: 0,
      alertLevelPercent: 85,
      triggerCredentialRevocation: true,
      fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
      userNoticeKo:
        "이번 달 무료 TURN 릴레이 안전 한도(850 GiB / 1,000 GiB)에 도달해 추가 과금을 막기 위해 릴레이 발급을 자동 차단했습니다. STUN 직접 P2P와 Durable Objects CRDT 텍스트·캔버스 동기화는 중단 없이 계속 이용할 수 있습니다.",
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    reasonCode: "TURN_TICKET_ISSUED",
    iceServers: [CLOUDFLARE_STUN_URL, "turn:turn.cloudflare.com:3478?transport=udp"],
    ticketTtlSeconds: TURN_TICKET_TTL_SECONDS,
    serverReservedGiB,
    effectiveUsedGiB: projectedTotalGiB,
    utilizationPercent: projectedPercent,
    hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
    overageChargeKrw: 0,
    alertLevelPercent: resolveTurnAlertLevel(Math.max(currentUtilPercent, projectedPercent)),
    triggerCredentialRevocation: false,
    fallbackTransport: "turn-relay-scoped",
    userNoticeKo:
      "직접 P2P 연결이 막힌 방화벽 환경에서 300초 단기 TURN 릴레이(Opus 음성·CRDT 전용)를 연결했습니다.",
  };
}

export interface TurnReservationLedgerOptions {
  readonly maxConcurrentTickets?: number;
  readonly initialGraphqlActualUsedGiB?: number;
  readonly onRevokeCredentials?: (event: {
    readonly effectiveUsedGiB: number;
    readonly reason: string;
    readonly timestampMs: number;
  }) => void;
}

export interface TurnReservationLedger {
  readonly reserveTicket: (
    request: Omit<TurnRelayTicketRequest, "graphqlActualUsedGiB" | "doReservedGiB">,
    ticketId: string,
    nowMs: number,
  ) => TurnRelayDecision;
  readonly syncGraphqlActualUsedGiB: (actualGiB: number, nowMs: number) => {
    readonly effectiveUsedGiB: number;
    readonly revoked: boolean;
  };
  readonly releaseTicket: (ticketId: string) => void;
  readonly getSnapshot: (nowMs: number) => {
    readonly activeTicketCount: number;
    readonly activeReservedGiB: number;
    readonly graphqlActualUsedGiB: number;
    readonly effectiveUsedGiB: number;
    readonly credentialsRevoked: boolean;
  };
}

/**
 * Durable Objects 단일 스레드 트랜잭션 모델을 반영한 원자적 TURN 예약 원장.
 * 동시 티켓 상한을 강제하고, 850 GiB 도달 시 즉시 자격 폐기 콜백을 발동한다.
 */
export function createTurnQuotaReservationLedger(
  options: TurnReservationLedgerOptions = {},
): TurnReservationLedger {
  const maxConcurrentTickets =
    Number.isSafeInteger(options.maxConcurrentTickets) && (options.maxConcurrentTickets ?? 0) > 0
      ? options.maxConcurrentTickets!
      : 500;
  let graphqlActualUsedGiB = toSafeNonNegative(options.initialGraphqlActualUsedGiB ?? 0) ?? TURN_HARD_CUTOFF_GIB;
  let credentialsRevoked = !(graphqlActualUsedGiB < TURN_HARD_CUTOFF_GIB);
  const activeTickets = new Map<string, { readonly reservedGiB: number; readonly expiresAtMs: number }>();

  const purgeExpired = (nowMs: number) => {
    if (!Number.isFinite(nowMs)) return;
    for (const [id, entry] of activeTickets.entries()) {
      if (nowMs >= entry.expiresAtMs) activeTickets.delete(id);
    }
  };

  const sumReserved = (): number => {
    let total = 0;
    for (const entry of activeTickets.values()) total += entry.reservedGiB;
    return Number(total.toFixed(6));
  };

  const triggerRevocationIfNeeded = (reason: string, nowMs: number) => {
    const effective = Number((graphqlActualUsedGiB + sumReserved()).toFixed(6));
    if (!(effective < TURN_HARD_CUTOFF_GIB) && !credentialsRevoked) {
      credentialsRevoked = true;
      options.onRevokeCredentials?.({
        effectiveUsedGiB: effective,
        reason,
        timestampMs: nowMs,
      });
    }
  };

  return {
    reserveTicket(request, ticketId, nowMs) {
      if (!Number.isFinite(nowMs) || !ticketId.trim()) {
        return evaluateTurnRelayGuard({
          ...request,
          graphqlActualUsedGiB: Number.NaN,
          doReservedGiB: Number.NaN,
        });
      }
      purgeExpired(nowMs);
      const activeReservedGiB = sumReserved();
      const currentEffective = Number((graphqlActualUsedGiB + activeReservedGiB).toFixed(6));

      if (request.stunDirectIceFailed && activeTickets.size >= maxConcurrentTickets) {
        return {
          allowed: false,
          statusCode: 429,
          reasonCode: "TURN_CONCURRENT_TICKET_LIMIT_REACHED",
          iceServers: [CLOUDFLARE_STUN_URL],
          ticketTtlSeconds: 0,
          serverReservedGiB: 0,
          effectiveUsedGiB: currentEffective,
          utilizationPercent: Number(((currentEffective / TURN_FREE_MONTHLY_GIB) * 100).toFixed(2)),
          hardCutoffGiB: TURN_HARD_CUTOFF_GIB,
          overageChargeKrw: 0,
          alertLevelPercent: resolveTurnAlertLevel((currentEffective / TURN_FREE_MONTHLY_GIB) * 100),
          triggerCredentialRevocation: false,
          fallbackTransport: "stun-p2p-and-do-hibernation-crdt",
          userNoticeKo: `동시 TURN 릴레이 티켓 상한(${maxConcurrentTickets}건)에 도달했습니다. 잠시 후 다시 시도하거나 직접 P2P로 연결하세요.`,
        };
      }

      const decision = evaluateTurnRelayGuard({
        ...request,
        graphqlActualUsedGiB,
        doReservedGiB: activeReservedGiB,
      });

      if (decision.allowed && decision.reasonCode === "TURN_TICKET_ISSUED") {
        activeTickets.set(ticketId, {
          reservedGiB: decision.serverReservedGiB,
          expiresAtMs: nowMs + TURN_TICKET_TTL_SECONDS * 1000,
        });
        triggerRevocationIfNeeded("RESERVATION_CROSSED_850_GIB", nowMs);
      } else if (decision.triggerCredentialRevocation) {
        credentialsRevoked = true;
        options.onRevokeCredentials?.({
          effectiveUsedGiB: currentEffective,
          reason: decision.reasonCode,
          timestampMs: nowMs,
        });
      }
      return decision;
    },

    syncGraphqlActualUsedGiB(actualGiB, nowMs) {
      const safe = toSafeNonNegative(actualGiB);
      if (safe === null || !Number.isFinite(nowMs)) {
        throw new RangeError("INVALID_GRAPHQL_ACTUAL_GIB");
      }
      purgeExpired(nowMs);
      graphqlActualUsedGiB = safe;
      triggerRevocationIfNeeded("GRAPHQL_SYNC_CROSSED_850_GIB", nowMs);
      return {
        effectiveUsedGiB: Number((graphqlActualUsedGiB + sumReserved()).toFixed(6)),
        revoked: credentialsRevoked,
      };
    },

    releaseTicket(ticketId) {
      activeTickets.delete(ticketId);
    },

    getSnapshot(nowMs) {
      purgeExpired(nowMs);
      const activeReservedGiB = sumReserved();
      return {
        activeTicketCount: activeTickets.size,
        activeReservedGiB,
        graphqlActualUsedGiB,
        effectiveUsedGiB: Number((graphqlActualUsedGiB + activeReservedGiB).toFixed(6)),
        credentialsRevoked,
      };
    },
  };
}

export interface ProviderQuotaUsageSample {
  readonly providerId: QuotaProviderId;
  readonly currentUsed: number;
  readonly requestedDelta?: number;
  readonly storageClass?: "standard" | "infrequent-access";
}

export interface ProviderQuotaGuardDecision {
  readonly providerId: QuotaProviderId;
  readonly labelKo: string;
  readonly billingSafetyTier: BillingSafetyTier;
  readonly decision: "allow" | "degrade-warn" | "hard-block";
  readonly currentUsed: number;
  readonly projectedUsed: number;
  readonly freeLimit: number;
  readonly hardBlockLimit: number;
  readonly utilizationPercent: number;
  readonly overageChargeKrw: 0;
  readonly reasonKo: string;
  readonly fallbackActionKo: string;
}

export function getProviderQuotaPolicy(providerId: QuotaProviderId): ProviderQuotaPolicy {
  const policy = ZERO_OVERAGE_PROVIDER_POLICIES.find((entry) => entry.id === providerId);
  if (!policy) {
    throw new Error(`알 수 없는 쿼터 정책 공급자입니다: ${providerId}`);
  }
  return policy;
}

export function evaluateProviderQuotaGuard(
  sample: ProviderQuotaUsageSample,
): ProviderQuotaGuardDecision {
  const policy = getProviderQuotaPolicy(sample.providerId);
  const safeCurrent = toSafeNonNegative(sample.currentUsed);
  const safeDelta =
    sample.requestedDelta === undefined ? 0 : toSafeNonNegative(sample.requestedDelta);

  // P0-1: 비유한(NaN/Infinity) 또는 음수 사용량·증분은 즉시 Fail-Closed 차단
  if (safeCurrent === null || safeDelta === null) {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "hard-block",
      currentUsed: policy.hardBlockLimit,
      projectedUsed: policy.hardBlockLimit,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent: 100,
      overageChargeKrw: 0,
      reasonKo: `${policy.labelKo} 사용량 계측 값이 유효하지 않아 초과 과금을 막기 위해 자동 차단했습니다.`,
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  const projectedUsed = Number((safeCurrent + safeDelta).toFixed(4));
  const utilizationPercent = Number(((projectedUsed / policy.freeLimit) * 100).toFixed(2));

  // P2: 모든 R2 공급자(storage, Class A, Class B)에서 storageClass: "standard" 필수 강제
  if (R2_PROVIDER_IDS.has(sample.providerId) && sample.storageClass !== "standard") {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "hard-block",
      currentUsed: safeCurrent,
      projectedUsed,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent,
      overageChargeKrw: 0,
      reasonKo:
        "모든 Cloudflare R2 저장소·Class A·Class B 연산에는 storageClass: \"standard\" 명시가 필수입니다. 미지정 또는 Infrequent Access는 즉시 과금 방지를 위해 차단합니다.",
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  if (!(projectedUsed < policy.hardBlockLimit)) {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "hard-block",
      currentUsed: safeCurrent,
      projectedUsed,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent,
      overageChargeKrw: 0,
      reasonKo: `${policy.labelKo} 사용량이 안전 상한(${policy.hardBlockLimit.toLocaleString("en-US")} ${policy.unit} / 무료 ${policy.freeLimit.toLocaleString("en-US")} ${policy.unit})에 도달해 추가 과금을 막기 위해 자동 차단했습니다.`,
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  if (!(projectedUsed < policy.softWarnLimit)) {
    return {
      providerId: policy.id,
      labelKo: policy.labelKo,
      billingSafetyTier: policy.billingSafetyTier,
      decision: "degrade-warn",
      currentUsed: safeCurrent,
      projectedUsed,
      freeLimit: policy.freeLimit,
      hardBlockLimit: policy.hardBlockLimit,
      utilizationPercent,
      overageChargeKrw: 0,
      reasonKo: `${policy.labelKo} 사용량이 경고 기준(${utilizationPercent}%)에 도달했습니다. 캐시 우선·압축 강등 모드로 전환합니다.`,
      fallbackActionKo: policy.fallbackActionKo,
    };
  }

  return {
    providerId: policy.id,
    labelKo: policy.labelKo,
    billingSafetyTier: policy.billingSafetyTier,
    decision: "allow",
    currentUsed: safeCurrent,
    projectedUsed,
    freeLimit: policy.freeLimit,
    hardBlockLimit: policy.hardBlockLimit,
    utilizationPercent,
    overageChargeKrw: 0,
    reasonKo: `${policy.labelKo} 무료 안전 범위(${utilizationPercent}%) 안에서 정상 처리합니다.`,
    fallbackActionKo: policy.fallbackActionKo,
  };
}

export interface ZeroOverageLedgerSummary {
  readonly decisions: readonly ProviderQuotaGuardDecision[];
  readonly blockedCount: number;
  readonly warnedCount: number;
  readonly guaranteedOverageKrw: 0;
  readonly highestUtilizationPercent: number;
}

export function evaluateZeroOverageLedger(
  samples: readonly ProviderQuotaUsageSample[],
): ZeroOverageLedgerSummary {
  const decisions = samples.map((sample) => evaluateProviderQuotaGuard(sample));
  const blockedCount = decisions.filter((item) => item.decision === "hard-block").length;
  const warnedCount = decisions.filter((item) => item.decision === "degrade-warn").length;
  const highestUtilizationPercent = decisions.reduce(
    (max, item) => Math.max(max, item.utilizationPercent),
    0,
  );

  return {
    decisions,
    blockedCount,
    warnedCount,
    guaranteedOverageKrw: 0,
    highestUtilizationPercent,
  };
}
