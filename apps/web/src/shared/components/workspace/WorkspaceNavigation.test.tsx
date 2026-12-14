// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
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
  it("일반 화면에서도 제작 바로가기를 기본 펼치고 중복 5단계 여정 블록은 그리지 않으며 직접 접을 수 있다", () => {
    const view = renderAt("/home");
    const group = view.container.querySelector("details");
    expect(group?.open).toBe(true);
    expect(group?.querySelectorAll("a")).toHaveLength(5);
    expect(view.container.querySelector('[data-workspace-journey-hub="true"]')).toBeNull();
    const summary = group?.querySelector("summary");
    if (!summary) throw new Error("제작 바로가기 펼치기가 없습니다.");
    fireEvent.click(summary);
    expect(group?.open).toBe(false);
    fireEvent.click(summary);
    expect(group?.open).toBe(true);
  });

  it("제작 하위 작업에서는 현재 도구를 포함한 그룹을 자동으로 펼친다", () => {
    const view = renderAt("/studio/bg3d");
    expect(view.container.querySelector("details")?.open).toBe(true);
    expect(view.container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("제작 바로가기를 접으면 보이는 주 메뉴로 현재 위치가 돌아간다", () => {
    const { container } = renderAt("/production");
    const summary = container.querySelector("summary");
    if (!summary) throw new Error("제작 바로가기가 없습니다.");
    const currentIds = () => Array.from(container.querySelectorAll('[aria-current="page"]'), (el) => el.getAttribute("data-navigation-entry"));
    expect(currentIds()).toEqual(["shortcut-production"]);
    fireEvent.click(summary);
    expect(currentIds()).toEqual(["production"]);
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(summary);
    expect(currentIds()).toEqual(["shortcut-production"]);
  });

  it("제작 바로가기는 활성 프로젝트 맥락(?project=)을 3D 배경·캐릭터·연재 관리로 보존 전달한다", () => {
    renderAt("/studio/p/project%201/space?panel=details");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    expect(within(shortcuts).getByRole("link", { name: "배경 · 3D" }).getAttribute("href")).toBe("/studio/bg3d?project=project+1");
    expect(within(shortcuts).getByRole("link", { name: "3D 캐릭터 작업실" }).getAttribute("href")).toBe("/studio/assets/characters/new?project=project+1");
    expect(within(shortcuts).getByRole("link", { name: "연재 관리" }).getAttribute("href")).toBe("/production?project=project+1");
  });

  it("주 메뉴에서 내 작업과 연재 관리를 나란히 연다", () => {
    renderAt("/home");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(6);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/home",
      "/studio",
      "/production",
      "/discover",
      "/community",
      "/sitemap",
    ]);
  });

  it("제작 바로가기는 공정 순서의 다섯 목적지를 별도 묶음으로 제공한다", () => {
    renderAt("/home");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    const links = within(shortcuts).getAllByRole("link");
    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["작품 시작하기", "/create"],
      ["배경 · 3D", "/studio/bg3d"],
      ["3D 캐릭터 작업실", "/studio/assets/characters/new"],
      ["연재 관리", "/production"],
      ["가상 스튜디오", "/studio/space"],
    ]);
  });

  it("주 메뉴와 제작 바로가기 전원에 래스터 이미지 대신 단일 규격 선 아이콘(svg)을 렌더링한다", () => {
    const view = renderAt("/home");
    expect(view.container.querySelectorAll("img")).toHaveLength(0);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    for (const link of within(nav).getAllByRole("link")) {
      const icons = link.querySelectorAll("svg");
      expect(icons).toHaveLength(1);
      expect(icons[0]?.getAttribute("width")).toBe("17");
    }
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    for (const link of within(shortcuts).getAllByRole("link")) {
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

  it("배경·3D 경로에서는 바로가기가 현재 위치이고 주 메뉴 제작은 물러난다", () => {
    renderAt("/studio/bg3d");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    expect(within(shortcuts).getByRole("link", { name: "배경 · 3D" }).getAttribute("aria-current")).toBe("page");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
  });

  it("캐릭터 경로는 캐릭터 바로가기를 현재로 표시하고 주 메뉴 제작은 물러난다", () => {
    renderAt("/studio/assets/characters/new");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    expect(within(shortcuts).getByRole("link", { name: "3D 캐릭터 작업실" }).getAttribute("aria-current")).toBe("page");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
  });

  it("시작 시트에서는 작품 시작하기 바로가기가 현재 위치이고 주 메뉴 제작은 물러난다", () => {
    renderAt("/create");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    expect(within(shortcuts).getByRole("link", { name: "작품 시작하기" }).getAttribute("aria-current")).toBe("page");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
  });

  it("제작 홈에서는 주 메뉴 제작만 현재 위치다", () => {
    renderAt("/studio");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBe("page");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    for (const link of within(shortcuts).getAllByRole("link")) {
      expect(link.getAttribute("aria-current")).toBeNull();
    }
  });

  it("가상 스튜디오에서는 작업 홈 대신 가상 스튜디오 바로가기가 현재 위치다", () => {
    renderAt("/studio/space");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    expect(within(shortcuts).getByRole("link", { name: "가상 스튜디오" }).getAttribute("aria-current")).toBe("page");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "작업 홈" }).getAttribute("aria-current")).toBeNull();
  });

  it("연재 관리 경로에서는 주 메뉴 대신 연재 관리 바로가기가 현재 위치다", () => {
    renderAt("/production/projects/demo/overview");
    const shortcuts = screen.getByRole("navigation", { name: "제작 바로가기" });
    expect(within(shortcuts).getByRole("link", { name: "연재 관리" }).getAttribute("aria-current")).toBe("page");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "연재 관리" }).getAttribute("aria-current")).toBeNull();
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
  });

  it("폰에서는 공개 셸과 같은 다섯 칸(홈·만들기·내 작업·연재 관리·더보기)을 같은 순서로 그린다", () => {
    stubPhoneViewport();
    renderAt("/studio");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["홈", "/"],
      ["만들기", "/create"],
      ["내 작업", "/studio"],
      ["연재 관리", "/production"],
      ["더보기", "/sitemap"],
    ]);
    // 작품 찾기는 더보기 판과 ⌘K에서 닿는다.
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

  it("폰의 / 에서는 홈 칸 하나만 켜진다", () => {
    stubPhoneViewport();
    renderAt("/");
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "홈" }).getAttribute("aria-current")).toBe("page");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  // 공개 셸과 같은 규칙: 작품 찾기 화면도 다섯 칸 밖이라 더보기가 현재 칸이다.
  it.each(["/discover", "/explore", "/ranking", "/calendar", "/search", "/now", "/opportunities"])("폰의 %s(작품 찾기·더보기 안쪽)에서는 더보기 칸 하나만 켜진다", (pathname) => {
    stubPhoneViewport();
    renderAt(pathname);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "더보기" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "홈" }).getAttribute("aria-current")).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  // 홈·만들기·내 작업 어디에도 속하지 않아 더보기로만 닿는 화면은 '더보기'를 켠다. 작업 홈(/home)도 여기에 든다.
  it.each(["/home", "/creator-support", "/automation", "/my", "/membership", "/account/points"])("폰의 %s처럼 더보기로만 닿는 화면에서는 더보기 탭이 현재 위치다", (pathname) => {
    stubPhoneViewport();
    renderAt(pathname);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "더보기" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("실제 앱처럼 더보기가 시트를 여는 단추일 때도 그 단추에 현재 위치를 붙인다", () => {
    stubPhoneViewport();
    render(
      <MemoryRouter initialEntries={["/my"]}>
        <WorkspaceNavigation onOpenMenu={() => undefined} menuId="workspace-menu" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("button", { name: "더보기" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBeNull();
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("폰의 내 작업 화면에서는 더보기 단추가 켜지지 않는다", () => {
    stubPhoneViewport();
    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <WorkspaceNavigation onOpenMenu={() => undefined} menuId="workspace-menu" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("button", { name: "더보기" }).getAttribute("aria-current")).toBeNull();
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("aria-current")).toBe("page");
  });
});
