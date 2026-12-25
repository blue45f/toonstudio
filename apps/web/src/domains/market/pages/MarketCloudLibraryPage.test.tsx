// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CampusContext } from "@/shared/components/spatial-campus/campus-context";
import { campusDistrict } from "@/shared/lib/spatial-campus/campus-model";

import { MarketCloudLibraryPage } from "./MarketCloudLibraryPage";
import { MARKET_LIBRARY_EVENT } from "../hooks/use-market-library";
import { hasNewerCatalogRelease } from "../models/market-cloud-library-csv";
import { writeAuthoritativeCachedMarketResource } from "../models/market-resource-cache";

import type { CreatorMarketplaceCloudLibraryItem, CreatorMarketplaceCloudLibraryPage } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { useToastStore } from "@/shared/lib/toast-store";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import {
  CREATOR_MARKETPLACE_INSTALL_RECEIPT_STORAGE_KEY,
  writeCreatorMarketplaceInstallReceipt,
} from "@/shared/lib/creator-marketplace-install-receipt";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const api = vi.hoisted(() => ({ session: vi.fn(), list: vi.fn(), archive: vi.fn(), getResource: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: api.session }));
vi.mock("@/platform/creator-marketplace-client", () => ({
  getCreatorMarketplaceResource: api.getResource,
  listCreatorMarketplaceCloudLibrary: api.list,
  setCreatorMarketplaceCloudLibraryArchived: api.archive,
}));

function authenticated(id = "account-a") {
  return { data: { user: { id } }, ready: true, status: "authenticated" };
}

function item(name = "성검"): CreatorMarketplaceCloudLibraryItem {
  return {
    id: `library-${name}`, logicalPackId: `community:${"a".repeat(64)}`, packageId: `pack/${name}`,
    name, kind: "3d-asset", membership: "active", addedAt: "2026-09-07T00:00:00Z", archivedAt: null,
    addedFrom: { releaseId: "123e4567-e89b-42d3-a456-426614174001", resourceVersion: "1.0.0", releaseOrdinal: 1, manifestHash: "1".repeat(64) },
    confirmation: { state: "none" },
    catalog: { state: "available", head: {
      id: "123e4567-e89b-42d3-a456-426614174002", name, kind: "3d-asset", resourceVersion: "2.0.0",
      minimumStudioVersion: "0.1.0", releaseOrdinal: 2, manifestHash: "2".repeat(64),
    } },
    updateState: "no-account-confirmation",
  };
}

function page(items: CreatorMarketplaceCloudLibraryItem[] = [], nextCursor: string | null = null): CreatorMarketplaceCloudLibraryPage {
  return { items, nextCursor, hasMore: nextCursor !== null, limit: 50 };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { resolve, reject, promise };
}

function view() {
  return <MemoryRouter initialEntries={["/market/library"]}><MarketCloudLibraryPage /></MemoryRouter>;
}

beforeEach(() => {
  vi.resetAllMocks();
  api.session.mockReturnValue(authenticated());
  api.list.mockResolvedValue(page());
  api.archive.mockResolvedValue({ changed: true });
});

afterEach(() => {
  cleanup();
  localStorage.removeItem(CREATOR_MARKETPLACE_INSTALL_RECEIPT_STORAGE_KEY);
});

