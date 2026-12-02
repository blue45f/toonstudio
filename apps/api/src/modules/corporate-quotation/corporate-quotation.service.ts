/**
 * corporate-quotation.service.ts — 법인 견적서 장부 서비스.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 이 서비스는
 * 견적서만 다룬다: 조직 소유자·관리자가 품목과 공급받는 자 정보를
 * 적어 초안을 만들고 발행하면, 법인 고객 측(조직 소유자·관리자)이
 * 유효기간 안에 수락한다. 수락된 견적서는 팀 요금제 청구나 법인
 * 결제로 전환할 수 있는 연결 고리를 남긴다. 실제 결제 기록·
 * 세금계산서 발행은 각 장부 모듈의 몫이다.
 *
 * 흐름: 초안 작성 → 발행 → 수락 → 전환 기록.
 * 초안은 품목·공급받는 자 정보·유효기간을 바꿀 수 있고, 발행된
 * 견적서는 바꾸지 않는다. 만료는 저장 상태가 아니라 파생 상태다
 * (발행됨 + 유효기간 지남). 만료된 견적서는 수락할 수 없고,
 * 다시 진행하려면 취소하고 새로 만든다.
 *
 * 전환 대상 검증: 팀 요금제 청구는 결제 완료(DONE)이고 조직
 * 소유인 것만 연결한다. 법인 결제는 확인됨(confirmed)이고 조직
 * 소유인 것만 연결한다. 존재하지 않거나 다른 조직의 대상은
 * 찾지 못한 것으로, 확인되지 않은 법인 결제는 상태 충돌로 거절한다.
 */
import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import { logAuditAction } from "../admin/admin-types";
import {
  CORPORATE_QUOTATION_CURRENCY,
  CORPORATE_QUOTATION_DOCUMENT_PREFIX,
  CORPORATE_QUOTATION_MAX_ITEMS,
  CORPORATE_QUOTATION_MAX_TOTAL_KRW,
  CORPORATE_QUOTATION_MAX_UNIT_PRICE_KRW,
  CORPORATE_QUOTATION_STATUS_LABELS,
  canTransitionQuotationStatus,
  computeQuotationItemAmount,
  isCorporateQuotationConversionTargetType,
  isCorporateQuotationEffectiveStatus,
  isCorporateQuotationItemKind,
  isQuotationExpired,
  isValidBusinessNumber,
  isValidQuotationValidUntil,
  normalizeBusinessNumber,
  splitQuotationAmount,
  sumQuotationItems,
  type CorporateQuotationConversionTargetType,
  type CorporateQuotationItemInput,
  type CorporateQuotationStatus,
} from "./corporate-quotation.policy";
import {
  projectQuotation,
  type CorporateQuotationPublicView,
} from "./corporate-quotation.views";
import {
  createCorporateQuotationId,
  dbCorporateQuotationAdminAccess,
  dbCorporateQuotationChargeSource,
  dbCorporateQuotationOrgAccess,
  dbCorporateQuotationStore,
  type CorporateQuotationAdminAccess,
  type CorporateQuotationChargeSource,
  type CorporateQuotationOrgAccess,
  type CorporateQuotationRecord,
  type CorporateQuotationStore,
} from "./corporate-quotation.store";

export const CORPORATE_QUOTATION_STORE = Symbol("CORPORATE_QUOTATION_STORE");
export const CORPORATE_QUOTATION_CHARGE_SOURCE = Symbol(
  "CORPORATE_QUOTATION_CHARGE_SOURCE",
);
export const CORPORATE_QUOTATION_ORG_ACCESS = Symbol(
  "CORPORATE_QUOTATION_ORG_ACCESS",
);
export const CORPORATE_QUOTATION_ADMIN_ACCESS = Symbol(
  "CORPORATE_QUOTATION_ADMIN_ACCESS",
);

const ORGANIZATION_ID_PATTERN = /^[A-Za-z0-9\-_]{1,100}$/;

const KOREA_UTC_OFFSET_MS = 9 * 60 * 60 * 1_000;

/** 날짜가 속한 한국 시간 기준 `YYYYMM`을 구한다 (문서번호용). */
function quotationDocumentPeriodFor(date: Date): string {
  const korea = new Date(date.getTime() + KOREA_UTC_OFFSET_MS);
  const year = korea.getUTCFullYear();
  const month = String(korea.getUTCMonth() + 1).padStart(2, "0");
  return `${year}${month}`;
}

