/**
 * 편집 화면이 쓰는 도구 레이어를 실제로 띄워, 지금 페이지의 재단 안내선이 그림 위에 얹히고 떠 낸 그림에서는 빠지는지 본다.
 *
 * jsdom은 캔버스를 그리지 못하므로 Node에서 Konva의 Skia 캔버스에 그려 화소를 읽는다.
 */
import { readFileSync } from "node:fs";

import "konva/napi-backend";
import { KonvaRenderer } from "react-konva/lib/ReactKonvaCore";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioLiveTransformDraftStore } from "../live/live-transform-draft-store";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { StudioDraftPreviewStore } from "../workspace/draft-preview-store";
import { StudioCanvasViewportToolLayers, type StudioCanvasViewportToolLayersProps } from "./StudioCanvasViewportToolLayers";

// 끌기 레이어는 판에 DOM 속성을 적는데 Node의 판에는 속성이 없다. 이 시험이 보는 것과 상관없어 뺀다.
vi.mock("../live/live-transform-surface", async (original) => ({ ...(await original<object>()), attachStudioLiveTransformSurface: () => undefined }));

const SIZE = 100;
const TRIM_X = 20;
const FRAMES = [{ trim: { x: TRIM_X, y: 20, width: 60, height: 60 }, bleed: 10, inner: null }];
/** 도련선보다 바깥이라 재단 안내선이 지나지 않는 자리. */
const GUIDE_X = 5;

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
    KonvaRenderer.updateContainerSync(<StudioCanvasViewportToolLayers {...({ ...props, ...change } as StudioCanvasViewportToolLayersProps)} />, root, null, null);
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
  };
}

describe("편집 화면의 재단 안내선", () => {
  it("맨 위의 안내선 바로 아래에 한 겹으로 얹고, 무대를 떠 낸 그림에는 넣지 않는다", () => {
    const view = mount({ ...idle(), printFrames: FRAMES, userGuides: [{ id: "guide", type: "v", pos: GUIDE_X }] });
    const [frame, ...others] = view.layersAt(TRIM_X);
    expect(others).toEqual([]);
    expect(view.layersAt(GUIDE_X)).toEqual([frame! + 1]);
    expect(view.isCaptured(TRIM_X)).toBe(false);
  });

  it("재단 안내선이 없는 페이지로 옮기거나 내보내는 동안에는 걷고, 돌아오면 다시 얹는다", () => {
    const view = mount({ ...idle(), printFrames: FRAMES });
    const shown = view.layersAt(TRIM_X);
    expect(shown).toHaveLength(1);
    for (const change of [{ printFrames: undefined }, { isExporting: true }]) {
      view.render(change);
      expect(view.layersAt(TRIM_X)).toEqual([]);
      view.render();
      expect(view.layersAt(TRIM_X)).toEqual(shown);
    }
  });

  it("편집기는 지금 페이지의 재단 안내선을 무대와 설정 패널에 넘긴다", () => {
    const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(source("./StudioCanvasViewportStageHost.tsx")).toContain("printFrames: activePage.printFrames");
    expect(source("../studio-cuttoon-editor/StudioCuttoonEditorInspectorColumn.tsx")).toContain("hasPrintFrames={activePage.printFrames !== undefined}");
  });
});
