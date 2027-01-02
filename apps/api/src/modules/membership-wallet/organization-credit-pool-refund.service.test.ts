import { describe, expect, it } from "vitest";

import { OrganizationCreditPoolRefundService } from "./organization-credit-pool-refund.service";

type Row = Record<string, unknown>;

class FakePool {
  reservation: Row | null = {
    id: "res-1",
    feature_key: "ai.3d.generate",
    captured_amount: 12,
    status: "captured",
  };
  refundLot: Row | null = null;
  account = { available: 88, reserved: 0 };
  ledger: Row[] = [];

  async connect() {
    return { query: this.query.bind(this), release: () => undefined };
  }

  async query<T>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<{ rows: T[]; rowCount: number }> {
    const sql = text.replace(/\s+/g, " ");
    const rows = (value: Row[]) => ({
      rows: value as T[],
      rowCount: value.length,
    });
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
      return rows([]);
    }
    if (sql.includes("organization_credit_reservation_lot")) {
      return rows([{ expires_at: null }]);
    }
    if (sql.includes("FROM organization_credit_reservation")) {
      return rows(this.reservation ? [this.reservation] : []);
    }
    if (sql.includes("SELECT id FROM organization_credit_lot")) {
      return rows(this.refundLot ? [{ id: this.refundLot.id }] : []);
    }
    if (sql.includes("INSERT INTO organization_credit_account")) return rows([]);
    if (sql.includes("SELECT available_amount, reserved_amount")) {
      return rows([{
        available_amount: this.account.available,
        reserved_amount: this.account.reserved,
      }]);
    }
    if (sql.includes("INSERT INTO organization_credit_lot")) {
      this.refundLot = {
        id: params[0],
        source_key: params[2],
        amount: params[3],
        expires_at: params[4],
      };
      return rows([]);
    }
    if (sql.includes("UPDATE organization_credit_account")) {
      this.account.available = Number(params[1]);
      return rows([]);
    }
    if (sql.includes("INSERT INTO organization_credit_ledger")) {
      this.ledger.push({ kind: params[2], amount: params[3] });
      return rows([]);
    }
    throw new Error(`처리하지 못한 SQL: ${sql}`);
  }
}

describe("OrganizationCreditPoolRefundService", () => {
  it("확정 차감을 같은 조직 풀에 한 번만 환불한다", async () => {
    const pool = new FakePool();
    const service = new OrganizationCreditPoolRefundService(pool as never);
    const input = {
      organizationId: "org-1",
      userId: "user-1",
      idempotencyKey: "studio-3d-credit:request-1",
      reason: "3D 생성 실패 자동 환불",
    };
    await expect(service.refundCaptured(input)).resolves.toMatchObject({
      status: "refunded",
      refunded: true,
      amount: 12,
      reservationId: "res-1",
    });
    expect(pool.account.available).toBe(100);
    expect(pool.refundLot).toMatchObject({
      source_key: "refund:res-1",
      amount: 12,
      expires_at: null,
    });
    await expect(service.refundCaptured(input)).resolves.toMatchObject({
      status: "already_refunded",
      refunded: false,
      amount: 12,
    });
    expect(pool.account.available).toBe(100);
    expect(pool.ledger).toHaveLength(1);
  });

  it("예약이 없거나 확정되지 않았으면 환불하지 않는다", async () => {
    const pool = new FakePool();
    const service = new OrganizationCreditPoolRefundService(pool as never);
    pool.reservation = null;
    await expect(service.refundCaptured({
      organizationId: "org-1",
      userId: "user-1",
      idempotencyKey: "missing",
      reason: "환불",
    })).resolves.toMatchObject({ status: "not_found", amount: 0 });

    pool.reservation = {
      id: "res-2",
      feature_key: "ai.3d.generate",
      captured_amount: 0,
      status: "released",
    };
    await expect(service.refundCaptured({
      organizationId: "org-1",
      userId: "user-1",
      idempotencyKey: "released",
      reason: "환불",
    })).resolves.toMatchObject({ status: "not_captured", amount: 0 });
    expect(pool.account.available).toBe(88);
  });
});
