/**
 * 합성 모드를 하나씩, 모드가 지나는 모든 길로 보내 본다.
 *
 * 저장하고 옮기고 그리고 내보내는 곳이 저마다 모드를 알아보아야 한다. 한 곳이라도 모르면 레이어가 말없이 보통이 된다. 길마다 모드가 그대로 남거나, 달라지는
 * 것을 알리거나, 받지 않고 다른 길에 넘기는지 확인한다. 아직 보통이 되는 모드는 길마다 `lost`에 적는다. 그 목록이 늘어도 줄어도 실패한다.
 */
import { STUDIO_BLEND_MODE_IDS, type StudioBlendModeId } from "@toonstudio/contracts/studio-blend-mode";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioTestCanvas, drawStudioTestPage, readStudioTestCanvas, studioRandomBytes, studioTestImage, studioTestPicture,
} from "../__fixtures__/studio-page-pixels.test-support";
import { STUDIO_BRUSH_BLEND_GROUPS } from "../brush/studio-brush-composite-settings";
import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { renderStudioExportCompositePreviewToCanvas, type StudioExportPreviewElement } from "../export/studio-export-composite-preview";
import { STUDIO_TO_PSD_BLEND_MODE } from "../export/studio-psd-blend-modes";
import { exportPageToSvg, type SvgExportEl } from "../export/studio-svg-export";
import { exportStudioCurrentPageVectorPdf } from "../export/studio-vector-pdf-product";
import { createStudioLiveAdjustment } from "../live/live-adjustment";
import { studioLiveGesturePreviewRendererOf } from "../live/studio-live-gesture-preview-publisher";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { DEFAULT_WATERMARK } from "../publishing/watermark";
import { createStudioSkiaDocumentProjector } from "../render/studio-skia-document-plan";
import { createStudioLiveAdjustmentPlan } from "../studio-adjustment-layer-runtime";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { EXTENDED_BLEND_MODES, isStudioExtendedBlendModeId } from "../studio-extended-blend";
import { createStudioMacroSession, recordStudioMacroCommand, startStudioMacroRecording } from "../studio-macro-recorder";
import { studioMacroSessionToAutoActionSet } from "../studio-macro-to-auto-actions";
import { exportStudioAutoActionSetJson, importStudioAutoActionSetJson } from "../workspace/auto-actions";
import { resolveAdjustmentCompositeBlendMode } from "./studio-adjustment-composite-executor";
import { ADJUSTMENT_LAYER_BLEND_MODES } from "./studio-adjustment-layer";
import { planStudioLayerMergeSelected } from "./studio-layer-merge";
import { bakeStudioMergeComposite } from "./studio-layer-merge-bake";
import { createStudioLayerMergeSources } from "./studio-layer-merge-source";

