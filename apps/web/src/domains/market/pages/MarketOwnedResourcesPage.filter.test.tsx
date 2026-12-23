// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildOwnedReleasesCsv } from "../models/market-owned-releases-csv";
import { MarketOwnedResourcesPage } from "./MarketOwnedResourcesPage";
import type { CreatorMarketplaceOwnedRelease } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  list: vi.fn(),
  history: vi.fn(),
  publish: vi.fn(),
  delist: vi.fn(),
  relist: vi.fn(),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: mocks.session }));
vi.mock("@/platform/creator-marketplace-client", () => ({
  listCreatorMarketplaceOwnedHeads: mocks.list,
  listCreatorMarketplaceOwnedHistory: mocks.history,
  publishCreatorMarketplaceResource: mocks.publish,
  deleteCreatorMarketplaceResource: mocks.delist,
  relistCreatorMarketplaceResource: mocks.relist,
}));

function makeOwnedItems(): CreatorMarketplaceOwnedRelease[] {
  const brush = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "brush")!;
  const palette = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "palette")!;
  return [
    {
      resource: { ...brush, id: "res-listed", packageId: "pkg/ink-pen", name: "펜선 브러시 팩", isOwner: true },
      releaseOrdinal: 2,
      hidden: false,
      delistedAt: null,
      packageModeration: { state: "active", revision: 0, hiddenAt: null },
    },
    {
      resource: { ...palette, id: "res-unlisted", packageId: "pkg/castle-bg", name: "고성 배경 세트", isOwner: true },
      releaseOrdinal: 1,
      hidden: false,
      delistedAt: "2026-10-01T00:00:00.000Z",
      packageModeration: { state: "active", revision: 0, hiddenAt: null },
    },
  ];
}

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="owned-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockReturnValue({ ready: true, status: "authenticated", data: { user: { id: "seller-1" } } });
  mocks.list.mockResolvedValue({ items: makeOwnedItems(), limit: 20, hasMore: false, nextCursor: null });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketOwnedResourcesPage 상태·검색 URL 필터 및 CSV 내보내기", () => {
  it("buildOwnedReleasesCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const items = makeOwnedItems();
    items[0] = {
      ...items[0]!,
      resource: { ...items[0]!.resource, name: "=CMD()", packageId: "@pkg/evil" },
    };

    const csv = buildOwnedReleasesCsv(items);
    expect(csv.startsWith("\uFEFFresourceId,packageId,name,kind,license")).toBe(true);
    expect(csv).toContain("res-listed,'@pkg/evil,'=CMD()");
  });

  it("공개 상태·검색어 URL 파라미터로 목록을 필터링하고 초기화한다", async () => {
    render(
      <MemoryRouter initialEntries={["/market/owned"]}>
        <MarketOwnedResourcesPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "펜선 브러시 팩" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "고성 배경 세트" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("market-owned-filter-unlisted"));
    expect(screen.getByTestId("owned-route").textContent).toBe("/market/owned?state=unlisted");
    expect(screen.getByRole("heading", { name: "고성 배경 세트" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "펜선 브러시 팩" })).toBeNull();

    fireEvent.change(screen.getByTestId("market-owned-search"), { target: { value: "없는패키지" } });
    expect(screen.getByText("선택한 필터와 일치하는 게시 소재가 없어요")).toBeTruthy();

    fireEvent.click(screen.getByTestId("market-owned-filter-reset"));
    expect(screen.getByTestId("owned-route").textContent).toBe("/market/owned");
    expect(screen.getByRole("heading", { name: "펜선 브러시 팩" })).toBeTruthy();
  });

  it("게시 소재 CSV 버튼이 UTF-8 CSV 다운로드를 실행한다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:owned-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/market/owned"]}>
        <MarketOwnedResourcesPage />
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "펜선 브러시 팩" });
    openMore();
    const csvBtn = screen.getByRole("menuitem", { name: "CSV 받기" });
    expect(csvBtn.className).toContain("more-menu__item");
    fireEvent.click(csvBtn);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("소재 종류 URL 필터(?kind=)와 행 미리보기 다이얼로그가 정상 동작한다", async () => {
    render(
      <MemoryRouter initialEntries={["/market/manage"]}>
        <MarketOwnedResourcesPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "펜선 브러시 팩" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "고성 배경 세트" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("market-owned-kind-palette"));
    expect(screen.getByTestId("owned-route").textContent).toBe("/market/manage?kind=palette");
    expect(screen.getByRole("heading", { name: "고성 배경 세트" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "펜선 브러시 팩" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "미리보기 · 고성 배경 세트" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});
