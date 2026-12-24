import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { buildStudioLayerCompHandlers } from "../cuttoon-edit/studio-host-surface-handlers";
import { registerStudioMountedRasterImagePresentation } from "../render/studio-raster-image-presentation";
import { addStudioScreenPicture, isStudioScreenPictureReady, type StudioScreenPictureUser } from "../render/studio-screen-picture-pool";
import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";
import { waitForStudioCaptureReady } from "../workspace/capture-readiness";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { isEffectivelyHidden } from "./layers";
import { captureLayerComp } from "./studio-layer-comps";
import { getStudioLayerCompCaptureView, markStudioLayerCompCaptureViewRendered, subscribeStudioLayerCompCaptureView } from "./studio-layer-comp-capture-view";
import { captureStudioLayerCompImage, describeLayerCompsBatchExport, exportStudioLayerComps, type LayerCompBatchExportHost } from "./studio-layer-comp-batch-export";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

const cleanups: (() => void)[] = [];
beforeEach(() => { vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 16)); });
afterEach(() => { for (const clean of cleanups.splice(0)) clean(); vi.unstubAllGlobals(); vi.useRealTimers(); });

type Picture = Extract<El, { type: "image" }>;
/** 색을 주소로 지닌 그림. 무대에는 그 색의 네모로 그린다. */
const picture = (id: string, color: string, options: Partial<Picture> = {}): Picture => ({ id, type: "image", src: color, x: 0, y: 0, width: 100, height: 40, rotation: 0, ...options });
const view = (name: string, elements: readonly El[], groups: readonly LayerGroup[] = []) => captureLayerComp(
  name, elements.map(({ id, hidden, opacity, blendMode }) => ({ id, visible: !hidden, opacity: opacity ?? 1, blendMode })), name, 1, groups,
);
const jobsOf = (names: readonly string[]) => names.map((name) => ({ compId: name, compName: name, fileName: `${name}.png` }));

/**
 * 편집기의 축소판. 상태가 바뀌면 다음 차례에 무대를 다시 그린다. 내보내는 중이 아니면 GPU 화면이 문서를 맡아 무대의 문서를 비운다.
 *
 * `broken`은 끝내 오지 않는 그림의 주소다.
 */
