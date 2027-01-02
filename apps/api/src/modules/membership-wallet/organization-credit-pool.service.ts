/**
 * organization-credit-pool.service.ts — 조직 풀 지갑(베타·파일럿).
 *
 * 개인 지갑과 분리된 조직 공용 잔액이다. 구매 충전 경로는 없고, 잔액은
 * 유료 운영이 켜진 활성 팀 구독의 포함분, 운영자 파일럿 지급, 환불로만
 * 늘어난다. 배분은 개인 지갑 이전이 아니라 구성원별 월 사용 상한이며,
 * 조직을 지정한 지출은 개인 지갑으로 몰래 넘어가지 않는다.
 * 모든 잔액 변경은 조직 계정 행 잠금 아래 한 트랜잭션으로 처리한다.
 */
import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import {
  ORGANIZATION_CREDIT_POOL_INCLUDED_EXPIRY_DAYS,
  ORGANIZATION_CREDIT_POOL_RESERVATION_TTL_MS,
  organizationCreditPoolDailyLimit,
  organizationCreditPoolTierPolicy,
  type OrganizationCreditAllocation,
  type OrganizationCreditPoolLedgerEntry,
  type OrganizationCreditPoolOverview,
  type OrganizationCreditPoolSource,
} from "@toonstudio/contracts/organization-credit-pool";
import { dbPool } from "../../platform/database";
import { logAuditAction, requireAdminUser } from "../admin/admin-types";
import {
  asInt,
  boundedText,
  kstDayBounds,
  kstMonthBounds,
  nonNegativeInteger,
  positiveInteger,
  requireUserId,
} from "./membership-wallet-service-helpers";
import {
  PAID_OPERATIONS_SETTING_STORE,
  resolvePaidOperationsEnabled,
  type PaidOperationsSettingStore,
} from "./paid-operations-gate";

import { buildOrganizationCreditPoolOverview } from "./organization-credit-pool-overview";
import {
  ORGANIZATION_CREDIT_POOL_ADMIN_VERIFIER,
  ORGANIZATION_CREDIT_POOL_DB,
  poolError,
  requiredId,
  type AccountRow,
  type OrganizationCreditAccountState,
  type OrganizationCreditReservation,
  type OrganizationRole,
  type PoolLike,
  type Queryable,
  type ReservationRow,
} from "./organization-credit-pool-types";

export {
  ORGANIZATION_CREDIT_POOL_ADMIN_VERIFIER,
  ORGANIZATION_CREDIT_POOL_DB,
  type OrganizationCreditReservation,
} from "./organization-credit-pool-types";

@Injectable()
export class OrganizationCreditPoolService {
  private readonly pool: PoolLike;
  private readonly verifyAdmin: (userId: string) => Promise<unknown>;

  constructor(
    @Optional()
    @Inject(PAID_OPERATIONS_SETTING_STORE)
    private readonly paidOperations?: PaidOperationsSettingStore,
    @Optional()
    @Inject(ORGANIZATION_CREDIT_POOL_DB)
    pool?: PoolLike,
    @Optional()
    @Inject(ORGANIZATION_CREDIT_POOL_ADMIN_VERIFIER)
    verifyAdmin?: (userId: string) => Promise<unknown>,
  ) {
    this.pool = pool ?? (dbPool as unknown as PoolLike);
    this.verifyAdmin = verifyAdmin ?? requireAdminUser;
  }

  async getOverview(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    now = new Date(),
  ): Promise<OrganizationCreditPoolOverview> {
    const userId = requireUserId(userIdValue);
    const organizationId = requiredId(organizationIdValue, "조직");
    const paidEnabled = await resolvePaidOperationsEnabled(this.paidOperations);
    return this.transaction(async (client) => {
      const role = await this.requireMembership(client, organizationId, userId);
      if (role === "guest") {
        throw new ForbiddenException("게스트는 조직 풀 지갑을 볼 수 없어요.");
      }
      const account = await this.lockAccount(client, organizationId);
      await this.expireStale(client, organizationId, account, now);
      const subscription = await this.readSubscription(client, organizationId);
      if (paidEnabled) {
        await this.syncIncludedGrant(client, organizationId, account, subscription, now);
      }
      return buildOrganizationCreditPoolOverview(
        client, organizationId, userId, role, account, subscription, now,
        (queryClient, orgId, bounds) => this.organizationUsage(queryClient, orgId, bounds),
      );
    });
  }

