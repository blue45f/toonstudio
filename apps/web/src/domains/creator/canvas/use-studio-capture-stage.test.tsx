// @vitest-environment jsdom
/** 나만 숨긴 레이어는 내 화면에서만 숨는다. 원고를 그림으로 뜨는 동안에는 그린다. */
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { exportWithStudioDraftChoice, setStudioDraftExportChoice } from "../export/studio-draft-export";
import { exportStudioLayerComps } from "../layer/studio-layer-comp-batch-export";
import { captureStudioAiInput, type StudioAiInputCaptureHost } from "../render/studio-ai-input-capture";
import { StudioCuttoonEditorCanvasColumn } from "../studio-cuttoon-editor/StudioCuttoonEditorCanvasColumn";
import { isTakingStudioAsSeenPicture, takeStudioPictureAsSeen } from "./studio-capture-view";
import { useStudioCaptureStage } from "./use-studio-capture-stage";

import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";
import type { StudioExportStageLike } from "./studio-stage-handle-types";
import type { PageState } from "../project/page-state";
import type { StudioCuttoonEditorViewSession } from "../studio-cuttoon-editor/StudioCuttoonEditorViewSession";
import type { DrawEl } from "../studio-element-model";

const { viewport } = vi.hoisted(() => ({ viewport: { current: null as unknown } }));
vi.mock("./StudioCanvasViewport", () => ({ StudioCanvasViewport: (props: unknown) => { viewport.current = props; return null; } }));

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra,
});
const PAGE: PageState = {
  id: "page", canvasH: 100, bg: "#ffffff", bgGrad: null, groups: [], elements: [stroke("sketch", { layerRole: "rough" }), stroke("notes"), stroke("ink")],
};
const HIDDEN: ReadonlySet<string> = new Set(["notes"]);

/** 편집기의 캔버스 칸이 지금 숨기는 레이어. 여기서 보지 않는 값은 비워 둔다. */
function openColumn(state: Record<string, unknown>) {
  const session = new Proxy({
    activePage: PAGE, localHiddenElementIds: HIDDEN, studioFilterMaskMasterRenderElements: [], master: { elements: [] }, elements: PAGE.elements,
    activeCatalogBrush: { name: "펜" }, studioCommentThreadSession: {}, studioCanvasViewportHandlers: {}, canvasOnlyMode: true, ...state,
  } as Record<string, unknown>, {
    get: (target, key) => (key in target ? target[key as string] : String(key).endsWith("Ref") ? { current: null } : undefined),
  }) as unknown as StudioCuttoonEditorViewSession;
  const Column = () => StudioCuttoonEditorCanvasColumn(session);
  render(<MemoryRouter><Column /></MemoryRouter>);
  return () => [...(viewport.current as StudioCanvasViewportProps).localHiddenElementIds];
}

afterEach(() => { cleanup(); act(() => setStudioDraftExportChoice("ask")); });

describe("나만 숨긴 레이어", () => {
  it("그리는 동안에는 캔버스에서 숨는다", () => {
    expect(openColumn({})()).toEqual(["notes"]);
  });

  it.each([["내보내는", "isExporting"], ["저장하거나 게시하는", "saving"], ["그리기 과정을 담는", "timelapseCapturing"]])(
    "%s 동안에는 원고대로 그린다", (_when, flag) => {
      expect(openColumn({ [flag]: true })()).toEqual([]);
    },
  );

  it("밑그림을 빼고 내보내면 밑그림만 빠진다", async () => {
    setStudioDraftExportChoice("exclude");
    const { result } = renderHook(() => useStudioCaptureStage({ hiddenForMe: HIDDEN, page: PAGE, masterElements: [], capturing: true, exporting: true }));
    let hidden: string[] = [];
    await act(() => exportWithStudioDraftChoice(1, async () => { await Promise.resolve(); hidden = [...result.current.hiddenIds]; }));
    expect(hidden).toEqual(["sketch"]);
  });

  it("저장한 레이어 보기를 한꺼번에 내보낼 때도 내보내는 상태를 켠 뒤에 뜨므로 원고대로 그린다", async () => {
    const ref = <Value,>(current: Value) => ({ current });
    const page = { ...PAGE, layerComps: [{ id: "comp", name: "전체", createdAt: 0, layerStates: {} }] };
    let isExporting = false;
    const during: string[][] = [];
    await exportStudioLayerComps([{ compId: "comp", fileName: "comp.png", compName: "전체" }], {
      editorMountedRef: ref(true), currentPageIdRef: ref("page"), pagesHistoryRef: ref([[page]]), pagesHiRef: ref(0), captureCommitRef: ref({ exporting: false, timelapse: false }),
      documentSaveInFlightRef: ref(false), preserveStudioViewBeforeCapture: () => {}, setIsExporting: (next) => { isExporting = next; }, announce: () => {},
      captureReadyStageForPage: async () => { during.push(openColumn({ isExporting })()); throw new Error("무대 없음"); },
    });
    expect(during).toEqual([[]]);
    expect(isExporting).toBe(false);
  });

  it("AI에 보낼 그림은 보이는 대로 뜬다. 나만 숨긴 것은 보내지 않는다", async () => {
    const hidden = openColumn({ isExporting: true });
    const during: string[][] = [];
    const host: StudioAiInputCaptureHost = {
      activePage: PAGE, currentPageId: "page", masterElements: [], masterEditMode: false, ensureSharedDocumentAvailableForExport: () => true,
      captureReadyStageForPage: async (ready, onReady) => { await Promise.resolve(); during.push(hidden()); onReady?.(ready); return {} as StudioExportStageLike; },
      preserveStudioViewBeforeCapture: () => {}, setIsExporting: () => {},
    };
    const request = {
      pageId: "page", elements: PAGE.elements, excludedIds: HIDDEN, scope: "visible", background: "white", frameTheme: "soft", maxEdge: 64, signal: new AbortController().signal,
    } as const;
    await act(async () => {
      await expect(captureStudioAiInput(host, request, () => true, { capture: async () => ({ status: "unavailable", reason: "test" }) as never })).rejects.toBeTruthy();
    });
    expect(during).toEqual([["notes"]]);
    // 끝나면 다시 내보내기의 규칙을 따른다.
    expect([isTakingStudioAsSeenPicture(), hidden()]).toEqual([false, []]);
  });

  it("뜨다가 멈춰도 보기를 되돌린다", async () => {
    await expect(takeStudioPictureAsSeen(async () => { throw new Error("멈춤"); })).rejects.toThrow("멈춤");
    expect(isTakingStudioAsSeenPicture()).toBe(false);
  });
});
