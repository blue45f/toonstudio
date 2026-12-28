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
  it.each([
    ["storyboard", "/brand/atelier-editorial/atelier-spot-empty-storyboard.webp"],
    ["publish", "/brand/atelier-editorial/atelier-spot-empty-publish.webp"],
  ] as const)("%s 삽화는 1280x720 규격과 안전 폴백(onError · naturalWidth=0)을 제공한다", (kind, expectedSrc) => {
    const first = render(<PublishingEmptyArt kind={kind} />);
    const img = first.container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe(expectedSrc);
    expect(img?.getAttribute("width")).toBe("1280");
    expect(img?.getAttribute("height")).toBe("720");
    expect(img?.className).toContain("object-cover");
    expect(img?.className).toContain("outline-1");
    expect(img?.className).toContain("-outline-offset-1");
    expect(img?.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(img?.className).toContain("[[data-theme=dark]_&]:outline-white/10");

    fireEvent.error(img as HTMLImageElement);
    expect(first.container.querySelector("img")).toBeNull();
    expect(first.container.querySelector(`[data-publishing-empty-art-fallback="${kind}"]`)).not.toBeNull();
    first.unmount();

    const second = render(<PublishingEmptyArt kind={kind} />);
    const zeroWidthImg = second.container.querySelector("img") as HTMLImageElement;
    Object.defineProperty(zeroWidthImg, "naturalWidth", { configurable: true, value: 0 });
    fireEvent.load(zeroWidthImg);
    expect(second.container.querySelector("img")).toBeNull();
    expect(second.container.querySelector(`[data-publishing-empty-art-fallback="${kind}"]`)).not.toBeNull();
  });
});

describe("출판 온보딩·빈 상태 카드 연결", () => {
  it("SeriesCreateEntry는 출판 수채 삽화와 1줄 안내, 44px 터치 버튼을 제공한다", () => {
    render(
      <MemoryRouter>
        <SeriesCreateEntry onCreated={vi.fn()} />
      </MemoryRouter>,
    );
    const entry = document.querySelector('[data-series-create-entry="true"]');
    const img = entry?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-publish.webp");
    expect(img?.getAttribute("width")).toBe("1280");
    expect(img?.getAttribute("height")).toBe("720");

    const primary = screen.getByRole("button", { name: "연재 시작 마법사" });
    const secondary = screen.getByRole("button", { name: "새 시리즈 만들기" });
    expect(primary.className).toContain("min-h-11");
    expect(primary.className).toContain("[word-break:keep-all]");
    expect(secondary.className).toContain("min-h-11");
  });

  it("WorkCommunityPanel은 만든 시리즈가 없을 때 출판 삽화와 시리즈 만들기 링크를 보여 준다", async () => {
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
    const img = emptyBlock?.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-publish.webp");
    expect(img?.getAttribute("width")).toBe("1280");
    expect(img?.getAttribute("height")).toBe("720");

    const createSeriesLink = screen.getByRole("link", { name: "시리즈 만들기" });
    expect(createSeriesLink.getAttribute("href")).toBe("/showcase?tab=series");
    expect(createSeriesLink.className).toContain("min-h-11");
  });
});
