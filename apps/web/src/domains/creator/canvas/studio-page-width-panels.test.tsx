// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../bg3d/studio-bg3d-scene-document";
import { planStudioBg3dRealtimeMergedApply } from "../bg3d/studio-bg3d-lt-apply";
import { useStudioQuickComic } from "../quick-comic-stamps/studio-quick-comic-controller";
import { resolveStudioFigmaSelectionLayoutMetrics } from "../selection/selection-transform-advanced";
import { StudioFigmaDesignPanel } from "../StudioAutolayoutDesignPanel";
import { StudioPercentGuideControls } from "../StudioPercentGuideControls";
import { bindStudioBg3dRenderedImage } from "../studio-cuttoon-editor/studio-cuttoon-bg3d-insert";

import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { El, FrameEl, ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

/** 기본 너비(720)와 다른 페이지. 인스펙터와 3D 넣기, 빠른 웹툰도 이 너비를 기준으로 삼는다. */
const WIDTH = 1200;
const HEIGHT = 1600;
const picture: ImageEl = { id: "picture", type: "image", src: "data:image/png;base64,AA==", x: 300, y: 20, width: 600, height: 300, rotation: 0 };

afterEach(cleanup);

describe(`폭 ${WIDTH}px 페이지의 인스펙터`, () => {
  it("퍼센트 가이드는 페이지 너비의 비율로 놓인다", () => {
    const onAddGuide = vi.fn();
    render(<StudioPercentGuideControls canvasWidth={WIDTH} canvasHeight={HEIGHT} disabled={false} onAddGuide={onAddGuide} />);
    fireEvent.click(screen.getByRole("button", { name: /25%/u }));
    expect(onAddGuide).toHaveBeenLastCalledWith("v", WIDTH / 4);
    fireEvent.click(screen.getByRole("button", { name: "추가" }));
    expect(onAddGuide).toHaveBeenLastCalledWith("v", WIDTH / 2);
  });

  it("길이를 «페이지 너비 %»로 볼 때 그 페이지의 너비로 나눈다", () => {
    const { container } = render(
      <StudioFigmaDesignPanel metrics={resolveStudioFigmaSelectionLayoutMetrics([picture])} pageWidth={WIDTH} onChange={vi.fn()} />,
    );
    fireEvent.click(container.querySelector('[data-studio-selection-geometry-toggle="true"]')!);
    const unit = container.querySelector('[data-inspector-control-id="selection.length-display-unit"]')!;
    try {
      fireEvent.change(unit, { target: { value: "percent" } });
      const value = (id: string) => Number(container.querySelector<HTMLInputElement>(`[data-inspector-control-id="selection.${id}"]`)?.value);
      expect([value("x"), value("width")]).toEqual([25, 50]);
    } finally {
      fireEvent.change(unit, { target: { value: "px" } });
    }
  });
});

describe(`폭 ${WIDTH}px 페이지의 3D 배경`, () => {
  const result: StudioBackground3DInsertResult = {
    kind: "separated", width: 960, height: 540, layers: [{ role: "color", pngDataUrl: picture.src, width: 960, height: 540 }], compositePngDataUrl: picture.src,
    perspectiveGuides: [], bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  };
  const center = (element: El | undefined) => { const { x, width } = element as ImageEl; return x + width / 2; };

  it("공동 편집에서도 문서 마스터에서도 페이지 가운데에 놓인다", async () => {
    const plan = planStudioBg3dRealtimeMergedApply({
      result, elements: [], groups: [], shared3dStage: undefined, targetElementId: undefined, canvasWidth: WIDTH, canvasHeight: HEIGHT,
      newElementId: "new", allocatedBundleId: "bundle", allocatedGroupId: "group", dccSource: null,
    });
    if (!plan.ok) throw new Error("3D 배경 배치 계획이 필요합니다.");
    expect(center(plan.nextElements.find(({ id }) => id === plan.anchorElementId))).toBeCloseTo(WIDTH / 2, 0);

    const addEl = vi.fn<(element: El) => boolean>(() => true);
    const activePage = { id: "page", elements: [], bg: "#fff", bgGrad: null, canvasW: WIDTH, canvasH: HEIGHT } as PageState;
    const elements: El[] = [];
    const insert = bindStudioBg3dRenderedImage({
      masterEditMode: true, isRealtimeTeamSession: false, setError: vi.fn(), setStatusNotice: vi.fn(), addEl, activePage, elements, activeElementsRef: { current: elements },
      readCurrentPage: () => activePage, currentPageIdRef: { current: activePage.id }, bg3dMutationTicketRef: { current: {} }, canApplyStudioMutation: () => true,
      cutDocumentKey: "document", canvasW: WIDTH, canvasH: HEIGHT, setSelectedId: vi.fn(), setTool: vi.fn(), announceDrawingShortcut: vi.fn(),
    });
    expect(await insert(result)).toBe(true);
    expect(center(addEl.mock.calls[0]![0])).toBeCloseTo(WIDTH / 2, 0);
  });
});

describe(`폭 ${WIDTH}px 페이지의 빠른 웹툰`, () => {
  const startOn = async (canvasW: number | undefined) => {
    const activePage = { id: "page", elements: [], bg: "#fff", bgGrad: null, canvasH: HEIGHT, ...(canvasW ? { canvasW } : {}) } as PageState;
    const commit = vi.fn<(next: El[]) => boolean>(() => true), setCanvasH = vi.fn<(height: number) => void>();
    const history = [[activePage]];
    const { result } = renderHook(() => useStudioQuickComic({
      elements: [], pages: [activePage], activePage, activePageIndex: 0, collaborationDocumentLocked: false, collaborationLockMessage: () => "",
      pagesHistoryRef: { current: history }, pagesHiRef: { current: 0 }, comipoActionBusyRef: { current: false }, captureStudioMutationTicket: () => ({}) as never,
      canApplyStudioMutation: () => true, setCanvasH, setBg: vi.fn(), setBgGrad: vi.fn(), setWebtoonTheme: vi.fn(), setCurrentTemplate: vi.fn(), setTool: vi.fn(),
      setMenu: vi.fn(), setSelectedId: vi.fn(), setMarqueeIds: vi.fn(), setQuickComicOpen: vi.fn(), setSceneSnapshotOpen: vi.fn(), dismissQuickStart: vi.fn(),
      commit, commitPages: () => true, undo: vi.fn(), announceDrawingShortcut: vi.fn(), setError: vi.fn(),
    }));
    await act(async () => { await result.current.startFromExample(); });
    const placed = commit.mock.calls[0]![0];
    const frames = placed.filter((element): element is FrameEl => element.type === "frame");
    return { placed, frames, height: setCanvasH.mock.calls.at(-1)![0], left: Math.min(...frames.map(({ x }) => x)), right: Math.max(...frames.map(({ x, width }) => x + width)) };
  };

  it("예시 장면이 페이지 너비에 맞게 커지고, 높이와 글자도 같은 비율로 커진다", async () => {
    const usual = await startOn(undefined), wide = await startOn(WIDTH);
    const scale = WIDTH / 720;
    expect(wide.placed).toHaveLength(usual.placed.length);
    expect(wide.left).toBeCloseTo(usual.left * scale, 1);
    expect(WIDTH - wide.right).toBeCloseTo((720 - usual.right) * scale, 1);
    expect(wide.height).toBeCloseTo(usual.height * scale, 0);
    const bubble = (elements: readonly El[]) => elements.find((element) => element.type === "bubble")!;
    // 크기를 적지 않은 말풍선은 글자 24, 꼬리 30으로 그려진다.
    expect(bubble(usual.placed)).not.toHaveProperty("fontSize");
    expect(bubble(wide.placed)).toMatchObject({ fontSize: 24 * scale, tailHeight: 30 * scale });
  });
});
