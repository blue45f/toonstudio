// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildStudioPublishPreflightInput } from "../runtime-leaves/studio-publish-preflight-input";
import { validateStudioPublishPreflight } from "../studio-publish-preflight";
import { analyzeStudioScrollRhythm } from "../studio-scroll-rhythm";
import { StudioScrollPreviewPanel, type ScrollPreviewPage } from "../StudioScrollPreviewPanel";
import { extractMobileScrollCutsFromPages } from "./studio-mobile-scroll-cut-adapter";
import { ReaderPreviewPanel } from "./ReaderPreviewPanel";

import type { PageState } from "../project/page-state";

vi.mock("../StudioPageThumbnails", () => ({
  StudioPageThumbnail: ({ page }: { page: { id: string } }) => <div data-page-thumbnail={page.id} />,
}));
vi.mock("../studio-scroll-rhythm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../studio-scroll-rhythm")>();
  return { ...actual, analyzeStudioScrollRhythm: vi.fn(actual.analyzeStudioScrollRhythm) };
});

// jsdom에는 스크롤이 없다. 열릴 때 지금 페이지로 옮기는 호출만 받아 준다.
Element.prototype.scrollIntoView = vi.fn();

afterEach(() => {
  cleanup();
  vi.mocked(analyzeStudioScrollRhythm).mockClear();
});

/** 같은 원고를 폭만 `scale`배로 키운 페이지. 독자에게는 똑같이 보인다. */
const page = (id: string, scale = 1): ScrollPreviewPage => ({
  id, name: id, bg: "#ffffff", bgGrad: null, canvasH: 2560 * scale, ...(scale === 1 ? {} : { canvasW: 720 * scale }),
  elements: [
    { id: `${id}-f1`, type: "frame", x: 24 * scale, y: 80 * scale, width: 672 * scale, height: 900 * scale },
    { id: `${id}-b1`, type: "bubble", x: 60 * scale, y: 160 * scale, width: 200 * scale, height: 120 * scale, text: "안녕" },
    { id: `${id}-d1`, type: "draw", points: [0, 1300 * scale, 100 * scale, 1500 * scale] },
    { id: `${id}-f2`, type: "frame", x: 24 * scale, y: 1700 * scale, width: 672 * scale, height: 700 * scale },
  ] as unknown as ScrollPreviewPage["elements"],
});
const boxes = () => [...document.querySelectorAll("[data-page-thumbnail]")].map((thumbnail) => (thumbnail.parentElement as HTMLElement).style.aspectRatio);

describe("폭이 다른 페이지의 미리보기", () => {
  it("스크롤 미리보기와 독자 미리보기의 칸이 원고와 같은 비율이다", () => {
    const pages = [page("usual"), page("wide", 2)];
    render(<StudioScrollPreviewPanel open onClose={vi.fn()} pages={pages} currentPageId="usual" />);
    expect(boxes()).toEqual(["720 / 2560", "1440 / 5120"]);
    cleanup();
    render(<ReaderPreviewPanel open onClose={vi.fn()} pages={pages} currentPageId="usual" />);
    expect(boxes()).toEqual(["720 / 2560", "1440 / 5120"]);
  });

  it("같은 원고는 폭이 달라도 화면 수와 여백, 컷 길이가 같게 나온다", () => {
    const measure = (source: ScrollPreviewPage) => analyzeStudioScrollRhythm([source], { viewportHeightPx: 1280, pageGapPx: 24 });
    expect(measure(page("p", 2))).toEqual(measure(page("p")));
    expect(measure(page("p")).pages[0]?.screenCount).toBe(2);
    expect(extractMobileScrollCutsFromPages([page("a", 2), page("b")])).toEqual(extractMobileScrollCutsFromPages([page("a"), page("b")]));
  });

  it("독자 미리보기는 기기 화면을 원고 길이로 바꿔 화면 수를 센다", async () => {
    render(<ReaderPreviewPanel open onClose={vi.fn()} pages={[page("usual")]} currentPageId="usual" />);
    const summary = [...document.querySelectorAll("summary")].find((element) => element.textContent?.includes("리듬 띠"))!;
    const details = summary.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await waitFor(() => expect(analyzeStudioScrollRhythm).toHaveBeenCalled());
    const options = vi.mocked(analyzeStudioScrollRhythm).mock.calls.at(-1)![1]!;
    // 390×844 기기에서 폭 720인 원고는 한 화면에 844 × 720 ÷ 390만큼 보인다.
    expect(options.viewportHeightPx).toBeCloseTo((844 * 720) / 390, 3);
    expect(options.pageGapPx).toBeCloseTo((24 * 720) / 390, 3);
  });
});

describe("폭이 다른 페이지의 게시 전 검사", () => {
  it("실제 폭을 넘겨서, 폭이 섞이면 알려 준다", () => {
    const source = (id: string, canvasW?: number) => ({ id, elements: [], bg: "#fff", bgGrad: null, canvasH: 1600, ...(canvasW ? { canvasW } : {}) }) as PageState;
    const check = (pages: PageState[]) => {
      const input = buildStudioPublishPreflightInput({ title: "제목", tagsText: "", publishAiUsage: "none", publishAiDisclosure: "", commentThreads: [] } as never, [], pages);
      return { widths: input.pages.map(({ images }) => images[0]?.width), codes: validateStudioPublishPreflight(input, "webtoon").issues.map(({ code }) => code) };
    };
    const mixed = check([source("a"), source("b", 1200)]);
    expect(mixed.widths).toEqual([720, 1200]);
    expect(mixed.codes).toContain("IMAGE_WIDTHS_INCONSISTENT");
    expect(check([source("a", 1200), source("b", 1200)]).codes).not.toContain("IMAGE_WIDTHS_INCONSISTENT");
  });
});
