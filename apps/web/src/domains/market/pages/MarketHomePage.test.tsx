// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMarketResources } from "../hooks/use-market-resources";

import { MarketHomePage } from "./MarketHomePage";

import type { MarketResourcesPage } from "../hooks/use-market-resources";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({ record, returnTo }: { record: { id: string }; returnTo?: string }) => (
    <div data-testid={`resource-${record.id}`} data-return={returnTo} />
  ),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useResources = vi.mocked(useMarketResources);
const cachedRecord = {
  id: "cached-resource",
  tags: ["캐시", "복구", "마켓"],
} as CreatorMarketplaceResourceRecord;

function marketPage(overrides: Partial<MarketResourcesPage> = {}): MarketResourcesPage {
  return {
    items: [],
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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MarketHomePage", () => {
  it("첫 화면은 실제 소재와 검색을 먼저 보여 주고 보조 구역을 펼치면 모든 탐색 기능에 접근한다", () => {
    useResources.mockReturnValue(marketPage());
    const { container } = render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);

    const heading = screen.getByRole("heading", { level: 1 });
    const browse = screen.getByRole("link", { name: "전체 소재 보기" });
    const types = screen.getByRole("group", { name: "소재 프리셋 선택" });
    const recent = screen.getByRole("heading", { name: "최근 공유" });
    const navigation = screen.getByRole("navigation", { name: "마켓 작업 선택" });
    if (!browse) throw new Error("소재 목록 진입이 없습니다.");
    expect(heading.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.compareDocumentPosition(types) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(types.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(browse.getAttribute("href")).toBe("/market/browse");
    expect(screen.getByTestId("market-atelier-ribbon")).toBeTruthy();
    const showcase = screen.getByTestId("market-grand-atelier-showcase") as HTMLDetailsElement;
    expect(showcase.open).toBe(false);
    expect(recent.compareDocumentPosition(showcase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const disclosures = [...container.querySelectorAll<HTMLDetailsElement>("[data-market-disclosure]")];
    expect(disclosures.map((details) => details.dataset.marketDisclosure)).toEqual(["explore", "sell", "guide"]);
    expect(disclosures.every((details) => !details.open)).toBe(true);
    const explore = disclosures.find((details) => details.dataset.marketDisclosure === "explore");
    if (!explore) throw new Error("소재 탐색 접기가 없습니다.");
    expect(recent.compareDocumentPosition(explore) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    explore.open = true;
    fireEvent(explore, new Event("toggle"));
    expect(screen.getByRole("navigation", { name: "소재 카테고리" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "마켓 주요 내비게이션" })).toBeTruthy();
    expect(within(navigation).getByRole("link", { name: "소재 둘러보기" }).getAttribute("href")).toBe("/market?section=explore");
  });

  it("상세 탐색 화면에서 카테고리와 개인·판매·비교 목적지를 그대로 찾을 수 있다", () => {
    useResources.mockReturnValue(marketPage());
    render(<MemoryRouter initialEntries={["/market?section=explore"]}><MarketHomePage /></MemoryRouter>);
    const tiles = within(screen.getByRole("navigation", { name: "소재 카테고리" }));
    for (const label of ["템플릿", "2D 소재", "3D", "브러시", "색·보정"]) {
      expect(tiles.getByRole("link", { name: new RegExp(label) })).toBeTruthy();
    }
    expect(tiles.getByRole("link", { name: /템플릿/ }).getAttribute("href")).toBe("/market/browse?kind=template");
    const menu = within(screen.getByRole("navigation", { name: "마켓 주요 내비게이션" }));
    // 판매 진입은 "판매자 센터" 하나만 노출한다 (S1-5). 등록·관리는 센터의 탭이라 "배포하기" 링크는 따로 두지 않는다.
    for (const label of ["찾아보기", "내 소재", "찜한 소재", "판매자 센터", "조건 맞춤", "후보 비교"]) {
      expect(menu.getByRole("link", { name: label })).toBeTruthy();
    }
    expect(menu.getByRole("link", { name: "판매자 센터" }).getAttribute("href")).toBe("/market/seller");
    expect(menu.queryByRole("link", { name: "배포하기" })).toBeNull();
    expect(menu.getByRole("link", { name: "장면 레퍼런스" }).getAttribute("href")).toBe("/research/assets");
    expect(menu.getByRole("link", { name: "제작 강좌 ↗" }).getAttribute("href")).toBe("/learn");
  });

  it("announces recent-resource skeleton loading", () => {
    useResources.mockReturnValue(marketPage({ loading: true }));

    const { container } = render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketHomePage />
      </MemoryRouter>
    );

    expect(screen.getByRole("status").textContent).toContain("최근 공유된 마켓 리소스");
    expect(container.querySelector("ul[aria-busy='true']")).toBeTruthy();
    expect(container.querySelectorAll("li[aria-hidden='true']")).toHaveLength(8);
  });

  it("links the share CTA directly to the open Studio community share view", () => {
    useResources.mockReturnValue(marketPage());

    render(
      <MemoryRouter initialEntries={["/market?section=sell"]}>
        <MarketHomePage />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("link", { name: "Studio에서 공유" }).getAttribute("href")
    ).toBe("/studio?assetMarket=community&communityView=share");
  });

  it("distinguishes every license text link without relying on color alone", () => {
    useResources.mockReturnValue(marketPage());

    render(
      <MemoryRouter initialEntries={["/market?section=guide"]}>
        <MarketHomePage />
      </MemoryRouter>
    );

    const licenseLinks = screen.getAllByRole("link", { name: /사용권 전문 보기/ });
    expect(licenseLinks).toHaveLength(4);
    for (const link of licenseLinks) {
      expect(link.className.split(/\s+/u)).toContain("underline");
    }
  });

  it("keeps cached resource cards visible while clearly marking stale data", () => {
    const reload = vi.fn();
    useResources.mockReturnValue(marketPage({
      items: [cachedRecord],
      stale: true,
      staleSavedAt: "2026-08-30T07:00:00.000Z",
      reload,
    }));

    render(
      <MemoryRouter>
        <MarketHomePage />
      </MemoryRouter>
    );

    expect(screen.getByTestId("resource-cached-resource")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("저장된 사본을 보여드리고 있어요");
    expect(screen.getByRole("status").textContent).toContain("현재 공개 상태는 확인되지 않았어요");
    const retry = screen.getByRole("button", { name: "다시 시도" });
    expect(retry.className).toContain("pointer-coarse:min-h-11");
    fireEvent.click(retry);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("shows the fatal recovery state only when no cached cards are available", () => {
    useResources.mockReturnValue(marketPage({ error: "offline" }));

    render(
      <MemoryRouter>
        <MarketHomePage />
      </MemoryRouter>
    );

    expect(screen.queryByTestId("resource-cached-resource")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("최근 공유 리소스를 불러올 수 없어요");
  });
});


it("빈 공개 마켓에서 가입 없는 기본 소재로 이동할 수 있다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "기본 무료 소재 사용하기" }).getAttribute("href"))
    .toBe("/studio/assets?view=essentials");
});

it("사용권 안내는 접어 두되 네 가지 사용권 링크를 그대로 둔다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=guide"]}><MarketHomePage /></MemoryRouter>);
  const guide = screen.getByText("사용권 안내").closest("details") as HTMLDetailsElement;
  expect(guide.open).toBe(false);
  expect(within(guide).getAllByRole("link", { name: /사용권 전문 보기/ })).toHaveLength(4);
});

it("최근 공유는 휴대폰에서 처음 6개만 보이고 '더 보기'로 나머지를 펼친다", () => {
  const records = Array.from({ length: 8 }, (_, index) => ({ id: `r${index}`, tags: [`태그${index}`] }) as CreatorMarketplaceResourceRecord);
  useResources.mockReturnValue(marketPage({ items: records }));
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  const cards = () => records.map((record) => screen.getByTestId(`resource-${record.id}`).closest("li") as HTMLElement);
  expect(cards().map((card) => card.className.includes("max-sm:hidden"))).toEqual([false, false, false, false, false, false, true, true]);
  fireEvent.click(screen.getByRole("button", { name: "최근 공유 2개 더 보기" }));
  expect(cards().some((card) => card.className.includes("max-sm:hidden"))).toBe(false);
});

it("작업군은 모바일에서 옆으로 넘기는 한 줄로 묶이고 제작 순서를 유지한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=explore"]}><MarketHomePage /></MemoryRouter>);
  const rail = screen.getByRole("list", { name: "리소스 작업군" });
  expect(rail.hasAttribute("data-site-rail")).toBe(true);
  const titles = within(rail).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
  expect(titles).toEqual(["템플릿", "2D 소재", "3D", "브러시", "색·보정"]);
});


