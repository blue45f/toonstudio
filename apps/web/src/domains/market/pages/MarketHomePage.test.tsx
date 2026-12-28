// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMarketResources } from "../hooks/use-market-resources";

import { MarketHomePage } from "./MarketHomePage";

import type { MarketResourcesPage } from "../hooks/use-market-resources";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";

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

// 폰 폭으로 고정해 둘째 줄 조작(거르기·더보기)을 아래에서 올라오는 시트로 연다.
beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 47.99rem"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function openSheet(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  return within(screen.getByRole("dialog", { name }));
}

/** 첫 화면의 거르기는 더보기 안에 있다. 한 번 열었거나 켜진 조건이 있으면 단추가 따로 나온다. */
function openFilter() {
  if (!screen.queryByRole("button", { name: "거르기" })) {
    fireEvent.click(openSheet("더보기").getByRole("button", { name: "거르기" }));
    return screen.findByRole("dialog", { name: "거르기" }).then((sheet) => within(sheet));
  }
  return Promise.resolve(openSheet("거르기"));
}

async function choose(name: string) {
  fireEvent.click((await openFilter()).getByRole("button", { name }));
}

function marks() {
  const list = screen.queryByTestId("market-active-marks");
  return list ? within(list).getAllByRole("button").map((button) => button.getAttribute("aria-label")) : [];
}

