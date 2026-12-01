import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { users } from "./auth.schema";
import { commerceOrders } from "./commerce.schema";

export type MarketplaceSettlementStatus =
  | "pending"
  | "requested"
  | "approved"
  | "paid"
  | "on_hold";

/**
 * 마켓 판매자 월별 정산 장부.
 *
 * 사업자 등록 전이라 실결제(현금 지급·PG 호출)는 없다. 정산액은
 * 결제 완료된 마켓 주문(commerce_order, market-resource)의 판매액을
 * 집계해 플랫폼 수수료 20%를 뺀 장부 금액이며, 지급 완료 표시는
 * 관리자가 지급 참조를 남기는 것으로만 기록한다.
 *
 * 판매자 1명당 정산 기간(YYYY-MM) 1건이다.
 */
export const marketplaceSellerSettlements = pgTable(
  "marketplace_seller_settlement",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    sellerId: text("sellerId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 정산 기간(한국 시간 기준 `YYYY-MM`). */
    period: text("period").notNull(),
    status: text("status")
      .$type<MarketplaceSettlementStatus>()
      .notNull()
      .default("pending"),
    /** 보류 전 상태. 보류 해제 시 이 상태로 돌아간다. */
    previousStatus: text("previousStatus").$type<MarketplaceSettlementStatus>(),
    /** 판매액 합계 (원). */
    grossAmountKrw: integer("grossAmountKrw").notNull(),
    /** 플랫폼 수수료 합계 (원). */
    platformFeeKrw: integer("platformFeeKrw").notNull(),
    /** 판매자 몫 합계 (원). 판매액 − 수수료다. */
    netAmountKrw: integer("netAmountKrw").notNull(),
    /** 포함된 주문 수. */
    orderCount: integer("orderCount").notNull(),
    /** 생성 시점 수수료율 스냅샷 (분자/분모). 기본 20/100이다. */
    feeRateNumerator: integer("feeRateNumerator").notNull(),
    feeRateDenominator: integer("feeRateDenominator").notNull(),
    currency: text("currency").notNull().default("KRW"),
    requestedAt: timestamp("requestedAt", { mode: "date", withTimezone: true }),
    approvedAt: timestamp("approvedAt", { mode: "date", withTimezone: true }),
    paidAt: timestamp("paidAt", { mode: "date", withTimezone: true }),
    heldAt: timestamp("heldAt", { mode: "date", withTimezone: true }),
    holdReason: text("holdReason").notNull().default(""),
    /** 지급 참조 (장부용 메모·이체 참조 등). 실결제 증빙이 아니다. */
    payoutReference: text("payoutReference").notNull().default(""),
    adminNote: text("adminNote").notNull().default(""),
    reviewedBy: text("reviewedBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_marketplace_seller_settlement_seller_period").on(
      table.sellerId,
      table.period,
    ),
    index("idx_marketplace_seller_settlement_seller_created").on(
      table.sellerId,
      table.createdAt,
    ),
    index("idx_marketplace_seller_settlement_status_period").on(
      table.status,
      table.period,
    ),
    check(
      "marketplace_seller_settlement_period_check",
      sql`${table.period} ~ '^\\d{4}-(0[1-9]|1[0-2])$'`,
    ),
    check(
      "marketplace_seller_settlement_status_check",
      sql`${table.status} in ('pending', 'requested', 'approved', 'paid', 'on_hold')`,
    ),
    check(
      "marketplace_seller_settlement_amounts_check",
      sql`${table.grossAmountKrw} >= 0 and ${table.platformFeeKrw} >= 0 and ${table.netAmountKrw} >= 0 and ${table.netAmountKrw} = ${table.grossAmountKrw} - ${table.platformFeeKrw}`,
    ),
    check(
      "marketplace_seller_settlement_order_count_check",
      sql`${table.orderCount} >= 0`,
    ),
    check(
      "marketplace_seller_settlement_fee_rate_check",
      sql`${table.feeRateNumerator} >= 0 and ${table.feeRateDenominator} > 0 and ${table.feeRateNumerator} <= ${table.feeRateDenominator}`,
    ),
  ],
);

/**
 * 정산에 포함된 주문 1건(스냅샷). 정산 생성 시점의 주문 금액·수수료·
 * 판매자 몫을 그대로 둔다. 이후 환불이 생기면 관리자 상세 화면에서
 * 현재 주문 잔액과 비교해 환불 발생을 표시한다.
 */
export const marketplaceSellerSettlementItems = pgTable(
  "marketplace_seller_settlement_item",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    settlementId: text("settlementId")
      .notNull()
      .references(() => marketplaceSellerSettlements.id, { onDelete: "cascade" }),
    orderId: text("orderId").references(() => commerceOrders.id, {
      onDelete: "set null",
    }),
    /** 주문 공개 번호(`TSM_...`). 주문 행이 지워져도 표시가 남는다. */
    orderPublicId: text("orderPublicId").notNull(),
    productId: text("productId").notNull(),
    productName: text("productName").notNull(),
    resourceId: text("resourceId").notNull(),
    buyerId: text("buyerId").notNull(),
    grossAmountKrw: integer("grossAmountKrw").notNull(),
    platformFeeKrw: integer("platformFeeKrw").notNull(),
    netAmountKrw: integer("netAmountKrw").notNull(),
    approvedAt: timestamp("approvedAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_marketplace_seller_settlement_item_order").on(
      table.settlementId,
      table.orderId,
    ),
    index("idx_marketplace_seller_settlement_item_settlement").on(
      table.settlementId,
      table.approvedAt,
    ),
    check(
      "marketplace_seller_settlement_item_amounts_check",
      sql`${table.grossAmountKrw} >= 0 and ${table.platformFeeKrw} >= 0 and ${table.netAmountKrw} >= 0 and ${table.netAmountKrw} = ${table.grossAmountKrw} - ${table.platformFeeKrw}`,
    ),
  ],
);
