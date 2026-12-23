import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioComicOcrErasedImage, StudioComicOcrReadOptions } from "../onnx-comic-ocr/studio-comic-ocr-runtime";
import {
  isStudioComicOcrError,
  StudioComicOcrError,
  type StudioComicOcrBlock,
  type StudioComicOcrColors,
  type StudioComicOcrResult,
} from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

import {
  importStudioDialogueOcrApproved,
  isStudioDialogueOcrCancel,
  keepStudioDialogueOcrUnerasedSources,
  scanStudioDialogueOcrSource,
  studioDialogueOcrIssueOf,
  type StudioDialogueOcrImportInput,
  type StudioDialogueOcrImportSnapshot,
  type StudioDialogueOcrRuntimeCalls,
  type StudioDialogueOcrScanResult,
} from "./studio-dialogue-ocr-actions";
import { studioDialogueOcrBackupId } from "./studio-dialogue-ocr-commit-plan";
import {
  applyOcrTranslationResults,
  ocrBlocksFromPlainText,
  setOcrDraftReviewStatus,
  type OcrImportDraft,
} from "./studio-dialogue-ocr-import";
import {
  discardStudioDialogueOcrSource,
  EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE,
  storeStudioDialogueOcrPaste,
  storeStudioDialogueOcrScan,
} from "./studio-dialogue-ocr-store";
import { SOURCE_LOCALE } from "./studio-dialogue-source-locale";

type ImageLayer = Extract<El, { type: "image" }>;

const ORIGINAL_SRC = "data:image/png;base64,T1JJR0lOQUw=";
const ERASED_SRC = "data:image/png;base64,RVJBU0VE";
const NATURAL = { width: 800, height: 1600 };
const COLORS: StudioComicOcrColors = {
  background: { r: 250, g: 250, b: 250 },
  ink: { r: 17, g: 26, b: 34 },
  backgroundSpread: 2,
};

const STRIP: ImageLayer = {
  id: "strip",
  type: "image",
  src: ORIGINAL_SRC,
  x: 100,
  y: 200,
  width: 400,
  height: 800,
  rotation: 0,
  name: "원고",
};

function ocrBlock(
  overrides: Partial<StudioComicOcrBlock> & Pick<StudioComicOcrBlock, "id" | "order" | "kind" | "textBox" | "text">,
): StudioComicOcrBlock {
  return {
    textBoxes: [overrides.textBox],
    lines: [{ box: overrides.textBox, text: overrides.text, confidence: 0.9 }],
    confidence: 0.9,
    lineHeight: 40,
    colors: COLORS,
    ...overrides,
  };
}

const BLOCK_BALLOON = ocrBlock({
  id: "b1",
  order: 0,
  kind: "bubble-text",
  text: "어디 가?",
  textBox: { x1: 240, y1: 300, x2: 560, y2: 380 },
  container: { x1: 160, y1: 240, x2: 640, y2: 560 },
});
const BLOCK_FREE = ocrBlock({
  id: "b2",
  order: 1,
  kind: "free-text",
  text: "쾅",
  lineHeight: 30,
  textBox: { x1: 40, y1: 1000, x2: 240, y2: 1060 },
});

const RESULT: StudioComicOcrResult = {
  ...NATURAL,
  blocks: [BLOCK_BALLOON, BLOCK_FREE],
  bubbles: 1,
  skippedVertical: 2,
  skippedEmpty: 1,
  stats: { slices: 1, lines: 2, detectMs: 900, recognizeMs: 400, totalMs: 1500 },
};

function makePage(id: string, elements: El[], extra: Partial<PageState> = {}): PageState {
  return { id, name: id, elements, groups: [], canvasH: 1200, bg: "#ffffff", bgGrad: null, ...extra };
}

const COVER = makePage("cover", []);
const PAGE = makePage("p1", [STRIP]);
const PAGES: readonly PageState[] = [COVER, PAGE];

interface FakeRuntime extends StudioDialogueOcrRuntimeCalls {
  readonly readCalls: { readonly src: string; readonly options: StudioComicOcrReadOptions }[];
  readonly eraseCalls: { readonly src: string; readonly blocks: readonly StudioComicOcrBlock[] }[];
}

