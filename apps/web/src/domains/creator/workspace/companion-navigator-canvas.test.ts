import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";
import { acknowledgeStudioRasterImagePresentationDraw, registerStudioMountedRasterImagePresentation } from "../render/studio-raster-image-presentation";
import { addStudioScreenPicture } from "../render/studio-screen-picture-pool";
import { captureStudioCompanionNavigatorCanvas } from "./companion-navigator-canvas";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "./single-object-drag-layer";

import type { PageState } from "../project/page-state";
import type { captureStudioSkiaDocumentForExport } from "../render/studio-skia-document-export";
import type { El } from "../studio-element-model";
import type { SkiaDocumentRenderer } from "@toonstudio/studio-engine-skia";

type Capture = typeof captureStudioSkiaDocumentForExport;

const picture = (id: string, options: Partial<El> = {}): El => ({ id, type: "image", src: `${id} 그림`, x: 0, y: 0, width: 40, height: 80, rotation: 0, ...options } as El);
const page: PageState = { id: "페이지", bg: "#ffff00", bgGrad: null, canvasW: 100, canvasH: 200, elements: [picture("선화"), picture("밑칠")], paperGrainVisible: true };

/** 100×200 문서를 두 배로 확대하고 밀어 둔 무대. 종이는 노랑, 문서는 왼쪽이 빨강이고, GPU 화면이 문서를 맡으면 문서 그룹이 숨는다. */
function stage({ gpu }: { readonly gpu: boolean }) {
  const { stage: shown } = createStudioKonvaPixels(60, 60);
  shown.setAttrs({ scaleX: 2, scaleY: 2, x: -30, y: -50 });
  const [paper, artwork] = [new Konva.Layer(), new Konva.Layer()];
  paper.add(new Konva.Rect({ name: "bg", width: 100, height: 200, fill: "#ff0" }));
  const document = new Konva.Group({ name: STUDIO_KONVA_DOCUMENT_SHADOW_NAME, visible: !gpu });
  if (!gpu) document.add(new Konva.Rect({ width: 50, height: 200, fill: "#f00" }));
  artwork.add(document, new Konva.Rect({ name: "선택 장식", x: 80, width: 20, height: 200, fill: "#0f0" }));
  shown.add(paper, artwork);
  shown.draw();
  return shown;
}
const canvas = (width: number, height: number) => Object.assign(Konva.Util.createCanvasElement(), { width, height });
/** 문서를 화면 밖에서 그린 셈으로, 왼쪽 절반만 파랗고 나머지는 비친 그림을 준다. */
const drawn: Capture = async ({ page: target, exportScale }) => {
  const [width, height] = [Math.round(100 * exportScale), Math.round(target.canvasH * exportScale)];
  const artwork = canvas(width, height);
  const context = artwork.getContext("2d")!;
  context.fillStyle = "#00f";
  context.fillRect(0, 0, width / 2, height);
  return { status: "captured", canvas: artwork, ownedDocumentIds: [] };
};
const YELLOW = [255, 255, 0, 255], RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], GREEN = [0, 255, 0, 255];
const colors = (result: HTMLCanvasElement | null) => {
  const context = result!.getContext("2d")!;
  return [0.2, 0.7, 0.9].map((x) => [...context.getImageData(Math.floor(result!.width * x), Math.floor(result!.height / 2), 1, 1).data]);
};

function setup() {
  const renderers: { canvas: HTMLCanvasElement; dispose: ReturnType<typeof vi.fn> }[] = [];
  const createRenderer = vi.fn(async (surface: HTMLCanvasElement): Promise<SkiaDocumentRenderer> => {
    const renderer = { canvas: surface, dispose: vi.fn() };
    renderers.push(renderer);
    return { present: vi.fn(), snapshotPng: () => null, dispose: renderer.dispose };
  });
  const capture = vi.fn<Capture>(async (input, dependencies) => {
    // 실제 함수처럼 렌더러를 받아 쓰고, 끝나면 놓는다.
    (await dependencies!.createRenderer!(dependencies!.createCanvas!())).dispose();
    return drawn(input);
  });
  const run = (shown: ReturnType<typeof stage>, options: Partial<Parameters<typeof captureStudioCompanionNavigatorCanvas>[0]> = {}) => captureStudioCompanionNavigatorCanvas({
    stage: shown, geometry: { documentWidth: 100, documentHeight: 200, effectiveScale: 2 }, page, localHiddenElementIds: new Set(), workAssets: { get: () => null },
    frameTheme: "soft", maximumLongestEdge: 100, signal: new AbortController().signal, ...options,
  }, { capture, createRenderer, createCanvas: () => canvas(1, 1) });
  return { capture, createRenderer, renderers, run };
}

