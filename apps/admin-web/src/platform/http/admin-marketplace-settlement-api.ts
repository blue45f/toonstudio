import { adminFetch } from "./admin-console-client";

export type AdminMarketplaceSettlementStatus =
  | "pending"
  | "requested"
  | "approved"
  | "paid"
  | "on_hold";

export interface AdminMarketplaceSettlement {
  readonly id: string;
  readonly sellerId: string;
  readonly period: string;
  readonly status: AdminMarketplaceSettlementStatus;
  readonly statusLabel: string;
  readonly inProgress: boolean;
  readonly orderCount: number;
  readonly grossAmountKrw: number;
  readonly platformFeeKrw: number;
  readonly netAmountKrw: number;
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
  readonly refundDetected?: boolean;
}

export interface AdminMarketplaceSettlementItem {
  readonly id: string;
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
  readonly refundDetected: boolean;
  readonly currentBalanceAmountKrw: number | null;
}

export interface AdminMarketplaceSettlementListResponse {
  readonly items: readonly AdminMarketplaceSettlement[];
}

export interface AdminMarketplaceSettlementDetail {
  readonly settlement: AdminMarketplaceSettlement;
  readonly items: readonly AdminMarketplaceSettlementItem[];
  readonly refundDetected: boolean;
}

export interface AdminMarketplaceSettlementGenerateResult {
  readonly period: string;
  readonly created: readonly AdminMarketplaceSettlement[];
  readonly skipped: readonly { readonly sellerId: string; readonly settlementId: string }[];
  readonly generatedAt: string;
}

export interface AdminMarketplaceSettlementMutationResult {
  readonly settlement: AdminMarketplaceSettlement;
  readonly paymentNote?: string;
}

export interface ListAdminMarketplaceSettlementsParams {
  readonly status?: AdminMarketplaceSettlementStatus;
  readonly period?: string;
  readonly sellerId?: string;
  readonly limit?: number;
}

const SETTLEMENTS_BASE = "/marketplace/settlements";
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidSettlementPeriod(value: string): boolean {
  return PERIOD_PATTERN.test(value.trim());
}

/** KST(UTC+9) 기준 직전 마감 월(`YYYY-MM`)을 반환한다. */
export function getPreviousKstSettlementPeriod(nowMs: number = Date.now()): string {
  const kstDate = new Date(nowMs + 9 * 60 * 60 * 1000);
  let year = kstDate.getUTCFullYear();
  let month = kstDate.getUTCMonth();
  if (month === 0) {
    year -= 1;
    month = 12;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function formatSettlementKrw(amountKrw: number): string {
  return `${Math.round(amountKrw || 0).toLocaleString("ko-KR")}원`;
}

export function isReturnedSettlement(settlement: AdminMarketplaceSettlement): boolean {
  return (
    settlement.status === "pending"
    && (Boolean(settlement.reviewedBy) || settlement.adminNote.trim().length > 0)
  );
}

function postSettlementAction<T>(uid: string, path: string, body: Record<string, unknown>): Promise<T> {
  return adminFetch<T>(path, uid, { method: "POST", body: JSON.stringify(body) });
}

export function listAdminMarketplaceSettlements(
  uid: string,
  params: ListAdminMarketplaceSettlementsParams = {},
  signal?: AbortSignal,
): Promise<AdminMarketplaceSettlementListResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.period?.trim()) query.set("period", params.period.trim());
  if (params.sellerId?.trim()) query.set("sellerId", params.sellerId.trim());
  if (typeof params.limit === "number" && Number.isInteger(params.limit) && params.limit > 0) {
    query.set("limit", String(params.limit));
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return adminFetch<AdminMarketplaceSettlementListResponse>(`${SETTLEMENTS_BASE}${suffix}`, uid, { signal });
}

export function generateAdminMarketplaceSettlements(
  uid: string,
  period: string,
): Promise<AdminMarketplaceSettlementGenerateResult> {
  return postSettlementAction(uid, `${SETTLEMENTS_BASE}/generate`, { period: period.trim() });
}

export function getAdminMarketplaceSettlementDetail(
  uid: string,
  settlementId: string,
  signal?: AbortSignal,
): Promise<AdminMarketplaceSettlementDetail> {
  return adminFetch<AdminMarketplaceSettlementDetail>(
    `${SETTLEMENTS_BASE}/${encodeURIComponent(settlementId)}`,
    uid,
    { signal },
  );
}

export function approveAdminMarketplaceSettlement(
  uid: string,
  settlementId: string,
  input: { readonly note?: string } = {},
): Promise<AdminMarketplaceSettlementMutationResult> {
  return postSettlementAction(
    uid,
    `${SETTLEMENTS_BASE}/${encodeURIComponent(settlementId)}/approve`,
    { note: input.note?.trim() ?? "" },
  );
}

export function returnAdminMarketplaceSettlement(
  uid: string,
  settlementId: string,
  input: { readonly note: string },
): Promise<AdminMarketplaceSettlementMutationResult> {
  return postSettlementAction(
    uid,
    `${SETTLEMENTS_BASE}/${encodeURIComponent(settlementId)}/return`,
    { note: input.note.trim() },
  );
}

export function payAdminMarketplaceSettlement(
  uid: string,
  settlementId: string,
  input: { readonly payoutReference?: string; readonly note?: string } = {},
): Promise<AdminMarketplaceSettlementMutationResult> {
  return postSettlementAction(
    uid,
    `${SETTLEMENTS_BASE}/${encodeURIComponent(settlementId)}/pay`,
    { payoutReference: input.payoutReference?.trim() ?? "", note: input.note?.trim() ?? "" },
  );
}

export function holdAdminMarketplaceSettlement(
  uid: string,
  settlementId: string,
  input: { readonly reason?: string; readonly note?: string },
): Promise<AdminMarketplaceSettlementMutationResult> {
  return postSettlementAction(
    uid,
    `${SETTLEMENTS_BASE}/${encodeURIComponent(settlementId)}/hold`,
    { reason: (input.reason ?? input.note ?? "").trim() },
  );
}

export function releaseAdminMarketplaceSettlement(
  uid: string,
  settlementId: string,
  input: { readonly note?: string } = {},
): Promise<AdminMarketplaceSettlementMutationResult> {
  const note = input.note?.trim();
  return postSettlementAction(
    uid,
    `${SETTLEMENTS_BASE}/${encodeURIComponent(settlementId)}/release`,
    note ? { note } : {},
  );
}
