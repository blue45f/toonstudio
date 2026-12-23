// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  StudioComicOcrErasedImage,
  StudioComicOcrEraseOptions,
  StudioComicOcrReadOptions,
} from "../onnx-comic-ocr/studio-comic-ocr-runtime";
import type { StudioComicOcrBlock, StudioComicOcrResult } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

import { studioDialogueOcrBackupId } from "./studio-dialogue-ocr-commit-plan";
import { ocrBlocksFromPlainText } from "./studio-dialogue-ocr-import";
import type { StudioDialogueOcrTranslateRequest } from "./studio-dialogue-ocr-translate";
import { SOURCE_LOCALE } from "./studio-dialogue-source-locale";
import { useStudioDialogueOcrImport, type UseStudioDialogueOcrImportInput } from "./useStudioDialogueOcrImport";

const runtime = vi.hoisted(() => ({
  readStudioComicOcrImage: vi.fn<(src: string, options: StudioComicOcrReadOptions) => Promise<StudioComicOcrResult>>(),
  eraseStudioComicOcrBlocks: vi.fn<
    (src: string, blocks: readonly StudioComicOcrBlock[], options: StudioComicOcrEraseOptions) => Promise<StudioComicOcrErasedImage>
  >(),
}));
vi.mock("../onnx-comic-ocr/studio-comic-ocr-runtime", () => runtime);
vi.mock("@/shared/lib/i18n", () => {
  // 등록된 사전이 없을 때처럼 기본 문구를 쓰고 {이름}을 채운다.
  const translate = (key: string, valuesOrFallback?: string | Readonly<Record<string, string | number>>, fallback?: string) => {
    const text = typeof valuesOrFallback === "string" ? valuesOrFallback : (fallback ?? key);
    if (typeof valuesOrFallback !== "object") return text;
    return text.replace(/\{(\w+)\}/gu, (token, name: string) => String(valuesOrFallback[name] ?? token));
  };
  return { useT: () => translate };
});

const ORIGINAL_SRC = "data:image/png;base64,T1JJR0lOQUw=";
const ERASED_SRC = "data:image/png;base64,RVJBU0VE";
const STRIP: Extract<El, { type: "image" }> = {
  id: "strip",
  type: "image",
  src: ORIGINAL_SRC,
  x: 100,
  y: 200,
  width: 400,
  height: 800,
  rotation: 0,
};
const OTHER = { ...STRIP, id: "other", name: "다른 그림" };
const COLORS = { background: { r: 250, g: 250, b: 250 }, ink: { r: 17, g: 26, b: 34 }, backgroundSpread: 2 };
const BLOCKS: StudioComicOcrBlock[] = [
  {
    id: "b1",
    order: 0,
    kind: "bubble-text",
    text: "어디 가?",
    textBox: { x1: 240, y1: 300, x2: 560, y2: 380 },
    textBoxes: [{ x1: 240, y1: 300, x2: 560, y2: 380 }],
    container: { x1: 160, y1: 240, x2: 640, y2: 560 },
    lines: [{ box: { x1: 240, y1: 300, x2: 560, y2: 380 }, text: "어디 가?", confidence: 0.9 }],
    confidence: 0.9,
    lineHeight: 40,
    colors: COLORS,
  },
  {
    id: "b2",
    order: 1,
    kind: "free-text",
    text: "쾅",
    textBox: { x1: 40, y1: 1000, x2: 240, y2: 1060 },
    textBoxes: [{ x1: 40, y1: 1000, x2: 240, y2: 1060 }],
    lines: [{ box: { x1: 40, y1: 1000, x2: 240, y2: 1060 }, text: "쾅", confidence: 0.5 }],
    confidence: 0.5,
    lineHeight: 30,
    colors: COLORS,
  },
];
const RESULT: StudioComicOcrResult = {
  width: 800,
  height: 1600,
  blocks: BLOCKS,
  bubbles: 1,
  skippedVertical: 1,
  skippedEmpty: 1,
  stats: { slices: 1, lines: 2, detectMs: 900, recognizeMs: 300, totalMs: 1200 },
};

