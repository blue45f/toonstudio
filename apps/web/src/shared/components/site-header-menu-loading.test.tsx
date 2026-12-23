// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as destinations from "./SiteMenuDestinations";
import { MobileHeaderNavigation } from "./site-header-mobile-nav";

const { loadMenu } = vi.hoisted(() => ({ loadMenu: vi.fn() }));
vi.mock("@/shared/lib/chunk-load-recovery", () => ({ loadChunkWithReloadRecovery: loadMenu }));
vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
  useT: () => (key: string) => key,
}));

beforeEach(() => loadMenu.mockReset());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function deferredMenu() {
  let resolve: (value: typeof destinations) => void = () => { throw new Error("메뉴 준비 전 resolve 호출"); };
  let reject: (error: Error) => void = () => { throw new Error("메뉴 준비 전 reject 호출"); };
  const promise = new Promise<typeof destinations>((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

function menu(open: boolean, close = vi.fn()) {
  return <MemoryRouter initialEntries={["/discover"]}>
    <button type="button" data-testid="background-action">배경 작업</button>
    <MobileHeaderNavigation menuOpen={open} menuId="pending-menu"
      panelRef={createRef<HTMLDivElement>()} closeMenu={close} isActive={() => false} />
  </MemoryRouter>;
}

describe("전체 메뉴의 본문 준비", () => {
  it("하단 탭만 표시할 때는 불러오지 않고, 열면 닫기·초점 잠금을 먼저 제공한다", async () => {
    const pending = deferredMenu();
    loadMenu.mockReturnValue(pending.promise);
    const view = render(menu(false));
    expect(screen.getByRole("navigation", { name: "nav.quickAccess" })).toBeTruthy();
    expect(loadMenu).not.toHaveBeenCalled();

    view.rerender(menu(true));
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "nav.allMenu common.close" });
    expect(within(dialog).getByRole("status").textContent).toBe("메뉴를 불러오는 중");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(loadMenu).toHaveBeenCalledOnce();
    expect(loadMenu).toHaveBeenCalledWith(expect.any(Function), "site-menu-destinations");
    expect(screen.getByTestId("background-action").closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(close).toBe(document.activeElement));
    const directory = within(dialog).getByRole("link", { name: "전체 기능" });
    expect(directory.getAttribute("href")).toBe("/sitemap/all");
    // 도움말이 첫 초점 대상이고 전체 기능이 마지막이다. 처음 초점은 닫기에 둔다.
    const help = within(dialog).getAllByRole("link")[0];
    expect(help.getAttribute("href")).toBe("/help");
    help.focus();
    fireEvent.keyDown(help, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(directory);
    fireEvent.keyDown(directory, { key: "Tab" });
    expect(document.activeElement).toBe(help);
    close.focus();

    await act(async () => pending.resolve(destinations));
    await within(dialog).findByRole("searchbox");
    expect(document.activeElement).toBe(close);
  });

  it.each([
    { key: "k", ctrlKey: true }, { key: "k", metaKey: true }, { key: "F1" }, { key: "/" },
  ])("준비 중 검색 단축키 %j가 전역 검색으로 새지 않고 준비된 입력으로 이어진다", async (shortcut) => {
    const pending = deferredMenu();
    loadMenu.mockReturnValue(pending.promise);
    render(menu(true));
    const close = within(screen.getByRole("dialog")).getByRole("button", { name: "nav.allMenu common.close" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    const globalSearch = vi.fn();
    document.addEventListener("keydown", globalSearch);
    try {
      const event = new KeyboardEvent("keydown", { ...shortcut, bubbles: true, cancelable: true });
      fireEvent(close, event);
      expect(event.defaultPrevented).toBe(true);
      expect(globalSearch).not.toHaveBeenCalled();
      await act(async () => pending.resolve(destinations));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("searchbox")));
    } finally { document.removeEventListener("keydown", globalSearch); }
  });

  it.each(["Tab", "pointer"])("검색을 요청한 뒤 %s 입력을 하면 준비 완료가 초점을 빼앗지 않는다", async (input) => {
    const pending = deferredMenu();
    loadMenu.mockReturnValue(pending.promise);
    render(menu(true));
    const close = within(screen.getByRole("dialog")).getByRole("button", { name: "nav.allMenu common.close" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    fireEvent.keyDown(close, { key: "k", ctrlKey: true });
    if (input === "Tab") fireEvent.keyDown(close, { key: "Tab" });
    else fireEvent.pointerDown(close);
    await act(async () => pending.resolve(destinations));
    await screen.findByRole("searchbox");
    expect(document.activeElement).toBe(close);
  });

  it("준비 중 링크에 둔 초점이 본문 교체 후에도 메뉴 안에 남는다", async () => {
    const pending = deferredMenu();
    loadMenu.mockReturnValue(pending.promise);
    render(menu(true));
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "nav.allMenu common.close" });
    await waitFor(() => expect(document.activeElement).toBe(close));
    const directory = within(dialog).getByRole("link", { name: "전체 기능" });
    directory.focus();
    expect(document.activeElement).toBe(directory);
    await act(async () => pending.resolve(destinations));
    await within(dialog).findByRole("searchbox");
    expect(directory.isConnected).toBe(false);
    expect(document.activeElement).toBe(close);
  });

  it("준비 중 닫으면 잠금을 해제하고 늦은 응답으로 메뉴를 다시 열지 않는다", async () => {
    const pending = deferredMenu();
    loadMenu.mockReturnValue(pending.promise);
    const closeMenu = vi.fn();
    const view = render(menu(true, closeMenu));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(closeMenu).toHaveBeenCalledOnce();
    view.rerender(menu(false, closeMenu));
    await act(async () => pending.resolve(destinations));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByTestId("background-action").closest("[inert]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("실패한 본문을 실제로 다시 불러오고 사라지는 재시도 버튼의 초점을 보존한다", async () => {
    loadMenu.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(destinations);
    render(menu(true));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("alert");
    expect(within(dialog).getByRole("link", { name: "전체 기능" }).getAttribute("href")).toBe("/sitemap/all");
    const retry = within(dialog).getByRole("button", { name: "common.retry.short" });
    retry.focus();
    fireEvent.click(retry);
    await within(dialog).findByRole("searchbox");
    expect(loadMenu).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "nav.allMenu common.close" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("한 번 준비한 본문은 닫았다가 다시 열어도 같은 로더를 다시 호출하지 않는다", async () => {
    loadMenu.mockResolvedValue(destinations);
    const close = vi.fn();
    const view = render(menu(true, close));
    await screen.findByRole("searchbox");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    view.rerender(menu(false, close));
    view.rerender(menu(true, close));
    await screen.findByRole("searchbox");
    expect(loadMenu).toHaveBeenCalledOnce();
  });
});
