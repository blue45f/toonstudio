/**
 * studio-credit-refund.ts — 확정(capture)된 AI 크레딧 예약의 자동 환불
 * 오케스트레이션. Nest·DB에 의존하지 않는 순수 모듈이다.
 *
 * 정책 (2026-12-16 기획 결정 4):
 *  - AI 생성(`ai.*` 단가 키)이 결과물을 만들지 못하고 끝났으면, 이미
 *    확정된 차감액을 전액 돌려준다. 예약 단계에서 실패한 작업은 기존
 *    해제(release) 경로가 이미 차감을 무효로 만들므로 여기서 다루지 않는다.
 *  - 마켓 구매(`market.purchase`)는 자동 환불 대상이 아니다. 판매자
 *    정산과 얽혀 있어 관리자 조정으로 복구하는 현행을 유지한다.
 *  - 환불은 새 lot 적립으로 기록한다. 멱등키는 예약 식별자 기준
 *    `refund:<reservationId>`이며, 지갑 원장의 (accountId, sourceKey)
 *    UNIQUE가 중복 환불을 막는다. 같은 실패를 여러 번 조회해도 한 번만
 *    돌려준다.
 *  - 환불 lot 만료일은 원래 차감된 lot 중 가장 늦은 만료일을 따르고,
 *    그 날짜가 이미 지났으면 환불일로부터 90일(활동 보너스와 같은
 *    기준)로 다시 준다. 만료 없는 lot(구매 크레딧)이 섞여 있으면
 *    환불 lot도 만료가 없다.
 */

export const STUDIO_CREDIT_REFUND_SOURCE = "refund" as const;
export const STUDIO_CREDIT_REFUND_FALLBACK_EXPIRY_DAYS = 90;

export interface CapturedStudioCreditReservation {
  readonly id: string;
  readonly userId: string;
  readonly featureKey: string | null;
  readonly capturedAmount: number;
  readonly status: string;
  /** 원래 차감된 lot들의 만료일. 만료 없는 lot은 null로 들어온다. */
  readonly lotExpiresAt: readonly (Date | null)[];
}

export interface StudioCreditRefundGrant {
  readonly userId: string;
  readonly amount: number;
  readonly sourceKey: string;
  readonly sourceRef: string;
  readonly expiresAt: Date | null;
  readonly reason: string;
  readonly metadata: Record<string, unknown>;
}

export interface StudioCreditRefundDeps {
  findReservation(input: {
    userId: string;
    idempotencyKey: string;
  }): Promise<CapturedStudioCreditReservation | null>;
  grantRefund(
    grant: StudioCreditRefundGrant,
  ): Promise<{ granted: boolean }>;
}

export type StudioCreditRefundStatus =
  | "refunded"
  | "already_refunded"
  | "not_captured"
  | "not_ai_feature"
  | "not_found";

export interface StudioCreditRefundResult {
  readonly status: StudioCreditRefundStatus;
  readonly refunded: boolean;
  readonly amount: number;
  readonly reservationId?: string;
}

/** 자동 환불 대상은 AI 생성 단가 키뿐이다. 마켓 구매는 제외한다. */
export function isAutoRefundableCreditFeature(
  featureKey: string | null,
): boolean {
  return typeof featureKey === "string" && featureKey.startsWith("ai.");
}

export function studioCreditRefundSourceKey(reservationId: string): string {
  return `refund:${reservationId}`;
}

export function studioCreditRefundExpiry(
  lotExpiresAt: readonly (Date | null)[],
  now: Date,
): Date | null {
  if (lotExpiresAt.length === 0) return null;
  if (lotExpiresAt.some((value) => value === null)) return null;
  const latest = Math.max(
    ...lotExpiresAt.map((value) => (value as Date).getTime()),
  );
  if (latest > now.getTime()) return new Date(latest);
  return new Date(
    now.getTime()
      + STUDIO_CREDIT_REFUND_FALLBACK_EXPIRY_DAYS * 86_400_000,
  );
}

export async function refundCapturedStudioCredit(
  deps: StudioCreditRefundDeps,
  input: {
    userId: string;
    idempotencyKey: string;
    reason: string;
    metadata?: Record<string, unknown>;
    now?: Date;
  },
): Promise<StudioCreditRefundResult> {
  const reservation = await deps.findReservation({
    userId: input.userId,
    idempotencyKey: input.idempotencyKey,
  });
  if (!reservation) {
    return { status: "not_found", refunded: false, amount: 0 };
  }
  if (!isAutoRefundableCreditFeature(reservation.featureKey)) {
    return {
      status: "not_ai_feature",
      refunded: false,
      amount: 0,
      reservationId: reservation.id,
    };
  }
  if (
    reservation.status !== "captured"
    || !Number.isSafeInteger(reservation.capturedAmount)
    || reservation.capturedAmount <= 0
  ) {
    return {
      status: "not_captured",
      refunded: false,
      amount: 0,
      reservationId: reservation.id,
    };
  }
  const amount = reservation.capturedAmount;
  const granted = await deps.grantRefund({
    userId: reservation.userId,
    amount,
    sourceKey: studioCreditRefundSourceKey(reservation.id),
    sourceRef: reservation.id,
    expiresAt: studioCreditRefundExpiry(
      reservation.lotExpiresAt,
      input.now ?? new Date(),
    ),
    reason: input.reason.slice(0, 240),
    metadata: {
      ...input.metadata,
      refundedReservationId: reservation.id,
      refundedFeatureKey: reservation.featureKey,
    },
  });
  return {
    status: granted.granted ? "refunded" : "already_refunded",
    refunded: granted.granted,
    amount,
    reservationId: reservation.id,
  };
}
