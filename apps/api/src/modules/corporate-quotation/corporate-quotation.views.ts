/**
 * corporate-quotation.views.ts — 법인 견적서 공개 응답 투영.
 *
 * 서비스가 저장소 기록을 API 응답으로 바꿀 때 쓴다. 사업자등록번호는
 * 여기서 마스킹하고, 만료 여부는 여기서 계산한다.
 */
import {
  CORPORATE_QUOTATION_ITEM_KIND_LABELS,
  CORPORATE_QUOTATION_CONVERSION_TARGET_TYPE_LABELS,
  CORPORATE_QUOTATION_STATUS_LABELS,
  isQuotationExpired,
  maskBusinessNumber,
  quotationEffectiveStatus,
  type CorporateQuotationConversionTargetType,
  type CorporateQuotationEffectiveStatus,
  type CorporateQuotationItemKind,
  type CorporateQuotationStatus,
} from "./corporate-quotation.policy";
import type {
  CorporateQuotationItemRecord,
  CorporateQuotationRecord,
} from "./corporate-quotation.store";

export function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export interface CorporateQuotationItemPublicView {
  readonly id: string;
  readonly kind: CorporateQuotationItemKind;
  readonly kindLabel: string;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
  readonly amountKrw: number;
  readonly sortOrder: number;
}

export interface CorporateQuotationPublicView {
  readonly id: string;
  readonly organizationId: string;
  readonly documentNumber: string;
  readonly status: CorporateQuotationStatus;
  /** 조회용 유효 상태. 발행됨인데 유효기간이 지났으면 만료다. */
  readonly effectiveStatus: CorporateQuotationEffectiveStatus;
  readonly statusLabel: string;
  /** 발행됨 + 유효기간 지남 여부. */
  readonly isExpired: boolean;
  readonly totalAmountKrw: number;
  readonly supplyAmountKrw: number;
  readonly vatAmountKrw: number;
  readonly currency: string;
  readonly companyName: string;
  /** 마스킹된 사업자등록번호 (`123-45-*****`). */
  readonly businessNumberMasked: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType: string;
  readonly businessCategory: string;
  readonly memo: string;
  readonly validUntil: string;
  readonly issuedBy: string | null;
  readonly issuedAt: string | null;
  readonly acceptedBy: string | null;
  readonly acceptedAt: string | null;
  readonly convertedToType: CorporateQuotationConversionTargetType | null;
  readonly convertedToTypeLabel: string | null;
  readonly convertedToId: string | null;
  readonly convertedBy: string | null;
  readonly convertedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string;
  readonly reviewedBy: string | null;
  readonly items: readonly CorporateQuotationItemPublicView[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function projectQuotationItem(
  row: CorporateQuotationItemRecord,
): CorporateQuotationItemPublicView {
  return {
    id: row.id,
    kind: row.kind,
    kindLabel: CORPORATE_QUOTATION_ITEM_KIND_LABELS[row.kind],
    description: row.description,
    quantity: row.quantity,
    unitPriceKrw: row.unitPriceKrw,
    amountKrw: row.amountKrw,
    sortOrder: row.sortOrder,
  };
}

export function projectQuotation(
  record: CorporateQuotationRecord,
  items: readonly CorporateQuotationItemRecord[],
  now: Date = new Date(),
): CorporateQuotationPublicView {
  const effectiveStatus = quotationEffectiveStatus(
    record.status,
    record.validUntil,
    now,
  );
  return {
    id: record.id,
    organizationId: record.organizationId,
    documentNumber: record.documentNumber,
    status: record.status,
    effectiveStatus,
    statusLabel: CORPORATE_QUOTATION_STATUS_LABELS[effectiveStatus],
    isExpired: isQuotationExpired(record.status, record.validUntil, now),
    totalAmountKrw: record.totalAmountKrw,
    supplyAmountKrw: record.supplyAmountKrw,
    vatAmountKrw: record.vatAmountKrw,
    currency: record.currency,
    companyName: record.companyName,
    businessNumberMasked: maskBusinessNumber(record.businessNumber),
    representativeName: record.representativeName,
    address: record.address,
    businessType: record.businessType,
    businessCategory: record.businessCategory,
    memo: record.memo,
    validUntil: record.validUntil.toISOString(),
    issuedBy: record.issuedBy,
    issuedAt: toIso(record.issuedAt),
    acceptedBy: record.acceptedBy,
    acceptedAt: toIso(record.acceptedAt),
    convertedToType: record.convertedToType,
    convertedToTypeLabel: record.convertedToType
      ? CORPORATE_QUOTATION_CONVERSION_TARGET_TYPE_LABELS[record.convertedToType]
      : null,
    convertedToId: record.convertedToId,
    convertedBy: record.convertedBy,
    convertedAt: toIso(record.convertedAt),
    cancelledAt: toIso(record.cancelledAt),
    cancelReason: record.cancelReason,
    reviewedBy: record.reviewedBy,
    items: items.map(projectQuotationItem),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