import type { StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import type { DrawEl, El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

const NORMAL = "source-over";
type Mode = Exclude<StudioBlendModeId, typeof NORMAL>;
const MODES = STUDIO_BLEND_MODE_IDS.filter((mode): mode is Mode => mode !== NORMAL);

/** 캔버스가 아직 그리지 못하는 모드. 작가에게 보이는 목록에서도 빠져 있다. */
const NOT_DRAWN = ["invert"] satisfies readonly Mode[];
/** 함께 그리는 사람에게 아직 보내지 않는 모드. 서버가 먼저 받아들인 다음에 보낸다. 그때까지 그 사람에게는 획을 뗄 때까지 보통으로 보인다. */
const NOT_SENT = MODES.filter((mode) => mode === "lighter" || isStudioExtendedBlendModeId(mode));

type Fate = "그대로" | "알림" | "받지 않음" | "보통이 됨";
const kept = (isKept: boolean): Fate => (isKept ? "그대로" : "보통이 됨");

const SIZE = 8;
const byte = studioRandomBytes(5);
const color = (): StudioPixel => [byte(), byte(), byte(), 255];
const pictures = new Map(["below", "above"].map((id) => [id, studioTestPicture(SIZE, SIZE, color)]));
const image = (id: string, extra: object = {}): El => studioTestImage(id, { width: SIZE, height: SIZE, ...extra });
const inFolder = (blendMode: string): LayerGroup[] => [{ id: "group", name: "폴더", compositePath: [{ id: "folder", blendMode }] }];

/** 위 그림에 모드를 건 두 장과, 위 그림을 담은 폴더에 모드를 건 두 장. */
const pages = {
  layer: (mode: string) => ({ elements: [image("below"), image("above", { blendMode: mode })], groups: [] as LayerGroup[] }),
  folder: (mode: string) => ({ elements: [image("below"), image("above", { groupId: "group" })], groups: inFolder(mode) }),
};
type PageOf = (mode: string) => { readonly elements: El[]; readonly groups: LayerGroup[] };

/** `draw`가 만든 그림이 보통으로 얹은 그림과 다른지. */
const mixes = (draw: (mode: string) => ArrayLike<number>) => (mode: Mode): Fate => {
  const plain = draw(NORMAL);
  return kept(Array.from(draw(mode)).some((value, index) => value !== plain[index]));
};
const onCanvas = (page: PageOf) => (mode: string) => {
  const { elements, groups } = page(mode);
  return drawStudioTestPage(elements, pictures, { width: SIZE, height: SIZE, groups });
};
const inExportWindow = (page: PageOf) => (mode: string) => {
  const canvas = createStudioTestCanvas(SIZE, SIZE);
  renderStudioExportCompositePreviewToCanvas(canvas, {
    page: { id: "page", bg: "#ffffff", canvasH: SIZE, ...page(mode) } as { readonly id: string; readonly elements: readonly StudioExportPreviewElement[] },
    canvasWidth: SIZE, canvasHeight: SIZE, exportFormat: "png", exportTransparent: false, watermark: DEFAULT_WATERMARK, maxPreviewEdge: SIZE,
    imageCache: new Map([...pictures].map(([id, picture]) => [id, Object.assign(picture, { complete: true, naturalWidth: SIZE }) as unknown as HTMLImageElement])),
  });
  return readStudioTestCanvas(canvas);
};

const base = { id: "one", x: 0, y: 0, width: 40, height: 20, rotation: 0 };
const stroke = (mode?: string): DrawEl & El =>
  ({ id: "one", type: "draw", kind: "freehand", mode: "pen", brush: "pen", points: [0, 0, 20, 10, 40, 20], stroke: "#336699", strokeWidth: 4, sampleSpacing: 1, blendMode: mode });
/** 모드를 걸 수 있는 것마다 하나씩. */
const elementsOf = (mode: string): Record<string, El> => ({
  그림: { ...base, type: "image", src: "data:image/png;base64,AAAA", blendMode: mode },
  글자: { ...base, type: "text", text: "쾅", fontSize: 12, fill: "#000000", blendMode: mode },
  컷: { ...base, type: "frame", blendMode: mode },
  도형: { id: "one", type: "draw", kind: "rect", points: [0, 0, 40, 20], stroke: "#111111", strokeWidth: 2, fill: "#ff0000", blendMode: mode },
  획: stroke(mode),
});

/** GPU로 그리는 길. 모르는 것이 하나라도 있으면 페이지를 받지 않고, 그때는 캔버스로 그린다. */
const onGpu = (elements: readonly El[], groups: readonly LayerGroup[], mode: Mode): Fate => {
  const { supported, items } = createStudioSkiaDocumentProjector().project(elements, "classic", new Map(), elements, { groups });
  if (!supported) return "받지 않음";
  return kept(items.some(({ image: picture, folder }) => (picture ?? folder)?.blendMode === mode));
};
const toSvg = (elements: readonly unknown[], groups: readonly LayerGroup[]): Fate => {
  const { svg, skipped } = exportPageToSvg({ width: 40, height: 20, bg: "#ffffff", elements: elements as SvgExportEl[], groups: [...groups] });
  return skipped.some(({ label }) => typeof label === "object" && label.code.startsWith("blendMode")) ? "알림" : kept(svg.includes("mix-blend-mode:"));
};

/** 원고 파일로 저장했다가 다시 연 페이지에 모드가 남아 있는지. */
const inProjectFile = (elements: readonly El[], groups: readonly LayerGroup[], mode: Mode): Fate => {
  const page = { id: "page", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements, groups };
  const project = { version: 2, title: "합성", description: "", tagsText: "", currentPageId: "page", webtoonTheme: "classic", panelGutter: 24, pagesList: [page] };
  return kept(JSON.stringify(parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(project))).pagesList[0]).includes(`"blendMode":"${mode}"`));
};