it.each(["buy", "explore", "sell", "guide"] as const)("명시적 ?section=%s 목적 화면은 해당 구역만 집중 렌더하고 기본 /market은 4대 밴드를 통합 렌더한다", (section) => {
  useResources.mockReturnValue(marketPage());
  const route = `/market?section=${section}`;
  const { container } = render(<MemoryRouter initialEntries={[route]}><MarketHomePage /></MemoryRouter>);
  expect([...container.querySelectorAll("[data-market-band]")].map((element) => element.getAttribute("data-market-band")))
    .toEqual([section]);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const navigation = screen.getByRole("navigation", { name: "마켓 작업 선택" });
  expect(within(navigation).getAllByRole("link")).toHaveLength(4);
  expect(within(navigation).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page")).toHaveLength(1);
  if (section === "sell") {
    expect(screen.getByRole("link", { name: "소재 공유하기" }).getAttribute("href")).toBe("/market/publish");
    expect(screen.getByRole("link", { name: "Studio에서 공유" }).getAttribute("href")).toBe("/studio?assetMarket=community&communityView=share");
  }
});

function HistoryControls() {
  const navigate = useNavigate();
  const location = useLocation();
  return <><button type="button" onClick={() => navigate(-1)}>이전 화면으로</button><button type="button" onClick={() => navigate(1)}>다음 화면으로</button><output aria-label="현재 주소">{location.pathname}{location.search}{location.hash}</output><output aria-label="현재 이동 상태">{JSON.stringify(location.state)}</output></>;
}

it("모바일 목적 선택도 중복 쿼리·해시·이동 상태와 앞뒤 기록을 유지한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={[{ pathname: "/market", search: "?tag=a&tag=b", hash: "#materials", state: { source: "my-work" } }]}><HistoryControls /><MarketHomePage /></MemoryRouter>);
  const purpose = screen.getByRole("combobox", { name: "마켓 작업 선택" });
  fireEvent.change(screen.getByRole("searchbox", { name: "찾고 싶은 소재" }), { target: { value: "미저장 브러시 검색" } });
  expect(purpose).toHaveProperty("value", "buy");
  fireEvent.change(purpose, { target: { value: "guide" } });
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?tag=a&tag=b&section=guide#materials");
  expect(screen.getByLabelText("현재 이동 상태").textContent).toBe('{"source":"my-work"}');
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "이전 화면으로" }));
  expect(purpose).toHaveProperty("value", "buy");
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?tag=a&tag=b#materials");
  expect(screen.getByRole("searchbox", { name: "찾고 싶은 소재" })).toHaveProperty("value", "미저장 브러시 검색");
  fireEvent.click(screen.getByRole("button", { name: "다음 화면으로" }));
  expect(purpose).toHaveProperty("value", "guide");
  expect(screen.getByLabelText("현재 이동 상태").textContent).toBe('{"source":"my-work"}');
});

