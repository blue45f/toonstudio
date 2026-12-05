// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MembershipOperationsOverview } from "@/platform/membership-operations-client";
import { useI18n } from "@/shared/lib/i18n-core";
import { useApp } from "@/shared/lib/store";

import { MembershipUsagePage } from "./MembershipUsagePage";
import { buildMembershipUsageCsv } from "./membership-usage-csv";

const mocks = vi.hoisted(() => ({
  getOverview: vi.fn(),
  markSeen: vi.fn(),
}));

vi.mock("@/platform/membership-operations-client", () => ({
  getMembershipOperationsOverview: mocks.getOverview,
  markMembershipNoticeSeen: mocks.markSeen,
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

const SAMPLE_OVERVIEW: MembershipOperationsOverview = {
  membership: {
    planId: "creator",
    endsAt: "2026-12-31T00:00:00.000Z",
    daysUntilExpiry: 26,
  },
  storage: {
    workAssetBytes: 100_000_000,
    rasterAssetBytes: 100_000_000,
    generatedObjectBytes: 50_000_000,
    totalBytes: 250_000_000,
    limitBytes: 1_000_000_000,
    warningRatio: 0.8,
    usageRatio: 0.25,
    status: "normal",
    canUpload: true,
    overQuotaSince: null,
    graceEndsAt: null,
  },
  upload: {
    todayBytes: 20_000_000,
    dailyLimitBytes: 200_000_000,
    remainingTodayBytes: 180_000_000,
    fileMaxBytes: 50_000_000,
  },
  activityRewards: {
    "creator.work.created": { used: 1, limit: 3, remaining: 2 },
    "community.comment.created": { used: 5, limit: 5, remaining: 0 },
  },
  notices: [
    {
      id: "n-unseen-1",
      type: "membership_expiring",
      payload: {},
      seenAt: null,
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "n-unseen-2",
      type: "storage_warning",
      payload: {},
      seenAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
    },
    {
      id: "n-seen-1",
      type: "storage_read_only",
      payload: {},
      seenAt: "2026-11-28T00:00:00.000Z",
      createdAt: "2026-11-28T00:00:00.000Z",
    },
  ],
};

function LocationOut() {
  return <output data-testid="usage-url">{useLocation().search}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  useApp.setState({ userId: "user-1" });
  mocks.getOverview.mockResolvedValue(SAMPLE_OVERVIEW);
  mocks.markSeen.mockResolvedValue({ updated: true });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  useApp.setState({ userId: null });
  vi.restoreAllMocks();
});

describe("MembershipUsagePage activity/notice filters, batch acknowledge & CSV snapshot", () => {
  it("filters remaining activities and unseen notices via URL, batch acknowledges unseen notices, and builds UTF-8 BOM CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/membership/usage"]}>
        <MembershipUsagePage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(await screen.findByText("새 작품 만들기")).toBeTruthy();
    expect(screen.getByText("댓글")).toBeTruthy();

    fireEvent.click(screen.getByTestId("membership-activity-remaining-only"));
    expect(screen.getByTestId("usage-url").textContent).toContain("remainingOnly=1");
    expect(screen.getByText("새 작품 만들기")).toBeTruthy();
    expect(screen.queryByText("댓글")).toBeNull();

    fireEvent.click(screen.getByTestId("membership-notice-filter-unseen"));
    expect(screen.getByTestId("usage-url").textContent).toContain("noticeFilter=unseen");
    expect(screen.getByText("멤버십 만료 예정")).toBeTruthy();
    expect(screen.queryByText("저장공간 업로드 제한")).toBeNull();

    fireEvent.click(screen.getByTestId("membership-ack-all-notices"));
    await waitFor(() => {
      expect(mocks.markSeen).toHaveBeenCalledWith("n-unseen-1");
      expect(mocks.markSeen).toHaveBeenCalledWith("n-unseen-2");
    });

    const csv = buildMembershipUsageCsv(SAMPLE_OVERVIEW, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("storage,bytes,250000000,1000000000,normal");
    expect(csv).toContain("activity,creator.work.created,1,3,2");
  });
});