function editor(elements: El[], { views, groups, scale = 1, height = 40, width = 100, masterElements = [], broken = [] }: {
  readonly views: readonly ReturnType<typeof view>[]; readonly groups?: LayerGroup[]; readonly scale?: number; readonly width?: number; readonly height?: number;
  readonly masterElements?: readonly El[]; readonly broken?: readonly string[];
}) {
  const master = { elements: masterElements };
  const { stage } = createStudioKonvaPixels(Math.round(width * scale), Math.round(height * scale));
  stage.scale({ x: scale, y: scale });
  const [paper, artwork] = [new Konva.Layer(), new Konva.Layer()];
  paper.add(new Konva.Rect({ name: "bg", width, height, fill: "#fff" }));
  const document = new Konva.Group({ name: STUDIO_KONVA_DOCUMENT_SHADOW_NAME });
  artwork.add(document, new Konva.Rect({ name: "grid", width, height, fill: "#0f0", opacity: 0.5 }));
  stage.add(paper, artwork);
  cleanups.push(() => { stage.destroy(); });

  const page: PageState = { id: "페이지", bg: "#fff", bgGrad: null, canvasW: width, canvasH: height, elements, ...(groups ? { groups } : {}), layerComps: [...views] };
  const pagesHistoryRef = { current: [[page]] };
  const pagesHiRef = { current: 0 };
  const now = () => pagesHistoryRef.current[pagesHiRef.current]![0]!;
  const shown = () => { const view = getStudioLayerCompCaptureView(); return view?.original === now() ? view.page : now(); };
  const state = { exporting: false, documentIsGone: false };
  const rendered = (exporting: boolean) => ({ pageId: page.id, historyIndex: pagesHiRef.current, page: now(), master, exporting, timelapse: false, masterEditMode: false });
  const captureCommitRef = { current: rendered(false) };
  let unmark: (() => void) | undefined;
  const render = () => {
    unmark?.();
    const captureView = getStudioLayerCompCaptureView();
    if (captureView?.original === now() && state.exporting) unmark = markStudioLayerCompCaptureViewRendered(captureView);
    captureCommitRef.current = rendered(state.exporting);
    const isOnStage = state.exporting && !state.documentIsGone;
    document.visible(isOnStage);
    document.destroyChildren();
    if (isOnStage) {
      for (const element of shown().elements) {
        if (element.type !== "image" || isEffectivelyHidden(element, shown().groups ?? []) || broken.includes(element.src)) continue;
        const { x, y, width: across, height: down, src, opacity } = element;
        document.add(new Konva.Rect({ x, y, width: across, height: down, fill: src, opacity: opacity ?? 1 }));
      }
    }
    stage.draw();
  };
  const change = () => { setTimeout(render, 5); };
  cleanups.push(subscribeStudioLayerCompCaptureView(change), () => unmark?.());
  const said: string[] = [];
  const files: { name: string; url: string }[] = [];
  const steps: string[] = [];
  const documentSaveInFlightRef = { current: false };
  const drawingRef: { current: unknown } = { current: null };
  const currentPageIdRef = { current: page.id };
  const generations = { current: 3, saved: 3 };
  const host: LayerCompBatchExportHost = {
    editorMountedRef: { current: true }, currentPageIdRef, pagesHistoryRef, pagesHiRef, captureCommitRef, documentSaveInFlightRef,
    setIsExporting: (exporting) => { steps.push(exporting ? "내보내기 시작" : "내보내기 끝"); state.exporting = exporting; change(); },
    preserveStudioViewBeforeCapture: () => { steps.push("보던 자리 기억"); },
    captureReadyStageForPage: (target, onReady, wait) => waitForStudioCaptureReady({
      ...wait, pageId: target.id, getStage: () => stage, getMaster: () => captureCommitRef.current.master,
      getRenderedPageId: () => (captureCommitRef.current.exporting ? captureCommitRef.current.pageId : null),
      preloadImage: (source) => (broken.includes(source) ? Promise.reject(new Error("깨짐")) : Promise.resolve()),
      document: {
        drawingRef, drawingPointerTransportRef: { current: null }, pendingStrokeCommitsRef: { current: null }, flushPendingStrokes: () => undefined,
        pagesHistoryRef, pagesHiRef, captureCommitRef, master, onReady, layerCompProjection: wait.layerCompProjection,
      },
    }),
    announce: (message) => { said.push(message); },
  };
  render();
  return {
    host, stage, page, now, shown, pagesHistoryRef, pagesHiRef, currentPageIdRef, documentSaveInFlightRef, drawingRef, generations, state, said, files, steps,
    run: (names = views.map(({ name }) => name)) => exportStudioLayerComps(jobsOf(names), host, (name, url) => { files.push({ name, url }); }),
    /** 편집기의 commit처럼 지금 페이지를 고쳐 새 단계로 쌓는다. */
    edit(update: (now: PageState) => Partial<PageState>) {
      const edited = { ...now(), ...update(now()) };
      pagesHistoryRef.current = [...pagesHistoryRef.current.slice(0, pagesHiRef.current + 1), [edited]];
      pagesHiRef.current += 1;
      generations.current += 1;
      change();
    },
  };
}
const tick = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function pixelsOf(url: string) {
  const image = Konva.Util.createImageElement();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
  const canvas = Konva.Util.createCanvasElement();
  [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  return { size: [canvas.width, canvas.height], at: (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data] };
}
const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255], GREEN = [0, 255, 0, 255], WHITE = [255, 255, 255, 255];

