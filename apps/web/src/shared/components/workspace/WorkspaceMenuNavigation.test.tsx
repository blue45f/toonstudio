// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceMenuNavigation } from "./WorkspaceMenuNavigation";
import { WorkspaceNavigation } from "./WorkspaceNavigation";
import { WorkspaceSidebar } from "./WorkspaceChrome";

import { SITE_OST_PANEL_OPEN_EVENT } from "@/shared/lib/site-background-music";
import { useI18n } from "@/shared/lib/i18n";
import { campusDistrict, type CampusMode } from "@/shared/lib/spatial-campus/campus-model";
import { CampusContext } from "../spatial-campus/campus-context";
import { SiteBetaNoticeHost } from "../site-header-beta-notice";

const loading = vi.hoisted(() => ({ fail: false }));
vi.mock("@/shared/lib/chunk-load-recovery", () => ({
  loadChunkWithReloadRecovery: (load: () => Promise<unknown>) => loading.fail
    ? Promise.reject(new Error("명시적 메뉴 청크 실패"))
    : load(),
}));

let media: MediaQueryList;
beforeEach(() => {
  loading.fail = false;
  useI18n.getState().setLang("ko");
  const events = new EventTarget();
  media = {
    matches: true, media: "(max-width: 767px)", onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
  vi.stubGlobal("matchMedia", () => media);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function view() {
  return render(<MemoryRouter initialEntries={["/studio"]}>
    <button type="button" data-testid="workspace-action">원고 열기</button>
    <WorkspaceMenuNavigation />
  </MemoryRouter>);
}

/** 넓은 화면(767px 초과)으로 바꾼다. */
function widen() {
  Object.defineProperty(media, "matches", { value: false, configurable: true });
}
/** 메뉴 청크는 처음 한 번 늦게 온다(바쁜 기계에서는 1초를 넘긴다). 같은 단추를 조금 더 기다린다. */
const menuTrigger = () => screen.findByRole("button", { name: "전체 메뉴" }, { timeout: 10_000 });
const linkTargets = (nav: HTMLElement) => within(nav).getAllByRole("link").map((link) => `${link.textContent?.trim()}→${link.getAttribute("href")}`);

describe("Workspace의 공통 전체 메뉴", () => {
  it("넓은 화면 레일은 다섯 칸이고, 전체 기능은 레일 아래 '전체'에서 모든 기능(/sitemap)으로 닿는다", async () => {
    widen();
    render(<MemoryRouter><WorkspaceSidebar /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getAllByRole("link")).toHaveLength(5);
    expect(within(nav).queryByRole("link", { name: "전체 메뉴" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    expect((await screen.findByRole("link", { name: "모든 기능" })).getAttribute("href")).toBe("/sitemap");
    expect(nav.hasAttribute("data-site-mobile-utilities")).toBe(false);
    expect(nav.hasAttribute("data-workspace-mobile-tabs")).toBe(false);
  });

  it("태블릿에서 숨은 제작 바로가기가 현재 위치를 가져가지 않는다", () => {
    widen();
    const { container } = render(<MemoryRouter initialEntries={["/studio/assets"]}><WorkspaceNavigation /></MemoryRouter>);
    const current = container.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]?.getAttribute("href")).toBe("/studio");
    expect(screen.queryByRole("navigation", { name: "제작 바로가기" })).toBeNull();
  });

  it("폰의 기본 내비 소비자는 공개 셸과 같은 다섯 칸(홈·만들기·내 작업·연재 관리·메뉴)을 그린다", () => {
    render(<MemoryRouter><WorkspaceNavigation /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(linkTargets(nav)).toEqual(["홈→/", "만들기→/create", "내 작업→/studio", "연재 관리→/production", "메뉴→/sitemap"]);
    expect(nav.getAttribute("data-workspace-mobile-tabs")).toBe("true");
    // 메뉴를 여는 처리기가 없으면 메뉴는 사이트맵 링크로 남아 길이 끊기지 않는다.
    expect(within(nav).queryByRole("button")).toBeNull();
    expect(nav.hasAttribute("data-site-mobile-utilities")).toBe(false);
  });

  it("실제 모바일 메뉴가 준비되면 한 drawer와 기존 Sitemap·음악 진입을 제공한다", async () => {
    view();
    const trigger = await menuTrigger();
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(linkTargets(nav)).toEqual(["홈→/", "만들기→/create", "내 작업→/studio", "연재 관리→/production"]);
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(nav.getAttribute("data-site-mobile-utilities")).toBe("available");
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(dialog.closest(".workspace-sidebar")).toBeNull();
    expect((await within(dialog).findByRole("link", { name: "전체 기능" })).getAttribute("href")).toBe("/sitemap/all");
    expect(await within(dialog).findByRole("button", { name: /배경 음악/u })).toBeTruthy();
    expect(document.querySelector('nav[data-site-product]')).toBeNull();
  });

  it("열기 초점·배경 차단·Tab 순환·Escape 후 같은 Workspace 버튼 복귀를 유지한다", async () => {
    view();
    const trigger = await menuTrigger();
    trigger.focus(); fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: /닫기/u });
    await waitFor(() => expect(document.activeElement).toBe(close));
    expect(screen.getByTestId("workspace-action").closest("[inert]")).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
    await within(dialog).findByRole("searchbox");
    const first = within(dialog).getAllByRole("link")[0];
    expect(first.getAttribute("href")).toBe("/help");
    first.focus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    const last = document.activeElement;
    expect(last).not.toBe(first);
    expect(dialog.contains(last)).toBe(true);
    if (!last) throw new Error("순환 초점이 없습니다.");
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(screen.getByTestId("workspace-action").closest("[inert]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("전체 메뉴에서 검색 단축키는 현재 검색창으로 가고 한글 조합 중에는 닫히지 않는다", async () => {
    view();
    fireEvent.click(await menuTrigger());
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: /닫기/u });
    const input = await within(dialog).findByRole("searchbox");
    await waitFor(() => expect(document.activeElement).toBe(close));
    for (const key of [{ key: "k", metaKey: true }, { key: "k", ctrlKey: true }, { key: "F1" }, { key: "/" }]) {
      close.focus();
      expect(fireEvent.keyDown(close, key)).toBe(false);
      expect(document.activeElement).toBe(input);
    }
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("메뉴를 닫고 이미 다른 도구로 이동했으면 초점을 빼앗지 않는다", async () => {
    view();
    fireEvent.click(await menuTrigger());
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: /닫기/u });
    await waitFor(() => expect(document.activeElement).toBe(close));
    fireEvent.keyDown(close, { key: "Escape" });
    const action = screen.getByTestId("workspace-action");
    action.focus();
    await act(() => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve())));
    expect(document.activeElement).toBe(action);
  });

  it("음악을 열 때 drawer 배경 차단을 먼저 해제하고 명시 열기를 한 번 보낸다", async () => {
    let received = 0;
    const open = () => {
      received += 1;
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByTestId("workspace-action").closest("[inert]")).toBeNull();
      expect(document.body.style.overflow).toBe("");
    };
    window.addEventListener(SITE_OST_PANEL_OPEN_EVENT, open);
    try {
      view(); fireEvent.click(await menuTrigger());
      fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: /배경 음악/u }));
      await waitFor(() => expect(received).toBe(1));
    } finally { window.removeEventListener(SITE_OST_PANEL_OPEN_EVENT, open); }
  });

  function CampusView({ privacySensitive = true }: { readonly privacySensitive?: boolean }) {
    const [mode, setMode] = useState<CampusMode>("task");
    const [privacyMode, setPrivacyMode] = useState(false);
    const context = {
      binding: { routeId: "library", districtId: "library", surface: "room", private: privacySensitive } as const, district: campusDistrict("library"),
      mode, setMode, privacyMode, setPrivacyMode, privacySensitive, returnHref: "/studio/p/a/d/b",
    };
    return <MemoryRouter initialEntries={["/library"]}><CampusContext.Provider value={context}>
      {mode === "focus" ? <button type="button" className="workspace-more-trigger">머리 더보기</button> : null}
      <output>{mode}</output>
      {/* 집중 보기에서는 CSS가 아래 탭을 감춘다. */}
      <div hidden={mode === "focus"}><WorkspaceMenuNavigation /></div><SiteBetaNoticeHost />
    </CampusContext.Provider></MemoryRouter>;
  }
  const openTools = async () => {
    const trigger = await menuTrigger();
    fireEvent.click(trigger);
    const tools = await within(await screen.findByRole("dialog", { name: "전체 메뉴" })).findByRole("region", { name: "작업 화면" });
    return { trigger, tools };
  };

  it("머리의 ⋯에 있던 일이 짧은 한 묶음으로 들어 있고 베타 안내는 한 곳에만 있다", async () => {
    render(<CampusView />);
    const { tools } = await openTools();
    expect(Array.from(tools.querySelectorAll("a, button"), (item) => item.textContent))
      .toEqual(["소재 검색", "공간 지도", "공간 보기", "업무 보기", "집중 보기", "공개 화면", "원고로", "베타 안내"]);
    expect(within(tools).getByRole("link", { name: "원고로" }).getAttribute("href")).toBe("/studio/p/a/d/b");
    expect(within(tools).getByRole("button", { name: "업무 보기" }).getAttribute("aria-pressed")).toBe("true");
    const dialog = screen.getByRole("dialog");
    // 그 화면의 도구가 찾기 칸과 그림 타일보다 먼저 온다.
    expect(tools.compareDocumentPosition(within(dialog).getByRole("searchbox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "내 공간" }));
    expect(document.querySelectorAll("[data-site-menu-beta-notice]")).toHaveLength(0);
  });

  it("소재 검색과 베타 안내는 메뉴를 닫고 열리며, 닫으면 아래 메뉴로 초점이 돌아온다", async () => {
    render(<CampusView />);
    let { trigger, tools } = await openTools();
    fireEvent.click(within(tools).getByRole("button", { name: "소재 검색" }));
    const palette = await screen.findByTestId("global-asset-search-dialog", {}, { timeout: 10_000 });
    expect(screen.queryByRole("dialog", { name: "전체 메뉴" })).toBeNull();
    expect(palette.closest("[inert]")).toBeNull();
    fireEvent.keyDown(document.activeElement ?? palette, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));

    ({ trigger, tools } = await openTools());
    fireEvent.click(within(tools).getByRole("button", { name: "베타 안내" }));
    const notice = await screen.findByRole("region", { name: "툰스튜디오는 현재 베타 테스트 중이에요" });
    await waitFor(() => expect(document.activeElement).toBe(notice));
    fireEvent.keyDown(notice, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("⌘⇧K는 메뉴를 열지 않아도 소재 검색을 연다", async () => {
    render(<CampusView />);
    await menuTrigger();
    fireEvent.keyDown(window, { key: "k", metaKey: true, shiftKey: true });
    expect(await screen.findByTestId("global-asset-search-dialog", {}, { timeout: 10_000 })).toBeTruthy();
  });

  it("집중 보기를 고르면 아래 메뉴는 물러나고 초점은 머리의 ⋯로 간다", async () => {
    render(<CampusView />);
    const { tools } = await openTools();
    fireEvent.click(within(tools).getByRole("button", { name: "집중 보기" }));
    expect(screen.getByRole("status").textContent).toBe("focus");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "머리 더보기" })));
    fireEvent.keyDown(window, { key: "k", metaKey: true, shiftKey: true });
    expect(screen.queryByTestId("global-asset-search-dialog")).toBeNull();
  });

  it("데스크톱으로 넓어지면 drawer를 닫고 레일 아래 '전체' 단추로 초점이 돌아온다", async () => {
    render(<MemoryRouter initialEntries={["/studio"]}><WorkspaceSidebar /></MemoryRouter>);
    fireEvent.click(await menuTrigger());
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    act(() => { widen(); media.dispatchEvent(new Event("change")); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getAllByRole("link")).toHaveLength(5);
    expect(nav.hasAttribute("data-site-mobile-utilities")).toBe(false);
    const all = await screen.findByRole("button", { name: "전체" });
    await waitFor(() => expect(document.activeElement).toBe(all));
  });

  it("메뉴 청크가 준비되지 못해도 메뉴 링크(사이트맵)와 음악 진입을 잃지 않는다", async () => {
    loading.fail = true;
    view();
    await waitFor(() => expect(screen.queryByRole("button", { name: "전체 메뉴" })).toBeNull());
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getByRole("link", { name: "전체 메뉴" }).getAttribute("href")).toBe("/sitemap");
    expect(document.querySelector('[data-site-mobile-utilities="available"]')).toBeNull();
  });
});
