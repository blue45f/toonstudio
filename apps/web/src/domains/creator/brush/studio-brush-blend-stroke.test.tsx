/**
 * 브러시에서 고른 혼합 모드가 그은 획을 끝까지 따라가는지 본다.
 *
 * 저장, 함께 그리기, 화면, 내보내기 가운데 한 곳이라도 모드를 모르면 획이 말없이 보통이 된다. 그래서 선택 칸에 보이는 모드를 하나씩 끝까지 따라간다.
 */
import { initializeCanvas, readPsd } from "ag-psd";
import { Util } from "konva/lib/Util";
import { Group, Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { renderStudioDocumentTree } from "../canvas/studio-document-tree";
import { STUDIO_TO_PSD_BLEND_MODE } from "../export/studio-psd-blend-modes";
import { exportPagePsd } from "../export/studio-psd-export";
import { exportPageToSvg } from "../export/studio-svg-export";
import { studioSvgBlend } from "../export/studio-svg-export-elements";
import { buildStudioLiveAdjustmentRenderTree } from "../live/live-adjustment";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";
import { STUDIO_LIVE_GESTURE_PREVIEW_BLEND_MODES } from "../live/studio-live-gesture-preview";
import { studioLiveGesturePreviewRendererOf } from "../live/studio-live-gesture-preview-publisher";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { createStudioSkiaDocumentProjector } from "../render/studio-skia-document-plan";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { blendExtendedRgb, isStudioExtendedLayerBlendModeId } from "../studio-extended-blend";
import { isStudioBrushBlendMode, type StudioBrushBlendMode } from "./studio-brush-composite-settings";
import { normalizeStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, createBrush, listBrushes, saveBrush } from "./studio-brush-library";
import { planStudioDrawPointerStart } from "./studio-draw-pointer-start-plan";
import { StudioDrawElementNode } from "./StudioDrawElementNode";

import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";

// ag-psd도 Konva가 Node에서 쓰는 캔버스를 쓴다.
initializeCanvas((width, height) => Object.assign(Util.createCanvasElement(), { width, height }));

const MODES = STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id).filter(isStudioBrushBlendMode);
const [WIDTH, HEIGHT] = [40, 16];
const PAINT = [90, 140, 200] as const;
const INK = [200, 120, 60] as const;

/** 저장해 둔 브러시로 그은 획. 왼쪽 절반은 밑그림 위를, 오른쪽 절반은 빈 종이를 지난다. */
function strokeWith(mode: StudioBrushBlendMode): DrawEl & El {
  const cells = new Map<string, string>();
  const storage = {
    getItem: (key: string) => cells.get(key) ?? null,
    setItem: (key: string, value: string) => { cells.set(key, value); },
    removeItem: (key: string) => { cells.delete(key); },
  };
  saveBrush(storage, createBrush("섞는 붓", { ...DEFAULT_STUDIO_BRUSH_SNAPSHOT, brushDynamics: normalizeStudioBrushDynamicsSettings({ strokeBlendMode: mode }) }));
  const { element } = planStudioDrawPointerStart({
    id: `stroke-${mode}`, position: { x: 4, y: 8 }, pointer: { pointerType: "mouse", pressure: 0.5, timeStamp: 1 }, drawMode: "pen", drawShape: "line", shapeFill: false,
    color: `#${INK.map((channel) => channel.toString(16)).join("")}`, strokeWidth: 8, brushOpacity: 1, brush: "pen", stampTuning: null, brushDynamics: listBrushes(storage)[0]?.brushDynamics ?? {},
    stabilizer: 0, stabilizerMode: "standard", velocitySensitivity: 0.65, pressureCurve: 1, positionScale: 1,
    brushTip: { tiltEnabled: true, angleDeg: 45, roundness: 0.32 }, symmetry: { type: "none", centerX: 0, centerY: 0, radialCount: 6 },
  });
  // 첫 점에서 잰 입력값을 나머지 점에도 적는다.
  const samples = Object.entries(element).flatMap(([key, value]) => (Array.isArray(value) && value.length === 1 ? [[key, [value[0], value[0], value[0]]]] : []));
  return { ...element, ...Object.fromEntries(samples), points: [4, 8, 20, 8, 36, 8] } as DrawEl & El;
}

const STROKES = MODES.map(strokeWith);
const PAGE: PageState = { id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: STROKES };
const modesOf = (page: { readonly elements: readonly unknown[] } | undefined) => page?.elements.map((element) => {
  const { id, blendMode } = element as El;
  return [id, blendMode];
});

