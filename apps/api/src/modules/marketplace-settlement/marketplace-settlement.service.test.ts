import { describe, expect, it } from "vitest";

import {
  currentSettlementPeriod,
  settlementPeriodFor,
  settlementPeriodRange,
} from "./marketplace-settlement.policy";
import { MarketplaceSettlementService } from "./marketplace-settlement.service";
import {
  InMemoryMarketplaceSettlementSalesSource,
  InMemoryMarketplaceSettlementStore,
  type MarketplaceSettlementAdminAccess,
  type MarketplaceSettlementSaleRow,
} from "./marketplace-settlement.store";

const ADMIN = "admin-1";
const SELLER_1 = "seller-1";
const SELLER_2 = "seller-2";
const SELLER_3 = "seller-3";
const BUYER = "buyer-1";

const DAY_MS = 24 * 60 * 60 * 1_000;

const adminAccess: MarketplaceSettlementAdminAccess = {
  async isAdmin(userId: string) {
    return userId === ADMIN;
  },
};

function midMonthDate(period: string): Date {
  const { from, to } = settlementPeriodRange(period);
  return new Date(Math.floor((from.getTime() + to.getTime()) / 2));
}

function sale(
  orderId: string,
  sellerId: string,
  amount: number,
  approvedAt: Date,
): MarketplaceSettlementSaleRow {
  return {
    orderId,
    orderPublicId: `TSM_${orderId}`,
    productId: `${sellerId}/package-a`,
    productName: "테스트 소재",
    resourceId: `resource-${orderId}`,
    buyerId: BUYER,
    grossAmountKrw: amount,
    approvedAt,
  };
}

function createService() {
  const store = new InMemoryMarketplaceSettlementStore();
  const salesSource = new InMemoryMarketplaceSettlementSalesSource();
  const service = new MarketplaceSettlementService(store, salesSource, adminAccess);
  return { store, salesSource, service };
}

function seedSales(salesSource: InMemoryMarketplaceSettlementSalesSource) {
  const now = new Date();
  const thisMonth = currentSettlementPeriod(now);
  const lastMonth = settlementPeriodFor(new Date(now.getTime() - 35 * DAY_MS));
  const olderMonth = settlementPeriodFor(new Date(now.getTime() - 70 * DAY_MS));
  salesSource.setSales([
    sale("order-1", SELLER_1, 4_900, midMonthDate(lastMonth)),
    sale("order-2", SELLER_1, 10_000, midMonthDate(lastMonth)),
    sale("order-3", SELLER_2, 5_000, midMonthDate(lastMonth)),
    sale("order-4", SELLER_1, 3_000, midMonthDate(thisMonth)),
    sale("order-5", SELLER_3, 8_000, midMonthDate(olderMonth)),
  ]);
  return { thisMonth, lastMonth, olderMonth };
}

async function generateLastMonth(service: MarketplaceSettlementService, lastMonth: string) {
  return service.generateSettlements(ADMIN, lastMonth);
}

