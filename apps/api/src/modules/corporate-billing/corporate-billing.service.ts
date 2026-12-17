/**
 * corporate-billing.service.ts — 법인 결제·세금계산서 장부 서비스.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 이 서비스는 Toss·PG를
 * 호출하지 않고 국세청 전송도 하지 않는다. 조직 소유자·관리자가
 * 법인카드·계좌이체·후불 결제 기록을 남기면 관리자가 확인하고,
 * 결제 완료된 팀 요금제 청구나 확인된 법인 결제를 근거로
 * 세금계산서 장부를 발행한다. 월별 법인 정산 보고서는 장부를
 * 집계해 보여준다.
 *
 * 흐름: 조직 소유자·관리자 법인 결제 기록(확인 대기) → 관리자
 * 확인(확인됨) → 조직 소유자·관리자 세금계산서 발행 요청 → 발행됨.
 * 세금계산서 취소는 관리자만 사유를 남기고 한다. 후불은 납부기한을
 * 두고 기한이 지나면 연체로 본다.
 *
 * 계좌번호 전체·카드번호는 저장하지 않는다. 사업자등록번호는
 * 응답에서 마스킹한다.
 */
import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import { logAuditAction } from "../admin/admin-types";
import {
  CORPORATE_BILLING_CURRENCY,
  CORPORATE_BILLING_PERIOD_PATTERN,
  CORPORATE_TAX_INVOICE_DOCUMENT_PREFIX,
  CORPORATE_TAX_INVOICE_STATUS_LABELS,
  CORPORATE_PAYMENT_STATUS_LABELS,
  canTransitionCorporatePaymentStatus,
  canTransitionTaxInvoiceStatus,
  corporateBillingPeriodFor,
  corporateBillingPeriodRange,
  currentCorporateBillingPeriod,
  isCorporatePaymentOverdue,
  isCorporatePaymentMethod,
  isCorporatePaymentStatus,
  isCorporateTaxInvoiceSourceType,
  isCorporateTaxInvoiceStatus,
  isValidAccountLast4,
  isValidBusinessNumber,
  normalizeBusinessNumber,
  splitTaxInvoiceAmount,
  taxInvoiceFromSupplyAmount,
  type CorporatePaymentStatus,
  type CorporateTaxInvoiceSourceType,
} from "./corporate-billing.policy";
import {
  projectPayment,
  projectTaxInvoice,
  toIso,
  type CorporateBillingReportView,
} from "./corporate-billing.views";
import {
  createCorporateBillingId,
  dbCorporateBillingAdminAccess,
  dbCorporateBillingChargeSource,
  dbCorporateBillingOrgAccess,
  dbCorporateBillingStore,
  type CorporateBillingAdminAccess,
  type CorporateBillingChargeSource,
  type CorporateBillingOrgAccess,
  type CorporateBillingStore,
  type CorporatePaymentRecord,
  type CorporateTaxInvoiceRecord,
} from "./corporate-billing.store";

export const CORPORATE_BILLING_STORE = Symbol("CORPORATE_BILLING_STORE");
export const CORPORATE_BILLING_CHARGE_SOURCE = Symbol(
  "CORPORATE_BILLING_CHARGE_SOURCE",
);
export const CORPORATE_BILLING_ORG_ACCESS = Symbol(
  "CORPORATE_BILLING_ORG_ACCESS",
);
export const CORPORATE_BILLING_ADMIN_ACCESS = Symbol(
  "CORPORATE_BILLING_ADMIN_ACCESS",
);

const ORGANIZATION_ID_PATTERN = /^[A-Za-z0-9\-_]{1,100}$/;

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

function parsePeriod(value: unknown): string {
  const period = boundedString(value, 7);
  if (!CORPORATE_BILLING_PERIOD_PATTERN.test(period)) {
    throw new BadRequestException({
      code: "corporate_billing_period_invalid",
      message: "보고 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.",
    });
  }
  return period;
}

function parseLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return 100;
  return Math.min(parsed, 200);
}

function parseAmount(value: unknown): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000) {
    throw new BadRequestException({
      code: "corporate_billing_amount_invalid",
      message: "결제 금액을 확인해 주세요. 1원 이상 10억 원 이하로 입력해 주세요.",
    });
  }
  return amount;
}

