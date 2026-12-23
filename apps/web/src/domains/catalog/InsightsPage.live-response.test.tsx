// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getInsightsData } from "@/shared/lib/server/insights";

import { completeInsights, isEmptyInsights, serializeInsightsBomCsv, summarizeInsights } from "./insights-data";
import type { InsightsResponse } from "./insights-data";
import { InsightsPage } from "./InsightsPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** 운영 서버(/api/insights)가 보내는 묶음만 담은 응답. */
const live: InsightsResponse = {
  distTotal: [10, 20, 70, 300, 600],
  generatedAt: "2026-12-22T12:38:14.209Z",
  genreRows: [
    { count: 15415, genre: "판타지", rating: 4.41 },
    { count: 12179, genre: "드라마", rating: 4.61 },
    { count: 98, genre: "게임판타지", rating: 0 },
  ],
  source: "server-catalog",
  tags: Array.from({ length: 14 }, (_, index) => ({ count: 3526 - index, tag: `태그${index}` })),
  topGenre: { count: 15415, genre: "판타지", rating: 4.41 },
  total: 60234,
};

function show(data: InsightsResponse) {
  resource.read.mockReturnValue({ data, loading: false, error: null, reload: resource.reload });
  return render(<MemoryRouter initialEntries={["/insights"]}><InsightsPage /></MemoryRouter>);
}

describe("일부 묶음만 온 통계", () => {
  it("받은 장르·태그·평점은 막대로 보이고 받지 못한 묶음은 통째로 감춘다", () => {
    const { container } = show(live);
    expect(screen.getByRole("heading", { name: "장르 분포 & 평균 평점" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "독자 코드 TOP" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "전체 평점 분포" })).toBeTruthy();
    for (const name of ["웹툰 vs 웹소설", "원작 → 웹툰 파이프라인", "플랫폼 지형도", "연도별 신작 추이", "가격 모델 분포", "급상승 신호 상위작", "완독률 상위작"]) {
      expect(screen.queryByRole("heading", { name })).toBeNull();
    }
    expect(screen.queryByText("연재 플랫폼")).toBeNull();
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/u);
    // 평점이 없는 장르에 0점을 붙이지 않는다.
    expect(container.textContent).not.toContain("★ 0.00");
    expect(screen.queryByText(/트렌드, 완독률, 몰입 지수는 추정값/)).toBeNull();
  });

  it("핵심 지표에는 받은 값만 그린다", () => {
    show(live);
    const hud = screen.getByTestId("insights-executive-audiovisual-hud");
    expect(hud.textContent).toContain("4점+ 호평90%");
    expect(hud.textContent).not.toContain("웹툰 비중");
    expect(hud.textContent).not.toContain("원작 웹툰화");
    expect(hud.textContent).not.toContain("0%0%");
    fireEvent.click(screen.getByTestId("insights-voice-brief-btn"));
  });

  it("CSV와 요약에도 받지 못한 수치를 적지 않는다", () => {
    const view = completeInsights(live);
    const csv = serializeInsightsBomCsv(view);
    expect(csv.split("\n")).toHaveLength(4);
    expect(csv).toContain("Genre,판타지,15415,4.41");
    expect(csv).not.toMatch(/Platform|Medium/u);
    expect(summarizeInsights(view)).toBe([
      "[ToonStudio 작품 트렌드 요약] 총 60234작 · 3개 장르",
      "- 최다 장르: 판타지 (15415작) / 최고 평점 장르: 드라마 (4.61)",
      "- 가중 평균 평점: 4.46",
    ].join("\n"));
  });

  it("빈 응답은 0건으로 지어내지 않고 빈 상태를 보인다", () => {
    const view = completeInsights({});
    expect(view).toMatchObject({ total: null, medium: null, platforms: null, years: null, ratings: null, pricing: null, adaptation: null });
    expect(isEmptyInsights(view)).toBe(true);
    show({});
    expect(screen.getByRole("heading", { name: "아직 집계할 작품이 없어요" })).toBeTruthy();
  });

  it("모든 묶음이 오면 서버 계산과 같은 평점 값을 쓴다", async () => {
    const full = await getInsightsData();
    const view = completeInsights({ ...full, distTotal: [0, 0, 0, 1, 3] });
    expect(view.ratings).toEqual({ dist: [0, 0, 0, 1, 3], sum: 4, average: 4.75, fourPlusPct: 100 });
    expect(view.hasEstimates).toBe(true);
  });
});
