import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import type { SupporterTossPayment } from "../supporter-payment/supporter-toss.provider";
import type { commerceOrders } from "../../platform/database/schema/commerce.schema";

import { CommerceService } from "./commerce.service";

type Row = typeof commerceOrders.$inferSelect;
interface Entitlement { sourceOrderId: string | null; revokedAt: Date | null }
const fake = vi.hoisted(() => ({
  row: null as Row | null, entitlement: null as Entitlement | null,
  failGrant: false, lockReads: 0, transactions: 0,
  grantPredicates: [] as { sql: string; params: unknown[] }[],
  wait: Promise.resolve(),
}));
vi.mock("../../platform/database", async () => {
  const schema = await import("../../platform/database/schema/commerce.schema");
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const dialect = new PgDialect();
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({
      for: async (mode: string) => {
        if (mode !== "update") throw Error("missing row lock");
        fake.lockReads += 1;
        return fake.row ? [{ ...fake.row }] : [];
      },
    }) }) }) }),
    update: (table: unknown) => ({ set: (values: Partial<Row>) => ({ where: (predicate: SQL) => {
      if (table === schema.commerceOrders) {
        fake.row = { ...fake.row!, ...values };
        return { returning: async () => [fake.row] };
      }
      const query = dialect.sqlToQuery(predicate);
      if (fake.entitlement && query.params.includes(fake.entitlement.sourceOrderId)) {
        fake.entitlement = { ...fake.entitlement, revokedAt: values.canceledAt ?? new Date() };
      }
      return Promise.resolve([]);
    } }) }),
    insert: () => ({ values: (value: Entitlement) => ({ onConflictDoUpdate: async (options: { setWhere?: SQL }) => {
      if (fake.failGrant) throw Error("fixture grant failure");
      const predicate = options.setWhere ? dialect.sqlToQuery(options.setWhere) : null;
      if (predicate) fake.grantPredicates.push(predicate);
      // Test adapter simulates the exact conditional conflict-update contract.
      // SQL text assertions below separately check production predicate generation.
      if (!fake.entitlement || !predicate
        || (fake.entitlement.sourceOrderId === value.sourceOrderId && fake.entitlement.revokedAt === null)
        || (fake.entitlement.revokedAt !== null && predicate.sql.includes("is not null"))) {
        fake.entitlement = { sourceOrderId: value.sourceOrderId, revokedAt: null };
      }
    } }) }),
  };
  return { ...schema, db: { ...tx, transaction: async (work: (client: typeof tx) => Promise<unknown>) => {
    const previous = fake.wait;
    let release: () => void = () => undefined;
    fake.wait = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    fake.transactions += 1;
    const snapshot = fake.row && { ...fake.row };
    const entitlement = fake.entitlement && { ...fake.entitlement };
    try { return await work(tx); } catch (error) {
      fake.row = snapshot; fake.entitlement = entitlement; throw error;
    } finally { release(); }
  } } };
});
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn() }));
vi.mock("./commerce-config", () => ({ getCommerceConfig: vi.fn(), setCommerceConfig: vi.fn() }));
vi.mock("../admin/admin-types", () => ({ logAuditAction: vi.fn() }));
vi.mock("../supporter-payment/supporter-toss.provider", () => ({
  cancelSupporterTossPayment: vi.fn(), confirmSupporterTossPayment: vi.fn(), querySupporterTossPayment: vi.fn(),
}));
vi.mock("./commerce-market-policy", () => ({ resolveMarketplaceAccessDecision: vi.fn(), resolveMarketplaceCommerceProduct: vi.fn() }));
vi.mock("./commerce-runtime", () => ({ resolveCommerceProviderRuntime: vi.fn() }));

const row: Row = {
  id: "order-internal", orderId: "order", userId: "buyer", productType: "market-resource",
  productId: "publisher/package", resourceId: "release", productName: "Synthetic product",
  amount: 100, balanceAmount: 100, currency: "KRW", provider: "toss", providerMode: "test",
  providerStatus: "READY", paymentKey: null, method: "", receiptUrl: "", termsVersion: "test",
  createIdempotencyKey: "create", confirmIdempotencyKey: "confirm", cancelIdempotencyKey: null,
  cancelReason: "", approvedAt: null, canceledAt: null, webhookVerifiedAt: null,
  createdAt: new Date(100), updatedAt: new Date(100),
};
const done: SupporterTossPayment = {
  orderId: row.orderId, orderName: row.productName, paymentKey: "synthetic-key", currency: "KRW",
  totalAmount: row.amount, status: "DONE", balanceAmount: 100,
};

