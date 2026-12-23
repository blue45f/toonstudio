import { describe, expect, it } from "vitest";

import { buildStudioComicOcrPageInput } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import type { StudioComicOcrBlock, StudioComicOcrColors } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { PanelImportRights } from "../panel-detect/panel-import-rights";
import type { El } from "../studio-element-model";
import { hasContiguousLayerGroups } from "../layer/layers";
import type { PageState } from "../project/page-state";
import {
  addStudioDialogueOcrKnownSrcs,
  createStudioDialogueOcrDraftSources,
  planStudioDialogueOcrCommit,
  planStudioDialogueOcrErase,
  replaceStudioDialogueOcrSourceEntries,
  studioDialogueOcrBackupId,
  type StudioDialogueOcrCommitInput,
  type StudioDialogueOcrDraftSources,
  type StudioDialogueOcrErasedSources,
  type StudioDialogueOcrPlanInput,
} from "./studio-dialogue-ocr-commit-plan";
import {
  applyOcrTranslationResults,
  buildOcrImportDrafts,
  ocrBlocksFromPlainText,
  setOcrDraftReviewStatus,
  type OcrImportDraft,
} from "./studio-dialogue-ocr-import";
import { switchDialogueLocale } from "./studio-dialogue-locales";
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
const RIGHTS: PanelImportRights = {
  schema: "toonstudio.panel-import-rights",
  version: 1,
  statement: "owned-or-licensed",
  attestedAt: "2026-11-29T00:00:00.000Z",
  note: "",
  source: { fileName: "strip.png", mimeType: "image/png", sizeBytes: 1024, width: 800, height: 1600, sha256: "a".repeat(64) },
  tool: { name: "panel-detect-reflow", version: 1 },
};

const BACKDROP: ImageLayer = {
  id: "backdrop",
  type: "image",
  src: "data:image/png;base64,QkFDSw==",
  x: 0,
  y: 0,
  width: 720,
  height: 1200,
  rotation: 0,
  groupId: "art",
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
  groupId: "art",
  name: "원고",
  sourceRights: RIGHTS,
  aiProvenance: { action: "generated", provider: "테스트 공급자" },
};
const EXISTING_BUBBLE: El = {
  id: "existing",
  type: "bubble",
  variant: "speech",
  text: "기존 대사",
  x: 10,
  y: 10,
  width: 100,
  height: 60,
  fill: "#ffffff",
  textFill: "#000000",
  rotation: 0,
};

