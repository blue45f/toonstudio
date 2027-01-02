/**
 * marketplace-settlement.service.ts — 마켓 판매자 정산 장부 서비스.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 이 서비스는 Toss·PG를
 * 호출하지 않고, 결제 완료된 마켓 주문을 월별로 집계해 수수료 30%를
 * 뺀 장부 정산을 만든다. 지급 완료 표시는 관리자가 지급 참조를
 * 남기는 것으로만 기록한다.
 *
 * 흐름: 관리자 월 정산 생성(지난달) → 판매자 정산 요청 → 관리자
 * 승인 → 관리자 지급 완료(장부). 보류·반려는 어느 단계에서나
 * 관리자가 처리한다.
 *
 * 크레딧 결제로 산 판매는 정산 대상이 아니다. 크레딧 결제는 구매
 * 시점에 판매자 크레딧으로 이미 적립되므로(수수료 30% 분리 영수증),
 * 이 장부는 KRW 결제(카드·토스) 주문만 집계한다.
 */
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
  MARKETPLACE_FEE_RATE_DENOMINATOR,
  MARKETPLACE_FEE_RATE_NUMERATOR,
  MARKETPLACE_SETTLEMENT_CURRENCY,
  MARKETPLACE_SETTLEMENT_STATUS_LABELS,
  SETTLEMENT_PERIOD_PATTERN,
  canTransitionSettlementStatus,
  currentSettlementPeriod,
  isMarketplaceSettlementStatus,
  isSettlementInProgress,
  isSettlementPeriodClosed,
  settlementPeriodRange,
  splitMarketplaceSettlementAmount,
  sumMarketplaceSettlementSplit,
  type MarketplaceSettlementStatus,
} from "./marketplace-settlement.policy";
import {
  createMarketplaceSettlementId,
  dbMarketplaceSettlementAdminAccess,
  dbMarketplaceSettlementSalesSource,
  dbMarketplaceSettlementStore,
  type MarketplaceSettlementAdminAccess,
  type MarketplaceSettlementRecord,
  type MarketplaceSettlementSaleRow,
  type MarketplaceSettlementSalesSource,
  type MarketplaceSettlementStore,
} from "./marketplace-settlement.store";

export const MARKETPLACE_SETTLEMENT_STORE = Symbol("MARKETPLACE_SETTLEMENT_STORE");
export const MARKETPLACE_SETTLEMENT_SALES_SOURCE = Symbol(
  "MARKETPLACE_SETTLEMENT_SALES_SOURCE",
);
export const MARKETPLACE_SETTLEMENT_ADMIN_ACCESS = Symbol(
  "MARKETPLACE_SETTLEMENT_ADMIN_ACCESS",
);