function fakeRuntime(
  options: {
    readonly read?: (src: string, readOptions: StudioComicOcrReadOptions) => Promise<StudioComicOcrResult>;
    readonly erase?: (src: string, blocks: readonly StudioComicOcrBlock[]) => Promise<StudioComicOcrErasedImage>;
  } = {},
): FakeRuntime {
  const readCalls: FakeRuntime["readCalls"] = [];
  const eraseCalls: FakeRuntime["eraseCalls"] = [];
  return {
    readCalls,
    eraseCalls,
    readImage: (src, readOptions) => {
      readCalls.push({ src, options: readOptions });
      return options.read ? options.read(src, readOptions) : Promise.resolve(RESULT);
    },
    eraseBlocks: (src, blocks) => {
      eraseCalls.push({ src, blocks });
      return options.erase ? options.erase(src, blocks) : Promise.resolve({ src: ERASED_SRC, ...NATURAL });
    },
  };
}

async function scanStrip(pages: readonly PageState[] = PAGES): Promise<StudioDialogueOcrScanResult> {
  const runtime = fakeRuntime();
  return scanStudioDialogueOcrSource(
    { pages, sourceElementId: "strip", masterEditMode: false },
    { loadRuntime: () => Promise.resolve(runtime) },
  );
}

/** 읽은 초안에 번역을 넣고 approvedIds만 승인한다. */
function reviewed(drafts: readonly OcrImportDraft[], approvedIds: readonly string[]): readonly OcrImportDraft[] {
  let next = applyOcrTranslationResults(drafts, new Map(drafts.map((draft) => [draft.id, `EN ${draft.sourceText}`])));
  for (const id of approvedIds) next = setOcrDraftReviewStatus(next, id, "approved");
  return next;
}

