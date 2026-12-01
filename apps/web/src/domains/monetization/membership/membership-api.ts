/**
 * membership-api.ts
 *
 * 멤버십 구독 결제를 기존 커머스 인프라(`/commerce`)로 처리하는 클라이언트.
 * 팀 요금제 월 구독(정기결제)은 Toss 빌링키 기반으로 서버에서 과금하며,
 * 이 모듈은 주문 생성·승인 계약과 팀 구독 상태 조회를 정의하고 실패를 명확히 전달한다.
 */
import { api } from "@/platform/api";

export interface MembershipSubscriptionOrderRequest {
  readonly tierId: string;
  readonly creatorId: string;
  readonly monthlyPriceKrw: number;
  readonly requestId: string;
}

export interface MembershipSubscriptionOrder {
  readonly orderId: string;
  readonly tierId: string;
  readonly monthlyPriceKrw: number;
  readonly currency: "KRW";
  readonly paymentKey: string | null;
  /** true면 즉시 승인 후 구독 개시, false면 별도 승인 단계 필요. */
  readonly checkoutEnabled: boolean;
  readonly disabledReason: string | null;
  /** 정기결제(빌링키) 과금이 가능한지. true면 매월 자동으로 과금되고, false면 단건 결제만 가능하다. */
  readonly recurringSupported: boolean;
}

/** 팀 요금제 정기결제 구독 상태. 빌링키는 서버에만 있고 이 응답에는 포함되지 않는다. */
export type TeamSubscriptionStatusValue =
  | "none"
  | "active"
  | "past_due"
  | "suspended"
  | "cancelled";

export interface TeamSubscriptionStatus {
  readonly organizationId: string;
  readonly status: TeamSubscriptionStatusValue;
  readonly seatCount: number | null;
  readonly monthlyAmountKrw: number | null;
  readonly failedAttempts: number;
  readonly nextBillingAt: string | null;
  readonly nextRetryAt: string | null;
  readonly lastChargeAt: string | null;
  readonly cancelledAt: string | null;
  readonly recurringSupported: boolean;
  readonly disabledReason: string | null;
}

export interface TeamSubscriptionCharge {
  readonly orderId: string;
  readonly orderName: string;
  readonly amount: number;
  readonly currency: string;
  readonly status: string;
  readonly paymentKey: string | null;
  readonly method: string;
  readonly receiptUrl: string;
  readonly failureCode: string;
  readonly approvedAt: string | null;
  readonly refundedAt: string | null;
  readonly createdAt: string;
}

export function getTeamSubscriptionStatus(
  organizationId: string,
): Promise<TeamSubscriptionStatus> {
  return api.get<TeamSubscriptionStatus>(
    `/team-subscriptions/${encodeURIComponent(organizationId)}`,
  );
}

export function listTeamSubscriptionCharges(
  organizationId: string,
): Promise<{ charges: TeamSubscriptionCharge[] }> {
  return api.get<{ charges: TeamSubscriptionCharge[] }>(
    `/team-subscriptions/${encodeURIComponent(organizationId)}/charges`,
  );
}

export function teamSubscriptionStatusMessage(status: TeamSubscriptionStatus): string {
  switch (status.status) {
    case "active":
      return "팀 구독이 활성화되어 있어요. 매월 자동으로 결제됩니다.";
    case "past_due":
      return "결제에 실패했어요. 재시도 일정에 따라 다시 결제됩니다. 결제 수단을 확인해 주세요.";
    case "suspended":
      return "결제 실패가 반복되어 구독이 중단되었어요. 결제 수단을 바꾼 뒤 다시 시도해 주세요.";
    case "cancelled":
      return "팀 구독이 해지되었어요. 다음 달부터는 결제되지 않습니다.";
    case "none":
    default:
      return status.recurringSupported
        ? "팀 정기결제를 시작하려면 결제 수단을 등록해 주세요."
        : "정기결제가 아직 준비되지 않았어요. 단건 결제로 이용해 주세요.";
  }
}

export function createMembershipSubscriptionOrder(
  input: MembershipSubscriptionOrderRequest,
): Promise<MembershipSubscriptionOrder> {
  return api.post<MembershipSubscriptionOrder>("/commerce/memberships/orders", {
    tierId: input.tierId,
    creatorId: input.creatorId,
    monthlyPriceKrw: input.monthlyPriceKrw,
    requestId: input.requestId,
    acceptedTerms: true,
  });
}

export function confirmMembershipSubscriptionPayment(input: {
  paymentKey: string;
  orderId: string;
  amountKrw: number;
}): Promise<{ orderId: string; status: string }> {
  return api.post<{ orderId: string; status: string }>("/commerce/memberships/confirm", input);
}

export function membershipApiErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return "멤버십 가입 처리 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요.";
}
