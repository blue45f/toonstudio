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
import { productionOrganizations } from "./organization.schema";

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

/**
 * 법인 고객용 세금계산서 장부.
 *
 * 사업자 등록 전이라 국세청 전송·전자세금계산서 발행은 하지 않는다.
 * 이 테이블은 발행한 세금계산서의 장부 기록이다: 조직이 팀 요금제
 * 청구(DONE)나 확인된 법인 결제를 근거로 발행 요청하면 공급가액·
 * 부가세 10%·총액을 계산해 발행 상태로 남긴다. 취소는 관리자만
 * 사유를 남기고 할 수 있다.
 *
 * 사업자등록번호는 체크섬 검증 뒤 저장하고 응답에서는 마스킹한다.
 * 계좌번호 전체·카드번호는 저장하지 않는다 (법인 결제 테이블 참조).
 *
 * 근거 1건당 세금계산서 1건이다 (sourceType + sourceId 유일).
 */
export const corporateTaxInvoices = pgTable(
  "corporate_tax_invoice",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organizationId")
      .notNull()
      .references(() => productionOrganizations.id, { onDelete: "cascade" }),
    /** 세금계산서 문서번호 (`TS-TAX-YYYYMM-xxxxxxxx`). */
    documentNumber: text("documentNumber").notNull(),
    status: text("status")
      .$type<CorporateTaxInvoiceStatus>()
      .notNull()
      .default("issued"),
    /** 근거 종류: 팀 요금제 청구 또는 법인 결제. */
    sourceType: text("sourceType")
      .$type<CorporateTaxInvoiceSourceType>()
      .notNull(),
    /** 근거 식별자: 팀 요금제 청구 orderId 또는 법인 결제 id. */
    sourceId: text("sourceId").notNull(),
    /** 귀속 월(한국 시간 기준 `YYYY-MM`). 근거 청구의 승인월 또는 법인 결제의 귀속월이다. */
    period: text("period").notNull(),
    /** 공급가액 (원). */
    supplyAmountKrw: integer("supplyAmountKrw").notNull(),
    /** 부가세 (원). 총액 − 공급가액이다. */
    vatAmountKrw: integer("vatAmountKrw").notNull(),
    /** 부가세 포함 총액 (원). */
    totalAmountKrw: integer("totalAmountKrw").notNull(),
    currency: text("currency").notNull().default("KRW"),
    /** 공급받는 자 상호. */
    companyName: text("companyName").notNull(),
    /** 공급받는 자 사업자등록번호 (하이픈 없는 10자리 숫자). */
    businessNumber: text("businessNumber").notNull(),
    /** 공급받는 자 대표자명. */
    representativeName: text("representativeName").notNull(),
    /** 공급받는 자 주소. */
    address: text("address").notNull(),
    /** 업태. */
    businessType: text("businessType").notNull().default(""),
    /** 종목. */
    businessCategory: text("businessCategory").notNull().default(""),
    /** 발행 요청 메모. */
    memo: text("memo").notNull().default(""),
    issuedBy: text("issuedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    issuedAt: timestamp("issuedAt", { mode: "date", withTimezone: true }),
    cancelledAt: timestamp("cancelledAt", {
      mode: "date",
      withTimezone: true,
    }),
    cancelReason: text("cancelReason").notNull().default(""),
    reviewedBy: text("reviewedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_corporate_tax_invoice_document_number").on(
      table.documentNumber,
    ),
    uniqueIndex("uq_corporate_tax_invoice_source").on(
      table.sourceType,
      table.sourceId,
    ),
    index("idx_corporate_tax_invoice_org_created").on(
      table.organizationId,
      table.createdAt,
    ),
    index("idx_corporate_tax_invoice_org_period").on(
      table.organizationId,
      table.period,
    ),
    index("idx_corporate_tax_invoice_status_created").on(
      table.status,
      table.createdAt,
    ),
    check(
      "corporate_tax_invoice_status_check",
      sql`${table.status} in ('issued', 'cancelled')`,
    ),
    check(
      "corporate_tax_invoice_source_type_check",
      sql`${table.sourceType} in ('team_subscription_charge', 'corporate_payment')`,
    ),
    check(
      "corporate_tax_invoice_amounts_check",
      sql`${table.supplyAmountKrw} >= 0 and ${table.vatAmountKrw} >= 0 and ${table.totalAmountKrw} > 0 and ${table.totalAmountKrw} = ${table.supplyAmountKrw} + ${table.vatAmountKrw}`,
    ),
    check(
      "corporate_tax_invoice_business_number_check",
      sql`${table.businessNumber} ~ '^\\\\d{10}$'`,
    ),
    check(
      "corporate_tax_invoice_period_check",
      sql`${table.period} ~ '^\\\\d{4}-(0[1-9]|1[0-2])$'`,
    ),
  ],
);

