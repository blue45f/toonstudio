/**
 * 편집 화면이 쓰는 도구 레이어를 실제로 띄워, 지금 페이지의 재단 안내선이 그림 위에 얹히고 떠 낸 그림과 뽑은 색에서는 빠지는지 본다.
 *
 * jsdom은 캔버스를 그리지 못하므로 Node에서 Konva의 Skia 캔버스에 그려 화소를 읽는다.
 */
import { readFileSync } from "node:fs";

import "konva/napi-backend";
import { Group, KonvaRenderer, Layer } from "react-konva/lib/ReactKonvaCore";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findCanvasesWithoutArtwork } from "../drawing/studio-hover-eyedropper-and-assist";
import { createStudioLiveTransformDraftStore } from "../live/live-transform-draft-store";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { StudioDraftPreviewStore } from "../workspace/draft-preview-store";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { StudioCanvasViewportToolLayers, type StudioCanvasViewportToolLayersProps } from "./StudioCanvasViewportToolLayers";

import type { DrawEl } from "../studio-element-model";

// 끌기 레이어는 판에 DOM 속성을 적는데 Node의 판에는 속성이 없다. 이 시험이 보는 것과 상관없어 뺀다.
vi.mock("../live/live-transform-surface", async (original) => ({ ...(await original<object>()), attachStudioLiveTransformSurface: () => undefined }));
// 획 미리보기 레이어도 판에 합성 방식을 적어 둔다.
const createCanvas = studioKonvaRuntime.Util.createCanvasElement;
studioKonvaRuntime.Util.createCanvasElement = () => Object.assign(createCanvas(), { dataset: {} });

const SIZE = 100;
const TRIM_X = 20;
const FRAMES = [{ trim: { x: TRIM_X, y: 20, width: 60, height: 60 }, bleed: 10, inner: null }];
/** 도련선보다 바깥이라 재단 안내선이 지나지 않는 자리. */
const GUIDE_X = 5;
const STROKE_X = 96;
const stroke = (id: string): DrawEl => ({ id, type: "draw", kind: "freehand", mode: "pen", points: [STROKE_X, 10, STROKE_X, 50, STROKE_X, 90], stroke: "#ff0000", strokeWidth: 4 });

/** 선택 도구를 들고 아무것도 고르지 않은 화면. 그때 읽지 않는 값은 적지 않는다. */
const idle = (): Partial<StudioCanvasViewportToolLayersProps> => ({
  tool: "select", effScale: 1, isExporting: false, canvasW: SIZE, canvasH: SIZE,
  liveTransformDraftStore: createStudioLiveTransformDraftStore(), draftPreviewStore: new StudioDraftPreviewStore(),
  singleObjectDragLayerRef: { current: null }, marqueeRectNodeRef: { current: null },
  guides: { x: [], y: [] }, smartGuides: { segments: [], spacings: [] }, userGuides: [], symmetryType: "none", vanishingPoints: [], sharedGutters: [],
  nodeEditHandles: [], bubbleShapeHandles: [], puppetWarpPins: [],
});

const stages: InstanceType<typeof studioKonvaRuntime.Stage>[] = [];
afterEach(() => { for (const stage of stages.splice(0)) stage.destroy(); });

function mount(props: Partial<StudioCanvasViewportToolLayersProps>) {
  // Node에는 무대를 붙일 DOM이 없다. Konva는 그때 `container` 없이 만드는데, 타입은 늘 있다고 본다.
  const stage = new studioKonvaRuntime.Stage({ width: SIZE, height: SIZE, container: undefined as unknown as HTMLDivElement });
  stages.push(stage);
  const fail = (error: unknown) => { throw error; };
  const root = KonvaRenderer.createContainer(stage, 1, null, false, null, "", fail, fail, fail, () => undefined, null);
  const render = (change: Partial<StudioCanvasViewportToolLayersProps> = {}) => {
    KonvaRenderer.updateContainerSync(<>
      <Layer><Group name={STUDIO_KONVA_DOCUMENT_SHADOW_NAME} /></Layer>
      <StudioCanvasViewportToolLayers {...({ ...props, ...change } as StudioCanvasViewportToolLayersProps)} />
    </>, root, null, null);
    KonvaRenderer.flushSyncWork();
  };
  const isPainted = (canvas: HTMLCanvasElement, x: number): boolean => canvas.getContext("2d")?.getImageData(x, 0, 1, SIZE).data.some((value, index) => index % 4 === 3 && value > 0) ?? false;
  render();
  return {
    render,
    /** 세로줄 x에 무언가 그린 레이어의 차례. */
    layersAt(x: number): readonly number[] {
      return stage.getLayers().flatMap((layer, index) => { layer.draw(); return isPainted(layer.getNativeCanvasElement(), x) ? [index] : []; });
    },
    isCaptured: (x: number): boolean => isPainted(stage.toCanvas({ pixelRatio: 1 }), x),
    /** 길게 눌러 색을 뽑을 때 읽는 레이어의 차례. */
    layersReadByEyedropper(): readonly number[] {
      const skipped = findCanvasesWithoutArtwork(stage.getLayers());
      return stage.getLayers().flatMap((layer, index) => skipped.has(layer.getNativeCanvasElement()) ? [] : [index]);
    },
  };
}

