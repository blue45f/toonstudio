import { afterEach, describe, expect, it, vi } from "vitest";

import { Group } from "react-konva/lib/ReactKonvaCore";
import { drawStudioPage, studioDocumentLayerProps } from "../__fixtures__/studio-document-layer-pixels.test-support";
import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { useLayerCompSlice } from "../cuttoon-editor/slices/useLayerCompSlice";
import { setStudioColoredLayers } from "../layer/studio-layer-view-color";
import { StudioCanvasViewportDocumentLayer } from "./StudioCanvasViewportDocumentLayer";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { getStudioLayerCompCaptureView, markStudioLayerCompCaptureViewRendered } from "../layer/studio-layer-comp-capture-view";
import { waitForStudioCaptureReady, type StudioCaptureWaitOptions } from "../workspace/capture-readiness";
import type { PageState } from "../project/page-state";
import { readStudioStageInDocumentView } from "./studio-stage-document-view";

import type { DrawEl, El } from "../studio-element-model";
import type Konva from "konva";

const SIZE = { width: 60, height: 40 };
const INK: readonly number[] = [17, 17, 17, 255];
/** 파란 선 색(#2563eb)에 잉크의 밝기(17/255)만큼 흰색을 섞은 색. */
const BLUE_INK: readonly number[] = [...[37, 99, 235].map((channel) => channel + (255 - channel) * (17 / 255)), 255];

const line = (id: string, y: number, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "line", mode: "pen", points: [5, y, 55, y], stroke: "#111111", strokeWidth: 6, opacity: 1, ...extra,
});
const sketch = line("sketch", 10, { layerRole: "rough" });
const ink = line("ink", 30);

const near = (pixel: StudioPixel, expected: readonly number[]) =>
  expected.forEach((value, channel) => expect(Math.abs(pixel[channel]! - value), `${pixel} ≈ ${expected}`).toBeLessThanOrEqual(2));

/** 비교 검수로 보내기나 포즈 보관함 저장처럼 화면을 바로 그림으로 뜬 결과. */
function captured({ stage }: ReturnType<typeof drawStudioPage>, x: number, y: number): StudioPixel {
  const canvas = readStudioStageInDocumentView(stage, { documentWidth: SIZE.width, documentHeight: SIZE.height, effectiveScale: 1 }, () => stage.toCanvas({ pixelRatio: 1 }));
  const [red = 0, green = 0, blue = 0, alpha = 0] = canvas.getContext("2d")!.getImageData(x, y, 1, 1).data;
  return [red, green, blue, alpha];
}

afterEach(() => setStudioColoredLayers(new Set()));