function importInput(
  snapshots: readonly StudioDialogueOcrImportSnapshot[],
  overrides: Partial<StudioDialogueOcrImportInput> = {},
): StudioDialogueOcrImportInput & { readonly calls: { switched: readonly PageState[][]; committed: PageState[][] } } {
  const calls: { switched: readonly PageState[][]; committed: PageState[][] } = { switched: [], committed: [] };
  let index = 0;
  return {
    calls,
    getSnapshot: () => {
      const snapshot = snapshots[Math.min(index, snapshots.length - 1)];
      index += 1;
      if (!snapshot) throw new Error("스냅숏이 없습니다");
      return snapshot;
    },
    targetLocale: "en",
    keepBackup: true,
    names: { backup: "OCR 전 원본", line: (n) => `OCR 대사 ${n}` },
    commitPages: (next) => {
      calls.committed.push(next);
      return true;
    },
    switchToDialogueLocale: (_locale, base) => {
      calls.switched = [...calls.switched, [...base]];
      return true;
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.doUnmock("../onnx-comic-ocr/studio-comic-ocr-runtime");
  vi.resetModules();
});

describe("scanStudioDialogueOcrSource — 기기 안 읽기", () => {
  it("읽은 그림의 초안을 문서 페이지 순번으로 만들고 출처의 알려진 src는 읽은 src다", async () => {
    const runtime = fakeRuntime();
    const onProgress = vi.fn();
    const controller = new AbortController();
    const result = await scanStudioDialogueOcrSource(
      { pages: PAGES, sourceElementId: "strip", masterEditMode: false, signal: controller.signal, onProgress },
      { loadRuntime: () => Promise.resolve(runtime) },
    );

    expect(runtime.readCalls).toEqual([{ src: ORIGINAL_SRC, options: { signal: controller.signal, onProgress } }]);
    expect(result.pageId).toBe("p1");
    expect(result.drafts.map((draft) => [draft.id, draft.pageIndex, draft.kind, draft.sourceText])).toEqual([
      ["strip-ocr-1", 1, "bubble-text", "어디 가?"],
      ["strip-ocr-2", 1, "free-text", "쾅"],
    ]);
    expect(result.drafts[0]?.container).toEqual({ x: 180, y: 320, width: 240, height: 160 });
    expect([...result.sources.keys()]).toEqual(["strip-ocr-1", "strip-ocr-2"]);
    expect(result.sources.get("strip-ocr-1")?.knownSrcs.has(ORIGINAL_SRC)).toBe(true);
    expect(result.sources.get("strip-ocr-2")?.block).toBe(BLOCK_FREE);
    expect(result.summary).toEqual({
      sourceElementId: "strip",
      bubbles: 1,
      blocks: 2,
      skippedVertical: 2,
      skippedEmpty: 1,
      totalMs: 1500,
    });
  });

  it("읽을 수 없는 그림은 런타임을 불러오기 전에 사유 오류로 거절한다", async () => {
    const loadRuntime = vi.fn(() => Promise.resolve(fakeRuntime()));
    const rotated = [makePage("p1", [{ ...STRIP, rotation: 15 }])];
    await expect(
      scanStudioDialogueOcrSource({ pages: rotated, sourceElementId: "strip", masterEditMode: false }, { loadRuntime }),
    ).rejects.toMatchObject({ name: "StudioComicOcrError", code: "rotated" });
    await expect(
      scanStudioDialogueOcrSource({ pages: PAGES, sourceElementId: "strip", masterEditMode: true }, { loadRuntime }),
    ).rejects.toMatchObject({ code: "masterEdit" });
    await expect(
      scanStudioDialogueOcrSource({ pages: PAGES, sourceElementId: "missing", masterEditMode: false }, { loadRuntime }),
    ).rejects.toMatchObject({ code: "notImage" });
    expect(loadRuntime).not.toHaveBeenCalled();
  });

  it("취소하면 AbortError로 끝나고, 런타임 오류는 그대로·예기치 않은 오류는 inference로 바꾼다", async () => {
    const controller = new AbortController();
    const cancelled = fakeRuntime({
      read: () => {
        controller.abort();
        return Promise.resolve(RESULT);
      },
    });
    const aborted = scanStudioDialogueOcrSource(
      { pages: PAGES, sourceElementId: "strip", masterEditMode: false, signal: controller.signal },
      { loadRuntime: () => Promise.resolve(cancelled) },
    );
    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });

    const noText = new StudioComicOcrError("noText", { bubbles: 2, skippedVertical: 1, skippedEmpty: 0 });
    const failing = fakeRuntime({ read: () => Promise.reject(noText) });
    await expect(
      scanStudioDialogueOcrSource({ pages: PAGES, sourceElementId: "strip", masterEditMode: false }, { loadRuntime: () => Promise.resolve(failing) }),
    ).rejects.toBe(noText);

    const broken = fakeRuntime({ read: () => Promise.reject(new TypeError("예기치 않은 실패")) });
    const error: unknown = await scanStudioDialogueOcrSource(
      { pages: PAGES, sourceElementId: "strip", masterEditMode: false },
      { loadRuntime: () => Promise.resolve(broken) },
    ).catch((cause: unknown) => cause);
    expect(isStudioComicOcrError(error) && error.code).toBe("inference");
    expect(error instanceof Error && error.cause).toBeInstanceOf(TypeError);
  });

  it("런타임은 import()로만 불러오고, 청크를 받지 못하면 modelLoad로 알린다", async () => {
    const readStudioComicOcrImage = vi.fn(() => Promise.resolve(RESULT));
    vi.doMock("../onnx-comic-ocr/studio-comic-ocr-runtime", () => ({
      readStudioComicOcrImage,
      eraseStudioComicOcrBlocks: vi.fn(),
    }));
    const loaded = await import("./studio-dialogue-ocr-actions");
    const runtime = await loaded.loadStudioDialogueOcrRuntime();
    await runtime.readImage(ORIGINAL_SRC, {});
    expect(readStudioComicOcrImage).toHaveBeenCalledWith(ORIGINAL_SRC, {});

    vi.resetModules();
    vi.doMock("../onnx-comic-ocr/studio-comic-ocr-runtime", () => {
      throw new Error("청크 없음");
    });
    const failed = await import("./studio-dialogue-ocr-actions");
    await expect(failed.loadStudioDialogueOcrRuntime()).rejects.toMatchObject({ name: "StudioComicOcrError", code: "modelLoad" });
  });
});

