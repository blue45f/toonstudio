// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceNavigation } from "./WorkspaceNavigation";

import { useI18n } from "@/shared/lib/i18n";

beforeEach(() => {
  useI18n.getState().setLang("ko");
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 1280px)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** 폰 폭(767px 이하)만 참으로 답하는 matchMedia. */
function stubPhoneViewport() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 767px)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function renderAt(pathname: string) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <WorkspaceNavigation />
    </MemoryRouter>,
  );
}

describe("WorkspaceNavigation 좌측 메뉴", () => {
  it("넓은 화면 레일은 다섯 칸뿐이고 제작 바로가기 묶음·여정 블록·베타 줄을 그리지 않는다", () => {
    const view = renderAt("/home");
    expect(view.container.querySelector("details")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "제작 바로가기" })).toBeNull();
    expect(view.container.querySelector('[data-workspace-journey-hub="true"]')).toBeNull();
    expect(view.container.querySelector("[data-site-beta-entry]")).toBeNull();
  });

  it("다섯 칸은 폰 탭·화면 제목과 같은 이름(작업 홈·내 작업·연재 관리·작품 찾기·커뮤니티)이고 음성 이름은 보이는 이름을 담는다", () => {
    renderAt("/home");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["작업 홈", "/home"],
      ["내 작업", "/studio"],
      ["연재 관리", "/production"],
      ["작품 찾기", "/discover"],
      ["커뮤니티", "/community"],
    ]);
    for (const link of links) {
      const visible = link.textContent?.trim() ?? "";
      expect(link.getAttribute("aria-label") ?? "").toContain(visible);
    }
  });

  it("레일 칸은 프로젝트 맥락(?project=)을 홈·내 작업 쪽으로 넘긴다", () => {
    renderAt("/studio/p/project%201/space?panel=details");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "작업 홈" }).getAttribute("href")).toBe("/home?project=project+1");
  });

  it("레일과 모바일 탭은 3대 창작 여정 그룹(draw·series-team·assets-learn) 속성을 붙인다", () => {
    const desktop = renderAt("/production");
    expect(desktop.container.querySelector(".workspace-nav-rail")?.getAttribute("data-journey-group")).toBe("series-team");
    const desktopLinks = within(screen.getByRole("navigation", { name: "주 메뉴" })).getAllByRole("link");
    expect(desktopLinks.map((el) => el.getAttribute("data-journey-group"))).toEqual([
      "draw", "draw", "series-team", "assets-learn", "series-team",
    ]);
    desktop.unmount();

    stubPhoneViewport();
    renderAt("/studio");
    const phoneLinks = within(screen.getByRole("navigation", { name: "주 메뉴" })).getAllByRole("link");
    expect(phoneLinks.map((el) => el.getAttribute("data-journey-group"))).toEqual([
      "draw", "draw", "draw", "series-team", null,
    ]);
  });

  it("레일 다섯 칸 전원에 래스터 이미지 대신 단일 규격 선 아이콘(svg)을 렌더링한다", () => {
    const view = renderAt("/home");
    expect(view.container.querySelectorAll("img")).toHaveLength(0);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    for (const link of within(nav).getAllByRole("link")) {
      const icons = link.querySelectorAll("svg");
      expect(icons).toHaveLength(1);
      expect(icons[0]?.getAttribute("width")).toBe("17");
    }
  });

  it("좌측 레일 아래에 현재 위치를 가리키는 수직 잉크 막대 슬롯을 둔다", () => {
    const view = renderAt("/studio");
    const ink = view.container.querySelector(".workspace-nav-ink");
    expect(ink).not.toBeNull();
    expect(ink?.getAttribute("aria-hidden")).toBe("true");
  });

  it.each([
    ["/studio/bg3d", "studio"],
    ["/studio/assets/characters/new", "studio"],
    ["/create", "studio"],
    ["/studio", "studio"],
    ["/studio/space", "workspace-home"],
    ["/production/projects/demo/overview", "production"],
    ["/community", "community"],
    ["/discover", "explore"],
  ])("%s에서는 레일의 %s 한 칸만 현재 위치다", (pathname, id) => {
    const { container } = renderAt(pathname);
    const current = Array.from(container.querySelectorAll('[aria-current="page"]'), (el) => el.getAttribute("data-navigation-entry"));
    expect(current).toEqual([id]);
  });

  it("누르는 순간 현재 칸 표시가 옮겨 간다(화면 바뀜을 기다리지 않는다)", () => {
    const { container } = renderAt("/home");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    fireEvent.pointerDown(within(nav).getByRole("link", { name: "커뮤니티" }));
    const current = Array.from(container.querySelectorAll('[aria-current="page"]'), (el) => el.getAttribute("data-navigation-entry"));
    expect(current).toEqual(["community"]);
  });

  it("폰에서는 공개 셸과 같은 다섯 칸(홈·만들기·내 작업·연재 관리·메뉴)을 같은 순서로 그린다", () => {
    stubPhoneViewport();
    renderAt("/studio");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["홈", "/"],
      ["만들기", "/create"],
      ["내 작업", "/studio"],
      ["연재 관리", "/production"],
      ["메뉴", "/sitemap"],
    ]);
    // 작품 찾기는 메뉴 판과 ⌘K에서 닿는다.
    expect(within(nav).queryByRole("link", { name: "탐색" })).toBeNull();
    // 현재 칸 위 잉크 선은 내 작업(세 번째 칸)에 선다.
    const ink = nav.querySelector(".workspace-nav-tab-ink");
    expect(ink?.getAttribute("data-visible")).toBe("true");
    expect(nav.style.getPropertyValue("--tab-index")).toBe("2");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBe("page");
    expect(nav.getAttribute("data-workspace-mobile-tabs")).toBe("true");
  });

  it("폰의 시작 시트에서는 만들기 탭이 현재 위치다", () => {
    stubPhoneViewport();
    renderAt("/create");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "만들기" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
  });

  it.each([["/production", "연재 관리"], ["/studio/assets", "내 작업"], ["/publish", "연재 관리"]])("폰의 %s에서 %s 한 곳만 선택한다", (pathname, selected) => {
    stubPhoneViewport();
    renderAt(pathname);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: selected }).getAttribute("aria-current")).toBe("page");
    expect(nav.querySelectorAll("[aria-current]")).toHaveLength(1);
    expect(nav.style.getPropertyValue("--tab-count")).toBe("5");
  });

  it.each([["홈", "/"], ["만들기", "/create"]])("폰에서 %s를 누르면 미리 표시한 탭으로 실제 이동한다", (label, href) => {
    stubPhoneViewport();
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    function CurrentPath() {
      return <output data-testid="workspace-route">{useLocation().pathname}</output>;
    }
    render(<MemoryRouter initialEntries={["/home"]}><WorkspaceNavigation /><CurrentPath /></MemoryRouter>);
    const tab = within(screen.getByRole("navigation", { name: "주 메뉴" })).getByRole("link", { name: label });
    fireEvent.pointerDown(tab);
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("workspace-route").textContent).toBe("/home");
    fireEvent.click(tab);
    expect(screen.getByTestId("workspace-route").textContent).toBe(href);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("폰에서 지금 탭을 다시 누르면 이동하지 않고 맨 위로 부드럽게 올라간다", () => {
    stubPhoneViewport();
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    renderAt("/studio/assets");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    const current = within(nav).getByRole("link", { name: "내 작업" });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    current.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("폰의 / 에서는 홈 칸 하나만 켜진다", () => {
    stubPhoneViewport();
    renderAt("/");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "홈" }).getAttribute("aria-current")).toBe("page");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  // 공개 셸과 같은 규칙: 작품 찾기 화면도 다섯 칸 밖이라 메뉴가 현재 칸이다.
  it.each(["/discover", "/explore", "/ranking", "/calendar", "/search", "/now", "/opportunities"])("폰의 %s(작품 찾기·메뉴 안쪽)에서는 메뉴 칸 하나만 켜진다", (pathname) => {
    stubPhoneViewport();
    renderAt(pathname);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "전체 메뉴" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "홈" }).getAttribute("aria-current")).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  // 홈·만들기·내 작업 어디에도 속하지 않아 메뉴로만 닿는 화면은 '메뉴'를 켠다. 작업 홈(/home)도 여기에 든다.
  it.each(["/home", "/creator-support", "/automation", "/my", "/membership", "/account/points"])("폰의 %s처럼 메뉴로만 닿는 화면에서는 메뉴 탭이 현재 위치다", (pathname) => {
    stubPhoneViewport();
    renderAt(pathname);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "전체 메뉴" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("실제 앱처럼 메뉴가 시트를 여는 단추일 때도 그 단추에 현재 위치를 붙인다", () => {
    stubPhoneViewport();
    render(
      <MemoryRouter initialEntries={["/my"]}>
        <WorkspaceNavigation onOpenMenu={() => undefined} menuId="workspace-menu" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("button", { name: "전체 메뉴" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("폰의 내 작업 화면에서는 메뉴 단추가 켜지지 않는다", () => {
    stubPhoneViewport();
    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <WorkspaceNavigation onOpenMenu={() => undefined} menuId="workspace-menu" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("button", { name: "전체 메뉴" }).getAttribute("aria-current")).toBeNull();
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBe("page");
  });
});
