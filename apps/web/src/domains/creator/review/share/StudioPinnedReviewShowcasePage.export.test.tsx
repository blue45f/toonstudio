// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import {
  buildPinnedReviewShowcaseCsv,
  escapePinnedReviewCsvCell,
  filterPinnedReviewItems,
  parsePinnedDiffModeParam,
  parseWatermarkPolicyParam,
} from "./pinned-review-showcase-csv";
import { StudioPinnedReviewShowcasePage } from "./StudioPinnedReviewShowcasePage";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  page: vi.fn(),
  copyText: vi.fn(async () => true),
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: mocks.copyText,
}));

vi.mock("./studio-pinned-review-share-client", () => ({
  listPinnedReviewShowcase: mocks.list,
  loadPinnedReviewSharePage: mocks.page,
}));

const sampleItems = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    title: "승인된 1화 스페셜",
    pageCount: 2,
    expiresAt: "2030-09-23T00:00:00.000Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    title: "최종 외전 검수본",
    pageCount: 4,
    expiresAt: "2030-09-24T00:00:00.000Z",
  },
];

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue({ items: sampleItems, nextCursor: null });
  mocks.page.mockRejectedValue(new Error("no cover"));
});

afterEach(cleanup);

describe("pinned-review-showcase-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and filters items by title/id", () => {
    expect(escapePinnedReviewCsvCell("=HYPERLINK()")).toBe("'=HYPERLINK()");
    expect(parsePinnedDiffModeParam("onion-skin-50pct")).toBe("onion-skin-50pct");
    expect(parseWatermarkPolicyParam("clean-press-kit")).toBe("clean-press-kit");
    expect(filterPinnedReviewItems(sampleItems, "외전")).toHaveLength(1);

    const csv = buildPinnedReviewShowcaseCsv(
      [{ ...sampleItems[0]!, title: "=위험제목, 1화" }],
      "onion-skin-50pct",
      "clean-press-kit",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("\"'=위험제목, 1화\"");
    expect(csv).toContain("onion-skin-50pct,clean-press-kit");
  });
});

describe("StudioPinnedReviewShowcasePage search, URL sync & CSV export", () => {
  it("filters snapshots via ?q=, syncs search URL, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:pinned-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/showcase/reviews?q=외전"]}>
        <Routes>
          <Route
            path="/showcase/reviews"
            element={
              <>
                <StudioPinnedReviewShowcasePage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "최종 외전 검수본" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "승인된 1화 스페셜" })).toBeNull();
    expect(screen.queryByTestId("pinned-review-rea-ab-diff-bar")).toBeNull();

    fireEvent.change(screen.getByRole("searchbox", { name: "승인본 제목·ID 검색" }), {
      target: { value: "스페셜" },
    });
    expect(screen.getByRole("heading", { name: "승인된 1화 스페셜" })).toBeTruthy();
    expect(screen.getByTestId("loc-probe").textContent).toContain("q=");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "검수 뷰 링크 복사" }));
    await waitFor(() => {
      expect(mocks.copyText).toHaveBeenCalledOnce();
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "검수 뷰 링크 복사됨" })).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사했어요", tone: "success" });
    // 막힌 클립보드도 조용히 끝나지 않는다.
    mocks.copyText.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("menuitem", { name: /링크 복사/u }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사하지 못했어요", tone: "error" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });

    fireEvent.click(screen.getByRole("menuitem", { name: "승인본 목록 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
