// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { useToastStore } from "@/shared/lib/toast-store";
import { PromotionBoardPage } from "./PromotionBoardPage";

vi.mock("./use-promotion-feed", () => ({
  usePromotionFeed: () => ({
    page: { items: [], hasMore: false, canModerate: false },
    loading: false,
    moreLoading: false,
    error: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
  }),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="promotion-url">{loc.pathname}{loc.search}</output>;
}

beforeEach(() => {
  act(() => {
    useI18n.getState().setLang("ko");
  });
});

afterEach(cleanup);

function openMore() { fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" }); }

describe("PromotionBoardPage 활성 필터 칩 개별 해제 및 홍보관 링크 복사", () => {
  it("?stage=amateur&kind=trailer&q=우주 진입 시 각 필터 칩을 개별 해제하고 44px(min-h-11) 링크 복사를 지원한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/community/promote?stage=amateur&kind=trailer&q=%EC%9A%B0%EC%A3%BC"]}>
        <PromotionBoardPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const bar = screen.getByTestId("promotion-active-filter-bar");
    expect(bar).toBeTruthy();

    const removeQueryBtn = screen.getByTestId("promotion-remove-chip-q");
    const removeStageBtn = screen.getByTestId("promotion-remove-chip-stage");

    expect(removeQueryBtn.className).toContain("min-h-11");
    expect(removeStageBtn.className).toContain("min-h-11");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "홍보관 링크 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("stage=amateur");
    await waitFor(() => expect(useToastStore.getState().toasts.map((item) => item.message)).toContain("홍보관 링크 복사됨"));

    fireEvent.click(removeQueryBtn);
    const afterQuery = new URL(screen.getByTestId("promotion-url").textContent ?? "", "http://localhost");
    expect(afterQuery.searchParams.has("q")).toBe(false);
    expect(afterQuery.searchParams.get("stage")).toBe("amateur");
    expect(afterQuery.searchParams.get("kind")).toBe("trailer");
    expect((screen.getByLabelText("작품명·제목·태그 검색") as HTMLInputElement).value).toBe("");

    act(() => {
      useI18n.getState().setLang("en");
    });
    expect(screen.getByTestId("promotion-active-filter-bar").textContent).not.toMatch(/[가-힣]/u);
  });
});
