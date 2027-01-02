// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminRevenue } from "./AdminRevenue";
import "../admin-i18n-loader";

import type { RevenueResponse } from "../../../platform/http/admin-console-client";

const api = vi.hoisted(() => vi.fn<(path: string, uid: string, options?: RequestInit) => Promise<unknown>>());
vi.mock("../../../platform/http/admin-console-client", async (original) => ({
  ...await original<typeof import("../../../platform/http/admin-console-client")>(), adminFetch: api,
}));
vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...await original<typeof import("../../../platform/auth/admin-session")>(),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));
vi.mock("./AdminCommercePayments", () => ({ AdminCommercePayments: () => null }));
vi.mock("./AdminMarketplaceSettlements", () => ({ AdminMarketplaceSettlements: () => null }));

function viewFor(role: string) {
  return <AdminGateOverrideProvider value={{ uid: "actor-a", gate: { kind: "admin", me: { id: "actor-a", role, name: null, email: null } } }}>
    <AdminRevenue uid="actor-a" />
  </AdminGateOverrideProvider>;
}

const response: RevenueResponse = {
  summary: { pendingAmountCents: 100, approvedAmountCents: 0, paidAmountCents: 0, rejectedAmountCents: 0, revokedAmountCents: 0, pendingEvents: 1, approvedEvents: 0, paidEvents: 0, rejectedEvents: 0, revokedEvents: 0, totalEvents: 1 },
  plans: [], generatedAt: "2027-01-01T00:00:00Z", events: [{ id: "entry-1", status: "pending", kind: "plan", amountCents: 100, currency: "KRW", planId: null, campaignId: null, payerId: "payer", recipientId: "seller", reviewNote: null, settledAt: null, createdAt: "2027-01-01T00:00:00Z" }],
};

afterEach(() => { cleanup(); api.mockReset(); });

it("approves only for the verified admin and ignores the previous actor's async completion after downgrade", async () => {
  const pending = Promise.withResolvers<unknown>();
  api.mockImplementation((_path, _uid, options) => options?.method === "POST" ? pending.promise : Promise.resolve(response));
  const view = render(viewFor("admin"));
  const row = (await screen.findByText("payer → seller")).closest("tr")!;
  fireEvent.click(within(row).getByRole("button", { name: /^(승인|Approve)$/ }));
  await waitFor(() => expect(api.mock.calls.filter(([, , options]) => options?.method === "POST")).toHaveLength(1));
  expect(api).toHaveBeenCalledWith("/revenue/entry-1/status", "actor-a", { method: "POST", body: JSON.stringify({ status: "approved" }) });
  view.rerender(viewFor("operator"));
  expect(within(row).queryByRole("button", { name: /^(승인|Approve)$/ })).toBeNull();
  expect(within(row).queryByRole("button", { name: /^(반려|Reject)$/ })).toBeNull();
  expect(screen.getByText("payer → seller")).toBeTruthy();
  await act(async () => pending.resolve({ ok: true }));
  expect(api.mock.calls).toHaveLength(2);
});
