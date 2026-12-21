// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { SiteMenuDestinations } from "./SiteMenuDestinations";
import { CREATOR_JOURNEY_STAGES, CORE_SURFACE_QUICK_LINKS } from "./workspace/page-role-journey-map";
import { resolveNavigationGroupsFor } from "./site-navigation";
import { EXTRA_SITE_MENU_DESTINATIONS, searchSiteMenu } from "./site-menu-search";

afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

function CurrentPath() {
  const { pathname, search } = useLocation();
  return <output data-testid="current-path">{pathname}{search}</output>;
}

describe("목적별 메뉴 검색", () => {
  it("한영 이름·설명·주소를 같은 정본에서 검색하고 공백과 대소문자를 정규화한다", () => {
    expect(searchSiteMenu("  ")).toEqual([]);
    expect(searchSiteMenu("/STUDIO/BG3D").some((item) => item.href === "/studio/bg3d")).toBe(true);
    expect(searchSiteMenu("리서치").some((item) => item.href === "/research")).toBe(true);
    expect(searchSiteMenu("research").some((item) => item.href === "/research")).toBe(true);
    expect(searchSiteMenu("전혀없는메뉴")).toEqual([]);
  });

  it("정확한 경로와 작업 이름을 관련 설명이나 기술 문서보다 먼저 찾는다", () => {
    expect(searchSiteMenu("/STUDIO/BG3D")[0]?.href).toBe("/studio/bg3d");
    expect(searchSiteMenu("3D 캐릭터 작업실")[0]?.href).toBe("/studio/assets/characters/new");
    const broad = searchSiteMenu("3D").map(({ href }) => href);
    expect(broad.indexOf("/studio/bg3d")).toBeLessThan(broad.indexOf("/about/technology/3d-benchmarks"));
    expect(broad.indexOf("/studio/bg3d")).toBeGreaterThanOrEqual(0);
    expect(broad).toContain("/about/technology/3d-benchmarks");
    const ai = searchSiteMenu("AI").map(({ href }) => href);
    expect(ai).toContain("/studio/ai-lab");
    expect(ai).not.toContain("/now");
  });

  it.each([
    ["콘티 쓰기", "/studio/story-tools"], ["말풍선", "/studio/comic"],
    ["ㅁ ㅍ ㅅ", "/studio/comic"], ["ㅂㄹㅅ", "/studio/assets/brushes/new"],
    ["원고 가져오기", "/studio/import"], ["speech bubble", "/studio/comic"],
    ["연재 관리", "/production"], ["회차 마감", "/production"], ["마감", "/production"],
    ["팀 검수", "/production"], ["작품 운영", "/production"], ["deadline", "/production"],
    ["게시 정보 파일", "/publish"], ["독자 반응", "/studio/growth"], ["연재 캘린더", "/calendar"],
    ["내보내기", "/studio/publish"], ["Ｅｘｐｏｒｔ", "/studio/publish"],
    ["/studio?view=archived", "/studio?view=archived"],
  ])("%s 검색은 작업을 수행할 수 있는 %s로 곧바로 이어진다", (query, destination) => {
    const hrefs = searchSiteMenu(query).map((item) => item.href);
    expect(hrefs[0]).toBe(destination);
    expect(hrefs).not.toContain("/studio/export");
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it.each([
    { from: "/", native: true },
    { from: "/studio", native: false },
  ])("$from에서 한글 조합 중에는 이동하지 않고 다음 Enter로 콘티 도구를 한 번 연다", ({ from, native }) => {
    const activations: { href: string | null; native: boolean }[] = [];
    render(<MemoryRouter initialEntries={[from]}>
      {/* 공유 Link는 공개 화면과 Studio 사이를 새 문서로 연다. 실제 링크 처리 뒤 jsdom의 문서 이동만 중지한다. */}
      <div role="presentation" onClick={(event) => {
        const link = event.target instanceof Element ? event.target.closest("a") : null;
        if (!link) return;
        activations.push({ href: link.getAttribute("href"), native: !event.defaultPrevented });
        event.preventDefault();
      }}>
        <SiteMenuDestinations locale="ko" currentGroupId={null} isActive={() => false} menuId="keyboard">
          <a href="/settings">환경 설정</a>
        </SiteMenuDestinations>
      </div>
      <CurrentPath />
    </MemoryRouter>);
    const input = screen.getByRole("searchbox");
    expect(screen.getByRole("link", { name: "환경 설정" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "콘티 쓰기" }));
    expect(input).toHaveProperty("value", "콘티 쓰기");
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("link", { name: "환경 설정" })).toBeNull();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const first = screen.getAllByRole("link")[0];
    if (!first) throw new Error("콘티 검색 결과가 없습니다.");
    expect(first.getAttribute("href")).toBe("/studio/story-tools");
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "ArrowUp" });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(activations).toEqual([]);
    expect(screen.getByTestId("current-path").textContent).toBe(from);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(activations).toEqual([{ href: "/studio/story-tools", native }]);
    expect(screen.getByTestId("current-path").textContent).toBe(native ? from : "/studio/story-tools");
  });

  it("같은 주소의 보관함과 휴지통 중 실제로 보고 있는 한 곳만 현재로 읽는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/studio?view=trash"]}>
      <SiteMenuDestinations locale="ko" currentGroupId="create" isActive={(href) => href === "/studio"} menuId="views" />
    </MemoryRouter>);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "/studio?view" } });
    const current = container.querySelectorAll('a[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/studio?view=trash");
  });

  it("결과가 많으면 처음 다섯 개를 보여주고 나머지는 초점을 유지하는 버튼으로 펼친다", () => {
    render(<MemoryRouter initialEntries={["/studio/bg3d"]}><SiteMenuDestinations locale="ko" currentGroupId="create" isActive={(href) => href === "/studio/bg3d"} menuId="ranked-menu" /></MemoryRouter>);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "3D" } });
    expect(screen.getByRole("link", { name: /배경 · 3D/u }).getAttribute("aria-current")).toBe("page");
    fireEvent.change(input, { target: { value: "AI" } });
    const toggle = screen.getByRole("button", { name: /추가 결과 보기/u });
    const extraId = toggle.getAttribute("aria-controls");
    const extra = document.getElementById(extraId ?? "");
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(extra?.hidden).toBe(true);
    toggle.focus();
    fireEvent.click(toggle);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(extra?.hidden).toBe(false);
    expect(screen.getAllByRole("link")).toHaveLength(searchSiteMenu("AI").length);
    fireEvent.click(toggle);
    expect(document.activeElement).toBe(toggle);
    expect(extra?.hidden).toBe(true);
    fireEvent.click(toggle);
    fireEvent.change(input, { target: { value: "3D" } });
    fireEvent.change(input, { target: { value: "AI" } });
    expect(screen.getByRole("button", { name: /추가 결과 보기/u }).getAttribute("aria-expanded")).toBe("false");
  });

  it.each(["ko", "en"] as const)("%s에서도 검색을 지우거나 빈 결과에서 목적 목록으로 돌아온다", (locale) => {
    useI18n.getState().setLang(locale);
    render(<MemoryRouter><SiteMenuDestinations locale={locale} currentGroupId={null} isActive={() => false} menuId="test-menu" /></MemoryRouter>);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "research" } });
    expect(screen.getByRole("status").textContent).toMatch(/[1-9]/u);
    expect(screen.getByRole("link", { name: locale === "ko" ? "리서치 데스크" : "Research desk" }).getAttribute("href")).toBe("/research");
    expect(document.querySelector(".site-menu-tasks")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: locale === "ko" ? "메뉴 검색 지우기" : "Clear menu search" }));
    expect(document.activeElement).toBe(input);
    expect(document.querySelectorAll(".site-menu-task")).toHaveLength(6);
    expect(document.querySelectorAll(".site-menu-task__sublink").length).toBeGreaterThan(20);
    fireEvent.change(input, { target: { value: "전혀없는메뉴" } });
    expect(screen.getByRole("status").textContent).toContain("0");
    fireEvent.click(screen.getByRole("button", { name: locale === "ko" ? "목적별 메뉴 보기" : "Browse tasks" }));
    expect(input).toHaveProperty("value", "");
    expect(document.querySelectorAll(".site-menu-task")).toHaveLength(6);
  });
  it.each(["/", "/community", "/research", "/about/studio", "/market", "/help"])("%s 전체 메뉴는 각 목적지를 한 번만 표시하고 모든 기능으로 연결한다", (pathname) => {
    const { container } = render(<MemoryRouter initialEntries={[pathname]}><SiteMenuDestinations locale="ko" currentGroupId={null} isActive={(href) => href === pathname} menuId="unique-menu" /></MemoryRouter>);
    const hrefs = Array.from(container.querySelectorAll("a[href]"), (link) => link.getAttribute("href"));
    expect(hrefs.filter((href) => href === "/studio")).toHaveLength(1);
    expect(hrefs.filter((href) => href === "/create")).toHaveLength(1);
    expect(hrefs).toHaveLength(new Set(hrefs).size);
    const expected = new Set(["/create", ...CREATOR_JOURNEY_STAGES.map((stage) => stage.primaryHref), ...CORE_SURFACE_QUICK_LINKS.map((item) => item.href), ...resolveNavigationGroupsFor().flatMap((group) => [`/sitemap/${group.id}`, ...group.items.map((item) => item.href)])]);
    for (const href of expected) expect(hrefs).toContain(href);
    expect(container.querySelectorAll(".site-menu-group")).toHaveLength(6);
    expect(container.querySelector(".site-menu-journey")).toBeNull();
  });

  it("홈에서는 두 시작 행동과 내 공간 유틸리티 바가 보이고 6대 목적을 하나씩 펼쳐 모든 링크에 도달한다", () => {
    const { container } = render(<MemoryRouter><SiteMenuDestinations locale="ko" currentGroupId={null} isActive={() => false} menuId="compact-menu" /></MemoryRouter>);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/create", "/studio", "/home", "/library", "/my", "/notifications", "/settings", "/help", "/studio/support",
    ]);
    expect(container.querySelectorAll("details[open]")).toHaveLength(0);
    const stage3d = container.querySelector<HTMLDetailsElement>('[data-menu-group="stage3d"]');
    const discover = container.querySelector<HTMLDetailsElement>('[data-menu-group="discover"]');
    const stage3dSummary = stage3d?.querySelector("summary");
    const discoverSummary = discover?.querySelector("summary");
    if (!stage3d || !discover || !stage3dSummary || !discoverSummary) throw new Error("목적 메뉴가 필요합니다.");
    fireEvent.click(stage3dSummary);
    expect(stage3d.open).toBe(true);
    expect(stage3dSummary.getAttribute("aria-expanded")).toBe("true");
    expect(within(stage3d).getByRole("link", { name: "배경 · 3D" }).getAttribute("href")).toBe("/studio/bg3d");
    fireEvent.click(discoverSummary);
    expect(discover.open).toBe(true);
    expect(stage3d.open).toBe(false);
    expect(stage3dSummary.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link", { name: "배경 · 3D" })).toBeNull();
    expect(within(discover).getByRole("link", { name: "작품 찾기" }).getAttribute("href")).toBe("/discover");
    fireEvent.click(discoverSummary);
    expect(container.querySelectorAll("details[open]")).toHaveLength(0);
  });

  it("작업 중 연 메뉴는 현재 목적만 펼치고 검색을 지운 뒤에도 사용자가 펼친 목적을 유지한다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/market"]}><SiteMenuDestinations locale="ko" currentGroupId="grow" isActive={(href) => href === "/market"} menuId="context-menu" /></MemoryRouter>);
    expect(container.querySelectorAll("details[open]")).toHaveLength(1);
    expect(container.querySelector("details[open]")?.getAttribute("data-menu-group")).toBe("grow");
    const active = screen.getByRole("link", { name: "소재 마켓" });
    expect(active.getAttribute("aria-current")).toBe("page");
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "랭킹" } });
    expect(screen.getByRole("link", { name: "랭킹" }).getAttribute("href")).toBe("/ranking");
    fireEvent.click(screen.getByRole("button", { name: "메뉴 검색 지우기" }));
    expect(container.querySelector("details[open]")?.getAttribute("data-menu-group")).toBe("grow");
    expect(document.activeElement).toBe(input);
  });

  it("기존 통합 소재·고객센터·창작자 지원 바로가기도 펼친 메뉴와 검색에 보존한다", () => {
    const { container } = render(<MemoryRouter><SiteMenuDestinations locale="ko" currentGroupId={null} isActive={() => false} menuId="extras-menu" /></MemoryRouter>);
    for (const item of EXTRA_SITE_MENU_DESTINATIONS) {
      expect(container.querySelector(`a[href="${item.href}"]`)).not.toBeNull();
      expect(searchSiteMenu(item.href).some((result) => result.href === item.href)).toBe(true);
    }
  });

  it("작품 찾기·배움 목적 묶음에 아틀리에 내비 아이콘을 연결하고 로드 실패 시 SVG로 폴백한다", () => {
    const { container } = render(
      <MemoryRouter>
        <SiteMenuDestinations locale="ko" currentGroupId={null} isActive={() => false} menuId="atelier-icons-menu" />
      </MemoryRouter>,
    );
    expect(container.querySelectorAll(".site-purpose-graphic[data-spectrum-domain]")).toHaveLength(6);

    const discoverImg = container.querySelector<HTMLImageElement>(
      '[data-menu-group="discover"] .site-purpose-graphic img',
    );
    const growImg = container.querySelector<HTMLImageElement>(
      '[data-menu-group="grow"] .site-purpose-graphic img',
    );
    expect(discoverImg?.getAttribute("src")).toBe("/brand/atelier-scenes/icon-nav-discover-cuts.webp");
    expect(growImg?.getAttribute("src")).toBe("/brand/atelier-scenes/icon-nav-learn-collab.webp");
    for (const img of [discoverImg, growImg]) {
      expect(img?.getAttribute("alt")).toBe("");
      expect(img?.getAttribute("aria-hidden")).toBe("true");
      expect(img?.getAttribute("loading")).toBe("lazy");
    }

    if (discoverImg) fireEvent.error(discoverImg);
    expect(container.querySelector('[data-menu-group="discover"] .site-purpose-graphic img')).toBeNull();
    expect(container.querySelector('[data-menu-group="discover"] .site-purpose-graphic svg')).not.toBeNull();
  });

});
