// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Title } from "@/shared/lib/types";
import { useI18n } from "@/shared/lib/i18n-core";

import { TitleReaderPage } from "./TitleReaderPage";
import {
  buildTitleReaderEpisodesCsv,
  escapeTitleReaderCsvCell,
  parseReaderComfortSearch,
} from "./title-reader-csv";

const resource = vi.hoisted(() => ({
  loading: false,
  error: null as string | null,
  notFound: false,
  data: null as unknown,
  reload: vi.fn(),
}));
vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ ...resource }),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => null,
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => null,
}));
vi.mock("@/platform/environment/use-app-config", () => ({
  useAppConfig: () => ({ showAvailability: true }),
}));

function sampleTitle(): Title {
  return {
    id: "t-reader-1",
    slug: "mist-line",
    type: "webtoon",
    title: "안개선",
    author: "한작가",
    genres: ["드라마"],
    tags: [],
    synopsis: "줄거리",
    cover: ["oklch(0.45 0.14 260)", "oklch(0.28 0.1 290)"],
    status: "ongoing",
    ageRating: "15",
    releaseYear: 2025,
    updateDays: ["화", "금"],
    availability: [],
    stats: {
      views: 1000,
      likes: 100,
      bookmarks: 50,
      ratingAvg: 9.5,
      ratingCount: 20,
      ratingDist: [0, 0, 2, 8, 90],
      rankDelta: 0,
      trendingScore: 70,
      completionRate: 80,
      bingeIndex: 75,
    },
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  resource.data = { title: sampleTitle(), episodes: [{ number: 1 }, { number: 2 }] };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TitleReaderPage CSV & URL comfort override", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 적용해 회차 목록 CSV를 생성하고 URL 보기 설정을 파싱한다", () => {
    expect(escapeTitleReaderCsvCell("=SUM(1,2)")).toBe('"\'=SUM(1,2)"');
    expect(parseReaderComfortSearch("?theme=sepia&width=wide")).toEqual({
      theme: "sepia",
      width: "wide",
    });
    const csv = buildTitleReaderEpisodesCsv({
      title: sampleTitle(),
      currentEpisode: 2,
      publishedEpisodes: [1, 2],
      theme: "sepia",
      width: "wide",
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("작품슬러그,작품명,작가");
    expect(csv).toContain("mist-line,안개선,한작가,ongoing,화·금,2,current,sepia,wide");
  });

  it("쿼리 파라미터의 배경 톤·폭을 반영하고 44px 이상 회차 목록 CSV 및 링크 복사 버튼을 제공한다", () => {
    const createObjectURL = vi.fn(() => "blob:reader-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const { container } = render(
      <MemoryRouter initialEntries={["/title/mist-line/read/2?theme=sepia&width=wide"]}>
        <Routes>
          <Route path="/title/:slug/read/:episode" element={<TitleReaderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const root = container.querySelector("[data-reader-theme]");
    expect(root?.getAttribute("data-reader-theme")).toBe("sepia");
    expect(root?.getAttribute("data-reader-width")).toBe("wide");

    fireEvent.click(screen.getByRole("button", { name: "보기 설정" }));
    const exportBtn = screen.getByTestId("title-reader-export-csv");
    const copyBtn = screen.getByTestId("title-reader-copy-link");
    expect(exportBtn.className).toMatch(/min-h-1[12]/);
    expect(copyBtn.className).toMatch(/min-h-1[12]/);

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