function makePage(id: string, elements: El[]): PageState {
  return { id, name: id, elements, groups: [], canvasH: 1200, bg: "#ffffff", bgGrad: null };
}
const COVER = makePage("cover", []);
const PAGE = makePage("p1", [STRIP, OTHER]);
const PAGES: readonly PageState[] = [COVER, PAGE];

function setup(overrides: Partial<UseStudioDialogueOcrImportInput> = {}) {
  const commitPages = vi.fn((next: PageState[]) => next.length > 0);
  const switchToDialogueLocale = vi.fn((_locale: string, base: readonly PageState[]) => base.length > 0);
  const executeGenerateTranslations = vi.fn((_cardContexts: undefined, _ocr: StudioDialogueOcrTranslateRequest) =>
    Promise.resolve(),
  );
  const setDialogueTranslateOpen = vi.fn();
  const input: UseStudioDialogueOcrImportInput = {
    pages: PAGES,
    activePage: PAGE,
    selected: null,
    masterEditMode: false,
    collaborationDocumentLocked: false,
    commitPages,
    switchToDialogueLocale,
    executeGenerateTranslations,
    translateTargetLocale: "en",
    translateBusy: false,
    translateProgress: null,
    translateError: null,
    dialogueTranslateOpen: "ocr",
    setDialogueTranslateOpen,
    ...overrides,
  };
  const hook = renderHook((props: UseStudioDialogueOcrImportInput) => useStudioDialogueOcrImport(props), {
    initialProps: input,
  });
  const device = () => hook.result.current.panelProps.ocrDevice;
  return { hook, input, device, commitPages, switchToDialogueLocale, executeGenerateTranslations, setDialogueTranslateOpen };
}

async function scanReady(view: ReturnType<typeof setup>): Promise<void> {
  act(() => view.device().onScan());
  await waitFor(() => expect(view.hook.result.current.panelProps.ocrDrafts).toHaveLength(2));
}

beforeEach(() => {
  runtime.readStudioComicOcrImage.mockReset().mockResolvedValue(RESULT);
  runtime.eraseStudioComicOcrBlocks.mockReset().mockResolvedValue({ src: ERASED_SRC, width: 800, height: 1600 });
});

afterEach(() => {
  cleanup();
});

