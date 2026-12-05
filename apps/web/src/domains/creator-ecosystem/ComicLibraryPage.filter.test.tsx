// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComicLibraryPage } from "./ComicLibraryPage";

const mocks = vi.hoisted(() => ({
  userId: "reader-1" as string | null,
  apiGet: vi.fn(),
}));

vi.mock("@/platform/api", () => ({
  api: {
    get: mocks.apiGet,
    put: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  getApiErrorMessage: async (_cause: unknown, fallback: string) => fallback,
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: mocks.userId }),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="comic-lib-location">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userId = "reader-1";
  mocks.apiGet.mockImplementation(async (url: string) => {
    if (url === "/creator-ecosystem/library/me") {
      return {
        items: [
          {
            id: "b1", isbn13: "9788901000001", title: "소장 완독본", creator: "작가A", publisher: "출판A",
            volumeLabel: "1권", coverUrl: "", ownershipStatus: "owned", readStatus: "read",
            editionType: "standard", lentTo: "", notes: "", sourceProvider: "kakao",
            sourceUrl: "", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z",
          },
          {
            id: "b2", isbn13: "9788901000002", title: "구매예정 미독본", creator: "작가B", publisher: "출판B",
            volumeLabel: "2권", coverUrl: "", ownershipStatus: "wanted", readStatus: "unread",
            editionType: "limited", lentTo: "", notes: "", sourceProvider: "kakao",
            sourceUrl: "", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z",
          },
        ],
      };
    }
    throw new Error(`unexpected url: ${url}`);
  });
});

afterEach(cleanup);

describe("ComicLibraryPage 책장 상태 필터·요약 배지·CSV 내보내기", () => {
  it("책장 소장·완독 요약 배지를 집계하고 ?shelfRead=&shelfOwn= 필터와 CSV 내보내기를 동작시킨다", async () => {
    render(
      <MemoryRouter initialEntries={["/ecosystem/library"]}>
        <ComicLibraryPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("소장 완독본")).toBeTruthy();
    expect(screen.getByTestId("comic-shelf-summary").textContent).toContain("총 2권 · 소장 1 · 완독 1");

    const readBtn = screen.getByTestId("comic-shelf-read-read");
    expect(readBtn.className).toContain("min-h-11");
    fireEvent.click(readBtn);

    expect(screen.getByText("소장 완독본")).toBeTruthy();
    expect(screen.queryByText("구매예정 미독본")).toBeNull();
    expect(screen.getByTestId("comic-lib-location").textContent).toBe("/ecosystem/library?shelfRead=read");

    const csvBtn = screen.getByTestId("comic-library-export-csv-btn");
    fireEvent.click(csvBtn);
    expect(csvBtn.textContent).toContain("CSV 준비됨");
  });
});
