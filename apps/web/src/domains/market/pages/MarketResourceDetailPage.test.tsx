// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useI18n } from "@/shared/lib/i18n";

import { marketCartStorageKey } from "../hooks/use-market-cart";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketResources } from "../hooks/use-market-resources";

import { MarketResourceDetailPage } from "./MarketResourceDetailPage";

const commerceState = vi.hoisted(() => ({
  loading: false,
  isPaidMode: false,
}));

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: commerceState.loading ? null : { operationMode: commerceState.isPaidMode ? "paid" : "free" },
    isPaidMode: commerceState.isPaidMode,
    loading: commerceState.loading,
    failed: false,
  }),
}));

vi.mock("../hooks/use-market-resource-detail", () => ({
  useMarketResourceDetail: vi.fn(),
}));

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: vi.fn(),
}));

vi.mock("../components/MarketProductionFitWorkbench", () => ({
  MarketProductionFitWorkbench: () => <section>제작 적합성 워크벤치</section>,
}));

const articleMockState = vi.hoisted(() => ({
  nextPublishedRecord: null as CreatorMarketplaceResourceRecord | null,
}));

vi.mock("../components/MarketResourceDetailArticle", () => ({
  MarketResourceDetailArticle: ({
    headingId,
    record,
    onRecordUpdated,
  }: {
    headingId?: string;
    record: CreatorMarketplaceResourceRecord;
    onRecordUpdated?: (updated: CreatorMarketplaceResourceRecord) => void;
  }) => (
    <article aria-labelledby={headingId} data-record-id={record.id} data-record-version={record.resourceVersion}>
      상세 본문
      <h2 id="market-trust-guarantee-heading" tabIndex={-1}>사용권</h2>
      {articleMockState.nextPublishedRecord && onRecordUpdated ? (
        <button
          type="button"
          data-testid="mock-publish-server-release"
          onClick={() => onRecordUpdated(articleMockState.nextPublishedRecord!)}
        >
          새 서버 릴리스 발행
        </button>
      ) : null}
    </article>
  ),
}));

vi.mock("../components/MarketSceneCompletionJourney", () => ({
  MarketSceneCompletionJourney: () => <section>장면 완성 여정</section>,
}));

