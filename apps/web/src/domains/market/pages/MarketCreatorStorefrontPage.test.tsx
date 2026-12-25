// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link as RouterLink, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCreatorStorefrontPage } from "./MarketCreatorStorefrontPage";

import { persistSession } from "@/domains/auth/public/session/auth-session-state";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

const OFFICIAL_ID = ["00000000", "0000", "4000", "8000", "000000000001"].join("-");
const VERIFIED_CC0_ID = ["00000000", "0000", "4000", "8000", "0000000000c0"].join("-");

const resourceMocks = vi.hoisted(() => ({
  useMarketResources: vi.fn(),
  toggleFollow: vi.fn(),
}));

vi.mock("@/platform/creator-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/creator-client")>()),
  toggleFollow: resourceMocks.toggleFollow,
}));

vi.mock("../hooks/use-market-resources", () => ({
  useMarketResources: resourceMocks.useMarketResources,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

beforeEach(() => {
  persistSession(null);
  localStorage.clear();
  vi.clearAllMocks();
  resourceMocks.toggleFollow.mockResolvedValue({ following: true, followers: 12 });
  resourceMocks.useMarketResources.mockReturnValue({
    items: CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
      (record) => record.publisher.id === OFFICIAL_ID,
    ).slice(0, 3),
    loading: false,
    loadingMore: false,
    error: null,
    loadMoreError: null,
    hasMore: false,
    stale: false,
    staleSavedAt: null,
    loadMore: vi.fn(),
    reload: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  persistSession(null);
  localStorage.clear();
});

describe("MarketCreatorStorefrontPage", () => {
  it("배급자 카탈로그를 서버 필터와 연동하고 팔로우 토글을 지원한다", () => {
    render(
      <MemoryRouter initialEntries={[`/market/creator/${OFFICIAL_ID}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "ToonStudio 공식" })).toBeTruthy();
    expect(screen.getByText("공식 스타터 배급자")).toBeTruthy();

    const followButton = screen.getByRole("button", { name: "배급자 팔로우" });
    expect(followButton.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(followButton);
    expect(screen.getByRole("button", { name: "팔로잉 중" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(screen.getByRole("button", { name: "고르기: 전체" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "AI 미포함만" }));
    expect(resourceMocks.useMarketResources).toHaveBeenLastCalledWith(
      expect.objectContaining({
        publisher: OFFICIAL_ID,
        containsAi: false,
      }),
    );
    // 걸러진 상태는 접히지 않고 이름표에 드러난다.
    expect(screen.getByRole("button", { name: "고르기: 전체 · AI 없음" })).toBeTruthy();
  });

  it("잘못된 UUID 형식이면 요청을 보내지 않고 안내 화면을 표시한다", () => {
    render(
      <MemoryRouter initialEntries={["/market/creator/not-a-valid-uuid"]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "올바르지 않은 배급자 주소예요" })).toBeTruthy();
    expect(resourceMocks.useMarketResources).toHaveBeenCalledWith(null);
  });

  it("필터 결과가 비어 있어도 공식 스타터와 검수 CC0 배급자 정보를 복원하고 hex 아바타를 img로 렌더하지 않는다", () => {
    resourceMocks.useMarketResources.mockReturnValue({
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
    });

    const { container } = render(
      <MemoryRouter initialEntries={[`/market/creator/${OFFICIAL_ID}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "ToonStudio 공식" })).toBeTruthy();
    expect(screen.getByText("공식 스타터 배급자")).toBeTruthy();
    expect(container.querySelector("header img")).toBeNull();
    expect(container.querySelector("header .market-store__face")?.textContent).toBe("TO");

    cleanup();

    const cc0 = render(
      <MemoryRouter initialEntries={[`/market/creator/${VERIFIED_CC0_ID}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "ToonStudio 검수 CC0" })).toBeTruthy();
    expect(screen.getByText("공식 스타터 배급자")).toBeTruthy();
    expect(cc0.container.querySelector("header img")).toBeNull();
    expect(cc0.container.querySelector("header .market-store__face")?.textContent).toBe("TO");
  });

  it("유효한 http/https/상대 경로 아바타만 img로 표시하고 hex 또는 비-URL 문자열은 이니셜 배지로 폴백한다", () => {
    const starter = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    resourceMocks.useMarketResources.mockReturnValue({
      items: [{ ...starter, publisher: { id: VERIFIED_CC0_ID, name: "ToonStudio 검수 CC0", avatar: "#3b82f6" } }],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });
    const hexRender = render(
      <MemoryRouter initialEntries={[`/market/creator/${VERIFIED_CC0_ID}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(hexRender.container.querySelector("header img")).toBeNull();

    cleanup();

    const customId = ["11111111", "2222", "4333", "8444", "555555555555"].join("-");
    resourceMocks.useMarketResources.mockReturnValue({
      items: [{ ...starter, publisher: { id: customId, name: "아틀리에 작가", avatar: "https://cdn.example/avatar.webp" } }],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });
    const urlRender = render(
      <MemoryRouter initialEntries={[`/market/creator/${customId}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const img = urlRender.container.querySelector("header img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://cdn.example/avatar.webp");
  });

  it("sort=name을 서버 nameAsc 정렬로 전달하고 loadMoreError 시 min-h-11 재시도 버튼을 표시하며 URL q 변경 시 검색 입력값을 동기화한다", () => {
    const loadMore = vi.fn();
    resourceMocks.useMarketResources.mockReturnValue({
      items: CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
        (record) => record.publisher.id === OFFICIAL_ID,
      ).slice(0, 2),
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: "추가 리소스를 불러오지 못했어요.",
      hasMore: true,
      stale: false,
      staleSavedAt: null,
      loadMore,
      reload: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={[`/market/creator/${OFFICIAL_ID}?sort=name&q=%EC%9E%89%ED%81%AC`]}>
        <RouterLink to={`/market/creator/${OFFICIAL_ID}?sort=name&q=%ED%8C%94%EB%A0%88%ED%8A%B8`}>
          다른 검색어로 이동
        </RouterLink>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(resourceMocks.useMarketResources).toHaveBeenLastCalledWith(
      expect.objectContaining({
        publisher: OFFICIAL_ID,
        sort: "nameAsc",
        search: "잉크",
      }),
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("추가 리소스를 불러오지 못했어요.");
    const retryButton = screen.getByRole("button", { name: "다시 불러오기" });
    expect(retryButton.className).toContain("min-h-11");
    fireEvent.click(retryButton);
    expect(loadMore).toHaveBeenCalledTimes(1);

    const searchInput = screen.getByRole("searchbox", { name: "배급자 스토어 내 검색" }) as HTMLInputElement;
    expect(searchInput.value).toBe("잉크");
    fireEvent.click(screen.getByRole("link", { name: "다른 검색어로 이동" }));
    expect(searchInput.value).toBe("팔레트");
    fireEvent.click(screen.getByRole("button", { name: "스토어 검색어 지우기" }));
    expect(searchInput.value).toBe("");
  });

  it("official과 cc0 별칭 경로를 공식·CC0 배급자 UUID로 해석한다", () => {
    render(
      <MemoryRouter initialEntries={["/market/creator/official"]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(resourceMocks.useMarketResources).toHaveBeenLastCalledWith(
      expect.objectContaining({ publisher: OFFICIAL_ID }),
    );
    expect(screen.getByRole("heading", { name: "ToonStudio 공식" })).toBeTruthy();

    cleanup();

    resourceMocks.useMarketResources.mockReturnValue({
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
    });
    render(
      <MemoryRouter initialEntries={["/market/creator/cc0"]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(resourceMocks.useMarketResources).toHaveBeenLastCalledWith(
      expect.objectContaining({ publisher: VERIFIED_CC0_ID }),
    );
    expect(screen.getByRole("heading", { name: "ToonStudio 검수 CC0" })).toBeTruthy();
  });

  it("비공식 배급자 스토어에 작가 프로필·문의하기 링크를 제공하고, 로그인 팔로우 실패 시 롤백과 오류 배너를 표시한다", async () => {
    const creatorId = "11111111-2222-4333-8444-555555555555";
    const starter = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    resourceMocks.useMarketResources.mockReturnValue({
      items: [{ ...starter, publisher: { id: creatorId, name: "아틀리에 작가", avatar: null } }],
      loading: false,
      loadingMore: false,
      error: null,
      loadMoreError: null,
      hasMore: false,
      stale: false,
      staleSavedAt: null,
      loadMore: vi.fn(),
      reload: vi.fn(),
    });
    persistSession({
      user: { id: "viewer-account-1", name: "독자", email: "v@example.com", image: null, role: "user" },
      token: null,
    });
    resourceMocks.toggleFollow.mockRejectedValueOnce(new Error("서버 팔로우 실패"));

    render(
      <MemoryRouter initialEntries={[`/market/creator/${creatorId}`]}>
        <Routes>
          <Route path="/market/creator/:publisherId" element={<MarketCreatorStorefrontPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "작가 프로필" }).getAttribute("href")).toBe(`/u/${creatorId}`);
    const inquiryHref = screen.getByRole("link", { name: "문의하기" }).getAttribute("href") ?? "";
    expect(inquiryHref).toContain("/messages/new?");
    expect(inquiryHref).toContain(`to=${creatorId}`);

    const followButton = screen.getByRole("button", { name: "배급자 팔로우" });
    fireEvent.click(followButton);
    await waitFor(() => expect(resourceMocks.toggleFollow).toHaveBeenCalledWith(creatorId));
    expect((await screen.findByTestId("market-storefront-follow-error")).textContent).toContain("서버 팔로우 실패");
    expect(screen.getByRole("button", { name: "배급자 팔로우" }).getAttribute("aria-pressed")).toBe("false");
  });
});
