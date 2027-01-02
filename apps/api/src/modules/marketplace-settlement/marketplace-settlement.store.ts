/**
 * marketplace-settlement.store.ts — 마켓 판매자 정산 기록 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다.
 *
 * 판매액 원천은 상거래 주문(commerce_order)이다. 마켓 주문의
 * productId는 `판매자ID/패키지ID` 형태이므로 판매자는 productId의
 * 첫 부분으로 가린다. 스타터 카탈로그 상품은 리소스 행이 없을 수 있어
 * 리소스 조인 대신 productId로 가리는 방식을 쓴다.
 * 정산 대상은 결제 완료(DONE) 또는 부분 환불(PARTIAL_CANCELED) 주문 중
 * 잔액(balanceAmount)이 0보다 큰 주문이며, 금액은 잔액을 쓴다
 * (환불분 제외).
 */
import { randomUUID } from "node:crypto";

import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  sql,
} from "drizzle-orm";

import { commerceOrders, db } from "../../platform/database";
import {
  marketplaceSellerSettlementItems,
  marketplaceSellerSettlements,
} from "../../platform/database/schema/marketplace-settlement.schema";
import { isAdminUser } from "../../server/app-config";
import {
  settlementPeriodFor,
  type MarketplaceSettlementStatus,
} from "./marketplace-settlement.policy";

/** 관리자 여부 확인 seam. 테스트는 이 인터페이스를 주입한다. */
export interface MarketplaceSettlementAdminAccess {
  isAdmin(userId: string): Promise<boolean>;
}

export const dbMarketplaceSettlementAdminAccess: MarketplaceSettlementAdminAccess = {
  async isAdmin(userId) {
    return isAdminUser(userId);
  },
};

export type { MarketplaceSettlementStatus };

