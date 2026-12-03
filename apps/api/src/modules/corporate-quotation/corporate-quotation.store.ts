/**
 * corporate-quotation.store.ts — 법인 견적서 장부 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다.
 *
 * 전환 대상은 팀 요금제 청구(DONE만, 읽기 전용 원천으로 읽는다)와
 * 법인 결제(확인됨만, 읽기 전용 원천으로 읽는다)다.
 */
import { randomUUID } from "node:crypto";

import { and, asc, desc, eq } from "drizzle-orm";

import { db, dbPool } from "../../platform/database";
import {
  corporatePayments,
  type CorporatePaymentStatus,
} from "../../platform/database/schema/corporate-billing.schema";
import {
  corporateQuotationItems,
  corporateQuotations,
} from "../../platform/database/schema/corporate-quotation.schema";
import { teamSubscriptionCharges } from "../../platform/database/schema/team-subscription.schema";
import { isAdminUser } from "../../server/app-config";
import type {
  CorporateQuotationConversionTargetType,
  CorporateQuotationItemKind,
  CorporateQuotationStatus,
} from "../../platform/database/schema/corporate-quotation.schema";

export type {
  CorporateQuotationConversionTargetType,
  CorporateQuotationItemKind,
  CorporateQuotationStatus,
};

/** 관리자 여부 확인 seam. 테스트는 이 인터페이스를 주입한다. */
export interface CorporateQuotationAdminAccess {
  isAdmin(userId: string): Promise<boolean>;
}

export const dbCorporateQuotationAdminAccess: CorporateQuotationAdminAccess = {
  async isAdmin(userId) {
    return isAdminUser(userId);
  },
};

/** 조직 구성원의 역할. 정산 조회는 구성원 전원, 변경은 소유자·관리자만 한다. */
export type CorporateQuotationOrgRole =
  | "owner"
  | "admin"
  | "manager"
  | "member"
  | "guest";

export interface CorporateQuotationOrgAccess {
  getRole(userId: string, organizationId: string): Promise<CorporateQuotationOrgRole | null>;
}