function ocrBlock(
  overrides: Partial<StudioComicOcrBlock> & Pick<StudioComicOcrBlock, "id" | "order" | "kind" | "textBox" | "text">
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

/** 말풍선 안 글자(페이지 글자 상자 (220, 350) 160×40, 말풍선 (180, 320) 240×160). */
const BLOCK_BALLOON = ocrBlock({
  id: "b1",
  order: 0,
  kind: "bubble-text",
  text: "어디 가?",
  textBox: { x1: 240, y1: 300, x2: 560, y2: 380 },
  container: { x1: 160, y1: 240, x2: 640, y2: 560 },
});
/** 말풍선 밖 글자(페이지 (120, 700) 100×30). */
const BLOCK_FREE = ocrBlock({
  id: "b2",
  order: 1,
  kind: "free-text",
  text: "쾅",
  lineHeight: 30,
  textBox: { x1: 40, y1: 1000, x2: 240, y2: 1060 },
});
/** 번역은 있지만 검수 전이라 막히는 글자. */
const BLOCK_PENDING = ocrBlock({
  id: "b3",
  order: 2,
  kind: "bubble-text",
  text: "나중에",
  textBox: { x1: 200, y1: 1300, x2: 500, y2: 1360 },
  container: { x1: 150, y1: 1250, x2: 550, y2: 1450 },
});
const BLOCKS = [BLOCK_BALLOON, BLOCK_FREE, BLOCK_PENDING];

const NAMES = { backup: "OCR 전 원본", line: (ordinal: number) => `OCR 대사 ${ordinal}` };

function page(elements: El[], extra: Partial<PageState> = {}): PageState {
  return {
    id: "p1",
    elements,
    bg: "#ffffff",
    bgGrad: null,
    canvasH: 1200,
    groups: [{ id: "art", name: "그림" }],
    ...extra,
  };
}

function basePages(strip: ImageLayer = STRIP, extra: Partial<PageState> = {}): PageState[] {
  return [page([BACKDROP, strip, EXISTING_BUBBLE], extra)];
}

/** 붙여넣기 초안 1개 + 기기 초안 3개(둘은 승인, 하나는 미검수). */
function reviewedDrafts(): readonly OcrImportDraft[] {
  const deviceInput = buildStudioComicOcrPageInput({ pageId: "p1", element: STRIP, natural: NATURAL, blocks: BLOCKS });
  let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
    { pageId: "p1", panel: { x: 0, y: 0, w: 720, h: 1200 }, blocks: ocrBlocksFromPlainText("붙여넣은 대사") },
    deviceInput,
  ]).drafts;
  drafts = applyOcrTranslationResults(
    drafts,
    new Map([
      ["p1:ocr:0", "Pasted line"],
      ["strip-ocr-1", "Where are you going?"],
      ["strip-ocr-2", "BANG"],
      ["strip-ocr-3", "Later"],
    ])
  );
  for (const id of ["p1:ocr:0", "strip-ocr-1", "strip-ocr-2"]) drafts = setOcrDraftReviewStatus(drafts, id, "approved");
  return drafts;
}

function sourcesFor(knownSrcs: ReadonlySet<string> = new Set([ORIGINAL_SRC]), natural = NATURAL): StudioDialogueOcrDraftSources {
  return createStudioDialogueOcrDraftSources({
    sourceElementId: "strip",
    pageId: "p1",
    knownSrcs,
    result: { ...natural, blocks: BLOCKS },
  });
}

function planInput(overrides: Partial<StudioDialogueOcrPlanInput> = {}): StudioDialogueOcrPlanInput {
  return {
    pages: basePages(),
    drafts: reviewedDrafts(),
    sources: sourcesFor(),
    targetLocale: "en",
    keepBackup: true,
    masterEditMode: false,
    ...overrides,
  };
}

const ERASED: StudioDialogueOcrErasedSources = new Map([
  // 순서는 상관없다.
  ["strip", { fromSrc: ORIGINAL_SRC, src: ERASED_SRC, draftIds: ["strip-ocr-2", "strip-ocr-1"] }],
]);

function commitInput(overrides: Partial<StudioDialogueOcrCommitInput> = {}): StudioDialogueOcrCommitInput {
  return { ...planInput(), erased: ERASED, names: NAMES, ...overrides };
}

function elementsOf(pages: readonly PageState[]): El[] {
  return pages[0]?.elements ?? [];
}

describe("planStudioDialogueOcrErase", () => {
  it("이번에 실제로 들어갈 기기 초안의 글자만 지우도록 그림별 작업을 만든다(막힌 초안은 지우지 않는다)", () => {
    const plan = planStudioDialogueOcrErase(planInput());
    expect(plan).toEqual({
      ok: true,
      jobs: [
        {
          sourceElementId: "strip",
          pageId: "p1",
          src: ORIGINAL_SRC,
          natural: NATURAL,
          draftIds: ["strip-ocr-1", "strip-ocr-2"],
          blocks: [BLOCK_BALLOON, BLOCK_FREE],
        },
      ],
      imported: 3,
      deviceImported: 2,
      blocked: [{ draftId: "strip-ocr-3", reason: "unreviewed" }],
    });
  });

  it("붙여넣기 초안만 있으면 지울 작업이 없다", () => {
    const plan = planStudioDialogueOcrErase(planInput({ sources: new Map() }));
    expect(plan).toMatchObject({ ok: true, jobs: [], imported: 3, deviceImported: 0 });
  });
});