describe("importStudioDialogueOcrApproved — 지우기 + 식자 한 번 커밋", () => {
  it("승인된 기기 초안의 글자만 지우고 switchToDialogueLocale 한 번으로 넣는다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const runtime = fakeRuntime();
    const input = importInput([{ pages: PAGES, drafts, sources: scan.sources, masterEditMode: false }]);

    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });

    expect(runtime.eraseCalls).toEqual([{ src: ORIGINAL_SRC, blocks: [BLOCK_BALLOON] }]);
    expect(outcome).toEqual({
      ok: true,
      imported: 1,
      deviceImported: 1,
      blocked: [{ draftId: "strip-ocr-2", reason: "unreviewed" }],
      replacedSources: [{ sourceElementId: "strip", pageId: "p1", src: ERASED_SRC }],
    });
    expect(input.calls.committed).toEqual([]);
    expect(input.calls.switched).toHaveLength(1);
    const page = input.calls.switched[0]?.find((candidate) => candidate.id === "p1");
    expect(page?.elements.map((el) => el.id)).toEqual([studioDialogueOcrBackupId("strip"), "strip", "ocr:strip-ocr-1"]);
    expect(page?.elements[0]).toMatchObject({ src: ORIGINAL_SRC, hidden: true, locked: true, name: "OCR 전 원본" });
    expect(page?.elements[1]).toMatchObject({ id: "strip", src: ERASED_SRC });
    expect(page?.elements[2]).toMatchObject({ type: "bubble", variant: "box", text: "어디 가?", name: "OCR 대사 1" });
    expect(page?.dialogueI18n?.["ocr:strip-ocr-1"]).toEqual({ [SOURCE_LOCALE]: "어디 가?", en: "EN 어디 가?" });
  });

  it("붙여넣기 초안만 있으면 런타임을 부르지 않고 commitPages로 넣는다", async () => {
    const pasted = storeStudioDialogueOcrPaste(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, PAGES, {
      pageId: "p1",
      blocks: ocrBlocksFromPlainText("안녕"),
    });
    const drafts = reviewed(pasted.drafts ?? [], ["p1:ocr:0"]);
    const loadRuntime = vi.fn(() => Promise.resolve(fakeRuntime()));
    const input = importInput([{ pages: PAGES, drafts, sources: pasted.sources, masterEditMode: false }]);

    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime });

    expect(loadRuntime).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ ok: true, imported: 1, deviceImported: 0, replacedSources: [] });
    expect(input.calls.switched).toEqual([]);
    expect(input.calls.committed).toHaveLength(1);
    const added = input.calls.committed[0]?.[1]?.elements.at(-1);
    expect(added).toMatchObject({ id: "ocr:p1:ocr:0", type: "bubble", variant: "speech", text: "EN 안녕", name: "OCR 대사 1" });
  });

  it("지울 픽셀이 없던 그림(원래 src를 돌려받음)은 건드리지 않고 백업도 넣지 않는다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const runtime = fakeRuntime({ erase: (src) => Promise.resolve({ src, ...NATURAL }) });
    const input = importInput([{ pages: PAGES, drafts, sources: scan.sources, masterEditMode: false }]);

    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });

    expect(outcome).toMatchObject({ ok: true, imported: 1, deviceImported: 1, replacedSources: [] });
    const page = input.calls.switched[0]?.find((candidate) => candidate.id === "p1");
    expect(page?.elements.map((el) => el.id)).toEqual(["strip", "ocr:strip-ocr-1"]);
    expect(page?.elements[0]).toBe(STRIP);
  });

  it("지우는 동안 그림이 바뀌면 stale로 거절하고 커밋하지 않는다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const replaced = [COVER, makePage("p1", [{ ...STRIP, src: "data:image/png;base64,T1RIRVI=" }])];
    const input = importInput([
      { pages: PAGES, drafts, sources: scan.sources, masterEditMode: false },
      { pages: replaced, drafts, sources: scan.sources, masterEditMode: false },
    ]);

    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(fakeRuntime()) });

    expect(outcome).toEqual({
      ok: false,
      issue: {
        reason: "stale",
        sourceElementId: "strip",
        image: { sourceElementId: "strip", pageId: "p1", pageIndex: 1, ordinal: 1, name: "원고", present: true },
      },
      blocked: [{ draftId: "strip-ocr-2", reason: "unreviewed" }],
    });
    expect(input.calls.switched).toEqual([]);
  });

  it("지우는 동안 승인이 바뀌어 계획이 어긋나면 한 번 다시 계획해 새 초안까지 지운다", async () => {
    const scan = await scanStrip();
    const before = reviewed(scan.drafts, ["strip-ocr-1"]);
    const after = setOcrDraftReviewStatus(before, "strip-ocr-2", "approved");
    const runtime = fakeRuntime();
    const input = importInput([
      { pages: PAGES, drafts: before, sources: scan.sources, masterEditMode: false },
      { pages: PAGES, drafts: after, sources: scan.sources, masterEditMode: false },
    ]);

    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });

    expect(runtime.eraseCalls.map((call) => call.blocks.map((block) => block.id))).toEqual([["b1"], ["b1", "b2"]]);
    expect(outcome).toMatchObject({ ok: true, imported: 2, deviceImported: 2 });
    expect(input.calls.switched).toHaveLength(1);
  });

  it("커밋이 거절되면 refused, 지우기가 실패하면 그 그림의 오류를 돌려주고 문서를 바꾸지 않는다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const snapshot = { pages: PAGES, drafts, sources: scan.sources, masterEditMode: false };
    const rejected = importInput([snapshot], { switchToDialogueLocale: () => false });
    const refused = await importStudioDialogueOcrApproved(rejected, { loadRuntime: () => Promise.resolve(fakeRuntime()) });
    expect(refused).toMatchObject({ ok: false, issue: { reason: "refused" } });

    const tooLarge = new StudioComicOcrError("tooLargeErase", { pixels: 20_000_000, limit: 16_777_216 });
    const failing = fakeRuntime({ erase: () => Promise.reject(tooLarge) });
    const input = importInput([snapshot]);
    const failed = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(failing) });
    expect(failed).toMatchObject({
      ok: false,
      issue: { reason: "error", sourceElementId: "strip", code: "tooLargeErase", detail: { pixels: 20_000_000, limit: 16_777_216 } },
    });
    expect(input.calls.switched).toEqual([]);

    const chunkFailure = importInput([snapshot]);
    const noChunk = await importStudioDialogueOcrApproved(chunkFailure, {
      loadRuntime: () => Promise.reject(new StudioComicOcrError("modelLoad")),
    });
    expect(noChunk).toMatchObject({ ok: false, issue: { reason: "error", code: "modelLoad" } });
  });

  it("취소는 커밋 전까지 듣고 AbortError로 던진다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const controller = new AbortController();
    const runtime = fakeRuntime({
      erase: () => {
        controller.abort();
        return Promise.resolve({ src: ERASED_SRC, ...NATURAL });
      },
    });
    const input = importInput([{ pages: PAGES, drafts, sources: scan.sources, masterEditMode: false }], {
      signal: controller.signal,
    });

    await expect(
      importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(input.calls.switched).toEqual([]);
  });

  it("지금 지울 수 없는 그림·번역 로케일이 아닌 대상·넣을 초안 없음을 지우기 전에 거절한다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const loadRuntime = vi.fn(() => Promise.resolve(fakeRuntime()));
    const locked = [COVER, makePage("p1", [{ ...STRIP, locked: true }])];
    const lockedOutcome = await importStudioDialogueOcrApproved(
      importInput([{ pages: locked, drafts, sources: scan.sources, masterEditMode: false }]),
      { loadRuntime },
    );
    expect(lockedOutcome).toMatchObject({ ok: false, issue: { reason: "error", sourceElementId: "strip", code: "locked", detail: {} } });

    const localeOutcome = await importStudioDialogueOcrApproved(
      importInput([{ pages: PAGES, drafts, sources: scan.sources, masterEditMode: false }], { targetLocale: SOURCE_LOCALE }),
      { loadRuntime },
    );
    expect(localeOutcome).toMatchObject({ ok: false, issue: { reason: "locale", locale: SOURCE_LOCALE } });

    const nothing = await importStudioDialogueOcrApproved(
      importInput([{ pages: PAGES, drafts: scan.drafts, sources: scan.sources, masterEditMode: false }]),
      { loadRuntime },
    );
    expect(nothing).toMatchObject({ ok: false, issue: { reason: "nothing" } });
    expect(loadRuntime).not.toHaveBeenCalled();
  });
});

