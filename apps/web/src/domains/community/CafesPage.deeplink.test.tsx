// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CafesPage } from "./CafesPage";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  getApiErrorMessage: vi.fn(async () => "오류"),
  state: { userId: null as string | null, sessionToken: null as string | null },
}));

vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: vi.fn() },
  getApiErrorMessage: mocks.getApiErrorMessage,
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
  useHydrated: () => true,
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="cafes-location">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({ items: [] });
});

afterEach(cleanup);

function openMore() { fireEvent.keyDown(screen.getAllByRole("button", { name: "더보기" })[0]!, { key: "Enter" }); }
function menuItem(name: string | RegExp) { return screen.getByRole("menuitem", { name }); }

describe("CafesPage URL 딥링크 동기화·활성 필터 칩·링크 복사", () => {
  it("공유 주소에서 복귀 정보를 제외하고 초기화 후에는 원래 복귀 정보만 남긴다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <MemoryRouter initialEntries={["/community/cafes?from=studio&sort=recent&q=ink#result"]}>
        <CafesPage />
        <LocationProbe />
      </MemoryRouter>,
    );
    await screen.findByText("조건에 맞는 커뮤니티가 없어요.");
    openMore();
    fireEvent.click(menuItem("필터 링크 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toBe(`${window.location.origin}/community/cafes?sort=recent&q=ink`);
    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    expect(screen.getByTestId("cafes-location").textContent).toBe("/community/cafes?from=studio");
    expect(screen.getByLabelText<HTMLInputElement>("커뮤니티 검색").value).toBe("");
  });

  it("?sort=&kind=&genre= URL 파라미터를 API 호출과 칩에 복원하고 원클릭 해제 및 링크 복사를 지원한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/community/cafes?sort=recent&kind=creator&genre=%ED%8C%90%ED%83%80%EC%A7%80"]}>
        <CafesPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(mocks.get).toHaveBeenCalledWith(
        "/community/cafes",
        expect.objectContaining({
          params: expect.objectContaining({ sort: "recent", kind: "creator", genre: "판타지" }),
        }),
      );
    });

    expect(screen.getByTestId("cafes-sort-recent").className).toContain("min-h-11");
    expect(screen.getByTestId("cafes-active-filters")).toBeTruthy();

    openMore();
    fireEvent.click(menuItem("필터 링크 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("sort=recent");

    fireEvent.click(screen.getByTestId("cafes-remove-genre-chip"));
    expect(screen.getByTestId("cafes-location").textContent).toBe("/community/cafes?sort=recent&kind=creator");
  });
});
