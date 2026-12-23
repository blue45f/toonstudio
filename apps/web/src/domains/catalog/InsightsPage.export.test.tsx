// @vitest-environment jsdom
import { useToastStore } from "@/shared/lib/toast-store";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { getInsightsData } from "@/shared/lib/server/insights";

import { InsightsPage } from "./InsightsPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

describe("InsightsPage 요약 복사·CSV 내보내기·연구실 브리지", () => {
  it("핵심 지표 요약 복사 시 추정값(≈) 고지를 포함하고 CSV 내보내기 및 오픈 데이터 브리지를 렌더링한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const empty = await getInsightsData();
    const genre = { genre: "로맨스판타지", count: 12, rating: 4.72 };
    const platform = PLATFORM_LIST[0]!;
    const platformRow = { id: platform.id, p: platform, count: 12 };
    const year = { label: 2026, value: 12 };
    const data = {
      ...empty,
      total: 12,
      genreRows: [genre],
      topGenre: genre,
      bestRatedGenre: genre,
      platformRows: [platformRow],
      topPlatform: platformRow,
      platformTotal: 1,
      yearPoints: [year],
      peakYear: year,
    };

    resource.read.mockReturnValue({ data, loading: false, error: null, reload: resource.reload });
    render(
      <MemoryRouter initialEntries={["/insights"]}>
        <InsightsPage />
      </MemoryRouter>,
    );

    openMenu("더보기");
    expect(screen.getByRole("menuitem", { name: "오픈 데이터 연구실" }).getAttribute("href")).toBe("/research/open-data");
    fireEvent.click(screen.getByRole("menuitem", { name: "핵심 지표 요약 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("로맨스판타지");
    expect(writeText.mock.calls[0]?.[0]).toContain("추정값(≈)");

    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "요약을 복사했어요", tone: "success" }));

    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "집계 표 CSV 저장" }));
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "CSV를 저장했어요", tone: "success" });
  });
});
