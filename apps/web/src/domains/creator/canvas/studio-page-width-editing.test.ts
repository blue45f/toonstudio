import { describe, expect, it, vi } from "vitest";

import { runStudioFitSelectedToFrame } from "../cuttoon-edit/studio-host-async-actions";
import { runStudioInsertAiBackgroundImage } from "../cuttoon-edit/studio-host-ai-generation-helpers";
import { computeStudioScenarioDraftRelayout, deriveStudioDrawingAssistDocumentSnapshot } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { runStudioCommitDrawingAssistDocument } from "../cuttoon-edit/studio-host-content-insert-helpers";
import { buildStudioFxOverlayImageElement, runStudioAddToneElement, runStudioInsertEmeresUnderlay } from "../cuttoon-edit/studio-host-element-layout-helpers";
import { runStudioPreviewDrawingAssistDocument } from "../cuttoon-edit/studio-host-pixel-stroke-helpers";
import { buildStudioOnCanvasSurfaceHandlers } from "../cuttoon-edit/studio-host-surface-handlers";
import { runStudioAppendLivingInkAuthoritativeSuffix } from "../cuttoon-edit/studio-host-webgl-and-live-ink-lifecycle-helpers";

import type { El, FrameEl, ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

/**
 * 페이지마다 너비를 정할 수 있다. 넣기·맞추기·자가 기본 너비(720)를 쓰면, 넓은 페이지에서는
 * 오른쪽 컷을 골라도 왼쪽 720px 안에만 놓인다.
 */
const WIDTH = 1200;
const page: PageState = { id: "page", elements: [], bg: "#fff", bgGrad: null, canvasW: WIDTH, canvasH: 1600 };
/** 기본 너비보다 오른쪽에 있는 컷. */
const rightCut: FrameEl = { id: "cut", type: "frame", x: 800, y: 100, width: 360, height: 400 };
const inRightCut = { bounds: { x: rightCut.x, y: rightCut.y, width: rightCut.width, height: rightCut.height } };
const picture: ImageEl = { id: "picture", type: "image", src: "data:image/png;base64,AA==", x: 10, y: 10, width: 100, height: 100, rotation: 0 };

const expectInside = (el: { x: number; y: number; width: number; height: number }, cut: FrameEl) => {
  expect(el.x).toBeGreaterThanOrEqual(cut.x);
  expect(el.x + el.width).toBeLessThanOrEqual(cut.x + cut.width);
};

describe(`폭 ${WIDTH}px 페이지에 넣고 맞춘다`, () => {
  it("효과와 톤, 밑그림이 고른 오른쪽 컷 안에 놓인다", async () => {
    const fx = buildStudioFxOverlayImageElement({ id: "fx", svgMarkup: "<svg/>", width: 600, height: 600, canvasW: WIDTH, canvasH: 1600, placement: inRightCut });
    expectInside(fx, rightCut);

    const addEl = vi.fn<(el: El) => boolean>(() => true);
    await runStudioAddToneElement({
      svg: "<svg/>", selected: null, canvasW: WIDTH, canvasH: 1600, closeMenu: vi.fn(), captureMutationTicket: () => 1, canApplyMutation: () => true,
      allocateId: () => "tone", nextPlacement: () => inRightCut, addEl,
    });
    expectInside(addEl.mock.calls[0]![0] as ImageEl, rightCut);

    const commit = vi.fn<(next: El[]) => boolean>(() => true);
    runStudioInsertEmeresUnderlay({
      src: picture.src, sourceWidth: 500, sourceHeight: 500, emeresSourceId: "e", opacity: 0.4, selected: null, elements: [], canvasW: WIDTH, canvasH: 1600,
      closeMenu: vi.fn(), allocateId: () => "underlay", nextPlacement: () => inRightCut, commit, clearSelection: vi.fn(), activatePenTool: vi.fn(),
    });
    expectInside(commit.mock.calls[0]![0][0] as ImageEl, rightCut);
  });

  it("AI 배경은 페이지 가운데에 놓인다", () => {
    const commit = vi.fn<(next: El[]) => boolean>(() => true);
    runStudioInsertAiBackgroundImage({
      dataUrl: picture.src, width: 1024, height: 1024, aiProvenance: {} as never, selected: undefined, elements: [], canvasW: WIDTH, canvasH: 1600,
      patchEl: vi.fn(() => true), commit, setSelectedId: vi.fn(), setTool: vi.fn(),
    });
    const placed = commit.mock.calls[0]![0][0] as ImageEl;
    expect(placed.x + placed.width / 2).toBeCloseTo(WIDTH / 2, 0);
    expect(placed.width).toBe(1024);
  });

  it("컷 밖의 그림을 꽉 채우면 페이지 전체를 덮는다", () => {
    const patchEl = vi.fn<(id: string, patch: Partial<El>) => boolean>(() => true);
    runStudioFitSelectedToFrame({
      selected: picture, groups: [], elements: [picture], canvasW: WIDTH, canvasH: 1600, captureStudioMutationTicket: () => 1, canApplyStudioMutation: () => true, patchEl,
    });
    const patch = patchEl.mock.calls[0]![1] as ImageEl;
    expect(patch.x).toBeLessThanOrEqual(0);
    expect(patch.x + patch.width).toBeGreaterThanOrEqual(WIDTH);
  });

  it("시나리오 컷은 지금 페이지에 넣든 새 페이지에 넣든 그 너비로 나눈다", () => {
    const items = [{ beatType: "setup", summary: "장면", imagePrompt: "", dialogue: "" }] as never;
    const layout = (target: "current-page" | "new-page") =>
      computeStudioScenarioDraftRelayout({ items, target, elements: [], canvasWidth: WIDTH, canvasHeight: 1600 }).items[0]!.frame;
    const here = layout("current-page"), fresh = layout("new-page");
    expect(WIDTH - (here.x + here.width)).toBe(here.x);
    expect(WIDTH - (fresh.x + fresh.width)).toBe(fresh.x);
  });
});

describe(`폭 ${WIDTH}px 페이지의 물감 번짐 브러시`, () => {
  it("획을 이어 가는 점도 시작점과 같은 비율로 옮긴다", () => {
    const append = vi.fn<(strokeId: string, routeKey: string, samples: readonly { x: number; y: number }[]) => boolean>(() => true);
    const state = { strokeId: "ink", route: { routeKey: "route", strokeId: "ink", kind: "living-ink" }, forwardedSampleCount: 0 };
    runStudioAppendLivingInkAuthoritativeSuffix({
      element: { id: "ink", type: "draw", points: [600, 300, 1200, 600] } as never, requestedStartSampleIndex: 0, canvasW: WIDTH,
      livingInkStrokeRef: { current: state as never }, livingInkConfigRef: { current: { fieldWidth: 600 } as never },
      livingInkCoordinatorRef: { current: { append } as never }, failStudioLivingInkStroke: vi.fn(), fallbackErrorMessage: "실패",
    });
    expect(append.mock.calls[0]![2].map(({ x, y }) => [x, y])).toEqual([[300, 150], [600, 300]]);
  });
});

describe(`폭 ${WIDTH}px 페이지의 자와 선택 막대`, () => {
  const snapshot = () => deriveStudioDrawingAssistDocumentSnapshot({
    history: [[page]], historyIndex: 0, fallbackPages: [page], currentPageId: page.id, showIsometricOnDraw: false, preview: null,
  })!;
  /** 저장된 기준점이 없으면 페이지 가운데가 기준점이다. */
  const withoutOrigin = (document: ReturnType<typeof snapshot>["document"]) => ({ ...document, isometric: undefined }) as never;

  it("등각 격자의 처음 기준점이 페이지 가운데다", () => {
    expect(snapshot().document.isometric.originX).toBe(WIDTH / 2);
    const setPreview = vi.fn();
    runStudioPreviewDrawingAssistDocument({ update: withoutOrigin, blocked: false, current: snapshot(), setPreview });
    expect(setPreview.mock.calls[0]![0].document.isometric.originX).toBe(WIDTH / 2);
    const commitPages = vi.fn<(next: PageState[]) => boolean>(() => true);
    runStudioCommitDrawingAssistDocument({
      update: (document) => ({ ...withoutOrigin(document) as object, perspective: { active: true, points: [], eyeLevelY: 10, lockHorizon: false } }) as never,
      masterEditMode: false, currentStudioDrawingAssistDocument: () => ({ ...snapshot(), pages: [page] }), setDrawingAssistPreview: vi.fn(), commitPages,
    });
    expect(commitPages.mock.calls[0]![0][0]!.drawingAssist?.isometric.originX).toBe(WIDTH / 2);
  });

  it("선택 막대가 고른 것 위에 뜬다", () => {
    const host = { isConnected: true, getBoundingClientRect: () => ({ left: 100, top: 50, width: 600, height: 800 }) } as unknown as HTMLDivElement;
    const handlers = buildStudioOnCanvasSurfaceHandlers({
      setStrokeWidth: vi.fn(), setBrushOpacity: vi.fn(), openColorWheelAt: vi.fn(), drawMode: "pen", executeQuickAction: vi.fn(), discardStroke: vi.fn(), reorder: vi.fn(), alignSelected: vi.fn(),
      wrapRef: { current: null }, zoomHostRef: { current: host }, canvasW: WIDTH, canvasH: 1600, currentCanvasSelectionIds: () => [rightCut.id],
      elementById: new Map<string, El>([[rightCut.id, rightCut]]), canvasFlipH: false, canvasRotation: 0,
    });
    const rect = handlers.getSelectionRect()!;
    // 화면에는 절반 크기로 보인다: 800 → 400, 그리고 캔버스 왼쪽 끝 100.
    expect(rect.left).toBeCloseTo(100 + 400, 3);
    expect(rect.width).toBeCloseTo(180, 3);
    const pixels = handlers.getSelectionRect({ x: 850, y: 100, w: 120, h: 60 })!;
    expect(pixels.left).toBeCloseTo(525);
    expect(pixels.top).toBeCloseTo(100);
    expect(pixels.width).toBeCloseTo(60);
    expect(pixels.height).toBeCloseTo(30);
  });
});
