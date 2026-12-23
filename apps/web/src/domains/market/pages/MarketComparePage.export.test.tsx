// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

import {
  buildMarketCompareCsv,
  filterMarketComparisonRows,
  parseMarketCompareDiffOnlyParam,
} from "./market-compare-csv";
import { useToastStore } from "@/shared/lib/toast-store";
import { MarketComparePage } from "./MarketComparePage";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const comparison = vi.hoisted(() => ({
  items: [] as readonly CreatorMarketplaceResourceRecord[],
  removeCompare: vi.fn(),
  clearCompare: vi.fn(),
}));

vi.mock("../hooks/use-market-compare", () => ({
  MARKET_COMPARE_MAX_ITEMS: 4,
  useMarketCompare: () => ({
    compareItems: comparison.items,
    compareCount: comparison.items.length,
    removeCompare: comparison.removeCompare,
    clearCompare: comparison.clearCompare,
  }),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="compare-loc">{loc.pathname}{loc.search}</output>;
}

beforeEach(() => {
  comparison.items = CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 2);
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketComparePage ?diff & ?row deep-link sync + CSV export", () => {
  it("parses diff param, filters comparison rows, and escapes formula prefixes in CSV", () => {
    expect(parseMarketCompareDiffOnlyParam("1")).toBe(true);
    expect(parseMarketCompareDiffOnlyParam(null)).toBe(false);

    const rows = [
      { key: "license", label: "라이선스", values: ["=CC0", "+상업용"], different: true },
      { key: "version", label: "버전", values: ["1.0.0", "1.0.0"], different: false },
    ];
    expect(filterMarketComparisonRows(rows, true, "")).toHaveLength(1);
    expect(filterMarketComparisonRows(rows, false, "버전")).toHaveLength(1);

    const csv = buildMarketCompareCsv(
      [
        { ...comparison.items[0]!, name: "@소재A" },
        { ...comparison.items[1]!, name: "-소재B" },
      ],
      rows,
      "비교 항목",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'@소재A");
    expect(csv).toContain("'-소재B");
    expect(csv).toContain("'=CC0");
    expect(csv).toContain("'+상업용");
  });

  it("restores ?diff=1&row= from URL, copies compare link, and downloads CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const createObjectURL = vi.fn(() => "blob:market-compare");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/market/compare?diff=1"]}>
        <MarketComparePage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const diffBtn = screen.getByTestId("market-compare-diff-toggle");
    expect(diffBtn.getAttribute("aria-pressed")).toBe("true");

    const rowSearch = screen.getByTestId("market-compare-row-search");
    expect(rowSearch.className).toContain("min-h-11");
    fireEvent.change(rowSearch, { target: { value: "내 작업" } });
    expect((rowSearch as HTMLInputElement).value).toBe("내 작업");
    fireEvent.change(rowSearch, { target: { value: "라이선스 " } });
    expect((rowSearch as HTMLInputElement).value).toBe("라이선스 ");
    expect(screen.getByTestId("compare-loc").textContent).toContain("diff=1");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/market/compare");
    expect(String(writeText.mock.calls[0]?.[0])).toContain("ids=");
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "주소를 복사했어요", tone: "success" }));

    // 막힌 환경에서는 조용히 넘어가지 않고 실패를 알린다.
    writeText.mockRejectedValueOnce(new Error("denied"));
    openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: /주소 복사/u }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.tone).toBe("error"));

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "CSV 받기" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
