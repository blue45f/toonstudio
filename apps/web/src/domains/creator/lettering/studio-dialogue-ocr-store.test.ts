import { describe, expect, it } from "vitest";

import type { StudioComicOcrBlock, StudioComicOcrColors, StudioComicOcrResult } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

import { scanStudioDialogueOcrSource, type StudioDialogueOcrScanResult } from "./studio-dialogue-ocr-actions";
import { studioDialogueOcrBackupId, type StudioDialogueOcrDraftSources } from "./studio-dialogue-ocr-commit-plan";
import {
  applyOcrTranslationResults,
  ocrBlocksFromPlainText,
  setOcrDraftReviewStatus,
  setOcrDraftSourceText,
  type OcrImportDraft,
} from "./studio-dialogue-ocr-import";
import {
  discardStudioDialogueOcrSource,
  EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE,
  IDLE_STUDIO_DIALOGUE_OCR_SCAN,
  listAllPagesStudioDialogueOcrCandidates,
  listStudioDialogueOcrCandidates,
  previewStudioDialogueOcrImport,
  resolveStudioDialogueOcrImportBlocker,
  resolveStudioDialogueOcrSourceId,
  storeStudioDialogueOcrDraftEdit,
  storeStudioDialogueOcrImport,
  storeStudioDialogueOcrPaste,
  storeStudioDialogueOcrScan,
  storeStudioDialogueOcrTranslations,
  studioDialogueOcrImportedDraftIds,
  studioDialogueOcrRightsCovered,
  studioDialogueOcrScanProgress,
  uniqueStudioDialogueOcrDraftIds,
  type StudioDialogueOcrDraftStore,
} from "./studio-dialogue-ocr-store";
import { createStudioDialogueOcrTranslateRequest, type StudioDialogueOcrTranslationResult } from "./studio-dialogue-ocr-translate";

type ImageLayer = Extract<El, { type: "image" }>;

const ORIGINAL_SRC = "data:image/png;base64,T1JJR0lOQUw=";
const ERASED_SRC = "data:image/png;base64,RVJBU0VE";
const COLORS: StudioComicOcrColors = { background: { r: 250, g: 250, b: 250 }, ink: { r: 17, g: 26, b: 34 }, backgroundSpread: 2 };
const STRIP: ImageLayer = { id: "strip", type: "image", src: ORIGINAL_SRC, x: 100, y: 200, width: 400, height: 800, rotation: 0, name: "원고" };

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
const BLOCK_FREE = ocrBlock({ id: "b2", order: 1, kind: "free-text", text: "쾅", lineHeight: 30, textBox: { x1: 40, y1: 1000, x2: 240, y2: 1060 } });

function result(blocks: readonly StudioComicOcrBlock[]): StudioComicOcrResult {
  return {
    width: 800,
    height: 1600,
    blocks,
    bubbles: 1,
    skippedVertical: 2,
    skippedEmpty: 1,
    stats: { slices: 1, lines: blocks.length, detectMs: 900, recognizeMs: 400, totalMs: 1500 },
  };
}

function makePage(id: string, elements: El[], extra: Partial<PageState> = {}): PageState {
  return { id, name: id, elements, groups: [], canvasH: 1200, bg: "#ffffff", bgGrad: null, ...extra };
}

const COVER = makePage("cover", []);
const PAGE = makePage("p1", [STRIP]);
const PAGES: readonly PageState[] = [COVER, PAGE];

async function scanOf(
  sourceElementId = "strip",
  blocks: readonly StudioComicOcrBlock[] = [BLOCK_BALLOON, BLOCK_FREE],
  pages: readonly PageState[] = PAGES,
): Promise<StudioDialogueOcrScanResult> {
  return scanStudioDialogueOcrSource(
    { pages, sourceElementId, masterEditMode: false },
    {
      loadRuntime: () =>
        Promise.resolve({
          readImage: () => Promise.resolve(result(blocks)),
          eraseBlocks: (src) => Promise.resolve({ src, width: 800, height: 1600 }),
        }),
    },
  );
}

/** 보관함 초안에 번역(대상 로케일 locale)을 넣고 approvedIds만 승인한다. */
function reviewedStore(store: StudioDialogueOcrDraftStore, approvedIds: readonly string[], locale = "en"): StudioDialogueOcrDraftStore {
  return storeStudioDialogueOcrDraftEdit(store, (drafts) => {
    let next = applyOcrTranslationResults(drafts, new Map(drafts.map((draft) => [draft.id, `EN ${draft.sourceText}`])), locale);
    for (const id of approvedIds) next = setOcrDraftReviewStatus(next, id, "approved");
    return next;
  });
}

