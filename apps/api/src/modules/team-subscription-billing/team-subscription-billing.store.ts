/**
 * team-subscription-billing.store.ts — 팀 구독·청구 기록 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다. 빌링키는 이 저장소를 통해서만
 * 읽고 쓰며, 서비스의 공개 응답에는 절대 포함하지 않는다.
 */
import { desc, eq } from "drizzle-orm";

import { db, dbPool, teamSubscriptionCharges, teamSubscriptions } from "../../platform/database";
import type {
  TeamSubscriptionChargeStatus,
  TeamSubscriptionStatus,
} from "../../platform/database/schema/team-subscription.schema";

export type { TeamSubscriptionChargeStatus, TeamSubscriptionStatus };

export interface TeamSubscriptionRecord {
  readonly organizationId: string;
  readonly customerKey: string;
  readonly billingKey: string | null;
  readonly status: TeamSubscriptionStatus;
  /** 사업계획서 요금제 ID(personal·team5·team15·studio). 미지정이면 null이다. */
  readonly tierId: string | null;
  readonly seatCount: number;
  readonly monthlyAmountKrw: number;
  readonly failedAttempts: number;
  readonly nextBillingAt: Date | null;
  readonly nextRetryAt: Date | null;
  readonly lastChargeAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TeamSubscriptionChargeRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly orderId: string;
  readonly orderName: string;
  readonly amount: number;
  readonly currency: string;
  readonly status: TeamSubscriptionChargeStatus;
  readonly paymentKey: string | null;
  readonly method: string;
  readonly receiptUrl: string;
  readonly failureCode: string;
  readonly cancelReason: string;
  readonly cancelIdempotencyKey: string | null;
  readonly approvedAt: Date | null;
  readonly refundedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TeamSubscriptionStore {
  getSubscription(organizationId: string): Promise<TeamSubscriptionRecord | null>;
  upsertSubscription(record: TeamSubscriptionRecord): Promise<TeamSubscriptionRecord>;
  updateSubscription(
    organizationId: string,
    patch: Partial<TeamSubscriptionRecord>,
  ): Promise<TeamSubscriptionRecord | null>;
  createCharge(
    charge: Omit<TeamSubscriptionChargeRecord, "id" | "createdAt" | "updatedAt"> & { id: string },
  ): Promise<TeamSubscriptionChargeRecord>;
  updateCharge(
    id: string,
    patch: Partial<TeamSubscriptionChargeRecord>,
  ): Promise<TeamSubscriptionChargeRecord | null>;
  listCharges(organizationId: string, limit: number): Promise<TeamSubscriptionChargeRecord[]>;
  latestDoneCharge(organizationId: string): Promise<TeamSubscriptionChargeRecord | null>;
}

/** 조직 구성원의 역할. 구독 변경은 소유자·관리자만, 조회는 구성원 전원이 할 수 있다. */
export type TeamSubscriptionOrgRole = "owner" | "admin" | "manager" | "member" | "guest";

export interface TeamSubscriptionOrgAccess {
  getRole(userId: string, organizationId: string): Promise<TeamSubscriptionOrgRole | null>;
}

export const dbTeamSubscriptionOrgAccess: TeamSubscriptionOrgAccess = {
  async getRole(userId, organizationId) {
    const result = await dbPool.query<{ role: string }>(
      `SELECT role FROM production_organization_member
       WHERE organization_id = $1 AND user_id = $2 LIMIT 1`,
      [organizationId, userId],
    );
    const role = result.rows[0]?.role;
    return role === "owner" || role === "admin" || role === "manager" || role === "member" || role === "guest"
      ? role
      : null;
  },
};

function toSubscriptionRow(record: TeamSubscriptionRecord) {
  return {
    organizationId: record.organizationId,
    customerKey: record.customerKey,
    billingKey: record.billingKey,
    status: record.status,
    tierId: record.tierId,
    seatCount: record.seatCount,
    monthlyAmountKrw: record.monthlyAmountKrw,
    failedAttempts: record.failedAttempts,
    nextBillingAt: record.nextBillingAt,
    nextRetryAt: record.nextRetryAt,
    lastChargeAt: record.lastChargeAt,
    cancelledAt: record.cancelledAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export const dbTeamSubscriptionStore: TeamSubscriptionStore = {
  async getSubscription(organizationId) {
    const [row] = await db
      .select()
      .from(teamSubscriptions)
      .where(eq(teamSubscriptions.organizationId, organizationId))
      .limit(1);
    return row ?? null;
  },
  async upsertSubscription(record) {
    const values = toSubscriptionRow(record);
    const [row] = await db
      .insert(teamSubscriptions)
      .values(values)
      .onConflictDoUpdate({ target: teamSubscriptions.organizationId, set: values })
      .returning();
    if (!row) throw new Error("team_subscription_upsert_failed");
    return row;
  },
  async updateSubscription(organizationId, patch) {
    const [row] = await db
      .update(teamSubscriptions)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(teamSubscriptions.organizationId, organizationId))
      .returning();
    return row ?? null;
  },
  async createCharge(charge) {
    const [row] = await db
      .insert(teamSubscriptionCharges)
      .values({ ...charge, createdAt: new Date(), updatedAt: new Date() })
      .returning();
    if (!row) throw new Error("team_subscription_charge_create_failed");
    return row;
  },
  async updateCharge(id, patch) {
    const [row] = await db
      .update(teamSubscriptionCharges)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(teamSubscriptionCharges.id, id))
      .returning();
    return row ?? null;
  },
  async listCharges(organizationId, limit) {
    return db
      .select()
      .from(teamSubscriptionCharges)
      .where(eq(teamSubscriptionCharges.organizationId, organizationId))
      .orderBy(desc(teamSubscriptionCharges.createdAt))
      .limit(limit);
  },
  async latestDoneCharge(organizationId) {
    const [row] = await db
      .select()
      .from(teamSubscriptionCharges)
      .where(eq(teamSubscriptionCharges.organizationId, organizationId))
      .orderBy(desc(teamSubscriptionCharges.approvedAt))
      .limit(1);
    return row && row.status === "DONE" ? row : null;
  },
};

/** 테스트용 인메모리 저장소. 운영 코드에서는 dbTeamSubscriptionStore를 쓴다. */
export class InMemoryTeamSubscriptionStore implements TeamSubscriptionStore {
  private subscriptions = new Map<string, TeamSubscriptionRecord>();
  private charges = new Map<string, TeamSubscriptionChargeRecord>();

