// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { MembershipTier } from "../models/membership-model";
import { buildCreatorMembershipTiersCsv } from "../models/membership-tiers-csv";
import { CreatorMembershipPage } from "./CreatorMembershipPage";

const TIERS: readonly MembershipTier[] = [
  {
    id: "tier-gold",
    creatorId: "creator-1",
    name: "골드 서포터",
    monthlyPriceKrw: 5000,
    description: "원본 레이어 제공",
    perks: ["early-access", "exclusive-download"],
    memberCount: 4,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "tier-draft",
    creatorId: "creator-1",
    name: "비공개 준비 티어",
    monthlyPriceKrw: 10000,
    description: "준비 중",
    perks: ["behind-scenes"],
    memberCount: 0,
    isActive: false,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
];

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "creator-1", name: "작가" } },
    ready: true,
    status: "authenticated",
  }),
}));

vi.mock("../models/membership-store", () => ({
  listTiersByCreator: () => TIERS,
  subscribeMembershipStore: () => () => undefined,
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/creator/membership");
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("CreatorMembershipPage router-free filters, annualized projection & CSV export", () => {
  it("renders annualized recurring revenue, syncs router-free tier filters, and builds UTF-8 BOM CSV", () => {
    render(<CreatorMembershipPage />);

    expect(screen.getByTestId("creator-membership-annual-projection").textContent).toContain("240,000원");
    expect(screen.getAllByText("골드 서포터").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("비공개 준비 티어")).toBeTruthy();

    fireEvent.click(screen.getByTestId("creator-tier-filter-active"));
    expect(window.location.search).toContain("tierStatus=active");
    expect(screen.queryByText("비공개 준비 티어")).toBeNull();

    fireEvent.click(screen.getByTestId("creator-tier-filter-all"));
    fireEvent.change(screen.getByTestId("creator-tier-search"), {
      target: { value: "비공개 준비" },
    });
    expect(screen.getByText("비공개 준비 티어")).toBeTruthy();

    const csv = buildCreatorMembershipTiersCsv(TIERS, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("tier-gold,골드 서포터,5000,4,20000,공개 중");
  });
});