export const dbCorporateQuotationOrgAccess: CorporateQuotationOrgAccess = {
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

export interface CorporateQuotationItemRecord {
  readonly id: string;
  readonly quotationId: string;
  readonly kind: CorporateQuotationItemKind;
  readonly description: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
  readonly amountKrw: number;
  readonly sortOrder: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CorporateQuotationRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly documentNumber: string;
  readonly status: CorporateQuotationStatus;
  readonly totalAmountKrw: number;
  readonly supplyAmountKrw: number;
  readonly vatAmountKrw: number;
  readonly currency: string;
  readonly companyName: string;
  readonly businessNumber: string;
  readonly representativeName: string;
  readonly address: string;
  readonly businessType: string;
  readonly businessCategory: string;
  readonly memo: string;
  readonly validUntil: Date;
  readonly issuedBy: string | null;
  readonly issuedAt: Date | null;
  readonly acceptedBy: string | null;
  readonly acceptedAt: Date | null;
  readonly convertedToType: CorporateQuotationConversionTargetType | null;
  readonly convertedToId: string | null;
  readonly convertedBy: string | null;
  readonly convertedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly cancelReason: string;
  readonly reviewedBy: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CorporateQuotationListFilter {
  readonly organizationId?: string;
  readonly status?: CorporateQuotationStatus;
  readonly limit: number;
}

export interface CorporateQuotationStore {
  getQuotation(id: string): Promise<CorporateQuotationRecord | null>;
  findQuotationByDocumentNumber(
    documentNumber: string,
  ): Promise<CorporateQuotationRecord | null>;
  createQuotation(
    record: Omit<CorporateQuotationRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
    items: readonly {
      kind: CorporateQuotationItemKind;
      description: string;
      quantity: number;
      unitPriceKrw: number;
      amountKrw: number;
      sortOrder: number;
    }[],
  ): Promise<CorporateQuotationRecord>;
  updateQuotation(
    id: string,
    patch: Partial<CorporateQuotationRecord>,
  ): Promise<CorporateQuotationRecord | null>;
  replaceQuotationItems(
    quotationId: string,
    items: readonly {
      kind: CorporateQuotationItemKind;
      description: string;
      quantity: number;
      unitPriceKrw: number;
      amountKrw: number;
      sortOrder: number;
    }[],
  ): Promise<CorporateQuotationItemRecord[]>;
  listQuotations(
    filter: CorporateQuotationListFilter,
  ): Promise<CorporateQuotationRecord[]>;
  listQuotationItems(
    quotationId: string,
  ): Promise<CorporateQuotationItemRecord[]>;
}

/** 전환 대상이 되는 팀 요금제 청구 1건 (DONE만 읽는다). */
export interface CorporateQuotationTeamChargeRow {
  readonly orderId: string;
  readonly orderName: string;
  readonly amountKrw: number;
  readonly method: string;
  readonly approvedAt: Date | null;
}

/** 전환 대상이 되는 법인 결제 1건 (확인됨만 연결한다). */
export interface CorporateQuotationCorporatePaymentRow {
  readonly id: string;
  readonly organizationId: string;
  readonly status: CorporatePaymentStatus;
}

/** 팀 요금제 청구·법인 결제 읽기 전용 원천. */
export interface CorporateQuotationChargeSource {
  getTeamChargeByOrderId(
    orderId: string,
  ): Promise<(CorporateQuotationTeamChargeRow & { organizationId: string }) | null>;
  getCorporatePaymentById(
    id: string,
  ): Promise<CorporateQuotationCorporatePaymentRow | null>;
}

export const dbCorporateQuotationChargeSource: CorporateQuotationChargeSource = {
  async getTeamChargeByOrderId(orderId) {
    const [row] = await db
      .select()
      .from(teamSubscriptionCharges)
      .where(and(
        eq(teamSubscriptionCharges.orderId, orderId),
        eq(teamSubscriptionCharges.status, "DONE"),
      ))
      .limit(1);
    if (!row) return null;
    return {
      orderId: row.orderId,
      orderName: row.orderName,
      amountKrw: row.amount,
      method: row.method,
      approvedAt: row.approvedAt,
      organizationId: row.organizationId,
    };
  },
  async getCorporatePaymentById(id) {
    const [row] = await db
      .select()
      .from(corporatePayments)
      .where(eq(corporatePayments.id, id))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      organizationId: row.organizationId,
      status: row.status,
    };
  },
};

export const dbCorporateQuotationStore: CorporateQuotationStore = {
  async getQuotation(id) {
    const [row] = await db
      .select()
      .from(corporateQuotations)
      .where(eq(corporateQuotations.id, id))
      .limit(1);
    return row ?? null;
  },
  async findQuotationByDocumentNumber(documentNumber) {
    const [row] = await db
      .select()
      .from(corporateQuotations)
      .where(eq(corporateQuotations.documentNumber, documentNumber))
      .limit(1);
    return row ?? null;
  },
  async createQuotation(record, items) {
    const now = new Date();
    const [row] = await db
      .insert(corporateQuotations)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("corporate_quotation_create_failed");
    await db.insert(corporateQuotationItems).values(
      items.map((item) => ({
        id: randomUUID(),
        quotationId: row.id,
        ...item,
        createdAt: now,
        updatedAt: now,
      })),
    );
    return row;
  },
  async updateQuotation(id, patch) {
    const [row] = await db
      .update(corporateQuotations)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(corporateQuotations.id, id))
      .returning();
    return row ?? null;
  },
  async replaceQuotationItems(quotationId, items) {
    const now = new Date();
    await db
      .delete(corporateQuotationItems)
      .where(eq(corporateQuotationItems.quotationId, quotationId));
    if (items.length === 0) return [];
    const rows = await db
      .insert(corporateQuotationItems)
      .values(items.map((item) => ({
        id: randomUUID(),
        quotationId,
        ...item,
        createdAt: now,
        updatedAt: now,
      })))
      .returning();
    return [...rows].sort((a, b) => a.sortOrder - b.sortOrder);
  },
  async listQuotations(filter) {
    const conditions = [];
    if (filter.organizationId) {
      conditions.push(eq(corporateQuotations.organizationId, filter.organizationId));
    }
    if (filter.status) {
      conditions.push(eq(corporateQuotations.status, filter.status));
    }
    const where = conditions.length === 1
      ? conditions[0]
      : conditions.length > 1
        ? and(...conditions)
        : undefined;
    return db
      .select()
      .from(corporateQuotations)
      .where(where)
      .orderBy(desc(corporateQuotations.createdAt))
      .limit(filter.limit);
  },
  async listQuotationItems(quotationId) {
    return db
      .select()
      .from(corporateQuotationItems)
      .where(eq(corporateQuotationItems.quotationId, quotationId))
      .orderBy(asc(corporateQuotationItems.sortOrder));
  },
};

