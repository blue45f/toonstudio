import { describe, expect, it, vi } from "vitest";

vi.mock("../admin/admin-types", () => ({
  logAuditAction: vi.fn(async () => true),
  requireAdminUser: vi.fn(async () => ({ id: "admin-1" })),
}));

import { InMemoryPaidOperationsSettingStore } from "./paid-operations-gate";
import { OrganizationCreditPoolService } from "./organization-credit-pool.service";

type Row = Record<string, unknown>;

class FakePool {
  roles = new Map<string, string>([
    ["owner-1", "owner"],
    ["member-1", "member"],
    ["guest-1", "guest"],
  ]);
  account = { available: 0, reserved: 0, granted: 0, spent: 0 };
  lots: Array<Row & { id: string; remaining: number; reserved: number }> = [];
  reservations = new Map<string, Row>();
  reservationLots: Array<{ reservationId: string; lotId: string; amount: number }> = [];
  allocations = new Map<string, number>();
  ledger: Row[] = [];

  async connect() {
    return { query: this.query.bind(this), release: () => undefined };
  }

  async query<T>(text: string, params: readonly unknown[] = []): Promise<{ rows: T[]; rowCount: number }> {
    const sql = text.replace(/\s+/g, " ");
    const rows = (value: Row[]): { rows: T[]; rowCount: number } => ({
      rows: value as T[],
      rowCount: value.length,
    });
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return rows([]);
    if (sql.includes("SELECT role FROM production_organization_member")) {
      const role = this.roles.get(String(params[1]));
      return rows(role ? [{ role }] : []);
    }
    if (sql.includes("SELECT id FROM production_organization WHERE")) return rows([{ id: params[0] }]);
    if (sql.includes("INSERT INTO organization_credit_account")) return rows([]);
    if (sql.includes("SELECT available_amount")) {
      return rows([{
        available_amount: this.account.available,
        reserved_amount: this.account.reserved,
        lifetime_granted: this.account.granted,
        lifetime_spent: this.account.spent,
      }]);
    }
    if (sql.includes("UPDATE organization_credit_account")) {
      this.account = {
        available: Number(params[1]), reserved: Number(params[2]),
        granted: Number(params[3]), spent: Number(params[4]),
      };
      return rows([]);
    }
    if (sql.includes("status = 'reserved' AND expires_at <=")) return rows([]);
    if (sql.includes("SELECT id, remaining_amount, source_key")) return rows([]);
    if (sql.includes("FROM team_subscription")) return rows([]);
    if (sql.includes("SUM(granted_amount)")) return rows([{ total: 0 }]);
    if (sql.includes("idempotency_key = $3")) {
      const found = [...this.reservations.values()].find(
        (row) => row.user_id === params[1] && row.idempotency_key === params[2],
      );
      return rows(found ? [found] : []);
    }
    if (sql.includes("SELECT * FROM organization_credit_reservation WHERE id = $1")) {
      const found = this.reservations.get(String(params[0]));
      return rows(found ? [found] : []);
    }
    if (sql.includes("SUM(CASE WHEN status = 'captured'")) return rows([{ total: 0 }]);
    if (sql.includes("SELECT monthly_cap FROM organization_credit_allocation")) {
      const cap = this.allocations.get(String(params[1]));
      return rows(cap === undefined ? [] : [{ monthly_cap: cap }]);
    }
    if (sql.includes("SELECT id, remaining_amount FROM organization_credit_lot")) {
      return rows(this.lots.filter((lot) => lot.remaining > 0).map((lot) => ({
        id: lot.id, remaining_amount: lot.remaining,
      })));
    }
    if (sql.includes("SELECT granted_amount, source FROM organization_credit_lot")) {
      const found = this.lots.find((lot) => lot.source_key === params[1]);
      return rows(found ? [{ granted_amount: found.granted_amount, source: found.source }] : []);
    }
    if (sql.includes("INSERT INTO organization_credit_lot")) {
      this.lots.push({
        id: String(params[0]), source: params[2], source_key: params[3],
        granted_amount: Number(params[4]), remaining: Number(params[4]), reserved: 0,
      });
      return rows([]);
    }
    if (sql.includes("INSERT INTO organization_credit_reservation (")) {
      const row: Row = {
        id: params[0], organization_id: params[1], user_id: params[2],
        amount: params[3], captured_amount: 0, status: "reserved",
        feature_key: params[4], idempotency_key: params[5], expires_at: params[6],
      };
      this.reservations.set(String(params[0]), row);
      return rows([]);
    }
    if (sql.includes("INSERT INTO organization_credit_reservation_lot")) {
      this.reservationLots.push({
        reservationId: String(params[0]), lotId: String(params[1]), amount: Number(params[2]),
      });
      return rows([]);
    }
    if (sql.includes("UPDATE organization_credit_lot SET remaining_amount = remaining_amount -")) {
      const lot = this.lots.find((item) => item.id === params[0])!;
      lot.remaining -= Number(params[1]);
      lot.reserved += Number(params[1]);
      return rows([]);
    }
    if (sql.includes("SELECT allocation.lot_id, allocation.amount, lot.expires_at")) {
      return rows(this.reservationLots
        .filter((item) => item.reservationId === params[0])
        .map((item) => ({ lot_id: item.lotId, amount: item.amount, expires_at: null })));
    }
    if (sql.includes("UPDATE organization_credit_lot SET reserved_amount = reserved_amount -")) {
      const lot = this.lots.find((item) => item.id === params[0])!;
      lot.reserved -= Number(params[1]);
      lot.remaining += Number(params[2]);
      return rows([]);
    }
    if (sql.includes("UPDATE organization_credit_reservation_lot")) return rows([]);
    if (sql.includes("UPDATE organization_credit_reservation SET status = 'captured'")) {
      const row = this.reservations.get(String(params[0]))!;
      row.status = "captured";
      row.captured_amount = Number(params[1]);
      return rows([]);
    }
    if (sql.includes("INSERT INTO organization_credit_ledger")) {
      this.ledger.push({ kind: params[2], amount: params[3] });
      return rows([]);
    }
    if (sql.includes("SELECT user_id FROM production_organization_member")) {
      return rows([{ user_id: "owner-1" }]);
    }
    if (sql.includes("SELECT source, COALESCE(SUM(remaining_amount)")) {
      return rows(this.lots.map((lot) => ({ source: lot.source, total: lot.remaining })));
    }
    if (sql.includes("FROM production_organization_member member")) {
      return rows([...this.roles.entries()].map(([userId, role]) => ({
        user_id: userId,
        role,
        monthly_cap: this.allocations.get(userId) ?? null,
        updated_at: null,
        used: 0,
      })));
    }
    throw new Error(`처리하지 못한 SQL: ${sql}`);
  }
}

