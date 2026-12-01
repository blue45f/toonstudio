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

export type CorporateQuotationStatus =
  | "draft"
  | "issued"
  | "accepted"
  | "cancelled";

/** 견적서에 기록되는 유효 상태. 만료는 저장 상태가 아니라 파생 상태다. */
export type CorporateQuotationEffectiveStatus =
  | CorporateQuotationStatus
  | "expired";

export type CorporateQuotationItemKind =
  | "team_subscription"
  | "studio_service"
  | "institution_license"
  | "other";

/** 수락된 견적서의 전환 대상. 법인 결제는 0145 장부가 합쳐진 뒤 검증한다. */
export type CorporateQuotationConversionTargetType =
  | "team_subscription_charge"
  | "corporate_payment";

/**
 * 법인 고객용 견적서 장부.
 *
 * 사업자 등록 전이라 실제 결제는 하지 않는다. 이 테이블은 법인 고객이
 * 팀 요금제·스튜디오 서비스·일괄 이용권을 구매하기 전에 받는 견적서
 * 기록이다: 조직 소유자·관리자가 품목과 공급받는 자 정보를 적어 초안을
 * 만들고 발행하면, 법인 고객 측(조직 소유자·관리자)이 유효기간 안에
 * 수락한다. 수락된 견적서는 팀 요금제 청구나 법인 결제로 전환할 수
 * 있는 연결 고리(전환 대상 종류·식별자)를 남긴다.
 *
 * 만료는 저장하지 않는다. 발행됨 상태인데 유효기간이 지난 견적서는
 * 조회할 때 만료로 본다 (별도 스윕 작업이 없다). 발행된 견적서는
 * 품목을 바꾸지 않고, 유효기간을 바꾸려면 취소하고 새로 만든다.
 *
 * 사업자등록번호는 체크섬 검증 뒤 저장하고 응답에서는 마스킹한다.
 * 금액은 부가세 포함 총액 기준이다. 공급가액은 내림(총액 × 10 / 11),
 * 부가세는 총액 − 공급가액으로 합이 총액과 정확히 맞는다
 * (세금계산서 장부와 같은 규칙).
 */
export const corporateQuotations = pgTable(
  "corporate_quotation",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organizationId")
      .notNull()
      .references(() => productionOrganizations.id, { onDelete: "cascade" }),
    /** 견적서 문서번호 (`TS-QUO-YYYYMM-xxxxxxxx`). */
    documentNumber: text("documentNumber").notNull(),
    status: text("status")
      .$type<CorporateQuotationStatus>()
      .notNull()
      .default("draft"),
    /** 부가세 포함 총액 (원). 품목 합계와 같다. */
    totalAmountKrw: integer("totalAmountKrw").notNull(),
    /** 공급가액 (원). 내림(총액 × 10 / 11)이다. */
    supplyAmountKrw: integer("supplyAmountKrw").notNull(),
    /** 부가세 (원). 총액 − 공급가액이다. */
    vatAmountKrw: integer("vatAmountKrw").notNull(),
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
    /** 견적 요청 메모. */
    memo: text("memo").notNull().default(""),
    /** 견적 유효기간. 발행됨 상태에서 이 기한이 지나면 만료로 본다. */
    validUntil: timestamp("validUntil", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    issuedBy: text("issuedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    issuedAt: timestamp("issuedAt", { mode: "date", withTimezone: true }),
    acceptedBy: text("acceptedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    acceptedAt: timestamp("acceptedAt", {
      mode: "date",
      withTimezone: true,
    }),
    /** 전환 대상 종류: 팀 요금제 청구 또는 법인 결제. */
    convertedToType: text("convertedToType").$type<CorporateQuotationConversionTargetType>(),
    /** 전환 대상 식별자: 팀 요금제 청구 orderId 또는 법인 결제 id. */
    convertedToId: text("convertedToId"),
    convertedBy: text("convertedBy").references(() => users.id, {
      onDelete: "set null",
    }),
    convertedAt: timestamp("convertedAt", {
      mode: "date",
      withTimezone: true,
    }),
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
    uniqueIndex("uq_corporate_quotation_document_number").on(
      table.documentNumber,
    ),
    index("idx_corporate_quotation_org_created").on(
      table.organizationId,
      table.createdAt,
    ),
    index("idx_corporate_quotation_status_created").on(
      table.status,
      table.createdAt,
    ),
    index("idx_corporate_quotation_org_valid").on(
      table.organizationId,
      table.validUntil,
    ),
    check(
      "corporate_quotation_status_check",
      sql`${table.status} in ('draft', 'issued', 'accepted', 'cancelled')`,
    ),
    check(
      "corporate_quotation_amounts_check",
      sql`${table.supplyAmountKrw} >= 0 and ${table.vatAmountKrw} >= 0 and ${table.totalAmountKrw} > 0 and ${table.totalAmountKrw} = ${table.supplyAmountKrw} + ${table.vatAmountKrw}`,
    ),
    check(
      "corporate_quotation_business_number_check",
      sql`${table.businessNumber} ~ '^\\\\d{10}$'`,
    ),
    check(
      "corporate_quotation_conversion_check",
      sql`(${table.convertedToType} is null and ${table.convertedToId} is null) or (${table.convertedToType} in ('team_subscription_charge', 'corporate_payment') and ${table.convertedToId} is not null)`,
    ),
  ],
);

/**
 * 견적서 품목 1건.
 *
 * 품목 금액은 수량 × 단가로 서버에서 계산한다 (클라이언트가 보낸
 * 합계는 신뢰하지 않는다). 견적서 총액은 품목 합계와 같다.
 * 견적서를 지우면 품목도 함께 지워진다.
 */
export const corporateQuotationItems = pgTable(
  "corporate_quotation_item",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    quotationId: text("quotationId")
      .notNull()
      .references(() => corporateQuotations.id, { onDelete: "cascade" }),
    kind: text("kind").$type<CorporateQuotationItemKind>().notNull(),
    /** 품목 설명 (예: 팀 5석 12개월, 교육 기관 일괄 이용권 100석). */
    description: text("description").notNull(),
    quantity: integer("quantity").notNull(),
    /** 단가 (원, 부가세 포함). */
    unitPriceKrw: integer("unitPriceKrw").notNull(),
    /** 품목 금액 (원). 수량 × 단가다. */
    amountKrw: integer("amountKrw").notNull(),
    /** 품목 표시 순서. */
    sortOrder: integer("sortOrder").notNull().default(0),
    createdAt: timestamp("createdAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { mode: "date", withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_corporate_quotation_item_quotation").on(
      table.quotationId,
      table.sortOrder,
    ),
    check(
      "corporate_quotation_item_kind_check",
      sql`${table.kind} in ('team_subscription', 'studio_service', 'institution_license', 'other')`,
    ),
    check(
      "corporate_quotation_item_quantity_check",
      sql`${table.quantity} >= 1 and ${table.quantity} <= 10000`,
    ),
    check(
      "corporate_quotation_item_amount_check",
      sql`${table.unitPriceKrw} > 0 and ${table.amountKrw} > 0 and ${table.amountKrw} = ${table.quantity} * ${table.unitPriceKrw}`,
    ),
  ],
);