/** 테스트용 인메모리 저장소. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryCorporateQuotationStore implements CorporateQuotationStore {
  private quotations = new Map<string, CorporateQuotationRecord>();
  private items = new Map<string, CorporateQuotationItemRecord[]>();

  async getQuotation(id: string) {
    return this.quotations.get(id) ?? null;
  }

  async findQuotationByDocumentNumber(documentNumber: string) {
    return [...this.quotations.values()].find(
      (row) => row.documentNumber === documentNumber,
    ) ?? null;
  }

  async createQuotation(
    record: Omit<CorporateQuotationRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
    items: readonly {
      kind: CorporateQuotationItemKind;
      description: string;
      quantity: number;
      unitPriceKrw: number;
      amountKrw: number;
      sortOrder: number;
    }[],
  ) {
    const now = new Date();
    const row: CorporateQuotationRecord = {
      ...record,
      createdAt: now,
      updatedAt: now,
    };
    this.quotations.set(row.id, row);
    this.items.set(row.id, items.map((item) => ({
      id: randomUUID(),
      quotationId: row.id,
      ...item,
      createdAt: now,
      updatedAt: now,
    })));
    return row;
  }

  async updateQuotation(
    id: string,
    patch: Partial<CorporateQuotationRecord>,
  ) {
    const existing = this.quotations.get(id);
    if (!existing) return null;
    const updated: CorporateQuotationRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.quotations.set(id, updated);
    return updated;
  }

  async replaceQuotationItems(
    quotationId: string,
    items: readonly {
      kind: CorporateQuotationItemKind;
      description: string;
      quantity: number;
      unitPriceKrw: number;
      amountKrw: number;
      sortOrder: number;
    }[],
  ) {
    const now = new Date();
    const rows = items.map((item) => ({
      id: randomUUID(),
      quotationId,
      ...item,
      createdAt: now,
      updatedAt: now,
    }));
    this.items.set(quotationId, rows);
    return rows;
  }

  async listQuotations(filter: CorporateQuotationListFilter) {
    return [...this.quotations.values()]
      .filter((row) => !filter.organizationId || row.organizationId === filter.organizationId)
      .filter((row) => !filter.status || row.status === filter.status)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())
      .slice(0, filter.limit);
  }

  async listQuotationItems(quotationId: string) {
    return [...(this.items.get(quotationId) ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }
}

/** 테스트용 인메모리 팀 요금제 청구·법인 결제 원천. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryCorporateQuotationChargeSource
implements CorporateQuotationChargeSource {
  private charges: (CorporateQuotationTeamChargeRow & { organizationId: string })[] = [];
  private payments: CorporateQuotationCorporatePaymentRow[] = [];

  setCharges(
    charges: readonly (CorporateQuotationTeamChargeRow & { organizationId: string })[],
  ): void {
    this.charges = [...charges];
  }

  setPayments(
    payments: readonly CorporateQuotationCorporatePaymentRow[],
  ): void {
    this.payments = [...payments];
  }

  async getTeamChargeByOrderId(orderId: string) {
    return this.charges.find((row) => row.orderId === orderId) ?? null;
  }

  async getCorporatePaymentById(id: string) {
    return this.payments.find((row) => row.id === id) ?? null;
  }
}

export function createCorporateQuotationId(): string {
  return randomUUID();
}