describe("exportStudioLayerComps", () => {
  const line = picture("선화", "#f00", { width: 50 });
  const base = picture("밑칠", "#00f", { x: 50, width: 50 });
  const hidden = <Item extends El>(element: Item): Item => ({ ...element, hidden: true });

  it("GPU 화면이 문서를 맡고 있어도 보기마다 그림이 든 파일을 내보내고, 원고와 화면을 되돌린다", async () => {
    const page = editor([line, base], { views: [view("선화만", [line, hidden(base)]), view("전체", [line, base]), view("밑칠만", [hidden(line), base])] });
    await page.run();
    expect(page.files.map(({ name }) => name)).toEqual(["선화만.png", "전체.png", "밑칠만.png"]);
    const pixels = await Promise.all(page.files.map(async ({ url }) => { const { at } = await pixelsOf(url); return [at(10, 20), at(90, 20)]; }));
    // 격자의 초록이 섞이지 않는다.
    expect(pixels).toEqual([[RED, WHITE], [RED, BLUE], [WHITE, BLUE]]);
    expect(page.said).toEqual(["레이어 보기 3개를 내보냈어요."]);
    expect(page.now()).toBe(page.page);
    // 보던 자리는 내보내기가 화면을 바꾸기 전에 기억한다.
    expect(page.steps).toEqual(["보던 자리 기억", "내보내기 시작", "내보내기 끝"]);
  });

  it("내보내기를 기다리는 중에도 자동 저장이 읽는 원고는 바뀌지 않는다", async () => {
    const page = editor([line, base], { views: [view("선화만", [line, hidden(base)])] });
    const run = page.run();
    try {
      await tick(1);
      expect(page.pagesHistoryRef.current).toEqual([[page.page]]);
      expect(page.now()).toBe(page.page);
      expect(page.now().elements[1]).toBe(base);
    } finally { await run; }
    expect(page.files).toHaveLength(1);
  });

  it("문서가 무대에 놓이지 않으면 빈 종이를 내보내지 않는다", async () => {
    const page = editor([line, base], { views: [view("전체", [line, base])] });
    page.state.documentIsGone = true;
    await page.run();
    expect([page.files, page.said]).toEqual([[], ["레이어 보기 0개를 내보냈어요. 1개는 그림을 다 그리지 못해 내보내지 않았어요."]]);
    expect(page.now()).toBe(page.page);
  });

  it("보기 하나를 준비하지 못해도 나머지는 내보내고, 까닭을 알린다", async () => {
    const page = editor([line, base], { views: ["하나", "둘", "셋"].map((name) => view(name, [line, base])) });
    const { captureReadyStageForPage } = page.host;
    let count = 0;
    const host = { ...page.host, captureReadyStageForPage: (...args: Parameters<typeof captureReadyStageForPage>) => {
      count += 1;
      return count === 2 ? Promise.reject(new Error("마지막 획을 확정하지 못했어요.")) : captureReadyStageForPage(...args);
    } };
    await exportStudioLayerComps(jobsOf(["하나", "둘", "셋"]), host, (name, url) => { page.files.push({ name, url }); });
    expect(page.files.map(({ name }) => name)).toEqual(["하나.png", "셋.png"]);
    expect(page.said).toEqual(["레이어 보기 2개를 내보냈어요. 1개는 내보내지 않았어요. 마지막 획을 확정하지 못했어요."]);
    expect(page.now()).toBe(page.page);
  });

  it("오지 않는 그림은 뺀 채로 내보내고, 그 보기에 보이는 것만 이름으로 알린다", async () => {
    const masked = picture("인물", "#f00", { name: "인물", maskSrc: "깨진 마스크" });
    const maskOff = picture("배경", "#00f", { name: "배경", maskSrc: "깨진 마스크", maskEnabled: false });
    // 같은 그림을 쓰지만 이 보기에서는 숨긴 층이다.
    const unseen = picture("효과", "깨진 마스크", { name: "효과" });
    const page = editor([maskOff, masked, unseen], {
      views: [view("전체", [maskOff, masked, hidden(unseen)])], masterElements: [picture("테두리", "깨진 테두리", { name: "테두리" })], broken: ["깨진 마스크", "깨진 테두리"],
    });
    await page.run();
    expect(page.files).toHaveLength(1);
    expect(page.said).toEqual(["레이어 보기 1개를 내보냈어요. 그림 2개는 불러오지 못해 빠졌어요(인물, 마스터 페이지의 그림)."]);
  });

  it("무대에 끝내 그려지지 않은 요소도 이름으로 알린다", async () => {
    const page = editor([line, base], { views: [view("전체", [line, base])] });
    cleanups.push(registerStudioMountedRasterImagePresentation({ elementId: "밑칠", src: "보정 마스크" }));
    const { captureReadyStageForPage } = page.host;
    // 30초를 다 기다리지 않게 짧게 준다.
    const host: LayerCompBatchExportHost = { ...page.host, captureReadyStageForPage: (target, onReady, wait) => captureReadyStageForPage(target, onReady, { ...wait, timeoutMs: 600 }) };
    await exportStudioLayerComps(jobsOf(["전체"]), host, (name, url) => { page.files.push({ name, url }); });
    expect(page.said).toEqual(["레이어 보기 1개를 내보냈어요. 그림 1개는 불러오지 못해 빠졌어요(이미지)."]);
  });

  it("화면의 배율과 관계없이 페이지와 크기가 같다", async () => {
    // 67%로 보면 무대는 535.99…×857.6px이라, 되돌려 곱하면 1px이 모자란다.
    const tall = picture("배경", "#f00", { width: 800, height: 1280 });
    const page = editor([tall], { views: [view("전체", [tall])], width: 800, height: 1280, scale: 0.67 });
    await page.run();
    const { size, at } = await pixelsOf(page.files[0]!.url);
    expect([size, at(0, 0), at(799, 1279)]).toEqual([[800, 1280], RED, RED]);
    expect([page.stage.width(), page.stage.scaleX()]).toEqual([536, 0.67]);
  });

  describe("내보내는 동안", () => {
    const faded = [picture("선화", "#f00", { width: 50, opacity: 0.4, blendMode: "multiply" }), hidden(base)];
    const folder: LayerGroup = { id: "폴더", name: "폴더" };
    const stroke = picture("획", "#0f0", { width: 20, height: 30 });

    it("한 번 더 눌러도 따로 내보내지 않는다", async () => {
      const page = editor([line, base], { views: [view("흐린 선화", faded), view("전체", [line, base])] });
      const first = page.run();
      await tick(1);
      expect(page.now()).toBe(page.page);
      expect(page.shown()).not.toBe(page.page);
      await Promise.all([page.run(), first]);
      expect(page.files).toHaveLength(2);
      expect(page.said).toEqual(["지금 하는 저장이나 내보내기가 끝난 뒤에 다시 눌러 주세요.", "레이어 보기 2개를 내보냈어요."]);
      expect(page.now()).toBe(page.page);
      // 끝나면 다시 내보낼 수 있다.
      await page.run(["전체"]);
      expect(page.files).toHaveLength(3);
    });

    it.each(["저장", "다른 내보내기", "타임랩스"])("%s 중에는 시작하지 않는다", async (busy) => {
      const page = editor([line, base], { views: [view("전체", [line, base])] });
      if (busy === "저장") page.documentSaveInFlightRef.current = true;
      await exportStudioLayerComps(jobsOf(["전체"]), { ...page.host, captureCommitRef: { current: { exporting: busy === "다른 내보내기", timelapse: busy === "타임랩스" } } });
      expect([page.steps, page.said]).toEqual([[], ["지금 하는 저장이나 내보내기가 끝난 뒤에 다시 눌러 주세요."]]);
    });

    it("그은 획은 남기고, 어느 단계에도 켜 둔 보기를 남기지 않는다", async () => {
      const elements = [{ ...line, groupId: folder.id }, base];
      const page = editor(elements, { views: [view("흐린 선화", faded, [{ ...folder, hidden: true }]), view("전체", [line, base])], groups: [folder] });
      const run = page.run();
      await tick(1);
      expect(page.now()).toBe(page.page);
      expect(page.shown()).toMatchObject({ elements: [{ opacity: 0.4 }, { hidden: true }], groups: [{ hidden: true }] });
      page.edit((now) => ({ elements: [...now.elements.map((element) => (element.id === "밑칠" ? { ...element, x: 40 } : element)), stroke] }));
      await run;
      const [before, after] = page.pagesHistoryRef.current;
      expect(before![0]).toBe(page.page);
      // 고친 밑칠은 옮긴 자리에 남고, 보기가 바꾼 칸은 처음처럼 적혀 있지 않다.
      expect(after![0]).toEqual({ ...page.page, elements: [elements[0], { ...base, x: 40 }, stroke] });
      expect(Object.keys(after![0]!.elements[1]!)).toEqual(Object.keys(base));
      // 켜 둔 동안 고친 보기도 새 원고에 다시 켜서 내보낸다. 폴더를 숨겼으므로 획만 보인다.
      expect(page.files.map(({ name }) => name)).toEqual(["흐린 선화.png", "전체.png"]);
      const pixels = await Promise.all(page.files.map(async ({ url }) => { const { at } = await pixelsOf(url); return [at(10, 20), at(10, 38), at(80, 38)]; }));
      expect(pixels).toEqual([[GREEN, WHITE, WHITE], [GREEN, RED, BLUE]]);
    });

    it("획을 긋는 동안에는 그 보기를 켜 둔 채 기다리고, 놓으면 이어 간다", async () => {
      const page = editor([line, base], { views: [view("흐린 선화", faded), view("전체", [line, base])] });
      const put = vi.fn();
      const unsubscribe = subscribeStudioLayerCompCaptureView(put);
      cleanups.push(unsubscribe);
      page.drawingRef.current = "획";
      const run = page.run();
      await tick(700);
      // 긋는 동안 원고를 거듭 바꾸지 않는다.
      expect([put.mock.calls.length, page.files, page.said]).toEqual([1, [], []]);
      expect(page.now()).toBe(page.page);
      page.edit((now) => ({ elements: [...now.elements, stroke] }));
      page.drawingRef.current = null;
      await run;
      expect(page.files.map(({ name }) => name)).toEqual(["흐린 선화.png", "전체.png"]);
      expect(page.pagesHistoryRef.current.map(([shown]) => shown!.elements)).toEqual([[line, base], [line, base, stroke]]);
    });

    it("끝내 놓지 않으면 30초 뒤에 까닭을 알리고 그만둔다", async () => {
      vi.useFakeTimers();
      const page = editor([line, base], { views: [view("전체", [line, base])] });
      page.drawingRef.current = "획";
      const run = page.run();
      await vi.advanceTimersByTimeAsync(29_000);
      expect(page.said).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_000);
      await run;
      expect(page.said).toEqual([expect.stringMatching(/^레이어 보기 0개를 내보냈어요\. 1개는 내보내지 않았어요\. 마지막 획을 원고에 확정하지 못해/u)]);
      expect(page.now()).toBe(page.page);
    });

    it("사람이 바꾼 보임과 불투명도는 되돌리지 않는다", async () => {
      const page = editor([line, base], { views: [view("흐린 선화", faded), view("전체", [line, base])] });
      const run = page.run();
      await tick(1);
      page.edit((now) => ({ elements: now.elements.map((element) => (element.id === "선화" ? { ...element, opacity: 0.7 } : element)) }));
      await run;
      expect(page.now().elements).toEqual([{ ...line, opacity: 0.7 }, base]);
    });

    it("실행을 취소하면 그 단계에 보기를 켜고, 두 단계를 모두 되돌린다", async () => {
      const page = editor([line], { views: [view("흐린 선화", faded), view("선화 숨김", [hidden(line)])] });
      page.edit(() => ({ elements: [line, base] }));
      const [first, second] = page.pagesHistoryRef.current;
      const run = page.run();
      await tick(1);
      page.pagesHiRef.current = 0;
      await run;
      expect(page.files.map(({ name }) => name)).toEqual(["흐린 선화.png", "선화 숨김.png"]);
      expect((await pixelsOf(page.files[1]!.url)).at(10, 20)).toEqual(WHITE);
      expect(page.pagesHistoryRef.current.map(([shown]) => shown)).toEqual([first![0], second![0]]);
      expect(page.now()).toBe(first![0]);
    });

    it("다른 페이지를 열면 나머지는 내보내지 않는다", async () => {
      const page = editor([line, base], { views: [view("전체", [line, base]), view("흐린 선화", faded), view("또 전체", [line, base])] });
      await exportStudioLayerComps(jobsOf(["전체", "흐린 선화", "또 전체"]), page.host, (name, url) => { page.files.push({ name, url }); page.currentPageIdRef.current = "다른 페이지"; });
      expect(page.said).toEqual(["레이어 보기 1개를 내보냈어요. 2개는 내보내지 않았어요. 내보내는 동안 다른 페이지를 열었어요."]);
      expect(page.now()).toBe(page.page);
    });

    it("저장하지 않은 편집이 있더라도 투영이 원고 세대나 자동 저장 대상을 바꾸지 않는다", async () => {
      const page = editor([line, base], { views: [view("흐린 선화", faded)] });
      await page.run();
      expect(page.steps).toEqual(["보던 자리 기억", "내보내기 시작", "내보내기 끝"]);
      page.generations.current += 1;
      await page.run();
      expect(page.steps.slice(-2)).toEqual(["내보내기 시작", "내보내기 끝"]);
      expect(page.generations.current).toBe(page.generations.saved + 1);
      expect(page.now()).toBe(page.page);
    });

    it("큰 그림이 화면용 그림을 기다리지 않는다. 되돌린 것이 그려진 뒤에 놓는다", async () => {
      vi.stubGlobal("createImageBitmap", vi.fn(() => new Promise(() => undefined)));
      const large: StudioScreenPictureUser = { src: "data:image/png;base64,AAAA", width: 8000, height: 6000, wanted: 1, need: undefined, notify: () => undefined };
      cleanups.push(addStudioScreenPicture(large));
      const page = editor([line, base], { views: [view("흐린 선화", faded)] });
      const seen: boolean[] = [];
      const look = () => { seen.push(isStudioScreenPictureReady(large)); };
      look();
      const unsubscribe = subscribeStudioLayerCompCaptureView(() => { look(); setTimeout(look, 5); });
      try { await exportStudioLayerComps(jobsOf(["흐린 선화"]), page.host, look); }
      finally { unsubscribe(); }
      look();
      // 켜고, 그려지고, 떠내고, 되돌리고, 되돌린 것이 그려지는 동안에는 원본으로 바로 보인다.
      expect(seen).toEqual([false, true, true, true, true, true, false]);
    });
  });
});