describe("반영 전 거절 — 팀 에셋·연결된 3D·검수 잠금·지워진 그림·다른 언어", () => {
  it("팀 에셋(work-asset://)·연결된 3D 원본은 런타임을 불러오기 전에 읽기를 거절한다(그 src를 넘기지 않는다)", async () => {
    const loadRuntime = vi.fn(() => Promise.resolve(fakeRuntime()));
    const team = [COVER, makePage("p1", [{ ...STRIP, src: "work-asset://image/strip" }])];
    await expect(
      scanStudioDialogueOcrSource({ pages: team, sourceElementId: "strip", masterEditMode: false }, { loadRuntime }),
    ).rejects.toMatchObject({ name: "StudioComicOcrError", code: "teamAsset" });
    // 형식이 어긋난 같은 이름공간의 src도 막는다.
    const malformed = [COVER, makePage("p1", [{ ...STRIP, src: "WORK-ASSET://image/" }])];
    await expect(
      scanStudioDialogueOcrSource({ pages: malformed, sourceElementId: "strip", masterEditMode: false }, { loadRuntime }),
    ).rejects.toMatchObject({ code: "teamAsset" });
    for (const src of ["studio-opfs-cas:sha256-abc", "bg3d-lt-artifact:pass-1"]) {
      const linked = [COVER, makePage("p1", [{ ...STRIP, src }])];
      await expect(
        scanStudioDialogueOcrSource({ pages: linked, sourceElementId: "strip", masterEditMode: false }, { loadRuntime }),
      ).rejects.toMatchObject({ code: "linked3d" });
    }
    expect(loadRuntime).not.toHaveBeenCalled();
  });

  it("읽은 뒤 팀 에셋으로 올라간 그림은 지우기 전에 그 사유로 거절하고 문서를 바꾸지 않는다", async () => {
    const scan = await scanStrip();
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const runtime = fakeRuntime();
    const admitted = [COVER, makePage("p1", [{ ...STRIP, src: "work-asset://image/strip" }])];
    const input = importInput([{ pages: admitted, drafts, sources: scan.sources, masterEditMode: false }]);
    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });
    expect(outcome).toMatchObject({
      ok: false,
      issue: { reason: "error", sourceElementId: "strip", code: "teamAsset", image: { sourceElementId: "strip", present: true } },
    });
    expect(runtime.eraseCalls).toEqual([]);
    expect(input.calls.switched).toEqual([]);
  });

  it("로케일 전환이 검수 잠금된 다른 페이지의 대사를 바꾸면 지우기 전에 그 페이지를 알린다", async () => {
    const locked = makePage(
      "locked",
      [{ id: "b-old", type: "bubble", variant: "speech", text: "안녕", x: 0, y: 0, width: 100, height: 60, fill: "#ffffff", textFill: "#000000", rotation: 0 }],
      { review: { status: "approved", locked: true }, dialogueI18n: { "b-old": { [SOURCE_LOCALE]: "안녕", en: "Hi" } } },
    );
    const pages = [locked, PAGE];
    const scan = await scanStrip(pages);
    const drafts = reviewed(scan.drafts, ["strip-ocr-1"]);
    const runtime = fakeRuntime();
    const input = importInput([{ pages, drafts, sources: scan.sources, masterEditMode: false }]);
    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });
    expect(outcome).toMatchObject({ ok: false, issue: { reason: "reviewLocked", pageId: "locked", pageIndex: 0, cause: "locale" } });
    expect(runtime.eraseCalls).toEqual([]);
    expect(input.calls.switched).toEqual([]);

    // 잠긴 페이지가 이미 대상 로케일을 보이고 있으면 바뀌지 않으므로 그대로 넣는다.
    const showingEn = { ...locked, elements: locked.elements.map((el) => (el.type === "bubble" ? { ...el, text: "Hi" } : el)) };
    const shown = [showingEn, PAGE];
    const allowed = importInput([{ pages: shown, drafts, sources: scan.sources, masterEditMode: false }]);
    const done = await importStudioDialogueOcrApproved(allowed, { loadRuntime: () => Promise.resolve(fakeRuntime()) });
    expect(done).toMatchObject({ ok: true, imported: 1 });
  });

  it("반영할 페이지 자체가 검수 잠금이면 지우기 전에 거절한다(붙여넣기만 넣을 때도)", async () => {
    const lockedPage = makePage("p1", [STRIP], { review: { status: "needs-review", locked: true } });
    const pages = [COVER, lockedPage];
    const scan = await scanStrip(pages);
    const runtime = fakeRuntime();
    const deviceInput = importInput([{ pages, drafts: reviewed(scan.drafts, ["strip-ocr-1"]), sources: scan.sources, masterEditMode: false }]);
    const device = await importStudioDialogueOcrApproved(deviceInput, { loadRuntime: () => Promise.resolve(runtime) });
    expect(device).toMatchObject({ ok: false, issue: { reason: "reviewLocked", pageId: "p1", pageIndex: 1, cause: "import" } });
    expect(runtime.eraseCalls).toEqual([]);

    const pasted = storeStudioDialogueOcrPaste(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, pages, { pageId: "p1", blocks: ocrBlocksFromPlainText("안녕") });
    const pasteInput = importInput([{ pages, drafts: reviewed(pasted.drafts ?? [], ["p1:ocr:0"]), sources: pasted.sources, masterEditMode: false }]);
    const paste = await importStudioDialogueOcrApproved(pasteInput, { loadRuntime: () => Promise.resolve(runtime) });
    expect(paste).toMatchObject({ ok: false, issue: { reason: "reviewLocked", pageId: "p1", cause: "import" } });
    expect(pasteInput.calls.committed).toEqual([]);
  });

  it("읽은 뒤 지워진 그림은 지워졌다고 가리키고(다시 읽을 수 없음), 그 그림의 초안을 버리면 다른 그림을 넣는다", async () => {
    const other: ImageLayer = { ...STRIP, id: "other", name: "참고", src: "data:image/png;base64,T1RIRVI=" };
    const both = [COVER, makePage("p1", [STRIP, other])];
    let store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanStrip(both), both);
    const otherScan = await scanStudioDialogueOcrSource(
      { pages: both, sourceElementId: "other", masterEditMode: false },
      { loadRuntime: () => Promise.resolve(fakeRuntime({ read: () => Promise.resolve({ ...RESULT, blocks: [BLOCK_FREE] }) })) },
    );
    store = storeStudioDialogueOcrScan(store, otherScan, both);
    const drafts = reviewed(store.drafts ?? [], ["strip-ocr-1", "other-ocr-1"]);
    const deleted = [COVER, makePage("p1", [STRIP])];
    const runtime = fakeRuntime();
    const blockedInput = importInput([{ pages: deleted, drafts, sources: store.sources, masterEditMode: false }]);
    const outcome = await importStudioDialogueOcrApproved(blockedInput, { loadRuntime: () => Promise.resolve(runtime) });
    expect(outcome).toMatchObject({
      ok: false,
      issue: {
        reason: "stale",
        sourceElementId: "other",
        image: { sourceElementId: "other", pageId: "p1", pageIndex: 1, ordinal: null, name: null, present: false },
      },
    });
    expect(runtime.eraseCalls).toEqual([]);

    const kept = discardStudioDialogueOcrSource({ ...store, drafts }, "other");
    const input = importInput([{ pages: deleted, drafts: kept.drafts ?? [], sources: kept.sources, masterEditMode: false }]);
    const done = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });
    expect(done).toMatchObject({ ok: true, imported: 1, deviceImported: 1 });
    expect(runtime.eraseCalls.map((call) => call.src)).toEqual([ORIGINAL_SRC]);
  });

  it("다른 언어로 번역된 초안은 대상 로케일 자리에 넣지 않고 other-locale로 남긴다", async () => {
    const scan = await scanStrip();
    let drafts = applyOcrTranslationResults(scan.drafts, new Map([["strip-ocr-1", "First line (English)"]]), "en");
    drafts = applyOcrTranslationResults(drafts, new Map([["strip-ocr-2", "ドン"]]), "ja");
    drafts = setOcrDraftReviewStatus(setOcrDraftReviewStatus(drafts, "strip-ocr-1", "approved"), "strip-ocr-2", "approved");
    const runtime = fakeRuntime();
    const switchedLocales: string[] = [];
    const input = importInput([{ pages: PAGES, drafts, sources: scan.sources, masterEditMode: false }], {
      targetLocale: "ja",
      switchToDialogueLocale: (locale, base) => {
        switchedLocales.push(locale);
        input.calls.switched = [...input.calls.switched, [...base]];
        return true;
      },
    });
    const outcome = await importStudioDialogueOcrApproved(input, { loadRuntime: () => Promise.resolve(runtime) });
    expect(outcome).toMatchObject({ ok: true, imported: 1, deviceImported: 1, blocked: [{ draftId: "strip-ocr-1", reason: "other-locale" }] });
    expect(runtime.eraseCalls).toEqual([{ src: ORIGINAL_SRC, blocks: [BLOCK_FREE] }]);
    expect(switchedLocales).toEqual(["ja"]);
    const page = input.calls.switched[0]?.find((candidate) => candidate.id === "p1");
    expect(page?.elements.map((el) => el.id)).toEqual([studioDialogueOcrBackupId("strip"), "strip", "ocr:strip-ocr-2"]);
    expect(page?.dialogueI18n).toEqual({ "ocr:strip-ocr-2": { [SOURCE_LOCALE]: "쾅", ja: "ドン" } });
  });
});