describe("MarketHomePage", () => {
  it("소개·소리·숫자는 더보기 안에서 열리고, 닫으면 초점이 더보기로 돌아온다", async () => {
    useResources.mockReturnValue(marketPage());
    render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "소개·소리·숫자" })).toBeNull();
    fireEvent.click(openSheet("더보기").getByRole("button", { name: "소개·소리·숫자" }));
    const close = await screen.findByRole("button", { name: "소개·소리·숫자 닫기" });
    expect(document.querySelector(".market-home-head [data-page-extras-panel]")?.getAttribute("data-open")).toBe("true");
    fireEvent.click(close);
    expect(screen.queryByRole("button", { name: "소개·소리·숫자 닫기" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "더보기" }));
  });

  it("첫 화면은 단일 주 CTA·3개 이하 추천 시각 카드·투명 순위 안내를 먼저 보이고, 종류 벽과 보조 필터는 접힌 <details>에 둔다", () => {
    useResources.mockReturnValue(marketPage());
    const { container } = render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("소재 마켓");
    const search = screen.getByRole("searchbox", { name: "찾고 싶은 소재" });
    const primaryCta = screen.getByTestId("market-primary-cta");
    expect(primaryCta.getAttribute("href")).toBe("/market/browse");
    expect(screen.getByTestId("market-ranking-transparency-note").textContent).toContain("스폰서 순위 개입 없음");

    const featured = screen.getByTestId("market-featured-cards");
    expect(featured.querySelectorAll(":scope > li").length).toBeLessThanOrEqual(3);
    expect(featured.querySelectorAll(":scope > li")).toHaveLength(3);

    const categoriesDisclosure = screen.getByTestId("market-categories-disclosure") as HTMLDetailsElement;
    expect(categoriesDisclosure.open).toBe(false);
    const policyDisclosure = screen.getByTestId("market-filters-and-policy-disclosure") as HTMLDetailsElement;
    expect(policyDisclosure.open).toBe(false);
    expect(container.querySelector("details details")).toBeNull();

    const kinds = within(screen.getByRole("navigation", { name: "소재 종류" })).getAllByRole("link");
    expect(kinds.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["브러시", "/market/browse?kind=brush"],
      ["배경", `/market/browse?kind=asset&tag=${encodeURIComponent("배경")}`],
      ["인물", `/market/browse?kind=3d-preset&tag=${encodeURIComponent("포즈")}`],
      ["톤", `/market/browse?kind=asset&tag=${encodeURIComponent("톤")}`],
      ["말풍선", `/market/browse?kind=asset&tag=${encodeURIComponent("말풍선")}`],
      ["3D", "/market/browse?kind=3d-asset"],
      ["소품", `/market/browse?kind=asset&tag=${encodeURIComponent("소품")}`],
    ]);
    // 도구 그림 여섯 장은 저장소에 실제로 있는 파일이고, 소품만 장면을 쓴다.
    expect([...container.querySelectorAll(".market-kind-tiles img.market-kind-art")].map((image) => [image.getAttribute("src"), image.getAttribute("alt")])).toEqual([
      ["/brand/ink-tide/tools/line.webp", ""],
      ["/brand/ink-tide/jobs/background.webp", ""],
      ["/brand/ink-tide/tools/pose.webp", ""],
      ["/brand/ink-tide/tools/tone.webp", ""],
      ["/brand/ink-tide/tools/balloon.webp", ""],
      ["/brand/ink-tide/formats/stage.webp", ""],
    ]);
    expect(container.querySelectorAll(".market-kind-tiles .picture-tile__art")).toHaveLength(7);

    const recent = screen.getByRole("heading", { name: "최근" });
    expect(heading.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search.compareDocumentPosition(primaryCta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(primaryCta.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(recent.compareDocumentPosition(categoriesDisclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: "모두" }).getAttribute("href")).toBe("/market/browse");
    // 같은 곳으로 가는 두 번째 문·탭 줄·접힌 띠는 첫 화면에 없다.
    expect(screen.queryByRole("navigation", { name: "마켓 작업 선택" })).toBeNull();
    expect(container.querySelectorAll("[data-market-disclosure]")).toHaveLength(0);
    expect(screen.queryByTestId("market-grand-atelier-showcase")).toBeNull();

    const more = openSheet("더보기");
    for (const label of ["둘러보기", "소재 공유", "이용 안내", "주소 복사", "CSV 받기", "기업·IP 제휴"]) {
      expect(more.getByRole("button", { name: label })).toBeTruthy();
    }
    expect(more.getByRole("link", { name: "내 소재" }).getAttribute("href")).toBe("/market/library");
    expect(more.getByRole("link", { name: "판매자 센터" }).getAttribute("href")).toBe("/market/seller");
    expect(more.getByRole("link", { name: "스튜디오 보관함" }).getAttribute("href")).toBe("/studio/assets");
  });

  it("영어 화면의 첫 화면에는 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    useResources.mockReturnValue(marketPage({ items: [cachedRecord] }));
    const { container } = render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Materials");
    const band = container.querySelector("[data-market-band='buy']");
    expect(band?.textContent ?? "").not.toMatch(/[\uac00-\ud7a3]/u);
    for (const element of band?.querySelectorAll("[aria-label],[placeholder]") ?? []) {
      expect(`${element.getAttribute("aria-label") ?? ""}${element.getAttribute("placeholder") ?? ""}`).not.toMatch(/[\uac00-\ud7a3]/u);
    }
  });

  it("상세 탐색 화면에서 카테고리와 개인·판매·비교 목적지를 그대로 찾을 수 있다", () => {
    useResources.mockReturnValue(marketPage());
    render(<MemoryRouter initialEntries={["/market?section=explore"]}><MarketHomePage /></MemoryRouter>);
    const tiles = within(screen.getByRole("navigation", { name: "소재 카테고리" }));
    for (const label of ["템플릿", "2D 소재", "3D", "브러시", "색·보정"]) {
      expect(tiles.getByRole("link", { name: new RegExp(label) })).toBeTruthy();
    }
    expect(tiles.getByRole("link", { name: /템플릿/ }).getAttribute("href")).toBe("/market/browse?kind=template");
    const navigation = within(screen.getByRole("navigation", { name: "마켓" }));
    fireEvent.click(navigation.getByRole("button", { name: "마켓 홈" }));
    const menu = within(screen.getByRole("dialog", { name: "마켓" }));
    for (const [name, href] of [
      ["찾아보기", "/market/browse"], ["내 소재", "/market/library"], ["찜", "/market/wishlist"],
      ["판매", "/market/seller"], ["맞춤", "/market/fit"], ["비교", "/market/compare"],
    ]) expect(menu.getByRole("link", { name }).getAttribute("href")).toBe(href);
    expect(menu.queryByRole("link", { name: "배포하기" })).toBeNull();
  });

  it("이용 안내에서 실제 다음 작업과 자료 검색으로 연결한다", () => {
    useResources.mockReturnValue(marketPage());
    render(<MemoryRouter initialEntries={["/market?section=guide"]}><MarketHomePage /></MemoryRouter>);
    const next = within(screen.getByRole("navigation", { name: "리소스 선택 다음 작업" }));
    expect(next.getByRole("link", { name: "선과 색의 완성도를 높이는 실습" }).getAttribute("href")).toBe("/learn/paths/visual-finish");
    expect(next.getByRole("link", { name: "복식·소품·배경 레퍼런스 찾기" }).getAttribute("href")).toBe("/research/assets");
  });

  it("announces warm atelier drawer loading without cold gray skeleton boxes", () => {
    useResources.mockReturnValue(marketPage({ loading: true }));

    const { container } = render(
      <MemoryRouter initialEntries={["/market"]}>
        <MarketHomePage />
      </MemoryRouter>
    );

    const status = screen.getByRole("status");
    expect(status.textContent).toContain("최근 공유된 마켓 리소스");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector(".skeleton")).toBeNull();
    const image = status.querySelector("img");
    expect(image?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-market.webp");
    expect(image?.getAttribute("width")).toBe("1280");
    expect(image?.getAttribute("height")).toBe("720");
    expect(within(status).getByRole("link", { name: "무료 소재 쓰기" }).getAttribute("href"))
      .toBe("/studio/assets?view=essentials");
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
    expect(retry.className).toContain("min-h-11");
    expect(retry.className).not.toContain("min-h-6");
    fireEvent.click(retry);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("shows the fatal recovery state only when no cached cards are available", () => {
    const reload = vi.fn();
    useResources.mockReturnValue(marketPage({ error: "offline", reload }));

    render(
      <MemoryRouter>
        <MarketHomePage />
      </MemoryRouter>
    );

    expect(screen.queryByTestId("resource-cached-resource")).toBeNull();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("최근 공유 리소스를 불러올 수 없어요");
    expect(alert.querySelector("img")?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-market.webp");
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(reload).toHaveBeenCalledOnce();
  });
});


it("빈 공개 마켓에서 따뜻한 소재 서랍 삽화와 가입 없는 기본 소재 경로를 보여 준다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  const empty = screen.getByTestId("market-home-empty");
  expect(empty.querySelector("img")?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-market.webp");
  expect(screen.getByRole("link", { name: "무료 소재 쓰기" }).getAttribute("href"))
    .toBe("/studio/assets?view=essentials");
  expect(screen.getByTestId("market-ranking-transparency-note").textContent).toContain("스폰서 순위 개입 없음");
});

it("사용권 안내는 접어 두되 네 가지 사용권 링크를 그대로 둔다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=guide"]}><MarketHomePage /></MemoryRouter>);
  const guide = screen.getByText("사용권 안내").closest("details") as HTMLDetailsElement;
  expect(guide.open).toBe(false);
  expect(within(guide).getAllByRole("link", { name: /사용권 전문 보기/ })).toHaveLength(4);
});