it("목적 이동과 뒤로가기는 URL·기존 쿼리·소재 유형 선택을 보존한다", () => {
  useResources.mockReturnValue(marketPage({ items: [{ ...cachedRecord, kind: "brush" }] }));
  render(<MemoryRouter initialEntries={["/market?context=kept"]}><HistoryControls /><MarketHomePage /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /2D 펜 · 브러시 · 선화/u }));
  const navigation = screen.getByRole("navigation", { name: "마켓 작업 선택" });
  fireEvent.click(within(navigation).getByRole("link", { name: "이용 안내" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?context=kept&section=guide");
  expect(screen.queryByRole("heading", { name: "최근 공유" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "이전 화면으로" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?context=kept");
  expect(screen.getByRole("button", { name: /2D 펜 · 브러시 · 선화/u }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByTestId("resource-cached-resource")).toBeTruthy();
});

it("알 수 없는 목적은 실제 소재 찾기로 복귀한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=unknown"]}><MarketHomePage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "최근 공유" })).toBeTruthy();
});

it("웹툰 5대 공정별 필수 에셋 스타터 가이드를 통해 공정별 필터 탐색과 Fit Lab으로 바로 연결한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=explore"]}><MarketHomePage /></MemoryRouter>);

  const starterSection = screen.getByRole("region", { name: "웹툰 5대 공정별 필수 소재 스타터 가이드" });
  expect(starterSection).toBeTruthy();
  expect(within(starterSection).getByRole("link", { name: /원고 위 시험 \(Fit Lab\) 바로가기/u }).getAttribute("href"))
    .toBe("/market/fit-lab");
  expect(within(starterSection).getByRole("link", { name: /3D 배경 소재 보기/u }).getAttribute("href"))
    .toBe("/market/browse?kind=3d-asset");
  expect(within(starterSection).getByRole("link", { name: /선화·펜 소재 보기/u }).getAttribute("href"))
    .toBe("/market/browse?kind=brush");
});



