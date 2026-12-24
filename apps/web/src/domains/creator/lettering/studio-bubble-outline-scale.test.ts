// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useElementMutationSlice, type ElementMutationSliceDeps } from "../cuttoon-editor/slices/useElementMutationSlice";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";

import type { BubbleEl, El } from "../studio-element-model";

const OUTLINE = [-10, -8, 90, -40, 190, 0, 180, 130, 60, 128, 40, 170, 30, 126, 0, 120];

function balloon(extra: Partial<BubbleEl> = {}): BubbleEl {
  return {
    id: "balloon", type: "bubble", variant: "speech", text: "대사", x: 40, y: 60, width: 180, height: 120,
    fill: "#ffffff", textFill: "#111111", rotation: 0, customShapePoints: OUTLINE, ...extra,
  };
}

/** 고치기에 쓰지 않는 값은 불러도 되고 참조로 읽어도 되는 빈 것으로 채운다. */
function slice(known: Record<string, unknown> = {}): unknown {
  return new Proxy(known, {
    get: (target, key) => (key in target ? target[key as string] : (target[key as string] = Object.assign(vi.fn(), { current: null }))),
  });
}

/** 캔버스 손잡이와 위치·크기 칸이 함께 쓰는 고치기 함수를 그대로 부른다. */
function patchThroughEditor(element: El, patch: Partial<El>): El {
  const commit = vi.fn<(next: El[]) => boolean>(() => true);
  const deps = {
    editorNavigationCrdtSlice: slice({ editorMountedRef: { current: false }, activePage: { id: "page" }, pages: [] }),
    artboardMacroSlice: slice({ elements: [element], elementById: new Map([[element.id, element]]), groups: [], canvasW: 720, canvasH: 1200 }),
    workspacePersistenceSlice: slice(), filterBrushStateSlice: slice(), brushMenuAndSceneAdmissionSlice: slice(), gpuStrokeFallbackSlice: slice(),
    viewportGesturesSlice: slice(), inkSurfaceHandoffSlice: slice({ committedInkSurfaceHandoffsRef: { current: [] }, skiaCommittedInkRuntime: { clear: vi.fn() } }),
    webGpuRecoverySlice: slice(), deferredStrokeCommitSlice: slice(), fillSelectionStateSlice: slice(), rasterRetouchGestureSlice: slice(),
    canvasToolsAndExportSlice: slice(), companionLayerSelectionSlice: slice(), pageCommitAndSharingSlice: slice({ commit }),
    forwardSlots: slice({ rejectElementSourceReplacement: () => false }),
  } as unknown as ElementMutationSliceDeps;
  const { result, unmount } = renderHook(() => useElementMutationSlice(deps));
  expect(result.current.patchEl(element.id, patch)).toBe(true);
  unmount();
  expect(commit).toHaveBeenCalledTimes(1);
  return commit.mock.calls[0]![0][0]!;
}

describe("직접 만든 윤곽의 말풍선 크기 바꾸기", () => {
  it("상자를 키우면 윤곽도 같은 비율로 커진다", () => {
    const next = patchThroughEditor(balloon(), { x: 20, y: 30, width: 360, height: 180, rotation: 0 } as Partial<El>) as BubbleEl;
    expect(next).toMatchObject({ x: 20, y: 30, width: 360, height: 180 });
    expect(next.customShapePoints).toEqual(OUTLINE.map((value, index) => value * (index % 2 === 0 ? 2 : 1.5)));
    expect(() => studioElementToCrdtSceneElement("page", next)).not.toThrow();
  });

  it("높이만 바꾸면 윤곽도 높이만 따라간다", () => {
    const next = patchThroughEditor(balloon(), { height: 60 } as Partial<El>) as BubbleEl;
    expect(next.customShapePoints).toEqual(OUTLINE.map((value, index) => value * (index % 2 === 0 ? 1 : 0.5)));
  });

  it("옮기거나 다른 값을 고칠 때, 윤곽을 함께 정한 변경에서는 윤곽을 건드리지 않는다", () => {
    expect((patchThroughEditor(balloon(), { x: 90, fill: "#eeeeee" } as Partial<El>) as BubbleEl).customShapePoints).toBe(OUTLINE);
    const drawn = [0, 0, 300, 0, 300, 200, 0, 200];
    expect((patchThroughEditor(balloon(), { width: 300, customShapePoints: drawn } as Partial<El>) as BubbleEl).customShapePoints).toBe(drawn);
    const plain = patchThroughEditor(balloon({ customShapePoints: undefined }), { width: 300 } as Partial<El>) as BubbleEl;
    expect(plain.customShapePoints).toBeUndefined();
  });
});