describe("보기 패널의 «모두 내보내기»", () => {
  it("남은 획을 원고에 담은 뒤에 내려받고, 담지 못하면 시작하지 않는다", async () => {
    const elements = [picture("선화", "#f00")];
    const page = editor(elements, { views: [view("전체", elements)] });
    const links: { download: string; href: string }[] = [];
    vi.stubGlobal("document", {
      createElement: () => { const link = { download: "", href: "", click: () => { links.push(link); }, remove: () => undefined }; return link; },
      body: { appendChild: () => undefined },
    });
    const pendingStrokeCommitsRef: { current: unknown } = { current: "획" };
    let canFlush = false;
    const unused = { current: null } as never;
    const { onBatchExportLayerComps } = buildStudioLayerCompHandlers({
      ...page.host, pages: page.pagesHistoryRef.current[0]!, pendingStrokeCommitsRef, batchExport: page.host,
      flushPendingStrokeCommitsRef: { current: () => { if (canFlush) pendingStrokeCommitsRef.current = null; return canFlush; } },
      masterEditModeRef: { current: false }, collaborationAccessRef: { current: { locked: false } }, activeSurfaceReviewLockedRef: { current: false },
      commit: () => true, setError: () => undefined, captureStudioMutationTicket: () => null, canApplyStudioMutation: () => true, beginLiveResourceEditAsync: async () => true, endLiveResourceEdit: () => undefined,
      studioCrdtDocumentRef: unused, studioLiveRoomRef: unused, studioCrdtSceneRuntimeRef: unused, studioLiveMutationGenerationRef: unused, studioLiveHeldResourcesRef: unused,
    });
    await onBatchExportLayerComps(jobsOf(["전체"]));
    expect([links, page.steps, page.said]).toEqual([[], [], []]);
    canFlush = true;
    await onBatchExportLayerComps(jobsOf(["전체"]));
    expect(pendingStrokeCommitsRef.current).toBeNull();
    expect(links.map(({ download, href }) => [download, href.slice(0, 22)])).toEqual([["전체.png", "data:image/png;base64,"]]);
    expect(page.said).toEqual(["레이어 보기 1개를 내보냈어요."]);
  });
});

