/**
 * corporate-billing.store.ts — 법인 결제·세금계산서 장부 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다.
 *
 * 세금계산서 근거는 팀 요금제 청구(`team_subscription_charge`,
 * DONE만)와 확인된 법인 결제다. 팀 요금제 청구는 읽기 전용
 * 원천(charge source)으로만 읽고 이 모듈에서 쓰지 않는다.
 * 계좌번호 전체·카드번호는 저장하지 않는다.
 */
import { randomUUID } from "node:crypto";

import { and, asc, desc, eq, gte, lt } from "drizzle-orm";

import { db, dbPool } from "../../platform/database";
import {
  corporatePayments,
  corporateTaxInvoices,
} from "../../platform/database/schema/corporate-billing.schema";
import { teamSubscriptionCharges } from "../../platform/database/schema/team-subscription.schema";
import { isAdminUser } from "../../server/app-config";
import type {
  CorporatePaymentMethod,
  CorporatePaymentStatus,
  CorporateTaxInvoiceSourceType,
  CorporateTaxInvoiceStatus,
} from "../../platform/database/schema/corporate-billing.schema";

export type {
  CorporatePaymentMethod,
  CorporatePaymentStatus,
  CorporateTaxInvoiceSourceType,
  CorporateTaxInvoiceStatus,
};

/** 관리자 여부 확인 seam. 테스트는 이 인터페이스를 주입한다. */
export interface CorporateBillingAdminAccess {
  isAdmin(userId: string): Promise<boolean>;
}

export const dbCorporateBillingAdminAccess: CorporateBillingAdminAccess = {
  async isAdmin(userId) {
    return isAdminUser(userId);
  },
};

/** 조직 구성원의 역할. 정산 조회는 구성원 전원, 변경은 소유자·관리자만 한다. */
export type CorporateBillingOrgRole =
  | "owner"
  | "admin"
  | "manager"
  | "member"
  | "guest";

export interface CorporateBillingOrgAccess {
  getRole(userId: string, organizationId: string): Promise<CorporateBillingOrgRole | null>;
}

export const dbCorporateBillingOrgAccess: CorporateBillingOrgAccess = {
  async getRole(userId, organizationId) {
    const result = await dbPool.query<{ role: string }>(
      `SELECT role FROM production_organization_member
       WHERE organization_id = $1 AND user_id = $2 LIMIT 1`,
      [organizationId, userId],
    );
    const role = result.rows[0]?.role;
    return role === "owner" || role === "admin" || role === "manager"
      || role === "member" || role === "guest"
      ? role
      : null;
  },
};

export interface CorporateTaxInvoiceRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly documentNumber: string;
  readonly status: CorporateTaxInvoiceStatus;
  readonly sourceType: CorporateTaxInvoiceSourceType;
  readonly sourceId: string;
  readonly period: string;
  readonly supplyAmountKrw: number;
  readonly vatAmountKrw: number;
  readonly totalAmountKrw: number;
  readonly currency: string;
  readonly companyName: string;
  readonly businessNumber: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType: string;
  readonly businessCategory: string;
  readonly memo: string;
  readonly issuedBy: string | null;
  readonly issuedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string;
  readonly reviewedBy: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CorporatePaymentRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly method: CorporatePaymentMethod;
  readonly status: CorporatePaymentStatus;
  readonly amountKrw: number;
  readonly currency: string;
  readonly period: string;
  readonly dueAt: Date | null;
  readonly reference: string;
  readonly bankName: string;
  readonly accountHolder: string;
  readonly accountLast4: string;
  readonly adminNote: string;
  readonly createdBy: string | null;
  readonly reviewedBy: string | null;
  readonly confirmedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** 세금계산서 근거가 되는 팀 요금제 청구 1건 (DONE만 읽는다). */
export interface CorporateBillingTeamChargeRow {
  readonly orderId: string;
  readonly orderName: string;
  readonly amountKrw: number;
  readonly method: string;
  readonly approvedAt: Date | null;
}

export interface CorporateTaxInvoiceListFilter {
  readonly organizationId?: string;
  readonly status?: CorporateTaxInvoiceStatus;
  readonly limit: number;
}

export interface CorporatePaymentListFilter {
  readonly organizationId?: string;
  readonly status?: CorporatePaymentStatus;
  readonly period?: string;
  readonly limit: number;
}