@Injectable()
export class CorporateBillingService {
  private readonly store: CorporateBillingStore;
  private readonly chargeSource: CorporateBillingChargeSource;
  private readonly orgAccess: CorporateBillingOrgAccess;
  private readonly adminAccess: CorporateBillingAdminAccess;

  constructor(
    @Optional() @Inject(CORPORATE_BILLING_STORE) store?: CorporateBillingStore,
    @Optional() @Inject(CORPORATE_BILLING_CHARGE_SOURCE) chargeSource?: CorporateBillingChargeSource,
    @Optional() @Inject(CORPORATE_BILLING_ORG_ACCESS) orgAccess?: CorporateBillingOrgAccess,
    @Optional() @Inject(CORPORATE_BILLING_ADMIN_ACCESS) adminAccess?: CorporateBillingAdminAccess,
  ) {
    this.store = store ?? dbCorporateBillingStore;
    this.chargeSource = chargeSource ?? dbCorporateBillingChargeSource;
    this.orgAccess = orgAccess ?? dbCorporateBillingOrgAccess;
    this.adminAccess = adminAccess ?? dbCorporateBillingAdminAccess;
  }

  // ── 조직: 월별 법인 정산 보고서 ──────────────────────────────────

  async getReport(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    periodValue: unknown,
  ): Promise<CorporateBillingReportView> {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const period = periodValue === undefined
      ? currentCorporateBillingPeriod()
      : parsePeriod(periodValue);
    const { from, to } = corporateBillingPeriodRange(period);
    const now = new Date();

    const teamCharges = await this.chargeSource.listDoneTeamCharges(
      organizationId,
      from,
      to,
    );
    const payments = await this.store.listPayments({
      organizationId,
      period,
      limit: 200,
    });
    const invoices = await this.store.listTaxInvoices({
      organizationId,
      limit: 200,
    });
    const periodInvoices = invoices.filter((row) => row.period === period);
    const allPayments = await this.store.listPayments({
      organizationId,
      limit: 200,
    });
    const postpaidPending = allPayments.filter(
      (row) => row.method === "postpaid" && row.status === "pending",
    );

    return {
      organizationId,
      period,
      currency: CORPORATE_BILLING_CURRENCY,
      teamCharges: {
        count: teamCharges.length,
        totalAmountKrw: teamCharges.reduce((sum, row) => sum + row.amountKrw, 0),
        items: teamCharges.map((row) => ({
          orderId: row.orderId,
          orderName: row.orderName,
          amountKrw: row.amountKrw,
          method: row.method,
          approvedAt: toIso(row.approvedAt),
        })),
      },
      corporatePayments: {
        count: payments.length,
        confirmedAmountKrw: payments
          .filter((row) => row.status === "confirmed")
          .reduce((sum, row) => sum + row.amountKrw, 0),
        pendingAmountKrw: payments
          .filter((row) => row.status === "pending")
          .reduce((sum, row) => sum + row.amountKrw, 0),
      },
      taxInvoices: {
        count: periodInvoices.length,
        totalAmountKrw: periodInvoices
          .filter((row) => row.status === "issued")
          .reduce((sum, row) => sum + row.totalAmountKrw, 0),
      },
      postpaidOutstanding: {
        count: postpaidPending.length,
        amountKrw: postpaidPending.reduce((sum, row) => sum + row.amountKrw, 0),
        overdueAmountKrw: postpaidPending
          .filter((row) => isCorporatePaymentOverdue(row, now))
          .reduce((sum, row) => sum + row.amountKrw, 0),
      },
      generatedAt: now.toISOString(),
    };
  }

  // ── 조직: 세금계산서 조회·발행 ───────────────────────────────────

  async listTaxInvoices(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    query: { status?: unknown; limit?: unknown },
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const status = isCorporateTaxInvoiceStatus(query.status)
      ? query.status
      : undefined;
    const items = await this.store.listTaxInvoices({
      organizationId,
      status,
      limit: parseLimit(query.limit),
    });
    return { items: items.map(projectTaxInvoice) };
  }