describe("캔버스에서 레이어를 파랗게 보기", () => {
  it("고른 레이어만 파랗게 그리고 나머지는 원고의 색 그대로다", () => {
    setStudioColoredLayers(new Set(["sketch"]));
    const pixels = drawStudioPage(SIZE, [sketch, ink]);
    near(pixels.pixel(30, 10), BLUE_INK);
    near(pixels.pixel(30, 30), INK);
  });

  it("이어진 획은 한 장에 모아 색을 입히고, 사이에 다른 레이어가 끼면 나눠서 순서를 지킨다", () => {
    setStudioColoredLayers(new Set(["a", "b", "c"]));
    const groups = (elements: El[]) => {
      const pixels = drawStudioPage(SIZE, elements);
      near(pixels.pixel(30, 10), BLUE_INK);
      return pixels.stage.find((node: Konva.Node) => node.getAttr("isolated") === true).length;
    };
    expect(groups([line("a", 10), line("b", 20), line("c", 30)])).toBe(1);
    expect(groups([line("a", 10), ink, line("b", 20), line("c", 30)])).toBe(2);
  });

  it("클리핑한 레이어도 저마다 고른 대로 보인다", () => {
    const [base, clipped] = [line("base", 10, { strokeWidth: 20 }), line("clipped", 10, { stroke: "#000000", points: [30, 10, 55, 10], clipBelow: true })];
    setStudioColoredLayers(new Set(["clipped"]));
    const one = drawStudioPage(SIZE, [base, clipped]);
    near(one.pixel(15, 10), INK);
    near(one.pixel(45, 10), [37, 99, 235, 255]);
    setStudioColoredLayers(new Set(["base"]));
    const other = drawStudioPage(SIZE, [base, clipped]);
    near(other.pixel(15, 10), BLUE_INK);
    near(other.pixel(45, 10), [0, 0, 0, 255]);
  });

  it("고른 레이어가 없으면 전과 같다", () => {
    const pixels = drawStudioPage(SIZE, [sketch, ink]);
    near(pixels.pixel(30, 10), INK);
    near(pixels.pixel(30, 30), INK);
  });

  it("내보내는 동안에는 파랗게 그리지 않는다", () => {
    setStudioColoredLayers(new Set(["sketch"]));
    near(drawStudioPage(SIZE, [sketch, ink], { isExporting: true }).pixel(30, 10), INK);
    near(drawStudioPage(SIZE, [sketch, ink], { timelapseCapturing: true }).pixel(30, 10), INK);
  });

  it("내보내기 상태를 거치지 않고 화면을 그림으로 뜨는 기능에도 원고의 색이 나간다", () => {
    setStudioColoredLayers(new Set(["sketch"]));
    const pixels = drawStudioPage(SIZE, [sketch, ink]);
    near(captured(pixels, 30, 10), INK);
    near(pixels.pixel(30, 10), BLUE_INK);
  });

  it("따로 잘라 그리는 파란 레이어도 그림으로 뜰 때는 원고의 색이다", () => {
    // 클리핑한 지우개 획이 끼면 그 위의 클리핑 레이어는 묶음에 들지 않고 따로 잘라 그린다.
    const base = line("base", 10, { strokeWidth: 20, stroke: "#808080" });
    const eraser = line("eraser", 10, { mode: "eraser", points: [5, 10, 8, 10], clipBelow: true });
    const clipped = line("clipped", 10, { points: [30, 10, 55, 10], clipBelow: true });
    setStudioColoredLayers(new Set(["clipped"]));
    const pixels = drawStudioPage(SIZE, [base, eraser, clipped]);
    near(pixels.pixel(45, 10), BLUE_INK);
    near(captured(pixels, 45, 10), INK);
    near(pixels.pixel(45, 10), BLUE_INK);
  });

  it("저장한 레이어 보기를 한꺼번에 내보낼 때도 원고의 색이 나간다", async () => {
    setStudioColoredLayers(new Set(["sketch"]));
    const elements = [sketch, ink];
    const pixels = createStudioKonvaPixels(SIZE.width, SIZE.height);
    const paper = new studioKonvaRuntime.Layer();
    paper.add(new studioKonvaRuntime.Rect({ name: "bg", ...SIZE, fill: "#fff" }));
    pixels.stage.add(paper);
    paper.moveToBottom();
    pixels.render(<Group name={STUDIO_KONVA_DOCUMENT_SHADOW_NAME}><StudioCanvasViewportDocumentLayer {...studioDocumentLayerProps(SIZE, elements)} /></Group>);
    const sent: StudioPixel[] = [];
    const originalToDataURL = pixels.stage.toDataURL.bind(pixels.stage);
    Object.assign(pixels.stage, {
      toDataURL: (config: Parameters<typeof originalToDataURL>[0]) => {
        sent.push(pixels.exportedPixel(30, 10, 1));
        return originalToDataURL(config);
      },
    });
    const page: PageState = { id: "page", elements, groups: [], canvasW: SIZE.width, canvasH: SIZE.height, bg: "#fff", bgGrad: null,
      layerComps: [{ id: "comp", name: "선화만", createdAt: 0, layerStates: {} }] };
    const ref = <Value,>(current: Value) => ({ current });
    const pagesHistoryRef = ref([[page]]), pagesHiRef = ref(0);
    const master = { elements: [] };
    const captureCommitRef = ref({ pageId: page.id, page, historyIndex: 0, master, exporting: false, timelapse: false, masterEditMode: false });
    const click = vi.fn();
    const announce = vi.fn();
    vi.stubGlobal("document", { createElement: () => ({ click, remove() {} }), body: { appendChild() {} } });
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 1));
    const deps = {
      editorNavigationCrdtSlice: {
        pagesHistoryRef, pagesHiRef, pages: [page], currentPageIdRef: ref("page"), editorMountedRef: ref(true), pendingStrokeCommitsRef: ref(null),
        documentSaveInFlightRef: ref(false), setPagesHistoryState: vi.fn(),
      },
      artboardMacroSlice: {}, filterBrushStateSlice: { announceDrawingShortcut: announce }, pageCommitAndSharingSlice: {},
      canvasInsertionSlice: { preserveStudioViewBeforeCapture: vi.fn() },
      canvasToolsAndExportSlice: { captureCommitRef, setIsExporting: (exporting: boolean) => { captureCommitRef.current = { ...captureCommitRef.current, exporting }; } },
      documentAndLayerToolsSlice: { captureReadyStageForPage: async (target: PageState, onReady: (ready: PageState) => void, wait: StudioCaptureWaitOptions) => {
        const view = getStudioLayerCompCaptureView()!;
        expect(view.original).toBe(page);
        markStudioLayerCompCaptureViewRendered(view);
        return waitForStudioCaptureReady({ ...wait, pageId: target.id, getStage: () => pixels.stage, getRenderedPageId: () => page.id,
          waitForFonts: async () => {}, nextFrame: async () => {}, document: {
            drawingRef: ref(null), drawingPointerTransportRef: ref(null), pendingStrokeCommitsRef: ref(null), flushPendingStrokes: () => {},
            pagesHistoryRef, pagesHiRef, captureCommitRef, master, onReady, layerCompProjection: wait.layerCompProjection,
          } });
      } },
    } as unknown as Parameters<typeof useLayerCompSlice>[0];
    let handlers: ReturnType<typeof useLayerCompSlice>["studioLayerCompHandlers"] | undefined;
    const Host = () => { handlers = useLayerCompSlice(deps).studioLayerCompHandlers; return null; };
    try {
      createStudioKonvaPixels(1, 1).render(<Host />);
      await handlers!.onBatchExportLayerComps([{ compId: "comp", fileName: "comp.png", compName: "선화만" }]);
      expect(sent, JSON.stringify(announce.mock.calls)).toHaveLength(1);
      expect(click).toHaveBeenCalledOnce();
      near(sent[0]!, INK);
      near(pixels.pixel(30, 10), BLUE_INK);
      expect(pagesHistoryRef.current[0]![0]).toBe(page);
      expect(deps.editorNavigationCrdtSlice.setPagesHistoryState).not.toHaveBeenCalled();
      expect(getStudioLayerCompCaptureView()).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it("지우개 획은 파랗게 보기로 한 폴더에 있어도 지우기만 한다", () => {
    setStudioColoredLayers(new Set(["layer"]));
    const pixels = drawStudioPage(SIZE, 
      [{ ...sketch, groupId: "layer" }, line("erase", 10, { mode: "eraser", groupId: "layer", points: [40, 10, 55, 10] })], { groups: [{ id: "layer", name: "밑그림" }] },
    );
    near(pixels.pixel(15, 10), BLUE_INK);
    near(pixels.pixel(48, 10), [0, 0, 0, 0]);
  });
});