export interface CorporateBillingStore {
  findTaxInvoiceBySource(
    sourceType: CorporateTaxInvoiceSourceType,
    sourceId: string,
  ): Promise<CorporateTaxInvoiceRecord | null>;
  getTaxInvoice(id: string): Promise<CorporateTaxInvoiceRecord | null>;
  createTaxInvoice(
    record: Omit<CorporateTaxInvoiceRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
  ): Promise<CorporateTaxInvoiceRecord>;
  updateTaxInvoice(
    id: string,
    patch: Partial<CorporateTaxInvoiceRecord>,
  ): Promise<CorporateTaxInvoiceRecord | null>;
  listTaxInvoices(
    filter: CorporateTaxInvoiceListFilter,
  ): Promise<CorporateTaxInvoiceRecord[]>;
  getPayment(id: string): Promise<CorporatePaymentRecord | null>;
  createPayment(
    record: Omit<CorporatePaymentRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
  ): Promise<CorporatePaymentRecord>;
  updatePayment(
    id: string,
    patch: Partial<CorporatePaymentRecord>,
  ): Promise<CorporatePaymentRecord | null>;
  listPayments(
    filter: CorporatePaymentListFilter,
  ): Promise<CorporatePaymentRecord[]>;
}

/** 팀 요금제 청구 읽기 전용 원천. */
export interface CorporateBillingChargeSource {
  /** 조직의 결제 완료(DONE) 청구를 승인일 기준으로 읽는다. */
  listDoneTeamCharges(
    organizationId: string,
    from: Date,
    to: Date,
  ): Promise<CorporateBillingTeamChargeRow[]>;
  getTeamChargeByOrderId(
    orderId: string,
  ): Promise<(CorporateBillingTeamChargeRow & { organizationId: string }) | null>;
}

export const dbCorporateBillingChargeSource: CorporateBillingChargeSource = {
  async listDoneTeamCharges(organizationId, from, to) {
    const rows = await db
      .select()
      .from(teamSubscriptionCharges)
      .where(and(
        eq(teamSubscriptionCharges.organizationId, organizationId),
        eq(teamSubscriptionCharges.status, "DONE"),
        gte(teamSubscriptionCharges.approvedAt, from),
        lt(teamSubscriptionCharges.approvedAt, to),
      ))
      .orderBy(asc(teamSubscriptionCharges.approvedAt));
    return rows.map(toTeamChargeRow);
  },
  async getTeamChargeByOrderId(orderId) {
    const [row] = await db
      .select()
      .from(teamSubscriptionCharges)
      .where(and(
        eq(teamSubscriptionCharges.orderId, orderId),
        eq(teamSubscriptionCharges.status, "DONE"),
      ))
      .limit(1);
    return row
      ? { ...toTeamChargeRow(row), organizationId: row.organizationId }
      : null;
  },
};

function toTeamChargeRow(
  row: typeof teamSubscriptionCharges.$inferSelect,
): CorporateBillingTeamChargeRow {
  return {
    orderId: row.orderId,
    orderName: row.orderName,
    amountKrw: row.amount,
    method: row.method,
    approvedAt: row.approvedAt,
  };
}

export const dbCorporateBillingStore: CorporateBillingStore = {
  async findTaxInvoiceBySource(sourceType, sourceId) {
    const [row] = await db
      .select()
      .from(corporateTaxInvoices)
      .where(and(
        eq(corporateTaxInvoices.sourceType, sourceType),
        eq(corporateTaxInvoices.sourceId, sourceId),
      ))
      .limit(1);
    return row ?? null;
  },
  async getTaxInvoice(id) {
    const [row] = await db
      .select()
      .from(corporateTaxInvoices)
      .where(eq(corporateTaxInvoices.id, id))
      .limit(1);
    return row ?? null;
  },
  async createTaxInvoice(record) {
    const now = new Date();
    const [row] = await db
      .insert(corporateTaxInvoices)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("corporate_tax_invoice_create_failed");
    return row;
  },
  async updateTaxInvoice(id, patch) {
    const [row] = await db
      .update(corporateTaxInvoices)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(corporateTaxInvoices.id, id))
      .returning();
    return row ?? null;
  },
  async listTaxInvoices(filter) {
    const conditions = [];
    if (filter.organizationId) {
      conditions.push(eq(corporateTaxInvoices.organizationId, filter.organizationId));
    }
    if (filter.status) {
      conditions.push(eq(corporateTaxInvoices.status, filter.status));
    }
    const where = conditions.length === 1
      ? conditions[0]
      : conditions.length > 1
        ? and(...conditions)
        : undefined;
    return db
      .select()
      .from(corporateTaxInvoices)
      .where(where)
      .orderBy(desc(corporateTaxInvoices.createdAt))
      .limit(filter.limit);
  },
  async getPayment(id) {
    const [row] = await db
      .select()
      .from(corporatePayments)
      .where(eq(corporatePayments.id, id))
      .limit(1);
    return row ?? null;
  },
  async createPayment(record) {
    const now = new Date();
    const [row] = await db
      .insert(corporatePayments)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("corporate_payment_create_failed");
    return row;
  },
  async updatePayment(id, patch) {
    const [row] = await db
      .update(corporatePayments)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(corporatePayments.id, id))
      .returning();
    return row ?? null;
  },
  async listPayments(filter) {
    const conditions = [];
    if (filter.organizationId) {
      conditions.push(eq(corporatePayments.organizationId, filter.organizationId));
    }
    if (filter.status) {
      conditions.push(eq(corporatePayments.status, filter.status));
    }
    if (filter.period) {
      conditions.push(eq(corporatePayments.period, filter.period));
    }
    const where = conditions.length === 1
      ? conditions[0]
      : conditions.length > 1
        ? and(...conditions)
        : undefined;
    return db
      .select()
      .from(corporatePayments)
      .where(where)
      .orderBy(desc(corporatePayments.createdAt))
      .limit(filter.limit);
  },
};