  async getTaxInvoice(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    invoiceId: string,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const record = await this.requireOwnedInvoice(organizationId, invoiceId);
    return { invoice: projectTaxInvoice(record) };
  }

  /**
   * 세금계산서 발행. 조직 소유자·관리자만 할 수 있다.
   * 근거는 결제 완료된 팀 요금제 청구(DONE)나 확인된 법인 결제이며,
   * 근거 1건당 세금계산서 1건만 발행한다. 부가세 포함 총액을
   * 공급가액·부가세로 나눠 발행 상태로 남긴다. 국세청 전송은 하지
   * 않는다 (후속 과제).
   */
  async issueTaxInvoice(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const input = body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
    const sourceType = input.sourceType;
    if (!isCorporateTaxInvoiceSourceType(sourceType)) {
      throw new BadRequestException({
        code: "corporate_billing_invoice_source_invalid",
        message: "세금계산서 근거 종류를 확인해 주세요.",
      });
    }
    const sourceId = boundedString(input.sourceId, 200);
    if (!sourceId) {
      throw new BadRequestException({
        code: "corporate_billing_invoice_source_invalid",
        message: "세금계산서 근거를 확인해 주세요.",
      });
    }
    const businessNumber = normalizeBusinessNumber(input.businessNumber);
    if (!isValidBusinessNumber(businessNumber)) {
      throw new BadRequestException({
        code: "corporate_billing_business_number_invalid",
        message: "사업자등록번호를 확인해 주세요. 10자리 숫자와 검사 숫자가 맞아야 해요.",
      });
    }
    const companyName = boundedString(input.companyName, 200);
    const representativeName = boundedString(input.representativeName, 100);
    const address = boundedString(input.address, 300);
    if (!companyName || !representativeName || !address) {
      throw new BadRequestException({
        code: "corporate_billing_invoice_business_info_invalid",
        message: "상호·대표자명·주소를 모두 입력해 주세요.",
      });
    }

    const source = await this.resolveInvoiceSource(
      organizationId,
      sourceType,
      sourceId,
    );
    const totalAmountKrw = source.amountKrw;
    const existing = await this.store.findTaxInvoiceBySource(
      sourceType,
      sourceId,
    );
    if (existing) {
      throw new BadRequestException({
        code: "corporate_billing_invoice_already_issued",
        message: "이 근거로는 이미 세금계산서를 발행했어요.",
      });
    }
    // 팀 요금제 청구는 부가세 별도 금액이라 공급가액으로 보고,
    // 법인 결제는 부가세 포함 총액으로 본다.
    const split = sourceType === "team_subscription_charge"
      ? taxInvoiceFromSupplyAmount(totalAmountKrw)
      : splitTaxInvoiceAmount(totalAmountKrw);
    const now = new Date();
    const documentNumber = `${CORPORATE_TAX_INVOICE_DOCUMENT_PREFIX}-${corporateBillingPeriodFor(now).replace("-", "")}-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const record = await this.store.createTaxInvoice({
      id: createCorporateBillingId(),
      organizationId,
      documentNumber,
      status: "issued",
      sourceType,
      sourceId,
      period: source.period,
      supplyAmountKrw: split.supplyAmountKrw,
      vatAmountKrw: split.vatAmountKrw,
      totalAmountKrw: split.totalAmountKrw,
      currency: CORPORATE_BILLING_CURRENCY,
      companyName,
      businessNumber,
      representativeName,
      address,
      businessType: boundedString(input.businessType, 100),
      businessCategory: boundedString(input.businessCategory, 100),
      memo: boundedString(input.memo, 500),
      issuedBy: userId,
      issuedAt: now,
      cancelledAt: null,
      cancelReason: "",
      reviewedBy: null,
    });
    void logAuditAction(userId, "CORPORATE_TAX_INVOICE_ISSUE", "corporate-billing", record.id, {
      organizationId,
      documentNumber,
      sourceType,
      sourceId,
      totalAmountKrw: split.totalAmountKrw,
    });
    return { invoice: projectTaxInvoice(record) };
  }

  private async resolveInvoiceSource(
    organizationId: string,
    sourceType: CorporateTaxInvoiceSourceType,
    sourceId: string,
  ): Promise<{ amountKrw: number; period: string }> {
    if (sourceType === "team_subscription_charge") {
      const charge = await this.chargeSource.getTeamChargeByOrderId(sourceId);
      if (!charge || charge.organizationId !== organizationId) {
        throw new NotFoundException("세금계산서 근거가 되는 청구를 찾을 수 없어요.");
      }
      if (!charge.approvedAt) {
        throw new BadRequestException({
          code: "corporate_billing_invoice_source_not_paid",
          message: "결제 완료된 청구만 세금계산서를 발행할 수 있어요.",
        });
      }
      return {
        amountKrw: charge.amountKrw,
        period: corporateBillingPeriodFor(charge.approvedAt),
      };
    }
    const payment = await this.store.getPayment(sourceId);
    if (!payment || payment.organizationId !== organizationId) {
      throw new NotFoundException("세금계산서 근거가 되는 법인 결제를 찾을 수 없어요.");
    }
    if (payment.status !== "confirmed") {
      throw new BadRequestException({
        code: "corporate_billing_invoice_source_not_paid",
        message: "확인된 법인 결제만 세금계산서를 발행할 수 있어요.",
      });
    }
    return { amountKrw: payment.amountKrw, period: payment.period };
  }

  // ── 조직: 법인 결제 조회·기록 ────────────────────────────────────

  async listCorporatePayments(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    query: { status?: unknown; period?: unknown; limit?: unknown },
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const status = isCorporatePaymentStatus(query.status)
      ? query.status
      : undefined;
    const period = query.period === undefined
      ? undefined
      : parsePeriod(query.period);
    const items = await this.store.listPayments({
      organizationId,
      status,
      period,
      limit: parseLimit(query.limit),
    });
    return { items: items.map((row) => projectPayment(row)) };
  }

  async getCorporatePayment(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    paymentId: string,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireMember(userId, organizationId);
    const record = await this.requireOwnedPayment(organizationId, paymentId);
    return { payment: projectPayment(record) };
  }

  /**
   * 법인 결제 기록. 조직 소유자·관리자만 할 수 있다.
   * 실제 송금·카드 승인이 아니라 장부 기록이며 확인 대기로 남는다.
   * 계좌이체는 은행명·예금주·계좌 뒤 4자리를 함께 남기고,
   * 후불은 납부기한이 필수다.
   */
  async createCorporatePayment(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    body: unknown,
  ) {
    const userId = requireUserId(userIdValue);
    const organizationId = requireOrganizationId(organizationIdValue);
    await this.requireBillingManager(userId, organizationId);
    const input = body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
    const method = input.method;
    if (!isCorporatePaymentMethod(method)) {
      throw new BadRequestException({
        code: "corporate_billing_payment_method_invalid",
        message: "법인 결제 방식을 확인해 주세요.",
      });
    }
    const amountKrw = parseAmount(input.amountKrw);
    const period = parsePeriod(input.period);
    // 지난 달 귀속 결제는 정산이 닫혀 있어도 기록할 수 있다.
    // 다음 달 이후 귀속 결제는 기록하지 않는다.
    if (corporateBillingPeriodFor(new Date()) < period) {
      throw new BadRequestException({
        code: "corporate_billing_period_invalid",
        message: "다음 달 이후 귀속 결제는 기록할 수 없어요.",
      });
    }
    const reference = boundedString(input.reference, 200);
    const bankName = boundedString(input.bankName, 100);
    const accountHolder = boundedString(input.accountHolder, 100);
    const accountLast4 = boundedString(input.accountLast4, 4);
    if (method === "bank_transfer") {
      if (!bankName || !accountHolder || !isValidAccountLast4(accountLast4)) {
        throw new BadRequestException({
          code: "corporate_billing_payment_bank_info_invalid",
          message: "계좌이체는 은행명·예금주·계좌 뒤 4자리를 모두 입력해 주세요.",
        });
      }
    } else if (accountLast4 && !isValidAccountLast4(accountLast4)) {
      throw new BadRequestException({
        code: "corporate_billing_payment_bank_info_invalid",
        message: "계좌 뒤 4자리는 숫자 4자리로 입력해 주세요.",
      });
    }
    let dueAt: Date | null = null;
    if (method === "postpaid") {
      const parsed = input.dueAt === undefined || input.dueAt === null
        ? null
        : new Date(String(input.dueAt));
      if (!parsed || Number.isNaN(parsed.getTime())) {
        throw new BadRequestException({
          code: "corporate_billing_payment_due_invalid",
          message: "후불 결제는 납부기한을 입력해 주세요.",
        });
      }
      dueAt = parsed;
    }
    const record = await this.store.createPayment({
      id: createCorporateBillingId(),
      organizationId,
      method,
      status: "pending",
      amountKrw,
      currency: CORPORATE_BILLING_CURRENCY,
      period,
      dueAt,
      reference,
      bankName,
      accountHolder,
      accountLast4,
      adminNote: "",
      createdBy: userId,
      reviewedBy: null,
      confirmedAt: null,
    });
    void logAuditAction(userId, "CORPORATE_PAYMENT_CREATE", "corporate-billing", record.id, {
      organizationId,
      method,
      amountKrw,
      period,
    });
    return { payment: projectPayment(record) };
  }

  // ── 관리자: 세금계산서·법인 결제 관리 ────────────────────────────

  async listAdminTaxInvoices(
    adminIdValue: string | undefined,
    query: { status?: unknown; organizationId?: unknown; limit?: unknown },
  ) {
    await this.requireAdmin(adminIdValue);
    const status = isCorporateTaxInvoiceStatus(query.status)
      ? query.status
      : undefined;
    const organizationId = query.organizationId === undefined
      ? undefined
      : requireOrganizationId(query.organizationId);
    const items = await this.store.listTaxInvoices({
      organizationId,
      status,
      limit: parseLimit(query.limit),
    });
    return { items: items.map(projectTaxInvoice) };
  }

  async cancelTaxInvoice(
    adminIdValue: string | undefined,
    invoiceId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireInvoice(invoiceId);
    if (!canTransitionTaxInvoiceStatus(record.status, "cancelled")) {
      throw new BadRequestException({
        code: "corporate_billing_invoice_invalid_transition",
        message: `${CORPORATE_TAX_INVOICE_STATUS_LABELS[record.status]} 상태는 취소할 수 없어요.`,
      });
    }
    const reason = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).reason
        : "",
      500,
    );
    if (!reason) {
      throw new BadRequestException({
        code: "corporate_billing_invoice_cancel_reason_required",
        message: "세금계산서 취소 사유를 입력해 주세요.",
      });
    }
    const updated = await this.store.updateTaxInvoice(record.id, {
      status: "cancelled",
      cancelledAt: new Date(),
      cancelReason: reason,
      reviewedBy: adminId,
    });
    if (!updated) throw new NotFoundException("세금계산서를 찾을 수 없어요.");
    void logAuditAction(adminId, "CORPORATE_TAX_INVOICE_CANCEL", "corporate-billing", record.id, {
      organizationId: record.organizationId,
      documentNumber: record.documentNumber,
      reason,
    });
    return { invoice: projectTaxInvoice(updated) };
  }

  async listAdminPayments(
    adminIdValue: string | undefined,
    query: { status?: unknown; period?: unknown; organizationId?: unknown; limit?: unknown },
  ) {
    await this.requireAdmin(adminIdValue);
    const status = isCorporatePaymentStatus(query.status)
      ? query.status
      : undefined;
    const period = query.period === undefined
      ? undefined
      : parsePeriod(query.period);
    const organizationId = query.organizationId === undefined
      ? undefined
      : requireOrganizationId(query.organizationId);
    const items = await this.store.listPayments({
      organizationId,
      status,
      period,
      limit: parseLimit(query.limit),
    });
    return { items: items.map((row) => projectPayment(row)) };
  }

  async confirmCorporatePayment(
    adminIdValue: string | undefined,
    paymentId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requirePayment(paymentId);
    this.assertPaymentTransition(record, "confirmed");
    const note = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).note
        : "",
      500,
    );
    const updated = await this.store.updatePayment(record.id, {
      status: "confirmed",
      confirmedAt: new Date(),
      adminNote: note,
      reviewedBy: adminId,
    });
    if (!updated) throw new NotFoundException("법인 결제를 찾을 수 없어요.");
    void logAuditAction(adminId, "CORPORATE_PAYMENT_CONFIRM", "corporate-billing", record.id, {
      organizationId: record.organizationId,
      method: record.method,
      amountKrw: record.amountKrw,
    });
    return {
      payment: projectPayment(updated),
      paymentNote: "실결제가 아니라 장부 확인 기록입니다. 실제 입금 확인은 별도 절차로 진행해 주세요.",
    };
  }

  async failCorporatePayment(
    adminIdValue: string | undefined,
    paymentId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requirePayment(paymentId);
    this.assertPaymentTransition(record, "failed");
    const reason = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).reason
        : "",
      500,
    );
    if (!reason) {
      throw new BadRequestException({
        code: "corporate_billing_payment_reason_required",
        message: "법인 결제 실패 사유를 입력해 주세요.",
      });
    }
    const updated = await this.store.updatePayment(record.id, {
      status: "failed",
      adminNote: reason,
      reviewedBy: adminId,
    });
    if (!updated) throw new NotFoundException("법인 결제를 찾을 수 없어요.");
    void logAuditAction(adminId, "CORPORATE_PAYMENT_FAIL", "corporate-billing", record.id, {
      organizationId: record.organizationId,
      method: record.method,
      reason,
    });
    return { payment: projectPayment(updated) };
  }

  async cancelCorporatePayment(
    adminIdValue: string | undefined,
    paymentId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requirePayment(paymentId);
    this.assertPaymentTransition(record, "cancelled");
    const note = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).note
        : "",
      500,
    );
    const updated = await this.store.updatePayment(record.id, {
      status: "cancelled",
      adminNote: note,
      reviewedBy: adminId,
    });
    if (!updated) throw new NotFoundException("법인 결제를 찾을 수 없어요.");
    void logAuditAction(adminId, "CORPORATE_PAYMENT_CANCEL", "corporate-billing", record.id, {
      organizationId: record.organizationId,
      method: record.method,
    });
    return { payment: projectPayment(updated) };
  }

  // ── 내부 ─────────────────────────────────────────────────────────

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

  private async requireBillingManager(userId: string, organizationId: string): Promise<void> {
    const role = await this.orgAccess.getRole(userId, organizationId);
    if (!role) throw new NotFoundException("접근 가능한 조직이 없습니다.");
    if (role !== "owner" && role !== "admin") {
      throw new ForbiddenException("법인 결제·세금계산서 변경은 조직 소유자나 관리자만 할 수 있어요.");
    }
  }

  private async requireInvoice(
    invoiceId: string,
  ): Promise<CorporateTaxInvoiceRecord> {
    const record = await this.store.getTaxInvoice(invoiceId);
    if (!record) throw new NotFoundException("세금계산서를 찾을 수 없어요.");
    return record;
  }

  private async requireOwnedInvoice(
    organizationId: string,
    invoiceId: string,
  ): Promise<CorporateTaxInvoiceRecord> {
    const record = await this.store.getTaxInvoice(invoiceId);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException("세금계산서를 찾을 수 없어요.");
    }
    return record;
  }

  private async requirePayment(
    paymentId: string,
  ): Promise<CorporatePaymentRecord> {
    const record = await this.store.getPayment(paymentId);
    if (!record) throw new NotFoundException("법인 결제를 찾을 수 없어요.");
    return record;
  }

  private async requireOwnedPayment(
    organizationId: string,
    paymentId: string,
  ): Promise<CorporatePaymentRecord> {
    const record = await this.store.getPayment(paymentId);
    if (!record || record.organizationId !== organizationId) {
      throw new NotFoundException("법인 결제를 찾을 수 없어요.");
    }
    return record;
  }

  private assertPaymentTransition(
    record: CorporatePaymentRecord,
    next: CorporatePaymentStatus,
  ): void {
    if (!canTransitionCorporatePaymentStatus(record.status, next)) {
      throw new BadRequestException({
        code: "corporate_billing_payment_invalid_transition",
        message: `${CORPORATE_PAYMENT_STATUS_LABELS[record.status]} 상태는 ${CORPORATE_PAYMENT_STATUS_LABELS[next]}(으)로 바꿀 수 없어요.`,
      });
    }
  }
}