it("선택한 소재와 공개 조건을 복귀 주소에만 담고 조건을 한 번에 지울 수 있다", () => {
  useResources.mockReturnValue(marketPage({ items: [
    { ...cachedRecord, id: "brush", kind: "brush", containsAi: false },
    { ...cachedRecord, id: "tone", kind: "palette", containsAi: true },
  ] }));
  render(<MemoryRouter initialEntries={["/market?preset=brush-2d&rights=no-ai&utm_source=test"]}><MarketHomePage /></MemoryRouter>);
  expect(screen.getByTestId("resource-brush").getAttribute("data-return")).toBe("/market?preset=brush-2d&rights=no-ai");
  expect(screen.queryByTestId("resource-tone")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "조건 모두 지우기" }));
  expect(screen.getByTestId("resource-tone").getAttribute("data-return")).toBe("/market?preset=all&rights=all");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /전체 창작 소재/ }));
  expect(screen.queryByRole("button", { name: "조건 모두 지우기" })).toBeNull();
});

it("선택 유형이 없으면 다른 소재로 대체하지 않고 전체 보기로 복귀한다", () => {
  useResources.mockReturnValue(marketPage({ items: [{ ...cachedRecord, kind: "palette" }] }));
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /2D 펜 · 브러시 · 선화/ }));
  expect(screen.queryByTestId("resource-cached-resource")).toBeNull();
  expect(screen.getByText("선택한 유형의 최근 소재가 없어요")).toBeTruthy();
  expect(screen.queryByText("아직 공유된 리소스가 없어요")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "최근 소재 전체 보기" }));
  expect(screen.getByTestId("resource-cached-resource")).toBeTruthy();
  expect(screen.getByRole("button", { name: /전체 창작 소재/ }).getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /전체 창작 소재/ }));
});

it("선택 유형의 실제 일치 결과만 표시한다", () => {
  useResources.mockReturnValue(marketPage({ items: [
    { ...cachedRecord, kind: "palette" },
    { ...cachedRecord, id: "brush-resource", kind: "brush" },
  ] }));
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /2D 펜 · 브러시 · 선화/ }));
  expect(screen.getByTestId("resource-brush-resource")).toBeTruthy();
  expect(screen.queryByTestId("resource-cached-resource")).toBeNull();
  expect(screen.queryByText("선택한 유형의 최근 소재가 없어요")).toBeNull();
});

it("소재 필터는 탭 패널을 가장하지 않고 선택 상태를 알리는 충분한 크기의 버튼으로 제공한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  const filters = screen.getByRole("group", { name: "소재 프리셋 선택" });
  const buttons = within(filters).getAllByRole("button");
  expect(buttons).toHaveLength(6);
  expect(within(filters).queryByRole("tab")).toBeNull();
  for (const button of buttons) {
    expect(button.className).toContain("[min-block-size:2.75rem]!");
    expect(button.className).toContain("focus-visible:outline-2");
  }
  expect(buttons.filter((button) => button.getAttribute("aria-pressed") === "true")).toHaveLength(1);
  fireEvent.click(buttons[1]);
  expect(buttons[1].getAttribute("aria-pressed")).toBe("true");
  expect(buttons[0].getAttribute("aria-pressed")).toBe("false");
});

it("짧은 유형 이름 뒤에 상세 안내를 접어 두되 장착과 카탈로그 진입은 유지한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  const section = screen.getByTestId("market-rea-ecosystem-presets");
  const details = section.querySelector("details");
  expect(details?.open).toBe(false);
  expect(details?.textContent).toContain("전체 창작 소재");
  expect(details?.textContent).not.toContain("ALL ASSETS");
  expect(within(section).getByText("브러시").getAttribute("aria-hidden")).toBe("true");
  const summary = details?.querySelector("summary");
  if (!summary) throw new Error("소재 안내 진입점이 없습니다.");
  fireEvent.click(summary);
  expect(within(section).getByRole("link", { name: "스튜디오 보관함 열기" }).getAttribute("href")).toBe("/studio/assets");
  fireEvent.click(within(section).getByRole("button", { name: "2D 펜 · 브러시 · 선화" }));
  expect(details?.textContent).toContain("펜선, 수채, 이펙트 브러시");
  expect(within(section).getByRole("link", { name: "브러시 관리자로 장착" }).getAttribute("href")).toBe("/studio/brushes");
  expect(within(section).getByRole("link", { name: "전체 소재 카탈로그" }).getAttribute("href")).toBe("/market/browse");
});

