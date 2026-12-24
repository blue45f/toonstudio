// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useQuickActionsAndExportSlice, type QuickActionsAndExportSliceDeps } from "../cuttoon-editor/slices/useQuickActionsAndExportSlice";
import { isEffectivelyHidden } from "../layer/layers";
import { setStudioDestructiveConfirmPresenter } from "../workspace/destructive-action-preview";
import { exportAsStudioDraftChoice, getStudioDraftExportChoice, setStudioDraftExportChoice } from "./studio-draft-export";

import type { PageState } from "../project/page-state";
import type { DrawEl, El, ImageEl } from "../studio-element-model";
import type { StudioArtistExports } from "./studio-draft-export-handlers";

// 여기서 보는 것은 «각 형식을 만드는 코드에 어떤 레이어가 넘어가는지»다. 화면을 찍는 엔진과 압축은 각자의 시험이 따로 있다.
const sent = vi.hoisted(() => ({ elements: [] as { id: string }[][], pause: null as (() => Promise<void>) | null }));
const record = (elements: readonly El[], groups: PageState["groups"] = []) => { sent.elements.push(elements.filter((element) => !isEffectivelyHidden(element, groups))); };

vi.mock("../review/capture/useStudioReviewCaptureHost", () => ({ useStudioReviewCaptureHost: () => ({ open: vi.fn() }) }));
vi.mock("../studio-main-menu-groups", () => ({ buildStudioMainMenuGroups: () => [] }));
vi.mock("../cuttoon-edit/studio-host-comment-workflow-and-recovery-helpers", async (original) => ({
  ...(await original<typeof import("../cuttoon-edit/studio-host-comment-workflow-and-recovery-helpers")>()),
  runExecuteStudioPublishPackageExport: ({ handleCapturePagesForPreset }: { handleCapturePagesForPreset: (scope: "all") => Promise<unknown> }) => handleCapturePagesForPreset("all"),
}));
vi.mock("../render/studio-skia-document-export", () => ({
  captureStudioSkiaDocumentForExport: async ({ page, masterElements }: { page: PageState; masterElements: readonly El[] }) => {
    record([...masterElements, ...page.elements], page.groups);
    await sent.pause?.();
    const canvas = document.createElement("canvas");
    canvas.width = 720; canvas.height = page.canvasH;
    return { status: "captured", canvas, ownedDocumentIds: [] };
  },
}));
vi.mock("./studio-document-export-loaders", async (original) => ({
  ...(await original<typeof import("./studio-document-export-loaders")>()),
  loadStudioPsdExportModule: async () => ({ exportPagePsd: async (_stage: unknown, elements: readonly El[]) => { record(elements); return {}; } }),
  loadStudioWillExportModule: async () => ({ exportStudioPageToWillV1: async ({ elements }: { elements: readonly El[] }) => { record(elements); return {}; } }),
  loadStudioSvgExportWorkerClientModule: async () => ({
    runStudioSvgExportWorker: async ({ elements, groups }: { elements: readonly El[]; groups: PageState["groups"] }) => { record(elements, groups); return { result: {} }; },
  }),
}));
vi.mock("./studio-vector-pdf-product", () => ({
  exportStudioCurrentPageVectorPdf: async ({ drawElements }: { drawElements: readonly El[] }) => { record(drawElements); return {}; },
}));
vi.mock("../workspace/inkml-interchange", () => ({ exportStudioInkMl: async (elements: readonly El[]) => { record(elements); return {}; } }));
vi.mock("./studio-image-layer-raster", () => ({
  acquireStudioImageLayerSource: async () => ({ src: "data:image/png;base64,AAAA", release: () => {} }),
  renderStudioImageLayerDocumentPng: async (_page: PageState, layer: El) => { record([{ ...layer, hidden: false }]); return new Blob(["png"], { type: "image/png" }); },
  renderStudioImageLayerNativePng: async (layer: El) => { record([layer]); return new Blob(["png"], { type: "image/png" }); },
}));

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra,
});
const image = (id: string, extra: Partial<ImageEl> = {}): ImageEl => ({ id, type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 10, height: 10, rotation: 0, ...extra });
const page = (id: string, elements: El[]): PageState => ({
  id, canvasH: 100, bg: "#ffffff", bgGrad: null, groups: [{ id: "draft", name: "밑그림 (인쇄 제외)" }], elements,
} as PageState);
const first = page("first", [stroke("sketch", { layerRole: "rough" }), image("pose", { emeresSourceId: "pose-1" }), stroke("in-folder", { groupId: "draft" }), stroke("ink"), image("paint")]);
const second = page("second", [stroke("sketch-2", { layerRole: "rough" }), stroke("ink-2")]);
const master = { elements: [stroke("shared-sketch", { layerRole: "rough" }), stroke("logo")] };

