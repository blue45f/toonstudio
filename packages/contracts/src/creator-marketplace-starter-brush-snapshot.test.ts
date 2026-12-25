import { describe, expect, it } from "vitest";

import { findStarterMarketplaceResourceById } from "./creator-marketplace-starter-catalog";

import type { CommerceOrderPublicEntry, CommerceProvider } from "./commerce";

describe("starter brush visibility & dynamics and commerce studio_credit contract", () => {
  it("gives rofan-lace-frills visible slate-navy ink and accurate web-dash-stitch dynamics", () => {
    const record = findStarterMarketplaceResourceById("e0000003-0000-4000-8000-000000000002");
    expect(record).not.toBeNull();
    const delivery = record!.entries[0]!.delivery;
    expect(delivery.mode).toBe("portable-json");
    if (delivery.mode !== "portable-json") return;
    const snapshot = (delivery.payload.definition as { snapshot: Record<string, unknown> }).snapshot;
    expect(snapshot.brushId).toBe("web-dash-stitch");
    expect(snapshot.color).toBe("#475569");
    const dynamics = snapshot.brushDynamics as {
      tip: { shape: string; softness: number };
      roundness: { base: number };
      grain: { amount: number };
    };
    expect(dynamics.tip.shape).toBe("hard");
    expect(dynamics.tip.softness).toBe(0.06);
    expect(dynamics.roundness.base).toBe(0.55);
    expect(dynamics.grain.amount).toBe(0);
  });

  it("configures action-speedlines-dynamic with accurate web-radial-burst dynamics", () => {
    const record = findStarterMarketplaceResourceById("e0000003-0000-4000-8000-000000000003");
    expect(record).not.toBeNull();
    const delivery = record!.entries[0]!.delivery;
    expect(delivery.mode).toBe("portable-json");
    if (delivery.mode !== "portable-json") return;
    const snapshot = (delivery.payload.definition as { snapshot: Record<string, unknown> }).snapshot;
    expect(snapshot.brushId).toBe("web-radial-burst");
    const dynamics = snapshot.brushDynamics as {
      tip: { shape: string; softness: number };
      roundness: { base: number };
      grain: { amount: number };
    };
    expect(dynamics.tip.shape).toBe("hard");
    expect(dynamics.tip.softness).toBe(0.1);
    expect(dynamics.roundness.base).toBe(0.35);
    expect(dynamics.grain.amount).toBe(0.04);
  });

  it("accepts studio_credit as a CommerceProvider on CommerceOrderPublicEntry", () => {
    const provider: CommerceProvider = "studio_credit";
    const entry: CommerceOrderPublicEntry = {
      orderId: "credit-order-1",
      productType: "market-resource",
      productId: "00000000-0000-4000-8000-000000000001/official/brush/rofan-lace-frills",
      resourceId: "e0000003-0000-4000-8000-000000000002",
      productName: "로판 드레스 레이스 & 프릴 브러시",
      amount: 300,
      balanceAmount: 300,
      currency: "KRW",
      provider,
      providerMode: "live",
      status: "DONE",
      method: "studio_credit",
      receiptUrl: "",
      createdAt: "2026-12-25T00:00:00.000Z",
      approvedAt: "2026-12-25T00:00:00.000Z",
      paidAt: "2026-12-25T00:00:00.000Z",
      canceledAt: null,
    };
    expect(entry.provider).toBe("studio_credit");
  });
});