describe("편집 화면의 재단 안내선", () => {
  it("처음 불러오는 중 페이지를 떠나도 안내선이 남지 않고, 돌아오면 같은 위치에 나타난다", async () => {
    const view = mount({ ...idle(), printFrames: undefined });
    expect(view.layersAt(TRIM_X)).toEqual([]);
    view.render({ printFrames: FRAMES });
    view.render({ printFrames: undefined });
    await vi.dynamicImportSettled();
    expect(view.layersAt(TRIM_X)).toEqual([]);
    view.render({ printFrames: FRAMES, isExporting: true });
    expect(view.layersAt(TRIM_X)).toEqual([]);
    view.render({ printFrames: FRAMES });
    await vi.waitFor(() => expect(view.layersAt(TRIM_X)).toHaveLength(1));
    expect(view.isCaptured(TRIM_X)).toBe(false);
  });
  it("맨 위의 안내선 바로 아래에 한 겹으로 얹고, 무대를 떠 낸 그림에는 넣지 않는다", async () => {
    const view = mount({ ...idle(), printFrames: FRAMES, userGuides: [{ id: "guide", type: "v", pos: GUIDE_X }] });
    await vi.waitFor(() => expect(view.layersAt(TRIM_X)).toHaveLength(1));
    await vi.waitFor(() => expect(view.layersAt(GUIDE_X)).toHaveLength(1));
    const [frame, ...others] = view.layersAt(TRIM_X);
    expect(others).toEqual([]);
    expect(view.layersAt(GUIDE_X)).toEqual([frame! + 1]);
    expect(view.isCaptured(TRIM_X)).toBe(false);
  });

  it("재단 안내선이 없는 페이지로 옮기거나 내보내는 동안에는 걷고, 돌아오면 다시 얹는다", async () => {
    const view = mount({ ...idle(), printFrames: FRAMES });
    await vi.waitFor(() => expect(view.layersAt(TRIM_X)).toHaveLength(1));
    const shown = view.layersAt(TRIM_X);
    expect(shown).toHaveLength(1);
    for (const change of [{ printFrames: undefined }, { isExporting: true }]) {
      view.render(change);
      expect(view.layersAt(TRIM_X)).toEqual([]);
      view.render();
      expect(view.layersAt(TRIM_X)).toEqual(shown);
    }
  });

  it("길게 눌러 색을 뽑을 때 안내선은 읽지 않고, 끌고 있는 그림과 아직 원고에 확정하지 않은 획은 읽는다", async () => {
    const draftPreviewStore = new StudioDraftPreviewStore();
    draftPreviewStore.settle(stroke("settled"));
    draftPreviewStore.setActive(stroke("active"));
    const singleObjectDragLayerRef: { current: InstanceType<typeof studioKonvaRuntime.Layer> | null } = { current: null };
    const inactive = { isActive: false } as never;
    const view = mount({
      ...idle(), tool: "draw", canvasInteractionBlocked: true, printFrames: FRAMES, userGuides: [{ id: "guide", type: "v", pos: GUIDE_X }],
      draftPreviewStore, singleObjectDragLayerRef,
      liveDraftLayerRef: { current: null }, liveDraftVisualRef: { current: stroke("live") }, liveDraftDirectRef: { current: true },
      gpuLiveInkPinnedRef: { current: false }, livingInkOverlayVisibleRef: { current: false }, liveInkOverlayRendererRef: { current: inactive },
      liveRetainedMediaOverlayRenderer: inactive, liveDynamicBrushOverlayRenderer: inactive, liveStampOverlayRenderer: inactive, liveWetInkOverlayRenderer: inactive,
    });
    await vi.waitFor(() => expect(view.layersAt(TRIM_X)).toHaveLength(1));
    const strokes = view.layersAt(STROKE_X);
    expect(strokes).toHaveLength(3);
    expect(view.layersReadByEyedropper()).toEqual([0, singleObjectDragLayerRef.current?.getZIndex(), ...strokes]);
    for (const x of [TRIM_X, GUIDE_X]) expect(view.layersReadByEyedropper()).not.toContain(view.layersAt(x)[0]);
  });

  it("편집기는 지금 페이지의 재단 안내선을 무대와 설정 패널에 넘긴다", () => {
    const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(source("./StudioCanvasViewportStageHost.tsx")).toContain("buildStudioToolLayerProps(");
    expect(source("./studio-stage-layer-props.ts")).toContain("printFrames: viewport.activePage.printFrames");
    expect(source("../studio-cuttoon-editor/StudioCuttoonEditorInspectorColumn.tsx")).toContain("hasPrintFrames={activePage.printFrames !== undefined}");
  });
});