export interface MarketplaceSettlementPublicView {
  readonly id: string;
  readonly sellerId: string;
  readonly period: string;
  readonly status: MarketplaceSettlementStatus;
  readonly statusLabel: string;
  /** 진행 단계(요청됨·승인됨) 여부. */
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

export interface MarketplaceSettlementSaleView {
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

export interface MarketplaceSettlementItemView
  extends Omit<MarketplaceSettlementSaleView, "orderId"> {
  readonly id: string;
  /** 주문이 지워진 경우 null이다. */
  readonly orderId: string | null;
  /** 정산 생성 이후 환불이 생겼는지 여부. */
  readonly refundDetected: boolean;
  readonly currentBalanceAmountKrw: number | null;
}

function requireUserId(userId: string | undefined): string {
  if (!userId) throw new ForbiddenException("로그인이 필요해요.");
  return userId;
}

function boundedString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function toIso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

function projectSettlement(
  record: MarketplaceSettlementRecord,
): MarketplaceSettlementPublicView {
  return {
    id: record.id,
    sellerId: record.sellerId,
    period: record.period,
    status: record.status,
    statusLabel: MARKETPLACE_SETTLEMENT_STATUS_LABELS[record.status],
    inProgress: isSettlementInProgress(record.status),
    grossAmountKrw: record.grossAmountKrw,
    platformFeeKrw: record.platformFeeKrw,
    netAmountKrw: record.netAmountKrw,
    orderCount: record.orderCount,
    feeRateNumerator: record.feeRateNumerator,
    feeRateDenominator: record.feeRateDenominator,
    currency: record.currency,
    requestedAt: toIso(record.requestedAt),
    approvedAt: toIso(record.approvedAt),
    paidAt: toIso(record.paidAt),
    heldAt: toIso(record.heldAt),
    holdReason: record.holdReason,
    payoutReference: record.payoutReference,
    adminNote: record.adminNote,
    reviewedBy: record.reviewedBy,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function projectSale(
  sale: MarketplaceSettlementSaleRow,
): MarketplaceSettlementSaleView {
  const split = splitMarketplaceSettlementAmount(sale.grossAmountKrw);
  return {
    orderId: sale.orderId,
    orderPublicId: sale.orderPublicId,
    productId: sale.productId,
    productName: sale.productName,
    resourceId: sale.resourceId,
    buyerId: sale.buyerId,
    grossAmountKrw: split.grossAmountKrw,
    platformFeeKrw: split.platformFeeKrw,
    netAmountKrw: split.netAmountKrw,
    approvedAt: toIso(sale.approvedAt),
  };
}

function parsePeriod(value: unknown): string {
  const period = boundedString(value, 7);
  if (!SETTLEMENT_PERIOD_PATTERN.test(period)) {
    throw new BadRequestException({
      code: "marketplace_settlement_period_invalid",
      message: "정산 기간 형식이 올바르지 않아요. YYYY-MM 형식이어야 해요.",
    });
  }
  return period;
}

function parseLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return 100;
  return Math.min(parsed, 200);
}

@Injectable()
export class MarketplaceSettlementService {
  private readonly store: MarketplaceSettlementStore;
  private readonly salesSource: MarketplaceSettlementSalesSource;
  private readonly adminAccess: MarketplaceSettlementAdminAccess;

  constructor(
    @Optional() @Inject(MARKETPLACE_SETTLEMENT_STORE) store?: MarketplaceSettlementStore,
    @Optional() @Inject(MARKETPLACE_SETTLEMENT_SALES_SOURCE) salesSource?: MarketplaceSettlementSalesSource,
    @Optional() @Inject(MARKETPLACE_SETTLEMENT_ADMIN_ACCESS) adminAccess?: MarketplaceSettlementAdminAccess,
  ) {
    this.store = store ?? dbMarketplaceSettlementStore;
    this.salesSource = salesSource ?? dbMarketplaceSettlementSalesSource;
    this.adminAccess = adminAccess ?? dbMarketplaceSettlementAdminAccess;
  }

  // ── 관리자: 월 정산 생성 ──────────────────────────────────────────

  async generateSettlements(
    adminIdValue: string | undefined,
    periodValue: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const period = parsePeriod(periodValue);
    if (!isSettlementPeriodClosed(period)) {
      throw new BadRequestException({
        code: "marketplace_settlement_period_not_closed",
        message: "아직 끝나지 않은 달은 정산할 수 없어요. 지난 달 정산만 생성해요.",
      });
    }
    const { from, to } = settlementPeriodRange(period);
    const sellerIds = await this.salesSource.listSellerIdsWithSales(from, to);
    const created: MarketplaceSettlementPublicView[] = [];
    const skipped: { sellerId: string; settlementId: string }[] = [];
    for (const sellerId of sellerIds) {
      const existing = await this.store.findSettlement(sellerId, period);
      if (existing) {
        skipped.push({ sellerId, settlementId: existing.id });
        continue;
      }
      const sales = await this.salesSource.listPaidSales(sellerId, from, to);
      if (sales.length === 0) continue;
      const split = sumMarketplaceSettlementSplit(
        sales.map((sale) => sale.grossAmountKrw),
      );
      const settlementId = createMarketplaceSettlementId();
      const record = await this.store.createSettlementWithItems({
        id: settlementId,
        sellerId,
        period,
        status: "pending",
        previousStatus: null,
        grossAmountKrw: split.grossAmountKrw,
        platformFeeKrw: split.platformFeeKrw,
        netAmountKrw: split.netAmountKrw,
        orderCount: sales.length,
        feeRateNumerator: MARKETPLACE_FEE_RATE_NUMERATOR,
        feeRateDenominator: MARKETPLACE_FEE_RATE_DENOMINATOR,
        currency: MARKETPLACE_SETTLEMENT_CURRENCY,
        requestedAt: null,
        approvedAt: null,
        paidAt: null,
        heldAt: null,
        holdReason: "",
        payoutReference: "",
        adminNote: "",
        reviewedBy: null,
      }, sales.map((sale) => {
        const line = splitMarketplaceSettlementAmount(sale.grossAmountKrw);
        return {
          id: createMarketplaceSettlementId(),
          settlementId,
          orderId: sale.orderId,
          orderPublicId: sale.orderPublicId,
          productId: sale.productId,
          productName: sale.productName,
          resourceId: sale.resourceId,
          buyerId: sale.buyerId,
          grossAmountKrw: line.grossAmountKrw,
          platformFeeKrw: line.platformFeeKrw,
          netAmountKrw: line.netAmountKrw,
          approvedAt: sale.approvedAt,
        };
      }));
      void logAuditAction(adminId, "MARKETPLACE_SETTLEMENT_GENERATE", "marketplace-settlement", record.id, {
        sellerId,
        period,
        netAmountKrw: split.netAmountKrw,
        orderCount: sales.length,
      });
      created.push(projectSettlement(record));
    }
    return {
      period,
      created,
      skipped,
      generatedAt: new Date().toISOString(),
    };
  }

  // ── 판매자: 요약·목록·판매 내역 ───────────────────────────────────

  async getSellerSummary(sellerIdValue: string | undefined) {
    const sellerId = requireUserId(sellerIdValue);
    const settlements = await this.store.listSettlements({
      sellerId,
      limit: 200,
    });
    const totalsByStatus = (
      ["pending", "requested", "approved", "paid", "on_hold"] as const
    ).map((status) => {
      const rows = settlements.filter((row) => row.status === status);
      return {
        status,
        statusLabel: MARKETPLACE_SETTLEMENT_STATUS_LABELS[status],
        count: rows.length,
        netAmountKrw: rows.reduce((sum, row) => sum + row.netAmountKrw, 0),
      };
    });
    const settledPeriods = new Set(settlements.map((row) => row.period));
    const now = new Date();
    const currentPeriod = currentSettlementPeriod(now);
    const saleMonths = await this.salesSource.listSaleMonths(sellerId);
    const awaitingSettlement: {
      period: string;
      orderCount: number;
      grossAmountKrw: number;
      platformFeeKrw: number;
      netAmountKrw: number;
    }[] = [];
    for (const period of saleMonths) {
      if (period === currentPeriod) continue;
      if (settledPeriods.has(period)) continue;
      if (!isSettlementPeriodClosed(period, now)) continue;
      const { from, to } = settlementPeriodRange(period);
      const sales = await this.salesSource.listPaidSales(sellerId, from, to);
      if (sales.length === 0) continue;
      const split = sumMarketplaceSettlementSplit(
        sales.map((sale) => sale.grossAmountKrw),
      );
      awaitingSettlement.push({ period, orderCount: sales.length, ...split });
    }
    const currentRange = settlementPeriodRange(currentPeriod);
    const currentSales = await this.salesSource.listPaidSales(
      sellerId,
      currentRange.from,
      currentRange.to,
    );
    const currentSplit = sumMarketplaceSettlementSplit(
      currentSales.map((sale) => sale.grossAmountKrw),
    );
    return {
      sellerId,
      currency: MARKETPLACE_SETTLEMENT_CURRENCY,
      totalsByStatus,
      awaitingSettlement,
      currentMonth: {
        period: currentPeriod,
        orderCount: currentSales.length,
        ...currentSplit,
      },
      generatedAt: now.toISOString(),
    };
  }

  async listSellerSettlements(
    sellerIdValue: string | undefined,
    query: { status?: unknown; period?: unknown; limit?: unknown },
  ) {
    const sellerId = requireUserId(sellerIdValue);
    const status = isMarketplaceSettlementStatus(query.status)
      ? query.status
      : undefined;
    const period = query.period === undefined
      ? undefined
      : parsePeriod(query.period);
    const items = await this.store.listSettlements({
      sellerId,
      status,
      period,
      limit: parseLimit(query.limit),
    });
    return { items: items.map(projectSettlement) };
  }

  async getSellerSettlement(
    sellerIdValue: string | undefined,
    settlementId: string,
  ) {
    const sellerId = requireUserId(sellerIdValue);
    const record = await this.requireOwnedSettlement(sellerId, settlementId);
    const items = await this.store.listItems(record.id);
    return {
      settlement: projectSettlement(record),
      items: items.map((item) => ({
        id: item.id,
        orderId: item.orderId,
        orderPublicId: item.orderPublicId,
        productId: item.productId,
        productName: item.productName,
        resourceId: item.resourceId,
        buyerId: item.buyerId,
        grossAmountKrw: item.grossAmountKrw,
        platformFeeKrw: item.platformFeeKrw,
        netAmountKrw: item.netAmountKrw,
        approvedAt: toIso(item.approvedAt),
      })),
    };
  }

  async listSellerSales(
    sellerIdValue: string | undefined,
    periodValue: unknown,
  ) {
    const sellerId = requireUserId(sellerIdValue);
    const period = parsePeriod(periodValue);
    const { from, to } = settlementPeriodRange(period);
    const sales = await this.salesSource.listPaidSales(sellerId, from, to);
    const existing = await this.store.findSettlement(sellerId, period);
    const split = sumMarketplaceSettlementSplit(
      sales.map((sale) => sale.grossAmountKrw),
    );
    return {
      sellerId,
      period,
      settlement: existing ? projectSettlement(existing) : null,
      totals: {
        orderCount: sales.length,
        ...split,
      },
      items: sales.map(projectSale),
    };
  }

  // ── 판매자: 정산 요청·취소 ────────────────────────────────────────

  async requestSettlement(
    sellerIdValue: string | undefined,
    settlementId: string,
  ) {
    const sellerId = requireUserId(sellerIdValue);
    const record = await this.requireOwnedSettlement(sellerId, settlementId);
    this.assertTransition(record, "requested");
    if (record.netAmountKrw <= 0) {
      throw new BadRequestException({
        code: "marketplace_settlement_zero_amount",
        message: "정산 금액이 0원 이하인 건은 요청할 수 없어요.",
      });
    }
    const updated = await this.store.updateSettlement(record.id, {
      status: "requested",
      requestedAt: new Date(),
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    return { settlement: projectSettlement(updated) };
  }

  async cancelSettlementRequest(
    sellerIdValue: string | undefined,
    settlementId: string,
  ) {
    const sellerId = requireUserId(sellerIdValue);
    const record = await this.requireOwnedSettlement(sellerId, settlementId);
    this.assertTransition(record, "pending");
    const updated = await this.store.updateSettlement(record.id, {
      status: "pending",
      requestedAt: null,
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    return { settlement: projectSettlement(updated) };
  }

  // ── 관리자: 목록·상세·승인·지급·보류 ─────────────────────────────

  async listAdminSettlements(
    adminIdValue: string | undefined,
    query: { status?: unknown; period?: unknown; sellerId?: unknown; limit?: unknown },
  ) {
    await this.requireAdmin(adminIdValue);
    const status = isMarketplaceSettlementStatus(query.status)
      ? query.status
      : undefined;
    const period = query.period === undefined
      ? undefined
      : parsePeriod(query.period);
    const sellerId = boundedString(query.sellerId, 160) || undefined;
    const items = await this.store.listSettlements({
      sellerId,
      status,
      period,
      limit: parseLimit(query.limit),
    });
    return { items: items.map(projectSettlement) };
  }

  async getAdminSettlement(
    adminIdValue: string | undefined,
    settlementId: string,
  ) {
    await this.requireAdmin(adminIdValue);
    const record = await this.requireSettlement(settlementId);
    const items = await this.store.listItems(record.id);
    const orderIds = items
      .map((item) => item.orderId)
      .filter((id): id is string => Boolean(id));
    const balances = await this.salesSource.getOrdersByIds(orderIds);
    const balanceByOrder = new Map(
      balances.map((row) => [row.orderId, row]),
    );
    const projected: MarketplaceSettlementItemView[] = items.map((item) => {
      const current = item.orderId
        ? balanceByOrder.get(item.orderId)
        : undefined;
      const currentBalance = current?.balanceAmountKrw ?? null;
      return {
        id: item.id,
        orderId: item.orderId,
        orderPublicId: item.orderPublicId,
        productId: item.productId,
        productName: item.productName,
        resourceId: item.resourceId,
        buyerId: item.buyerId,
        grossAmountKrw: item.grossAmountKrw,
        platformFeeKrw: item.platformFeeKrw,
        netAmountKrw: item.netAmountKrw,
        approvedAt: toIso(item.approvedAt),
        refundDetected: currentBalance !== null
          && currentBalance < item.grossAmountKrw,
        currentBalanceAmountKrw: currentBalance,
      };
    });
    return {
      settlement: projectSettlement(record),
      items: projected,
      refundDetected: projected.some((item) => item.refundDetected),
    };
  }

  async approveSettlement(
    adminIdValue: string | undefined,
    settlementId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireSettlement(settlementId);
    this.assertTransition(record, "approved");
    const note = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).note
        : "",
      500,
    );
    const updated = await this.store.updateSettlement(record.id, {
      status: "approved",
      approvedAt: new Date(),
      adminNote: note,
      reviewedBy: adminId,
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    void logAuditAction(adminId, "MARKETPLACE_SETTLEMENT_APPROVE", "marketplace-settlement", record.id, {
      sellerId: record.sellerId,
      period: record.period,
      note,
    });
    return { settlement: projectSettlement(updated) };
  }

  async returnSettlement(
    adminIdValue: string | undefined,
    settlementId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireSettlement(settlementId);
    this.assertTransition(record, "pending");
    const note = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).note
        : "",
      500,
    );
    const updated = await this.store.updateSettlement(record.id, {
      status: "pending",
      requestedAt: null,
      approvedAt: null,
      adminNote: note,
      reviewedBy: adminId,
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    void logAuditAction(adminId, "MARKETPLACE_SETTLEMENT_RETURN", "marketplace-settlement", record.id, {
      sellerId: record.sellerId,
      period: record.period,
      note,
    });
    return { settlement: projectSettlement(updated) };
  }

  async paySettlement(
    adminIdValue: string | undefined,
    settlementId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireSettlement(settlementId);
    this.assertTransition(record, "paid");
    const source = input && typeof input === "object"
      ? input as Record<string, unknown>
      : {};
    const payoutReference = boundedString(source.payoutReference, 200);
    const note = boundedString(source.note, 500);
    const updated = await this.store.updateSettlement(record.id, {
      status: "paid",
      paidAt: new Date(),
      payoutReference,
      adminNote: note,
      reviewedBy: adminId,
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    void logAuditAction(adminId, "MARKETPLACE_SETTLEMENT_PAY", "marketplace-settlement", record.id, {
      sellerId: record.sellerId,
      period: record.period,
      netAmountKrw: record.netAmountKrw,
      payoutReference,
    });
    return {
      settlement: projectSettlement(updated),
      paymentNote: "실결제가 아니라 장부 지급 기록입니다. 실제 송금은 별도 절차로 진행해 주세요.",
    };
  }

  async holdSettlement(
    adminIdValue: string | undefined,
    settlementId: string,
    input: unknown,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireSettlement(settlementId);
    this.assertTransition(record, "on_hold");
    const reason = boundedString(
      input && typeof input === "object"
        ? (input as Record<string, unknown>).reason
        : "",
      500,
    );
    if (!reason) {
      throw new BadRequestException({
        code: "marketplace_settlement_hold_reason_required",
        message: "보류 사유를 입력해 주세요.",
      });
    }
    const updated = await this.store.updateSettlement(record.id, {
      status: "on_hold",
      previousStatus: record.status,
      heldAt: new Date(),
      holdReason: reason,
      reviewedBy: adminId,
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    void logAuditAction(adminId, "MARKETPLACE_SETTLEMENT_HOLD", "marketplace-settlement", record.id, {
      sellerId: record.sellerId,
      period: record.period,
      reason,
    });
    return { settlement: projectSettlement(updated) };
  }

  async releaseSettlement(
    adminIdValue: string | undefined,
    settlementId: string,
  ) {
    const adminId = await this.requireAdmin(adminIdValue);
    const record = await this.requireSettlement(settlementId);
    if (record.status !== "on_hold") {
      throw new BadRequestException({
        code: "marketplace_settlement_invalid_transition",
        message: "보류 상태인 정산만 해제할 수 있어요.",
      });
    }
    const restoreTo = record.previousStatus ?? "pending";
    const updated = await this.store.updateSettlement(record.id, {
      status: restoreTo,
      previousStatus: null,
      heldAt: null,
      holdReason: "",
      reviewedBy: adminId,
    }, record.status);
    if (!updated) throw new ConflictException("정산 상태가 바뀌었어요. 새로고침해 주세요.");
    void logAuditAction(adminId, "MARKETPLACE_SETTLEMENT_RELEASE", "marketplace-settlement", record.id, {
      sellerId: record.sellerId,
      period: record.period,
      restoredStatus: restoreTo,
    });
    return { settlement: projectSettlement(updated) };
  }

  // ── 내부 ─────────────────────────────────────────────────────────

  private async requireAdmin(userId: string | undefined): Promise<string> {
    const normalized = requireUserId(userId);
    if (!await this.adminAccess.isAdmin(normalized)) {
      throw new ForbiddenException("관리자 권한이 필요해요.");
    }
    return normalized;
  }

  private async requireSettlement(
    settlementId: string,
  ): Promise<MarketplaceSettlementRecord> {
    const record = await this.store.getSettlement(settlementId);
    if (!record) throw new NotFoundException("정산을 찾을 수 없어요.");
    return record;
  }

  private async requireOwnedSettlement(
    sellerId: string,
    settlementId: string,
  ): Promise<MarketplaceSettlementRecord> {
    const record = await this.store.getSettlement(settlementId);
    if (!record || record.sellerId !== sellerId) {
      throw new NotFoundException("정산을 찾을 수 없어요.");
    }
    return record;
  }

  private assertTransition(
    record: MarketplaceSettlementRecord,
    next: MarketplaceSettlementStatus,
  ): void {
    if (!canTransitionSettlementStatus(record.status, next)) {
      throw new BadRequestException({
        code: "marketplace_settlement_invalid_transition",
        message: `${MARKETPLACE_SETTLEMENT_STATUS_LABELS[record.status]} 상태는 ${MARKETPLACE_SETTLEMENT_STATUS_LABELS[next]}(으)로 바꿀 수 없어요.`,
      });
    }
  }
}