describe("planStudioDialogueOcrCommit — 한 번에 반영", () => {
  it("src 교체·바로 아래 숨김 원본·페이지 끝 새 요소·원문/번역 기록·승인 상태가 한 계획에 모두 들어간다", () => {
    const input = commitInput();
    const before = structuredClone(input.pages);
    const plan = planStudioDialogueOcrCommit(input);
    if (!plan.ok) throw new Error(`거절됨: ${plan.refusal.reason}`);
    expect(plan).toMatchObject({ imported: 3, deviceImported: 2, blocked: [{ draftId: "strip-ocr-3", reason: "unreviewed" }] });
    expect(plan.replacedSources).toEqual([{ sourceElementId: "strip", pageId: "p1", src: ERASED_SRC }]);

    const elements = elementsOf(plan.pages);
    expect(elements.map((el) => el.id)).toEqual([
      "backdrop",
      studioDialogueOcrBackupId("strip"),
      "strip",
      "existing",
      "ocr:p1:ocr:0",
      "ocr:strip-ocr-1",
      "ocr:strip-ocr-2",
    ]);
    // 원본 요소는 id와 다른 필드(권리 기록·AI 출처 포함)를 그대로 두고 src만 바뀐다.
    expect(elements[2]).toEqual({ ...STRIP, src: ERASED_SRC });
    // 백업은 같은 그룹 안 바로 아래(z-order 뒤쪽)에 숨김·잠금으로 들어간다.
    expect(elements[1]).toEqual({
      ...STRIP,
      id: "strip-ocr-original",
      name: "OCR 전 원본",
      hidden: true,
      locked: true,
    });
    expect(hasContiguousLayerGroups(elements)).toBe(true);

    // 붙여넣기 초안은 예전처럼 번역문이 보이는 speech 말풍선이다.
    expect(elements[4]).toMatchObject({ variant: "speech", text: "Pasted line", fill: "#ffffff", name: "OCR 대사 1" });
    // 기기 초안은 반영 시점 그림 위치로 계산한 투명 상자형 말풍선이고 text는 한국어 원문이다.
    expect(elements[5]).toMatchObject({
      type: "bubble",
      variant: "box",
      text: "어디 가?",
      fill: "transparent",
      tail: "none",
      textFill: "#111a22",
      autoShrinkText: true,
      name: "OCR 대사 2",
      x: 203,
      y: 338.8,
      width: 194,
      height: 125.4,
    });
    expect(elements[6]).toMatchObject({ variant: "box", text: "쾅", x: 108, y: 692, width: 124, height: 48 });

    const nextPage = plan.pages[0];
    expect(nextPage?.dialogueI18n).toEqual({
      "ocr:strip-ocr-1": { [SOURCE_LOCALE]: "어디 가?", en: "Where are you going?" },
      "ocr:strip-ocr-2": { [SOURCE_LOCALE]: "쾅", en: "BANG" },
    });
    expect(nextPage?.dialogueReview).toEqual({
      "ocr:strip-ocr-1": { en: "approved" },
      "ocr:strip-ocr-2": { en: "approved" },
    });

    // 호출부의 로케일 전환이 번역문을 보여 주고, 붙여넣기 요소는 그대로다.
    const switched = elementsOf(switchDialogueLocale(plan.pages, "en"));
    expect(switched.slice(4).map((el) => ("text" in el ? el.text : null))).toEqual([
      "Pasted line",
      "Where are you going?",
      "BANG",
    ]);
    // 입력은 변형하지 않는다.
    expect(input.pages).toEqual(before);
  });

  it("읽은 뒤 그림을 옮겼으면 반영 시점 위치로 다시 계산한다", () => {
    const moved = { ...STRIP, x: 300, y: 50 };
    const plan = planStudioDialogueOcrCommit(commitInput({ pages: basePages(moved) }));
    if (!plan.ok) throw new Error(`거절됨: ${plan.refusal.reason}`);
    expect(elementsOf(plan.pages).find((el) => el.id === "ocr:strip-ocr-2")).toMatchObject({ x: 308, y: 542 });
  });

  it("백업을 끄면 원본 사본을 넣지 않고, 같은 백업 id가 이미 있으면 하나 더 만들지 않는다", () => {
    const withoutBackup = planStudioDialogueOcrCommit(commitInput({ keepBackup: false }));
    if (!withoutBackup.ok) throw new Error("거절됨");
    expect(elementsOf(withoutBackup.pages).some((el) => el.id === "strip-ocr-original")).toBe(false);

    const earlierBackup: ImageLayer = { ...STRIP, id: "strip-ocr-original", hidden: true, locked: true };
    const pages = [page([BACKDROP, earlierBackup, STRIP, EXISTING_BUBBLE])];
    const again = planStudioDialogueOcrCommit(commitInput({ pages }));
    if (!again.ok) throw new Error("거절됨");
    expect(elementsOf(again.pages).filter((el) => el.id === "strip-ocr-original")).toEqual([earlierBackup]);
  });

  it("백업 사본에는 Living Ink 영수증을 옮기지 않아 페이지의 정본 Living Ink 그림이 여전히 원본 요소다", () => {
    const inked: ImageLayer = { ...STRIP };
    // 영수증 본문은 이 계획이 읽지 않으므로 최소 모양만 흉내 낸다.
    Reflect.set(inked, "livingInkReceipt", { kind: "studio-living-ink/document-receipt", pageId: "p1" });
    const plan = planStudioDialogueOcrCommit(commitInput({ pages: basePages(inked) }));
    if (!plan.ok) throw new Error("거절됨");
    const elements = elementsOf(plan.pages);
    expect(elements[1]?.id).toBe("strip-ocr-original");
    expect(elements[1]).not.toHaveProperty("livingInkReceipt");
    expect(elements[2]).toHaveProperty("livingInkReceipt");
    const canonical = elements.find((el) => el.type === "image" && el.livingInkReceipt?.pageId === "p1");
    expect(canonical?.id).toBe("strip");
  });

  it("OCR 백업의 새 ID에는 채색 관계를 떼고 같은 ID의 지운 원본에는 유지한다", () => {
    const pair = { kind: "studio-auto-color-layer-pair" as const, version: 1 as const,
      sourceLayerId: "source", baseLayerId: STRIP.id, lineartLayerId: "line", role: "color" as const };
    const original = { ...STRIP, autoColorLayerPair: pair };
    const plan = planStudioDialogueOcrCommit(commitInput({ pages: basePages(original) }));
    if (!plan.ok) throw new Error("거절됨");
    const elements = elementsOf(plan.pages);
    expect(elements.find(element => element.id === studioDialogueOcrBackupId(STRIP.id))).not.toHaveProperty("autoColorLayerPair");
    expect(elements.find(element => element.id === STRIP.id)).toHaveProperty("autoColorLayerPair", pair);
    expect(original.autoColorLayerPair).toEqual(pair);
  });

  it("두 번째 반영은 우리가 만든 src(알려진 src)에서 이어 지우고, 이미 넣은 초안은 다시 지우지 않는다", () => {
    const first = planStudioDialogueOcrCommit(commitInput());
    if (!first.ok) throw new Error("거절됨");
    const drafts = setOcrDraftReviewStatus(reviewedDrafts(), "strip-ocr-3", "approved");
    // 훅은 커밋이 성공하면 바뀐 src를 알려진 src에 더한다.
    const sources = addStudioDialogueOcrKnownSrcs(sourcesFor(), first.replacedSources);
    const second: StudioDialogueOcrPlanInput = { ...planInput(), pages: first.pages, drafts, sources };
    const erasePlan = planStudioDialogueOcrErase(second);
    expect(erasePlan).toMatchObject({
      ok: true,
      jobs: [{ src: ERASED_SRC, draftIds: ["strip-ocr-3"], blocks: [BLOCK_PENDING] }],
      imported: 1,
    });
    const plan = planStudioDialogueOcrCommit({
      ...second,
      erased: new Map([["strip", { fromSrc: ERASED_SRC, src: "data:image/png;base64,QUdBSU4=", draftIds: ["strip-ocr-3"] }]]),
      names: NAMES,
    });
    if (!plan.ok) throw new Error(`거절됨: ${plan.refusal.reason}`);
    const elements = elementsOf(plan.pages);
    expect(elements.filter((el) => el.id === "strip-ocr-original")).toHaveLength(1);
    expect(elements.find((el) => el.id === "strip")).toMatchObject({ src: "data:image/png;base64,QUdBSU4=" });
    expect(plan.blocked.map((entry) => entry.reason)).toEqual(["duplicate-id", "duplicate-id", "duplicate-id"]);
    expect(plan.pages[0]?.dialogueI18n?.["ocr:strip-ocr-3"]).toEqual({ [SOURCE_LOCALE]: "나중에", en: "Later" });
    expect(plan.pages[0]?.dialogueI18n?.["ocr:strip-ocr-1"]).toEqual({
      [SOURCE_LOCALE]: "어디 가?",
      en: "Where are you going?",
    });
  });

  it("지워진 예전 요소가 남긴 번역·검수 기록은 걷어 내고 새 기록으로 시작한다", () => {
    const pages = basePages(STRIP, {
      dialogueI18n: {
        "ocr:strip-ocr-1": { [SOURCE_LOCALE]: "옛 원문", ja: "古い訳" },
        existing: { [SOURCE_LOCALE]: "기존 대사", en: "Existing line" },
      },
      dialogueReview: { "ocr:strip-ocr-1": { ja: "needs-edit" }, existing: { en: "approved" } },
    });
    const plan = planStudioDialogueOcrCommit(commitInput({ pages }));
    if (!plan.ok) throw new Error("거절됨");
    expect(plan.pages[0]?.dialogueI18n).toMatchObject({
      "ocr:strip-ocr-1": { [SOURCE_LOCALE]: "어디 가?", en: "Where are you going?" },
      existing: { [SOURCE_LOCALE]: "기존 대사", en: "Existing line" },
    });
    expect(plan.pages[0]?.dialogueI18n?.["ocr:strip-ocr-1"]).not.toHaveProperty("ja");
    expect(plan.pages[0]?.dialogueReview).toEqual({
      existing: { en: "approved" },
      "ocr:strip-ocr-1": { en: "approved" },
      "ocr:strip-ocr-2": { en: "approved" },
    });
  });

  it("붙여넣기 초안만 있으면 그림을 건드리지 않고 번역 기록도 쓰지 않는다", () => {
    const plan = planStudioDialogueOcrCommit(commitInput({ sources: new Map(), erased: new Map(), targetLocale: "" }));
    if (!plan.ok) throw new Error("거절됨");
    const elements = elementsOf(plan.pages);
    expect(elements[1]).toBe(STRIP);
    expect(plan).toMatchObject({ imported: 3, deviceImported: 0, replacedSources: [] });
    expect(plan.pages[0]).not.toHaveProperty("dialogueI18n");
    expect(elements.slice(3).every((el) => el.type === "bubble" && el.variant === "speech")).toBe(true);
  });

  it("들어갈 초안이 없으면 입력 pages를 그대로 돌려준다", () => {
    const input = commitInput({ drafts: reviewedDrafts().map((draft) => ({ ...draft, status: null })) });
    const plan = planStudioDialogueOcrCommit(input);
    expect(plan).toMatchObject({ ok: true, imported: 0, deviceImported: 0 });
    expect(plan.ok && plan.pages).toBe(input.pages);
  });
});