it("최근 공유는 첫 화면에 최대 3개만 보이고 나머지는 접힌 단일 깊이 <details>에 수납한다", () => {
  const records = Array.from({ length: 8 }, (_, index) => ({ id: `r${index}`, tags: [`태그${index}`] }) as CreatorMarketplaceResourceRecord);
  useResources.mockReturnValue(marketPage({ items: records }));
  const { container } = render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  const featured = screen.getByTestId("market-featured-cards");
  expect(within(featured).getAllByTestId(/^resource-/u).map((node) => node.dataset.testid)).toEqual([
    "resource-r0",
    "resource-r1",
    "resource-r2",
  ]);
  const moreDisclosure = screen.getByTestId("market-more-catalog-disclosure") as HTMLDetailsElement;
  expect(moreDisclosure.open).toBe(false);
  expect(within(moreDisclosure).getAllByTestId(/^resource-/u).map((node) => node.dataset.testid)).toEqual([
    "resource-r3",
    "resource-r4",
    "resource-r5",
    "resource-r6",
    "resource-r7",
  ]);
  expect(container.querySelector("details details")).toBeNull();
});

it("작업군은 모바일에서 옆으로 넘기는 한 줄로 묶이고 제작 순서를 유지한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=explore"]}><MarketHomePage /></MemoryRouter>);
  const rail = screen.getByRole("list", { name: "리소스 작업군" });
  expect(rail.hasAttribute("data-site-rail")).toBe(true);
  const titles = within(rail).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
  expect(titles).toEqual(["템플릿", "2D 소재", "3D", "브러시", "색·보정"]);
});