const recorded = (blendMode: string) =>
  studioMacroSessionToAutoActionSet(recordStudioMacroCommand(startStudioMacroRecording(createStudioMacroSession("모드"), 1), { type: "set-blend-mode", blendMode }));
const modeIn = ({ commands }: { readonly commands: readonly object[] }) => commands.map((command) => ("blendMode" in command ? command.blendMode : null))[0];

/** 레이어 두 장을 합친 그림. */
async function merged(blendMode: string): Promise<ArrayLike<number>> {
  const { elements } = pages.layer(blendMode);
  const planned = planStudioLayerMergeSelected({ items: elements, selectedIds: elements.map(({ id }) => id) });
  if (!planned.ok) throw new Error(planned.reason);
  let pixels: ArrayLike<number> = [];
  await bakeStudioMergeComposite({
    plan: planned.plan, sources: createStudioLayerMergeSources(elements, planned.plan.removeIds, []), newId: "merged",
    loadImage: async (src) => pictures.get(src)!, createCanvas: createStudioTestCanvas,
    encodePng: async (canvas) => { pixels = readStudioTestCanvas(canvas); return "merged"; },
  });
  return pixels;
}

/** 획을 제 색으로 덧그리면, 페이지 그림에 섞여 있던 모습을 덮는다. */
async function inVectorPdf(drawElement: DrawEl, groups: readonly LayerGroup[]): Promise<Fate> {
  const canvas = Object.assign(createStudioTestCanvas(40, 20), {
    toBlob: (callback: BlobCallback) => callback(new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)], { type: "image/jpeg" })),
  });
  vi.stubGlobal("HTMLCanvasElement", canvas.constructor);
  return kept((await exportStudioCurrentPageVectorPdf({ canvas, logicalWidth: 40, logicalHeight: 20, title: "모드", drawElements: [drawElement], groups })).vectorStrokeCount === 0);
}