describe("출처 표 다루기", () => {
  it("읽기 결과로 초안 id → 출처 표를 만들고(코어 초안 id와 같은 규칙), 다시 읽으면 그 그림 항목만 바꾼다", () => {
    const known = new Set([ORIGINAL_SRC]);
    const sources = sourcesFor(known);
    expect([...sources.keys()]).toEqual(["strip-ocr-1", "strip-ocr-2", "strip-ocr-3"]);
    expect(sources.get("strip-ocr-2")).toEqual({
      sourceElementId: "strip",
      pageId: "p1",
      knownSrcs: known,
      natural: NATURAL,
      block: BLOCK_FREE,
    });
    expect(reviewedDrafts().filter((draft) => sources.has(draft.id)).map((draft) => draft.id)).toEqual([
      "strip-ocr-1",
      "strip-ocr-2",
      "strip-ocr-3",
    ]);

    const other = createStudioDialogueOcrDraftSources({
      sourceElementId: "cover",
      pageId: "p2",
      knownSrcs: new Set(["data:image/png;base64,Q09WRVI="]),
      result: { ...NATURAL, blocks: [BLOCK_FREE] },
    });
    const both = replaceStudioDialogueOcrSourceEntries(sources, "cover", other);
    const reread = createStudioDialogueOcrDraftSources({
      sourceElementId: "strip",
      pageId: "p1",
      knownSrcs: known,
      result: { ...NATURAL, blocks: [BLOCK_BALLOON] },
    });
    const replaced = replaceStudioDialogueOcrSourceEntries(both, "strip", reread);
    expect([...replaced.keys()].sort()).toEqual(["cover-ocr-1", "strip-ocr-1"]);
    expect(replaced.get("strip-ocr-1")?.block).toBe(BLOCK_BALLOON);
  });

  it("커밋 뒤 바뀐 src를 그 그림 항목의 알려진 src에 더하고, 더할 것이 없으면 같은 표를 돌려준다", () => {
    const sources = sourcesFor();
    const next = addStudioDialogueOcrKnownSrcs(sources, [{ sourceElementId: "strip", pageId: "p1", src: ERASED_SRC }]);
    for (const entry of next.values()) expect([...entry.knownSrcs]).toEqual([ORIGINAL_SRC, ERASED_SRC]);
    expect([...(sources.get("strip-ocr-1")?.knownSrcs ?? [])]).toEqual([ORIGINAL_SRC]);
    expect(addStudioDialogueOcrKnownSrcs(next, [{ sourceElementId: "strip", pageId: "p1", src: ERASED_SRC }])).toBe(next);
    expect(addStudioDialogueOcrKnownSrcs(sources, [])).toBe(sources);
    expect(addStudioDialogueOcrKnownSrcs(sources, [{ sourceElementId: "cover", pageId: "p2", src: ERASED_SRC }])).toBe(sources);
  });
});

