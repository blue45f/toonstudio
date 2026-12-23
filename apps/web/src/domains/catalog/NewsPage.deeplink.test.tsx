// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NewsPage } from "./NewsPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));

function LocationProbe() {
  const loc = useLocation();
  return <span data-testid="news-location">{`${loc.pathname}${loc.search}`}</span>;
}

const SAMPLE_NEWS = [
  {
    title: "영상화 드라마 제작 확정 소식",
    source: "toon.example",
    url: "https://news.example/adaptation/1",
    date: "2026-10-01T00:00:00.000Z",
    category: "adaptation" as const,
    related: [{ slug: "sunken-library", title: "침수 도서관" }],
  },
  {
    title: "영상화 일반 인터뷰 소식",
    source: "toon.example",
    url: "https://news.example/adaptation/2",
    date: "2026-10-01T00:00:00.000Z",
    category: "adaptation" as const,
  },
  {
    title: "산업 동향 리포트",
    source: "toon.example",
    url: "https://news.example/industry/1",
    date: "2026-10-01T00:00:00.000Z",
    category: "industry" as const,
  },
];

beforeEach(() => {
  resource.read.mockReturnValue({
    data: { items: SAMPLE_NEWS, generatedAt: "2026-10-02T09:00:00.000Z" },
    loading: false,
    error: null,
    reload: resource.reload,
  });
});

afterEach(cleanup);

describe("NewsPage 딥링크 쿼리 동기화 및 수록 작품 연결 필터", () => {
  it("?cat=&withWorks=1 쿼리를 복원하고 수록 작품 연결 필터와 링크 복사를 동작시킨다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/news?cat=adaptation"]}>
        <NewsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const list = () => within(screen.getByRole("list", { name: "소식 목록" })).getAllByRole("listitem");
    expect(list()).toHaveLength(2);
    // 단일 role="status" 계약 유지 확인
    expect(screen.getAllByRole("status")).toHaveLength(1);

    const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    openMore();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "작품 소식만" }));

    expect(list()).toHaveLength(1);
    expect(screen.getByTestId("news-location").textContent).toBe("/news?cat=adaptation&withWorks=1");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "링크 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("/news?cat=adaptation&withWorks=1");

    // 메뉴에 숨은 거르기가 켜져 있으면 목록 위에 보이고, 그 자리에서 끌 수 있다.
    const clear = screen.getByRole("button", { name: "작품 소식만 보기 끄기" });
    expect(clear.className).toContain("min-h-11");
    fireEvent.click(clear);
    expect(list()).toHaveLength(2);
    expect(screen.getByTestId("news-location").textContent).toBe("/news?cat=adaptation");
  });
});
