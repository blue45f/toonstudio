// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { SitemapPage, SitemapSectionPage } from "./SitemapPage";

import { SITE_NAVIGATION_GROUPS } from "@/shared/components/site-navigation";
import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";
import { useI18n } from "@/shared/lib/i18n-core";
import { resolveSiteRouteMetadata } from "@/shared/lib/site-route-metadata";
import { useUi } from "@/shared/lib/ui-store";

function DirectoryLocation() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname}{search}{hash}</output>;
}

function renderMenu(path = "/sitemap") {
  return render(<MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/sitemap" element={<SitemapPage />} />
      <Route path="/sitemap/all" element={<DirectoryLocation />} />
      <Route path="/sitemap/:section" element={<SitemapSectionPage />} />
    </Routes>
  </MemoryRouter>);
}

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
  useUi.getState().closeCommandPalette();
});

describe("모바일 목적별 메뉴", () => {
  it.each(["/sitemap/all", ...SITE_NAVIGATION_GROUPS.map((group) => `/sitemap/${group.id}`)])(
    "%s는 공개 문서 셸과 기존 접근 조건을 유지한다", (path) => {
      expect(isPublicCreativeRoute(path)).toBe(true);
      expect(resolveSiteRouteMetadata(path)).toMatchObject({
        product: "docs", purpose: "trust", access: "public", device: "responsive", projectContext: "none",
      });
    },
  );

  it("첫 화면은 시작 행동·초성/동의어 검색·목적별 기능 목록·목적별 그림 메뉴를 함께 제공한다", () => {
    renderMenu();
    expect(screen.getByRole("heading", { level: 1, name: "무엇을 할까요?" })).toBeTruthy();
    // 시작하기는 사이트 머리에 늘 있다. 이 쪽에서는 더보기 맨 위에 한 번만 둔다.
    expect(within(screen.getByRole("banner")).queryAllByRole("link")).toHaveLength(0);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => item.getAttribute("href")).filter(Boolean)).toEqual(["/create", "/studio"]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const sections = screen.getByRole("navigation", { name: "목적별 메뉴" });
    expect(within(sections).getAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual(SITE_NAVIGATION_GROUPS.map((group) => `/sitemap/${group.id}`));
    expect(document.querySelector('a[href="/studio/bg3d"]')).not.toBeNull();
    expect(document.querySelector('a[href="/production"]')).not.toBeNull();
    expect(screen.getByRole("link", { name: "전체 기능 목록 보기" }).getAttribute("href")).toBe("/sitemap/all");

    // 목적 고르기는 그림이 맡고, 고르는 칸은 찾기 시작한 뒤에 나온다.
    expect(screen.queryByRole("combobox", { name: "목적으로 거르기" })).toBeNull();
    expect(document.querySelectorAll('[data-testid="sitemap-zero-click-directory"] details')).toHaveLength(1);

    const inlineSearch = screen.getByTestId("sitemap-inline-search");
    fireEvent.change(inlineSearch, { target: { value: "ㅁㅍㅅ" } });
    const directory = within(screen.getByTestId("sitemap-zero-click-directory"));
    expect(directory.getByRole("link", { name: "말풍선 넣기" }).getAttribute("href")).toBe("/studio/canvas?startTool=draw&openTool=bubble");
    expect(directory.getByRole("link", { name: "웹툰 만들기" }).getAttribute("href")).toBe("/studio/comic");
    expect(directory.queryByRole("link", { name: "브러시 만들기" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "목적별 메뉴" })).toBeNull();
    fireEvent.change(inlineSearch, { target: { value: "ㅂㄹㅅ" } });
    expect(directory.getByRole("link", { name: "브러시 만들기" }).getAttribute("href")).toBe("/studio/assets/brushes/new");
    fireEvent.keyDown(inlineSearch, { key: "Escape", isComposing: true });
    expect(inlineSearch).toHaveProperty("value", "ㅂㄹㅅ");
    fireEvent.keyDown(inlineSearch, { key: "Escape" });
    expect((inlineSearch as HTMLInputElement).value).toBe("");
  });

  it("목적을 고르면 해당 목적지만 보여주고 전체 메뉴로 돌아올 수 있다", () => {
    renderMenu();
    const sections = screen.getByRole("navigation", { name: "목적별 메뉴" });
    fireEvent.click(within(sections).getByRole("link", { name: /원고 제작/u }));
    expect(screen.getByRole("heading", { level: 1, name: "원고 제작" })).toBeTruthy();
    const destinations = screen.getByRole("navigation", { name: "원고 제작" });
    expect(within(destinations).getAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual(SITE_NAVIGATION_GROUPS.find((group) => group.id === "create")?.items.map((item) => item.href));
    expect(document.querySelector('a[href="/ranking"]')).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "전체 메뉴" }));
    expect(screen.getByRole("navigation", { name: "목적별 메뉴" })).toBeTruthy();
  });

  it.each(SITE_NAVIGATION_GROUPS.map((group) => [group.id, group.label.ko, group.items.map((item) => item.href)] as const))(
    "%s 딥링크는 정본 목적지를 빠짐없이 표시한다", (id, title, hrefs) => {
      renderMenu(`/sitemap/${id}`);
      expect(within(screen.getByRole("navigation", { name: title })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(hrefs);
    },
  );

  it("전부 보기를 고른 뒤에는 추가로 펼치지 않아도 원고 도구가 보인다", () => {
    renderMenu("/sitemap/create");
    const brush = document.querySelector('a[href="/studio/brushes"]');
    const tools = brush?.closest("details");
    expect(tools?.open).toBe(true);
    fireEvent.click(tools!.querySelector("summary")!);
    expect(tools?.open).toBe(false);
  });

  it("구 섹션 별칭 /sitemap/rest와 /sitemap/personal도 404 없이 하위 호환으로 연다", () => {
    const restView = renderMenu("/sitemap/rest");
    expect(screen.getByRole("heading", { level: 1, name: "커뮤니티 · 쉬어가기" })).toBeTruthy();
    expect(document.querySelector('a[href="/fortune"]')).not.toBeNull();
    restView.unmount();

    renderMenu("/sitemap/personal");
    expect(screen.getByRole("heading", { level: 1, name: "내 공간" })).toBeTruthy();
    expect(document.querySelector('a[href="/home"]')).not.toBeNull();
    expect(document.querySelector('a[href="/library"]')).not.toBeNull();
    expect(document.querySelector('a[href="/my"]')).not.toBeNull();
    expect(document.querySelector('a[href="/studio/support"]')).not.toBeNull();
  });

  it("알 수 없는 목적은 오류 안내와 복귀 링크를 제공한다", () => {
    renderMenu("/sitemap/missing");
    expect(screen.getByRole("heading", { name: "메뉴를 찾을 수 없어요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "전체 메뉴" }).getAttribute("href")).toBe("/sitemap");
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("라우터와 같은 대소문자 규칙으로 목적별 메뉴를 연다", () => {
    renderMenu("/SITEMAP/CREATE/");
    expect(screen.getByRole("heading", { level: 1, name: "원고 제작" })).toBeTruthy();
  });

  it.each([
    ["/sitemap?menu=brush&tier=core#sitemap-directory", "/sitemap/all?menu=brush&tier=core#sitemap-directory"],
    ["/sitemap#sitemap-core-title", "/sitemap/all#sitemap-core-title"],
  ])("기존 주소 %s의 검색·필터·앵커를 보존한다", (path, target) => {
    renderMenu(path);
    expect(screen.getByRole("status").textContent).toBe(target);
  });

  it("주소의 검색어·목적에 따라 결과를 갱신하고 초기화하면 각 도착지를 한 번만 보여 준다", () => {
    renderMenu("/sitemap?q=말풍선&group=publish");
    const directory = within(screen.getByTestId("sitemap-zero-click-directory"));
    expect(directory.queryByRole("link", { name: "웹툰 만들기" })).toBeNull();
    const filter = screen.getByRole("combobox", { name: "목적으로 거르기" });
    expect(filter).toHaveProperty("value", "publish");
    fireEvent.change(filter, { target: { value: "create" } });
    expect(directory.getByRole("link", { name: "웹툰 만들기" }).getAttribute("href")).toBe("/studio/comic");
    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    // 한 번 쓴 거르기 칸은 '전체'로 돌아간 채 남아 초점을 받는다.
    expect(filter).toHaveProperty("value", "all");
    expect(document.activeElement).toBe(filter);
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/studio/story-tools");
    expect(hrefs).not.toContain("/studio/export");
    expect(hrefs).toHaveLength(new Set(hrefs).size);
  });

  it("작품·명령 검색은 기존 통합 검색을 연다", () => {
    renderMenu();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "작품·명령 검색" }));
    expect(useUi.getState().commandPaletteOpen).toBe(true);
  });

  it("영문에서도 같은 목적 경로와 시작 행동을 제공한다", () => {
    useI18n.getState().setLang("en");
    renderMenu("/sitemap/publish");
    expect(screen.getByRole("heading", { level: 1, name: "Publish & Team" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "All menus" }).getAttribute("href")).toBe("/sitemap");
  });
});