vi.mock("../models/market-jsonld", () => ({
  marketResourceJsonLd: () => null,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

const useDetail = vi.mocked(useMarketResourceDetail);
const useResources = vi.mocked(useMarketResources);

const emptyResources = {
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
};

afterEach(() => {
  cleanup();
  commerceState.loading = false;
  commerceState.isPaidMode = false;
  articleMockState.nextPublishedRecord = null;
  localStorage.removeItem(marketCartStorageKey("guest"));
  useI18n.getState().setLang("ko");
  vi.clearAllMocks();
});

describe("MarketResourceDetailPage", () => {
  it("announces detail skeleton loading and hides its decorative placeholders", () => {
    useDetail.mockReturnValue({
      record: null,
      loading: true,
      notFound: false,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue(emptyResources);

    const { container } = render(
      <MemoryRouter initialEntries={["/market/resource/test-id"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("status").textContent).toContain("상세 정보를 불러오는 중");
    expect(container.querySelector("[aria-hidden='true'] .skeleton")).toBeTruthy();
  });

  it.each([
    ["/market/browse?q=ink&kind=brush&layout=list&token=private", "/market/browse?q=ink&kind=brush&layout=list"],
    ["/market?preset=brush-2d&rights=no-ai&other=x", "/market?preset=brush-2d&rights=no-ai"],
    ["//example.invalid/market/browse?kind=brush", "/market/browse"],
    ["/market/checkout/another", "/market/browse"],
  ])("상세에서 %s의 공개 목록 조건만 복원한다", (marketReturnTo, target) => {
    useDetail.mockReturnValue({ record: null, loading: false, notFound: true, error: null, staleSavedAt: null, reload: vi.fn() });
    useResources.mockReturnValue(emptyResources);
    render(<MemoryRouter initialEntries={[{ pathname: "/market/resource/missing", state: { marketReturnTo } }]}>
      <Routes><Route path="/market/resource/:id" element={<MarketResourceDetailPage />} /></Routes>
    </MemoryRouter>);
    expect(screen.getByRole("link", { name: /돌아가기/u }).getAttribute("href")).toBe(target);
    expect(screen.getByRole("link", { name: "다른 리소스 찾아보기" }).getAttribute("href")).toBe(target);
  });

  it("shows a dedicated not-found state for a missing resource id (F-B09-3)", () => {
    useDetail.mockReturnValue({
      record: null,
      loading: false,
      notFound: true,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue(emptyResources);

    render(
      <MemoryRouter initialEntries={["/market/resource/missing-id"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("리소스를 찾을 수 없어요")).toBeTruthy();
    expect(screen.getByRole("link", { name: "다른 리소스 찾아보기" }).getAttribute("href"))
      .toBe("/market/browse");
    expect(screen.queryByRole("button", { name: "재시도" })).toBeNull();
  });

  it("keeps the retryable error state for non-404 load failures (F-B09-3)", () => {
    useDetail.mockReturnValue({
      record: null,
      loading: false,
      notFound: false,
      error: "일시적인 오류",
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue(emptyResources);

    render(
      <MemoryRouter initialEntries={["/market/resource/some-id"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText("지금은 리소스 정보를 불러올 수 없어요")).toBeTruthy();
    expect(screen.getByRole("button", { name: "재시도" })).toBeTruthy();
    expect(screen.queryByText("리소스를 찾을 수 없어요")).toBeNull();
  });

  it("다른 섹션에서도 이용 조건을 열고 공개 가격과 이전 탐색 조건을 유지한다", () => {
    const record = {
      id: "nib", kind: "brush", name: "펜촉", catalog: { priceKrw: 2500 }, publisher: { id: "studio" },
    } as unknown as CreatorMarketplaceResourceRecord;
    useDetail.mockReturnValue({ record, loading: false, notFound: false, error: null, staleSavedAt: null, reload: vi.fn() });
    useResources.mockReturnValue(emptyResources);
    render(<MemoryRouter initialEntries={[{
      pathname: "/market/resource/nib", search: "?focus=fit", state: { marketReturnTo: "/market/browse?q=nib&layout=list" },
    }]}>
      <Routes><Route path="/market/resource/:id" element={<MarketResourceDetailPage />} /></Routes>
    </MemoryRouter>);
    expect(screen.queryByRole("article", { name: "펜촉" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "펜촉" })).toBeTruthy();
    expect(screen.getByText("2,500원")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: /이용 조건 확인/u }));
    expect(screen.getByRole("article", { name: "펜촉" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "사용권" }));
    expect(screen.getByRole("link", { name: /탐색 결과로 돌아가기/u }).getAttribute("href"))
      .toBe("/market/browse?q=nib&layout=list");
  });

  it.each(["ko", "en"] as const)("%s에서 쉬운 이용 조건 진입과 기존 원고 도구 링크를 제공한다", (locale) => {
    useI18n.getState().setLang(locale);
    const sampleRecord = {
      id: "brush-ink-pro",
      name: "프로 먹선 브러시 팩",
      description: "웹툰 선화용 고해상도 먹선 브러시",
      kind: "brush",
      publisher: { id: "pub-1", name: "스튜디오 랩" },
    } as unknown as CreatorMarketplaceResourceRecord;

    useDetail.mockReturnValue({
      record: sampleRecord,
      loading: false,
      notFound: false,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue(emptyResources);

    render(
      <MemoryRouter initialEntries={["/market/resource/brush-ink-pro"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    const navigation = within(screen.getByRole("navigation", { name: locale === "ko" ? "마켓" : "Market" }));
    const cart = locale === "ko" ? "장바구니" : "Cart";
    // 빈 장바구니는 더보기에 있고, 담긴 것이 있으면 바로 드러난다.
    expect(navigation.queryByRole("link", { name: cart })).toBeNull();
    const key = marketCartStorageKey("guest");
    localStorage.setItem(key, JSON.stringify(["11111111-1111-4111-8111-111111111111"]));
    fireEvent(window, new StorageEvent("storage", { key }));
    expect(navigation.getByRole("link", { name: `${cart} 1` }).getAttribute("href")).toBe("/market/cart");

    const actions = screen.getByTestId("market-detail-quick-actions");
    expect(within(actions).getByRole("link", { name: locale === "ko" ? /이용 조건 확인/u : /Check usage terms/iu }).getAttribute("href"))
      .toBe("/market/resource/brush-ink-pro#market-trust-guarantee-heading");
    expect(actions.textContent).not.toContain("Rights BOM");
    // 주 행동은 실제 Studio 적용 경로다.
    expect(within(actions).getByTestId("market-detail-primary-studio-cta").getAttribute("href"))
      .toContain("/studio?installMarketResource=brush-ink-pro");
    // 원고 위 시험은 보조 행동으로 그대로 유지된다.
    expect(within(actions).getByRole("link", { name: locale === "ko" ? "원고 위 시험 (Fit Lab)" : "Test in Fit Lab" }).getAttribute("href"))
      .toBe("/market/fit-lab?slug=brush-ink-pro");
    // 담기/장바구니도 접힘 밖에서 바로 접근 가능하다.
    expect(within(actions).getByRole("button", { name: locale === "ko" ? "프로 먹선 브러시 팩 장바구니 담기" : "Add 프로 먹선 브러시 팩 to cart" })).toBeTruthy();
    // 작품 재료는 더보기에 있다.
    expect(within(actions).queryByRole("link", { name: locale === "ko" ? "작품 재료" : "Project materials" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: locale === "ko" ? "더보기" : "More" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: locale === "ko" ? "작품 재료" : "Project materials" }).getAttribute("href"))
      .toBe("/studio/assets");
    // 만든 곳과 장바구니도 더보기에서 바로 간다.
    expect(screen.getByRole("menuitem", { name: "스튜디오 랩" }).getAttribute("href")).toBe("/market/creator/pub-1");
    expect(screen.getByRole("menuitem", { name: cart }).getAttribute("href")).toBe("/market/cart");
    // 쓰기 전 3단계 안내 같은 안내 줄은 두지 않는다.
    expect(screen.queryByText(locale === "ko" ? "이 리소스를 쓰기 전에 3가지만 확인하세요" : "Check these 3 things before using this resource")).toBeNull();
  });

  it("다중 항목 패키지에서 체험 항목을 바꾸면 헤더 주 Studio CTA에 installMarketEntry가 반영된다", () => {
    const multiBrushRecord = {
      id: "multi-brush-pack",
      name: "멀티 브러시 팩",
      description: "두 가지 선화 브러시",
      kind: "brush",
      resourceVersion: "1.0.0",
      minimumStudioVersion: "0.1.0",
      license: "cc0-1.0",
      tags: ["선화"],
      containsAi: false,
      provenance: { origin: "original", authoredByPublisher: true },
      compatibility: { engines: ["canvas2d"] },
      publisher: { id: "pub-1", name: "스튜디오 랩", avatar: null },
      entries: [
        {
          id: "brush/ink-fine",
          kind: "brush",
          name: "세필 잉크",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.brush+json",
            payload: {
              schemaVersion: 1,
              resourceKind: "brush",
              runtime: "studio-brush-v1",
              definition: { snapshot: { strokeWidth: 6, color: "#111111" } },
            },
            byteSize: 80,
            sha256: "a".repeat(64),
          },
        },
        {
          id: "brush/pencil-4b",
          kind: "brush",
          name: "거친 4B 연필",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.brush+json",
            payload: {
              schemaVersion: 1,
              resourceKind: "brush",
              runtime: "studio-brush-v1",
              definition: { snapshot: { strokeWidth: 14, color: "#333333" } },
            },
            byteSize: 80,
            sha256: "b".repeat(64),
          },
        },
      ],
    } as unknown as CreatorMarketplaceResourceRecord;

    useDetail.mockReturnValue({
      record: multiBrushRecord,
      loading: false,
      notFound: false,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue(emptyResources);

    render(
      <MemoryRouter initialEntries={["/market/resource/multi-brush-pack"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const ctaBefore = new URL(
      screen.getByTestId("market-detail-primary-studio-cta").getAttribute("href")!,
      "https://example.test",
    );
    expect(ctaBefore.searchParams.get("installMarketEntry")).toBe("brush/ink-fine");

    fireEvent.click(screen.getByRole("button", { name: "직접 그어보기" }));
    fireEvent.click(screen.getByRole("button", { name: "거친 4B 연필" }));

    const ctaAfter = new URL(
      screen.getByTestId("market-detail-primary-studio-cta").getAttribute("href")!,
      "https://example.test",
    );
    expect(ctaAfter.searchParams.get("installMarketEntry")).toBe("brush/pencil-4b");
  });

  it("새 서버 릴리스가 게시되면 URL·머리말·본문을 새 릴리스 ID로 즉시 전환하고 focus·returnTo를 유지한다", () => {
    const oldRelease = {
      id: "release-v100",
      name: "먹선 브러시",
      description: "v1.0.0 설명",
      kind: "brush",
      resourceVersion: "1.0.0",
      minimumStudioVersion: "0.1.0",
      license: "toonstudio-standard",
      tags: ["선화"],
      containsAi: false,
      provenance: { origin: "original", authoredByPublisher: true },
      compatibility: { engines: ["canvas2d"] },
      publisher: { id: "pub-1", name: "스튜디오 랩", avatar: null },
      entries: [],
    } as unknown as CreatorMarketplaceResourceRecord;
    const newRelease = {
      ...oldRelease,
      id: "release-v101",
      name: "먹선 브러시 개정판",
      resourceVersion: "1.0.1",
      releaseNotes: "필압 응답성 개선",
    } as CreatorMarketplaceResourceRecord;
    articleMockState.nextPublishedRecord = newRelease;

    useDetail.mockImplementation((resourceId) => ({
      record: resourceId === newRelease.id ? null : oldRelease,
      loading: resourceId === newRelease.id,
      notFound: false,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    }));
    useResources.mockReturnValue(emptyResources);

    function LocationProbe() {
      const loc = useLocation();
      return <output data-testid="location-probe">{`${loc.pathname}${loc.search}`}</output>;
    }

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/market/resource/release-v100",
            search: "?focus=detail",
            state: { marketReturnTo: "/market/browse?kind=brush" },
          },
        ]}
      >
        <LocationProbe />
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "먹선 브러시" })).toBeTruthy();
    expect(screen.getByTestId("location-probe").textContent).toBe("/market/resource/release-v100?focus=detail");

    fireEvent.click(screen.getByTestId("mock-publish-server-release"));

    expect(screen.getByTestId("location-probe").textContent).toBe("/market/resource/release-v101?focus=detail");
    expect(screen.getByRole("heading", { level: 1, name: "먹선 브러시 개정판" })).toBeTruthy();
    expect(screen.getByTestId("market-detail-primary-studio-cta").getAttribute("href"))
      .toContain("/studio?installMarketResource=release-v101");
    expect(screen.getByRole("article", { name: "먹선 브러시 개정판" }).getAttribute("data-record-id"))
      .toBe("release-v101");
    expect(screen.getByRole("article", { name: "먹선 브러시 개정판" }).getAttribute("data-record-version"))
      .toBe("1.0.1");
    expect(screen.getByRole("link", { name: /탐색 결과로 돌아가기/u }).getAttribute("href"))
      .toBe("/market/browse?kind=brush");
    expect(useDetail).toHaveBeenLastCalledWith("release-v101");
  });

  it("가격 확인 중(pending) 미보유 소재에서는 헤더 주 Studio CTA가 비활성 가격 확인 중 버튼으로 잠긴다", () => {
    commerceState.loading = true;
    const sampleRecord = {
      id: "pending-brush-pack",
      name: "가격 확인 중 브러시",
      description: "로딩 중 테스트",
      kind: "brush",
      resourceVersion: "1.0.0",
      publisher: { id: "pub-1", name: "스튜디오 랩", avatar: null },
      entries: [],
    } as unknown as CreatorMarketplaceResourceRecord;
    useDetail.mockReturnValue({
      record: sampleRecord,
      loading: false,
      notFound: false,
      error: null,
      staleSavedAt: null,
      reload: vi.fn(),
    });
    useResources.mockReturnValue(emptyResources);

    render(
      <MemoryRouter initialEntries={["/market/resource/pending-brush-pack"]}>
        <Routes>
          <Route path="/market/resource/:id" element={<MarketResourceDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const cta = screen.getByTestId("market-detail-primary-studio-cta") as HTMLButtonElement;
    expect(cta.tagName).toBe("BUTTON");
    expect(cta.disabled).toBe(true);
    expect(cta.textContent).toContain("가격 확인 중…");
  });
});