/**
 * 법인 결제 장부.
 *
 * 사업자 등록 전이라 실제 송금·카드 승인·PG 호출은 하지 않는다.
 * 조직 소유자·관리자가 법인카드·계좌이체·후불 결제 기록을 남기면
 * 관리자가 입금·승인 확인 뒤 확인됨으로 바꾼다. 후불은 납부기한을
 * 두고 기한이 지나면 연체로 본다.
 *
 * 계좌번호 전체는 저장하지 않는다 (은행명·예금주·뒤 4자리만).
 * 카드번호는 저장하지 않고 승인 참조(승인번호 등)만 둔다.
 */
export const corporatePayments = pgTable(
  "corporate_payment",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organizationId")
      .notNull()
      .references(() => productionOrganizations.id, { onDelete: "cascade" }),
    method: text("method").$type<CorporatePaymentMethod>().notNull(),
    status: text("status")
      .$type<CorporatePaymentStatus>()
      .notNull()
      .default("pending"),
    /** 결제 금액 (원). */
    amountKrw: integer("amountKrw").notNull(),
    currency: text("currency").notNull().default("KRW"),
    /** 귀속 월(한국 시간 기준 `YYYY-MM`). */
    period: text("period").notNull(),
    /** 후불 납부기한. 카드·계좌이체는 비워 둔다. */
    dueAt: timestamp("dueAt", { mode: "date", withTimezone: true }),
    /** 참조: 계좌이체는 입금자명, 법인카드는 승인번호, 후불은 청구서 번호 등. */
    reference: text("reference").notNull().default(""),
    /** 계좌이체 은행명. */
    bankName: text("bankName").notNull().default(""),
    /** 계좌이체 예금주. */
    accountHolder: text("accountHolder").notNull().default(""),
    /** 계좌번호 뒤 4자리. 전체 계좌번호는 저장하지 않는다. */
    accountLast4: text("accountLast4").notNull().default(""),
    adminNote: text("adminNote").notNull().default(""),
    createdBy: text("createdBy").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedBy: text("reviewedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    confirmedAt: timestamp("confirmedAt", {
      mode: "date",
      withTimezone: true,
    }),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_corporate_payment_org_created").on(
      table.organizationId,
      table.createdAt,
    ),
    index("idx_corporate_payment_status_period").on(
      table.status,
      table.period,
    ),
    index("idx_corporate_payment_method_due").on(
      table.method,
      table.dueAt,
    ),
    check(
      "corporate_payment_method_check",
      sql`${table.method} in ('card', 'bank_transfer', 'postpaid')`,
    ),
    check(
      "corporate_payment_status_check",
      sql`${table.status} in ('pending', 'confirmed', 'failed', 'cancelled')`,
    ),
    check(
      "corporate_payment_period_check",
      sql`${table.period} ~ '^\\\\d{4}-(0[1-9]|1[0-2])$'`,
    ),
    check(
      "corporate_payment_amount_check",
      sql`${table.amountKrw} > 0`,
    ),
    check(
      "corporate_payment_account_last4_check",
      sql`${table.accountLast4} = '' or ${table.accountLast4} ~ '^\\\\d{4}$'`,
    ),
    check(
      "corporate_payment_postpaid_due_check",
      sql`${table.method} <> 'postpaid' or ${table.dueAt} is not null`,
    ),
  ],
);