interface Path {
  readonly name: string;
  readonly fateOf: (mode: Mode) => Fate | Promise<Fate>;
  readonly lost?: readonly Mode[];
}
const PATHS: readonly Path[] = [
  { name: "화면에 그리는 레이어", fateOf: mixes(onCanvas(pages.layer)), lost: NOT_DRAWN },
  { name: "화면에 그리는 폴더", fateOf: mixes(onCanvas(pages.folder)), lost: NOT_DRAWN },
  { name: "원고 파일의 레이어", fateOf: (mode) => inProjectFile(pages.layer(mode).elements, [], mode) },
  { name: "원고 파일의 폴더", fateOf: (mode) => inProjectFile([], inFolder(mode), mode) },
  { name: "저장한 브러시", fateOf: (mode) => kept(normalizeStudioBrushDynamicsSettings({ strokeBlendMode: mode }).strokeBlendMode === mode), lost: NOT_DRAWN },
  { name: "녹음한 매크로를 바꾼 자동 액션", fateOf: (mode) => kept(modeIn(recorded(mode)) === mode) },
  { name: "자동 액션 파일", fateOf: (mode) => kept(modeIn(importStudioAutoActionSetJson(exportStudioAutoActionSetJson(recorded(mode)))) === mode) },
  { name: "긋는 동안 함께 그리는 사람에게 보내는 미리보기", fateOf: (mode) => kept(studioLiveGesturePreviewRendererOf(stroke(mode)).blendMode === mode), lost: NOT_SENT },
  { name: "레이어 합치기", fateOf: async (mode) => { const [mixed, plain] = [await merged(mode), await merged(NORMAL)]; return mixes((name) => (name === NORMAL ? plain : mixed))(mode); } },
  { name: "내보내기 창의 그림 속 레이어", fateOf: mixes(inExportWindow(pages.layer)) },
  { name: "내보내기 창의 그림 속 폴더", fateOf: mixes(inExportWindow(pages.folder)) },
  { name: "PSD의 합성 모드", fateOf: (mode) => kept((STUDIO_TO_PSD_BLEND_MODE[mode] ?? "normal") !== "normal") },
  ...Object.keys(elementsOf(NORMAL)).map((kind): Path => ({ name: `SVG의 ${kind}`, fateOf: (mode) => toSvg([elementsOf(mode)[kind]], []) })),
  { name: "SVG의 폴더", fateOf: (mode) => toSvg([{ ...elementsOf(NORMAL).도형, groupId: "group" }], inFolder(mode)) },
  ...Object.keys(elementsOf(NORMAL)).map((kind): Path => ({ name: `GPU로 그리는 ${kind}`, fateOf: (mode) => onGpu([elementsOf(mode)[kind]!], [], mode) })),
  { name: "GPU로 그리는 폴더", fateOf: (mode) => onGpu([{ ...elementsOf(NORMAL).그림!, groupId: "group" }], inFolder(mode), mode) },
  { name: "벡터 PDF의 획", fateOf: (mode) => inVectorPdf(stroke(mode), []) },
  { name: "벡터 PDF에서 폴더에 든 획", fateOf: (mode) => inVectorPdf({ ...stroke(), groupId: "group" }, inFolder(mode)) },
  {
    name: "보정 레이어",
    fateOf: (blendMode) => kept(createStudioLiveAdjustmentPlan({ ...createStudioLiveAdjustment("lens", 8, 8), blendMode }, ["below"], false).passes.some((pass) => "blendMode" in pass && pass.blendMode === blendMode)),
  },
  // 저장된 원고의 모습이 바뀌므로 더하기(발광)은 그대로 둔다.
  { name: "조정 레이어", fateOf: (mode) => kept(resolveAdjustmentCompositeBlendMode(mode) === mode), lost: ["lighter", ...NOT_DRAWN] },
];

// 내보내기 창의 그림은 장을 `document`로 만든다. Konva가 Node에서 쓰는 캔버스를 깐다.
beforeEach(() => vi.stubGlobal("document", { createElement: () => createStudioTestCanvas(1, 1) }));
afterEach(() => vi.unstubAllGlobals());

describe("합성 모드가 지나는 길", () => {
  it.each(PATHS)("$name: 모드가 말없이 보통이 되지 않는다", async ({ fateOf, lost = [] }) => {
    const fates = await Promise.all(MODES.map(async (mode) => [mode, await fateOf(mode)] as const));
    expect(fates.filter(([, fate]) => fate === "보통이 됨").map(([mode]) => mode)).toEqual(lost);
  });

  it("고르는 목록에는 화면이 그리는 모드를 모두 보이고, 그리지 못하는 모드는 보이지 않는다", () => {
    const drawn = [NORMAL, ...MODES.filter((mode) => mixes(onCanvas(pages.layer))(mode) === "그대로")];
    expect(STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => id)).toEqual(drawn);
    expect(STUDIO_BRUSH_BLEND_GROUPS.flatMap(({ modes }) => modes.map(({ id }) => id)).toSorted()).toEqual(drawn.toSorted());
    // 병합할 때만 쓰는 마커는 화면이 그리지 않아도 된다.
    expect(EXTENDED_BLEND_MODES.map(({ id }) => id)).toEqual([...drawn.filter(isStudioExtendedBlendModeId), "marker"]);
    expect(ADJUSTMENT_LAYER_BLEND_MODES.filter(({ value }) => value !== NORMAL && resolveAdjustmentCompositeBlendMode(value) !== value)).toEqual([]);
  });
});