function slice(known: Record<string, unknown> = {}): unknown {
  return new Proxy(known, {
    get: (target, key) => (key in target ? target[key as string] : (target[key as string] = Object.assign(vi.fn(), { current: null }))),
  });
}

function openEditor() {
  const stage = { width: () => 720, height: () => 100, findOne: () => null, batchDraw: () => {} };
  const captureReadyStageForPage = async (target: PageState, onReady?: (ready: PageState) => void) => { onReady?.(target); return stage; };
  const deps = (autosaveKey: string, pages: readonly PageState[]) => ({
    editorNavigationCrdtSlice: slice({
      autosaveKey,
      pages, activePage: first, currentPageId: "first", master, masterEditMode: false, location: { pathname: "/", search: "" },
      t: (_key: string, fallback: string) => fallback, appSettings: { shortcuts: {} }, collaborationAccessRef: { current: { accessGeneration: 0 } },
      writerRoom: { stages: { "episode-outline": { title: "" } } },
    }),
    artboardMacroSlice: slice({
      elements: first.elements, groups: first.groups, canvasW: 720, canvasH: 100, bg: "#ffffff", bgGrad: null, webtoonTheme: "classic", history: [], hi: 0,
      ensureSharedDocumentAvailableForExport: () => true, studioCommentViewDocument: { threads: [] }, loadedWork: null,
    }),
    workspacePanelsSlice: slice({ workspacePersistence: { state: { liveLayout: {} } }, quickAccessIntegration: null }),
    workspacePersistenceSlice: slice({ marqueeIds: [], selectedId: null }), filterBrushStateSlice: slice({ pixelArtMode: { enabled: false } }),
    brushMenuAndSceneAdmissionSlice: slice(), sceneRecoveryTimelineSlice: slice({ onionSkin: { enabled: false } }),
    quickStartViewportSlice: slice({ title: "원고", effScale: 1 }), documentDropSlice: slice(), webGpuRecoverySlice: slice(), fillSelectionStateSlice: slice(),
    canvasToolsAndExportSlice: slice({ exportScale: 1, exportFormat: "png", exportTransparent: false, captureCommitRef: { current: { master } } }),
    companionLayerSelectionSlice: slice({ ensureWatermarkLoaded: async () => ({ enabled: false }), selected: null }), commentAndPixelTargetSlice: slice(),
    canvasInsertionSlice: slice(), layerMaskSlice: slice(), stagePointerBindingSlice: slice(), documentAndLayerToolsSlice: slice({ captureReadyStageForPage }),
    rasterFilterDialogSlice: slice(), mainMenuSlice: slice({ studioMainMenuActions: {}, studioMainMenuSurfaceActions: {} }), forwardSlots: slice(),
  }) as unknown as QuickActionsAndExportSliceDeps;
  const { result, rerender } = renderHook(({ work, pages }) => useQuickActionsAndExportSlice(deps(work, pages)), { initialProps: { work: "first", pages: [first, second] } });
  return {
    exports: (): StudioArtistExports => result.current.artistExports,
    raw: () => result.current.rasterExportOrchestration,
    openWork: (work: string) => rerender({ work, pages: [first, second] }),
    /** 같은 작품 화면에서 페이지가 바뀌었다. */
    showPages: (pages: PageState[]) => rerender({ work: "first", pages }),
  };
}

/** 내보낸 뒤 형식을 만드는 코드가 받은 레이어. 시험 환경에는 그림 인코더가 없으므로 그 뒤의 실패는 보지 않는다. */
async function layersSentBy(run: (exports: StudioArtistExports) => Promise<unknown>): Promise<string[]> {
  sent.elements = [];
  await run(openEditor().exports()).catch(() => undefined);
  return [...new Set(sent.elements.flat().map(({ id }) => id))];
}

