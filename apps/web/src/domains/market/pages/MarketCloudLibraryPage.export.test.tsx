// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildCloudLibraryCsv } from "../models/market-cloud-library-csv";
import { MarketCloudLibraryPage } from "./MarketCloudLibraryPage";
import type { CreatorMarketplaceCloudLibraryItem } from "@/shared/lib/creator-marketplace-cloud-library-contract";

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

function makeCloudItem(name: string, newer = true): CreatorMarketplaceCloudLibraryItem {
  return {
    id: `lib-${name}`,
    logicalPackId: `community:${"a".repeat(64)}`,
    packageId: `pack/${name}`,
    name,
    kind: "brush",
    membership: "active",
    addedAt: "2026-10-01T00:00:00Z",
    archivedAt: null,
    addedFrom: {
      releaseId: "123e4567-e89b-42d3-a456-426614174001",
      resourceVersion: "1.0.0",
      releaseOrdinal: 1,
      manifestHash: "1".repeat(64),
    },
    confirmation: { state: "none" },
    catalog: {
      state: "available",
      head: {
        id: "123e4567-e89b-42d3-a456-426614174002",
        name,
        kind: "brush",
        resourceVersion: newer ? "2.0.0" : "1.0.0",
        minimumStudioVersion: "0.1.0",
        releaseOrdinal: newer ? 2 : 1,
        manifestHash: newer ? "2".repeat(64) : "1".repeat(64),
      },
    },
    updateState: "no-account-confirmation",
  };
}

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="cloud-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  vi.resetAllMocks();
  api.session.mockReturnValue({ data: { user: { id: "acc-1" } }, ready: true, status: "authenticated" });
  api.list.mockResolvedValue({
    items: [makeCloudItem("업데이트브러시", true), makeCloudItem("고정브러시", false)],
    nextCursor: null,
    hasMore: false,
    limit: 50,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketCloudLibraryPage URL 딥링크·44px 규격·CSV 내보내기", () => {
  it("buildCloudLibraryCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const item = makeCloudItem("=SUM(1,2)", true);
    const csv = buildCloudLibraryCsv([{ ...item, packageId: "@pack/evil" }]);

    expect(csv.startsWith("\uFEFFid,packageId,name,kind,membership")).toBe(true);
    expect(csv).toContain(`,'@pack/evil,"'=SUM(1,2)",brush,active,1.0.0,2.0.0,true`);
  });

  it("?newer=1 초기 딥링크를 반영하고 탭 전환 시 URL 쿼리를 동기화한다", async () => {
    render(
      <MemoryRouter initialEntries={["/market/library?newer=1"]}>
        <MarketCloudLibraryPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "업데이트브러시" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "고정브러시" })).toBeNull();

    const newerBtn = screen.getByRole("button", { name: /새 릴리스 있는 소재만/ });
    expect(newerBtn.className).toContain("min-h-11");
    expect(newerBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("tab", { name: "보관됨" }));
    expect(screen.getByTestId("cloud-route").textContent).toBe("/market/library?view=archived");
  });

  it("보유 소재 CSV 저장 버튼을 클릭하면 UTF-8 CSV 다운로드를 실행한다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cloud-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/market/library"]}>
        <MarketCloudLibraryPage />
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { name: "업데이트브러시" });
    openMore();
    const csvItem = screen.getByRole("menuitem", { name: "CSV 받기" });
    expect(csvItem.className).toContain("more-menu__item");
    fireEvent.click(csvItem);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
