import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { commerceEntitlements, commerceOrders } from "../../platform/database/schema/commerce.schema";

import {
  isVerifiedMarketplaceReviewPurchase,
  loadVerifiedMarketplaceReviewAuthors,
  type MarketplaceReviewPurchaseEvidence,
} from "./creator-marketplace-review-purchase";

const query = vi.hoisted(() => ({
  select: vi.fn<(selection: unknown) => unknown>(),
  from: vi.fn<(table: unknown) => unknown>(),
  innerJoin: vi.fn<(table: unknown, condition: SQL | undefined) => unknown>(),
  where: vi.fn<(condition: SQL | undefined) => Promise<MarketplaceReviewPurchaseEvidence[]>>(),
}));

vi.mock("../../platform/database", () => ({ db: { select: query.select } }));

const identity = { publisherId: "publisher-one", packageId: "official/3d-asset/room" };
const productId = "publisher-one/official/3d-asset/room";
const approvedAt = new Date("2026-12-01T01:00:00.000Z");

function evidence(overrides: {
  entitlement?: Partial<MarketplaceReviewPurchaseEvidence["entitlement"]>;
  order?: Partial<MarketplaceReviewPurchaseEvidence["order"]>;
} = {}): MarketplaceReviewPurchaseEvidence {
  return {
    entitlement: {
      userId: "reviewer-one",
      productType: "market-resource",
      productId,
      sourceOrderId: "source-order-one",
      revokedAt: null,
      ...overrides.entitlement,
    },
    order: {
      id: "source-order-one",
      userId: "reviewer-one",
      productType: "market-resource",
      productId,
      provider: "toss",
      providerMode: "live",
      providerStatus: "DONE",
      paymentKeyPresent: true,
      amount: 4_900,
      balanceAmount: 4_900,
      currency: "KRW",
      approvedAt,
      canceledAt: null,
      ...overrides.order,
    },
  };
}

describe("리뷰의 실제 유료 구매 증거", () => {
  it("같은 구매자·패키지의 취소되지 않은 운영 주문만 인정한다", () => {
    expect(isVerifiedMarketplaceReviewPurchase(evidence(), identity)).toBe(true);
    // 현재 릴리스·무료 운영 정책이 바뀌어도 실제 결제 정본의 증거를 사용한다.
    expect(isVerifiedMarketplaceReviewPurchase(evidence({
      order: { amount: 1, balanceAmount: 1 },
    }), identity)).toBe(true);
  });

  const invalidOrders: readonly [string, Partial<MarketplaceReviewPurchaseEvidence["order"]>][] = [
    ["무료 가격", { amount: 0, balanceAmount: 0 }],
    ["음수 가격", { amount: -1, balanceAmount: -1 }],
    ["소수 가격", { amount: 4.9, balanceAmount: 4.9 }],
    ["유효 범위 초과", { amount: Number.MAX_SAFE_INTEGER + 1, balanceAmount: Number.MAX_SAFE_INTEGER + 1 }],
    ["NaN 가격", { amount: Number.NaN }],
    ["가상 결제", { provider: "mock", providerMode: "mock" }],
    ["시험 결제", { providerMode: "test" }],
    ["알 수 없는 공급자", { provider: "other" }],
    ["승인 대기", { providerStatus: "WAITING_FOR_DEPOSIT" }],
    ["결제 실패", { providerStatus: "ABORTED" }],
    ["취소 완료", { providerStatus: "CANCELED" }],
    ["부분 취소", { providerStatus: "PARTIAL_CANCELED" }],
    ["승인 일시 누락", { approvedAt: null }],
    ["잘못된 승인 일시", { approvedAt: new Date(Number.NaN) }],
    ["결제키 누락", { paymentKeyPresent: false }],
    ["취소 일시 존재", { canceledAt: approvedAt }],
    ["부분 환불 잔액", { balanceAmount: 4_800 }],
    ["전액 환불 잔액", { balanceAmount: 0 }],
    ["금액 초과 잔액", { balanceAmount: 5_000 }],
    ["다른 통화", { currency: "USD" }],
    ["다른 구매자", { userId: "another-reviewer" }],
    ["다른 상품 종류", { productType: "other" }],
    ["다른 상품", { productId: "publisher-two/official/3d-asset/room" }],
    ["다른 원본 주문", { id: "other-order" }],
  ];
  it.each(invalidOrders)("%s에는 구매 인증을 주지 않는다", (_label, order) => {
    expect(isVerifiedMarketplaceReviewPurchase(evidence({ order }), identity)).toBe(false);
  });

  const invalidEntitlements: readonly [string, Partial<MarketplaceReviewPurchaseEvidence["entitlement"]>][] = [
    ["주문 없는 기존 소장", { sourceOrderId: null }],
    ["빈 주문", { sourceOrderId: "" }],
    ["회수된 권한", { revokedAt: approvedAt }],
    ["다른 상품 종류", { productType: "other" }],
    ["다른 상품", { productId: "publisher-one/other-package" }],
    ["빈 구매자", { userId: "" }],
  ];
  it.each(invalidEntitlements)("%s는 유료 구매 증거가 아니다", (_label, entitlement) => {
    expect(isVerifiedMarketplaceReviewPurchase(evidence({ entitlement }), identity)).toBe(false);
  });

  it("배급자 자신의 주문도 구매 후기 인증에 사용하지 않는다", () => {
    expect(isVerifiedMarketplaceReviewPurchase(evidence({
      entitlement: { userId: identity.publisherId },
      order: { userId: identity.publisherId },
    }), identity)).toBe(false);
  });
});

