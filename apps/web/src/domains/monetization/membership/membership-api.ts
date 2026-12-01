/**
 * membership-api.ts
 *
 * 멤버십 구독 결제를 기존 커머스 인프라(`/commerce`)로 처리하는 클라이언트.
 * 팀 요금제는 사업계획서 티어(개인·팀 5석·팀 15석·제작사)로 운영한다.
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 유료 모드에서는 티어 한도가
 * 적용되고 월 이용료는 장부로만 기록된다. 이 모듈은 팀 구독 상태 조회를
 * 정의하고 실패를 명확히 전달한다.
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

/** 팀 요금제 구독 상태. 실제 결제는 하지 않으므로 결제 키는 이 응답에 없다. */
export type TeamSubscriptionStatusValue =
  | "none"
  | "active"
  | "past_due"
  | "suspended"
  | "cancelled";

/** 사업계획서 요금제 ID. */
export type TeamSubscriptionTierId = "personal" | "team5" | "team15" | "studio";

/** 요금 모드. 무료 모드에서는 요금·한도를 적용하지 않는다. */
export type TeamSubscriptionBillingMode = "free" | "paid";

export interface TeamSubscriptionStatus {
  readonly organizationId: string;
  readonly status: TeamSubscriptionStatusValue;
  readonly tierId: TeamSubscriptionTierId | null;
  readonly tierName: string | null;
  readonly seatCount: number | null;
  readonly monthlyAmountKrw: number | null;
  /** 저장용량 한도(GB). 제작사처럼 고정 값이 없으면 null(별도 협의)이다. */
  readonly storageGb: number | null;
  /** 좌석 수 상한. 제작사처럼 고정 값이 없으면 null(별도 협의)이다. */
  readonly seatCap: number | null;
  readonly billingMode: TeamSubscriptionBillingMode;
  readonly failedAttempts: number;
  readonly nextBillingAt: string | null;
  readonly nextRetryAt: string | null;
  readonly lastChargeAt: string | null;
  readonly cancelledAt: string | null;
  /** 유료 모드에서 월 이용료 장부 기록이 가능한지. 무료 모드면 false다. */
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

export interface TeamSubscriptionTier {
  readonly id: TeamSubscriptionTierId;
  readonly name: string;
  readonly monthlyPriceKrw: number;
  /** 저장용량 한도(GB). 제작사처럼 고정 값이 없으면 null(별도 협의)이다. */
  readonly storageGb: number | null;
  /** 좌석 수 상한. 제작사처럼 고정 값이 없으면 null(별도 협의)이다. */
  readonly seatCap: number | null;
}

export function listTeamSubscriptionTiers(): Promise<{ tiers: TeamSubscriptionTier[] }> {
  return api.get<{ tiers: TeamSubscriptionTier[] }>("/team-subscriptions/tiers");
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

export function assignTeamSubscriptionTier(
  organizationId: string,
  input: { tierId: TeamSubscriptionTierId; seatCount?: number },
): Promise<TeamSubscriptionStatus> {
  return api.post<TeamSubscriptionStatus>(
    `/team-subscriptions/${encodeURIComponent(organizationId)}/tier`,
    input,
  );
}

export function recordTeamSubscriptionLedgerCharge(
  organizationId: string,
): Promise<{ subscription: TeamSubscriptionStatus; charge: TeamSubscriptionCharge }> {
  return api.post<{ subscription: TeamSubscriptionStatus; charge: TeamSubscriptionCharge }>(
    `/team-subscriptions/${encodeURIComponent(organizationId)}/ledger-charge`,
    {},
  );
}

export function setTeamSubscriptionStatus(
  organizationId: string,
  input: { status: "past_due" | "suspended" | "active" },
): Promise<TeamSubscriptionStatus> {
  return api.post<TeamSubscriptionStatus>(
    `/team-subscriptions/${encodeURIComponent(organizationId)}/status`,
    input,
  );
}

export function cancelTeamSubscription(
  organizationId: string,
): Promise<TeamSubscriptionStatus> {
  return api.post<TeamSubscriptionStatus>(
    `/team-subscriptions/${encodeURIComponent(organizationId)}/cancel`,
    {},
  );
}

/** 요금제와 한도를 한 줄로 보여준다. 예: "팀 5석 · 월 29,000원 · 저장용량 80GB · 좌석 5개". */
export function teamSubscriptionTierSummary(status: TeamSubscriptionStatus): string {
  if (!status.tierName || status.monthlyAmountKrw === null) return "요금제를 선택하지 않았어요.";
  const parts = [
    status.tierName,
    `월 ${status.monthlyAmountKrw.toLocaleString("ko-KR")}원`,
  ];
  if (status.storageGb !== null) parts.push(`저장용량 ${status.storageGb}GB`);
  if (status.seatCap !== null) parts.push(`좌석 ${status.seatCap}개`);
  return parts.join(" · ");
}

export function teamSubscriptionStatusMessage(status: TeamSubscriptionStatus): string {
  switch (status.status) {
    case "active":
      return status.billingMode === "paid"
        ? "유료 모드로 운영 중이에요. 월 이용료는 장부로 기록되고 실제 결제는 하지 않아요."
        : "무료 모드로 운영 중이에요. 요금이 부과되지 않아요.";
    case "past_due":
      return "정산이 늦어지고 있어요. 장부 기록을 확인해 주세요.";
    case "suspended":
      return "정산이 반복해서 늦어져 구독이 중단되었어요. 상태를 활성으로 바꾼 뒤 다시 기록해 주세요.";
    case "cancelled":
      return "팀 구독이 해지되었어요. 다음 달부터는 정산하지 않습니다.";
    case "none":
    default:
      return status.billingMode === "paid"
        ? "팀 요금제를 시작하려면 요금제를 선택해 주세요."
        : "무료 모드예요. 요금제를 선택하면 유료 모드에서 적용돼요.";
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