it("소재 유형과 독립된 이용 조건 선택 하나로 네 필터와 전체 목록 복원을 제공한다", () => {
  useResources.mockReturnValue(
    marketPage({
      items: [
        { ...cachedRecord, id: "cc0-bg", kind: "3d-asset", license: "cc0-1.0", containsAi: false },
        { ...cachedRecord, id: "nc-brush", kind: "brush", license: "cc-by-nc-4.0", containsAi: true },
      ],
    }),
  );
  const { container } = render(<MemoryRouter><MarketHomePage /></MemoryRouter>);

  const emblem = container.querySelector('img[src="/brand/luminous-atelier-20261114/icon-nav-asset-market.webp"]');
  expect(emblem).toBeTruthy();

  const terms = screen.getByRole("combobox", { name: "이용 조건" });
  expect(within(terms).getAllByRole("option").map((option) => option.textContent)).toEqual([
    "전체",
    "무료·CC0",
    "상업 허용",
    "No-AI",
    "팀 공유",
  ]);
  expect(terms.className).toContain("min-h-11");
  fireEvent.change(terms, { target: { value: "commercial" } });
  expect(within(terms).getByRole("option", { name: "상업 허용", selected: true })).toBeTruthy();
  expect(screen.getByTestId("resource-cc0-bg")).toBeTruthy();
  expect(screen.queryByTestId("resource-nc-brush")).toBeNull();

  fireEvent.change(terms, { target: { value: "all" } });
  expect(within(terms).getByRole("option", { name: "전체", selected: true })).toBeTruthy();
  expect(screen.getByTestId("resource-cc0-bg")).toBeTruthy();
  expect(screen.getByTestId("resource-nc-brush")).toBeTruthy();

  const chipGroup = screen.getByTestId("market-license-visual-chips");
  const noAiChip = within(chipGroup).getByRole("button", { name: "No-AI" });
  expect(noAiChip.className).toContain("min-h-11");
  expect(noAiChip.className).toContain("atelier-kinetic-pill");
  fireEvent.click(noAiChip);
  expect(noAiChip.getAttribute("aria-pressed")).toBe("true");
  expect((terms as HTMLSelectElement).value).toBe("no-ai");
  expect(screen.getByTestId("resource-cc0-bg")).toBeTruthy();
  expect(screen.queryByTestId("resource-nc-brush")).toBeNull();

  fireEvent.click(noAiChip);
  expect(noAiChip.getAttribute("aria-pressed")).toBe("false");
  expect((terms as HTMLSelectElement).value).toBe("all");
  expect(screen.getByTestId("resource-nc-brush")).toBeTruthy();
});

it("초보자 3초 스타터 바에서 작업을 고르면 실제 목록이 즉시 걸러지고 선택 해제로 복원된다", () => {
  window.localStorage.clear();
  useResources.mockReturnValue(
    marketPage({
      items: [
        { ...cachedRecord, id: "starter-3d", kind: "3d-asset", license: "cc0-1.0" },
        { ...cachedRecord, id: "starter-brush", kind: "brush", license: "cc-by-4.0" },
      ],
    }),
  );
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);

  const starter = screen.getByTestId("market-beginner-starter-bar");
  fireEvent.click(within(starter).getByRole("button", { name: "배경 3D 빨리 채우기" }));
  expect(screen.getByTestId("resource-starter-3d")).toBeTruthy();
  expect(screen.queryByTestId("resource-starter-brush")).toBeNull();
  expect(screen.getByTestId("market-beginner-starter-guide").textContent).toContain("1개 바로 확인 가능");

  fireEvent.click(within(starter).getByRole("button", { name: "선택 해제" }));
  expect(screen.getByTestId("resource-starter-3d")).toBeTruthy();
  expect(screen.getByTestId("resource-starter-brush")).toBeTruthy();
  window.localStorage.clear();
});

it("B2B 기업·IP 제휴 보드는 기본 소비 피드 밖의 접힌 <details>에 수납한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);
  const disclosure = screen.getByTestId("market-b2b-ip-disclosure") as HTMLDetailsElement;
  expect(disclosure.open).toBe(false);
  expect(disclosure.querySelector("summary")?.textContent).toContain("기업·IP 제휴 검토 (선택)");
});