it.each(["buy", "explore", "sell", "guide"] as const)("명시적 ?section=%s 목적 화면은 그 구역만 그리고, 마켓으로 돌아가는 길 하나와 다른 화면 더보기를 둔다", (section) => {
  useResources.mockReturnValue(marketPage());
  const route = `/market?section=${section}`;
  const { container } = render(<MemoryRouter initialEntries={[route]}><MarketHomePage /></MemoryRouter>);
  expect([...container.querySelectorAll("[data-market-band]")].map((element) => element.getAttribute("data-market-band")))
    .toEqual([section]);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  if (section === "buy") {
    expect(screen.queryByRole("link", { name: "마켓 · 소재 찾기로 이동" })).toBeNull();
    return;
  }
  const backLink = screen.getByRole("link", { name: "마켓 · 소재 찾기로 이동" });
  expect(backLink.getAttribute("href")).toBe("/market");
  expect(backLink.getAttribute("aria-label")).toContain(backLink.textContent ?? "");
  const others = openSheet("다른 화면").getAllByRole("button").map((button) => button.textContent)
    // 소개·소리·숫자는 다른 화면이 아니라 이 화면의 소개 판을 연다.
    .filter((label) => label !== "소개·소리·숫자");
  expect(others).toHaveLength(2);
  expect(others).not.toContain(({ explore: "소재 둘러보기", sell: "소재 공유", guide: "이용 안내" } as const)[section]);
  if (section === "sell") {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.getByRole("link", { name: "소재 공유하기" }).getAttribute("href")).toBe("/market/publish");
    expect(screen.getByRole("link", { name: "Studio에서 공유" }).getAttribute("href")).toBe("/studio?assetMarket=community&communityView=share");
  }
});

function HistoryControls() {
  const navigate = useNavigate();
  const location = useLocation();
  return <><button type="button" onClick={() => navigate(-1)}>이전 화면으로</button><button type="button" onClick={() => navigate(1)}>다음 화면으로</button><output aria-label="현재 주소">{location.pathname}{location.search}{location.hash}</output><output aria-label="현재 이동 상태">{JSON.stringify(location.state)}</output></>;
}