describe("남은 도우미", () => {
  it("지울 것이 없던 그림의 새 백업만 빼고 원래 요소를 되돌린다", () => {
    const bubble: El = { id: "ocr:strip-ocr-1", type: "bubble", variant: "box", text: "x", x: 0, y: 0, width: 10, height: 10, fill: "transparent", textFill: "#000000", rotation: 0 };
    const pages = [makePage("p1", [STRIP, bubble])];
    const backup = { ...STRIP, id: studioDialogueOcrBackupId("strip"), hidden: true, locked: true };
    const planned = [makePage("p1", [backup, { ...STRIP, src: ORIGINAL_SRC }, bubble])];
    expect(keepStudioDialogueOcrUnerasedSources(planned, pages, new Set(["strip"]))[0]?.elements).toEqual([STRIP, bubble]);
    const kept = [makePage("p1", [backup, STRIP])];
    expect(keepStudioDialogueOcrUnerasedSources(planned, kept, new Set(["strip"]))[0]?.elements.map((el) => el.id)).toEqual([
      studioDialogueOcrBackupId("strip"),
      "strip",
      "ocr:strip-ocr-1",
    ]);
    expect(keepStudioDialogueOcrUnerasedSources(planned, pages, new Set())).toBe(planned);
  });

  it("취소·오류 판정 도우미", () => {
    expect(isStudioDialogueOcrCancel(new DOMException("취소", "AbortError"))).toBe(true);
    expect(isStudioDialogueOcrCancel(new Error("실패"))).toBe(false);
    expect(isStudioDialogueOcrCancel(null)).toBe(false);
    expect(studioDialogueOcrIssueOf(new StudioComicOcrError("tooLong", { slices: 41, limit: 40 }))).toEqual({
      code: "tooLong",
      detail: { slices: 41, limit: 40 },
    });
    expect(studioDialogueOcrIssueOf(new Error("??"))).toEqual({ code: "inference", detail: {} });
  });
});
