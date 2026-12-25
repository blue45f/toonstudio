// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketComparePage } from "./MarketComparePage";

import { NotFoundError } from "@/platform/use-api-resource";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const comparison = vi.hoisted(() => ({
  ownerKey: "guest" as string,
  items: [] as readonly CreatorMarketplaceResourceRecord[],
  guestCompareCount: 0,
  acquiredIds: new Set<string>(),
  commerceLoading: false,
  commercePaidMode: false,
  getResource: vi.fn<(id: string, signal?: AbortSignal) => Promise<CreatorMarketplaceResourceRecord>>(),
  removeCompare: vi.fn(),
  clearCompare: vi.fn(),
  importGuestCompare: vi.fn(),
  discardGuestCompare: vi.fn(),
}));

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: comparison.commerceLoading ? null : { operationMode: comparison.commercePaidMode ? "paid" : "free" },
    isPaidMode: comparison.commercePaidMode,
    loading: comparison.commerceLoading,
    failed: false,
  }),
}));

vi.mock("../remotes/market-resource-remote", () => ({
  getCreatorMarketplaceResource: (id: string, signal?: AbortSignal) => comparison.getResource(id, signal),
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({
    items: [],
    activeItems: [],
    archivedItems: [],
    totalCount: comparison.acquiredIds.size,
    loading: false,
    hydrated: true,
    isAcquired: (resourceId: string) => comparison.acquiredIds.has(resourceId),
    acquireResource: vi.fn(),
    acquireResourceWithOutcome: vi.fn(),
    verifyResourceAcquisition: vi.fn(),
    archiveItem: vi.fn(),
    removeItem: vi.fn(),
  }),
}));

vi.mock("../hooks/use-market-compare", () => ({
  MARKET_COMPARE_MAX_ITEMS: 4,
  useMarketCompare: () => ({
    ownerKey: comparison.ownerKey,
    compareItems: comparison.items,
    compareCount: comparison.items.length,
    guestCompareCount: comparison.guestCompareCount,
    isCompared: (id: string) => comparison.items.some((item) => item.id === id),
    isFull: comparison.items.length >= 4,
    toggleCompare: vi.fn(),
    removeCompare: comparison.removeCompare,
    clearCompare: comparison.clearCompare,
    importGuestCompare: comparison.importGuestCompare,
    discardGuestCompare: comparison.discardGuestCompare,
  }),
}));

