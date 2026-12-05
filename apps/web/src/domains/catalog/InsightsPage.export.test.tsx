// @vitest-environment jsdom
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

    const copyBtn = screen.getByTestId("insights-copy-summary-btn");
    const csvBtn = screen.getByTestId("insights-export-csv-btn");
    const bridgeLink = screen.getByTestId("insights-open-data-bridge");
    expect(copyBtn.className).toContain("min-h-11");
    expect(csvBtn.className).toContain("min-h-11");
    expect(bridgeLink.getAttribute("href")).toBe("/research/open-data");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("로맨스판타지");
    expect(writeText.mock.calls[0]?.[0]).toContain("추정값(≈)");

    fireEvent.click(csvBtn);
    expect(csvBtn.textContent).toContain("CSV 준비됨");
  });
});
