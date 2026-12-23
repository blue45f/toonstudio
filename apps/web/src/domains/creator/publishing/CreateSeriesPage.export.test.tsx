// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreateSeriesPage } from "../CreateSeriesPage";
import {
  buildSeriesEpisodesCsv,
  parseSeriesEpisodeSortOrder,
} from "./series-episodes-csv";

import type { SeriesDetail, WorkSummary } from "@/platform/creator-client";

import { copyText } from "@/shared/lib/copy-text";

const creatorClient = vi.hoisted(() => ({
  getSeries: vi.fn(),
  deleteSeries: vi.fn(),
}));

vi.mock("@/platform/creator-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/creator-client")>()),
  ...creatorClient,
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function makeEpisode(no: number, title: string): WorkSummary {
  return {
    id: `ep-${no}`,
    title,
    description: "",
    cover: "",
    tags: [],
    format: "upload",
    titleId: null,
    episodeNo: no,
    status: "published",
    author: { id: "author-1", name: "별빛 작가", avatar: "" },
    likes: no * 10,
    comments: no * 2,
    views: no * 100,
    liked: false,
    createdAt: "2026-11-15T00:00:00.000Z",
  };
}

function makeSeries(): SeriesDetail {
  return {
    id: "series-9",
    title: "새벽의 궤도",
    description: "우주 정거장 미스터리 연재작",
    cover: "",
    tags: ["SF", "미스터리"],
    status: "ongoing",
    showcaseEnabled: true,
    author: { id: "author-1", name: "별빛 작가", avatar: "" },
    episodes: 3,
    views: 600,
    likes: 60,
    latestEpisodeAt: "2026-11-20T00:00:00.000Z",
    isOwner: false,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-11-20T00:00:00.000Z",
    episodeList: [
      makeEpisode(1, "1화 출항"),
      makeEpisode(2, "2화 교신 두절"),
      makeEpisode(3, "3화 궤도 진입"),
    ],
  };
}

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="series-location">{location.pathname}{location.search}</output>;
}

async function chooseMore(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
}

describe("CreateSeriesPage episode filter, order toggle, and CSV export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses episode sort order and builds UTF-8 BOM formula-safe CSV", () => {
    expect(parseSeriesEpisodeSortOrder("desc")).toBe("desc");
    expect(parseSeriesEpisodeSortOrder(null)).toBe("asc");

    const series = makeSeries();
    series.episodeList[0] = { ...series.episodeList[0]!, title: "-수식주입 제목" };
    const csv = buildSeriesEpisodesCsv(series);
    expect(csv.startsWith("\uFEFFseriesId,seriesTitle,seriesStatus,episodeNo,")).toBe(true);
    expect(csv).toContain("'-수식주입 제목");
  });

  it("filters and reverses episodes with URL sync, copies series URL, and exports CSV", async () => {
    creatorClient.getSeries.mockResolvedValueOnce(makeSeries());

    render(
      <MemoryRouter initialEntries={["/showcase/series/series-9"]}>
        <Routes>
          <Route path="/showcase/series/:id" element={<CreateSeriesPage />} />
        </Routes>
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "새벽의 궤도" })).toBeTruthy();

    const list = screen.getByRole("list", { name: "회차 목록" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);

    const orderToggle = screen.getByTestId("series-episode-order-toggle");
    expect(orderToggle.className).toContain("min-h-11");
    fireEvent.click(orderToggle);
    expect(screen.getByTestId("series-location").textContent).toContain("order=desc");
    const reversedItems = within(screen.getByRole("list", { name: "회차 목록" })).getAllByRole("listitem");
    expect(reversedItems[0]?.textContent).toContain("3화 궤도 진입");

    const searchInput = screen.getByTestId("series-episode-search");
    fireEvent.change(searchInput, { target: { value: "교신" } });
    const filteredItems = within(screen.getByRole("list", { name: "회차 목록" })).getAllByRole("listitem");
    expect(filteredItems).toHaveLength(1);
    expect(filteredItems[0]?.textContent).toContain("2화 교신 두절");

    fireEvent.click(screen.getByTestId("series-episode-filter-reset"));
    expect(within(screen.getByRole("list", { name: "회차 목록" })).getAllByRole("listitem")).toHaveLength(3);

    await chooseMore("시리즈 주소 복사");
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(expect.stringContaining("/showcase/series/series-9")),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:series-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    await chooseMore("회차 목록 CSV");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
