// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../bg3d/studio-bg3d-scene-document";
import { planStudioBg3dRealtimeMergedApply } from "../bg3d/studio-bg3d-lt-apply";
import { useStudioQuickComic, type StudioQuickComicOptions } from "../quick-comic-stamps/studio-quick-comic-controller";
import * as studioLazyUi from "../studio-page-lazy-ui";
import {
  getStudioDestructiveActionRecord, resetStudioDestructiveActionLedger, setStudioDestructiveConfirmPresenter,
} from "../workspace/destructive-action-preview";
import { appendStudioPagesHistorySnapshot } from "../workspace/pending-stroke-durability";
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

describe("빠른 웹툰과 예시 시작", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetStudioDestructiveActionLedger();
  });

  function editor(options: { canvasW?: number; existing?: boolean; locked?: boolean; master?: boolean } = {}) {
    const activePage: PageState = {
      id: "page", elements: options.existing ? [picture] : [], bg: "#223344", bgGrad: ["#112233", "#445566"],
      canvasH: 720, ...(options.canvasW ? { canvasW: options.canvasW } : {}),
    };
    const pagesHistoryRef = { current: [[activePage]] }, pagesHiRef = { current: 0 };
    const commit = vi.fn<StudioQuickComicOptions["commit"]>((elements, patch) => {
      const next = appendStudioPagesHistorySnapshot(pagesHistoryRef.current, pagesHiRef.current, [{ ...activePage, ...patch, elements }]);
      pagesHistoryRef.current = next.history;
      pagesHiRef.current = next.historyIndex;
      return true;
    });
    const separateUpdates = { setCanvasH: vi.fn(), setBg: vi.fn(), setBgGrad: vi.fn() };
    const host = {
      ...separateUpdates,
      elements: activePage.elements, pages: [activePage], activePage, activePageIndex: 0,
      currentPageIdRef: { current: activePage.id }, masterEditModeRef: { current: options.master ?? false },
      collaborationDocumentLocked: options.locked ?? false, collaborationLockMessage: () => "편집 잠금",
      pagesHistoryRef, pagesHiRef, comipoActionBusyRef: { current: false },
      captureStudioMutationTicket: () => ({ authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0 }),
      canApplyStudioMutation: vi.fn(() => true), setWebtoonTheme: vi.fn(), setCurrentTemplate: vi.fn(), setTool: vi.fn(),
      setMenu: vi.fn(), setSelectedId: vi.fn(), setMarqueeIds: vi.fn(), setQuickComicOpen: vi.fn(), setSceneSnapshotOpen: vi.fn(),
      dismissQuickStart: vi.fn(), commit, commitPages: vi.fn(() => true), undo: vi.fn(), announceDrawingShortcut: vi.fn(), setError: vi.fn(),
    } satisfies StudioQuickComicOptions;
    const { result } = renderHook(() => useStudioQuickComic(host));
    return { ...host, ...result.current };
  }

  describe.each(["빠른 웹툰", "예시 시작"] as const)("%s", (mode) => {
    const run = (host: ReturnType<typeof editor>) => act(async () => {
      if (mode === "빠른 웹툰") await host.applyQuickComicInput({ layoutId: "layout_talk_2_bubbles" });
      else await host.startFromExample();
    });

    it("720×720 원고의 두 컷과 높이, 배경을 실행 취소 한 단계로 기록한다", async () => {
      const host = editor({ canvasW: 720 });
      await run(host);
      expect(host.commit).toHaveBeenCalledTimes(1);
      expect(host.commitPages).not.toHaveBeenCalled();
      expect(host.setCanvasH).not.toHaveBeenCalled();
      expect(host.setBg).not.toHaveBeenCalled();
      expect(host.setBgGrad).not.toHaveBeenCalled();
      expect(host.pagesHiRef.current).toBe(1);
      const [before, after] = host.pagesHistoryRef.current;
      expect(before?.[0]).toMatchObject({ canvasH: 720, bg: "#223344", bgGrad: ["#112233", "#445566"], elements: [] });
      const page = after?.[0];
      expect(page).toMatchObject({ canvasW: 720, canvasH: 1192, bg: "#ffffff", bgGrad: null });
      expect(page?.elements.filter(el => el.type === "frame")).toHaveLength(2);
      expect(page?.elements.filter(el => el.type === "bubble")).toHaveLength(2);
      expect(getStudioDestructiveActionRecord()?.undo).toBe(host.undo);
      expect(host.setWebtoonTheme).toHaveBeenCalledWith("soft");
      expect(mode === "빠른 웹툰" ? host.setQuickComicOpen : host.dismissQuickStart).toHaveBeenCalledOnce();
    });

    it("저장이 거절되면 선택과 테마, 작업 화면을 유지한다", async () => {
      const host = editor();
      host.commit.mockReturnValueOnce(false);
      await run(host);
      expect(getStudioDestructiveActionRecord()).toMatchObject({ outcome: "refused", undo: null });
      expect(host.pagesHistoryRef.current).toHaveLength(1);
      expect(host.setWebtoonTheme).not.toHaveBeenCalled();
      expect(host.setCurrentTemplate).not.toHaveBeenCalled();
      expect(host.setSelectedId).not.toHaveBeenCalled();
      expect(host.setTool).not.toHaveBeenCalled();
      expect(host.setQuickComicOpen).not.toHaveBeenCalled();
      expect(host.dismissQuickStart).not.toHaveBeenCalled();
      expect(host.announceDrawingShortcut).not.toHaveBeenCalled();
      expect(host.comipoActionBusyRef.current).toBe(false);
    });

    it.each(["master", "locked"] as const)("%s 상태에서는 원고 교체를 묻거나 적용하지 않는다", async (block) => {
      const host = editor({ existing: true, master: block === "master", locked: block === "locked" });
      const confirm = vi.fn(() => true);
      setStudioDestructiveConfirmPresenter(confirm);
      await run(host);
      expect(confirm).not.toHaveBeenCalled();
      expect(host.commit).not.toHaveBeenCalled();
      expect(host.setError).toHaveBeenCalledOnce();
    });

    it.each(["취소", "원고 변경", "다른 페이지", "권한 변경", "마스터 전환"] as const)("교체 확인 중 %s이면 기존 작업을 보존한다", async (reason) => {
      const host = editor({ existing: true });
      const confirm = vi.fn(() => {
        if (reason === "원고 변경") host.pagesHistoryRef.current = [...host.pagesHistoryRef.current];
        if (reason === "다른 페이지") host.currentPageIdRef.current = "other";
        if (reason === "권한 변경") host.canApplyStudioMutation.mockReturnValue(false);
        if (reason === "마스터 전환") host.masterEditModeRef.current = true;
        return reason !== "취소";
      });
      setStudioDestructiveConfirmPresenter(confirm);
      await run(host);
      expect(confirm).toHaveBeenCalledOnce();
      expect(host.commit).not.toHaveBeenCalled();
      expect(host.comipoActionBusyRef.current).toBe(false);
    });
  });

  it("기본 컷으로 시작할 때도 높이와 배경을 같이 기록하고 실패하면 시작 화면을 유지한다", async () => {
    vi.spyOn(studioLazyUi, "loadStudioComipoAssembly").mockResolvedValue({ assembleComipoPage: () => null });
    const host = editor();
    host.commit.mockReturnValueOnce(false);
    await act(async () => { await host.startFromExample(); });
    expect(host.dismissQuickStart).not.toHaveBeenCalled();
    expect(host.setError).not.toHaveBeenCalled();
    await act(async () => { await host.startFromExample(); });
    expect(host.pagesHistoryRef.current[1]?.[0]).toMatchObject({ canvasH: 1120, bg: "#ffffff", bgGrad: null });
    expect(host.pagesHistoryRef.current[1]?.[0]?.elements).toHaveLength(2);
    expect(host.dismissQuickStart).toHaveBeenCalledOnce();
  });

  const startOn = async (canvasW?: number) => {
    const host = editor(canvasW ? { canvasW } : {});
    await act(async () => { await host.startFromExample(); });
    const page = host.pagesHistoryRef.current[1]?.[0];
    if (!page) throw new Error("예시 페이지를 저장하지 못했어요.");
    const placed = page.elements;
    const frames = placed.filter((element): element is FrameEl => element.type === "frame");
    return { placed, frames, height: page.canvasH, left: Math.min(...frames.map(({ x }) => x)), right: Math.max(...frames.map(({ x, width }) => x + width)) };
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
