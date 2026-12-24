// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { normalizeStudioEyedropperSettings } from "../color/eyedropper";
import { createStudioDrawingAssistHandlers } from "../drawing/drawing-assist-handlers";
import { sampleStudioCanvasEyedropper } from "../drawing/studio-canvas-eyedropper";
import { eyedropperCapture, eyedropperPage, eyedropperScope } from "../drawing/studio-canvas-eyedropper-test-fixture";
import { useStudioPageClipboard } from "../project/page-clipboard-controller";
import { applyBubbleAnchors } from "../project/page-shell-runtime";
import { alignStudioSelection, type StudioAlignMode } from "../studio-cuttoon-editor/studio-align-selected";
import { createLiveStageStabilityHarness, createTestStagePointerEvent } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-stability-fixture";
import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";

import type { StudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import type { StudioCanvasEyedropperCaptureInput } from "../drawing/studio-canvas-eyedropper-source";
import type { El, ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

/** 기본 너비(720)보다 넓은 페이지. 오른쪽 부분에서도 도구가 같은 일을 해야 한다. */
const WIDTH = 1200;
const HEIGHT = 1600;
const image = (id: string, x: number, width = 100): ImageEl =>
  ({ id, type: "image", src: "data:image/png;base64,AA==", x, y: 200, width, height: 100, rotation: 0 });

describe(`폭 ${WIDTH}px 페이지의 정렬`, () => {
  const align = (mode: StudioAlignMode, elements: El[], together: boolean) => {
    const commit = vi.fn<(next: El[]) => void>(), patchEl = vi.fn<(id: string, patch: Partial<El>) => void>();
    alignStudioSelection(mode, {
      elements, marqueeIds: together ? elements.map(({ id }) => id) : [], selected: elements[0], groups: [], activeGroupIdRef: { current: null },
      canvasW: WIDTH, canvasH: HEIGHT, completeSelectedGroupId: () => (together ? "group" : null), commit, patchEl, setError: vi.fn(),
    });
    return together ? (commit.mock.calls[0]![0] as ImageEl[]).map(({ x }) => x) : [(patchEl.mock.calls[0]![1] as Partial<ImageEl>).x];
  };

  it("하나를 골라도 묶음을 골라도 페이지의 가운데와 오른쪽 끝에 맞춘다", () => {
    expect(align("right", [image("a", 10)], false)).toEqual([WIDTH - 100]);
    expect(align("hcenter", [image("a", 10)], false)).toEqual([(WIDTH - 100) / 2]);
    expect(align("right", [image("a", 0), image("b", 200)], true)).toEqual([WIDTH - 300, WIDTH - 100]);
    expect(align("hcenter", [image("a", 0), image("b", 200)], true)).toEqual([(WIDTH - 300) / 2, (WIDTH - 300) / 2 + 200]);
  });
});

describe(`폭 ${WIDTH}px 페이지의 캔버스 입력`, () => {
  const move = (clientX: number) => createTestStagePointerEvent("pointermove", {
    pointerId: 1, pointerType: "mouse", clientX, clientY: 300, pressure: 0.5, timeStamp: 10, buttons: 0,
  });

  it("브러시 커서가 오른쪽에서도 보이고, 페이지 밖에서만 사라진다", () => {
    const h = createLiveStageStabilityHarness({ host: { canvasW: WIDTH } });
    try {
      h.pointers.onStageMove(h.stageEvent(move(1100)));
      expect(h.cursorPosition).toHaveBeenLastCalledWith({ x: 1100, y: 300 });
      expect(h.hideCursorSpy).not.toHaveBeenCalled();
      h.pointers.onStageMove(h.stageEvent(move(WIDTH + 1)));
      expect(h.hideCursorSpy).toHaveBeenCalled();
    } finally {
      h.transport.dispose();
    }
  });

  it("팀원에게 보내는 커서 위치를 페이지 너비로 나눈다", () => {
    const sent: { x: number }[] = [];
    const h = createLiveStageStabilityHarness({
      host: { canvasW: WIDTH, studioLiveRoomRef: { current: { publishCursorWhenDue: (read: () => { x: number } | null) => { const cursor = read(); if (cursor) sent.push(cursor); } } } },
    });
    try {
      const event = move(900);
      h.stage.setPointersPositions(event);
      h.pointers.onStageMove(h.stageEvent(event));
      expect(sent.at(-1)?.x).toBeCloseTo(0.75, 6);
    } finally {
      h.transport.dispose();
    }
  });

  it("끌어 옮길 때 페이지의 오른쪽 끝과 가운데에 붙는다", () => {
    const dragTo = (x: number) => {
      const element = image("a", x);
      const position = { x, y: 210 };
      const layer = { findOne: () => null };
      const node = {
        getStage: () => ({}), getParent: () => null, getLayer: () => layer, getAttr: (name: string) => (name === "studioElementId" ? element.id : undefined),
        getClientRect: () => ({ ...position, width: 100, height: 100 }),
        x: (next?: number) => { if (next !== undefined) position.x = next; return position.x; },
        y: (next?: number) => { if (next !== undefined) position.y = next; return position.y; },
      };
      const h = createLiveStageStabilityHarness({
        host: {
          canvasW: WIDTH, canvasH: HEIGHT, snapEnabled: true, gridSize: 1000, userGuides: [], elements: [element], elementById: new Map([[element.id, element]]),
          canvasInteractionUnitIds: () => [element.id], nodeRefsRef: { current: {} }, applyGuides: vi.fn(),
        },
      });
      try {
        h.pointers.onStageDragMove({ target: node, evt: { altKey: false } } as never);
        return position.x;
      } finally {
        h.transport.dispose();
      }
    };
    expect(dragTo(WIDTH - 100 - 5)).toBe(WIDTH - 100);
    expect(dragTo((WIDTH - 100) / 2 + 5)).toBe((WIDTH - 100) / 2);
    // 720과 360은 이 페이지에서 아무 뜻이 없다.
    expect(dragTo(725)).toBe(725);
  });
});

describe(`폭 ${WIDTH}px 페이지의 스포이드`, () => {
  it("오른쪽에서도 색을 집고, 페이지 밖에서만 비었다고 한다", async () => {
    const scope = eyedropperScope({ page: eyedropperPage({ canvasW: WIDTH, canvasH: HEIGHT }) });
    const capture = vi.fn((input: StudioCanvasEyedropperCaptureInput) => Promise.resolve(eyedropperCapture([0, 68, 204, 255], input.plan)));
    const sample = (x: number) => sampleStudioCanvasEyedropper(
      { scope, settings: normalizeStudioEyedropperSettings(), point: { x, y: 20 }, signal: new AbortController().signal }, capture);
    expect((await sample(1100)).status).toBe("sampled");
    expect(await sample(WIDTH + 1)).toEqual({ status: "empty", reason: "outside-document" });
  });
});

describe(`폭 ${WIDTH}px 페이지의 복사와 붙여넣기`, () => {
  it("오른쪽에 있던 것을 제자리에 붙이면 그 자리에 놓인다", async () => {
    const element = image("right", 1000);
    const page = { id: "page", elements: [element], canvasW: WIDTH, canvasH: HEIGHT } as unknown as PageState;
    const commit = vi.fn<(next: El[]) => boolean>(() => true);
    const { result } = renderHook(() => useStudioPageClipboard({
      activePage: page, pages: [page], masterEditMode: false, activeSurfaceReviewLocked: false, activeSurfaceReviewLockedRef: { current: false },
      collaborationDocumentLocked: false, collaborationLockMessage: () => "", elements: [element], selectedId: element.id, marqueeIds: [], groups: [],
      animTimeline: createEmptyAnimationTimelineDoc(), canvasW: WIDTH, canvasH: HEIGHT, editing: null, timelapseCapturing: false, studioAuthUserId: null, workId: null,
      currentPageIdRef: { current: page.id }, masterEditModeRef: { current: false }, captureStudioMutationTicket: () => ({}) as never, canApplyStudioMutation: () => true,
      deleteLayerElements: () => true, commit, commitPages: () => true, nextAssetInsertionPlacement: () => ({}) as never, readCurrentElements: () => [element],
      setMarqueeIds: vi.fn(), setSelectedId: vi.fn(), setTool: vi.fn(), announceDrawingShortcut: vi.fn(), setError: vi.fn(),
    }));
    act(() => { result.current.duplicateSelected({ placement: "in-place" } as never); });
    const pasted = commit.mock.calls.at(-1)?.[0].at(-1) as ImageEl;
    expect(pasted.id).not.toBe(element.id);
    expect(pasted.x).toBe(1000);
  });
});

describe(`폭 ${WIDTH}px 페이지의 말풍선`, () => {
  it("꼬리가 오른쪽 아래에 있는 인물을 가리킨다", () => {
    const person = { id: "person", type: "image", src: "", x: 1000, y: 600, width: 60, height: 60, rotation: 0 } as unknown as El;
    const bubble = { id: "bubble", type: "bubble", x: 960, y: 300, width: 200, height: 100, rotation: 0, text: "", tailAnchorId: "person" } as unknown as El;
    // 인물의 가운데(1030)는 말풍선 왼쪽 끝(960)에서 70px, 곧 너비의 35% 자리다.
    expect(applyBubbleAnchors([person, bubble], WIDTH)[1]).toMatchObject({ tailDirection: "bottom", tailXRatio: 0.35 });
  });
});

describe(`폭 ${WIDTH}px 페이지의 자`, () => {
  it("새 소실점과 새 자, 격자 기준점이 페이지 가운데를 기준으로 놓인다", () => {
    let document = {
      perspective: { active: false, points: [], eyeLevelY: null, lockHorizon: false },
      isometric: { active: false, angleDeg: 30, cellSize: 40, originX: 0, originY: 0 },
      advanced: { rulers: [], selectedRulerId: null, activeSnapRulerId: null },
    } as unknown as StudioDrawingAssistDocument;
    const handlers = createStudioDrawingAssistHandlers({
      canvasW: WIDTH, canvasH: HEIGHT, previewStudioDrawingAssistDocument: vi.fn(), clearDrawingAssistPreview: vi.fn(),
      commitStudioDrawingAssistDocument: (update) => { document = update(document); return true; },
    });
    handlers.setPerspectiveRulerActive(true);
    expect(document.perspective.points[0]!.x).toBe(WIDTH / 2);
    handlers.resetIsometricOrigin();
    expect(document.isometric.originX).toBe(WIDTH / 2);
    handlers.addAdvancedRuler("curve");
    const curve = document.advanced.rulers[0] as unknown as { p0: { x: number }; p3: { x: number } };
    expect((curve.p0.x + curve.p3.x) / 2).toBe(WIDTH / 2);
  });
});
