// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PromotionModerationPage } from "./PromotionModerationPage";
import { buildPromotionReportsCsv } from "./promotion-reports-csv";

const mocks = vi.hoisted(() => ({
  state: { userId: "moderator" as string | null },
  reports: vi.fn(),
  moderate: vi.fn(),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: Object.assign(
    (selector: (state: { userId: string | null }) => unknown) => selector(mocks.state),
    { getState: () => mocks.state },
  ),
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: () => undefined }));
vi.mock("@/platform/promotion-client", () => ({ promotionClient: mocks }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async () => "오류" }));

const fixtures = [
  { postId: "p-visible", title: "공개 홍보글", reason: "외부 광고 의심", createdAt: "2026-11-01T00:00:00.000Z", hidden: false },
  { postId: "p-hidden", title: "숨겨진 홍보글", reason: "=무단 도용 신고", createdAt: "2026-11-02T00:00:00.000Z", hidden: true },
];

function LocationSearch() {
  const location = useLocation();
  return <output data-testid="mod-search-url">{location.search}</output>;
}

beforeEach(() => {
  mocks.state.userId = "moderator";
  mocks.reports.mockResolvedValue(fixtures);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PromotionModerationPage URL status filter, keyword search & CSV export", () => {
  it("syncs status and search query with URL and escapes formula cells in CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/community/promote/moderation"]}>
        <LocationSearch />
        <PromotionModerationPage />
      </MemoryRouter>,
    );

    await screen.findByTestId("promo-mod-item-p-visible");
    expect(screen.getByTestId("promo-mod-summary").textContent).toContain("2 / 2");

    fireEvent.click(screen.getByTestId("promo-mod-filter-hidden"));
    expect(screen.getByTestId("mod-search-url").textContent).toBe("?status=hidden");
    expect(screen.queryByTestId("promo-mod-item-p-visible")).toBeNull();
    expect(screen.getByTestId("promo-mod-item-p-hidden")).toBeTruthy();

    fireEvent.click(screen.getByTestId("promo-mod-filter-all"));
    fireEvent.change(screen.getByTestId("promo-mod-search"), {
      target: { value: "외부 광고" },
    });
    expect(screen.getByTestId("mod-search-url").textContent).toContain("q=");
    expect(screen.getByTestId("promo-mod-item-p-visible")).toBeTruthy();
    expect(screen.queryByTestId("promo-mod-item-p-hidden")).toBeNull();

    const csv = buildPromotionReportsCsv(fixtures, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=무단 도용 신고");
  });
});