describe("마켓 판매자 정산 서비스", () => {
  it("지난달 판매를 판매자별로 집계해 정산을 생성한다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);

    const result = await generateLastMonth(service, lastMonth);

    expect(result.period).toBe(lastMonth);
    expect(result.created).toHaveLength(2);
    expect(result.skipped).toEqual([]);
    const seller1 = result.created.find((row) => row.sellerId === SELLER_1);
    expect(seller1).toMatchObject({
      period: lastMonth,
      status: "pending",
      grossAmountKrw: 14_900,
      platformFeeKrw: 4_470,
      netAmountKrw: 10_430,
      orderCount: 2,
      feeRateNumerator: 30,
      feeRateDenominator: 100,
      currency: "KRW",
    });
    const seller2 = result.created.find((row) => row.sellerId === SELLER_2);
    expect(seller2).toMatchObject({
      grossAmountKrw: 5_000,
      platformFeeKrw: 1_500,
      netAmountKrw: 3_500,
      orderCount: 1,
    });
  });

  it("같은 달 정산을 다시 생성하면 기존 건은 건너뛴다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);

    const first = await generateLastMonth(service, lastMonth);
    const second = await generateLastMonth(service, lastMonth);

    expect(first.created).toHaveLength(2);
    expect(second.created).toEqual([]);
    expect(second.skipped).toHaveLength(2);
    expect(second.skipped.map((row) => row.settlementId).sort()).toEqual(
      first.created.map((row) => row.id).sort(),
    );
  });

  it("아직 끝나지 않은 달은 정산할 수 없고 관리자만 생성할 수 있다", async () => {
    const { salesSource, service } = createService();
    const { thisMonth, lastMonth } = seedSales(salesSource);

    await expect(generateLastMonth(service, thisMonth)).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.generateSettlements(ADMIN, "2026-13")).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.generateSettlements(SELLER_1, lastMonth)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.generateSettlements(undefined, lastMonth),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("판매자 요약은 상태별 합계와 정산 대기 기간, 이번 달 판매를 보여준다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth, olderMonth } = seedSales(salesSource);
    await generateLastMonth(service, lastMonth);

    const summary = await service.getSellerSummary(SELLER_3);

    expect(summary.totalsByStatus).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: "pending", count: 0, netAmountKrw: 0 }),
      ]),
    );
    expect(summary.awaitingSettlement).toHaveLength(1);
    expect(summary.awaitingSettlement[0]).toMatchObject({
      period: olderMonth,
      orderCount: 1,
      grossAmountKrw: 8_000,
      platformFeeKrw: 2_400,
      netAmountKrw: 5_600,
    });
    expect(summary.currentMonth.orderCount).toBe(0);

    const seller1Summary = await service.getSellerSummary(SELLER_1);
    expect(seller1Summary.totalsByStatus).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: "pending", count: 1, netAmountKrw: 10_430 }),
      ]),
    );
    expect(seller1Summary.awaitingSettlement).toEqual([]);
    expect(seller1Summary.currentMonth).toMatchObject({
      orderCount: 1,
      grossAmountKrw: 3_000,
      platformFeeKrw: 900,
      netAmountKrw: 2_100,
    });
  });

  it("판매자는 자기 달의 판매 내역과 수수료 분할을 볼 수 있다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    await generateLastMonth(service, lastMonth);

    const sales = await service.listSellerSales(SELLER_1, lastMonth);

    expect(sales.totals).toMatchObject({
      orderCount: 2,
      grossAmountKrw: 14_900,
      platformFeeKrw: 4_470,
      netAmountKrw: 10_430,
    });
    expect(sales.settlement?.status).toBe("pending");
    expect(sales.items).toHaveLength(2);
    expect(sales.items[0]).toMatchObject({
      orderPublicId: "TSM_order-1",
      grossAmountKrw: 4_900,
      platformFeeKrw: 1_470,
      netAmountKrw: 3_430,
    });
    await expect(
      service.listSellerSales(SELLER_1, "2026-13"),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("정산 요청·승인·지급 흐름이 상태대로 진행된다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    const generated = await generateLastMonth(service, lastMonth);
    const id = generated.created.find((row) => row.sellerId === SELLER_1)!.id;

    const requested = await service.requestSettlement(SELLER_1, id);
    expect(requested.settlement.status).toBe("requested");
    expect(requested.settlement.requestedAt).not.toBeNull();

    // 다른 판매자는 남의 정산을 요청할 수 없다.
    await expect(service.requestSettlement(SELLER_2, id)).rejects.toMatchObject({
      status: 404,
    });
    // 이미 요청한 건은 다시 요청할 수 없다.
    await expect(service.requestSettlement(SELLER_1, id)).rejects.toMatchObject({
      status: 400,
    });
    // 승인 전에는 지급할 수 없다.
    await expect(
      service.paySettlement(ADMIN, id, { payoutReference: "ref-1" }),
    ).rejects.toMatchObject({ status: 400 });

    const approved = await service.approveSettlement(ADMIN, id, { note: "확인했어요." });
    expect(approved.settlement.status).toBe("approved");
    expect(approved.settlement.approvedAt).not.toBeNull();

    const paid = await service.paySettlement(ADMIN, id, {
      payoutReference: "bank-2026-12-001",
      note: "장부 지급",
    });
    expect(paid.settlement.status).toBe("paid");
    expect(paid.settlement.payoutReference).toBe("bank-2026-12-001");
    expect(paid.paymentNote).toContain("장부 지급 기록");
    await expect(
      service.paySettlement(ADMIN, id, { payoutReference: "bank-2" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("정산 요청을 취소하면 대기 상태로 돌아간다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    const generated = await generateLastMonth(service, lastMonth);
    const id = generated.created.find((row) => row.sellerId === SELLER_1)!.id;

    await service.requestSettlement(SELLER_1, id);
    const cancelled = await service.cancelSettlementRequest(SELLER_1, id);
    expect(cancelled.settlement.status).toBe("pending");
    expect(cancelled.settlement.requestedAt).toBeNull();
    await expect(
      service.cancelSettlementRequest(SELLER_1, id),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("관리자는 요청된 정산을 대기 상태로 되돌릴 수 있다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    const generated = await generateLastMonth(service, lastMonth);
    const id = generated.created.find((row) => row.sellerId === SELLER_1)!.id;

    await service.requestSettlement(SELLER_1, id);
    const returned = await service.returnSettlement(ADMIN, id, {
      note: "서류를 다시 확인해 주세요.",
    });
    expect(returned.settlement.status).toBe("pending");
    expect(returned.settlement.adminNote).toBe("서류를 다시 확인해 주세요.");
    await expect(
      service.returnSettlement(ADMIN, id, { note: "x" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("보류는 사유가 필요하고 해제하면 보류 전 상태로 돌아간다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    const generated = await generateLastMonth(service, lastMonth);
    const id = generated.created.find((row) => row.sellerId === SELLER_1)!.id;

    await expect(
      service.holdSettlement(ADMIN, id, { reason: "" }),
    ).rejects.toMatchObject({ status: 400 });
    const held = await service.holdSettlement(ADMIN, id, {
      reason: "권리 확인 중",
    });
    expect(held.settlement.status).toBe("on_hold");
    expect(held.settlement.holdReason).toBe("권리 확인 중");

    await expect(
      service.requestSettlement(SELLER_1, id),
    ).rejects.toMatchObject({ status: 400 });
    const released = await service.releaseSettlement(ADMIN, id);
    expect(released.settlement.status).toBe("pending");
    expect(released.settlement.holdReason).toBe("");
    await expect(service.releaseSettlement(ADMIN, id)).rejects.toMatchObject({
      status: 400,
    });
  });

  it("정산 생성 이후 환불이 생기면 관리자 상세에서 환불 발생을 표시한다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    const generated = await generateLastMonth(service, lastMonth);
    const id = generated.created.find((row) => row.sellerId === SELLER_1)!.id;

    const before = await service.getAdminSettlement(ADMIN, id);
    expect(before.refundDetected).toBe(false);

    salesSource.updateSaleBalance("order-1", 0);
    const after = await service.getAdminSettlement(ADMIN, id);
    expect(after.refundDetected).toBe(true);
    const refunded = after.items.find((item) => item.orderId === "order-1");
    expect(refunded).toMatchObject({
      refundDetected: true,
      currentBalanceAmountKrw: 0,
      grossAmountKrw: 4_900,
    });
    expect(
      after.items.find((item) => item.orderId === "order-2"),
    ).toMatchObject({ refundDetected: false });
  });

  it("판매자 목록은 상태로 걸러지고 남의 정산은 보이지 않는다", async () => {
    const { salesSource, service } = createService();
    const { lastMonth } = seedSales(salesSource);
    const generated = await generateLastMonth(service, lastMonth);
    const id = generated.created.find((row) => row.sellerId === SELLER_1)!.id;
    await service.requestSettlement(SELLER_1, id);

    const mine = await service.listSellerSettlements(SELLER_1, {});
    expect(mine.items).toHaveLength(1);
    const requested = await service.listSellerSettlements(SELLER_1, {
      status: "requested",
    });
    expect(requested.items).toHaveLength(1);
    const pending = await service.listSellerSettlements(SELLER_1, {
      status: "pending",
    });
    expect(pending.items).toHaveLength(0);

    await expect(
      service.getSellerSettlement(SELLER_2, id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.getSellerSettlement(undefined, id),
    ).rejects.toMatchObject({ status: 403 });

    const adminList = await service.listAdminSettlements(ADMIN, {});
    expect(adminList.items).toHaveLength(2);
    await expect(
      service.listAdminSettlements(SELLER_1, {}),
    ).rejects.toMatchObject({ status: 403 });
  });
});