vi.mock("../components/MarketNavHeader", () => ({
  MarketNavHeader: () => <nav aria-label="마켓 주요 내비게이션" />,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

beforeEach(() => {
  comparison.ownerKey = "guest";
  comparison.items = CREATOR_MARKETPLACE_STARTER_RECORDS.slice(0, 2);
  comparison.guestCompareCount = 0;
  comparison.acquiredIds.clear();
  comparison.commerceLoading = false;
  comparison.commercePaidMode = false;
  comparison.getResource.mockReset();
  comparison.getResource.mockImplementation(async (id: string) => {
    const found = comparison.items.find((item) => item.id === id);
    if (!found) throw new NotFoundError();
    return found;
  });
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  vi.clearAllMocks();
});

afterEach(cleanup);

function renderPage() {
  return render(<MemoryRouter><MarketComparePage /></MemoryRouter>);
}

describe("MarketComparePage", () => {
  it("uses native buttons to move the named comparison viewport in both directions", () => {
    renderPage();
    const viewport = screen.getByRole("region", { name: "소재 사양 비교표" });
    const previous = screen.getByRole("button", { name: "이전 열 보기" });
    const next = screen.getByRole("button", { name: "다음 열 보기" });

    expect(viewport.tabIndex).toBe(0);
    viewport.focus();
    expect(document.activeElement).toBe(viewport);
    expect(previous.tagName).toBe("BUTTON");
    expect(next.tagName).toBe("BUTTON");
    expect(previous.getAttribute("aria-controls")).toBe(viewport.id);
    expect(next.getAttribute("aria-controls")).toBe(viewport.id);
    expect(screen.getByRole("table")).toBeTruthy();

    Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 600 });
    viewport.scrollLeft = 0;
    fireEvent.click(next);
    expect(viewport.scrollLeft).toBe(480);
    fireEvent.click(previous);
    expect(viewport.scrollLeft).toBe(0);

    const diffToggle = screen.getByTestId("market-compare-diff-toggle");
    expect(diffToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(diffToggle);
    expect(diffToggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the empty state free of scroll controls for a missing table", () => {
    comparison.items = [];
    renderPage();

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "다음 열 보기" })).toBeNull();
    expect(screen.getByRole("link", { name: "소재 찾기" }).getAttribute("href"))
      .toBe("/market/browse");
  });

  it("renders production profile fit evaluation row, Fit Lab link, and Markdown export", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const { container } = renderPage();

    expect(screen.getByRole("rowheader", { name: /내 작업 프로필 적합성/u })).toBeTruthy();
    expect(container.querySelectorAll(".ink-bar-fill").length).toBeGreaterThanOrEqual(4);
    openMore();
    expect(screen.getByRole("menuitem", { name: "내 조건 맞추기" }).getAttribute("href"))
      .toBe("/market/fit-lab");

    fireEvent.click(screen.getByRole("menuitem", { name: "표 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("| 비교 항목 |");
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("내 작업 프로필 적합성");
    openMore();
    expect(await screen.findByRole("menuitem", { name: "표 복사됨" })).toBeTruthy();
  });

  it("shows the guest compare import banner only when authenticated with guest items", () => {
    comparison.ownerKey = "guest";
    comparison.guestCompareCount = 2;
    const { rerender } = renderPage();
    expect(screen.queryByTestId("market-guest-compare-import-banner")).toBeNull();

    comparison.ownerKey = "user-a";
    comparison.items = [];
    rerender(<MemoryRouter><MarketComparePage /></MemoryRouter>);
    expect(screen.getByTestId("market-guest-compare-import-banner")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "내 비교함으로 가져오기" }));
    expect(comparison.importGuestCompare).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "버리기" }));
    expect(comparison.discardGuestCompare).toHaveBeenCalledOnce();
  });

  it("유료 미보유 소재는 스튜디오 직행 대신 구매·조건 링크로 제한하고 보유 또는 무료 소재만 스튜디오 링크를 연다", () => {
    const first = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const second = CREATOR_MARKETPLACE_STARTER_RECORDS[1]!;
    const paidRecord: CreatorMarketplaceResourceRecord = {
      ...first,
      id: "11111111-1111-4111-8111-111111111111",
      name: "유료 배경 팩",
      catalog: { priceKrw: 4900 },
    };
    const freeRecord: CreatorMarketplaceResourceRecord = {
      ...second,
      id: "22222222-2222-4222-8222-222222222222",
      name: "무료 먹선 브러시",
      catalog: { priceKrw: 0 },
    };
    comparison.items = [paidRecord, freeRecord];

    const { rerender } = renderPage();
    const paidCard = screen.getByRole("heading", { name: paidRecord.name }).closest("li")!;
    const freeCard = screen.getByRole("heading", { name: freeRecord.name }).closest("li")!;

    const buyLink = within(paidCard).getByRole("link", { name: "구매·조건" });
    expect(buyLink.getAttribute("href")).toBe(`/market/resource/${encodeURIComponent(paidRecord.id)}`);
    expect(within(paidCard).queryByRole("link", { name: "스튜디오" })).toBeNull();

    const freeStudioLink = within(freeCard).getByRole("link", { name: "스튜디오" });
    expect(freeStudioLink.getAttribute("href")).toContain(`installMarketResource=${encodeURIComponent(freeRecord.id)}`);

    comparison.acquiredIds.add(paidRecord.id);
    rerender(<MemoryRouter><MarketComparePage /></MemoryRouter>);
    const acquiredCard = screen.getByRole("heading", { name: paidRecord.name }).closest("li")!;
    expect(within(acquiredCard).queryByRole("link", { name: "구매·조건" })).toBeNull();
    expect(within(acquiredCard).getByRole("link", { name: "스튜디오" }).getAttribute("href"))
      .toContain(`installMarketResource=${encodeURIComponent(paidRecord.id)}`);
  });

  it("비교 카드의 미리보기 버튼을 누르면 빠른 미리보기 모달이 열린다", () => {
    const first = comparison.items[0]!;
    renderPage();

    const previewBtn = screen.getByRole("button", { name: `${first.name} 미리보기` });
    expect(previewBtn.className).toContain("min-h-11");
    fireEvent.click(previewBtn);

    const dialog = screen.getByTestId("market-quick-preview-dialog");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(within(dialog).getByRole("heading", { name: first.name })).toBeTruthy();

    fireEvent.click(screen.getByTestId("market-quick-preview-footer-close"));
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("상세 링크가 현재 비교 쿼리(ids·diff·row)를 포함한 returnTo 복귀 문맥을 state로 전달하고 resolveMarketReturn이 보존한다", async () => {
    const { resolveMarketReturn } = await import("../models/market-result-navigation");
    const first = comparison.items[0]!;
    function DetailDestinationProbe() {
      const loc = useLocation();
      return <output data-testid="compare-detail-return">{loc.pathname} · {resolveMarketReturn(loc.state)}</output>;
    }
    render(
      <MemoryRouter initialEntries={["/market/compare?diff=1&row=license"]}>
        <Routes>
          <Route path="/market/compare" element={<MarketComparePage />} />
          <Route path="/market/resource/:id" element={<DetailDestinationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    const card = screen.getByRole("heading", { name: first.name }).closest("li")!;
    fireEvent.click(within(card).getByRole("link", { name: "상세" }));
    expect(screen.getByTestId("compare-detail-return").textContent)
      .toBe(`/market/resource/${encodeURIComponent(first.id)} · /market/compare?diff=1&row=license`);
    expect(resolveMarketReturn({ marketReturnTo: "/market/compare?ids=a,b&diff=1&row=license" }))
      .toBe("/market/compare?ids=a%2Cb&diff=1&row=license");
    expect(resolveMarketReturn({ marketReturnTo: "/market/wishlist?collection=col1&q=펜" }))
      .toBe("/market/wishlist?collection=col1&q=%ED%8E%9C");
  });

  it("가격 확인 중(pending) 미보유 소재에서는 스튜디오 링크를 숨기고 비활성 버튼을 표시한다", () => {
    comparison.commerceLoading = true;
    const base = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const pendingItem: CreatorMarketplaceResourceRecord = { ...base, catalog: undefined };
    comparison.items = [pendingItem];
    renderPage();
    const pendingBtn = screen.getByTestId("market-compare-price-pending") as HTMLButtonElement;
    expect(pendingBtn.disabled).toBe(true);
    expect(pendingBtn.textContent).toContain("가격 확인 중…");
    expect(screen.queryByRole("link", { name: "스튜디오" })).toBeNull();
  });

  it("404로 비공개 전환된 비교 소재를 표·카드에서 제외하고 정리 버튼으로 비교함에서 제거한다", async () => {
    const first = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const second = CREATOR_MARKETPLACE_STARTER_RECORDS[1]!;
    comparison.items = [first, second];
    comparison.getResource.mockImplementation(async (id: string) => {
      if (id === second.id) throw new NotFoundError();
      return first;
    });

    renderPage();
    const banner = await screen.findByTestId("market-compare-delisted-banner");
    expect(banner.textContent).toContain("비공개로 전환된 소재 1개는 비교에서 제외했어요.");
    expect(screen.queryByRole("heading", { name: second.name })).toBeNull();
    expect(screen.getByRole("heading", { name: first.name })).toBeTruthy();

    fireEvent.click(within(banner).getByRole("button", { name: "비교함에서 정리" }));
    expect(comparison.removeCompare).toHaveBeenCalledWith(second.id);
  });

  it("일시적 서버 오류(5xx/오프라인) 시 stale 안내를 띄우고 스튜디오·구매 이동을 잠근다", async () => {
    const first = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    comparison.items = [first];
    comparison.getResource.mockRejectedValueOnce(new Error("503 service unavailable"));

    renderPage();
    const staleBanner = await screen.findByTestId("market-compare-stale-banner");
    expect(staleBanner.textContent).toContain("스튜디오·구매 이동을 잠시 잠갔어요");
    expect((screen.getByTestId("market-compare-stale-locked") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("link", { name: "스튜디오" })).toBeNull();

    comparison.getResource.mockResolvedValueOnce(first);
    fireEvent.click(within(staleBanner).getByRole("button", { name: "다시 확인" }));
    await waitFor(() => expect(screen.queryByTestId("market-compare-stale-banner")).toBeNull());
    expect(screen.getByRole("link", { name: "스튜디오" })).toBeTruthy();
  });

  it("다중 항목 및 팔레트 패키지 카드에서 항목 선택과 대표 색상 스와치로 스튜디오 딥링크를 연다", () => {
    const base = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const multiPalette: CreatorMarketplaceResourceRecord = {
      ...base,
      id: "88888888-1111-4111-8111-111111111111",
      kind: "palette",
      name: "노을 멀티 팔레트",
      catalog: { priceKrw: 0 },
      entries: [
        {
          id: "palette/warm",
          kind: "palette",
          name: "노을 웜",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.palette+json",
            payload: { schemaVersion: 1, resourceKind: "palette", runtime: "studio-palette-v1", definition: { colors: ["#f2c078", "#5b2f22"] } },
            byteSize: 100,
            sha256: "a".repeat(64),
          },
        },
        {
          id: "palette/cool",
          kind: "palette",
          name: "새벽 쿨",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.palette+json",
            payload: { schemaVersion: 1, resourceKind: "palette", runtime: "studio-palette-v1", definition: { colors: ["#1f3028", "#3b82f6"] } },
            byteSize: 100,
            sha256: "b".repeat(64),
          },
        },
      ],
    };
    comparison.items = [multiPalette];
    renderPage();

    const select = screen.getByLabelText("노을 멀티 팔레트 적용 항목 선택");
    fireEvent.change(select, { target: { value: "1" } });

    const studioHref = new URL(
      screen.getByRole("link", { name: "스튜디오" }).getAttribute("href")!,
      "https://example.test",
    );
    expect(studioHref.searchParams.get("installMarketEntry")).toBe("palette/cool");

    const swatchLink = screen.getByRole("link", { name: "노을 멀티 팔레트 #3b82f6 색으로 스튜디오 열기" });
    const swatchHref = new URL(swatchLink.getAttribute("href")!, "https://example.test");
    expect(swatchHref.searchParams.get("installMarketEntry")).toBe("palette/cool");
    expect(swatchHref.searchParams.get("installMarketColor")).toBe("#3b82f6");
  });
});


it("실제 비교표는 전문 시뮬레이터보다 먼저 보이고 기존 시트·스펙 조작은 명시 영역에 남는다", () => {
  renderPage();
  const table = screen.getByRole("table");
  const tools = screen.getByTestId("market-compare-rea-spec-matrix-bar");
  const details = tools.closest("details");
  expect(table.closest("details")).toBeNull();
  expect(table.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(details?.open).toBe(false);
  const summary = details?.querySelector("summary");
  if (!summary) throw new Error("비교 전문 도구 누락");
  fireEvent.click(summary);
  expect(details?.open).toBe(true);
  expect(tools.querySelectorAll("button").length).toBeGreaterThan(0);
});