/** 원고를 화면과 같은 렌더 트리로 그린다. */
function draw(stroke: DrawEl & El) {
  const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
  pixels.render(
    <>
      <Rect width={WIDTH / 2} height={HEIGHT} fill={`rgb(${PAINT.join()})`} />
      {renderStudioDocumentTree(buildStudioLiveAdjustmentRenderTree([stroke], () => true), {
        renderElement: (element) => <Group key={element.id} studioElementId={element.id}><StudioDrawElementNode el={element as DrawEl} /></Group>,
        isDrawn: () => true, underlay: null, pointsDraft: null, contextRevision: "", pixelRatio: 1, elementRevision: ({ id }) => id, page: { width: WIDTH, height: HEIGHT },
      })}
    </>,
  );
  return pixels;
}
/** 도장을 겹쳐 칠하면 획의 색이 한 단계 어긋날 수 있고, 섞는 식이 그 차이를 두 배까지 키운다. */
const near = (actual: readonly number[], wanted: readonly number[]) =>
  wanted.forEach((value, channel) => expect(Math.abs((actual[channel] ?? NaN) - value), `${actual.join()} ≠ ${wanted.join()}`).toBeLessThan(3));

describe("혼합 모드를 고른 브러시의 획", () => {
  it("저장한 브러시로 그은 획에 모드가 적힌다", () => {
    expect(MODES).toHaveLength(STUDIO_LAYER_BLEND_MODE_OPTIONS.length - 1);
    expect(STROKES.map(({ blendMode }) => blendMode)).toEqual(MODES);
  });

  it("원고 파일로 저장했다 열어도, 함께 그리는 사람에게 건너가도 그대로다", () => {
    const project = { version: 2, title: "합성", description: "", tagsText: "", currentPageId: "page-1", webtoonTheme: "classic", panelGutter: 24, pagesList: [PAGE] };
    expect(modesOf(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(project))).pagesList[0])).toEqual(modesOf(PAGE));

    const [author, peer] = [new StudioCrdtDocument(), new StudioCrdtDocument()];
    publishStudioCrdtSceneGraphDiff(author, [], [PAGE]);
    peer.applyUpdate(author.encodeStateAsUpdate());
    const shared = reconcileStudioCrdtSceneGraphPages<El, PageState>([], peer.getStrokes(), peer.getSceneElements(), peer.getPages(), peer.getLayerGroups());
    expect(modesOf(shared.pages[0])).toEqual(modesOf(PAGE));
    author.destroy();
    peer.destroy();
  });

  it("긋는 동안 보내는 미리보기에는 받는 쪽이 아는 모드만 적는다. 모르는 모드가 하나라도 있으면 미리보기를 통째로 잃는다", () => {
    const known: readonly string[] = STUDIO_LIVE_GESTURE_PREVIEW_BLEND_MODES;
    expect(STROKES.map((stroke) => studioLiveGesturePreviewRendererOf(stroke).blendMode)).toEqual(MODES.map((mode) => (known.includes(mode) ? mode : undefined)));
  });

  it("SVG는 같은 모드로 옮기거나, 달라지는 것을 알린다", () => {
    for (const stroke of STROKES) {
      const { svg, skipped } = exportPageToSvg({ width: WIDTH, height: HEIGHT, bg: "#ffffff", elements: [stroke] as never });
      const { css, notice } = studioSvgBlend(stroke.blendMode);
      expect(css !== null || notice !== null, stroke.blendMode).toBe(true);
      expect(svg.includes("mix-blend-mode:"), stroke.blendMode).toBe(css !== null);
      expect(skipped.map(({ label }) => label)).toEqual(notice ? [notice] : []);
    }
  });

  // 캔버스에 있는 모드는 여기서 견주지 않는다. 매끈한 펜처럼 크기를 알려 주지 않는 붓의 획은 아직 도장마다 따로 섞여(`BlendIsolationGroup`) 식과 다른 색이 된다.
  it.each(MODES.filter(isStudioExtendedLayerBlendModeId))("%s: 화면과 PNG에서 획을 한 장으로 섞고, PSD에는 획의 색과 모드를 따로 적는다", async (mode) => {
    const stroke = STROKES[MODES.indexOf(mode)]!;
    const mixed = [...blendExtendedRgb(mode, PAINT, INK), 255];
    const pixels = draw(stroke);
    near(pixels.pixel(12, 8), mixed);
    // 종이는 다른 캔버스에 있어, 밑그림이 없는 자리에서는 획의 색 그대로다.
    near(pixels.pixel(28, 8), [...INK, 255]);
    // GPU로 뽑는 길은 이런 획을 받지 않는다. 그래서 PNG도 화면의 그림을 크게 그려 만든다.
    expect(createStudioSkiaDocumentProjector().project([stroke]).supported).toBe(false);
    near(pixels.exportedPixel(12, 8, 2), mixed);

    const { blob } = await exportPagePsd(pixels.stage as never, [stroke] as never, WIDTH, HEIGHT, 1, { includeBackground: false });
    const [layer] = readPsd(await blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true }).children ?? [];
    expect(layer?.blendMode).toBe(STUDIO_TO_PSD_BLEND_MODE[mode]);
    const { data = [], width = 0 } = layer?.imageData ?? {};
    const at = ((8 - (layer?.top ?? 0)) * width + 12 - (layer?.left ?? 0)) * 4;
    near([...data.slice(at, at + 4)], [...INK, 255]);
    pixels.stage.destroy();
  });
});