beforeEach(() => { vi.useFakeTimers(); });
// 돌려 쓰는 렌더러가 다음 시험으로 넘어가지 않게 놓을 때까지 흘려보낸다.
afterEach(async () => { await vi.advanceTimersByTimeAsync(60_000); vi.useRealTimers(); });

describe("captureStudioCompanionNavigatorCanvas", () => {
  it("문서가 무대에 있으면 보기를 옮겨 두었어도 무대 전체를 작게 떠낸다", async () => {
    const shown = stage({ gpu: false });
    const { run, capture } = setup();
    const result = await run(shown);
    expect([result!.width, result!.height, colors(result)]).toEqual([50, 100, [RED, YELLOW, GREEN]]);
    expect(capture).not.toHaveBeenCalled();
    expect([shown.width(), shown.scaleX(), shown.x()]).toEqual([60, 2, -30]);
  });

  it("GPU 화면이 문서를 맡는 동안에는 문서를 따로 그려 무대의 종이에 얹는다. 빈 종이를 주지 않는다", async () => {
    const shown = stage({ gpu: true });
    const { run, capture } = setup();
    const result = await run(shown);
    // 선택 장식은 담지 않는다.
    expect([result!.width, result!.height, colors(result)]).toEqual([50, 100, [BLUE, YELLOW, YELLOW]]);
    expect(capture.mock.calls[0]![0]).toMatchObject({ exportScale: 0.5, transparent: true, frameTheme: "soft" });
    expect([shown.width(), shown.scaleX(), shown.x()]).toEqual([60, 2, -30]);
  });

  it("편집 화면에 보이는 대로 그리게 한다", async () => {
    const { run, capture } = setup();
    const source = "toonstudio-work-asset:";
    const timed = { ...page, animTimeline: {}, colorProof: {}, elements: [...page.elements, picture("공유 그림", { src: source })] } as unknown as PageState;
    await run(stage({ gpu: true }), { page: timed, localHiddenElementIds: new Set(["밑칠"]) });
    const { page: given } = capture.mock.calls[0]![0];
    // 종이 결은 무대의 종이에 이미 있다. 타임라인이나 색 교정이 있다고 그리기를 마다하지 않는다.
    expect(given).toMatchObject({ paperGrainVisible: false, elements: [{ id: "선화" }, { id: "밑칠", hidden: true }, { id: "공유 그림" }] });
    expect(["animTimeline", "colorProof"].filter((key) => key in given)).toEqual([]);
    expect(given.elements[0]).toBe(page.elements[0]);
  });

  it("문서를 그리지 못하거나 무대에 종이도 없으면 그림을 주지 않는다", async () => {
    const { run, capture } = setup();
    capture.mockResolvedValue({ status: "unsupported", reason: "그릴 수 없는 문서" });
    expect(await run(stage({ gpu: true }))).toBeNull();
    const bare = stage({ gpu: true });
    bare.findOne(".bg")!.destroy();
    expect(await run(bare)).toBeNull();
  });

  it("렌더러 하나를 돌려 쓰고, 한동안 쓰지 않으면 놓는다", async () => {
    const { run, createRenderer, renderers } = setup();
    const shown = stage({ gpu: true });
    await run(shown);
    await vi.advanceTimersByTimeAsync(20_000);
    await run(shown);
    await vi.advanceTimersByTimeAsync(20_000);
    expect([createRenderer.mock.calls.length, renderers[0]!.dispose.mock.calls.length]).toEqual([1, 0]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(renderers[0]!.dispose).toHaveBeenCalledOnce();
    await run(shown);
    expect(createRenderer).toHaveBeenCalledTimes(2);
  });

  it("겹쳐서 떠내도 마지막에 쓴 때부터 센다", async () => {
    const { run, capture, renderers } = setup();
    const shown = stage({ gpu: true });
    const finish: (() => void)[] = [];
    capture.mockImplementation(async (input, dependencies) => {
      await dependencies!.createRenderer!(dependencies!.createCanvas!());
      await new Promise<void>((resolve) => { finish.push(resolve); });
      return drawn(input);
    });
    const [first, second] = [run(shown), run(shown)];
    await vi.advanceTimersByTimeAsync(0);
    finish[0]!();
    await first;
    await vi.advanceTimersByTimeAsync(20_000);
    finish[1]!();
    await second;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(renderers.map(({ dispose }) => dispose.mock.calls.length)).toEqual([0]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(renderers.map(({ dispose }) => dispose.mock.calls.length)).toEqual([1]);
  });

  it("같은 렌더러의 겹친 요청을 차례로 실행하고, 진행 중에는 유휴 시간으로 폐기하지 않는다", async () => {
    const { run, capture, renderers } = setup();
    const shown = stage({ gpu: true });
    const finish: (() => void)[] = [];
    capture.mockImplementation(async (input, dependencies) => {
      await dependencies!.createRenderer!(dependencies!.createCanvas!());
      await new Promise<void>(resolve => { finish.push(resolve); });
      return drawn(input);
    });
    const first = run(shown);
    const second = run(shown);
    await vi.advanceTimersByTimeAsync(0);
    expect(finish).toHaveLength(1);
    finish[0]!();
    await first;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(finish).toHaveLength(2);
    expect(renderers[0]!.dispose).not.toHaveBeenCalled();
    finish[1]!();
    await second;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(renderers[0]!.dispose).toHaveBeenCalledOnce();
  });

  it("오래된 실패가 다음 렌더러를 폐기하지 않고, 취소한 대기 요청은 그리지 않는다", async () => {
    const { run, capture, renderers, createRenderer } = setup();
    const shown = stage({ gpu: true });
    let failOld: (() => void) | undefined;
    capture.mockImplementationOnce(async (_input, dependencies) => {
      await dependencies!.createRenderer!(dependencies!.createCanvas!());
      await new Promise<void>(resolve => { failOld = resolve; });
      return { status: "unavailable", reason: "오래된 요청 실패" };
    });
    const old = run(shown);
    const aborted = new AbortController();
    const skipped = run(shown, { signal: aborted.signal });
    const fresh = run(shown);
    await vi.advanceTimersByTimeAsync(0);
    expect(capture).toHaveBeenCalledTimes(1);
    aborted.abort();
    failOld!();
    expect(await old).toBeNull();
    expect(await skipped).toBeNull();
    expect(colors(await fresh)[0]).toEqual(BLUE);
    expect(capture).toHaveBeenCalledTimes(2);
    expect(createRenderer).toHaveBeenCalledTimes(2);
    expect(renderers.map(({ dispose }) => dispose.mock.calls.length)).toEqual([1, 0]);
  });

  it("렌더러가 고장 나면 버리고 다음에 새로 만든다. 그만둔 것은 고장이 아니다", async () => {
    const { run, capture, createRenderer, renderers } = setup();
    const shown = stage({ gpu: true });
    const controller = new AbortController();
    capture.mockImplementationOnce(async (_input, dependencies) => {
      await dependencies!.createRenderer!(dependencies!.createCanvas!());
      controller.abort();
      return { status: "unavailable", reason: "그만둠" };
    });
    expect(await run(shown, { signal: controller.signal })).toBeNull();
    expect(renderers[0]!.dispose).not.toHaveBeenCalled();
    capture.mockResolvedValueOnce({ status: "unavailable", reason: "문맥을 잃음" });
    expect(await run(shown)).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(renderers[0]!.dispose).toHaveBeenCalledOnce();
    expect(colors(await run(shown))[0]).toEqual(BLUE);
    expect(createRenderer).toHaveBeenCalledTimes(2);
  });

  it("아직 보이지 않는 큰 그림이 있으면 모두 그려진 뒤에 떠낸다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => new Promise(() => undefined)));
    const large = { src: "큰 그림", width: 8000, height: 6000, wanted: 1, need: undefined, notify: () => undefined };
    const identity = { elementId: "배경", src: "큰 그림" };
    const cleanups = [addStudioScreenPicture(large), registerStudioMountedRasterImagePresentation(identity)];
    const { run } = setup();
    const done = vi.fn();
    void run(stage({ gpu: false })).then(done);
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).not.toHaveBeenCalled();
    acknowledgeStudioRasterImagePresentationDraw(identity);
    await vi.advanceTimersByTimeAsync(0);
    expect(colors(done.mock.calls[0]![0])[0]).toEqual(RED);
    for (const clean of cleanups) clean();
    vi.unstubAllGlobals();
  });
});