function bubble(id: string): El {
  return { id, type: "bubble", variant: "box", text: "x", x: 0, y: 0, width: 10, height: 10, fill: "transparent", textFill: "#000000", rotation: 0 };
}

describe("초안 id — 이미 쓰인 id와 겹치지 않는다(DF-1)", () => {
  it("겹치지 않으면 그대로, 겹치면 묶음 전체에 같은 꼬리를 붙인다", () => {
    const taken = new Set(["a", "b-2", "c"]);
    expect([...uniqueStudioDialogueOcrDraftIds(["x", "y"], (id) => taken.has(id))]).toEqual([["x", "x"], ["y", "y"]]);
    expect([...uniqueStudioDialogueOcrDraftIds(["a", "b"], (id) => taken.has(id))]).toEqual([["a", "a-3"], ["b", "b-3"]]);
  });

  it("반영한 뒤 같은 그림을 다시 읽으면 캔버스의 식자 요소·예전 초안과 다른 id를 받고, 출처 표도 같은 id로 바뀐다", async () => {
    const first = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    expect(first.drafts?.map((draft) => draft.id)).toEqual(["strip-ocr-1", "strip-ocr-2"]);
    // 첫 초안을 넣었다: 페이지에 ocr:strip-ocr-1이 있고 그 말풍선의 글자는 지워졌다.
    const imported = [COVER, makePage("p1", [{ ...STRIP, src: ERASED_SRC }, bubble("ocr:strip-ocr-1")])];
    const reread = storeStudioDialogueOcrScan(first, await scanOf("strip", [{ ...BLOCK_FREE, order: 0 }], imported), imported);

    expect(reread.drafts?.map((draft) => [draft.id, draft.sourceText])).toEqual([["strip-ocr-1-2", "쾅"]]);
    expect([...reread.sources.keys()]).toEqual(["strip-ocr-1-2"]);
    expect(reread.sources.get("strip-ocr-1-2")?.block.text).toBe("쾅");
    expect(studioDialogueOcrImportedDraftIds(imported, reread.drafts).size).toBe(0);

    // 새 초안은 승인하면 넣을 수 있다(같은 id로 막히지 않는다).
    const approved = reviewedStore(reread, ["strip-ocr-1-2"]);
    const preview = previewStudioDialogueOcrImport({
      pages: imported,
      drafts: approved.drafts ?? [],
      sources: approved.sources,
      targetLocale: "en",
      keepBackup: true,
      masterEditMode: false,
    });
    expect(preview).toMatchObject({ approvedCount: 1, eraseCount: 1, issue: null });
  });

  it("같은 페이지에 반영한 뒤 다시 붙여 넣어도 새 초안은 캔버스에 넣은 것으로 보이지 않는다", () => {
    const pasted = storeStudioDialogueOcrPaste(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, PAGES, { pageId: "p1", blocks: ocrBlocksFromPlainText("Hello\n\nBye") });
    expect(pasted.drafts?.map((draft) => draft.id)).toEqual(["p1:ocr:0", "p1:ocr:1"]);
    const imported = [COVER, makePage("p1", [STRIP, bubble("ocr:p1:ocr:0"), bubble("ocr:p1:ocr:1")])];
    const again = storeStudioDialogueOcrPaste(pasted, imported, { pageId: "p1", blocks: ocrBlocksFromPlainText("Third\n\nFourth") });
    expect(again.drafts?.map((draft) => draft.id)).toEqual(["p1:ocr:0-2", "p1:ocr:1-2"]);
    expect(studioDialogueOcrImportedDraftIds(imported, again.drafts).size).toBe(0);
  });
});