  async getSubscription(organizationId: string) {
    return this.subscriptions.get(organizationId) ?? null;
  }
  async upsertSubscription(record: TeamSubscriptionRecord) {
    this.subscriptions.set(record.organizationId, record);
    return record;
  }
  async updateSubscription(organizationId: string, patch: Partial<TeamSubscriptionRecord>) {
    const existing = this.subscriptions.get(organizationId);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.subscriptions.set(organizationId, updated);
    return updated;
  }
  async createCharge(
    charge: Omit<TeamSubscriptionChargeRecord, "id" | "createdAt" | "updatedAt"> & { id: string },
  ) {
    const now = new Date();
    const record: TeamSubscriptionChargeRecord = { ...charge, createdAt: now, updatedAt: now };
    this.charges.set(record.id, record);
    return record;
  }
  async updateCharge(id: string, patch: Partial<TeamSubscriptionChargeRecord>) {
    const existing = this.charges.get(id);
    if (!existing) return null;
    const updated = { ...existing, ...patch, updatedAt: new Date() };
    this.charges.set(id, updated);
    return updated;
  }
  async listCharges(organizationId: string, limit: number) {
    return [...this.charges.values()]
      .filter((charge) => charge.organizationId === organizationId)
      .sort((a, b) => b.createdAt.valueOf() - a.createdAt.valueOf())
      .slice(0, limit);
  }
  async latestDoneCharge(organizationId: string) {
    const done = [...this.charges.values()]
      .filter((charge) => charge.organizationId === organizationId && charge.status === "DONE")
      .sort((a, b) => (b.approvedAt?.valueOf() ?? 0) - (a.approvedAt?.valueOf() ?? 0));
    return done[0] ?? null;
  }
}