describe("account library page behavior", () => {
  it("waits for authentication and never loads a signed-out library", async () => {
    api.session.mockReturnValue({ data: null, ready: false, status: "loading" });
    const rendered = render(view());
    expect(screen.getByRole("status").textContent).toContain("세션 확인");
    expect(api.list).not.toHaveBeenCalled();
    api.session.mockReturnValue({ data: { user: {} }, ready: true, status: "unauthenticated" });
    rendered.rerender(view());
    expect(await screen.findByRole("heading", { name: "로그인하면 소장한 소재가 보여요" })).toBeTruthy();
    expect(api.list).not.toHaveBeenCalled();
  });

  it("shows active and archived empty states and refreshes the current view", async () => {
    render(view());
    expect(await screen.findByText("소장한 소재가 없어요")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "보관됨" }));
    expect(await screen.findByText("보관된 소재가 없어요")).toBeTruthy();
    expect(api.list).toHaveBeenLastCalledWith({ view: "archived", limit: 50 }, expect.any(AbortSignal));
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "새로고침" }));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
  });

  it("shows server installation evidence and links the exact available release", async () => {
    const newer = item("업데이트 에셋");
    newer.confirmation = { state: "confirmed", scope: "account-ever", releaseId: newer.addedFrom.releaseId, resourceVersion: "1.0.0",
      releaseOrdinal: 1, manifestHash: "1".repeat(64), firstConfirmedAt: "2026-09-07T00:00:00Z", lastConfirmedAt: "2026-09-07T00:00:00Z" };
    newer.updateState = "account-confirmed-update-available";
    const current = { ...item("현재 에셋"), updateState: "account-confirmed-current-head" as const,
      confirmation: { ...newer.confirmation, releaseId: "123e4567-e89b-42d3-a456-426614174002", resourceVersion: "2.0.0",
        releaseOrdinal: 2, manifestHash: "2".repeat(64) } };
    api.list.mockResolvedValue(page([newer, current, item("미설치 에셋")]));
    render(view());
    const heading = await screen.findByRole("heading", { name: "업데이트 에셋" });
    const card = within(heading.closest("li")!);
    expect(card.getByText("계정 이력 · 설치 확인 1.0.0 → 최신 2.0.0")).toBeTruthy();
    expect(card.getByRole("link", { name: "3D 소재 라이브러리 열기" }).getAttribute("href"))
      .toContain("123e4567-e89b-42d3-a456-426614174002");
    expect(screen.getByText("계정 이력 · Studio v2.0.0 설치 확인")).toBeTruthy();
    expect(screen.getByText("Studio에서 바로 열기 가능")).toBeTruthy();
    expect(card.queryByText(/이 기기·브라우저/u)).toBeNull();
  });

  it("separates account history from exact current-device install evidence", async () => {
    const installed = item("설치된 브러시");
    installed.logicalPackId = `community:${"b".repeat(64)}`;
    installed.kind = "brush";
    if (installed.catalog.state !== "available") throw new Error("expected catalog head");
    installed.catalog.head.kind = "brush";

    const update = item("업데이트 브러시");
    update.logicalPackId = `community:${"c".repeat(64)}`;
    update.kind = "brush";
    if (update.catalog.state !== "available") throw new Error("expected catalog head");
    update.catalog.head.kind = "brush";

    expect(writeCreatorMarketplaceInstallReceipt({
      logicalPackId: installed.logicalPackId,
      packageVersion: installed.catalog.head.resourceVersion,
      packageFingerprint: installed.catalog.head.manifestHash,
      kind: "brush",
      installedAt: Date.now(),
    })).toBe(true);
    expect(writeCreatorMarketplaceInstallReceipt({
      logicalPackId: update.logicalPackId,
      packageVersion: "1.0.0",
      packageFingerprint: "1".repeat(64),
      kind: "brush",
      installedAt: Date.now(),
    })).toBe(true);

    api.list.mockResolvedValue(page([installed, update]));
    render(view());

    const installedCard = within(
      (await screen.findByRole("heading", { name: "설치된 브러시" })).closest("li")!,
    );
    expect(installedCard.getByText("계정 이력 · 확인된 Studio 설치 없음")).toBeTruthy();
    expect(installedCard.getByText("이 기기·브라우저에 v2.0.0 설치 확인됨")).toBeTruthy();
    expect(installedCard.getByRole("link", { name: "Studio에서 설치 관리" })).toBeTruthy();

    const updateCard = within(
      screen.getByRole("heading", { name: "업데이트 브러시" }).closest("li")!,
    );
    expect(updateCard.getByText("업데이트 가능 · 설치 v1.0.0 → 마켓 v2.0.0")).toBeTruthy();
    expect(updateCard.getByRole("link", { name: "Studio에서 v2.0.0 업데이트" })).toBeTruthy();
  });

  it.each([
    ["moderated", "관리자 검수로 현재 사용할 수 없음"],
    ["owner-delisted", "제작자가 공개 목록에서 내림"],
    ["publisher-unavailable", "제작자 계정을 사용할 수 없음"],
    ["removed", "현재 카탈로그에서 제거됨"],
  ] as const)("explains %s availability without offering installation", async (reason, text) => {
    api.list.mockResolvedValue(page([{ ...item(), catalog: { state: "unavailable", reason } }]));
    render(view());
    const heading = await screen.findByRole("heading", { name: "성검" });
    const card = within(heading.closest("li")!);
    expect(card.getAllByText(text).length).toBeGreaterThan(0);
    expect(card.queryByRole("link", { name: /Studio/u })).toBeNull();
    expect(card.getByRole("button", { name: "목록에서 보관" })).toBeTruthy();
  });

  it("retries an initial server failure without presenting stale ownership", async () => {
    api.list.mockRejectedValueOnce(new Error("offline"));
    render(view());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "성검" })).toBeNull();
    api.list.mockResolvedValueOnce(page([item()]));
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("heading", { name: "성검" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the loaded page on pagination failure and deduplicates a successful retry", async () => {
    api.list.mockResolvedValueOnce(page([item("처음")], "cursor-a"));
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "더 보기" }));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    // A completed empty final page removes the control without removing prior entries.
    expect(await screen.findByRole("heading", { name: "처음" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
    api.list.mockResolvedValueOnce(page([item("처음")], "cursor-a"));
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "새로고침" }));
    api.list.mockRejectedValueOnce(new Error("page unavailable"));
    fireEvent.click(await screen.findByRole("button", { name: "더 보기" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "처음" })).toBeTruthy();
    const next = deferred<CreatorMarketplaceCloudLibraryPage>();
    api.list.mockReturnValueOnce(next.promise);
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    expect(screen.getByRole("button", { name: "불러오는 중" })).toHaveProperty("disabled", true);
    await act(async () => next.resolve(page([item("처음"), item("다음")])));
    expect(screen.getAllByRole("heading", { name: "처음" })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "다음" })).toBeTruthy();
    expect(api.list).toHaveBeenLastCalledWith({ view: "active", limit: 50, cursor: "cursor-a" }, expect.any(AbortSignal));
  });

  it("ignores an old account result and a cancelled pagination response", async () => {
    const first = deferred<CreatorMarketplaceCloudLibraryPage>();
    api.list.mockReturnValueOnce(first.promise);
    const rendered = render(view());
    const firstSignal = api.list.mock.calls[0]![1] as AbortSignal;
    api.session.mockReturnValue(authenticated("account-b"));
    api.list.mockResolvedValueOnce(page([item("B 소장")], "b-next"));
    rendered.rerender(view());
    expect(await screen.findByRole("heading", { name: "B 소장" })).toBeTruthy();
    expect(firstSignal.aborted).toBe(true);
    await act(async () => first.resolve(page([item("A 비공개")])));
    expect(screen.queryByText("A 비공개")).toBeNull();
    const next = deferred<CreatorMarketplaceCloudLibraryPage>();
    api.list.mockReturnValueOnce(next.promise);
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    const nextSignal = api.list.mock.lastCall![1] as AbortSignal;
    fireEvent.click(screen.getByRole("tab", { name: "보관됨" }));
    expect(await screen.findByText("보관된 소재가 없어요")).toBeTruthy();
    await act(async () => next.resolve(page([item("늦은 소장")])));
    expect(nextSignal.aborted).toBe(true);
    expect(screen.queryByText("늦은 소장")).toBeNull();
  });

  it("archives and restores through server confirmation with pending controls locked", async () => {
    const asset = item();
    api.list.mockResolvedValueOnce(page([asset]));
    const pending = deferred<unknown>();
    api.archive.mockReturnValueOnce(pending.promise);
    render(view());
    const button = await screen.findByRole("button", { name: "목록에서 보관" });
    fireEvent.click(button);
    expect(button).toHaveProperty("disabled", true);
    expect(api.archive).toHaveBeenCalledWith(asset.id, true);
    await act(async () => pending.resolve({ changed: true }));
    expect(await screen.findByText("소장한 소재가 없어요")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("소장 권한과 로컬 설치는 유지");
    api.list.mockResolvedValueOnce(page([{ ...asset, membership: "archived", archivedAt: "2026-09-07T00:00:00Z" }]));
    fireEvent.click(screen.getByRole("tab", { name: "보관됨" }));
    fireEvent.click(await screen.findByRole("button", { name: "소장 목록으로 복원" }));
    expect(api.archive).toHaveBeenLastCalledWith(asset.id, false);
    expect(await screen.findByText("보관된 소재가 없어요")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("소장 목록으로 복원");
  });

  it.each(["active", "archived"] as const)("retains %s entries when the archive operation fails", async (mode) => {
    api.list.mockResolvedValue(page([item()]));
    api.archive.mockRejectedValue(new Error("not permitted"));
    render(view());
    await screen.findByRole("heading", { name: "성검" });
    if (mode === "archived") fireEvent.click(screen.getByRole("tab", { name: "보관됨" }));
    const button = await screen.findByRole("button", { name: mode === "active" ? "목록에서 보관" : "소장 목록으로 복원" });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "성검" })).toBeTruthy();
    expect(button).toHaveProperty("disabled", false);
  });

  it("discards a late archive result after switching accounts", async () => {
    const pending = deferred<unknown>();
    api.archive.mockReturnValueOnce(pending.promise);
    api.list.mockResolvedValueOnce(page([item()]));
    const rendered = render(view());
    fireEvent.click(await screen.findByRole("button", { name: "목록에서 보관" }));
    api.session.mockReturnValue(authenticated("account-b"));
    rendered.rerender(view());
    expect(await screen.findByText("소장한 소재가 없어요")).toBeTruthy();
    await act(async () => pending.resolve({ changed: true }));
    expect(screen.queryByText(/계정 라이브러리의 보관 목록으로 이동/u)).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(2);
  });
});

