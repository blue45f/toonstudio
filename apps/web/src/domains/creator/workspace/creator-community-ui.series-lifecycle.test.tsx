// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { CreateSeriesPage } from "../CreateSeriesPage";
import { SeriesForm, WorkCard } from "../creator-community-ui";
import { AppApiError } from "@/platform/api-error";
import type { WorkSummary } from "@/platform/creator-client";

const creatorClient = vi.hoisted(() => ({
  createSeries: vi.fn(),
  getSeries: vi.fn(),
  updateSeries: vi.fn(),
}));

vi.mock("@/platform/creator-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/platform/creator-client")>(),
  ...creatorClient,
}));

const SAVED_SERIES = {
  id: "series-1",
  title: "별빛 탐정단",
  description: "다음 시즌 준비 중",
  cover: "",
  tags: ["미스터리"],
  status: "hiatus" as const,
  showcaseEnabled: true,
  author: { id: "user-1", name: "작가", avatar: "#123456" },
  episodes: 7,
  views: 120,
  likes: 12,
  latestEpisodeAt: "2026-09-01T00:00:00.000Z",
  isOwner: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-09-17T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  creatorClient.createSeries.mockResolvedValue(SAVED_SERIES);
  creatorClient.updateSeries.mockResolvedValue(SAVED_SERIES);
});

describe("공개 작품 카드의 목록 복귀 문맥", () => {
  it("공개 작품 ID로만 복귀 키를 표시하고 목적지·제목·작가를 유지한다", () => {
    const work: WorkSummary = {
      id: "public-work", title: "별빛 기록", description: "공개 작품", cover: "/covers/public-work.webp", tags: [],
      format: "upload", titleId: null, status: "published",
      author: { id: "public-author", name: "별빛 작가", avatar: "" },
      likes: 0, comments: 0, views: 0, liked: false, createdAt: "2026-11-12T00:00:00Z",
    };
    const { container } = render(<MemoryRouter><WorkCard work={work} /></MemoryRouter>);
    const link = container.querySelector("a");
    expect(link?.dataset.routeReturnFocus).toBe("work:public-work");
    expect(link?.getAttribute("href")).toBe("/showcase/work/public-work");
    expect(link?.textContent).toContain("별빛 기록");
    expect(link?.textContent).toContain("별빛 작가");
  });
});

describe("공개 시리즈의 조회 복구", () => {
  const renderSeries = () => render(
    <MemoryRouter initialEntries={["/showcase/series/series-1"]}>
      <Routes><Route path="/showcase/series/:id" element={<CreateSeriesPage />} /></Routes>
    </MemoryRouter>,
  );

  it("오류 문구에 404가 없어도 HTTP 상태로 찾을 수 없음 화면을 연다", async () => {
    creatorClient.getSeries.mockRejectedValue(new AppApiError("시리즈를 찾을 수 없습니다.", { kind: "not_found", status: 404 }));
    renderSeries();

    expect(await screen.findByRole("heading", { name: "페이지를 찾을 수 없어요" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "재시도" })).toBeNull();
  });

  it("일시적인 서버 오류에서는 같은 시리즈를 다시 조회할 수 있다", async () => {
    creatorClient.getSeries.mockRejectedValue(new AppApiError("잠시 뒤 다시 시도해 주세요.", { kind: "capability_unavailable", status: 503 }));
    renderSeries();

    expect((await screen.findByRole("alert")).textContent).toContain("시리즈를 불러오지 못했어요.");
    fireEvent.click(screen.getByRole("button", { name: "재시도" }));
    await waitFor(() => expect(creatorClient.getSeries).toHaveBeenCalledTimes(2));
  });
});

describe("SeriesForm lifecycle controls", () => {
  it("lets a creator start a series in hiatus without coercing it to ongoing", async () => {
    const onSaved = vi.fn();
    render(<SeriesForm onSaved={onSaved} onCancel={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("시리즈 제목"), {
      target: { value: "별빛 탐정단" },
    });
    fireEvent.change(screen.getByLabelText("시리즈 소개"), {
      target: { value: "다음 시즌 준비 중" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "휴재" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "가상 전시관에 시리즈 배치" }));
    fireEvent.click(screen.getByRole("button", { name: "시리즈 만들기" }));

    await waitFor(() => expect(creatorClient.createSeries).toHaveBeenCalledWith({
      title: "별빛 탐정단",
      description: "다음 시즌 준비 중",
      tags: [],
      status: "hiatus",
      showcaseEnabled: true,
    }));
    expect(onSaved).toHaveBeenCalledWith(SAVED_SERIES);
  });

  it("restores a hiatus series to ongoing explicitly", async () => {
    const onSaved = vi.fn();
    render(
      <SeriesForm
        initial={SAVED_SERIES}
        onSaved={onSaved}
        onCancel={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("radio", { name: "휴재" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect((screen.getByRole("checkbox", { name: "가상 전시관에 시리즈 배치" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "연재중" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "가상 전시관에 시리즈 배치" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(creatorClient.updateSeries).toHaveBeenCalledWith(
      "series-1",
      expect.objectContaining({ status: "ongoing", showcaseEnabled: false }),
    ));
    expect(onSaved).toHaveBeenCalledWith(SAVED_SERIES);
  });
});
