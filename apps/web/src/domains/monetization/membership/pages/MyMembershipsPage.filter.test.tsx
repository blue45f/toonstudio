// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { MembershipSubscription } from "../models/membership-model";
import { MyMembershipsPage } from "./MyMembershipsPage";
import { buildMyMembershipsCsv } from "./membership-subscriptions-csv";

const mocks = vi.hoisted(() => ({
  subscriptions: [] as MembershipSubscription[],
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "fan-1", name: "독자" } },
    ready: true,
    status: "authenticated",
  }),
}));

vi.mock("../models/membership-store", () => ({
  listSubscriptionsByMember: () => mocks.subscriptions,
  subscribeMembershipStore: () => () => {},
}));

vi.mock("../components/MyMembershipCard", () => ({
  MyMembershipCard: ({ subscription }: { subscription: MembershipSubscription }) => (
    <div data-testid={`sub-card-${subscription.id}`}>{subscription.creatorId}</div>
  ),
}));

function LocationOut() {
  return <output data-testid="memberships-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  mocks.subscriptions = [
    {
      id: "sub-1",
      tierId: "tier-gold",
      creatorId: "creator-moon",
      memberId: "fan-1",
      status: "active",
      monthlyPriceKrw: 5000,
      startedAt: "2026-10-01T00:00:00.000Z",
      currentPeriodEnd: "2026-12-31T00:00:00.000Z",
      cancelledAt: null,
    },
    {
      id: "sub-2",
      tierId: "tier-basic",
      creatorId: "creator-sun",
      memberId: "fan-1",
      status: "cancelled",
      monthlyPriceKrw: 3000,
      startedAt: "2026-09-01T00:00:00.000Z",
      currentPeriodEnd: "2026-11-01T00:00:00.000Z",
      cancelledAt: "2026-10-15T00:00:00.000Z",
    },
  ];
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MyMembershipsPage recurring summary, URL filters & CSV ledger", () => {
  it("computes active recurring spend, syncs status/search filters with URL, and exports UTF-8 BOM CSV", () => {
    render(
      <MemoryRouter initialEntries={["/memberships"]}>
        <MyMembershipsPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("my-memberships-summary").textContent).toContain("5,000원");
    expect(screen.getByTestId("sub-card-sub-1")).toBeTruthy();
    expect(screen.getByTestId("sub-card-sub-2")).toBeTruthy();

    fireEvent.click(screen.getByTestId("my-memberships-filter-active"));
    expect(screen.getByTestId("memberships-url").textContent).toBe("?status=active");
    expect(screen.getByTestId("sub-card-sub-1")).toBeTruthy();
    expect(screen.queryByTestId("sub-card-sub-2")).toBeNull();

    fireEvent.click(screen.getByTestId("my-memberships-filter-all"));
    fireEvent.change(screen.getByTestId("my-memberships-search"), {
      target: { value: "creator-sun" },
    });
    expect(screen.queryByTestId("sub-card-sub-1")).toBeNull();
    expect(screen.getByTestId("sub-card-sub-2")).toBeTruthy();

    const csv = buildMyMembershipsCsv(mocks.subscriptions, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("sub-1,creator-moon,tier-gold,active,5000");
  });
});