const everything = ["shared-sketch", "logo", "sketch", "pose", "in-folder", "ink", "paint"];
const inked = ["logo", "ink", "paint"];
const PATHS: readonly (readonly [string, (exports: StudioArtistExports) => Promise<unknown>, readonly string[], readonly string[]])[] = [
  ["PNG·JPG·WebP 내려받기", (exports) => exports.handleDownload(), everything, inked],
  ["클립보드에 복사", (exports) => exports.handleCopyToClipboard(), everything, inked],
  ["QOI·TGA 같은 열린 형식", (exports) => exports.exportCurrentPageToRasterInterchange("qoi"), everything, inked],
  ["PDF·CBZ·EPUB·축소판이 쓰는 페이지 캡처", (exports) => exports.handleCapturePagesForIndices([0, 1]), [...everything, "sketch-2", "ink-2"], [...inked, "ink-2"]],
  ["현재 페이지 캡처", (exports) => exports.handleCapturePagesForPreset("current"), everything, inked],
  ["전체 페이지 캡처", (exports) => exports.handleCapturePagesForPreset("all"), [...everything, "sketch-2", "ink-2"], [...inked, "ink-2"]],
  ["게시 패키지", (exports) => exports.executePublishPackageExport(), [...everything, "sketch-2", "ink-2"], [...inked, "ink-2"]],
  ["세로로 이어 붙이기", (exports) => exports.handleDownloadAll(24), [...everything, "sketch-2", "ink-2"], [...inked, "ink-2"]],
  ["플랫폼 규격 분할", (exports) => exports.handleExportPresetSlices([1], {} as never), ["shared-sketch", "logo", "sketch-2", "ink-2"], ["logo", "ink-2"]],
  ["벡터 PDF", (exports) => exports.exportCurrentPageToVectorPdf(), everything, inked],
  ["SVG", (exports) => exports.exportCurrentPageToSvg(), ["sketch", "pose", "in-folder", "ink", "paint"], ["ink", "paint"]],
  ["PSD", (exports) => exports.exportCurrentPageToPsd(), ["sketch", "pose", "in-folder", "ink", "paint"], ["ink", "paint"]],
  ["InkML", (exports) => exports.exportCurrentPageToInkMl(), ["sketch", "in-folder", "ink"], ["ink"]],
  ["WILL", (exports) => exports.exportCurrentPageToWillV1(), ["sketch", "in-folder", "ink"], ["ink"]],
  ["레이어별 그림", (exports) => exports.exportCurrentPageImageAssets({ kind: "layers" }), ["pose", "paint"], ["paint"]],
];

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(null));
});
afterEach(() => {
  vi.restoreAllMocks();
  sent.pause = null;
  setStudioDestructiveConfirmPresenter(null);
  setStudioDraftExportChoice("ask");
});