describe("describeLayerCompsBatchExport", () => {
  const describeResult = (exported: number, missing: readonly string[] = [], reason: string | null = null) => describeLayerCompsBatchExport({ asked: 3, exported, reason, missing });

  it("내보내지 않은 보기와 까닭, 빠진 채로 내보낸 그림을 알린다", () => {
    expect(describeResult(3)).toBe("레이어 보기 3개를 내보냈어요.");
    expect(describeResult(1)).toBe("레이어 보기 1개를 내보냈어요. 2개는 그림을 다 그리지 못해 내보내지 않았어요.");
    expect(describeResult(1, [], "공동 문서를 불러온 뒤 캡처할 수 있어요.")).toBe("레이어 보기 1개를 내보냈어요. 2개는 내보내지 않았어요. 공동 문서를 불러온 뒤 캡처할 수 있어요.");
    expect(describeResult(3, ["배경"])).toBe("레이어 보기 3개를 내보냈어요. 그림 1개는 불러오지 못해 빠졌어요(배경).");
  });

  it("같은 이름은 한 번만, 이름은 셋까지만 적는다", () => {
    expect(describeResult(3, ["이미지", "배경", "이미지"])).toMatch(/그림 3개는 불러오지 못해 빠졌어요\(이미지, 배경\)\.$/u);
    expect(describeResult(3, ["가", "나", "다", "라"])).toMatch(/그림 4개는 불러오지 못해 빠졌어요\(가, 나, 다 등\)\.$/u);
  });
});