function requireUserId(userId: string | undefined): string {
  if (!userId?.trim()) throw new ForbiddenException("로그인이 필요합니다.");
  return userId.trim();
}

function requireOrganizationId(organizationId: unknown): string {
  if (typeof organizationId !== "string" || !ORGANIZATION_ID_PATTERN.test(organizationId.trim())) {
    throw new BadRequestException("조직 ID를 확인해 주세요.");
  }
  return organizationId.trim();
}

function boundedString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return 100;
  return Math.min(parsed, 200);
}

interface QuotationCompanyInput {
  companyName: string;
  businessNumber: string;
  representativeName: string;
  address: string;
  businessType: string;
  businessCategory: string;
}

function parseCompanyInput(input: Record<string, unknown>): QuotationCompanyInput {
  const businessNumber = normalizeBusinessNumber(input.businessNumber);
  if (!isValidBusinessNumber(businessNumber)) {
    throw new BadRequestException({
      code: "corporate_quotation_business_number_invalid",
      message: "사업자등록번호를 확인해 주세요. 10자리 숫자와 검사 숫자가 맞아야 해요.",
    });
  }
  const companyName = boundedString(input.companyName, 200);
  const representativeName = boundedString(input.representativeName, 100);
  const address = boundedString(input.address, 300);
  if (!companyName || !representativeName || !address) {
    throw new BadRequestException({
      code: "corporate_quotation_business_info_invalid",
      message: "상호·대표자명·주소를 모두 입력해 주세요.",
    });
  }
  return {
    companyName,
    businessNumber,
    representativeName,
    address,
    businessType: boundedString(input.businessType, 100),
    businessCategory: boundedString(input.businessCategory, 100),
  };
}

function parseItemsInput(input: Record<string, unknown>): CorporateQuotationItemInput[] {
  const raw = input.items;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > CORPORATE_QUOTATION_MAX_ITEMS) {
    throw new BadRequestException({
      code: "corporate_quotation_items_invalid",
      message: `견적 품목은 1개 이상 ${CORPORATE_QUOTATION_MAX_ITEMS}개 이하로 입력해 주세요.`,
    });
  }
  const items: CorporateQuotationItemInput[] = raw.map((entry, index) => {
    const row = entry && typeof entry === "object"
      ? (entry as Record<string, unknown>)
      : {};
    if (!isCorporateQuotationItemKind(row.kind)) {
      throw new BadRequestException({
        code: "corporate_quotation_item_kind_invalid",
        message: `${index + 1}번째 품목 종류를 확인해 주세요.`,
      });
    }
    const description = boundedString(row.description, 200);
    if (!description) {
      throw new BadRequestException({
        code: "corporate_quotation_item_description_invalid",
        message: `${index + 1}번째 품목 설명을 입력해 주세요.`,
      });
    }
    const quantity = Number(row.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10_000) {
      throw new BadRequestException({
        code: "corporate_quotation_item_quantity_invalid",
        message: `${index + 1}번째 품목 수량을 확인해 주세요. 1개 이상 10,000개 이하로 입력해 주세요.`,
      });
    }
    const unitPriceKrw = Number(row.unitPriceKrw);
    if (
      !Number.isSafeInteger(unitPriceKrw) || unitPriceKrw <= 0
      || unitPriceKrw > CORPORATE_QUOTATION_MAX_UNIT_PRICE_KRW
    ) {
      throw new BadRequestException({
        code: "corporate_quotation_item_price_invalid",
        message: `${index + 1}번째 품목 단가를 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.`,
      });
    }
    return {
      kind: row.kind,
      description,
      quantity,
      unitPriceKrw,
    };
  });
  const total = sumQuotationItems(items);
  if (total <= 0 || total > CORPORATE_QUOTATION_MAX_TOTAL_KRW) {
    throw new BadRequestException({
      code: "corporate_quotation_total_invalid",
      message: "견적 총액을 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.",
    });
  }
  return items;
}

function parseValidUntil(input: Record<string, unknown>): Date {
  const raw = input.validUntil;
  const parsed = raw === undefined || raw === null ? null : new Date(String(raw));
  if (!parsed || Number.isNaN(parsed.getTime()) || !isValidQuotationValidUntil(parsed)) {
    throw new BadRequestException({
      code: "corporate_quotation_valid_until_invalid",
      message: "견적 유효기간을 확인해 주세요. 지금보다 뒤이고 365일 이내여야 해요.",
    });
  }
  return parsed;
}

