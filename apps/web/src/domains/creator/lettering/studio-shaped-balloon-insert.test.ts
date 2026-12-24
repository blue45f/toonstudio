// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCanvasInsertionSlice, type CanvasInsertionSliceDeps } from "../cuttoon-editor/slices/useCanvasInsertionSlice";
import { visibleElBounds } from "../workspace/element-geometry";
import { planParametricBalloon } from "./studio-parametric-balloon";
import { PARAMETRIC_BUBBLE_PRESET_TABLE } from "./studio-parametric-emotion-bubble";

import type { El } from "../studio-element-model";
import type { StudioShapedBalloon } from "./studio-shaped-balloon";

// 편집기 값 가운데 여기서 보지 않는 것은 비워 둔다. 화면 이동과 기기 입력은 저마다의 시험이 있다.
vi.mock("../canvas/studio-page-view-controller", () => ({ useStudioPageViewControls: () => ({}) }));
vi.mock("../device-input/useStudioDeviceInput", () => ({ useStudioDeviceInput: () => {} }));
vi.mock("../studio-page-shortcut-dispatcher", () => ({ buildStudioShortcutHandler: () => () => {} }));

const slice = (known: Record<string, unknown> = {}): unknown => new Proxy(known, {
  get: (target, key) => (key in target ? target[key as string] : (target[key as string] = Object.assign(vi.fn(), { current: null }))),
});
const PANEL = { id: "panel", type: "frame", x: 60, y: 400, width: 500, height: 420, bg: "#ffffff", stroke: "#111111", strokeWidth: 4, rotation: 0 } as unknown as El;

function openEditor({ selected = null, accepts = true }: { selected?: El | null; accepts?: boolean } = {}) {
  const added: El[] = [];
  const [setMenu, setPendingLetteringEdit] = [vi.fn(), vi.fn()];
  const deps = Object.fromEntries([
    "editorNavigationCrdtSlice", "artboardMacroSlice", "workspacePanelsSlice", "workspacePersistenceSlice", "filterBrushStateSlice", "brushSymmetrySlice", "brushMenuAndSceneAdmissionSlice",
    "sceneRecoveryTimelineSlice", "quickStartViewportSlice", "gpuStrokeFallbackSlice", "viewportGesturesSlice", "fillSelectionStateSlice", "rasterRetouchGestureSlice", "canvasToolsAndExportSlice",
    "companionLayerSelectionSlice", "commentAndPixelTargetSlice", "sourceHydrationSlice", "pageCommitAndSharingSlice", "elementMutationSlice", "layerAndSceneInsertionSlice", "authoringHistorySlice", "forwardSlots",
  ].map((name) => [name, slice(({
    editorNavigationCrdtSlice: { activePage: { id: "page" }, pages: [], pagesHistory: [], pagesHi: 0, t: (_key: string, fallback: string) => fallback },
    artboardMacroSlice: { elements: [PANEL], canvasW: 720, canvasH: 1200, groups: [] },
    workspacePanelsSlice: { setMenu, menu: null, mobileSheet: null },
    workspacePersistenceSlice: { selectedId: null, marqueeIds: [] },
    filterBrushStateSlice: { setPendingLetteringEdit, canvasRotation: 0, layerSoloState: { soloId: null } },
    companionLayerSelectionSlice: { selected, currentCanvasInsertionTarget: () => ({ center: { x: 360, y: 300 } }) },
    layerAndSceneInsertionSlice: { addEl: (element: El) => { if (accepts) added.push(element); return accepts; } },
  } as Record<string, Record<string, unknown>>)[name])])) as unknown as CanvasInsertionSliceDeps;
  const { result } = renderHook(() => useCanvasInsertionSlice(deps));
  return { insert: result.current.addShapedBubble, added, setMenu, setPendingLetteringEdit };
}

const shout = async () => (await planParametricBalloon(
  { shape: "shout", mood: "action", params: PARAMETRIC_BUBBLE_PRESET_TABLE.action.geometryParams, hasTail: true }, "크아악!!",
)) as StudioShapedBalloon;

afterEach(cleanup);

describe("다듬은 말풍선 넣기", () => {
  it("보이는 테두리의 한가운데가 고른 컷의 가운데에 오고, 윤곽과 선은 그대로다. 대사를 바로 고치게 한다", async () => {
    const balloon = await shout();
    const editor = openEditor({ selected: PANEL });
    expect(editor.insert(balloon)).toBe(true);
    const [element] = editor.added as [Extract<El, { type: "bubble" }>];
    expect(editor.added).toHaveLength(1);
    expect(element).toMatchObject({ type: "bubble", rotation: 0, text: "크아악!!", customShapePoints: balloon.customShapePoints, strokeWidth: balloon.strokeWidth });
    const { x, y, w, h } = visibleElBounds(element);
    expect([x + w / 2, y + h / 2]).toEqual([expect.closeTo(60 + 250, 3), expect.closeTo(400 + 210, 3)]);
    expect(editor.setPendingLetteringEdit).toHaveBeenCalledWith({ elementId: element.id, pageId: "page" });
    expect(editor.setMenu).toHaveBeenCalledWith(null);
  });

  it("고른 컷이 없으면 보고 있는 자리에 놓되 원고 밖으로 나가지 않는다", async () => {
    const editor = openEditor();
    editor.insert(await shout());
    const { x, y, w, h } = visibleElBounds(editor.added[0]!);
    expect([x + w / 2, y + h / 2]).toEqual([expect.closeTo(360, 3), expect.closeTo(300, 3)]);
    expect([x > 0, y > 0, x + w < 720, y + h < 1200]).toEqual([true, true, true, true]);
  });

  it("잠긴 페이지라 넣지 못했으면 창을 닫지 않고 그렇다고 알린다", async () => {
    const editor = openEditor({ accepts: false });
    expect(editor.insert(await shout())).toBe(false);
    expect(editor.setMenu).not.toHaveBeenCalled();
    expect(editor.setPendingLetteringEdit).not.toHaveBeenCalled();
  });
});