describe("다시 읽기 — 예전 초안의 일 이어받기(UL-5)", () => {
  it("원문이 같고 자리가 겹치는 새 초안에 번역문·검수·원문 고침을 옮기고 그 수를 남긴다", async () => {
    let store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    store = reviewedStore(store, ["strip-ocr-1"]);
    store = storeStudioDialogueOcrDraftEdit(store, (drafts) => setOcrDraftSourceText(drafts, "strip-ocr-2", "쾅!"));
    store = storeStudioDialogueOcrDraftEdit(store, (drafts) => applyOcrTranslationResults(drafts, new Map([["strip-ocr-2", "Bam!"]]), "en"));

    // 다시 읽기: 첫 상자는 조금 움직였고(같은 자리), 원문의 줄바꿈만 다르다.
    const moved = { ...BLOCK_BALLOON, text: "어디\n가?", textBox: { x1: 250, y1: 310, x2: 570, y2: 390 } };
    const reread = storeStudioDialogueOcrScan(store, await scanOf("strip", [moved, BLOCK_FREE]), PAGES);

    expect(reread.carryOver).toEqual({ carried: 2, dropped: 0 });
    expect(reread.drafts?.map((draft) => [draft.id, draft.sourceText, draft.translation, draft.translationLocale, draft.status])).toEqual([
      ["strip-ocr-1-2", "어디 가?", "EN 어디 가?", "en", "approved"],
      ["strip-ocr-2-2", "쾅!", "Bam!", "en", null],
    ]);
  });

  it("자리가 겹치지 않거나 원문이 다르면 옮기지 않고 사라진 일로 센다. 이미 캔버스에 넣은 초안의 일은 옮기지 않는다", async () => {
    let store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    store = reviewedStore(store, ["strip-ocr-1", "strip-ocr-2"]);
    const elsewhere = { ...BLOCK_BALLOON, textBox: { x1: 240, y1: 1300, x2: 560, y2: 1380 } };
    const reread = storeStudioDialogueOcrScan(store, await scanOf("strip", [elsewhere, { ...BLOCK_FREE, text: "펑" }]), PAGES);
    expect(reread.carryOver).toEqual({ carried: 0, dropped: 2 });
    expect(reread.drafts?.every((draft) => draft.translation === null && draft.status === null)).toBe(true);

    const onCanvas = [COVER, makePage("p1", [STRIP, bubble("ocr:strip-ocr-1"), bubble("ocr:strip-ocr-2")])];
    const afterImport = storeStudioDialogueOcrScan(store, await scanOf("strip", [BLOCK_BALLOON, BLOCK_FREE], onCanvas), onCanvas);
    expect(afterImport.carryOver).toEqual({ carried: 0, dropped: 0 });
    expect(afterImport.drafts?.map((draft) => draft.translation)).toEqual([null, null]);
  });

  it("같은 페이지에 다시 붙여 넣으면 원문이 같은 줄에 예전 번역을 옮긴다(자리 정보가 없어 원문만 본다)", () => {
    let store = storeStudioDialogueOcrPaste(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, PAGES, { pageId: "p1", blocks: ocrBlocksFromPlainText("하나\n\n둘") });
    store = reviewedStore(store, ["p1:ocr:0"]);
    const again = storeStudioDialogueOcrPaste(store, PAGES, { pageId: "p1", blocks: ocrBlocksFromPlainText("하나\n\n셋") });
    expect(again.carryOver).toEqual({ carried: 1, dropped: 1 });
    expect(again.drafts?.map((draft) => [draft.sourceText, draft.translation, draft.status])).toEqual([
      ["하나", "EN 하나", "approved"],
      ["셋", null, null],
    ]);
  });
});