describe("captureStudioLayerCompImage", () => {
  const colors = [picture("선화", "#f00", { width: 50 })];
  /** 문서가 놓인 무대. 두 배로 확대하고 밀어 두었다. */
  async function shownStage() {
    const page = editor(colors, { views: [view("전체", colors)] });
    page.host.setIsExporting(true);
    await tick(20);
    page.stage.setAttrs({ width: 60, height: 60, scaleX: 2, scaleY: 2, x: -20, y: -10 });
    return page;
  }
  const layout = (stage: ReturnType<typeof editor>["stage"]) => [stage.width(), stage.scaleX(), stage.x(), stage.getLayers().every((layer) => layer.isVisible())];

  it("보기를 확대하고 옮겨 두었어도 문서만 원래 크기로 떠내고, 무대를 되돌린다", async () => {
    const { stage, page } = await shownStage();
    const { size, at } = await pixelsOf(captureStudioLayerCompImage(stage, page)!);
    expect([size, at(2, 2), at(47, 37), at(52, 2), at(97, 37)]).toEqual([[100, 40], RED, RED, WHITE, WHITE]);
    expect(layout(stage)).toEqual([60, 2, -20, true]);
  });

  it("떠내다 실패하거나 캔버스가 너무 커서 빈 주소가 나오면 내보내지 않고, 무대를 되돌린다", async () => {
    const { stage, page } = await shownStage();
    const read = vi.spyOn(stage, "toDataURL").mockImplementation(() => { throw new Error("보정 레이어 준비가 끝나지 않음"); });
    expect(captureStudioLayerCompImage(stage, page)).toBeNull();
    read.mockReturnValue("data:,");
    expect(captureStudioLayerCompImage(stage, page)).toBeNull();
    expect(layout(stage)).toEqual([60, 2, -20, true]);
  });
});