describe("형식마다 밑그림이 나가는지", () => {
  it.each(PATHS)("%s: 빼기로 고르면 밑그림이 넘어가지 않고, 함께로 고르면 지금까지처럼 모두 넘어간다", async (_name, run, withDrafts, withoutDrafts) => {
    setStudioDraftExportChoice("include");
    expect(await layersSentBy(run)).toEqual(withDrafts);
    setStudioDraftExportChoice("exclude");
    expect(await layersSentBy(run)).toEqual(withoutDrafts);
  });

  it.each(PATHS)("%s: 고르지 않고 창을 닫으면 아무 레이어도 넘어가지 않는다", async (_name, run) => {
    setStudioDestructiveConfirmPresenter(() => "dismissed");
    expect(await layersSentBy(run)).toEqual([]);
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("창을 닫은 것은 결과를 기다리는 화면에는 취소로 알리고, 메뉴에서 부른 것은 조용히 끝난다", async () => {
    setStudioDestructiveConfirmPresenter(() => "dismissed");
    const exports = openEditor().exports();
    await expect(exports.exportCurrentPageToSvg()).rejects.toMatchObject({ name: "AbortError", message: "내보내기를 취소했어요." });
    await expect(exports.handleCapturePagesForPreset("all")).rejects.toMatchObject({ name: "AbortError" });
    await expect(exports.handleDownload()).resolves.toBeUndefined();
    await expect(exports.executePublishPackageExport()).resolves.toBeUndefined();
  });

  it.each(PATHS)("%s: 아직 고르지 않았으면 한 번 묻고 답대로 내보낸다", async (_name, run, _withDrafts, withoutDrafts) => {
    const ask = vi.fn(() => true);
    setStudioDestructiveConfirmPresenter(ask);
    expect(await layersSentBy(run)).toEqual(withoutDrafts);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("게시 화면으로 보낼 그림은 내보내며 고른 답을 쓰지 않고 매번 묻는다", async () => {
    setStudioDraftExportChoice("include");
    const ask = vi.fn((_request: { readonly confirmLabel?: string }) => true);
    setStudioDestructiveConfirmPresenter(ask);
    for (const capture of [
      (exports: StudioArtistExports) => exports.handleCapturePagesForIndices([0], "publish"),
      (exports: StudioArtistExports) => exports.handleCapturePagesForPreset("current", "publish"),
    ]) expect(await layersSentBy(capture)).toEqual(inked);
    expect(ask.mock.calls.map(([request]) => request.confirmLabel)).toEqual(["밑그림 빼고 게시하기", "밑그림 빼고 게시하기"]);
    expect(getStudioDraftExportChoice()).toBe("include");
  });

  it("게시 인계의 답을 성공한 실제 캡처에만 넘기고 취소한 캡처에는 남기지 않는다", async () => {
    const editor = openEditor();
    const decision = vi.fn();
    setStudioDestructiveConfirmPresenter(() => true);
    const canvases = await editor.exports().handleCapturePagesForIndices([0], "publish", decision);
    expect(canvases).toHaveLength(1);
    expect(decision).toHaveBeenCalledExactlyOnceWith("exclude");
    setStudioDestructiveConfirmPresenter(() => false);
    await editor.exports().handleCapturePagesForPreset("current", "publish", decision);
    expect(decision.mock.calls).toEqual([["exclude"], ["include"]]);
    setStudioDestructiveConfirmPresenter(() => "dismissed");
    await expect(editor.exports().handleCapturePagesForPreset("current", "publish", decision)).rejects.toMatchObject({ name: "AbortError" });
    expect(decision).toHaveBeenCalledTimes(2);
  });

  it("같은 원고에서는 고른 대로 이어 가고, 다른 원고를 열면 다시 묻는다", () => {
    const editor = openEditor();
    setStudioDraftExportChoice("exclude");
    editor.openWork("first");
    expect(getStudioDraftExportChoice()).toBe("exclude");
    editor.openWork("second");
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("작품이 그대로여도 프로젝트 파일을 열어 페이지가 모두 바뀌면 다시 묻고, 고치거나 지우기만 하면 묻지 않는다", () => {
    const editor = openEditor();
    setStudioDraftExportChoice("exclude");
    editor.showPages([{ ...first, elements: [] }]);
    editor.showPages([{ ...first, elements: [] }, { ...second, id: "added" }]);
    editor.showPages([{ ...second, id: "added" }]);
    expect(getStudioDraftExportChoice()).toBe("exclude");
    editor.showPages([{ ...first, id: "another-file" }]);
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("물음보다 위에 뜨는 색상 확인 창은 묻지 않고 이미 고른 대로 찍는다", async () => {
    const ask = vi.fn(() => true);
    setStudioDestructiveConfirmPresenter(ask);
    const proof = async () => {
      sent.elements = [];
      const raw = openEditor().raw();
      await exportAsStudioDraftChoice((scope) => raw.handleCapturePagesForPreset("current", scope));
      return [...new Set(sent.elements.flat().map(({ id }) => id))];
    };
    setStudioDraftExportChoice("include");
    expect(await proof()).toEqual(everything);
    setStudioDraftExportChoice("exclude");
    expect(await proof()).toEqual(inked);
    expect(ask).not.toHaveBeenCalled();
  });

  it("밑그림 제외 캡처 중 다른 편집기의 포함 게시와 묻지 않는 AI 캡처를 섞지 않는다", async () => {
    setStudioDraftExportChoice("exclude");
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    sent.pause = () => new Promise<void>((resolve) => { release = resolve; started(); });
    sent.elements = [];
    const editor = openEditor();
    const another = openEditor();
    const excluding = editor.exports().handleCapturePagesForPreset("current");
    await entered;
    try {
      setStudioDraftExportChoice("include");
      setStudioDestructiveConfirmPresenter(() => false);
      await expect(another.exports().handleCapturePagesForPreset("current", "publish")).rejects.toMatchObject({ name: "AbortError" });
      await expect(another.raw().handleCapturePagesForPreset("current")).rejects.toMatchObject({ name: "AbortError" });
      expect(sent.elements.flat().map(({ id }) => id)).toEqual(inked);
    } finally {
      sent.pause = null;
      release();
      await excluding;
    }
    sent.elements = [];
    await another.exports().handleCapturePagesForPreset("current", "publish");
    expect(sent.elements.flat().map(({ id }) => id)).toEqual(everything);
  });

  it("골라서 저장하는 이미지 원본은 밑그림이어도 그대로 저장한다", async () => {
    setStudioDraftExportChoice("exclude");
    expect(await layersSentBy((exports) => exports.exportCurrentPageImageAssets({ kind: "native", selectedId: "pose" }))).toEqual(["pose"]);
  });
});