describe("보관함 갱신", () => {
  it("같은 그림을 다시 읽으면 그 그림의 초안·출처만 바꾸고 다른 초안은 남긴다", async () => {
    const first = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    const withPaste = storeStudioDialogueOcrPaste(first, PAGES, { pageId: "cover", blocks: ocrBlocksFromPlainText("표지") });
    expect(withPaste.drafts?.map((draft) => [draft.id, draft.pageIndex])).toEqual([
      ["cover:ocr:0", 0],
      ["strip-ocr-1", 1],
      ["strip-ocr-2", 1],
    ]);

    const next = storeStudioDialogueOcrScan(
      { ...withPaste, blocked: [{ draftId: "strip-ocr-1", reason: "unreviewed" }] },
      await scanOf("strip", [BLOCK_FREE]),
      PAGES,
    );
    expect(next.drafts?.map((draft) => [draft.id, draft.sourceText])).toEqual([["cover:ocr:0", "표지"], ["strip-ocr-1-2", "쾅"]]);
    expect([...next.sources.keys()]).toEqual(["strip-ocr-1-2"]);
    expect(next.blocked).toEqual([]);
    expect(next.skippedVertical).toBe(2);
  });

  it("같은 페이지에 다시 붙여 넣으면 그 페이지의 붙여넣기 초안만 바꾼다", async () => {
    const scanned = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    const once = storeStudioDialogueOcrPaste(scanned, PAGES, { pageId: "p1", blocks: ocrBlocksFromPlainText("하나\n\n둘") });
    const twice = storeStudioDialogueOcrPaste(once, PAGES, { pageId: "p1", blocks: ocrBlocksFromPlainText("셋\n\n") });
    expect(twice.drafts?.map((draft) => draft.sourceText)).toEqual(["어디 가?", "쾅", "셋"]);
    expect(twice.drafts?.every((draft) => draft.pageIndex === 1)).toBe(true);
    expect(twice.skippedVertical).toBe(0);
  });

  it("AI 번역 결과는 보낼 때와 원문·번역문이 같은 초안에만 그 로케일로 채운다(DF-3)", async () => {
    const store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    let collected: ReadonlyMap<string, StudioDialogueOcrTranslationResult> = new Map();
    let collectedLocale = "";
    const request = createStudioDialogueOcrTranslateRequest(store.drafts ?? [], {
      nothingMessage: "없음",
      onCollected: (results, locale) => {
        collected = results;
        collectedLocale = locale;
      },
    });
    // 번역하는 동안 사람이 #1의 원문을 고치고 #2의 번역문을 직접 썼다.
    let edited = storeStudioDialogueOcrDraftEdit(store, (drafts) => setOcrDraftSourceText(drafts, "strip-ocr-1", "어디 갔어?"));
    edited = storeStudioDialogueOcrDraftEdit(edited, (drafts) => applyOcrTranslationResults(drafts, new Map([["strip-ocr-2", "Boom!"]]), "en"));
    request.onCollected(new Map([["strip-ocr-1", "Where are you going?"], ["strip-ocr-2", "Bang"]]), "en");
    const next = storeStudioDialogueOcrTranslations(edited, collected, collectedLocale);
    expect(next.drafts?.map((draft) => [draft.sourceText, draft.translation])).toEqual([["어디 갔어?", null], ["쾅", "Boom!"]]);

    const untouched = storeStudioDialogueOcrTranslations(store, collected, "ja");
    expect(untouched.drafts?.map((draft) => [draft.translation, draft.translationLocale])).toEqual([
      ["Where are you going?", "ja"],
      ["Bang", "ja"],
    ]);
    expect(storeStudioDialogueOcrTranslations(store, new Map(), "en")).toBe(store);
  });

  it("반영에 성공하면 지운 src를 알려진 src에 더하고, 실패하면 출처를 그대로 둔다", async () => {
    const store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    const blocked = [{ draftId: "strip-ocr-2", reason: "unreviewed" as const }];
    const done = storeStudioDialogueOcrImport(store, {
      ok: true,
      imported: 1,
      deviceImported: 1,
      blocked,
      replacedSources: [{ sourceElementId: "strip", pageId: "p1", src: ERASED_SRC }],
    });
    expect(done.sources.get("strip-ocr-1")?.knownSrcs.has(ERASED_SRC)).toBe(true);
    expect(done.sources.get("strip-ocr-1")?.knownSrcs.has(ORIGINAL_SRC)).toBe(true);
    expect(done.blocked).toEqual(blocked);
    const failed = storeStudioDialogueOcrImport(store, { ok: false, issue: { reason: "refused" }, blocked: [] });
    expect(failed.sources).toBe(store.sources);
  });

  it("그림 하나의 초안·출처·막힘 사유를 버리고, 남은 초안이 없으면 읽기 전 화면으로 돌아간다(DF-8)", async () => {
    const two = [COVER, makePage("p1", [STRIP, { ...STRIP, id: "other", src: "data:image/png;base64,T1RIRVI=" }])];
    let store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf("strip", [BLOCK_BALLOON], two), two);
    store = storeStudioDialogueOcrScan(store, await scanOf("other", [BLOCK_FREE], two), two);
    store = { ...store, blocked: [{ draftId: "other-ocr-1", reason: "unreviewed" }, { draftId: "strip-ocr-1", reason: "unreviewed" }] };

    const discarded = discardStudioDialogueOcrSource(store, "other");
    expect(discarded.drafts?.map((draft) => draft.id)).toEqual(["strip-ocr-1"]);
    expect([...discarded.sources.keys()]).toEqual(["strip-ocr-1"]);
    expect(discarded.blocked).toEqual([{ draftId: "strip-ocr-1", reason: "unreviewed" }]);
    expect(discardStudioDialogueOcrSource(discarded, "missing")).toBe(discarded);
    expect(discardStudioDialogueOcrSource(discarded, "strip").drafts).toBeNull();
  });
});

