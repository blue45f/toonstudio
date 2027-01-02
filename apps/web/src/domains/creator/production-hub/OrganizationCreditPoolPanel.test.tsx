// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrganizationCreditPoolPanel } from "./OrganizationCreditPoolPanel";

const { getOrganizationCreditPool, setOrganizationCreditAllocation } = vi.hoisted(() => ({
  getOrganizationCreditPool: vi.fn(),
  setOrganizationCreditAllocation: vi.fn(),
}));

vi.mock("./organization-credit-pool-api", () => ({
  getOrganizationCreditPool,
  setOrganizationCreditAllocation,
}));

const OVERVIEW = {
  organizationId: "org-1",
  role: "owner",
  beta: true,
  balance: {
    available: 5_500,
    reserved: 500,
    lifetimeGranted: 6_000,
    lifetimeSpent: 0,
    bySource: { beta_included: 5_500 },
  },
  dailyLimitCredits: 1_500,
  usedTodayCredits: 250,
  tierId: "team5",
  monthlyIncludedCredits: 6_000,
  myAllocation: null,
  allocations: [
    {
      userId: "owner-1", role: "owner", monthlyCap: null,
      usedThisMonth: 100, updatedAt: null,
    },
    {
      userId: "member-1", role: "member", monthlyCap: 1_000,
      usedThisMonth: 200, updatedAt: null,
    },
  ],
};

const MEMBERS = [
  { userId: "owner-1", displayName: "대표", role: "owner" as const, joinedAt: "2027-01-01T00:00:00.000Z" },
  { userId: "member-1", displayName: "구성원", role: "member" as const, joinedAt: "2027-01-01T00:00:00.000Z" },
];

describe("OrganizationCreditPoolPanel", () => {
  beforeEach(() => {
    getOrganizationCreditPool.mockResolvedValue(OVERVIEW);
    setOrganizationCreditAllocation.mockResolvedValue({
      userId: "member-1", role: "member", monthlyCap: 1_200,
      usedThisMonth: 200, updatedAt: "2027-01-02T00:00:00.000Z",
    });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("베타 잔액과 일 한도를 보여 주고 구매 충전을 제시하지 않는다", async () => {
    render(
      <OrganizationCreditPoolPanel
        organizationId="org-1"
        myRole="owner"
        members={MEMBERS}
      />,
    );
    expect(await screen.findByText("조직 풀 지갑")).toBeTruthy();
    expect(screen.getByText("5,500")).toBeTruthy();
    expect(screen.getByText(/구매 충전은 없고/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /충전|구매/ })).toBeNull();
  });

  it("대표가 구성원 월 배분 상한을 저장한다", async () => {
    render(
      <OrganizationCreditPoolPanel
        organizationId="org-1"
        myRole="owner"
        members={MEMBERS}
      />,
    );
    const input = await screen.findByLabelText("월 배분 상한");
    fireEvent.change(input, { target: { value: "1200" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => {
      expect(setOrganizationCreditAllocation).toHaveBeenCalledWith("org-1", "member-1", 1200);
    });
    expect(await screen.findByText("배분 상한을 저장했어요.")).toBeTruthy();
  });
});