it("더보기의 목적 이동도 중복 쿼리·해시·이동 상태와 앞뒤 기록, 쓰던 검색어를 유지한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={[{ pathname: "/market", search: "?tag=a&tag=b", hash: "#materials", state: { source: "my-work" } }]}><HistoryControls /><MarketHomePage /></MemoryRouter>);
  fireEvent.change(screen.getByRole("searchbox", { name: "찾고 싶은 소재" }), { target: { value: "미저장 브러시 검색" } });
  fireEvent.click(openSheet("더보기").getByRole("button", { name: "이용 안내" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?tag=a&tag=b&section=guide#materials");
  expect(screen.getByLabelText("현재 이동 상태").textContent).toBe('{"source":"my-work"}');
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "이전 화면으로" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?tag=a&tag=b#materials");
  expect(screen.getByRole("searchbox", { name: "찾고 싶은 소재" })).toHaveProperty("value", "미저장 브러시 검색");
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "다음 화면으로" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?tag=a&tag=b&section=guide#materials");
  expect(screen.getByLabelText("현재 이동 상태").textContent).toBe('{"source":"my-work"}');
});

it("목적 이동과 뒤로가기는 URL·기존 쿼리·고른 종류를 보존한다", async () => {
  useResources.mockReturnValue(marketPage({ items: [{ ...cachedRecord, kind: "brush" }] }));
  render(<MemoryRouter initialEntries={["/market?context=kept"]}><HistoryControls /><MarketHomePage /></MemoryRouter>);
  await choose("브러시");
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?context=kept&preset=brush-2d");
  fireEvent.click(openSheet("더보기").getByRole("button", { name: "이용 안내" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?context=kept&preset=brush-2d&section=guide");
  expect(screen.queryByRole("heading", { name: "최근" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "이전 화면으로" }));
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?context=kept&preset=brush-2d");
  expect(marks()).toEqual(["브러시 해제"]);
  expect(screen.getByTestId("resource-cached-resource")).toBeTruthy();
});

it("알 수 없는 목적은 실제 소재 찾기로 복귀한다", () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter initialEntries={["/market?section=unknown"]}><MarketHomePage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "최근" })).toBeTruthy();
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



it("고른 종류와 공개 조건을 복귀 주소에만 담고, 거르기의 '전체'로 한 번에 지운다", async () => {
  useResources.mockReturnValue(marketPage({ items: [
    { ...cachedRecord, id: "brush", kind: "brush", containsAi: false },
    { ...cachedRecord, id: "tone", kind: "palette", containsAi: true },
  ] }));
  render(<MemoryRouter initialEntries={["/market?preset=brush-2d&rights=no-ai&utm_source=test"]}><MarketHomePage /></MemoryRouter>);
  expect(screen.getByTestId("resource-brush").getAttribute("data-return")).toBe("/market?preset=brush-2d&rights=no-ai");
  expect(screen.queryByTestId("resource-tone")).toBeNull();
  expect(marks()).toEqual(["브러시 해제", "No-AI 해제"]);
  await choose("전체");
  expect(screen.getByTestId("resource-tone").getAttribute("data-return")).toBe("/market?preset=all&rights=all");
  // 시트를 닫으면 초점은 시트를 연 거르기 단추로 돌아간다.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "거르기" })));
  expect(marks()).toEqual([]);
});

it("켜진 표식 하나를 누르면 그 조건만 지우고 나머지는 남긴다", () => {
  useResources.mockReturnValue(marketPage({ items: [
    { ...cachedRecord, id: "brush", kind: "brush", containsAi: false },
    { ...cachedRecord, id: "ai-brush", kind: "brush", containsAi: true },
  ] }));
  render(<MemoryRouter initialEntries={["/market?preset=brush-2d&rights=no-ai"]}><MarketHomePage /></MemoryRouter>);
  expect(screen.queryByTestId("resource-ai-brush")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "No-AI 해제" }));
  expect(marks()).toEqual(["브러시 해제"]);
  expect(screen.getByTestId("resource-ai-brush")).toBeTruthy();
});

it("고른 종류에 맞는 최근 소재가 없으면 다른 소재로 대신하지 않고 조건 지우기를 둔다", async () => {
  useResources.mockReturnValue(marketPage({ items: [{ ...cachedRecord, kind: "palette" }] }));
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  await choose("브러시");
  expect(screen.queryByTestId("resource-cached-resource")).toBeNull();
  expect(screen.getByText("맞는 소재가 없어요")).toBeTruthy();
  expect(screen.queryByTestId("market-home-empty")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "조건 지우기" }));
  expect(screen.getByTestId("resource-cached-resource")).toBeTruthy();
  expect(marks()).toEqual([]);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
});

it("고른 종류의 실제 일치 결과만 표시한다", async () => {
  useResources.mockReturnValue(marketPage({ items: [
    { ...cachedRecord, kind: "palette" },
    { ...cachedRecord, id: "brush-resource", kind: "brush" },
  ] }));
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  await choose("브러시");
  expect(screen.getByTestId("resource-brush-resource")).toBeTruthy();
  expect(screen.queryByTestId("resource-cached-resource")).toBeNull();
  expect(screen.queryByText("맞는 소재가 없어요")).toBeNull();
});

it("거르기는 탭을 가장하지 않고, 켜짐을 알리는 버튼 하나의 목록에 전체·이용 조건·종류·추천 목표를 담는다", async () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  const sheet = await openFilter();
  expect(sheet.queryByRole("tab")).toBeNull();
  const labels = sheet.getAllByRole("button").map((button) => button.textContent);
  expect(labels).toEqual([
    "전체", "무료·CC0", "상업 허용", "No-AI", "팀 공유",
    "브러시", "3D 배경", "3D 인물", "톤·효과", "추천",
    "배경 3D 빨리 채우기", "선화·채색 브러시 찾기", "무료·상업용 안심 소재", "원고 위에서 먼저 시험",
  ]);
  expect(sheet.getAllByRole("button").filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.textContent))
    .toEqual(["전체"]);
  fireEvent.click(sheet.getByRole("button", { name: "3D 배경" }));
  const again = await openFilter();
  expect(again.getByRole("button", { name: "3D 배경" }).getAttribute("aria-pressed")).toBe("true");
  expect(again.getByRole("button", { name: /전체$/u }).getAttribute("aria-pressed")).toBe("false");
});