describe("library exploration and recovery", () => {
  it("searches normalized Korean and versions without issuing a new ownership request", async () => {
    api.list.mockResolvedValue(page([item("잉크 BRUSH"), item("배경")], "more"));
    render(view());
    await screen.findByRole("heading", { name: "잉크 BRUSH" });
    fireEvent.change(screen.getByRole("searchbox", { name: "내 소재 검색" }), {
      target: { value: `${"잉크".normalize("NFD")} ＢＲＵＳＨ 2.0.0` },
    });
    expect(screen.getByRole("heading", { name: "잉크 BRUSH" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "배경" })).toBeNull();
    expect(screen.getByText(/불러온 2개 중 1개 표시/u)).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "목록 보기" }));
    expect(screen.getByRole("list", { name: "내 소재 목록" }).className).toContain("--list");
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("keeps pagination reachable when no loaded item matches and includes newly loaded matches", async () => {
    api.list.mockResolvedValueOnce(page([item("먼저 불러온 에셋")], "next-page"));
    render(view());
    await screen.findByRole("heading", { name: "먼저 불러온 에셋" });
    fireEvent.change(screen.getByRole("searchbox", { name: "내 소재 검색" }), { target: { value: "다음" } });
    expect(screen.getByRole("heading", { name: /불러온 소재에서 일치/u })).toBeTruthy();
    api.list.mockResolvedValueOnce(page([item("다음 페이지의 에셋")]));
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    expect(await screen.findByRole("heading", { name: "다음 페이지의 에셋" })).toBeTruthy();
    expect(screen.getByText("불러온 2개 중 1개 표시")).toBeTruthy();
  });

  it("filters unavailable material without treating missing account history as a device install", async () => {
    const removed = { ...item("비공개 소재"), catalog: { state: "unavailable" as const, reason: "removed" as const }, updateState: "catalog-unavailable" as const };
    api.list.mockResolvedValue(page([item("사용 가능한 소재"), removed]));
    render(view());
    await screen.findByRole("heading", { name: "비공개 소재" });
    fireEvent.change(screen.getByRole("combobox", { name: "소재 상태" }), { target: { value: "unavailable" } });
    expect(screen.getByRole("heading", { name: "비공개 소재" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "사용 가능한 소재" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    fireEvent.change(screen.getByRole("combobox", { name: "소재 상태" }), { target: { value: "updates" } });
    expect(screen.getByRole("heading", { name: /일치하는 소재를 찾지/u })).toBeTruthy();
  });

  it("uses roving tabs with arrow, Home and End keyboard navigation", async () => {
    render(view());
    await screen.findByText("소장한 소재가 없어요");
    const active = screen.getByRole("tab", { name: "소장" });
    const archived = screen.getByRole("tab", { name: "보관됨" });
    expect(active.tabIndex).toBe(0);
    expect(archived.tabIndex).toBe(-1);
    active.focus();
    fireEvent.keyDown(active, { key: "ArrowRight" });
    expect(document.activeElement).toBe(archived);
    expect(archived.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(archived.id);
    fireEvent.keyDown(archived, { key: "Home" });
    expect(document.activeElement).toBe(active);
  });

  it("undoes a confirmed archive through the server and consumes the undo action", async () => {
    const asset = item("되돌릴 소재");
    api.list.mockResolvedValueOnce(page([asset])).mockResolvedValueOnce(page()).mockResolvedValueOnce(page([asset]));
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "목록에서 보관" }));
    await screen.findByText("소장한 소재가 없어요");
    fireEvent.click(screen.getByRole("button", { name: "방금 작업 실행 취소" }));
    expect(await screen.findByRole("heading", { name: "되돌릴 소재" })).toBeTruthy();
    expect(api.archive).toHaveBeenLastCalledWith(asset.id, false);
    expect(screen.queryByRole("button", { name: "방금 작업 실행 취소" })).toBeNull();
  });

  it("never carries an undo operation into another account", async () => {
    api.list.mockResolvedValueOnce(page([item("A의 소재")]));
    const rendered = render(view());
    fireEvent.click(await screen.findByRole("button", { name: "목록에서 보관" }));
    await screen.findByText("소장한 소재가 없어요");
    expect(screen.getByRole("button", { name: "방금 작업 실행 취소" })).toBeTruthy();
    api.session.mockReturnValue(authenticated("account-b"));
    rendered.rerender(view());
    await screen.findByText("소장한 소재가 없어요");
    expect(screen.queryByRole("button", { name: "방금 작업 실행 취소" })).toBeNull();
    expect(api.archive).toHaveBeenCalledTimes(1);
  });
});