function service(pool: FakePool, paid = false) {
  return new OrganizationCreditPoolService(
    new InMemoryPaidOperationsSettingStore(paid),
    pool as never,
    async () => undefined,
  );
}

describe("OrganizationCreditPoolService", () => {
  it("운영자 지급은 멱등하고 다른 금액 재사용을 막는다", async () => {
    const pool = new FakePool();
    const svc = service(pool);
    const first = await svc.adminGrant({
      adminId: "admin-1", organizationId: "org-1", amount: 1_000,
      requestKey: "pilot-1", reason: "파일럿",
    });
    expect(first.granted).toBe(true);
    expect(first.overview.balance.available).toBe(1_000);
    expect(first.overview.beta).toBe(true);
    const again = await svc.adminGrant({
      adminId: "admin-1", organizationId: "org-1", amount: 1_000,
      requestKey: "pilot-1", reason: "파일럿",
    });
    expect(again.granted).toBe(false);
    expect(again.overview.balance.available).toBe(1_000);
    await expect(svc.adminGrant({
      adminId: "admin-1", organizationId: "org-1", amount: 2_000,
      requestKey: "pilot-1",
    })).rejects.toThrow("다른 금액");
  });

  it("배분 없는 구성원과 게스트는 풀을 쓸 수 없다", async () => {
    const pool = new FakePool();
    pool.account.available = 500;
    pool.lots.push({
      id: "lot-1", source: "admin_grant", source_key: "admin:pilot",
      granted_amount: 500, remaining: 500, reserved: 0,
    });
    const svc = service(pool);
    await expect(svc.reserve({
      organizationId: "org-1", userId: "member-1", amount: 10,
      featureKey: "ai.text.generate", idempotencyKey: "req-1",
    })).rejects.toMatchObject({
      response: { code: "organization_pool_allocation_required" },
    });
    await expect(svc.reserve({
      organizationId: "org-1", userId: "guest-1", amount: 10,
      featureKey: "ai.text.generate", idempotencyKey: "req-2",
    })).rejects.toMatchObject({
      response: { code: "organization_pool_guest_blocked" },
    });
    await expect(svc.reserve({
      organizationId: "org-1", userId: "outsider", amount: 10,
      featureKey: "ai.text.generate", idempotencyKey: "req-3",
    })).rejects.toThrow("조직을 찾을 수 없어요");
  });

  it("배분 안에서 예약·확정하고 멱등 재호출은 재차감하지 않는다", async () => {
    const pool = new FakePool();
    pool.account.available = 500;
    pool.account.granted = 500;
    pool.allocations.set("member-1", 100);
    pool.lots.push({
      id: "lot-1", source: "admin_grant", source_key: "admin:pilot",
      granted_amount: 500, remaining: 500, reserved: 0,
    });
    const svc = service(pool);
    const reservation = await svc.reserve({
      organizationId: "org-1", userId: "member-1", amount: 40,
      featureKey: "ai.text.generate", idempotencyKey: "req-1",
    });
    expect(pool.account).toMatchObject({ available: 460, reserved: 40 });
    const captured = await svc.capture(reservation.id);
    expect(captured).toMatchObject({ status: "captured", capturedAmount: 40 });
    expect(pool.account).toMatchObject({ available: 460, reserved: 0, spent: 40 });
    const again = await svc.reserve({
      organizationId: "org-1", userId: "member-1", amount: 40,
      featureKey: "ai.text.generate", idempotencyKey: "req-1",
    });
    expect(again.status).toBe("captured");
    expect(pool.account.available).toBe(460);
  });

  it("부분 확정하면 나머지를 풀 잔액으로 돌린다", async () => {
    const pool = new FakePool();
    pool.account.available = 500;
    pool.account.granted = 500;
    pool.allocations.set("member-1", 100);
    pool.lots.push({
      id: "lot-1", source: "admin_grant", source_key: "admin:pilot",
      granted_amount: 500, remaining: 500, reserved: 0,
    });
    const svc = service(pool);
    const reservation = await svc.reserve({
      organizationId: "org-1", userId: "member-1", amount: 40,
      featureKey: "ai.text.generate", idempotencyKey: "req-partial",
    });
    const captured = await svc.capture(reservation.id, new Date(), 15);
    expect(captured).toMatchObject({ status: "captured", capturedAmount: 15 });
    expect(pool.account).toMatchObject({ available: 485, reserved: 0, spent: 15 });
    expect(pool.lots[0]).toMatchObject({ remaining: 485, reserved: 0 });
  });
});