function parseReason(input: unknown): string {
  const reason = boundedString(
    input && typeof input === "object"
      ? (input as Record<string, unknown>).reason
      : "",
    500,
  );
  if (!reason) {
    throw new BadRequestException({
      code: "corporate_quotation_cancel_reason_required",
      message: "견적서 취소 사유를 입력해 주세요.",
    });
  }
  return reason;
}

@Injectable()
export class CorporateQuotationService {
  private readonly store: CorporateQuotationStore;
  private readonly chargeSource: CorporateQuotationChargeSource;
  private readonly orgAccess: CorporateQuotationOrgAccess;
  private readonly adminAccess: CorporateQuotationAdminAccess;

  constructor(
    @Optional() @Inject(CORPORATE_QUOTATION_STORE) store?: CorporateQuotationStore,
    @Optional() @Inject(CORPORATE_QUOTATION_CHARGE_SOURCE) chargeSource?: CorporateQuotationChargeSource,
    @Optional() @Inject(CORPORATE_QUOTATION_ORG_ACCESS) orgAccess?: CorporateQuotationOrgAccess,
    @Optional() @Inject(CORPORATE_QUOTATION_ADMIN_ACCESS) adminAccess?: CorporateQuotationAdminAccess,
  ) {
    this.store = store ?? dbCorporateQuotationStore;
    this.chargeSource = chargeSource ?? dbCorporateQuotationChargeSource;
    this.orgAccess = orgAccess ?? dbCorporateQuotationOrgAccess;
    this.adminAccess = adminAccess ?? dbCorporateQuotationAdminAccess;
  }

  // ── 조직: 견적서 조회 ────────────────────────────────────────────

  async listQuotations(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    query: { status?: unknown; limit?: unknown },
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const effectiveStatus = isCorporateQuotationEffectiveStatus(query.status)
      ? query.status
      : undefined;
    const storedStatus: CorporateQuotationStatus | undefined = effectiveStatus
      && effectiveStatus !== "expired"
      ? effectiveStatus
      : effectiveStatus === "expired"
        ? "issued"
        : undefined;
    const records = await this.store.listQuotations({
      organizationId,
      status: storedStatus,
      limit: parseLimit(query.limit),
    });
    const now = new Date();
    const items = await this.listItemsFor(records);
    return {
      items: records
        .map((record) => projectQuotation(record, items.get(record.id) ?? [], now))
        .filter((view) => !effectiveStatus || view.effectiveStatus === effectiveStatus),
    };
  }

