// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkCommunityPanel } from "./CreateWorkPageSections";
import { PublishingEmptyArt } from "./PublishingEmptyArt";
import { SeriesCreateEntry } from "./SeriesCreateEntry";

import { useApp } from "@/shared/lib/store";
import type { WorkDetail } from "@/platform/creator-client";

const creatorClient = vi.hoisted(() => ({
  listSeries: vi.fn().mockResolvedValue([]),
  listChallenges: vi.fn().mockResolvedValue([]),
  updateWork: vi.fn(),
  listComments: vi.fn().mockResolvedValue([]),
  postComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComment: vi.fn(),
  toggleCommentLike: vi.fn(),
}));

vi.mock("@/platform/creator-client", () => creatorClient);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  useApp.setState({ userId: null });
});

describe("PublishingEmptyArt", () => {
  it.each(["storyboard", "publish"] as const)("%s 빈 상태는 신규 이미지 요청 없이 내장 아이콘을 즉시 제공한다", (kind) => {
    const view = render(<PublishingEmptyArt kind={kind} />);
    expect(view.container.querySelector("img")).toBeNull();
    const fallback = view.container.querySelector(`[data-publishing-empty-art-fallback="${kind}"]`);
    expect(fallback?.getAttribute("aria-hidden")).toBe("true");
    expect(fallback?.className).toContain("size-11");
    expect(fallback?.querySelector("svg")).not.toBeNull();
  });
});

describe("출판 온보딩·빈 상태 카드 연결", () => {
  it("SeriesCreateEntry는 내장 출판 아이콘과 1줄 안내, 44px 터치 버튼을 제공한다", () => {
    render(
      <MemoryRouter>
        <SeriesCreateEntry onCreated={vi.fn()} />
      </MemoryRouter>,
    );
    const entry = document.querySelector('[data-series-create-entry="true"]');
    expect(entry?.querySelector("img")).toBeNull();
    expect(entry?.querySelector('[data-publishing-empty-art-fallback="publish"]')?.getAttribute("aria-hidden")).toBe("true");

    const primary = screen.getByRole("button", { name: "연재 시작 마법사" });
    const secondary = screen.getByRole("button", { name: "새 시리즈 만들기" });
    expect(primary.className).toContain("min-h-11");
    expect(primary.className).toContain("[word-break:keep-all]");
    expect(secondary.className).toContain("min-h-11");
  });

  it("WorkCommunityPanel은 만든 시리즈가 없을 때 내장 출판 아이콘과 시리즈 만들기 링크를 보여 준다", async () => {
    useApp.setState({ userId: "author-1" });
    const work = {
      id: "w-1",
      seriesId: null,
      seriesTitle: null,
      challengeId: null,
      challengeTitle: null,
      revision: 1,
    } as unknown as WorkDetail;

    render(
      <MemoryRouter>
        <WorkCommunityPanel work={work} onUpdated={vi.fn()} />
      </MemoryRouter>,
    );

    const toggle = screen.getByRole("button", { name: /연재·챌린지 설정/u });
    expect(toggle.className).toContain("min-h-11");
    fireEvent.click(toggle);

    expect(await screen.findByText("아직 만든 시리즈가 없어요.")).toBeTruthy();
    const emptyBlock = document.querySelector('[data-work-empty-series="true"]');
    expect(emptyBlock?.querySelector("img")).toBeNull();
    expect(emptyBlock?.querySelector('[data-publishing-empty-art-fallback="publish"]')?.getAttribute("aria-hidden")).toBe("true");

    const createSeriesLink = screen.getByRole("link", { name: "시리즈 만들기" });
    expect(createSeriesLink.getAttribute("href")).toBe("/showcase?tab=series");
    expect(createSeriesLink.className).toContain("min-h-11");
  });
});