describe("화면 상태 도우미", () => {
  it("후보는 지금 페이지의 그림만, 원본 백업은 빼고, 읽을 수 없는 이유(팀 에셋·연결된 3D 원본 포함)를 붙인다", () => {
    const page = makePage("p1", [
      { ...STRIP, id: studioDialogueOcrBackupId("strip"), hidden: true, locked: true },
      STRIP,
      { ...STRIP, id: "hidden-art", name: "  ", hidden: true },
      { ...STRIP, id: "team-art", src: "work-asset://image/team-art", name: "팀 원고" },
      { ...STRIP, id: "linked-art", src: "studio-opfs-cas:sha256-abc" },
      { id: "t1", type: "text", text: "제목", x: 0, y: 0, width: 200, fontSize: 20, fill: "#000000", rotation: 0 },
    ]);
    expect(listStudioDialogueOcrCandidates(page, false)).toEqual([
      { elementId: "strip", pageId: "p1", ordinal: 1, name: "원고", reason: null },
      { elementId: "hidden-art", pageId: "p1", ordinal: 2, name: null, reason: "hidden" },
      { elementId: "team-art", pageId: "p1", ordinal: 3, name: "팀 원고", reason: "teamAsset" },
      { elementId: "linked-art", pageId: "p1", ordinal: 4, name: "원고", reason: "linked3d" },
    ]);
    expect(listStudioDialogueOcrCandidates(page, true).every((candidate) => candidate.reason === "masterEdit")).toBe(true);
  });

  it("읽을 그림은 고른 그림 → 캔버스 선택 그림 → 읽을 수 있는 첫 그림 순으로 정한다", () => {
    const candidates = listStudioDialogueOcrCandidates(
      makePage("p1", [{ ...STRIP, id: "locked-art", locked: true }, STRIP, { ...STRIP, id: "other" }]),
      false,
    );
    expect(resolveStudioDialogueOcrSourceId(candidates, null, null)).toBe("strip");
    expect(resolveStudioDialogueOcrSourceId(candidates, "other", null)).toBe("other");
    expect(resolveStudioDialogueOcrSourceId(candidates, "other", { elementId: "locked-art", canvasSelectionId: "other" })).toBe("locked-art");
    // 고른 뒤 캔버스 선택이 바뀌면 캔버스 선택을 따른다.
    expect(resolveStudioDialogueOcrSourceId(candidates, "strip", { elementId: "locked-art", canvasSelectionId: "other" })).toBe("strip");
    expect(resolveStudioDialogueOcrSourceId([], "strip", null)).toBeNull();
  });

  it("반영 미리 보기는 넣을 수·지울 그림을 세고, 막는 이유는 진행 중 → 없음 → 잠금 → 계획 → 권리 순이다", async () => {
    const store = reviewedStore(storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES), ["strip-ocr-1"]);
    const planInput = { pages: PAGES, drafts: store.drafts ?? [], sources: store.sources, masterEditMode: false, targetLocale: "en", keepBackup: true };
    const preview = previewStudioDialogueOcrImport(planInput);
    expect(preview).toEqual({
      approvedCount: 1,
      eraseCount: 1,
      eraseSources: [{ sourceElementId: "strip", src: ORIGINAL_SRC }],
      eraseImages: [{ sourceElementId: "strip", pageId: "p1", pageIndex: 1, ordinal: 1, name: "원고", present: true }],
      otherLocales: [],
      issue: null,
    });

    const blockerOf = (overrides: Partial<Parameters<typeof resolveStudioDialogueOcrImportBlocker>[0]>) =>
      resolveStudioDialogueOcrImportBlocker({ preview, busy: false, locked: false, rightsConfirmed: false, ...overrides });
    expect(blockerOf({ busy: true })).toEqual({ reason: "busy" });
    expect(blockerOf({ locked: true })).toEqual({ reason: "locked" });
    expect(blockerOf({})).toEqual({ reason: "rights" });
    expect(blockerOf({ rightsConfirmed: true })).toBeNull();

    const nothing = previewStudioDialogueOcrImport({ ...planInput, drafts: (await scanOf()).drafts });
    expect(nothing).toMatchObject({ approvedCount: 0, eraseCount: 0, issue: { reason: "nothing" } });
    expect(resolveStudioDialogueOcrImportBlocker({ preview: nothing, busy: false, locked: true, rightsConfirmed: true })).toEqual({
      reason: "nothing",
    });

    const huge = new Map([...store.sources].map(([id, entry]) => [id, { ...entry, natural: { width: 5000, height: 4000 } }]));
    const hugeSources: StudioDialogueOcrDraftSources = huge;
    expect(previewStudioDialogueOcrImport({ ...planInput, sources: hugeSources }).issue).toMatchObject({
      reason: "error",
      sourceElementId: "strip",
      image: { sourceElementId: "strip", present: true, ordinal: 1 },
      code: "tooLargeErase",
      detail: { pixels: 20_000_000, limit: 16_777_216 },
    });
  });

  it("다른 언어로 번역된 승인 초안은 세지 않고 로케일별로 알린다(UL-7)", async () => {
    let store = storeStudioDialogueOcrScan(EMPTY_STUDIO_DIALOGUE_OCR_DRAFT_STORE, await scanOf(), PAGES);
    store = reviewedStore(store, ["strip-ocr-1", "strip-ocr-2"], "en");
    store = storeStudioDialogueOcrDraftEdit(store, (drafts) =>
      setOcrDraftReviewStatus(applyOcrTranslationResults(drafts, new Map([["strip-ocr-2", "ドン"]]), "ja"), "strip-ocr-2", "approved"),
    );
    const preview = previewStudioDialogueOcrImport({
      pages: PAGES,
      drafts: store.drafts ?? [],
      sources: store.sources,
      masterEditMode: false,
      targetLocale: "ja",
      keepBackup: true,
    });
    expect(preview).toMatchObject({ approvedCount: 1, eraseCount: 1, otherLocales: [{ locale: "en", localeLabel: "영어", count: 1 }], issue: null });
  });

  it("권리 확인은 확인한 그림(요소 id + src)만 덮는다 — 새 그림이 끼거나 src가 바뀌면 다시 확인해야 한다(DF-7)", () => {
    const own = { sourceElementId: "own", src: "data:a" };
    const third = { sourceElementId: "third", src: "data:b" };
    expect(studioDialogueOcrRightsCovered([own], [own])).toBe(true);
    expect(studioDialogueOcrRightsCovered([own, third], [own])).toBe(true);
    expect(studioDialogueOcrRightsCovered([own], [own, third])).toBe(false);
    expect(studioDialogueOcrRightsCovered([own], [{ ...own, src: "data:erased" }])).toBe(false);
    expect(studioDialogueOcrRightsCovered(null, [own])).toBe(false);
    expect(studioDialogueOcrRightsCovered([own], [])).toBe(false);
  });

  it("캔버스에 이미 들어간 초안을 찾는다", () => {
    const drafts: OcrImportDraft[] = [draftOn("strip-ocr-1"), draftOn("strip-ocr-2")];
    const pages = [makePage("p1", [STRIP, bubble("ocr:strip-ocr-1")])];
    expect([...studioDialogueOcrImportedDraftIds(pages, drafts)]).toEqual(["strip-ocr-1"]);
    expect(studioDialogueOcrImportedDraftIds(pages, null).size).toBe(0);
  });

  it("읽기 진행 상태를 단계별로 바꾼다", () => {
    const loading = studioDialogueOcrScanProgress({ ...IDLE_STUDIO_DIALOGUE_OCR_SCAN, done: 3, total: 4 }, { phase: "loading" });
    expect(loading).toMatchObject({ phase: "loading", done: 0, total: 0 });
    expect(studioDialogueOcrScanProgress(loading, { phase: "read", done: 2, total: 9 })).toMatchObject({ phase: "read", done: 2, total: 9 });
  });

  it("전체 페이지 읽을 그림 후보에 pageIndex를 함께 붙인다", () => {
    const secondStrip: ImageLayer = { ...STRIP, id: "strip-2", name: "둘째 원고" };
    const candidates = listAllPagesStudioDialogueOcrCandidates([PAGE, makePage("p2", [secondStrip])], false);
    expect(candidates.map((c) => ({ pageId: c.pageId, pageIndex: c.pageIndex, elementId: c.elementId }))).toEqual([
      { pageId: "p1", pageIndex: 0, elementId: "strip" },
      { pageId: "p2", pageIndex: 1, elementId: "strip-2" },
    ]);
  });
});

function draftOn(id: string): OcrImportDraft {
  return {
    id,
    pageId: "p1",
    pageIndex: 0,
    sourceText: id,
    translation: null,
    confidence: null,
    lowConfidence: false,
    placement: null,
    placementSource: "unplaced",
    status: null,
  };
}