describe("archive receipt integrity", () => {
  it("does not offer an inverse mutation when the server reports no change", async () => {
    api.list.mockResolvedValueOnce(page([item("이미 처리된 소재")]));
    api.archive.mockResolvedValueOnce({ changed: false });
    render(view());
    fireEvent.click(await screen.findByRole("button", { name: "목록에서 보관" }));
    expect(await screen.findByText("이미 요청한 상태예요. 최신 목록을 다시 확인했어요.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "방금 작업 실행 취소" })).toBeNull();
    expect(api.archive).toHaveBeenCalledTimes(1);
  });
});


describe("계정 라이브러리에서 원래 원고로 복귀", () => {
  it("소재 종류와 선택한 원고·페이지를 유지한다", async () => {
    api.list.mockResolvedValue(page([item("연결된 소품")]));
    render(<CampusContext.Provider value={{
      binding: { routeId: "market-library", districtId: "market", surface: "room", private: true },
      district: campusDistrict("market"), mode: "task", privacyMode: false, privacySensitive: false,
      returnHref: "/studio/p/project-a/d/document-b?pageId=page-c", setMode: vi.fn(), setPrivacyMode: vi.fn(),
    }}>{view()}</CampusContext.Provider>);
    const link = await screen.findByRole("link", { name: "3D 소재 라이브러리 열기" });
    const target = new URL(link.getAttribute("href") ?? "", "https://example.test");
    expect(target.pathname).toBe("/studio/p/project-a/d/document-b");
    expect(target.searchParams.get("pageId")).toBe("page-c");
    expect(target.searchParams.get("installMarketResource")).toBe("123e4567-e89b-42d3-a456-426614174002");
    expect(target.searchParams.get("marketReturn")).toBe("/market/library");
  });

  it("confirmed-current-head 항목은 새 릴리스로 오판하지 않고, 캐시된 리소스로 실제 표지를 복원한다", async () => {
    const confirmedCurrent: CreatorMarketplaceCloudLibraryItem = {
      ...item("최신 설치 완료 팔레트"),
      kind: "palette",
      updateState: "account-confirmed-current-head",
      catalog: {
        state: "available",
        head: {
          id: "123e4567-e89b-42d3-a456-426614174099",
          name: "최신 설치 완료 팔레트",
          kind: "palette",
          resourceVersion: "2.0.0",
          minimumStudioVersion: "0.1.0",
          releaseOrdinal: 2,
          manifestHash: "2".repeat(64),
        },
      },
    };
    expect(hasNewerCatalogRelease(confirmedCurrent)).toBe(false);

    const paletteStarter = CREATOR_MARKETPLACE_STARTER_RECORDS.find((r) => r.kind === "palette")!;
    writeAuthoritativeCachedMarketResource({
      ...paletteStarter,
      id: "123e4567-e89b-42d3-a456-426614174099",
      name: "최신 설치 완료 팔레트",
    });

    api.list.mockResolvedValue(page([confirmedCurrent]));
    render(view());

    const heading = await screen.findByRole("heading", { name: "최신 설치 완료 팔레트" });
    const cardEl = heading.closest("li")!;
    // Hydrated palette cover renders actual color bars instead of generic kind-cover fallback.
    expect(cardEl.querySelector("[data-market-kind-cover]")).toBeNull();
    expect(cardEl.querySelectorAll('[style*="background-color"]').length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /새 릴리스 있는 소재만/u }).textContent).toContain("0");
    localStorage.clear();
  });
  it("로그아웃 상태에서도 일반 가입·로그인과 기본 소재가 모두 연결된다", () => {
    api.session.mockReturnValue({ data: null, ready: true, status: "unauthenticated" });
    render(view());
    expect(screen.getByRole("button", { name: "로그인" })).toBeTruthy();
    openMore();
    expect(screen.getByRole("menuitem", { name: "회원가입" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "무료 소재" }).getAttribute("href"))
      .toBe("/studio/assets?view=essentials");
    expect(api.list).not.toHaveBeenCalled();
  });

  it("소장 당시 대비 새 릴리스 필터링과 출처·명세서 복사 및 영수증 링크를 제공한다", async () => {
    const newer = item("신버전 출시 소재");
    const sameHead = {
      ...item("동일 버전 소재"),
      addedFrom: {
        releaseId: "123e4567-e89b-42d3-a456-426614174002",
        resourceVersion: "2.0.0",
        releaseOrdinal: 2,
        manifestHash: "2".repeat(64),
      },
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    api.list.mockResolvedValue(page([newer, sameHead]));
    render(view());

    expect(await screen.findByRole("heading", { name: "신버전 출시 소재" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "동일 버전 소재" })).toBeTruthy();
    openMore();
    const receipts = screen.getByRole("menuitem", { name: "주문·영수증" });
    expect(receipts.getAttribute("href")).toBe("/market/orders");
    fireEvent.keyDown(receipts, { key: "Escape" });
    expect(screen.getByText(/소장 당시 대비 새 릴리스 \(v1\.0\.0 → v2\.0\.0\)/u)).toBeTruthy();

    const newerToggle = screen.getByRole("button", { name: /새 릴리스 있는 소재만/u });
    expect(newerToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(newerToggle);
    expect(newerToggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { name: "신버전 출시 소재" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "동일 버전 소재" })).toBeNull();

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "출처 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0] ?? "")).toContain("신버전 출시 소재");
    openMore();
    expect(await screen.findByRole("menuitem", { name: "복사됨" })).toBeTruthy();
  });

  it("끼워 넣은 보관함에서도 출처 복사·CSV·새로고침·주문 내역을 더보기로 쓴다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    api.list.mockResolvedValue(page([item("성검")]));
    render(<MemoryRouter initialEntries={["/studio/assets?view=library"]}><MarketCloudLibraryPage embedded /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "성검" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "내 소재" })).toBeTruthy();
    const open = () => fireEvent.keyDown(screen.getByRole("button", { name: "내 소재 더보기" }), { key: "Enter" });

    open();
    expect(screen.getByRole("menuitem", { name: "CSV 받기" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "주문·영수증" }).getAttribute("href")).toBe("/market/orders");
    fireEvent.click(screen.getByRole("menuitem", { name: "출처 복사" }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "출처를 복사했어요", tone: "success" }));
    expect(writeText).toHaveBeenCalledTimes(1);

    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "새로고침" }));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });

  it("highlights the ?resource= target card and shows non-blocking guest browsing paths", async () => {
    const asset = item("강조소재");
    api.list.mockResolvedValue(page([item("다른소재"), asset]));
    render(
      <MemoryRouter initialEntries={[`/market/library?resource=${asset.id}`]}>
        <MarketCloudLibraryPage />
      </MemoryRouter>,
    );
    const heading = await screen.findByRole("heading", { name: "강조소재" });
    expect(heading.closest("li")?.getAttribute("data-highlighted")).toBe("true");

    cleanup();
    api.session.mockReturnValue({ data: null, ready: true, status: "unauthenticated" });
    render(view());
    expect(screen.getByRole("button", { name: "로그인하고 계속" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "무료 소재 바로 쓰기" }).getAttribute("href"))
      .toBe("/studio/assets?view=essentials");
    expect(screen.getByRole("link", { name: "마켓 둘러보기" }).getAttribute("href"))
      .toBe("/market/browse");
  });

  it("외부 Studio 설치 확인 등 MARKET_LIBRARY_EVENT가 같은 계정에 도착하면 목록을 다시 불러온다", async () => {
    api.list.mockResolvedValueOnce(page([item("기존 소재")]));
    api.list.mockResolvedValueOnce(page([item("기존 소재"), item("방금 설치 확인된 소재")]));
    render(view());

    expect(await screen.findByRole("heading", { name: "기존 소재" })).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new CustomEvent(MARKET_LIBRARY_EVENT, { detail: { userId: "account-other" } }));
    });
    expect(api.list).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new CustomEvent(MARKET_LIBRARY_EVENT, { detail: { userId: "account-a" } }));
    });
    expect(await screen.findByRole("heading", { name: "방금 설치 확인된 소재" })).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(2);
  });
});