  async getQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    quotationId: string,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const record = await this.requireOwnedQuotation(organizationId, quotationId);
    const items = await this.store.listQuotationItems(record.id);
    return { quotation: projectQuotation(record, items) };
  }

  // ── 조직: 견적서 초안 작성·수정·발행 ─────────────────────────────

  /**
   * 견적서 초안 작성. 조직 소유자·관리자만 할 수 있다.
   * 품목 금액은 서버에서 수량 × 단가로 계산하고 총액은 품목 합계다.
   */
  async createQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireQuotationManager(userId, organizationId);
    const input = body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
    const company = parseCompanyInput(input);
    const items = parseItemsInput(input);
    const validUntil = parseValidUntil(input);
    const total = sumQuotationItems(items);
    const split = splitQuotationAmount(total);
    const now = new Date();
    const documentNumber = `${CORPORATE_QUOTATION_DOCUMENT_PREFIX}-${quotationDocumentPeriodFor(now)}-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const record = await this.store.createQuotation({
      id: createCorporateQuotationId(),
      organizationId,
      documentNumber,
      status: "draft",
      totalAmountKrw: split.totalAmountKrw,
      supplyAmountKrw: split.supplyAmountKrw,
      vatAmountKrw: split.vatAmountKrw,
      currency: CORPORATE_QUOTATION_CURRENCY,
      companyName: company.companyName,
      businessNumber: company.businessNumber,
      representativeName: company.representativeName,
      address: company.address,
      businessType: company.businessType,
      businessCategory: company.businessCategory,
      memo: boundedString(input.memo, 500),
      validUntil,
      issuedBy: null,
      issuedAt: null,
      acceptedBy: null,
      acceptedAt: null,
      convertedToType: null,
      convertedToId: null,
      convertedBy: null,
      convertedAt: null,
      cancelledAt: null,
      cancelReason: "",
      reviewedBy: null,
    }, items.map((item, index) => ({
      ...computeQuotationItemAmount(item),
      sortOrder: index,
    })));
    const storedItems = await this.store.listQuotationItems(record.id);
    void logAuditAction(userId, "CORPORATE_QUOTATION_CREATE", "corporate-quotation", record.id, {
      organizationId,
      documentNumber,
      totalAmountKrw: split.totalAmountKrw,
    });
    return { quotation: projectQuotation(record, storedItems) };
  }

  /**
   * 초안 수정. 발행 전 초안만 바꿀 수 있다. 품목을 통째로 바꾸고
   * 총액·공급가액·부가세를 다시 계산한다.
   */
  async updateQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    quotationId: string,
    body: unknown,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireQuotationManager(userId, organizationId);
    const record = await this.requireOwnedQuotation(organizationId, quotationId);
    if (record.status !== "draft") {
      throw new BadRequestException({
        code: "corporate_quotation_not_editable",
        message: `${CORPORATE_QUOTATION_STATUS_LABELS[record.status]} 상태는 수정할 수 없어요. 초안만 수정할 수 있어요.`,
      });
    }
    const input = body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
    const company = parseCompanyInput(input);
    const items = parseItemsInput(input);
    const validUntil = parseValidUntil(input);
    const total = sumQuotationItems(items);
    const split = splitQuotationAmount(total);
    const updated = await this.store.updateQuotation(record.id, {
      totalAmountKrw: split.totalAmountKrw,
      supplyAmountKrw: split.supplyAmountKrw,
      vatAmountKrw: split.vatAmountKrw,
      companyName: company.companyName,
      businessNumber: company.businessNumber,
      representativeName: company.representativeName,
      address: company.address,
      businessType: company.businessType,
      businessCategory: company.businessCategory,
      memo: boundedString(input.memo, 500),
      validUntil,
    });
    if (!updated) throw new NotFoundException("견적서를 찾을 수 없어요.");
    const storedItems = await this.store.replaceQuotationItems(
      record.id,
      items.map((item, index) => ({
        ...computeQuotationItemAmount(item),
        sortOrder: index,
      })),
    );
    void logAuditAction(userId, "CORPORATE_QUOTATION_UPDATE", "corporate-quotation", record.id, {
      organizationId,
      totalAmountKrw: split.totalAmountKrw,
    });
    return { quotation: projectQuotation(updated, storedItems) };
  }

  /** 견적서 발행. 초안만 발행할 수 있고 발행 시 유효기간이 지나지 않아야 한다. */
  async issueQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    quotationId: string,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireQuotationManager(userId, organizationId);
    const record = await this.requireOwnedQuotation(organizationId, quotationId);
    this.assertTransition(record, "issued");
    if (record.validUntil.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: "corporate_quotation_valid_until_invalid",
        message: "유효기간이 지난 견적서는 발행할 수 없어요. 유효기간을 바꾸고 다시 발행해 주세요.",
      });
    }
    const updated = await this.store.updateQuotation(record.id, {
      status: "issued",
      issuedBy: userId,
      issuedAt: new Date(),
    });
    if (!updated) throw new NotFoundException("견적서를 찾을 수 없어요.");
    const items = await this.store.listQuotationItems(record.id);
    void logAuditAction(userId, "CORPORATE_QUOTATION_ISSUE", "corporate-quotation", record.id, {
      organizationId,
      documentNumber: record.documentNumber,
    });
    return { quotation: projectQuotation(updated, items) };
  }

  /**
   * 견적서 수락. 법인 고객 측(조직 소유자·관리자)이 발행된 견적서를
   * 유효기간 안에 수락한다. 수락은 구매로 이어지는 확약이며,
   * 수락된 견적서만 팀 요금제 청구·법인 결제로 전환할 수 있다.
   */
  async acceptQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    quotationId: string,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireQuotationManager(userId, organizationId);
    const record = await this.requireOwnedQuotation(organizationId, quotationId);
    this.assertTransition(record, "accepted");
    if (isQuotationExpired(record.status, record.validUntil)) {
      throw new BadRequestException({
        code: "corporate_quotation_expired",
        message: "유효기간이 지난 견적서는 수락할 수 없어요. 새로 견적을 받아 주세요.",
      });
    }
    const updated = await this.store.updateQuotation(record.id, {
      status: "accepted",
      acceptedBy: userId,
      acceptedAt: new Date(),
    });
    if (!updated) throw new NotFoundException("견적서를 찾을 수 없어요.");
    const items = await this.store.listQuotationItems(record.id);
    void logAuditAction(userId, "CORPORATE_QUOTATION_ACCEPT", "corporate-quotation", record.id, {
      organizationId,
      documentNumber: record.documentNumber,
      totalAmountKrw: record.totalAmountKrw,
    });
    return { quotation: projectQuotation(updated, items) };
  }

  /** 견적서 취소. 초안·발행됨만 취소할 수 있고 사유가 필수다. */
  async cancelQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    quotationId: string,
    input: unknown,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireQuotationManager(userId, organizationId);
    const record = await this.requireOwnedQuotation(organizationId, quotationId);
    const reason = parseReason(input);
    return this.cancelRecord(record, userId, reason, "CORPORATE_QUOTATION_CANCEL");
  }

  /**
   * 수락된 견적서를 팀 요금제 청구나 법인 결제로 전환한다.
   * 전환은 연결 고리 기록이다. 팀 요금제 청구는 결제 완료(DONE)
   * 이고 조직 소유인 것만 연결하고, 법인 결제는 확인됨(confirmed)
   * 이고 조직 소유인 것만 연결한다. 견적서 1건당 전환 1건만
   * 기록한다.
   */
  async convertQuotation(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    quotationId: string,
    body: unknown,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireQuotationManager(userId, organizationId);
    const record = await this.requireOwnedQuotation(organizationId, quotationId);
    if (record.status !== "accepted") {
      throw new BadRequestException({
        code: "corporate_quotation_not_convertible",
        message: `${CORPORATE_QUOTATION_STATUS_LABELS[record.status]} 상태는 전환할 수 없어요. 수락된 견적서만 전환할 수 있어요.`,
      });
    }
    if (record.convertedToId) {
      throw new BadRequestException({
        code: "corporate_quotation_already_converted",
        message: "이 견적서는 이미 전환했어요.",
      });
    }
    const input = body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
    const targetType = input.targetType;
    if (!isCorporateQuotationConversionTargetType(targetType)) {
      throw new BadRequestException({
        code: "corporate_quotation_conversion_target_invalid",
        message: "전환 대상 종류를 확인해 주세요.",
      });
    }
    const targetId = boundedString(input.targetId, 200);
    if (!targetId) {
      throw new BadRequestException({
        code: "corporate_quotation_conversion_target_invalid",
        message: "전환 대상을 확인해 주세요.",
      });
    }
    await this.verifyConversionTarget(organizationId, targetType, targetId);
    const updated = await this.store.updateQuotation(record.id, {
      convertedToType: targetType,
      convertedToId: targetId,
      convertedBy: userId,
      convertedAt: new Date(),
    });
    if (!updated) throw new NotFoundException("견적서를 찾을 수 없어요.");
    const items = await this.store.listQuotationItems(record.id);
    void logAuditAction(userId, "CORPORATE_QUOTATION_CONVERT", "corporate-quotation", record.id, {
      organizationId,
      targetType,
      targetId,
    });
    return {
      quotation: projectQuotation(updated, items),
    };
  }

  private async verifyConversionTarget(
    organizationId: string,
    targetType: CorporateQuotationConversionTargetType,
    targetId: string,
  ): Promise<void> {
    if (targetType === "team_subscription_charge") {
      const charge = await this.chargeSource.getTeamChargeByOrderId(targetId);
      if (!charge || charge.organizationId !== organizationId) {
        throw new NotFoundException("전환 대상이 되는 팀 요금제 청구를 찾을 수 없어요.");
      }
      return;
    }
    const payment = await this.chargeSource.getCorporatePaymentById(targetId);
    if (!payment || payment.organizationId !== organizationId) {
      throw new NotFoundException("전환 대상이 되는 법인 결제를 찾을 수 없어요.");
    }
    if (payment.status !== "confirmed") {
      throw new ConflictException({
        code: "corporate_quotation_conversion_target_not_confirmed",
        message: "확인된 법인 결제만 전환할 수 있어요.",
      });
    }
  }

  // ── 관리자: 견적서 조회·무효화 ───────────────────────────────────

  async listAdminQuotations(
    adminIdValue: string | undefined,
    query: { status?: unknown; organizationId?: unknown; limit?: unknown },
  ) {
    await this.requireAdmin(adminIdValue);
    const effectiveStatus = isCorporateQuotationEffectiveStatus(query.status)
      ? query.status
      : undefined;
    const organizationId = query.organizationId === undefined
      ? undefined
      : requireOrganizationId(query.organizationId);
    const storedStatus: CorporateQuotationStatus | undefined = effectiveStatus
      && effectiveStatus !== "expired"
      ? effectiveStatus
      : effectiveStatus === "expired"
        ? "issued"
        : undefined;
    const records = await this.store.listQuotations({
      organizationId,
      status: storedStatus,
      limit: parseLimit(query.limit),
    });
    const now = new Date();
    const items = await this.listItemsFor(records);
    return {
      items: records
        .map((record) => projectQuotation(record, items.get(record.id) ?? [], now))
        .filter((view) => !effectiveStatus || view.effectiveStatus === effectiveStatus),
    };
  }

  /** 관리자 무효화. 초안·발행됨만 취소할 수 있고 사유가 필수다. */
  async cancelAdminQuotation(
    adminIdValue: string | undefined,
    quotationId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireQuotation(quotationId);
    const reason = parseReason(input);
    return this.cancelRecord(record, adminId, reason, "CORPORATE_QUOTATION_ADMIN_CANCEL");
  }

  // ── 내부 ─────────────────────────────────────────────────────────

  private async listItemsFor(
    records: readonly CorporateQuotationRecord[],
  ): Promise<Map<string, Awaited<ReturnType<CorporateQuotationStore["listQuotationItems"]>>>> {
    const items = new Map<string, Awaited<ReturnType<CorporateQuotationStore["listQuotationItems"]>>>();
    for (const record of records) {
      items.set(record.id, await this.store.listQuotationItems(record.id));
    }
    return items;
  }

  private async cancelRecord(
    record: CorporateQuotationRecord,
    actorId: string,
    reason: string,
    auditAction: string,
  ): Promise<{ quotation: CorporateQuotationPublicView }> {
    this.assertTransition(record, "cancelled");
    const updated = await this.store.updateQuotation(record.id, {
      status: "cancelled",
      cancelledAt: new Date(),
      cancelReason: reason,
      reviewedBy: actorId,
    });
    if (!updated) throw new NotFoundException("견적서를 찾을 수 없어요.");
    const items = await this.store.listQuotationItems(record.id);
    void logAuditAction(actorId, auditAction, "corporate-quotation", record.id, {
      organizationId: record.organizationId,
      documentNumber: record.documentNumber,
      reason,
    });
    return { quotation: projectQuotation(updated, items) };
  }

  private assertTransition(
    record: CorporateQuotationRecord,
    next: CorporateQuotationStatus,
  ): void {
    if (!canTransitionQuotationStatus(record.status, next)) {
      throw new BadRequestException({
        code: "corporate_quotation_invalid_transition",
        message: `${CORPORATE_QUOTATION_STATUS_LABELS[record.status]} 상태는 ${CORPORATE_QUOTATION_STATUS_LABELS[next]}(으)로 바꿀 수 없어요.`,
      });
    }
  }

  private async requireAdmin(userId: string | undefined): Promise<string> {
    const normalized = requireUserId(userId);
    if (!await this.adminAccess.isAdmin(normalized)) {
      throw new ForbiddenException("관리자 권한이 필요해요.");
    }
    return normalized;
  }

  private async requireMember(userId: string, organizationId: string): Promise<string> {
    const role = await this.orgAccess.getRole(userId, organizationId);
    if (!role) throw new NotFoundException("접근 가능한 조직이 없습니다.");
    return role;
  }

  private async requireQuotationManager(userId: string, organizationId: string): Promise<void> {
    const role = await this.orgAccess.getRole(userId, organizationId);
    if (!role) throw new NotFoundException("접근 가능한 조직이 없습니다.");
    if (role !== "owner" && role !== "admin") {
      throw new ForbiddenException("견적서 변경은 조직 소유자나 관리자만 할 수 있어요.");
    }
  }

  private async requireQuotation(
    quotationId: string,
  ): Promise<CorporateQuotationRecord> {
    const record = await this.store.getQuotation(quotationId);
    if (!record) throw new NotFoundException("견적서를 찾을 수 없어요.");
    return record;
  }

  private async requireOwnedQuotation(
    organizationId: string,
    quotationId: string,
  ): Promise<CorporateQuotationRecord> {
    const record = await this.store.getQuotation(quotationId);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException("견적서를 찾을 수 없어요.");
    }
    return record;
  }
}
