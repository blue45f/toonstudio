// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { RouteFallback } from "./route-fallback";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("route loading fallback", () => {
  it("explains a delayed route without replacing the structural skeleton", async () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/studio/bg3d"]}>
        <RouteFallback accessibleTitle="정밀 CAD" />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-route-loading-fallback]")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "정밀 CAD" })).toBeTruthy();
    expect(screen.getByText("장소·인물·소품을 고르고 구도와 작화 스타일을 정해 현재 컷에 적용해요.")).toBeTruthy();
    expect(screen.queryByText("이 작업에 필요한 상태를 준비하고 있어요.")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(4_600); });
    expect(screen.getByText("이 작업에 필요한 상태를 준비하고 있어요.")).toBeTruthy();
    expect(screen.getByText("작성 중인 초안과 복구 상태를 확인하고 있어요.")).toBeTruthy();
    expect(screen.getByRole("status", { name: /불러오는 중/u })).toBeTruthy();
  });

  it.each([
    ["/studio/space", "virtual-space"],
    ["/studio/p/demo/space", "virtual-space"],
    ["/home", "studio-home"],
    ["/learn/process", "learn"],
    ["/learn", "learn"],
    ["/", "site-home"],
    ["/market", "market"],
    ["/fortune", "fortune"],
    ["/fortune/tarot", "fortune"],
    ["/discover", "catalog-grid"],
    ["/search", "catalog-grid"],
    ["/library", "catalog-grid"],
    ["/explore", "catalog-grid"],
    ["/recommend", "catalog-grid"],
    ["/ranking", "catalog-rank"],
    ["/create", "create"],
    ["/studio/new", "create-wizard"],
    ["/studio/poser", "poser"],
    ["/pricing", "pricing"],
    ["/community", "community"],
    ["/community/events", "community"],
    ["/studio/canvas", "editor"],
    ["/studio/canvas/poser", "editor"],
    ["/studio/work/demo/canvas", "editor"],
    ["/studio/work/demo/bg3d", "editor"],
  ])("%s에서는 일반 카드 그리드 대신 %s 실루엣 스켈레톤을 보여 준다", (pathname, family) => {
    render(
      <MemoryRouter initialEntries={[pathname]}>
        <RouteFallback />
      </MemoryRouter>,
    );
    expect(document.querySelector(`[data-route-silhouette="${family}"]`)).not.toBeNull();
    expect(document.querySelector("[data-skeleton-card]")).toBeNull();
    expect(screen.getByRole("status", { name: /불러오는 중/u })).toBeTruthy();
  });

  it("실루엣 대상이 아닌 경로는 일반 카드 스켈레톤을 유지한다", () => {
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <RouteFallback />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-route-silhouette]")).toBeNull();
    expect(document.querySelector("[data-skeleton-card]")).not.toBeNull();
  });

  it("골격이 다른 하위 경로는 화면군에 억지로 넣지 않는다", () => {
    for (const pathname of ["/market/browse", "/market/checkout/demo", "/fortune-hub", "/studio/compose/demo", "/studio/new/extra"]) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[pathname]}>
          <RouteFallback />
        </MemoryRouter>,
      );
      expect(document.querySelector("[data-route-silhouette]"), pathname).toBeNull();
      expect(document.querySelector("[data-skeleton-card]"), pathname).not.toBeNull();
      unmount();
    }
  });

  it("경과 시간에 따라 진행 문구를 단계별로 바꾼다", async () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/create"]}>
        <RouteFallback />
      </MemoryRouter>,
    );
    expect(screen.getByText("화면 불러오는 중이에요.")).toBeTruthy();
    expect(screen.queryByText("화면 요소를 준비하고 있어요.")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_600); });
    expect(screen.getByText("화면 요소를 준비하고 있어요.")).toBeTruthy();
    expect(screen.queryByText("조금만 더 기다려 주세요 — 화면이 곧 열려요.")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    expect(screen.getByText("조금만 더 기다려 주세요 — 화면이 곧 열려요.")).toBeTruthy();
  });

  it("suggests popular routes with 44px touch targets when online loading stalls", async () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/studio/bg3d"]}>
        <RouteFallback accessibleTitle="정밀 CAD" />
      </MemoryRouter>,
    );
    expect(screen.queryByText("기다리는 동안 다른 경로를 둘러보세요.")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(4_600); });
    expect(screen.getByText("기다리는 동안 다른 경로를 둘러보세요.")).toBeTruthy();
    const hrefs = ["/", "/discover", "/studio", "/search", "/help"];
    for (const href of hrefs) {
      const link = document.querySelector(`a[href="${href}"]`);
      expect(link, href).not.toBeNull();
      expect(link?.className).toContain("min-h-11");
    }
  });

  it("hides reload quick links while offline and offers 44px recheck and /offline-draw/ actions", async () => {
    vi.useFakeTimers();
    let online = false;
    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    try {
      render(
        <MemoryRouter initialEntries={["/studio/bg3d"]}>
          <RouteFallback accessibleTitle="정밀 CAD" />
        </MemoryRouter>,
      );
      await act(async () => { await vi.advanceTimersByTimeAsync(4_600); });
      expect(screen.queryByText("기다리는 동안 다른 경로를 둘러보세요.")).toBeNull();
      for (const href of ["/", "/discover", "/studio", "/search", "/help"]) {
        expect(document.querySelector(`a[href="${href}"]`), href).toBeNull();
      }
      const recheckButton = screen.getByRole("button", { name: "연결 다시 확인" });
      const offlineDrawLink = screen.getByRole("link", { name: "오프라인 그림판 열기" });
      expect(recheckButton.className).toContain("min-h-11");
      expect(offlineDrawLink.getAttribute("href")).toBe("/offline-draw/");
      expect(offlineDrawLink.className).toContain("min-h-11");

      await act(async () => { recheckButton.click(); });
      expect(screen.getByText("아직 연결되지 않았어요. 연결이 돌아오면 자동으로 이어가요.")).toBeTruthy();

      online = true;
      await act(async () => { recheckButton.click(); });
      expect(screen.getByText("기다리는 동안 다른 경로를 둘러보세요.")).toBeTruthy();
    } finally {
      onLineSpy.mockRestore();
    }
  });
});