describe("useStudioDialogueOcrImport", () => {
  it("읽기: 진행 상태를 거쳐 그 그림의 초안·요약이 들어온다(문서 페이지 순번)", async () => {
    let release: () => void = () => undefined;
    runtime.readStudioComicOcrImage.mockImplementation(async (_src, options) => {
      options.onProgress?.({ phase: "detect", done: 1, total: 2 });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return RESULT;
    });
    const view = setup();
    expect(view.device()).toMatchObject({ sourceElementId: "strip", sourceReason: null, canScan: true });
    expect(view.device().candidates.map((candidate) => candidate.elementId)).toEqual(["strip", "other"]);

    act(() => view.device().onScan());
    expect(view.device().scan).toMatchObject({ phase: "loading", sourceElementId: "strip" });
    await waitFor(() => expect(view.device().scan).toMatchObject({ phase: "detect", done: 1, total: 2 }));
    expect(view.device().canScan).toBe(false);
    expect(view.device().importer.blocker).toEqual({ reason: "busy" });

    await act(async () => release());
    await waitFor(() => expect(view.device().scan.phase).toBe("idle"));
    expect(runtime.readStudioComicOcrImage).toHaveBeenCalledWith(ORIGINAL_SRC, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    const { panelProps } = view.hook.result.current;
    expect(panelProps.ocrDrafts?.map((draft) => [draft.id, draft.pageIndex, draft.lowConfidence])).toEqual([
      ["strip-ocr-1", 1, false],
      ["strip-ocr-2", 1, true],
    ]);
    expect(panelProps.ocrSkippedEmpty).toBe(1);
    expect(view.device().scan.summary).toEqual({
      sourceElementId: "strip",
      bubbles: 1,
      blocks: 2,
      skippedVertical: 1,
      skippedEmpty: 1,
      totalMs: 1200,
    });
    expect(view.device().scan.error).toBeNull();
  });

  it("읽기 취소: 신호를 끊고 오류 없이 idle로 돌아간다. 읽기 오류는 사유와 값으로 남긴다", async () => {
    let signal: AbortSignal | undefined;
    runtime.readStudioComicOcrImage.mockImplementation(
      (_src, options) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.signal?.addEventListener("abort", () => reject(options.signal?.reason));
        }),
    );
    const view = setup();
    act(() => view.device().onScan());
    await waitFor(() => expect(signal).toBeDefined());
    act(() => view.device().onCancelScan());
    expect(signal?.aborted).toBe(true);
    expect(view.device().scan).toMatchObject({ phase: "idle", error: null, sourceElementId: "strip" });
    expect(view.hook.result.current.panelProps.ocrDrafts).toBeNull();

    const { StudioComicOcrError } = await import("../onnx-comic-ocr/studio-comic-ocr-types");
    runtime.readStudioComicOcrImage.mockRejectedValue(new StudioComicOcrError("noText", { bubbles: 2, skippedVertical: 3, skippedEmpty: 0 }));
    act(() => view.device().onScan());
    await waitFor(() => expect(view.device().scan.error).toEqual({ code: "noText", detail: { bubbles: 2, skippedVertical: 3, skippedEmpty: 0 } }));
    expect(view.device().scan.phase).toBe("idle");
  });

  it("번역: 미번역 초안만 executeGenerateTranslations(undefined, 요청) 한 번으로 보내고 결과를 초안에 채운다", async () => {
    const view = setup();
    await scanReady(view);
    expect(view.device().translate).toMatchObject({ pending: 2, canRun: true, targetLocale: "en", localeLabel: "영어" });

    act(() => view.device().onTranslate());
    expect(view.executeGenerateTranslations).toHaveBeenCalledTimes(1);
    const [cardContexts, request] = view.executeGenerateTranslations.mock.calls[0] ?? [];
    expect(cardContexts).toBeUndefined();
    expect(request?.items.map((item) => [item.id, item.pageId, item.pageIndex, item.text])).toEqual([
      ["strip-ocr-1", "p1", 1, "어디 가?"],
      ["strip-ocr-2", "p1", 1, "쾅"],
    ]);
    expect(request?.nothingMessage).toBe("번역할 OCR 초안이 없어요.");
    expect(JSON.stringify(request?.items)).not.toContain("data:image");

    act(() => request?.onCollected(new Map([["strip-ocr-1", "Where to?"], ["strip-ocr-2", "Boom"]]), "en"));
    expect(view.hook.result.current.panelProps.ocrDrafts?.map((draft) => draft.translation)).toEqual(["Where to?", "Boom"]);
    expect(view.device().translate).toMatchObject({ pending: 0, canRun: false });
  });

  it("반영: 권리 확인 전에는 막히고, 확인하면 지운 뒤 switchToDialogueLocale 한 번으로 넣는다. false면 아무것도 바꾸지 않는다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.device().onTranslate());
    const request = view.executeGenerateTranslations.mock.calls[0]?.[1];
    act(() => request?.onCollected(new Map([["strip-ocr-1", "Where to?"], ["strip-ocr-2", "Boom"]]), "en"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-1", "approved"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-2", "approved"));

    expect(view.device().importer).toMatchObject({ approvedCount: 2, eraseCount: 2, locale: "en", blocker: { reason: "rights" } });
    act(() => view.device().onImport());
    expect(runtime.eraseStudioComicOcrBlocks).not.toHaveBeenCalled();

    act(() => view.device().onRightsConfirmedChange(true));
    expect(view.device().importer.blocker).toBeNull();
    view.switchToDialogueLocale.mockReturnValueOnce(false);
    const draftsBefore = view.hook.result.current.panelProps.ocrDrafts;
    act(() => view.device().onImport());
    expect(view.device().importer.busy).toBe(true);
    await waitFor(() => expect(view.device().importer.notice).toEqual({ reason: "refused" }));
    expect(view.switchToDialogueLocale).toHaveBeenCalledTimes(1);
    expect(view.commitPages).not.toHaveBeenCalled();
    expect(view.hook.result.current.panelProps.ocrDrafts).toBe(draftsBefore);
    expect(view.device().importer.busy).toBe(false);

    act(() => view.device().onImport());
    await waitFor(() => expect(view.device().importer.notice).toEqual({ reason: "done", imported: 2, deviceImported: 2 }));
    expect(view.switchToDialogueLocale).toHaveBeenCalledTimes(2);
    const [locale, base] = view.switchToDialogueLocale.mock.calls[1] ?? [];
    expect(locale).toBe("en");
    const page = base?.find((candidate) => candidate.id === "p1");
    expect(page?.elements.map((el) => [el.id, el.name])).toEqual([
      [studioDialogueOcrBackupId("strip"), "OCR 전 원본"],
      ["strip", undefined],
      ["other", "다른 그림"],
      ["ocr:strip-ocr-1", "OCR 대사 1"],
      ["ocr:strip-ocr-2", "OCR 대사 2"],
    ]);
    expect(page?.elements[1]).toMatchObject({ src: ERASED_SRC });

    view.hook.rerender({ ...view.input, pages: base ?? PAGES, activePage: page ?? PAGE });
    expect([...view.device().importedDraftIds]).toEqual(["strip-ocr-1", "strip-ocr-2"]);
    expect(view.device().importer.blocker).toEqual({ reason: "nothing" });
  });

  it("붙여넣기: 문서 페이지 순번으로 초안을 만들고, 승인분은 권리 확인 없이 commitPages로 넣는다", async () => {
    const view = setup();
    act(() => view.hook.result.current.panelProps.onOcrBuildDrafts({ pageId: "p1", blocks: ocrBlocksFromPlainText("안녕") }));
    expect(view.hook.result.current.panelProps.ocrDrafts?.map((draft) => [draft.id, draft.pageIndex])).toEqual([["p1:ocr:0", 1]]);
    act(() => view.hook.result.current.panelProps.onOcrTranslationChange("p1:ocr:0", "Hi"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("p1:ocr:0", "approved"));
    expect(view.device().importer).toMatchObject({ approvedCount: 1, eraseCount: 0, blocker: null });

    act(() => view.hook.result.current.panelProps.onOcrImportApproved());
    await waitFor(() => expect(view.device().importer.notice).toEqual({ reason: "done", imported: 1, deviceImported: 0 }));
    expect(view.commitPages).toHaveBeenCalledTimes(1);
    expect(view.commitPages.mock.calls[0]?.[0][1]?.elements.at(-1)).toMatchObject({ id: "ocr:p1:ocr:0", text: "Hi", variant: "speech" });
    expect(view.switchToDialogueLocale).not.toHaveBeenCalled();
    expect(runtime.readStudioComicOcrImage).not.toHaveBeenCalled();
    expect(runtime.eraseStudioComicOcrBlocks).not.toHaveBeenCalled();
  });

  it("원문 고치기는 번역·검수를 지우고, 협업 잠금이면 번역·반영을 막는다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.hook.result.current.panelProps.onOcrTranslationChange("strip-ocr-1", "Where?"));
    act(() => view.device().onSourceTextChange("strip-ocr-1", "어디 가니?"));
    expect(view.hook.result.current.panelProps.ocrDrafts?.[0]).toMatchObject({ sourceText: "어디 가니?", translation: null, status: null });

    view.hook.rerender({ ...view.input, collaborationDocumentLocked: true });
    expect(view.device().translate.canRun).toBe(false);
    act(() => view.device().onTranslate());
    expect(view.executeGenerateTranslations).not.toHaveBeenCalled();
  });

  it("표시 상태와 그림 고르기: ocrOpen은 'ocr'일 때만, 고른 그림은 캔버스 선택이 바뀌면 캔버스 선택을 따른다", () => {
    const view = setup({ dialogueTranslateOpen: "translate", selected: OTHER });
    expect(view.hook.result.current.panelProps.ocrOpen).toBe(false);
    act(() => view.hook.result.current.panelProps.onOcrOpenChange(true));
    act(() => view.hook.result.current.panelProps.onOcrOpenChange(false));
    expect(view.setDialogueTranslateOpen.mock.calls).toEqual([["ocr"], ["translate"]]);

    expect(view.device().sourceElementId).toBe("other");
    act(() => view.device().onSourceChange("strip"));
    expect(view.device().sourceElementId).toBe("strip");
    view.hook.rerender({ ...view.input, selected: null });
    expect(view.device().sourceElementId).toBe("strip");

    view.hook.rerender({ ...view.input, masterEditMode: true });
    expect(view.device()).toMatchObject({ sourceReason: "masterEdit", canScan: false });
  });

  it("반영한 뒤 같은 그림을 다시 읽으면 새 id를 받아 다시 넣을 수 있고, 남은 초안의 번역을 이어받으며 권리는 다시 묻는다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.device().onTranslate());
    const request = view.executeGenerateTranslations.mock.calls[0]?.[1];
    act(() => request?.onCollected(new Map([["strip-ocr-1", "Where to?"], ["strip-ocr-2", "Boom"]]), "en"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-1", "approved"));
    act(() => view.device().onRightsConfirmedChange(true));
    act(() => view.device().onImport());
    await waitFor(() => expect(view.device().importer.notice).toEqual({ reason: "done", imported: 1, deviceImported: 1 }));
    const base = view.switchToDialogueLocale.mock.calls[0]?.[1] ?? PAGES;
    const committedPage = base.find((candidate) => candidate.id === "p1") ?? PAGE;
    view.hook.rerender({ ...view.input, pages: base, activePage: committedPage });
    expect(view.device().rightsConfirmed).toBe(false);

    // 지운 말풍선은 다시 읽히지 않아 남은 글자가 첫 덩어리가 된다(예전 id strip-ocr-1과 같은 자리 번호).
    const remaining = BLOCKS.filter((block) => block.id === "b2").map((block) => ({ ...block, order: 0 }));
    runtime.readStudioComicOcrImage.mockResolvedValue({ ...RESULT, blocks: remaining });
    act(() => view.device().onScan());
    await waitFor(() => expect(view.hook.result.current.panelProps.ocrDrafts?.map((draft) => draft.id)).toEqual(["strip-ocr-1-2"]));
    expect(view.hook.result.current.panelProps.ocrDrafts?.[0]).toMatchObject({ sourceText: "쾅", translation: "Boom", translationLocale: "en" });
    expect(view.device().carryOver).toEqual({ carried: 1, dropped: 0 });
    expect(view.device().importedDraftIds.size).toBe(0);

    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-1-2", "approved"));
    expect(view.device().importer).toMatchObject({ approvedCount: 1, eraseCount: 1, blocker: { reason: "rights" } });
    act(() => view.device().onRightsConfirmedChange(true));
    act(() => view.device().onImport());
    await waitFor(() => expect(view.device().importer.notice).toEqual({ reason: "done", imported: 1, deviceImported: 1 }));
  });

  it("권리 확인은 그때 지울 그림만 덮는다 — 다른 그림의 초안이 끼면 다시 묻고 그 그림들을 알린다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.device().onSourceChange("other"));
    act(() => view.device().onScan());
    await waitFor(() => expect(view.hook.result.current.panelProps.ocrDrafts).toHaveLength(4));
    act(() => view.device().onTranslate());
    const request = view.executeGenerateTranslations.mock.calls[0]?.[1];
    const ids = ["strip-ocr-1", "strip-ocr-2", "other-ocr-1", "other-ocr-2"];
    act(() => request?.onCollected(new Map(ids.map((id) => [id, `EN ${id}`])), "en"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-1", "approved"));
    act(() => view.device().onRightsConfirmedChange(true));
    expect(view.device().importer.blocker).toBeNull();

    act(() => view.hook.result.current.panelProps.onOcrReviewChange("other-ocr-1", "approved"));
    expect(view.device().rightsConfirmed).toBe(false);
    expect(view.device().importer.blocker).toEqual({ reason: "rights" });
    expect(view.device().importer.eraseImages.map((image) => [image.sourceElementId, image.name])).toEqual([
      ["strip", null],
      ["other", "다른 그림"],
    ]);
    act(() => view.device().onRightsConfirmedChange(true));
    expect(view.device().importer.blocker).toBeNull();
  });

  it("번역하는 동안 고친 원문·직접 쓴 번역문은 AI 결과로 덮지 않는다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.device().onTranslate());
    const request = view.executeGenerateTranslations.mock.calls[0]?.[1];
    act(() => view.device().onSourceTextChange("strip-ocr-1", "어디 갔어?"));
    act(() => view.hook.result.current.panelProps.onOcrTranslationChange("strip-ocr-2", "I'm heading home."));
    act(() => request?.onCollected(new Map([["strip-ocr-1", "Where are you going?"], ["strip-ocr-2", "Going home."]]), "en"));
    expect(view.hook.result.current.panelProps.ocrDrafts?.map((draft) => [draft.sourceText, draft.translation])).toEqual([
      ["어디 갔어?", null],
      ["쾅", "I'm heading home."],
    ]);
    expect(view.device().translate.pending).toBe(1);
  });

  it("번역문은 그 언어를 기억하고, 반영은 대상 로케일로 번역된 초안만 넣어 '넣을 언어'가 사실과 맞다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.device().onTranslate());
    const english = view.executeGenerateTranslations.mock.calls[0]?.[1];
    act(() => english?.onCollected(new Map([["strip-ocr-1", "First line (English)"], ["strip-ocr-2", "Boom"]]), "en"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-1", "approved"));

    view.hook.rerender({ ...view.input, translateTargetLocale: "ja" });
    act(() => view.device().onSourceChange("other"));
    act(() => view.device().onScan());
    await waitFor(() => expect(view.hook.result.current.panelProps.ocrDrafts).toHaveLength(4));
    act(() => view.device().onTranslate());
    const japanese = view.executeGenerateTranslations.mock.calls[1]?.[1];
    expect(japanese?.items.map((item) => item.id)).toEqual(["other-ocr-1", "other-ocr-2"]);
    act(() => japanese?.onCollected(new Map([["other-ocr-1", "二番目のせりふ"]]), "ja"));
    act(() => view.hook.result.current.panelProps.onOcrTranslationChange("other-ocr-2", "ドン"));
    expect(view.hook.result.current.panelProps.ocrDrafts?.find((draft) => draft.id === "other-ocr-2")?.translationLocale).toBe("ja");
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("other-ocr-1", "approved"));

    expect(view.device().importer).toMatchObject({
      locale: "ja",
      approvedCount: 1,
      eraseCount: 1,
      otherLocales: [{ locale: "en", localeLabel: "영어", count: 1 }],
    });
    act(() => view.device().onRightsConfirmedChange(true));
    act(() => view.device().onImport());
    await waitFor(() => expect(view.device().importer.notice).toEqual({ reason: "done", imported: 1, deviceImported: 1 }));
    const [locale, base] = view.switchToDialogueLocale.mock.calls[0] ?? [];
    expect(locale).toBe("ja");
    const page = base?.find((candidate) => candidate.id === "p1");
    expect(page?.dialogueI18n).toEqual({ "ocr:other-ocr-1": { [SOURCE_LOCALE]: "어디 가?", ja: "二番目のせりふ" } });
    expect(page?.elements.some((el) => el.id === "ocr:strip-ocr-1")).toBe(false);
    expect(view.hook.result.current.panelProps.ocrBlocked).toContainEqual({ draftId: "strip-ocr-1", reason: "other-locale" });
  });

  it("지워진 그림의 초안이 반영을 막으면 그 그림을 가리키고, 그 그림의 초안을 버리면 나머지를 넣는다", async () => {
    const view = setup();
    await scanReady(view);
    act(() => view.device().onSourceChange("other"));
    act(() => view.device().onScan());
    await waitFor(() => expect(view.hook.result.current.panelProps.ocrDrafts).toHaveLength(4));
    act(() => view.device().onTranslate());
    const request = view.executeGenerateTranslations.mock.calls[0]?.[1];
    act(() => request?.onCollected(new Map([["strip-ocr-1", "A"], ["other-ocr-1", "B"]]), "en"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("strip-ocr-1", "approved"));
    act(() => view.hook.result.current.panelProps.onOcrReviewChange("other-ocr-1", "approved"));

    const withoutOther = [COVER, makePage("p1", [STRIP])];
    view.hook.rerender({ ...view.input, pages: withoutOther, activePage: withoutOther[1] ?? PAGE });
    expect(view.device().importer.blocker).toMatchObject({
      reason: "stale",
      sourceElementId: "other",
      image: { sourceElementId: "other", pageId: "p1", pageIndex: 1, present: false },
    });
    act(() => view.device().onDiscardSource("other"));
    expect(view.hook.result.current.panelProps.ocrDrafts?.map((draft) => draft.id)).toEqual(["strip-ocr-1", "strip-ocr-2"]);
    expect(view.device().importer).toMatchObject({ approvedCount: 1, eraseCount: 1, blocker: { reason: "rights" } });
  });

  it("OCR 화면을 떠나면(다른 번역 화면·패널 닫기·협업 잠금) 진행 중인 읽기를 끊고, 화면 밖에서는 읽지 않는다", async () => {
    const signals: AbortSignal[] = [];
    runtime.readStudioComicOcrImage.mockImplementation((_src, options) => {
      if (options.signal) signals.push(options.signal);
      return new Promise(() => undefined);
    });
    const view = setup();
    for (const leave of [{ dialogueTranslateOpen: "translate" as const }, { dialogueTranslateOpen: false as const }, { collaborationDocumentLocked: true }]) {
      view.hook.rerender(view.input);
      act(() => view.device().onScan());
      await waitFor(() => expect(view.device().scan.phase).toBe("loading"));
      const signal = signals.at(-1);
      view.hook.rerender({ ...view.input, ...leave });
      expect(signal?.aborted).toBe(true);
      expect(view.device().scan).toMatchObject({ phase: "idle", error: null });
      expect(view.device().canScan).toBe(false);
      act(() => view.device().onScan());
      expect(view.device().scan.phase).toBe("idle");
    }
    expect(signals).toHaveLength(3);
  });

  it("팀 에셋·연결된 3D 원본 그림은 읽을 수 없는 후보로 보이고 읽기가 꺼진다", () => {
    const team = { ...STRIP, id: "team", src: "work-asset://image/team" };
    const linked = { ...STRIP, id: "linked", src: "bg3d-lt-artifact:pass-1" };
    const page = makePage("p1", [team, linked]);
    const view = setup({ pages: [COVER, page], activePage: page, selected: team });
    expect(view.device().candidates.map((candidate) => [candidate.elementId, candidate.reason])).toEqual([
      ["team", "teamAsset"],
      ["linked", "linked3d"],
    ]);
    expect(view.device()).toMatchObject({ sourceElementId: "team", sourceReason: "teamAsset", canScan: false });
    act(() => view.device().onScan());
    expect(runtime.readStudioComicOcrImage).not.toHaveBeenCalled();
  });

  it("언마운트하면 진행 중인 읽기를 끊는다", async () => {
    let signal: AbortSignal | undefined;
    runtime.readStudioComicOcrImage.mockImplementation((_src, options) => {
      signal = options.signal;
      return new Promise(() => undefined);
    });
    const view = setup();
    act(() => view.device().onScan());
    await waitFor(() => expect(signal).toBeDefined());
    view.hook.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
