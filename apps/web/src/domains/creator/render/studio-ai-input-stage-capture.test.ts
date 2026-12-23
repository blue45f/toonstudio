/** GPU가 그리지 못하는 원고를 무대에서 떠내 보낼 때, 보낼 그림의 색을 화소로 본다. */
import "konva/napi-backend";
import { Util } from "konva/lib/Util";
import { describe, expect, it, vi } from "vitest";

import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { captureStudioAiInput, type StudioAiInputCaptureHost } from "./studio-ai-input-capture";
import { studioKonvaRuntime } from "./studio-konva-runtime";

import type { StudioAiCanvasCaptureRequest } from "../ai/assist/assist-canvas-ai-capture";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

const { Stage, Layer, Group, Rect } = studioKonvaRuntime;
const [WIDTH, HEIGHT] = [300, 450];
const stroke = (id: string, extra: Partial<El> = {}): El => ({ id, type: "draw", kind: "freehand", mode: "pen", brush: "pencil", points: [0, 0, 1, 1], stroke: "#2563eb", strokeWidth: 4, ...extra }) as unknown as El;
const page = (elements: El[]): PageState => ({ id: "page", canvasW: WIDTH, canvasH: HEIGHT, bg: "#ffc0cb", bgGrad: null, elements, groups: [] }) as PageState;

/** 종이, 격자, 문서, 선택 장식, 도구 초안이 저마다 다른 세로줄을 칠한 무대. 화면은 두 배로 보고 있다. */
function stageOf(drawn: readonly string[], { documentVisible = true } = {}) {
  const stage = new Stage({ width: WIDTH * 2, height: HEIGHT * 2, scale: { x: 2, y: 2 }, container: undefined as unknown as HTMLDivElement });
  const column = (x: number, fill: string, attrs: object = {}) => new Rect({ x: x * 10, y: 0, width: 50, height: HEIGHT, fill, ...attrs });
  const paper = new Layer(); paper.add(column(0, "#ffc0cb", { name: "bg", width: WIDTH }), column(25, "#808080", { name: "paper-grain" }));
  const group = new Group({ name: STUDIO_KONVA_DOCUMENT_SHADOW_NAME, visible: documentVisible });
  drawn.forEach((id, index) => group.add(column(index * 5, "#2563eb", { studioElementId: id })));
  const art = new Layer(); art.add(column(10, "#00ff00"), group, column(15, "#ff0000", { name: "selection" }));
  const tools = new Layer(); tools.add(column(20, "#ffff00"));
  stage.add(paper, art, tools);
  return stage;
}

function send(value: PageState, stage: ReturnType<typeof stageOf>, { request = {}, master = [] }: { request?: Partial<StudioAiCanvasCaptureRequest>; master?: readonly El[] } = {}) {
  const input: StudioAiInputCaptureHost = {
    activePage: value, currentPageId: value.id, masterElements: master, masterEditMode: false, ensureSharedDocumentAvailableForExport: () => true,
    captureReadyStageForPage: async (ready, onReady) => { onReady?.(ready); return stage as unknown as StudioExportStageLike; },
    preserveStudioViewBeforeCapture: () => undefined, setIsExporting: () => undefined,
  };
  return captureStudioAiInput(input, {
    pageId: value.id, elements: value.elements, excludedIds: new Set(), scope: "visible", background: "white", frameTheme: "soft", maxEdge: 1024, signal: new AbortController().signal, ...request,
  }, () => true, { capture: async () => ({ status: "unsupported", reason: "unsupported-element" }) });
}

/** 보낼 PNG의 한가운데 줄에서 읽은 색. */
async function colors(dataUrl: string, xs: readonly number[]) {
  const image = Util.createImageElement();
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = reject; image.src = dataUrl; });
  const canvas = Object.assign(Util.createCanvasElement(), { width: image.width, height: image.height });
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  return xs.map((x) => [...context.getImageData(x * 10, Math.floor(image.height / 2), 1, 1).data]);
}

describe("GPU가 그리지 못하는 원고의 AI 입력", () => {
  it("무대에 그려 둔 문서만 보낸다. 종이, 격자, 선택 장식, 도구 초안은 넣지 않는다", async () => {
    const stage = stageOf(["연필"]);
    const sent = await send(page([stroke("연필")]), stage);
    expect(sent).toMatchObject({ width: WIDTH, height: HEIGHT, documentWidth: WIDTH, documentHeight: HEIGHT });
    const white = [255, 255, 255, 255];
    expect(await colors(sent.dataUrl, [2, 7, 12, 17, 22, 27])).toEqual([[37, 99, 235, 255], white, white, white, white, white]);
    // 떠낸 뒤 화면은 그대로다.
    expect(stage.find((node: { visible(): boolean }) => !node.visible())).toEqual([]);
    expect([stage.width(), stage.scaleX()]).toEqual([WIDTH * 2, 2]);
  });

  it("투명 배경으로 보낼 때는 그리지 않은 곳을 비워 둔다", async () => {
    const sent = await send(page([stroke("연필")]), stageOf(["연필"]), { request: { background: "transparent" } });
    expect(await colors(sent.dataUrl, [2, 7])).toEqual([[37, 99, 235, 255], [0, 0, 0, 0]]);
  });

  it("줄여 보내는 크기가 정수가 아니어도 GPU로 떠낸 것과 같은 크기로 맞춘다", async () => {
    const sent = await send(page([stroke("연필")]), stageOf(["연필"]), { request: { maxEdge: 320 } });
    expect([sent.width, sent.height]).toEqual([Math.ceil(WIDTH * (320 / HEIGHT)), 320]);
  });

  it.each([
    ["나만 숨긴 요소가 무대에 남아 있으면", ["연필", "비밀"], page([stroke("연필"), stroke("비밀")]), { request: { excludedIds: new Set(["비밀"]) } }],
    ["나만 숨긴 마스터 요소가 있으면", ["연필"], page([stroke("연필")]), { request: { excludedIds: new Set(["로고"]) }, master: [stroke("로고")] }],
    ["원고에 있는데 무대에 없는 요소가 있으면", ["연필"], page([stroke("연필"), stroke("목탄")]), {}],
  ] as const)("%s 보내지 않는다", async (_when, drawn, value, options) => {
    const stage = stageOf(drawn); const read = vi.spyOn(stage, "toCanvas");
    await expect(send(value, stage, options)).rejects.toMatchObject({ code: "unsupported", detail: "unsupported-element" });
    expect(read).not.toHaveBeenCalled();
  });

  it("GPU 화면이 문서를 맡아 무대가 비어 있으면 보내지 않는다", async () => {
    await expect(send(page([stroke("연필")]), stageOf(["연필"], { documentVisible: false }))).rejects.toMatchObject({ code: "unsupported" });
  });
});
