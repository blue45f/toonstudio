// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SeriesPublishingPanel } from "./SeriesPublishingPanel";

const mocks = vi.hoisted(() => ({
  getSeries: vi.fn(),
  listScheduledPublications: vi.fn(),
  getSeriesStats: vi.fn(),
  updateSeries: vi.fn(),
  cancelScheduledPublication: vi.fn(),
}));

vi.mock("@/platform/creator-client", () => ({
  getSeries: mocks.getSeries,
  updateSeries: mocks.updateSeries,
}));

vi.mock("@/platform/creator-self-publishing-client", () => ({
  cancelScheduledPublication: mocks.cancelScheduledPublication,
  getSeriesStats: mocks.getSeriesStats,
  listScheduledPublications: mocks.listScheduledPublications,
}));

const SERIES = {
  id: "series-1",
  title: "별빛의 여행",
  description: "",
  cover: "",
  tags: [],
  status: "ongoing",
  showcaseEnabled: false,
  author: { id: "owner-1", name: "작가", avatar: "" },
  episodes: 2,
  views: 15,
  likes: 3,
  latestEpisodeAt: "2026-12-01T10:00:00.000Z",
  isOwner: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  episodeList: [],
};

const SCHEDULED = {
  seriesId: "series-1",
  seriesStatus: "ongoing",
  items: [
    {
      workId: "work-2",
      releaseId: "22222222-2222-4222-8222-222222222222",
      releaseNo: 2,
      episodeNo: 2,
      title: "두 번째 이야기",
      scheduledAt: "2026-12-03T10:00:00.000Z",
      visibility: "public",
      canonicalSlug: "ep2",
      source: "release",
    },
  ],
};

const STATS = {
  seriesId: "series-1",
  seriesStatus: "ongoing",
  episodes: [
    {
      workId: "work-1",
      episodeNo: 1,
      title: "첫 번째 이야기",
      publishedAt: "2026-12-01T10:00:00.000Z",
      views: 10,
      likes: 3,
      comments: 1,
      bookmarks: 2,
    },
  ],
  totals: { episodes: 1, views: 10, likes: 3, comments: 1, bookmarks: 2, followers: 7 },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSeries.mockResolvedValue(SERIES);
  mocks.listScheduledPublications.mockResolvedValue(SCHEDULED);
  mocks.getSeriesStats.mockResolvedValue(STATS);
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("SeriesPublishingPanel", () => {
  it("예약 목록과 회차별 통계를 함께 보여준다", async () => {
    render(<SeriesPublishingPanel seriesId="series-1" />);

    expect(await screen.findByText("2화")).toBeTruthy();
    expect(screen.getByText("릴리스 예약")).toBeTruthy();
    expect(screen.getByText("1화")).toBeTruthy();
    expect(screen.getByText("팔로워")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(mocks.getSeries).toHaveBeenCalledWith("series-1", expect.any(AbortSignal));
    expect(mocks.listScheduledPublications).toHaveBeenCalledWith("series-1", expect.any(AbortSignal));
    expect(mocks.getSeriesStats).toHaveBeenCalledWith("series-1", expect.any(AbortSignal));
  });

  it("휴재 전환 버튼이 서버 상태를 바꾸고 휴재 안내를 보여준다", async () => {
    mocks.updateSeries.mockResolvedValue({ ...SERIES, status: "hiatus" });
    render(<SeriesPublishingPanel seriesId="series-1" />);

    const toggle = await screen.findByRole("button", { name: "휴재로 전환" });
    fireEvent.click(toggle);

    await waitFor(() => {
      expect(mocks.updateSeries).toHaveBeenCalledWith("series-1", { status: "hiatus" });
    });
    expect(await screen.findByText("휴재 중이에요. 예약된 공개는 유지되지만 공개되지 않고, 새 회차 게시도 막혀 있어요. 휴재를 해제하면 다음 순회 때 예약된 회차가 공개돼요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "휴재 해제(연재 재개)" })).toBeTruthy();
  });

  it("예약 취소를 누르면 서버에 취소하고 목록에서 지운다", async () => {
    mocks.cancelScheduledPublication.mockResolvedValue({
      workId: "work-2",
      source: "release",
      state: "unpublished",
    });
    render(<SeriesPublishingPanel seriesId="series-1" />);

    const cancel = await screen.findByRole("button", { name: "예약 취소" });
    fireEvent.click(cancel);

    await waitFor(() => {
      expect(mocks.cancelScheduledPublication).toHaveBeenCalledWith("work-2");
    });
    await waitFor(() => {
      expect(screen.queryByText("2화")).toBeNull();
    });
    expect(screen.getByText("예약된 공개가 없어요. 작품 발행 패널에서 승인된 릴리스를 예약 게시해 보세요.")).toBeTruthy();
  });

  it("공개된 회차가 없으면 통계 빈 상태를 보여준다", async () => {
    mocks.getSeriesStats.mockResolvedValue({
      ...STATS,
      episodes: [],
      totals: { episodes: 0, views: 0, likes: 0, comments: 0, bookmarks: 0, followers: 0 },
    });
    render(<SeriesPublishingPanel seriesId="series-1" />);

    expect(
      await screen.findByText("아직 공개된 회차가 없어요. 첫 회차를 게시하면 회차별 통계가 여기에 쌓여요."),
    ).toBeTruthy();
  });

  it("불러오기에 실패하면 오류와 다시 불러오기를 보여준다", async () => {
    mocks.getSeriesStats.mockRejectedValue(new Error("통계 실패"));
    render(<SeriesPublishingPanel seriesId="series-1" />);

    expect(await screen.findByText("통계 실패")).toBeTruthy();
    const retry = screen.getByRole("button", { name: "다시 불러오기" });
    mocks.getSeriesStats.mockResolvedValue(STATS);
    fireEvent.click(retry);
    expect(await screen.findByText("1화")).toBeTruthy();
  });
});