it("고른 종류의 스튜디오 장착 길과 전체 목록 진입은 더보기와 '모두'에 남는다", async () => {
  useResources.mockReturnValue(marketPage());
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  expect(openSheet("더보기").getByRole("link", { name: "스튜디오 보관함" }).getAttribute("href")).toBe("/studio/assets");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  await choose("브러시");
  expect(openSheet("더보기").getByRole("link", { name: "스튜디오에 장착" }).getAttribute("href")).toBe("/studio/brushes");
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(screen.getByRole("link", { name: "모두" }).getAttribute("href")).toBe("/market/browse");
});

it("이용 조건은 종류와 따로 켜고 끄며, 켜진 조건은 모양이 다른 표식으로만 남는다", async () => {
  useResources.mockReturnValue(
    marketPage({
      items: [
        { ...cachedRecord, id: "cc0-bg", kind: "3d-asset", license: "cc0-1.0", containsAi: false },
        { ...cachedRecord, id: "nc-brush", kind: "brush", license: "cc-by-nc-4.0", containsAi: true },
      ],
    }),
  );
  const { container } = render(<MemoryRouter><MarketHomePage /></MemoryRouter>);
  expect(screen.queryByTestId("market-active-marks")).toBeNull();

  await choose("상업 허용");
  expect(marks()).toEqual(["상업 허용 해제"]);
  expect(container.querySelector(".market-home-head__shape")?.getAttribute("data-shape")).toBe("square");
  expect(screen.getByTestId("resource-cc0-bg")).toBeTruthy();
  expect(screen.queryByTestId("resource-nc-brush")).toBeNull();

  await choose("No-AI");
  expect(marks()).toEqual(["No-AI 해제"]);
  expect(container.querySelector(".market-home-head__shape")?.getAttribute("data-shape")).toBe("triangle");
  expect(screen.queryByTestId("resource-nc-brush")).toBeNull();

  // 켜진 조건을 다시 고르면 끈다.
  await choose("No-AI");
  expect(marks()).toEqual([]);
  expect(screen.getByTestId("resource-nc-brush")).toBeTruthy();
});

it("추천 목표를 고르면 실제 목록이 곧바로 걸러지고, 목표 표식의 '선택 해제'로 되돌린다", async () => {
  useResources.mockReturnValue(
    marketPage({
      items: [
        { ...cachedRecord, id: "starter-3d", kind: "3d-asset", license: "cc0-1.0" },
        { ...cachedRecord, id: "starter-brush", kind: "brush", license: "cc-by-4.0" },
      ],
    }),
  );
  render(<MemoryRouter><MarketHomePage /></MemoryRouter>);

  await choose("배경 3D 빨리 채우기");
  expect(screen.getByTestId("resource-starter-3d")).toBeTruthy();
  expect(screen.queryByTestId("resource-starter-brush")).toBeNull();
  expect(marks()).toEqual(["선택 해제"]);
  expect(within(screen.getByTestId("market-active-marks")).getByRole("button").textContent).toBe("3D 배경");

  fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
  expect(screen.getByTestId("resource-starter-3d")).toBeTruthy();
  expect(screen.getByTestId("resource-starter-brush")).toBeTruthy();
});

it("기업·IP 제휴 보드는 첫 화면 밖, 이용 안내의 접힌 <details>에 수납한다", () => {
  useResources.mockReturnValue(marketPage());
  const { unmount } = render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);
  expect(screen.queryByTestId("market-b2b-ip-disclosure")).toBeNull();
  unmount();
  render(<MemoryRouter initialEntries={["/market?section=guide"]}><MarketHomePage /></MemoryRouter>);
  const disclosure = screen.getByTestId("market-b2b-ip-disclosure") as HTMLDetailsElement;
  expect(disclosure.open).toBe(false);
  expect(disclosure.querySelector("summary")?.textContent).toBe("기업·IP 제휴");
});

it("홈 필터는 서버 쿼리와 전체 목록 계속 보기 링크를 홈의 실제 종류·권리 기준과 일치시킨다", async () => {
  useResources.mockReturnValue(
    marketPage({
      hasMore: true,
      items: [
        { ...cachedRecord, id: "pose-1", kind: "3d-preset", license: "cc-by-4.0", containsAi: false },
        { ...cachedRecord, id: "pal-1", kind: "palette", license: "cc0-1.0", containsAi: false },
      ],
    }),
  );
  render(<MemoryRouter initialEntries={["/market?preset=char-pose-3d&rights=team-ready"]}><MarketHomePage /></MemoryRouter>);
  expect(useResources).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "3d-preset", commercial: true }),
  );
  expect(screen.getByRole("link", { name: "전체 목록에서 계속 보기" }).getAttribute("href"))
    .toBe("/market/browse?kind=3d-preset&commercial=true");
});