describe("planStudioDialogueOcrCommit — 거절은 원자적이다", () => {
  it("읽은 뒤 그림이 바뀌었거나 사라졌으면 stale로 거절하고 pages를 돌려주지 않는다", () => {
    const changed = { ...STRIP, src: "data:image/png;base64,T1RIRVI=" };
    const refusedErase = planStudioDialogueOcrErase(planInput({ pages: basePages(changed) }));
    expect(refusedErase).toEqual({
      ok: false,
      refusal: { reason: "stale", sourceElementId: "strip" },
      blocked: [{ draftId: "strip-ocr-3", reason: "unreviewed" }],
    });
    const refused = planStudioDialogueOcrCommit(commitInput({ pages: basePages(changed) }));
    expect(refused).toMatchObject({ ok: false, refusal: { reason: "stale" } });
    expect(refused).not.toHaveProperty("pages");

    const removed = planStudioDialogueOcrCommit(commitInput({ pages: [page([BACKDROP, EXISTING_BUBBLE])] }));
    expect(removed).toMatchObject({ ok: false, refusal: { reason: "stale", sourceElementId: "strip" } });
  });

  it("출처 표가 초안과 어긋나면(다른 페이지·다른 자연 크기) stale로 거절한다", () => {
    const sources = new Map(sourcesFor());
    const entry = sources.get("strip-ocr-2");
    if (!entry) throw new Error("출처가 없습니다");
    sources.set("strip-ocr-2", { ...entry, natural: { width: 400, height: 800 } });
    expect(planStudioDialogueOcrErase(planInput({ sources }))).toMatchObject({ ok: false, refusal: { reason: "stale" } });
    sources.set("strip-ocr-2", { ...entry, pageId: "p9" });
    expect(planStudioDialogueOcrErase(planInput({ sources }))).toMatchObject({ ok: false, refusal: { reason: "stale" } });
  });

  it("지운 결과가 없거나 지금 계획과 다르면 replan으로 거절한다", () => {
    const cases: StudioDialogueOcrErasedSources[] = [
      new Map(),
      new Map([["strip", { fromSrc: "data:image/png;base64,T1RIRVI=", src: ERASED_SRC, draftIds: ["strip-ocr-1", "strip-ocr-2"] }]]),
      new Map([["strip", { fromSrc: ORIGINAL_SRC, src: ERASED_SRC, draftIds: ["strip-ocr-1"] }]]),
      new Map([
        ["strip", { fromSrc: ORIGINAL_SRC, src: ERASED_SRC, draftIds: ["strip-ocr-1", "strip-ocr-2", "strip-ocr-3"] }],
      ]),
      new Map([["strip", { fromSrc: ORIGINAL_SRC, src: " ", draftIds: ["strip-ocr-1", "strip-ocr-2"] }]]),
    ];
    for (const erased of cases) {
      expect(planStudioDialogueOcrCommit(commitInput({ erased }))).toEqual({
        ok: false,
        refusal: { reason: "replan", sourceElementId: "strip" },
        blocked: [{ draftId: "strip-ocr-3", reason: "unreviewed" }],
      });
    }
  });

  it("지금 지울 수 없는 그림이면 사유 코드와 함께 거절한다(마스터 편집·잠금·클리핑+백업·크기)", () => {
    expect(planStudioDialogueOcrErase(planInput({ masterEditMode: true }))).toMatchObject({
      ok: false,
      refusal: { reason: "source", sourceElementId: "strip", code: "masterEdit" },
    });
    expect(planStudioDialogueOcrCommit(commitInput({ pages: basePages({ ...STRIP, locked: true }) }))).toMatchObject({
      ok: false,
      refusal: { reason: "source", code: "locked" },
    });
    const clipped = { ...STRIP, clipBelow: true };
    expect(planStudioDialogueOcrCommit(commitInput({ pages: basePages(clipped) }))).toMatchObject({
      ok: false,
      refusal: { reason: "source", code: "clipped" },
    });
    const clippedWithoutBackup = planStudioDialogueOcrCommit(commitInput({ pages: basePages(clipped), keepBackup: false }));
    expect(clippedWithoutBackup.ok).toBe(true);
    const huge = { width: 5000, height: 4000 };
    expect(
      planStudioDialogueOcrErase(planInput({ sources: sourcesFor(new Set([ORIGINAL_SRC]), huge) }))
    ).toMatchObject({ ok: false, refusal: { reason: "source", code: "tooLargeErase" } });
  });

  it("기기 초안이 들어가는데 대상 로케일이 번역 로케일이 아니면 거절한다", () => {
    for (const targetLocale of ["", " ", SOURCE_LOCALE]) {
      expect(planStudioDialogueOcrCommit(commitInput({ targetLocale }))).toMatchObject({
        ok: false,
        refusal: { reason: "locale", locale: targetLocale },
      });
    }
  });

  it("팀 에셋·연결된 3D 원본으로 바뀐 그림은 지우기 계획에서 그 사유로 거절한다", () => {
    for (const [src, code] of [
      ["work-asset://image/strip", "teamAsset"],
      ["studio-opfs-cas:sha256-abc", "linked3d"],
      ["bg3d-lt-artifact:pass-1", "linked3d"],
    ] as const) {
      expect(planStudioDialogueOcrErase(planInput({ pages: basePages({ ...STRIP, src }) }))).toMatchObject({
        ok: false,
        refusal: { reason: "source", sourceElementId: "strip", code },
      });
    }
  });

  it("커밋이 검수 잠금 페이지를 바꾸면 지우기 전에 reviewLocked로 거절한다(반영할 페이지·로케일이 바뀌는 다른 페이지)", () => {
    const locked = { review: { status: "approved" as const, locked: true } };
    expect(planStudioDialogueOcrErase(planInput({ pages: basePages(STRIP, locked) }))).toMatchObject({
      ok: false,
      refusal: { reason: "reviewLocked", pageId: "p1", cause: "import" },
    });
    // 붙여넣기만 넣어도 그 페이지가 바뀐다.
    expect(planStudioDialogueOcrErase(planInput({ pages: basePages(STRIP, locked), sources: new Map() }))).toMatchObject({
      ok: false,
      refusal: { reason: "reviewLocked", cause: "import" },
    });
    const other: PageState = {
      ...page([{ ...EXISTING_BUBBLE, id: "old-bubble", text: "안녕" }], locked),
      id: "p0",
      dialogueI18n: { "old-bubble": { [SOURCE_LOCALE]: "안녕", en: "Hi" } },
    };
    const pages = [other, ...basePages()];
    expect(planStudioDialogueOcrErase(planInput({ pages }))).toMatchObject({
      ok: false,
      refusal: { reason: "reviewLocked", pageId: "p0", cause: "locale" },
    });
    expect(planStudioDialogueOcrCommit(commitInput({ pages }))).toMatchObject({
      ok: false,
      refusal: { reason: "reviewLocked", pageId: "p0", cause: "locale" },
    });
    // 붙여넣기만 넣으면 로케일을 바꾸지 않으므로 다른 잠긴 페이지는 상관없다.
    expect(planStudioDialogueOcrErase(planInput({ pages, sources: new Map() })).ok).toBe(true);
    // 잠긴 페이지가 이미 대상 로케일을 보이고 있으면 바뀌지 않는다.
    const shown = [switchDialogueLocale([other], "en")[0] ?? other, ...basePages()];
    expect(planStudioDialogueOcrErase(planInput({ pages: shown })).ok).toBe(true);
  });

  it("대상 로케일과 다른 언어로 번역된 초안은 지우지도 넣지도 않는다", () => {
    const drafts = applyOcrTranslationResults(reviewedDrafts(), new Map([["strip-ocr-2", "ドン"]]), "ja");
    const relabeled = setOcrDraftReviewStatus(
      applyOcrTranslationResults(drafts, new Map([["strip-ocr-1", "Where are you going?"]]), "en"),
      "strip-ocr-1",
      "approved",
    );
    const approved = setOcrDraftReviewStatus(relabeled, "strip-ocr-2", "approved");
    const plan = planStudioDialogueOcrErase(planInput({ drafts: approved, targetLocale: "en" }));
    expect(plan).toMatchObject({ ok: true, imported: 2, deviceImported: 1 });
    if (!plan.ok) throw new Error("거절됨");
    expect(plan.jobs[0]?.draftIds).toEqual(["strip-ocr-1"]);
    expect(plan.blocked).toContainEqual({ draftId: "strip-ocr-2", reason: "other-locale" });
    const erased: StudioDialogueOcrErasedSources = new Map([
      ["strip", { fromSrc: ORIGINAL_SRC, src: ERASED_SRC, draftIds: ["strip-ocr-1"] }],
    ]);
    const commit = planStudioDialogueOcrCommit(commitInput({ drafts: approved, erased }));
    if (!commit.ok) throw new Error(`거절됨: ${commit.refusal.reason}`);
    expect(elementsOf(commit.pages).map((el) => el.id)).not.toContain("ocr:strip-ocr-2");
    expect(commit.pages[0]?.dialogueI18n?.["ocr:strip-ocr-1"]).toEqual({ [SOURCE_LOCALE]: "어디 가?", en: "Where are you going?" });
  });
});
