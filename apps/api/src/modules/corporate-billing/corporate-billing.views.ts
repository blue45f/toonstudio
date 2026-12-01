/**
 * corporate-billing.views.ts — 법인 결제·세금계산서 공개 응답 투영.
 *
 * 서비스가 저장소 기록을 API 응답으로 바꿀 때 쓴다. 사업자등록번호는
 * 여기서 마스킹하고, 후불 연체 여부는 여기서 계산한다.
 */
import {
  CORPORATE_PAYMENT_METHOD_LABELS,
  CORPORATE_PAYMENT_STATUS_LABELS,
  CORPORATE_TAX_INVOICE_STATUS_LABELS,
  isCorporatePaymentOverdue,
  maskBusinessNumber,
  type CorporatePaymentMethod,
  type CorporatePaymentStatus,
  type CorporateTaxInvoiceSourceType,
  type CorporateTaxInvoiceStatus,
} from "./corporate-billing.policy";
import type {
  CorporatePaymentRecord,
  CorporateTaxInvoiceRecord,
} from "./corporate-billing.store";

export interface CorporateTaxInvoicePublicView {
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

export interface CorporatePaymentPublicView {
  readonly id: string;
  readonly organizationId: string;
  readonly method: CorporatePaymentMethod;
  readonly methodLabel: string;
  readonly status: CorporatePaymentStatus;
  readonly statusLabel: string;
  /** 후불 확인 대기 + 납부기한 지남 여부. */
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

export interface CorporateBillingReportView {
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

export function toIso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

export function projectTaxInvoice(
  record: CorporateTaxInvoiceRecord,
): CorporateTaxInvoicePublicView {
  return {
    id: record.id,
    organizationId: record.organizationId,
    documentNumber: record.documentNumber,
    status: record.status,
    statusLabel: CORPORATE_TAX_INVOICE_STATUS_LABELS[record.status],
    sourceType: record.sourceType,
    sourceId: record.sourceId,
    period: record.period,
    supplyAmountKrw: record.supplyAmountKrw,
    vatAmountKrw: record.vatAmountKrw,
    totalAmountKrw: record.totalAmountKrw,
    currency: record.currency,
    companyName: record.companyName,
    businessNumberMasked: maskBusinessNumber(record.businessNumber),
    representativeName: record.representativeName,
    address: record.address,
    businessType: record.businessType,
    businessCategory: record.businessCategory,
    memo: record.memo,
    issuedBy: record.issuedBy,
    issuedAt: toIso(record.issuedAt),
    cancelledAt: toIso(record.cancelledAt),
    cancelReason: record.cancelReason,
    reviewedBy: record.reviewedBy,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function projectPayment(
  record: CorporatePaymentRecord,
  now: Date = new Date(),
): CorporatePaymentPublicView {
  return {
    id: record.id,
    organizationId: record.organizationId,
    method: record.method,
    methodLabel: CORPORATE_PAYMENT_METHOD_LABELS[record.method],
    status: record.status,
    statusLabel: CORPORATE_PAYMENT_STATUS_LABELS[record.status],
    isOverdue: isCorporatePaymentOverdue(record, now),
    amountKrw: record.amountKrw,
    currency: record.currency,
    period: record.period,
    dueAt: toIso(record.dueAt),
    reference: record.reference,
    bankName: record.bankName,
    accountHolder: record.accountHolder,
    accountLast4: record.accountLast4,
    adminNote: record.adminNote,
    createdBy: record.createdBy,
    reviewedBy: record.reviewedBy,
    confirmedAt: toIso(record.confirmedAt),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