describe("공개 리뷰 작성자의 주문 증거 일괄 조회", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.select.mockReturnValue({ from: query.from });
    query.from.mockReturnValue({ innerJoin: query.innerJoin });
    query.innerJoin.mockReturnValue({ where: query.where });
    query.where.mockResolvedValue([]);
  });

  it("리뷰 작성자와 현재 상품으로 제한하고 권한의 원본 주문을 조인한다", async () => {
    query.where.mockResolvedValue([evidence()]);
    const authors = await loadVerifiedMarketplaceReviewAuthors(identity, ["reviewer-one", "reviewer-one", identity.publisherId]);
    expect([...authors]).toEqual(["reviewer-one"]);
    expect(query.select).toHaveBeenCalledTimes(1);
    expect(query.from).toHaveBeenCalledWith(commerceEntitlements);
    expect(query.innerJoin.mock.calls[0]?.[0]).toBe(commerceOrders);
    const join = query.innerJoin.mock.calls[0]?.[1];
    const where = query.where.mock.calls[0]?.[0];
    if (!join || !where) throw new Error("구매 증거 조회 조건이 없어요.");
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(join).sql).toBe('"commerce_entitlement"."sourceOrderId" = "commerce_order"."id"');
    const compiled = dialect.sqlToQuery(where);
    expect(compiled.params).toEqual(["reviewer-one", "market-resource", productId]);
    expect(compiled.sql).toContain('"commerce_entitlement"."revokedAt" is null');
    expect(compiled.sql).toContain('"commerce_order"."userId" = "commerce_entitlement"."userId"');
    expect(compiled.sql).toContain('"commerce_order"."productType" = "commerce_entitlement"."productType"');
    expect(compiled.sql).toContain('"commerce_order"."productId" = "commerce_entitlement"."productId"');
    expect(query.select.mock.calls[0]?.[0]).not.toHaveProperty("order.paymentKey");
  });

  it("결과에 섞인 다른 계정과 시험 주문을 인증하지 않는다", async () => {
    query.where.mockResolvedValue([
      evidence(),
      evidence({ entitlement: { userId: "unrequested" }, order: { userId: "unrequested" } }),
      evidence({ entitlement: { userId: "tester" }, order: { userId: "tester", providerMode: "test" } }),
    ]);
    expect([...await loadVerifiedMarketplaceReviewAuthors(identity, ["reviewer-one", "tester"])])
      .toEqual(["reviewer-one"]);
  });

  it("일괄 조회 시점의 환불 상태를 다시 확인한다", async () => {
    query.where.mockResolvedValueOnce([evidence()]).mockResolvedValueOnce([
      evidence({ order: { providerStatus: "PARTIAL_CANCELED", balanceAmount: 4_000, canceledAt: approvedAt } }),
    ]);
    expect((await loadVerifiedMarketplaceReviewAuthors(identity, ["reviewer-one"])).has("reviewer-one")).toBe(true);
    expect((await loadVerifiedMarketplaceReviewAuthors(identity, ["reviewer-one"])).has("reviewer-one")).toBe(false);
  });

  it("작성자가 없거나 배급자뿐이면 결제 테이블을 읽지 않는다", async () => {
    expect([...await loadVerifiedMarketplaceReviewAuthors(identity, [])]).toEqual([]);
    expect([...await loadVerifiedMarketplaceReviewAuthors(identity, [identity.publisherId, ""])]).toEqual([]);
    expect(query.select).not.toHaveBeenCalled();
  });

  it("저장소 오류를 인증 성공으로 치환하지 않는다", async () => {
    query.where.mockRejectedValue(new Error("database unavailable"));
    await expect(loadVerifiedMarketplaceReviewAuthors(identity, ["reviewer-one"]))
      .rejects.toThrow("database unavailable");
  });
});