function apply(service: CommerceService, snapshot: Row, payment: SupporterTossPayment) {
  const call = Reflect.get(service, "applyVerifiedPayment") as
    (snapshot: Row, payment: SupporterTossPayment, webhookVerified: boolean) => Promise<Row>;
  return call.call(service, snapshot, payment, true);
}
beforeEach(() => {
  fake.row = { ...row }; fake.entitlement = null; fake.failGrant = false;
  fake.lockReads = 0; fake.transactions = 0; fake.grantPredicates = []; fake.wait = Promise.resolve();
});
describe("verified payment local atomic projection (synthetic database adapter)", () => {
  it("serializes stale DONE and cancellation without reopening canceled orders", async () => {
    const service = new CommerceService();
    await apply(service, row, done);
    const paid = { ...fake.row! };
    const canceled = { ...done, status: "CANCELED", balanceAmount: 0 };
    await Promise.all([apply(service, paid, canceled), apply(service, row, done)]);
    expect(fake.row?.providerStatus).toBe("CANCELED");
    expect(fake.entitlement?.revokedAt).toBeInstanceOf(Date);
    expect(fake.transactions).toBe(3);
    expect(fake.lockReads).toBe(3);
  });
  it("does not increase partially canceled balance or rewind cancellation date on replay", async () => {
    const service = new CommerceService();
    await apply(service, row, done);
    const paid = { ...fake.row! };
    const older = new Date(2_000).toISOString();
    const newer = new Date(3_000).toISOString();
    await apply(service, paid, { ...done, status: "PARTIAL_CANCELED", balanceAmount: 60, cancels: [{ canceledAt: older }] });
    const first = { ...fake.row! };
    await apply(service, first, { ...done, status: "PARTIAL_CANCELED", balanceAmount: 20, cancels: [{ canceledAt: newer }] });
    await apply(service, first, { ...done, status: "PARTIAL_CANCELED", balanceAmount: 60, cancels: [{ canceledAt: older }] });
    await apply(service, first, { ...done, status: "PARTIAL_CANCELED", balanceAmount: 20, cancels: [{ canceledAt: older }] });
    expect(fake.row?.balanceAmount).toBe(20);
    expect(fake.row?.canceledAt).toEqual(new Date(newer));
  });
  it("does not overwrite an active wallet or other-order grant", async () => {
    const service = new CommerceService();
    for (const sourceOrderId of [null, "other-order"]) {
      fake.row = { ...row }; fake.entitlement = { sourceOrderId, revokedAt: null };
      await apply(service, row, done);
      expect(fake.entitlement).toEqual({ sourceOrderId, revokedAt: null });
      await apply(service, { ...fake.row! }, { ...done, status: "CANCELED", balanceAmount: 0 });
      expect(fake.entitlement).toEqual({ sourceOrderId, revokedAt: null });
    }
    expect(fake.grantPredicates[0]?.sql).toContain('"sourceOrderId" =');
    expect(fake.grantPredicates[0]?.sql).toContain('"revokedAt" is null');
  });
  it("allows a new verified payment to take over a revoked grant but not an old paid replay", async () => {
    const service = new CommerceService();
    fake.entitlement = { sourceOrderId: "old-order", revokedAt: new Date(300) };
    await apply(service, row, done);
    expect(fake.entitlement).toEqual({ sourceOrderId: row.id, revokedAt: null });
    const paid = { ...fake.row! };
    fake.entitlement = { sourceOrderId: "later-order", revokedAt: new Date(400) };
    await apply(service, paid, done);
    expect(fake.entitlement.sourceOrderId).toBe("later-order");
    expect(fake.entitlement.revokedAt).toEqual(new Date(400));
    expect(fake.grantPredicates[1]?.sql).not.toContain('"revokedAt" is not null');
  });
  it("rolls back order update when grant fails", async () => {
    const service = new CommerceService();
    fake.failGrant = true;
    await expect(apply(service, row, done)).rejects.toThrow("fixture grant failure");
    expect(fake.row?.providerStatus).toBe("READY");
    expect(fake.entitlement).toBeNull();
  });
  it("rechecks payment key against fresh locked order", async () => {
    const service = new CommerceService();
    await apply(service, row, done);
    await expect(apply(service, row, { ...done, paymentKey: "different-key" })).rejects.toMatchObject({
      response: { code: "commerce_provider_payload_mismatch" },
    });
    expect(fake.row?.paymentKey).toBe(done.paymentKey);
  });
  it("rechecks current status before repairing a stale DONE fast path", async () => {
    const service = new CommerceService();
    await apply(service, row, done);
    const paid = { ...fake.row! };
    await apply(service, paid, { ...done, status: "CANCELED", balanceAmount: 0 });
    Object.defineProperty(service, "requireOwnedOrder", { value: async () => paid });
    const result = await service.confirm(row.userId, { orderId: row.orderId, paymentKey: done.paymentKey, amount: row.amount });
    expect(result.status).toBe("CANCELED");
    expect(fake.entitlement?.revokedAt).toBeInstanceOf(Date);
  });
});
