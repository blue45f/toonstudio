// 법인 결제·세금계산서 장부 전용 타입 + ky 헬퍼.
// 서버 계약: 리포트는 /organizations/:id/corporate-billing/report,
// 세금계산서·법인 결제는 /organizations/:id/tax-invoices·corporate-payments.
// 인증은 공유 클라이언트의 HttpOnly 세션 쿠키만 사용하므로 호출부는
// x-user-id나 브라우저 저장 토큰을 별도로 전달하지 않는다.
import { api } from "@/platform/api";

export type CorporateTaxInvoiceStatus = "issued" | "cancelled";

export type CorporateTaxInvoiceSourceType =
  | "team_subscription_charge"
  | "corporate_payment";

export type CorporatePaymentMethod =
  | "card"
  | "bank_transfer"
  | "postpaid";

export type CorporatePaymentStatus =
  | "pending"
  | "confirmed"
  | "failed"
  | "cancelled";

export interface CorporateTaxInvoice {
  readonly id: string;
  readonly organizationId: string;
  readonly documentNumber: string;
  readonly status: CorporateTaxInvoiceStatus;
  readonly statusLabel: string;
  readonly sourceType: CorporateTaxInvoiceSourceType;
  readonly sourceId: string;
  readonly period: string;
  readonly supplyAmountKrw: number;
  readonly vatAmountKrw: number;
  readonly totalAmountKrw: number;
  readonly currency: string;
  readonly companyName: string;
  /** 마스킹된 사업자등록번호 (`123-45-*****`). */
  readonly businessNumberMasked: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType: string;
  readonly businessCategory: string;
  readonly memo: string;
  readonly issuedBy: string | null;
  readonly issuedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string;
  readonly reviewedBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CorporatePayment {
  readonly id: string;
  readonly organizationId: string;
  readonly method: CorporatePaymentMethod;
  readonly methodLabel: string;
  readonly status: CorporatePaymentStatus;
  readonly statusLabel: string;
  readonly isOverdue: boolean;
  readonly amountKrw: number;
  readonly currency: string;
  readonly period: string;
  readonly dueAt: string | null;
  readonly reference: string;
  readonly bankName: string;
  readonly accountHolder: string;
  readonly accountLast4: string;
  readonly adminNote: string;
  readonly createdBy: string | null;
  readonly reviewedBy: string | null;
  readonly confirmedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CorporateBillingReport {
  readonly organizationId: string;
  readonly period: string;
  readonly currency: string;
  readonly teamCharges: {
    readonly count: number;
    readonly totalAmountKrw: number;
    readonly items: readonly {
      readonly orderId: string;
      readonly orderName: string;
      readonly amountKrw: number;
      readonly method: string;
      readonly approvedAt: string | null;
    }[];
  };
  readonly corporatePayments: {
    readonly count: number;
    readonly confirmedAmountKrw: number;
    readonly pendingAmountKrw: number;
  };
  readonly taxInvoices: {
    readonly count: number;
    readonly totalAmountKrw: number;
  };
  readonly postpaidOutstanding: {
    readonly count: number;
    readonly amountKrw: number;
    readonly overdueAmountKrw: number;
  };
  readonly generatedAt: string;
}

export function formatCorporateBillingKrw(amountKrw: number): string {
  return `${amountKrw.toLocaleString("ko-KR")}원`;
}

export function corporatePaymentStatusTone(status: CorporatePaymentStatus): string {
  if (status === "confirmed") return "border-success/30 bg-success-soft/15 text-success";
  if (status === "failed") return "border-danger/35 bg-danger-soft/15 text-danger";
  if (status === "cancelled") return "border-line bg-raised text-fg-3";
  return "border-warning/35 bg-warning-soft/15 text-warning";
}

export function corporateTaxInvoiceStatusTone(status: CorporateTaxInvoiceStatus): string {
  if (status === "issued") return "border-success/30 bg-success-soft/15 text-success";
  return "border-danger/35 bg-danger-soft/15 text-danger";
}

export interface IssueCorporateTaxInvoiceInput {
  readonly sourceType: CorporateTaxInvoiceSourceType;
  readonly sourceId: string;
  readonly companyName: string;
  readonly businessNumber: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType?: string;
  readonly businessCategory?: string;
  readonly memo?: string;
}

export interface CreateCorporatePaymentInput {
  readonly method: CorporatePaymentMethod;
  readonly amountKrw: number;
  readonly period: string;
  readonly reference?: string;
  readonly bankName?: string;
  readonly accountHolder?: string;
  readonly accountLast4?: string;
  readonly dueAt?: string;
}

function orgPath(organizationId: string, suffix: string): string {
  return `/organizations/${encodeURIComponent(organizationId)}${suffix}`;
}

export async function fetchCorporateBillingReport(
  organizationId: string,
  period?: string,
): Promise<CorporateBillingReport> {
  const suffix = period
    ? `/corporate-billing/report?period=${encodeURIComponent(period)}`
    : "/corporate-billing/report";
  return api.get<CorporateBillingReport>(orgPath(organizationId, suffix));
}

export async function fetchCorporateTaxInvoices(
  organizationId: string,
  params?: { status?: CorporateTaxInvoiceStatus },
): Promise<{ items: readonly CorporateTaxInvoice[] }> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  const suffix = query.size > 0 ? `/tax-invoices?${query.toString()}` : "/tax-invoices";
  return api.get<{ items: readonly CorporateTaxInvoice[] }>(
    orgPath(organizationId, suffix),
  );
}

export async function issueCorporateTaxInvoice(
  organizationId: string,
  input: IssueCorporateTaxInvoiceInput,
): Promise<{ invoice: CorporateTaxInvoice }> {
  return api.post<{ invoice: CorporateTaxInvoice }>(
    orgPath(organizationId, "/tax-invoices"),
    input,
  );
}

export async function fetchCorporatePayments(
  organizationId: string,
  params?: { status?: CorporatePaymentStatus; period?: string },
): Promise<{ items: readonly CorporatePayment[] }> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.period) query.set("period", params.period);
  const suffix = query.size > 0
    ? `/corporate-payments?${query.toString()}`
    : "/corporate-payments";
  return api.get<{ items: readonly CorporatePayment[] }>(
    orgPath(organizationId, suffix),
  );
}

export async function createCorporatePayment(
  organizationId: string,
  input: CreateCorporatePaymentInput,
): Promise<{ payment: CorporatePayment }> {
  return api.post<{ payment: CorporatePayment }>(
    orgPath(organizationId, "/corporate-payments"),
    input,
  );
}
