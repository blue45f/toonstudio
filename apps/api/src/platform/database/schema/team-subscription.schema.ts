import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { productionOrganizations } from "./organization.schema";

export type TeamSubscriptionStatus = "active" | "past_due" | "suspended" | "cancelled";
export type TeamSubscriptionChargeStatus = "READY" | "DONE" | "FAILED" | "REFUNDED";

/**
 * 팀 요금제 정기결제 구독. 조직(production_organization) 1개당 구독 1개다.
 * billingKey는 Toss 빌링키이며 서버에서만 보관한다. API 응답에는 절대 포함하지 않는다.
 */
export const teamSubscriptions = pgTable(
  "team_subscription",
  {
    organizationId: text("organizationId")
      .primaryKey()
      .references(() => productionOrganizations.id, { onDelete: "cascade" }),
    customerKey: text("customerKey").notNull(),
    billingKey: text("billingKey"),
    status: text("status").$type<TeamSubscriptionStatus>().notNull().default("active"),
    /** 사업계획서 요금제 ID(personal·team5·team15·studio). 미지정이면 null이다. */
    tierId: text("tierId"),
    seatCount: integer("seatCount").notNull(),
    monthlyAmountKrw: integer("monthlyAmountKrw").notNull(),
    failedAttempts: integer("failedAttempts").notNull().default(0),
    nextBillingAt: timestamp("nextBillingAt", { mode: "date", withTimezone: true }),
    nextRetryAt: timestamp("nextRetryAt", { mode: "date", withTimezone: true }),
    lastChargeAt: timestamp("lastChargeAt", { mode: "date", withTimezone: true }),
    cancelledAt: timestamp("cancelledAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_team_subscription_status_next_billing").on(table.status, table.nextBillingAt),
    index("idx_team_subscription_status_next_retry").on(table.status, table.nextRetryAt),
  ],
);

/** 정기결제 1회분 장부 기록. 유료 모드에서는 실제 결제가 아니라 월 이용료 장부 항목이다. orderId는 장부 주문번호와 1:1이다. */
export const teamSubscriptionCharges = pgTable(
  "team_subscription_charge",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organizationId")
      .notNull()
      .references(() => productionOrganizations.id, { onDelete: "cascade" }),
    orderId: text("orderId").notNull(),
    orderName: text("orderName").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull().default("KRW"),
    status: text("status").$type<TeamSubscriptionChargeStatus>().notNull().default("READY"),
    paymentKey: text("paymentKey"),
    method: text("method").notNull().default(""),
    receiptUrl: text("receiptUrl").notNull().default(""),
    failureCode: text("failureCode").notNull().default(""),
    cancelReason: text("cancelReason").notNull().default(""),
    cancelIdempotencyKey: text("cancelIdempotencyKey"),
    approvedAt: timestamp("approvedAt", { mode: "date", withTimezone: true }),
    refundedAt: timestamp("refundedAt", { mode: "date", withTimezone: true }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_team_subscription_charge_order_id").on(table.orderId),
    uniqueIndex("uq_team_subscription_charge_payment_key").on(table.paymentKey),
    index("idx_team_subscription_charge_org_created").on(table.organizationId, table.createdAt),
  ],
);