function fullPreviewRecord(id: string, name: string): CreatorMarketplaceResourceRecord {
  return {
    schemaVersion: 1,
    id,
    packageId: `pack/${name}`,
    name,
    description: `${name} 상세 미리보기 설명`,
    kind: "3d-asset",
    resourceVersion: "2.0.0",
    minimumStudioVersion: "0.1.0",
    tags: ["3D"],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [],
    manifestHash: "2".repeat(64),
    manifestByteSize: 1024,
    publisher: { id: ["00000000", "0000", "4000", "8000", "000000000001"].join("-"), name: "ToonStudio 공식", avatar: "#b4532a" },
    createdAt: "2026-09-07T00:00:00Z",
    updatedAt: "2026-09-07T00:00:00Z",
    isOwner: false,
    access: "free",
  };
}

describe("내 소재 카드 빠른 미리보기", () => {
  it("공개 카드에서 미리보기를 누르면 리소스를 조회해 다이얼로그를 열고 재클릭 시 캐시를 재사용한다", async () => {
    const owned = item("미리보기 성검");
    if (owned.catalog.state !== "available") throw new Error("expected available head");
    const headId = owned.catalog.head.id;
    const pending = deferred<CreatorMarketplaceResourceRecord>();
    api.list.mockResolvedValue(page([owned]));
    api.getResource.mockReturnValueOnce(pending.promise);

    render(view());
    const card = within((await screen.findByRole("heading", { name: "미리보기 성검" })).closest("li")!);
    const previewButton = card.getByRole("button", { name: "미리보기" });
    expect(previewButton.className).toContain("min-h-11");

    fireEvent.click(previewButton);
    expect(card.getByRole("button", { name: "미리보기 불러오는 중" })).toHaveProperty("disabled", true);
    expect(api.getResource).toHaveBeenCalledWith(headId, expect.any(AbortSignal));

    await act(async () => pending.resolve(fullPreviewRecord(headId, "미리보기 성검")));
    const dialog = screen.getByTestId("market-quick-preview-dialog");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(within(dialog).getByText("미리보기 성검 상세 미리보기 설명")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "빠른 미리보기 닫기" }));
    expect(dialog.hasAttribute("open")).toBe(false);

    fireEvent.click(card.getByRole("button", { name: "미리보기" }));
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(api.getResource).toHaveBeenCalledTimes(1);
  });

  it("미리보기 조회에 실패하면 오류 배너를 표시하고 비공개 카드에는 미리보기 버튼을 숨긴다", async () => {
    const available = item("실패 에셋");
    const unavailable: CreatorMarketplaceCloudLibraryItem = {
      ...item("비공개 에셋"),
      catalog: { state: "unavailable", reason: "removed" },
    };
    api.list.mockResolvedValue(page([available, unavailable]));
    api.getResource.mockRejectedValueOnce(new Error("preview network error"));

    render(view());
    const availableCard = within((await screen.findByRole("heading", { name: "실패 에셋" })).closest("li")!);
    const unavailableCard = within(screen.getByRole("heading", { name: "비공개 에셋" }).closest("li")!);
    expect(unavailableCard.queryByRole("button", { name: "미리보기" })).toBeNull();

    fireEvent.click(availableCard.getByRole("button", { name: "미리보기" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(availableCard.getByRole("button", { name: "미리보기" })).toHaveProperty("disabled", false);
  });
});
