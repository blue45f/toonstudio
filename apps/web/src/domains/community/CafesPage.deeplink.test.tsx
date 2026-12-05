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

describe("CafesPage URL 딥링크 동기화·활성 필터 칩·링크 복사", () => {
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

    fireEvent.click(screen.getByTestId("cafes-copy-filter-link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("sort=recent");

    fireEvent.click(screen.getByTestId("cafes-remove-genre-chip"));
    expect(screen.getByTestId("cafes-location").textContent).toBe("/community/cafes?sort=recent&kind=creator");
  });
});