  async listLedger(
    userIdValue: string | undefined,
    organizationIdValue: unknown,
    limitValue: unknown = 50,
  ): Promise<{ entries: OrganizationCreditPoolLedgerEntry[] }> {
    const userId = requireUserId(userIdValue);
    const organizationId = requiredId(organizationIdValue, "조직");
    const limit = Math.min(200, Math.max(1, Number(limitValue) || 50));
    const role = await this.requireMembership(this.pool, organizationId, userId);
    if (role !== "owner" && role !== "admin") {
      throw new ForbiddenException("조직 풀 원장은 대표와 관리자만 볼 수 있어요.");
    }
    const result = await this.pool.query<{
      id: string | number;
      kind: OrganizationCreditPoolLedgerEntry["kind"];
      amount: string | number;
      user_id: string | null;
      reference: string;
      created_at: Date | string;
    }>(
      `SELECT id, kind, amount, user_id, reference, created_at
       FROM organization_credit_ledger
       WHERE organization_id = $1 ORDER BY id DESC LIMIT $2`,
      [organizationId, limit],
    );
    return {
      entries: result.rows.map((row) => ({
        id: String(row.id),
        kind: row.kind,
        amount: asInt(row.amount),
        userId: row.user_id,
        reference: row.reference,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    };
  }

  async setAllocation(
    actorIdValue: string | undefined,
    organizationIdValue: unknown,
    targetUserIdValue: unknown,
    monthlyCapValue: unknown,
  ): Promise<OrganizationCreditAllocation> {
    const actorId = requireUserId(actorIdValue);
    const organizationId = requiredId(organizationIdValue, "조직");
    const targetUserId = requiredId(targetUserIdValue, "구성원");
    const monthlyCap = nonNegativeInteger(monthlyCapValue, "월 배분 상한");
    return this.transaction(async (client) => {
      const actorRole = await this.requireMembership(client, organizationId, actorId);
      if (actorRole !== "owner" && actorRole !== "admin") {
        throw new ForbiddenException("배분 상한은 대표와 관리자만 정할 수 있어요.");
      }
      const targetRole = await this.requireMembership(client, organizationId, targetUserId);
      if (targetRole === "owner" || targetRole === "admin") {
        throw new BadRequestException("대표와 관리자는 배분 상한 없이 조직 풀을 써요.");
      }
      if (targetRole === "guest") {
        throw new BadRequestException("게스트는 조직 풀을 쓸 수 없어요.");
      }
      const now = new Date();
      const result = await client.query<{ updated_at: Date | string }>(
        `INSERT INTO organization_credit_allocation
           (organization_id, user_id, monthly_cap, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (organization_id, user_id)
         DO UPDATE SET monthly_cap = EXCLUDED.monthly_cap,
                       updated_by = EXCLUDED.updated_by,
                       updated_at = EXCLUDED.updated_at
         RETURNING updated_at`,
        [organizationId, targetUserId, monthlyCap, actorId, now],
      );
      const usedThisMonth = await this.memberUsage(
        client, organizationId, targetUserId, kstMonthBounds(now),
      );
      return {
        userId: targetUserId,
        role: targetRole,
        monthlyCap,
        usedThisMonth,
        updatedAt: new Date(result.rows[0]!.updated_at).toISOString(),
      };
    });
  }

  async adminGrant(input: {
    adminId: string | undefined;
    organizationId: unknown;
    amount: unknown;
    requestKey: unknown;
    reason?: unknown;
    expiresInDays?: unknown;
    now?: Date;
  }): Promise<{ granted: boolean; amount: number; overview: OrganizationCreditPoolOverview }> {
    const adminId = requireUserId(input.adminId);
    await this.verifyAdmin(adminId);
    const organizationId = requiredId(input.organizationId, "조직");
    const amount = positiveInteger(input.amount, "지급 크레딧", 1_000_000);
    const requestKey = requiredId(input.requestKey, "지급 요청");
    const reason = boundedText(input.reason, 300) || "베타 파일럿 지급";
    const expiresInDays = input.expiresInDays === undefined
      ? ORGANIZATION_CREDIT_POOL_INCLUDED_EXPIRY_DAYS
      : nonNegativeInteger(input.expiresInDays, "만료 일수", 3650);
    const now = input.now ?? new Date();
    const granted = await this.transaction(async (client) => {
      const org = await client.query<{ id: string }>(
        `SELECT id FROM production_organization WHERE id = $1`,
        [organizationId],
      );
      if (!org.rows[0]) throw new NotFoundException("조직을 찾을 수 없어요.");
      const account = await this.lockAccount(client, organizationId);
      await this.expireStale(client, organizationId, account, now);
      return this.grantLot(client, organizationId, account, {
        source: "admin_grant",
        sourceKey: `admin:${requestKey}`,
        amount,
        expiresAt: expiresInDays === 0
          ? null
          : new Date(now.getTime() + expiresInDays * 86_400_000),
        createdBy: adminId,
        reason,
        now,
      });
    });
    await logAuditAction(adminId, "organization_credit_pool.admin_grant", "organization", organizationId, {
      amount, requestKey, granted, reason,
    });
    const owner = await this.pool.query<{ user_id: string }>(
      `SELECT user_id FROM production_organization_member
       WHERE organization_id = $1 AND role = 'owner' LIMIT 1`,
      [organizationId],
    );
    const overview = await this.getOverview(owner.rows[0]!.user_id, organizationId, now);
    return { granted, amount, overview };
  }

  async reserve(input: {
    organizationId: unknown;
    userId: string | undefined;
    amount: unknown;
    featureKey?: unknown;
    idempotencyKey: unknown;
    now?: Date;
  }): Promise<OrganizationCreditReservation> {
    const userId = requireUserId(input.userId);
    const organizationId = requiredId(input.organizationId, "조직");
    const amount = positiveInteger(input.amount, "사용 크레딧");
    const featureKey = boundedText(input.featureKey, 200);
    const idempotencyKey = requiredId(input.idempotencyKey, "지출 요청");
    const now = input.now ?? new Date();
    const paidEnabled = await resolvePaidOperationsEnabled(this.paidOperations);
    return this.transaction(async (client) => {
      const role = await this.requireMembership(client, organizationId, userId);
      if (role === "guest") {
        throw poolError(403, "organization_pool_guest_blocked", "게스트는 조직 풀을 쓸 수 없어요.");
      }
      const account = await this.lockAccount(client, organizationId);
      await this.expireStale(client, organizationId, account, now);
      const subscription = await this.readSubscription(client, organizationId);
      if (paidEnabled) {
        await this.syncIncludedGrant(client, organizationId, account, subscription, now);
      }
      const existing = await client.query<ReservationRow>(
        `SELECT * FROM organization_credit_reservation
         WHERE organization_id = $1 AND user_id = $2 AND idempotency_key = $3
         FOR UPDATE`,
        [organizationId, userId, idempotencyKey],
      );
      if (existing.rows[0]) {
        const row = existing.rows[0];
        if (asInt(row.amount) !== amount || row.feature_key !== featureKey) {
          throw poolError(409, "organization_pool_request_conflict", "같은 요청 식별자로 다른 지출을 만들 수 없어요.");
        }
        return this.toReservation(row);
      }
      const dailyLimit = organizationCreditPoolDailyLimit(subscription.tierId);
      const usedToday = await this.organizationUsage(client, organizationId, kstDayBounds(now));
      if (usedToday + amount > dailyLimit) {
        throw poolError(409, "organization_pool_daily_limit_exceeded", "오늘 조직 풀 사용 한도를 넘었어요.");
      }
      if (role === "manager" || role === "member") {
        const allocation = await client.query<{ monthly_cap: string | number }>(
          `SELECT monthly_cap FROM organization_credit_allocation
           WHERE organization_id = $1 AND user_id = $2`,
          [organizationId, userId],
        );
        if (!allocation.rows[0]) {
          throw poolError(403, "organization_pool_allocation_required", "조직 풀 배분 상한이 아직 정해지지 않았어요. 대표나 관리자에게 요청해 주세요.");
        }
        const usedThisMonth = await this.memberUsage(
          client, organizationId, userId, kstMonthBounds(now),
        );
        if (usedThisMonth + amount > asInt(allocation.rows[0].monthly_cap)) {
          throw poolError(409, "organization_pool_allocation_exceeded", "이번 달 배분 상한을 넘었어요.");
        }
      }
      if (account.available < amount) {
        throw poolError(409, "organization_pool_balance_insufficient", "조직 풀 잔액이 부족해요. 개인 지갑으로는 대신 차감하지 않아요.");
      }
      const lots = await client.query<{
        id: string;
        remaining_amount: string | number;
      }>(
        `SELECT id, remaining_amount FROM organization_credit_lot
         WHERE organization_id = $1 AND remaining_amount > 0
           AND (expires_at IS NULL OR expires_at > $2)
         ORDER BY expires_at NULLS LAST, created_at, id
         FOR UPDATE`,
        [organizationId, now],
      );
      const reservationId = randomUUID();
      await client.query(
        `INSERT INTO organization_credit_reservation
           (id, organization_id, user_id, amount, feature_key, idempotency_key, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          reservationId, organizationId, userId, amount, featureKey, idempotencyKey,
          new Date(now.getTime() + ORGANIZATION_CREDIT_POOL_RESERVATION_TTL_MS), now,
        ],
      );
      let remaining = amount;
      for (const lot of lots.rows) {
        if (remaining === 0) break;
        const take = Math.min(remaining, asInt(lot.remaining_amount));
        if (take <= 0) continue;
        await client.query(
          `UPDATE organization_credit_lot
           SET remaining_amount = remaining_amount - $2,
               reserved_amount = reserved_amount + $2
           WHERE id = $1`,
          [lot.id, take],
        );
        await client.query(
          `INSERT INTO organization_credit_reservation_lot (reservation_id, lot_id, amount)
           VALUES ($1, $2, $3)`,
          [reservationId, lot.id, take],
        );
        remaining -= take;
      }
      if (remaining !== 0) {
        throw poolError(409, "organization_pool_balance_insufficient", "조직 풀 잔액이 부족해요.");
      }
      account.available -= amount;
      account.reserved += amount;
      await this.saveAccount(client, organizationId, account, now);
      await this.writeLedger(client, organizationId, account, {
        kind: "reserve", amount: -amount, userId, reference: reservationId,
        metadata: { featureKey },
      });
      return {
        id: reservationId, organizationId, userId, amount,
        capturedAmount: 0, status: "reserved" as const,
      };
    });
  }

  async capture(
    reservationIdValue: unknown,
    now = new Date(),
    actualAmount?: number,
  ): Promise<OrganizationCreditReservation> {
    const reservationId = requiredId(reservationIdValue, "예약");
    return this.transaction(async (client) => {
      const row = await this.lockReservation(client, reservationId);
      if (row.status === "captured") return this.toReservation(row);
      const account = await this.lockAccount(client, row.organization_id);
      if (row.status !== "reserved") {
        throw poolError(409, "organization_pool_reservation_closed", "이미 종료된 조직 풀 예약이에요.");
      }
      if (new Date(row.expires_at).getTime() <= now.getTime()) {
        await this.settleRelease(client, row, account, "expired", now);
        throw poolError(409, "organization_pool_reservation_expired", "조직 풀 예약이 만료됐어요. 새 요청으로 다시 시도해 주세요.");
      }
      const amount = asInt(row.amount);
      const captured = actualAmount === undefined ? amount : actualAmount;
      if (!Number.isSafeInteger(captured) || captured < 0 || captured > amount) {
        throw poolError(400, "organization_pool_capture_amount_invalid", "확정할 크레딧을 확인해 주세요.");
      }
      const allocations = await client.query<{
        lot_id: string;
        amount: string | number;
        expires_at: Date | string | null;
      }>(
        `SELECT allocation.lot_id, allocation.amount, lot.expires_at
           FROM organization_credit_reservation_lot allocation
           JOIN organization_credit_lot lot ON lot.id = allocation.lot_id
          WHERE allocation.reservation_id = $1
          ORDER BY lot.expires_at NULLS LAST, lot.created_at, lot.id
          FOR UPDATE OF lot`,
        [reservationId],
      );
      let remainingCapture = captured;
      let returned = 0;
      let expired = 0;
      for (const allocation of allocations.rows) {
        const allocated = asInt(allocation.amount);
        const capturedHere = Math.min(allocated, remainingCapture);
        remainingCapture -= capturedHere;
        const releasedHere = allocated - capturedHere;
        const lotExpired = allocation.expires_at !== null
          && new Date(allocation.expires_at).getTime() <= now.getTime();
        await client.query(
          `UPDATE organization_credit_lot
              SET reserved_amount = reserved_amount - $2,
                  remaining_amount = remaining_amount + $3
            WHERE id = $1`,
          [allocation.lot_id, allocated, lotExpired ? 0 : releasedHere],
        );
        await client.query(
          `UPDATE organization_credit_reservation_lot
              SET captured_amount = $3
            WHERE reservation_id = $1 AND lot_id = $2`,
          [reservationId, allocation.lot_id, capturedHere],
        );
        if (lotExpired) expired += releasedHere;
        else returned += releasedHere;
      }
      await client.query(
        `UPDATE organization_credit_reservation
            SET status = 'captured', captured_amount = $2, settled_at = $3
          WHERE id = $1`,
        [reservationId, captured, now],
      );
      account.reserved -= amount;
      account.available += returned;
      account.lifetimeSpent += captured;
      await this.saveAccount(client, row.organization_id, account, now);
      await this.writeLedger(client, row.organization_id, account, {
        kind: "capture", amount: -captured, userId: row.user_id, reference: reservationId,
        metadata: { featureKey: row.feature_key, releasedAmount: returned, expiredAmount: expired },
      });
      return { ...this.toReservation(row), capturedAmount: captured, status: "captured" as const };
    });
  }

  async release(
    reservationIdValue: unknown,
    now = new Date(),
  ): Promise<OrganizationCreditReservation> {
    const reservationId = requiredId(reservationIdValue, "예약");
    return this.transaction(async (client) => {
      const row = await this.lockReservation(client, reservationId);
      if (row.status === "released" || row.status === "expired") {
        return this.toReservation(row);
      }
      if (row.status === "captured") {
        throw poolError(409, "organization_pool_reservation_closed", "이미 확정된 조직 풀 지출은 해제할 수 없어요.");
      }
      const account = await this.lockAccount(client, row.organization_id);
      const status = new Date(row.expires_at).getTime() <= now.getTime() ? "expired" : "released";
      await this.settleRelease(client, row, account, status, now);
      return { ...this.toReservation(row), status };
    });
  }

  private async transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async requireMembership(
    client: Queryable,
    organizationId: string,
    userId: string,
  ): Promise<OrganizationRole> {
    const result = await client.query<{ role: OrganizationRole }>(
      `SELECT role FROM production_organization_member
       WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, userId],
    );
    if (!result.rows[0]) throw new NotFoundException("조직을 찾을 수 없어요.");
    return result.rows[0].role;
  }

  private async lockAccount(client: Queryable, organizationId: string) {
    await client.query(
      `INSERT INTO organization_credit_account (organization_id) VALUES ($1)
       ON CONFLICT (organization_id) DO NOTHING`,
      [organizationId],
    );
    const result = await client.query<AccountRow>(
      `SELECT available_amount, reserved_amount, lifetime_granted, lifetime_spent
       FROM organization_credit_account WHERE organization_id = $1 FOR UPDATE`,
      [organizationId],
    );
    const row = result.rows[0]!;
    return {
      available: asInt(row.available_amount),
      reserved: asInt(row.reserved_amount),
      lifetimeGranted: asInt(row.lifetime_granted),
      lifetimeSpent: asInt(row.lifetime_spent),
    };
  }

  private async saveAccount(
    client: Queryable,
    organizationId: string,
    account: OrganizationCreditAccountState,
    now: Date,
  ): Promise<void> {
    await client.query(
      `UPDATE organization_credit_account
       SET available_amount = $2, reserved_amount = $3,
           lifetime_granted = $4, lifetime_spent = $5, updated_at = $6
       WHERE organization_id = $1`,
      [
        organizationId, account.available, account.reserved,
        account.lifetimeGranted, account.lifetimeSpent, now,
      ],
    );
  }

  private async readSubscription(client: Queryable, organizationId: string) {
    const result = await client.query<{ status: string; tierId: string | null }>(
      `SELECT status, "tierId" FROM team_subscription WHERE "organizationId" = $1`,
      [organizationId],
    ).catch(() => ({ rows: [], rowCount: 0 }));
    const row = result.rows[0];
    return {
      status: row?.status ?? null,
      tierId: row?.tierId ?? null,
    };
  }

  private async syncIncludedGrant(
    client: Queryable,
    organizationId: string,
    account: OrganizationCreditAccountState,
    subscription: { status: string | null; tierId: string | null },
    now: Date,
  ): Promise<void> {
    const policy = organizationCreditPoolTierPolicy(subscription.tierId);
    if (!policy || subscription.status !== "active") return;
    const { cycleKey } = kstMonthBounds(now);
    const granted = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(granted_amount), 0)::bigint AS total
       FROM organization_credit_lot
       WHERE organization_id = $1 AND source = 'beta_included'
         AND source_key LIKE $2`,
      [organizationId, `included:${cycleKey}:%`],
    );
    const already = asInt(granted.rows[0]!.total);
    const delta = policy.monthlyIncludedCredits - already;
    if (delta <= 0) return;
    await this.grantLot(client, organizationId, account, {
      source: "beta_included",
      sourceKey: `included:${cycleKey}:${policy.tierId}:${already}`,
      amount: delta,
      expiresAt: new Date(
        now.getTime() + ORGANIZATION_CREDIT_POOL_INCLUDED_EXPIRY_DAYS * 86_400_000,
      ),
      createdBy: null,
      reason: "구독 포함 크레딧",
      now,
    });
  }

  private async grantLot(
    client: Queryable,
    organizationId: string,
    account: OrganizationCreditAccountState,
    input: {
      source: OrganizationCreditPoolSource;
      sourceKey: string;
      amount: number;
      expiresAt: Date | null;
      createdBy: string | null;
      reason: string;
      now: Date;
    },
  ): Promise<boolean> {
    const existing = await client.query<{ granted_amount: string | number; source: string }>(
      `SELECT granted_amount, source FROM organization_credit_lot
       WHERE organization_id = $1 AND source_key = $2`,
      [organizationId, input.sourceKey],
    );
    if (existing.rows[0]) {
      if (
        asInt(existing.rows[0].granted_amount) !== input.amount
        || existing.rows[0].source !== input.source
      ) {
        throw new ConflictException("같은 지급 요청 식별자로 다른 금액을 지급할 수 없어요.");
      }
      return false;
    }
    const lotId = randomUUID();
    await client.query(
      `INSERT INTO organization_credit_lot
         (id, organization_id, source, source_key, granted_amount, remaining_amount,
          expires_at, created_by, reason, created_at)
       VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9)`,
      [
        lotId, organizationId, input.source, input.sourceKey, input.amount,
        input.expiresAt, input.createdBy, input.reason, input.now,
      ],
    );
    account.available += input.amount;
    account.lifetimeGranted += input.amount;
    await this.saveAccount(client, organizationId, account, input.now);
    await this.writeLedger(client, organizationId, account, {
      kind: "grant", amount: input.amount, userId: input.createdBy,
      reference: input.sourceKey, metadata: { source: input.source, reason: input.reason },
    });
    return true;
  }

  private async expireStale(
    client: Queryable,
    organizationId: string,
    account: OrganizationCreditAccountState,
    now: Date,
  ): Promise<void> {
    const stale = await client.query<ReservationRow>(
      `SELECT * FROM organization_credit_reservation
       WHERE organization_id = $1 AND status = 'reserved' AND expires_at <= $2
       ORDER BY expires_at FOR UPDATE`,
      [organizationId, now],
    );
    for (const row of stale.rows) {
      await this.settleRelease(client, row, account, "expired", now);
    }
    const expiredLots = await client.query<{
      id: string;
      remaining_amount: string | number;
      source_key: string;
    }>(
      `SELECT id, remaining_amount, source_key FROM organization_credit_lot
       WHERE organization_id = $1 AND remaining_amount > 0
         AND expires_at IS NOT NULL AND expires_at <= $2
       FOR UPDATE`,
      [organizationId, now],
    );
    for (const lot of expiredLots.rows) {
      const amount = asInt(lot.remaining_amount);
      await client.query(
        `UPDATE organization_credit_lot SET remaining_amount = 0 WHERE id = $1`,
        [lot.id],
      );
      account.available -= amount;
      await this.saveAccount(client, organizationId, account, now);
      await this.writeLedger(client, organizationId, account, {
        kind: "expire", amount: -amount, userId: null, reference: lot.source_key,
        metadata: { lotId: lot.id },
      });
    }
  }

  private async settleRelease(
    client: Queryable,
    row: ReservationRow,
    account: OrganizationCreditAccountState,
    status: "released" | "expired",
    now: Date,
  ): Promise<void> {
    const allocations = await client.query<{
      lot_id: string;
      amount: string | number;
      expires_at: Date | string | null;
    }>(
      `SELECT allocation.lot_id, allocation.amount, lot.expires_at
       FROM organization_credit_reservation_lot allocation
       JOIN organization_credit_lot lot ON lot.id = allocation.lot_id
       WHERE allocation.reservation_id = $1
       FOR UPDATE OF lot`,
      [row.id],
    );
    let returned = 0;
    let expired = 0;
    for (const allocation of allocations.rows) {
      const amount = asInt(allocation.amount);
      const lotExpired = allocation.expires_at !== null
        && new Date(allocation.expires_at).getTime() <= now.getTime();
      await client.query(
        `UPDATE organization_credit_lot
         SET reserved_amount = reserved_amount - $2,
             remaining_amount = remaining_amount + $3
         WHERE id = $1`,
        [allocation.lot_id, amount, lotExpired ? 0 : amount],
      );
      if (lotExpired) expired += amount;
      else returned += amount;
    }
    await client.query(
      `UPDATE organization_credit_reservation
       SET status = $2, settled_at = $3 WHERE id = $1`,
      [row.id, status, now],
    );
    account.reserved -= asInt(row.amount);
    account.available += returned;
    await this.saveAccount(client, row.organization_id, account, now);
    await this.writeLedger(client, row.organization_id, account, {
      kind: status === "expired" ? "expire" : "release",
      amount: returned,
      userId: row.user_id,
      reference: row.id,
      metadata: { expiredAmount: expired },
    });
  }

  private async lockReservation(client: Queryable, reservationId: string): Promise<ReservationRow> {
    const result = await client.query<ReservationRow>(
      `SELECT * FROM organization_credit_reservation WHERE id = $1 FOR UPDATE`,
      [reservationId],
    );
    if (!result.rows[0]) throw new NotFoundException("조직 풀 예약을 찾을 수 없어요.");
    return result.rows[0];
  }

  private async organizationUsage(
    client: Queryable,
    organizationId: string,
    bounds: { start: Date; end: Date },
  ): Promise<number> {
    const result = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'captured' THEN captured_amount ELSE amount END), 0)::bigint AS total
       FROM organization_credit_reservation
       WHERE organization_id = $1 AND status IN ('reserved', 'captured')
         AND created_at >= $2 AND created_at < $3`,
      [organizationId, bounds.start, bounds.end],
    );
    return asInt(result.rows[0]!.total);
  }

  private async memberUsage(
    client: Queryable,
    organizationId: string,
    userId: string,
    bounds: { start: Date; end: Date },
  ): Promise<number> {
    const result = await client.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'captured' THEN captured_amount ELSE amount END), 0)::bigint AS total
       FROM organization_credit_reservation
       WHERE organization_id = $1 AND user_id = $2
         AND status IN ('reserved', 'captured')
         AND created_at >= $3 AND created_at < $4`,
      [organizationId, userId, bounds.start, bounds.end],
    );
    return asInt(result.rows[0]!.total);
  }

  private async writeLedger(
    client: Queryable,
    organizationId: string,
    account: { available: number; reserved: number },
    input: {
      kind: OrganizationCreditPoolLedgerEntry["kind"];
      amount: number;
      userId: string | null;
      reference: string;
      metadata: Record<string, unknown>;
    },
  ): Promise<void> {
    await client.query(
      `INSERT INTO organization_credit_ledger
         (organization_id, user_id, kind, amount, available_after, reserved_after, reference, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        organizationId, input.userId, input.kind, input.amount,
        account.available, account.reserved, input.reference,
        JSON.stringify(input.metadata),
      ],
    );
  }

  private toReservation(row: ReservationRow): OrganizationCreditReservation {
    return {
      id: row.id,
      organizationId: row.organization_id,
      userId: row.user_id,
      amount: asInt(row.amount),
      capturedAmount: asInt(row.captured_amount),
      status: row.status,
    };
  }
}