export interface MarketplaceSettlementRecord {
  readonly id: string;
  readonly sellerId: string;
  readonly period: string;
  readonly status: MarketplaceSettlementStatus;
  readonly previousStatus: MarketplaceSettlementStatus | null;
  readonly grossAmountKrw: number;
  readonly platformFeeKrw: number;
  readonly netAmountKrw: number;
  readonly orderCount: number;
  readonly feeRateNumerator: number;
  readonly feeRateDenominator: number;
  readonly currency: string;
  readonly requestedAt: Date | null;
  readonly approvedAt: Date | null;
  readonly paidAt: Date | null;
  readonly heldAt: Date | null;
  readonly holdReason: string;
  readonly payoutReference: string;
  readonly adminNote: string;
  readonly reviewedBy: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface MarketplaceSettlementItemRecord {
  readonly id: string;
  readonly settlementId: string;
  readonly orderId: string | null;
  readonly orderPublicId: string;
  readonly productId: string;
  readonly productName: string;
  readonly resourceId: string;
  readonly buyerId: string;
  readonly grossAmountKrw: number;
  readonly platformFeeKrw: number;
  readonly netAmountKrw: number;
  readonly approvedAt: Date | null;
  readonly createdAt: Date;
}

/** 정산에 넣을 판매 1건. 금액은 주문 잔액(환불분 제외)이다. */
export interface MarketplaceSettlementSaleRow {
  readonly orderId: string;
  readonly orderPublicId: string;
  readonly productId: string;
  readonly productName: string;
  readonly resourceId: string;
  readonly buyerId: string;
  readonly grossAmountKrw: number;
  readonly approvedAt: Date | null;
}

export interface MarketplaceSettlementOrderBalance {
  readonly orderId: string;
  readonly balanceAmountKrw: number;
  readonly providerStatus: string;
}

export interface MarketplaceSettlementListFilter {
  readonly sellerId?: string;
  readonly status?: MarketplaceSettlementStatus;
  readonly period?: string;
  readonly limit: number;
}

export interface MarketplaceSettlementStore {
  findSettlement(
    sellerId: string,
    period: string,
  ): Promise<MarketplaceSettlementRecord | null>;
  getSettlement(id: string): Promise<MarketplaceSettlementRecord | null>;
  createSettlement(
    record: Omit<MarketplaceSettlementRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
  ): Promise<MarketplaceSettlementRecord>;
  updateSettlement(
    id: string,
    patch: Partial<MarketplaceSettlementRecord>,
    expectedStatus?: MarketplaceSettlementStatus,
  ): Promise<MarketplaceSettlementRecord | null>;
  listSettlements(
    filter: MarketplaceSettlementListFilter,
  ): Promise<MarketplaceSettlementRecord[]>;
  listItems(
    settlementId: string,
  ): Promise<MarketplaceSettlementItemRecord[]>;
  createItems(
    items: (Omit<MarketplaceSettlementItemRecord, "id" | "createdAt"> & {
      id: string;
    })[],
  ): Promise<MarketplaceSettlementItemRecord[]>;
  /** 정산 헤더와 항목을 한 트랜잭션으로 만든다. 항목 없는 정산이 남지 않는다. */
  createSettlementWithItems(
    record: Omit<MarketplaceSettlementRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
    items: (Omit<MarketplaceSettlementItemRecord, "id" | "createdAt"> & {
      id: string;
    })[],
  ): Promise<MarketplaceSettlementRecord>;
}

export interface MarketplaceSettlementSalesSource {
  listPaidSales(
    sellerId: string,
    from: Date,
    to: Date,
  ): Promise<MarketplaceSettlementSaleRow[]>;
  listSellerIdsWithSales(from: Date, to: Date): Promise<string[]>;
  /** 판매자가 결제 완료 판매를 가진 월(한국 시간 기준 `YYYY-MM`) 목록. */
  listSaleMonths(sellerId: string): Promise<string[]>;
  getOrdersByIds(
    orderIds: readonly string[],
  ): Promise<MarketplaceSettlementOrderBalance[]>;
}

function paidSalesWhere(from: Date, to: Date) {
  return and(
    eq(commerceOrders.productType, "market-resource"),
    inArray(commerceOrders.providerStatus, ["DONE", "PARTIAL_CANCELED"]),
    gt(commerceOrders.balanceAmount, 0),
    gte(commerceOrders.approvedAt, from),
    lt(commerceOrders.approvedAt, to),
  );
}

function toSaleRow(row: typeof commerceOrders.$inferSelect): MarketplaceSettlementSaleRow {
  return {
    orderId: row.id,
    orderPublicId: row.orderId,
    productId: row.productId,
    productName: row.productName,
    resourceId: row.resourceId,
    buyerId: row.userId,
    grossAmountKrw: row.balanceAmount,
    approvedAt: row.approvedAt,
  };
}

export const dbMarketplaceSettlementSalesSource: MarketplaceSettlementSalesSource = {
  async listPaidSales(sellerId, from, to) {
    const rows = await db
      .select()
      .from(commerceOrders)
      .where(and(
        paidSalesWhere(from, to),
        sql`split_part(${commerceOrders.productId}, '/', 1) = ${sellerId}`,
      ))
      .orderBy(asc(commerceOrders.approvedAt));
    return rows.map(toSaleRow);
  },
  async listSellerIdsWithSales(from, to) {
    const rows = await db
      .selectDistinct({
        sellerId: sql<string>`split_part(${commerceOrders.productId}, '/', 1)`,
      })
      .from(commerceOrders)
      .where(paidSalesWhere(from, to));
    return rows
      .map((row) => row.sellerId)
      .filter((sellerId): sellerId is string => Boolean(sellerId))
      .sort();
  },
  async listSaleMonths(sellerId) {
    const rows = await db
      .selectDistinct({
        period: sql<string>`to_char(${commerceOrders.approvedAt} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM')`,
      })
      .from(commerceOrders)
      .where(and(
        eq(commerceOrders.productType, "market-resource"),
        inArray(commerceOrders.providerStatus, ["DONE", "PARTIAL_CANCELED"]),
        gt(commerceOrders.balanceAmount, 0),
        sql`split_part(${commerceOrders.productId}, '/', 1) = ${sellerId}`,
      ));
    return rows
      .map((row) => row.period)
      .filter((period): period is string => /^\d{4}-(0[1-9]|1[0-2])$/.test(period ?? ""))
      .sort();
  },
  async getOrdersByIds(orderIds) {
    if (orderIds.length === 0) return [];
    const rows = await db
      .select({
        id: commerceOrders.id,
        balanceAmount: commerceOrders.balanceAmount,
        providerStatus: commerceOrders.providerStatus,
      })
      .from(commerceOrders)
      .where(inArray(commerceOrders.id, [...orderIds]));
    return rows.map((row) => ({
      orderId: row.id,
      balanceAmountKrw: row.balanceAmount,
      providerStatus: row.providerStatus,
    }));
  },
};

export const dbMarketplaceSettlementStore: MarketplaceSettlementStore = {
  async findSettlement(sellerId, period) {
    const [row] = await db
      .select()
      .from(marketplaceSellerSettlements)
      .where(and(
        eq(marketplaceSellerSettlements.sellerId, sellerId),
        eq(marketplaceSellerSettlements.period, period),
      ))
      .limit(1);
    return row ?? null;
  },
  async getSettlement(id) {
    const [row] = await db
      .select()
      .from(marketplaceSellerSettlements)
      .where(eq(marketplaceSellerSettlements.id, id))
      .limit(1);
    return row ?? null;
  },
  async createSettlement(record) {
    const now = new Date();
    const [row] = await db
      .insert(marketplaceSellerSettlements)
      .values({ ...record, createdAt: now, updatedAt: now })
      .returning();
    if (!row) throw new Error("marketplace_settlement_create_failed");
    return row;
  },
  async updateSettlement(id, patch, expectedStatus) {
    const [row] = await db
      .update(marketplaceSellerSettlements)
      .set({ ...patch, updatedAt: new Date() })
      .where(expectedStatus
        ? and(
            eq(marketplaceSellerSettlements.id, id),
            eq(marketplaceSellerSettlements.status, expectedStatus),
          )
        : eq(marketplaceSellerSettlements.id, id))
      .returning();
    return row ?? null;
  },
  async listSettlements(filter) {
    const conditions = [];
    if (filter.sellerId) {
      conditions.push(eq(marketplaceSellerSettlements.sellerId, filter.sellerId));
    }
    if (filter.status) {
      conditions.push(eq(marketplaceSellerSettlements.status, filter.status));
    }
    if (filter.period) {
      conditions.push(eq(marketplaceSellerSettlements.period, filter.period));
    }
    const where = conditions.length === 1
      ? conditions[0]
      : conditions.length > 1
        ? and(...conditions)
        : undefined;
    return db
      .select()
      .from(marketplaceSellerSettlements)
      .where(where)
      .orderBy(desc(marketplaceSellerSettlements.createdAt))
      .limit(filter.limit);
  },
  async listItems(settlementId) {
    return db
      .select()
      .from(marketplaceSellerSettlementItems)
      .where(eq(marketplaceSellerSettlementItems.settlementId, settlementId))
      .orderBy(asc(marketplaceSellerSettlementItems.approvedAt));
  },
  async createItems(items) {
    if (items.length === 0) return [];
    const now = new Date();
    return db
      .insert(marketplaceSellerSettlementItems)
      .values(items.map((item) => ({ ...item, createdAt: now })))
      .returning();
  },
  async createSettlementWithItems(record, items) {
    const now = new Date();
    return db.transaction(async (tx) => {
      const [row] = await tx
        .insert(marketplaceSellerSettlements)
        .values({ ...record, createdAt: now, updatedAt: now })
        .returning();
      if (!row) throw new Error("marketplace_settlement_create_failed");
      if (items.length > 0) {
        await tx
          .insert(marketplaceSellerSettlementItems)
          .values(items.map((item) => ({ ...item, createdAt: now })));
      }
      return row;
    });
  },
};

/** 테스트용 인메모리 저장소. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryMarketplaceSettlementStore implements MarketplaceSettlementStore {
  private settlements = new Map<string, MarketplaceSettlementRecord>();
  private items = new Map<string, MarketplaceSettlementItemRecord>();

  async findSettlement(sellerId: string, period: string) {
    return [...this.settlements.values()].find(
      (row) => row.sellerId === sellerId && row.period === period,
    ) ?? null;
  }

  async getSettlement(id: string) {
    return this.settlements.get(id) ?? null;
  }

  async createSettlement(
    record: Omit<MarketplaceSettlementRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
  ) {
    const now = new Date();
    const row: MarketplaceSettlementRecord = {
      ...record,
      createdAt: now,
      updatedAt: now,
    };
    this.settlements.set(row.id, row);
    return row;
  }

  async updateSettlement(
    id: string,
    patch: Partial<MarketplaceSettlementRecord>,
    expectedStatus?: MarketplaceSettlementStatus,
  ) {
    const existing = this.settlements.get(id);
    if (!existing) return null;
    if (expectedStatus && existing.status !== expectedStatus) return null;
    const updated: MarketplaceSettlementRecord = {
      ...existing,
      ...patch,
      updatedAt: new Date(),
    };
    this.settlements.set(id, updated);
    return updated;
  }

  async listSettlements(filter: MarketplaceSettlementListFilter) {
    return [...this.settlements.values()]
      .filter((row) => !filter.sellerId || row.sellerId === filter.sellerId)
      .filter((row) => !filter.status || row.status === filter.status)
      .filter((row) => !filter.period || row.period === filter.period)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())
      .slice(0, filter.limit);
  }

  async listItems(settlementId: string) {
    return [...this.items.values()]
      .filter((row) => row.settlementId === settlementId)
      .sort(
        (a, b) => (a.approvedAt?.valueOf() ?? 0) - (b.approvedAt?.valueOf() ?? 0),
      );
  }

  async createItems(
    items: (Omit<MarketplaceSettlementItemRecord, "id" | "createdAt"> & {
      id: string;
    })[],
  ) {
    const now = new Date();
    const created = items.map((item) => ({ ...item, createdAt: now }));
    for (const row of created) this.items.set(row.id, row);
    return created;
  }

  async createSettlementWithItems(
    record: Omit<MarketplaceSettlementRecord, "createdAt" | "updatedAt"> & {
      id: string;
    },
    items: (Omit<MarketplaceSettlementItemRecord, "id" | "createdAt"> & {
      id: string;
    })[],
  ) {
    const created = await this.createSettlement(record);
    await this.createItems(items);
    return created;
  }
}

/** 테스트용 인메모리 판매 원천. 운영 코드에서는 db 구현을 쓴다. */
export class InMemoryMarketplaceSettlementSalesSource
implements MarketplaceSettlementSalesSource {
  private sales: MarketplaceSettlementSaleRow[] = [];

  setSales(sales: readonly MarketplaceSettlementSaleRow[]): void {
    this.sales = [...sales];
  }

  addSale(sale: MarketplaceSettlementSaleRow): void {
    this.sales.push(sale);
  }

  /** 판매 행의 현재 잔액을 바꾼다 (정산 후 환불 시뮬레이션용). */
  updateSaleBalance(orderId: string, balanceAmountKrw: number): void {
    const row = this.sales.find((sale) => sale.orderId === orderId);
    if (row) {
      this.sales = this.sales.map((sale) =>
        sale.orderId === orderId ? { ...sale, grossAmountKrw: balanceAmountKrw } : sale,
      );
    }
  }

  async listPaidSales(
    sellerId: string,
    from: Date,
    to: Date,
  ): Promise<MarketplaceSettlementSaleRow[]> {
    return this.sales
      .filter((sale) => sale.productId.split("/")[0] === sellerId)
      .filter((sale) => {
        if (!sale.approvedAt) return false;
        const at = sale.approvedAt.getTime();
        return at >= from.getTime() && at < to.getTime();
      })
      .sort(
        (a, b) => (a.approvedAt?.valueOf() ?? 0) - (b.approvedAt?.valueOf() ?? 0),
      );
  }

  async listSellerIdsWithSales(from: Date, to: Date): Promise<string[]> {
    const ids = new Set<string>();
    for (const sale of this.sales) {
      if (!sale.approvedAt) continue;
      const at = sale.approvedAt.getTime();
      if (at < from.getTime() || at >= to.getTime()) continue;
      const sellerId = sale.productId.split("/")[0];
      if (sellerId) ids.add(sellerId);
    }
    return [...ids].sort();
  }

  async listSaleMonths(sellerId: string): Promise<string[]> {
    const months = new Set<string>();
    for (const sale of this.sales) {
      if (sale.productId.split("/")[0] !== sellerId) continue;
      if (!sale.approvedAt) continue;
      months.add(settlementPeriodFor(sale.approvedAt));
    }
    return [...months].sort();
  }

  async getOrdersByIds(
    orderIds: readonly string[],
  ): Promise<MarketplaceSettlementOrderBalance[]> {
    return this.sales
      .filter((sale) => orderIds.includes(sale.orderId))
      .map((sale) => ({
        orderId: sale.orderId,
        balanceAmountKrw: sale.grossAmountKrw,
        providerStatus: "DONE",
      }));
  }
}

export function createMarketplaceSettlementId(): string {
  return randomUUID();
}
