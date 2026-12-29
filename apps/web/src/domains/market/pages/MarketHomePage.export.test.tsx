// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { useMarketResources, type MarketResourcesPage } from "../hooks/use-market-resources";
import { MARKET_BEGINNER_GOAL_STORAGE_KEY } from "../models/market-beginner-starter";
import {
  buildMarketHomeFeedCsv,
  buildMarketHomeShareSearch,
  parseMarketHomePresetParam,
  parseMarketHomeRightsParam,
} from "./market-home-csv";
import { MarketHomePage } from "./MarketHomePage";

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record }: { record: { id: string } }) => (
    <div data-testid={`resource-${record.id}`} />
  ),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useResources = vi.mocked(useMarketResources);

const sampleItems = [
  {
    id: "bg-city-01",
    name: "=현대 도시 3D 세트",
    kind: "3d-asset",
    license: "cc0-1.0",
    containsAi: false,
    tags: ["배경", "도시"],
    publisher: { id: "pub-1", name: "@도시공방" },
  },
  {
    id: "brush-ai-02",
    name: "+보조 브러시",
    kind: "brush",
    license: "cc-by-4.0",
    containsAi: true,
    tags: ["브러시"],
    publisher: { id: "pub-2", name: "브러시랩" },
  },
  {
    id: "bg-noncommercial-03",
    name: "비상업용 배경",
    kind: "3d-asset",
    license: "cc-by-nc-4.0",
    containsAi: true,
    tags: ["배경"],
    publisher: { id: "pub-3", name: "배경공방" },
  },
] as unknown as CreatorMarketplaceResourceRecord[];

function marketPage(overrides: Partial<MarketResourcesPage> = {}): MarketResourcesPage {
  return {
    items: sampleItems,
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  // 폰 폭: 더보기를 아래에서 올라오는 시트로 연다.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 47.99rem"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function moreAction(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "더보기" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "더보기" })).getByRole("button", { name }));
}

function marks() {
  const list = screen.queryByTestId("market-active-marks");
  return list ? within(list).getAllByRole("button").map((button) => button.getAttribute("aria-label")) : [];
}

function readCsvBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe("MarketHomePage ?preset & ?rights deep-link init + curated CSV export", () => {
  it("parses preset/rights params, builds share search, and escapes formulas in CSV", () => {
    expect(parseMarketHomePresetParam("bg-3d")).toBe("bg-3d");
    expect(parseMarketHomePresetParam("invalid")).toBeNull();
    expect(parseMarketHomeRightsParam("no-ai")).toBe("no-ai");
    expect(buildMarketHomeShareSearch("?context=kept", "bg-3d", "no-ai")).toBe(
      "?context=kept&preset=bg-3d&rights=no-ai",
    );

    const csv = buildMarketHomeFeedCsv(sampleItems, "bg-3d", "no-ai", true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=현대 도시 3D 세트");
    expect(csv).toContain("'@도시공방");
  });

  it.each([
    ["all", "all", "?context=kept&tag=a&tag=b&preset=all&rights=all"],
    ["all", "no-ai", "?context=kept&tag=a&tag=b&rights=no-ai"],
    ["bg-3d", "all", "?context=kept&tag=a&tag=b&preset=bg-3d"],
  ] as const)("공유 주소는 %s·%s 조건을 표현하고 나머지 쿼리를 보존한다", (preset, rights, expected) => {
    expect(buildMarketHomeShareSearch("?context=kept&tag=a&tag=b&preset=brush-2d&rights=commercial", preset, rights)).toBe(expected);
  });

  it("initializes from ?preset=bg-3d&rights=no-ai, copies share link, and downloads CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:market-home");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    useResources.mockReturnValue(marketPage());

    render(
      <MemoryRouter initialEntries={["/market?preset=bg-3d&rights=no-ai"]}>
        <MarketHomePage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("resource-bg-city-01")).toBeTruthy();
    expect(screen.queryByTestId("resource-brush-ai-02")).toBeNull();

    // 주소 복사·CSV 받기는 첫 화면이 아니라 더보기에 있다.
    expect(screen.queryByTestId("market-home-copy-link")).toBeNull();
    expect(screen.queryByTestId("market-home-export-csv")).toBeNull();

    moreAction("주소 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("preset=bg-3d");
    expect(String(writeText.mock.calls[0]?.[0])).toContain("rights=no-ai");

    moreAction("CSV 받기");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("변경한 권리의 실제 결과와 CSV가 일치하고 공유 주소는 다른 사람의 저장 목표와 섞이지 않는다", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:market-rights");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    useResources.mockReturnValue(marketPage());

    const view = render(
      <MemoryRouter initialEntries={["/market?section=buy&context=kept&tag=a&tag=b#materials"]}>
        <MarketHomePage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "거르기" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "거르기" })).getByRole("button", { name: "No-AI" }));
    expect(screen.getByTestId("resource-bg-city-01")).toBeTruthy();
    expect(screen.queryByTestId("resource-brush-ai-02")).toBeNull();
    expect(screen.queryByTestId("resource-bg-noncommercial-03")).toBeNull();

    moreAction("주소 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0];
    if (!copied) throw new Error("현재 권리 조건의 공유 주소가 없습니다.");
    const share = new URL(copied);
    expect(share.searchParams.get("rights")).toBe("no-ai");
    expect(share.searchParams.get("preset")).toBeNull();
    expect(share.searchParams.get("section")).toBe("buy");
    expect(share.searchParams.get("context")).toBe("kept");
    expect(share.searchParams.getAll("tag")).toEqual(["a", "b"]);
    expect(share.hash).toBe("#materials");

    moreAction("CSV 받기");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0];
    if (!blob) throw new Error("필터 결과 CSV가 생성되지 않았습니다.");
    const csv = await readCsvBlob(blob);
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv).toContain("bg-city-01,'=현대 도시 3D 세트,3d-asset,'@도시공방,cc0-1.0,No-AI,all,no-ai");
    expect(csv).not.toContain("brush-ai-02");
    expect(csv).not.toContain("bg-noncommercial-03");

    view.unmount();
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, "brush-line");
    render(<MemoryRouter initialEntries={[share.pathname + share.search + share.hash]}><MarketHomePage /></MemoryRouter>);
    expect(marks()).toEqual(["No-AI 해제"]);
    expect(screen.getByTestId("resource-bg-city-01")).toBeTruthy();
    expect(screen.queryByTestId("resource-brush-ai-02")).toBeNull();
  });

  it("전체 목록을 공유한 주소는 저장된 무료 추천 목표가 있어도 전체 목록으로 복원한다", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    useResources.mockReturnValue(marketPage());
    const view = render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);
    moreAction("주소 복사");
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0]?.[0];
    if (!copied) throw new Error("전체 목록 공유 주소가 없습니다.");
    const share = new URL(copied);
    expect(share.searchParams.get("preset")).toBe("all");
    expect(share.searchParams.get("rights")).toBe("all");

    view.unmount();
    window.localStorage.setItem(MARKET_BEGINNER_GOAL_STORAGE_KEY, "safe-free");
    render(<MemoryRouter initialEntries={[share.pathname + share.search]}><MarketHomePage /></MemoryRouter>);
    expect(marks()).toEqual([]);
    for (const item of sampleItems) expect(screen.getByTestId(`resource-${item.id}`)).toBeTruthy();
  });
});