it("상단 1-클릭 상업 이용 가능만 토글 칩은 실제 라이선스 필터·URL·탐색 CTA와 연동하고 단일 강조 CTA 원칙을 지킨다", () => {
  useResources.mockReturnValue(
    marketPage({
      items: [
        { ...cachedRecord, id: "commercial-cc0", kind: "3d-asset", license: "cc0-1.0", containsAi: false },
        { ...cachedRecord, id: "non-commercial", kind: "brush", license: "cc-by-nc-4.0", containsAi: false },
        { ...cachedRecord, id: "commercial-std", kind: "brush", license: "toonstudio-standard", containsAi: true },
      ],
    }),
  );

  render(
    <MemoryRouter initialEntries={["/market"]}>
      <HistoryControls />
      <MarketHomePage />
    </MemoryRouter>,
  );

  const toggle = screen.getByRole("button", { name: "상업 이용 가능만" });
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(toggle.className).toContain("min-h-11");
  expect(toggle.className).toContain("[word-break:keep-all]");
  expect(screen.getByTestId("resource-non-commercial")).toBeTruthy();

  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect(toggle.className.split(/\s+/u)).not.toContain("bg-accent");
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market?rights=commercial");
  expect(useResources).toHaveBeenLastCalledWith(expect.objectContaining({ commercial: true, sort: "newest" }));
  expect(screen.getByTestId("resource-commercial-cc0")).toBeTruthy();
  expect(screen.getByTestId("resource-commercial-std")).toBeTruthy();
  expect(screen.queryByTestId("resource-non-commercial")).toBeNull();
  expect(screen.getByTestId("market-primary-cta").getAttribute("href")).toBe("/market/browse?commercial=true");
  expect(screen.getByTestId("market-ranking-transparency-note").textContent).toContain("스폰서 순위 개입 없음");

  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByLabelText("현재 주소").textContent).toBe("/market");
  expect(screen.getByTestId("resource-non-commercial")).toBeTruthy();
  expect(screen.getByTestId("market-primary-cta").getAttribute("href")).toBe("/market/browse");
});

it("빈 상태와 대기 상태에서는 상단 전체 소재 둘러보기만 채움 강조하고 무료 소재 쓰기는 1px 외곽선 보조 버튼으로 둔다", () => {
  useResources.mockReturnValue(marketPage());
  const { container, unmount } = render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);

  const primaryCta = screen.getByTestId("market-primary-cta");
  const freeMaterialsLink = screen.getByRole("link", { name: "무료 소재 쓰기" });
  expect(primaryCta.className.split(/\s+/u)).toContain("bg-accent");
  expect(primaryCta.className.split(/\s+/u)).toContain("text-on-accent");
  expect(freeMaterialsLink.getAttribute("href")).toBe("/studio/assets?view=essentials");
  expect(freeMaterialsLink.className.split(/\s+/u)).not.toContain("bg-accent");
  expect(freeMaterialsLink.className.split(/\s+/u)).toContain("border");
  expect(freeMaterialsLink.className.split(/\s+/u)).toContain("border-line-strong");
  expect(freeMaterialsLink.className).toContain("min-h-11");
  expect(freeMaterialsLink.className).toContain("[word-break:keep-all]");

  const solidAccentActions = [...container.querySelectorAll("a, button")].filter((node) => {
    if (node.closest("details:not([open])")) return false;
    const classes = node.className.split(/\s+/u);
    return classes.includes("bg-accent") && classes.includes("text-on-accent");
  });
  expect(solidAccentActions).toEqual([primaryCta]);

  unmount();
  useResources.mockReturnValue(marketPage({ loading: true }));
  render(<MemoryRouter initialEntries={["/market"]}><MarketHomePage /></MemoryRouter>);
  const loadingFreeLink = screen.getByRole("link", { name: "무료 소재 쓰기" });
  expect(loadingFreeLink.className.split(/\s+/u)).not.toContain("bg-accent");
  expect(loadingFreeLink.className.split(/\s+/u)).toContain("border-line-strong");
});
