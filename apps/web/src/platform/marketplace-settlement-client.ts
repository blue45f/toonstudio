// 마켓 판매자 정산(/api/marketplace/settlements) 전용 타입 + ky 헬퍼.
// 인증은 공유 클라이언트의 HttpOnly 세션 쿠키만 사용하므로 호출부는
// x-user-id나 브라우저 저장 토큰을 별도로 전달하지 않는다.
import { api } from "@/platform/api";

export type MarketplaceSettlementStatus =
  | "pending"
  | "requested"
  | "approved"
  | "paid"
  | "on_hold";

export interface MarketplaceSettlementTotalsByStatus {
  readonly status: MarketplaceSettlementStatus;
  readonly statusLabel: string;
  readonly count: number;
  readonly netAmountKrw: number;
}

export interface MarketplaceSettlementAwaitingPeriod {
  readonly period: string;
  readonly orderCount: number;
  readonly grossAmountKrw: number;
  readonly platformFeeKrw: number;
  readonly netAmountKrw: number;
}

export interface MarketplaceSettlementSummary {
  readonly sellerId: string;
  readonly currency: string;
  readonly totalsByStatus: readonly MarketplaceSettlementTotalsByStatus[];
  readonly awaitingSettlement: readonly MarketplaceSettlementAwaitingPeriod[];
  readonly currentMonth: MarketplaceSettlementAwaitingPeriod;
  readonly generatedAt: string;
}

export interface MarketplaceSettlement {
  readonly id: string;
  readonly sellerId: string;
  readonly period: string;
  readonly status: MarketplaceSettlementStatus;
  readonly statusLabel: string;
  readonly inProgress: boolean;
  readonly grossAmountKrw: number;
  readonly platformFeeKrw: number;
  readonly netAmountKrw: number;
  readonly orderCount: number;
  readonly feeRateNumerator: number;
  readonly feeRateDenominator: number;
  readonly currency: string;
  readonly requestedAt: string | null;
  readonly approvedAt: string | null;
  readonly paidAt: string | null;
  readonly heldAt: string | null;
  readonly holdReason: string;
  readonly payoutReference: string;
  readonly adminNote: string;
  readonly reviewedBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MarketplaceSettlementSale {
  readonly orderId: string;
  readonly orderPublicId: string;
  readonly productId: string;
  readonly productName: string;
  readonly resourceId: string;
  readonly buyerId: string;
  readonly grossAmountKrw: number;
  readonly platformFeeKrw: number;
  readonly netAmountKrw: number;
  readonly approvedAt: string | null;
}

export function formatSettlementKrw(amountKrw: number): string {
  return `${amountKrw.toLocaleString("ko-KR")}원`;
}

export function settlementStatusTone(status: MarketplaceSettlementStatus): string {
  if (status === "paid") return "border-success/30 bg-success-soft/15 text-success";
  if (status === "on_hold") return "border-danger/35 bg-danger-soft/15 text-danger";
  if (status === "requested" || status === "approved") {
    return "border-accent/35 bg-accent-soft/15 text-accent";
  }
  return "border-warning/35 bg-warning-soft/15 text-warning";
}

export async function fetchMarketplaceSettlementSummary(): Promise<MarketplaceSettlementSummary> {
  return api.get<MarketplaceSettlementSummary>("/marketplace/settlements/me/summary");
}

export async function fetchMyMarketplaceSettlements(params?: {
  status?: MarketplaceSettlementStatus;
  period?: string;
}): Promise<{ items: readonly MarketplaceSettlement[] }> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.period) query.set("period", params.period);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return api.get<{ items: readonly MarketplaceSettlement[] }>(
    `/marketplace/settlements/me${suffix}`,
  );
}

export async function fetchMyMarketplaceSettlementSales(period: string): Promise<{
  sellerId: string;
  period: string;
  settlement: MarketplaceSettlement | null;
  totals: Omit<MarketplaceSettlementAwaitingPeriod, "period">;
  items: readonly MarketplaceSettlementSale[];
}> {
  return api.get(
    `/marketplace/settlements/me/sales?period=${encodeURIComponent(period)}`,
  );
}

export async function requestMarketplaceSettlement(
  id: string,
): Promise<{ settlement: MarketplaceSettlement }> {
  return api.post<{ settlement: MarketplaceSettlement }>(
    `/marketplace/settlements/${encodeURIComponent(id)}/request`,
    {},
  );
}

export async function cancelMarketplaceSettlementRequest(
  id: string,
): Promise<{ settlement: MarketplaceSettlement }> {
  return api.post<{ settlement: MarketplaceSettlement }>(
    `/marketplace/settlements/${encodeURIComponent(id)}/cancel-request`,
    {},
  );
}