/** 테스트용 인메모리 저장소. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryCorporateBillingStore implements CorporateBillingStore {
  private invoices = new Map<string, CorporateTaxInvoiceRecord>();
  private payments = new Map<string, CorporatePaymentRecord>();

  async findTaxInvoiceBySource(
    sourceType: CorporateTaxInvoiceSourceType,
    sourceId: string,
  ) {
    return [...this.invoices.values()].find(
      (row) => row.sourceType === sourceType && row.sourceId === sourceId,
    ) ?? null;
  }

  async getTaxInvoice(id: string) {
    return this.invoices.get(id) ?? null;
  }

  async createTaxInvoice(
    record: Omit<CorporateTaxInvoiceRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
  ) {
    const now = new Date();
    const row: CorporateTaxInvoiceRecord = {
      ...record,
      createdAt: now,
      updatedAt: now,
    };
    this.invoices.set(row.id, row);
    return row;
  }

  async updateTaxInvoice(
    id: string,
    patch: Partial<CorporateTaxInvoiceRecord>,
  ) {
    const existing = this.invoices.get(id);
    if (!existing) return null;
    const updated: CorporateTaxInvoiceRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.invoices.set(id, updated);
    return updated;
  }

  async listTaxInvoices(filter: CorporateTaxInvoiceListFilter) {
    return [...this.invoices.values()]
      .filter((row) => !filter.organizationId || row.organizationId === filter.organizationId)
      .filter((row) => !filter.status || row.status === filter.status)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())
      .slice(0, filter.limit);
  }

  async getPayment(id: string) {
    return this.payments.get(id) ?? null;
  }

  async createPayment(
    record: Omit<CorporatePaymentRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
  ) {
    const now = new Date();
    const row: CorporatePaymentRecord = {
      ...record,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(row.id, row);
    return row;
  }

  async updatePayment(
    id: string,
    patch: Partial<CorporatePaymentRecord>,
  ) {
    const existing = this.payments.get(id);
    if (!existing) return null;
    const updated: CorporatePaymentRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.payments.set(id, updated);
    return updated;
  }

  async listPayments(filter: CorporatePaymentListFilter) {
    return [...this.payments.values()]
      .filter((row) => !filter.organizationId || row.organizationId === filter.organizationId)
      .filter((row) => !filter.status || row.status === filter.status)
      .filter((row) => !filter.period || row.period === filter.period)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())
      .slice(0, filter.limit);
  }
}

/** 테스트용 인메모리 팀 요금제 청구 원천. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryCorporateBillingChargeSource
implements CorporateBillingChargeSource {
  private charges: (CorporateBillingTeamChargeRow & { organizationId: string })[] = [];

  setCharges(
    charges: readonly (CorporateBillingTeamChargeRow & { organizationId: string })[],
  ): void {
    this.charges = [...charges];
  }

  addCharge(
    charge: CorporateBillingTeamChargeRow & { organizationId: string },
  ): void {
    this.charges.push(charge);
  }

  async listDoneTeamCharges(organizationId: string, from: Date, to: Date) {
    return this.charges
      .filter((row) => row.organizationId === organizationId)
      .filter((row) => {
        if (!row.approvedAt) return false;
        const at = row.approvedAt.getTime();
        return at >= from.getTime() && at < to.getTime();
      })
      .sort((a, b) => (a.approvedAt?.valueOf() ?? 0) - (b.approvedAt?.valueOf() ?? 0));
  }

  async getTeamChargeByOrderId(orderId: string) {
    return this.charges.find((row) => row.orderId === orderId) ?? null;
  }
}

export function createCorporateBillingId(): string {
  return randomUUID();
}
