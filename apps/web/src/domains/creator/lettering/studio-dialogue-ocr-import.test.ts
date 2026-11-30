import { describe, expect, it } from "vitest";

import { buildStudioComicOcrPageInput } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import type { DialogueElementLike, DialoguePageLike } from "./studio-dialogue-batch";
import {
  applyOcrTranslationResults,
  buildOcrImportDrafts,
  buildOcrImportElements,
  groupOcrDrafts,
  normalizeOcrText,
  ocrBlocksFromPlainText,
  ocrDraftsNeedingTranslation,
  ocrElementIdForDraft,
  planOcrImportElements,
  setOcrDraftReviewStatus,
  setOcrDraftSourceText,
  setOcrDraftTranslation,
  summarizeOcrImport,
  type OcrImportApprovedDraft,
  type OcrImportDraft,
  type OcrPageInput,
  type OcrTextBlock,
} from "./studio-dialogue-ocr-import";

const PANEL = { x: 0, y: 0, w: 720, h: 1200 };

describe("normalizeOcrText", () => {
  it("줄마다 공백을 접고 빈 줄을 버린다", () => {
    expect(normalizeOcrText("  안녕   하세요 \r\n\r\n 다음  줄 ")).toBe("안녕 하세요\n다음 줄");
    expect(normalizeOcrText("   \n  ")).toBe("");
  });
});

describe("buildOcrImportDrafts", () => {
  it("박스 있는 블록을 읽기 순서(행 밴드→x)로 정렬하고 박스를 배치로 쓴다", () => {
    const { drafts, skippedEmpty } = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [
          { text: "두 번째 줄", box: { x: 100, y: 200, width: 200, height: 60 } },
          { text: "첫 줄 오른쪽", box: { x: 300, y: 30, width: 200, height: 60 } },
          { text: "첫 줄 왼쪽", box: { x: 40, y: 10, width: 200, height: 60 } },
          { text: "   " },
        ],
      },
    ]);
    expect(skippedEmpty).toBe(1);
    expect(drafts.map((d) => d.sourceText)).toEqual(["첫 줄 왼쪽", "첫 줄 오른쪽", "두 번째 줄"]);
    expect(drafts[0]).toMatchObject({
      pageId: "p1",
      pageIndex: 0,
      translation: null,
      status: null,
      placementSource: "ocr-box",
      placement: { x: 40, y: 10, width: 200, height: 60, source: "ocr-box" },
    });
    expect(drafts[0].id).toBe("p1:ocr:0");
  });

  it("패널 밖으로 나간 박스는 패널 안으로 클램프한다", () => {
    const { drafts } = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [{ text: "벗어난 대사", box: { x: 700, y: 1190, width: 200, height: 80 } }],
      },
    ]);
    expect(drafts[0].placement).toMatchObject({ x: 520, y: 1120, width: 200, height: 80 });
  });

  it("신뢰도는 0~1로 정규화하고 없으면 null, 임계 미만이면 lowConfidence다", () => {
    const { drafts } = buildOcrImportDrafts([
      {
        pageId: "p1",
        blocks: [
          { text: "확실", confidence: 0.95 },
          { text: "애매", confidence: 0.4 },
          { text: "모름" },
          { text: "이상한 값", confidence: Number.NaN },
        ],
      },
    ]);
    expect(drafts.map((d) => d.confidence)).toEqual([0.95, 0.4, null, null]);
    expect(drafts.map((d) => d.lowConfidence)).toEqual([false, true, false, false]);
  });

  it("패널이 있으면 박스 없는 블록은 자동 배치되고, 없으면 쌓기 배치로 출처가 남는다", () => {
    const withPanel = buildOcrImportDrafts([
      { pageId: "p1", panel: PANEL, blocks: [{ text: "박스 없는 대사" }] },
    ]);
    expect(withPanel.drafts[0].placementSource).toBe("auto-layout");
    expect(withPanel.drafts[0].placement).not.toBeNull();

    const withoutPanel = buildOcrImportDrafts([
      { pageId: "p1", blocks: [{ text: "첫째" }, { text: "둘째" }] },
    ]);
    expect(withoutPanel.drafts.map((d) => d.placementSource)).toEqual(["stacked", "stacked"]);
    const first = withoutPanel.drafts[0].placement;
    const second = withoutPanel.drafts[1].placement;
    expect(first?.x).toBe(24);
    expect(second?.y).toBeGreaterThan(first?.y ?? 0);
  });

  it("공급자 id가 있으면 초안 id로 그대로 쓴다", () => {
    const { drafts } = buildOcrImportDrafts([
      { pageId: "p1", blocks: [{ id: "seg-7", text: "식별자 있는 블록" }] },
    ]);
    expect(drafts[0].id).toBe("seg-7");
  });
});

describe("ocrBlocksFromPlainText", () => {
  it("빈 줄로 나뉜 덩어리를 블록으로 만든다", () => {
    expect(ocrBlocksFromPlainText("첫 대사\n이어지는 줄\n\n둘째 대사\n\n\n")).toEqual([
      { text: "첫 대사\n이어지는 줄" },
      { text: "둘째 대사" },
    ]);
  });
});

describe("번역 연결", () => {
  const build = () =>
    buildOcrImportDrafts([
      { pageId: "p1", blocks: [{ text: "안녕하세요" }, { text: "감사합니다" }] },
    ]).drafts;

  it("미번역 초안만 번역 입력 형태로 내보낸다", () => {
    const drafts = build();
    expect(ocrDraftsNeedingTranslation(drafts)).toEqual([
      { id: drafts[0].id, text: "안녕하세요" },
      { id: drafts[1].id, text: "감사합니다" },
    ]);
    const filled = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "Hello"]]));
    expect(ocrDraftsNeedingTranslation(filled)).toEqual([
      { id: drafts[1].id, text: "감사합니다" },
    ]);
  });

  it("요청하지 않은 id와 공백 결과는 무시하고, 바뀐 게 없으면 같은 배열을 돌려준다", () => {
    const drafts = build();
    expect(applyOcrTranslationResults(drafts, new Map([["없는 id", "x"]]))).toBe(drafts);
    expect(applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "   "]]))).toBe(drafts);
    const filled = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "Hello"]]));
    expect(filled).not.toBe(drafts);
    expect(filled[0].translation).toBe("Hello");
    expect(filled[1]).toBe(drafts[1]); // 안 바뀐 초안은 참조 유지.
  });

  it("번역문을 고치면 검수 상태가 미검수로 돌아간다", () => {
    let drafts: readonly OcrImportDraft[] = build();
    drafts = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "Hello"]]));
    drafts = setOcrDraftReviewStatus(drafts, drafts[0].id, "approved");
    expect(drafts[0].status).toBe("approved");
    drafts = setOcrDraftTranslation(drafts, drafts[0].id, "Hi there");
    expect(drafts[0].translation).toBe("Hi there");
    expect(drafts[0].status).toBeNull();
  });
});

describe("번역 로케일(translationLocale)", () => {
  const build = () =>
    buildOcrImportDrafts([{ pageId: "p1", blocks: [{ text: "안녕하세요" }, { text: "감사합니다" }] }]).drafts;

  it("로케일과 함께 채우면 그 언어를 기억하고, 같은 글이라도 언어가 바뀌면 검수 상태가 사라진다", () => {
    const drafts = build();
    let next = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "Hello"]]), "en");
    expect(next[0]).toMatchObject({ translation: "Hello", translationLocale: "en" });
    next = setOcrDraftReviewStatus(next, next[0].id, "approved");
    expect(applyOcrTranslationResults(next, new Map([[next[0].id, "Hello"]]), "en")).toBe(next);
    const relabeled = applyOcrTranslationResults(next, new Map([[next[0].id, "Hello"]]), "es");
    expect(relabeled[0]).toMatchObject({ translation: "Hello", translationLocale: "es", status: null });
    // 손으로 고친 번역은 그때의 대상 로케일을 기억한다.
    expect(setOcrDraftTranslation(relabeled, relabeled[0].id, "Hola", "es")[0]).toMatchObject({ translation: "Hola", translationLocale: "es" });
  });

  it("로케일 없이 번역문을 바꾸면 언어를 모르는 것으로 두고(지어내지 않는다), 번역이 사라지면 키도 없다", () => {
    const drafts = applyOcrTranslationResults(build(), new Map([["p1:ocr:0", "Hello"]]), "en");
    expect(applyOcrTranslationResults(drafts, new Map([["p1:ocr:0", "Hello"]]))).toBe(drafts);
    const unknown = applyOcrTranslationResults(drafts, new Map([["p1:ocr:0", "Hi"]]));
    expect(unknown[0]).toMatchObject({ translation: "Hi" });
    expect(unknown[0] && "translationLocale" in unknown[0]).toBe(false);
    const sourceFixed = setOcrDraftSourceText(drafts, "p1:ocr:0", "안녕");
    expect(sourceFixed[0] && "translationLocale" in sourceFixed[0]).toBe(false);
    expect(sourceFixed[0]).toMatchObject({ sourceText: "안녕", translation: null, status: null });
  });

  it("대상 로케일을 주면 다른 언어로 번역된 승인 초안은 other-locale로 막고, 언어를 모르는 초안은 그대로 넣는다", () => {
    let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [
          { id: "en", text: "하나", box: { x: 10, y: 10, width: 100, height: 40 } },
          { id: "ja", text: "둘", box: { x: 10, y: 200, width: 100, height: 40 } },
          { id: "unknown", text: "셋", box: { x: 10, y: 400, width: 100, height: 40 } },
        ],
      },
    ]).drafts;
    drafts = applyOcrTranslationResults(drafts, new Map([["en", "One"]]), "en");
    drafts = applyOcrTranslationResults(drafts, new Map([["ja", "二"]]), "ja");
    drafts = applyOcrTranslationResults(drafts, new Map([["unknown", "Three"]]));
    for (const id of ["en", "ja", "unknown"]) drafts = setOcrDraftReviewStatus(drafts, id, "approved");
    const pages: DialoguePageLike[] = [{ id: "p1", elements: [] }];

    const plan = planOcrImportElements(pages, drafts, { targetLocale: "ja" });
    expect(plan.accepted.map((entry) => entry.draft.id)).toEqual(["ja", "unknown"]);
    expect(plan.blocked).toEqual([{ draftId: "en", reason: "other-locale" }]);
    expect(planOcrImportElements(pages, drafts).accepted).toHaveLength(3);
    const built = buildOcrImportElements(pages, drafts, { targetLocale: "en" });
    expect(built.imported).toBe(2);
    expect(built.blocked).toEqual([{ draftId: "ja", reason: "other-locale" }]);
  });
});

describe("setOcrDraftReviewStatus", () => {
  it("미번역 초안은 승인할 수 없고, 상태가 같으면 같은 배열을 돌려준다", () => {
    const drafts = buildOcrImportDrafts([{ pageId: "p1", blocks: [{ text: "대사" }] }]).drafts;
    expect(setOcrDraftReviewStatus(drafts, drafts[0].id, "approved")).toBe(drafts);
    const filled = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "Line"]]));
    const approved = setOcrDraftReviewStatus(filled, filled[0].id, "approved");
    expect(approved[0].status).toBe("approved");
    expect(setOcrDraftReviewStatus(approved, approved[0].id, "approved")).toBe(approved);
    expect(setOcrDraftReviewStatus(approved, approved[0].id, null)[0].status).toBeNull();
  });
});

describe("buildOcrImportElements", () => {
  const pages: DialoguePageLike[] = [
    { id: "p1", elements: [{ id: "existing", type: "bubble", text: "기존 대사" }] },
  ];

  function draftsAt(stage: "raw" | "translated" | "approved" | "needs-edit") {
    let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [{ text: "새 대사", box: { x: 10, y: 20, width: 180, height: 60 } }],
      },
    ]).drafts;
    if (stage === "raw") return drafts;
    drafts = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "New line"]]));
    if (stage === "translated") return drafts;
    return setOcrDraftReviewStatus(drafts, drafts[0].id, stage === "approved" ? "approved" : "needs-edit");
  }

  it("승인된 초안만 번역문 말풍선으로 페이지에 덧붙인다", () => {
    const drafts = draftsAt("approved");
    const result = buildOcrImportElements(pages, drafts);
    expect(result.imported).toBe(1);
    expect(result.blocked).toEqual([]);
    expect(result.pages).not.toBe(pages);
    expect(result.pages[0].elements).toHaveLength(2);
    expect(result.pages[0].elements[1]).toMatchObject({
      id: ocrElementIdForDraft(drafts[0].id),
      type: "bubble",
      text: "New line",
      x: 10,
      y: 20,
      width: 180,
      height: 60,
    });
    expect(pages[0].elements).toHaveLength(1); // 입력은 변형하지 않는다.
  });

  it("미번역·미검수·수정 필요는 사유와 함께 막히고 페이지는 그대로다", () => {
    expect(buildOcrImportElements(pages, draftsAt("raw")).blocked).toEqual([
      { draftId: draftsAt("raw")[0].id, reason: "untranslated" },
    ]);
    const translated = buildOcrImportElements(pages, draftsAt("translated"));
    expect(translated.blocked[0].reason).toBe("unreviewed");
    expect(translated.pages).toBe(pages);
    expect(buildOcrImportElements(pages, draftsAt("needs-edit")).blocked[0].reason).toBe(
      "needs-edit"
    );
  });

  it("이미 같은 id의 요소가 있으면 중복으로 막는다", () => {
    const drafts = draftsAt("approved");
    const once = buildOcrImportElements(pages, drafts);
    const twice = buildOcrImportElements(once.pages, drafts);
    expect(twice.imported).toBe(0);
    expect(twice.blocked[0].reason).toBe("duplicate-id");
  });
});

describe("summarizeOcrImport / groupOcrDrafts", () => {
  it("진척 숫자와 페이지 그룹을 만든다", () => {
    let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
      { pageId: "p1", blocks: [{ text: "하나", confidence: 0.3 }] },
      { pageId: "p2", blocks: [{ text: "둘" }] },
    ]).drafts;
    drafts = applyOcrTranslationResults(drafts, new Map([[drafts[0].id, "One"]]));
    drafts = setOcrDraftReviewStatus(drafts, drafts[0].id, "approved");
    expect(summarizeOcrImport(drafts)).toEqual({
      total: 2,
      translated: 1,
      untranslated: 1,
      approved: 1,
      needsEdit: 0,
      unreviewed: 0,
      lowConfidence: 1,
      unplaced: 0,
    });
    const groups = groupOcrDrafts(drafts);
    expect(groups.map((g) => g.pageId)).toEqual(["p1", "p2"]);
    expect(groups[0].pageIndex).toBe(0);
  });
});

describe("말풍선 상자(container)·종류(kind) 전달", () => {
  it("공급자가 준 말풍선 상자와 종류를 초안에 옮기고, 말풍선 상자는 box와 같은 규칙으로 패널 안에 클램프한다", () => {
    const { drafts } = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [
          {
            text: "말풍선 안 대사",
            kind: "bubble-text",
            box: { x: 100, y: 100, width: 200, height: 60 },
            container: { x: 640, y: 80, width: 200, height: 160 },
          },
          { text: "그림 위 글자", kind: "free-text", box: { x: 40, y: 600, width: 120, height: 40 } },
        ],
      },
    ]);
    expect(drafts[0]).toMatchObject({
      kind: "bubble-text",
      container: { x: 520, y: 80, width: 200, height: 160 },
    });
    expect(drafts[1]?.kind).toBe("free-text");
    expect(drafts[1]).not.toHaveProperty("container");
  });

  it("공급자가 주지 않았거나 알 수 없는 값이면 키 자체를 만들지 않는다", () => {
    // 실행 중에 들어온 알 수 없는 종류 값(타입 밖의 값)을 흉내 낸다.
    const unknownKind: OcrTextBlock = { text: "이상한 종류" };
    Reflect.set(unknownKind, "kind", "speech");
    const { drafts } = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [
          { text: "붙여넣은 대사" },
          unknownKind,
          { text: "넓이 없는 상자", container: { x: 10, y: 10, width: 0, height: 40 } },
          { text: "숫자가 아닌 상자", container: { x: Number.NaN, y: 10, width: 30, height: 40 } },
        ],
      },
    ]);
    for (const draft of drafts) {
      expect(draft).not.toHaveProperty("kind");
      expect(draft).not.toHaveProperty("container");
    }
  });

  it("기기 안 OCR 페이지 입력(geometry)이 코어 입력에 그대로 맞물려 종류·말풍선 상자가 초안에 남는다", () => {
    const input = buildStudioComicOcrPageInput({
      pageId: "p1",
      element: { id: "strip", x: 0, y: 0, width: 400, height: 800 },
      natural: { width: 800, height: 1600 },
      blocks: [
        {
          order: 0,
          kind: "bubble-text",
          text: "안녕",
          confidence: 0.9,
          textBox: { x1: 100, y1: 100, x2: 300, y2: 160 },
          container: { x1: 40, y1: 40, x2: 360, y2: 240 },
        },
      ],
    });
    const coreInput: OcrPageInput = input;
    const coreBlock: OcrTextBlock | undefined = input.blocks[0];
    expect(coreBlock?.kind).toBe("bubble-text");
    const { drafts } = buildOcrImportDrafts([coreInput]);
    expect(drafts[0]).toMatchObject({
      id: "strip-ocr-1",
      kind: "bubble-text",
      placement: { x: 50, y: 50, width: 100, height: 30, source: "ocr-box" },
      container: { x: 20, y: 20, width: 160, height: 100 },
    });
  });
});

describe("setOcrDraftSourceText", () => {
  function translatedAndApproved(): readonly OcrImportDraft[] {
    let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
      { pageId: "p1", blocks: [{ text: "안넝하세요", confidence: 0.4 }, { text: "감사합니다" }] },
    ]).drafts;
    drafts = applyOcrTranslationResults(drafts, new Map(drafts.map((draft) => [draft.id, "번역됨"])));
    return setOcrDraftReviewStatus(drafts, drafts[0]?.id ?? "", "approved");
  }

  it("원문을 고치면 그 초안의 번역과 검수 상태가 사라지고, 다른 초안은 참조가 그대로다", () => {
    const drafts = translatedAndApproved();
    const first = drafts[0];
    if (!first) throw new Error("초안이 없습니다");
    const edited = setOcrDraftSourceText(drafts, first.id, "  안녕하세요  \n\n 반가워요 ");
    expect(edited[0]).toMatchObject({
      sourceText: "안녕하세요\n반가워요",
      translation: null,
      status: null,
      confidence: 0.4,
      lowConfidence: true,
    });
    expect(edited[1]).toBe(drafts[1]);
    expect(ocrDraftsNeedingTranslation(edited)).toEqual([{ id: first.id, text: "안녕하세요\n반가워요" }]);
  });

  it("정리한 원문이 같거나 비었거나 id가 없으면 같은 배열을 돌려준다", () => {
    const drafts = translatedAndApproved();
    const id = drafts[0]?.id ?? "";
    expect(setOcrDraftSourceText(drafts, id, "  안넝하세요 ")).toBe(drafts);
    expect(setOcrDraftSourceText(drafts, id, " \n  ")).toBe(drafts);
    expect(setOcrDraftSourceText(drafts, "없는 id", "새 원문")).toBe(drafts);
  });
});

describe("planOcrImportElements", () => {
  it("들어갈 초안과 막힌 초안을 사유와 함께 나누고, 페이지가 없거나 같은 id가 겹치면 막는다", () => {
    let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [
          { id: "a", text: "하나", box: { x: 10, y: 10, width: 100, height: 40 } },
          { id: "b", text: "둘", box: { x: 10, y: 200, width: 100, height: 40 } },
          { id: "c", text: "셋", box: { x: 10, y: 400, width: 100, height: 40 } },
        ],
      },
      { pageId: "missing", blocks: [{ id: "d", text: "넷" }] },
    ]).drafts;
    drafts = applyOcrTranslationResults(drafts, new Map([["a", "One"], ["c", "Three"], ["d", "Four"]]));
    drafts = setOcrDraftReviewStatus(drafts, "a", "approved");
    drafts = setOcrDraftReviewStatus(drafts, "c", "needs-edit");
    drafts = setOcrDraftReviewStatus(drafts, "d", "approved");
    const repeated = drafts[0];
    if (!repeated) throw new Error("초안이 없습니다");
    const pages: DialoguePageLike[] = [{ id: "p1", elements: [] }];

    const plan = planOcrImportElements(pages, [...drafts, repeated]);
    expect(plan.accepted.map((entry) => [entry.draft.id, entry.elementId])).toEqual([["a", "ocr:a"]]);
    expect(plan.accepted[0]?.draft).toMatchObject({ translation: "One", status: "approved" });
    expect(plan.blocked).toEqual([
      { draftId: "b", reason: "untranslated" },
      { draftId: "c", reason: "needs-edit" },
      { draftId: "d", reason: "unplaced" },
      { draftId: "a", reason: "duplicate-id" },
    ]);
  });
});

describe("buildOcrImportElements 요소 모양", () => {
  const pages: DialoguePageLike[] = [{ id: "p1", elements: [] }];

  function approvedDrafts(): readonly OcrImportDraft[] {
    let drafts: readonly OcrImportDraft[] = buildOcrImportDrafts([
      {
        pageId: "p1",
        panel: PANEL,
        blocks: [{ id: "seg", text: "새 대사", box: { x: 10, y: 20, width: 180, height: 60 } }],
      },
    ]).drafts;
    drafts = applyOcrTranslationResults(drafts, new Map([["seg", "New line"]]));
    return setOcrDraftReviewStatus(drafts, "seg", "approved");
  }

  it("기본 요소는 완전한 BubbleEl이다(보이는 speech 말풍선, 꼬리 없음, 이름 없음)", () => {
    const result = buildOcrImportElements(pages, approvedDrafts());
    expect(result.pages[0]?.elements[0]).toEqual({
      id: "ocr:seg",
      type: "bubble",
      variant: "speech",
      text: "New line",
      x: 10,
      y: 20,
      width: 180,
      height: 60,
      fill: "#ffffff",
      textFill: "#1f1a16",
      rotation: 0,
      tail: "none",
    });
  });

  it("createElement가 있으면 승인된 초안과 요소 id로 요소를 만들고, 다른 id를 돌려줘도 요소 id로 맞춘다", () => {
    const calls: Array<[OcrImportApprovedDraft, string]> = [];
    const result = buildOcrImportElements(pages, approvedDrafts(), {
      createElement(draft, elementId): DialogueElementLike {
        calls.push([draft, elementId]);
        return { id: "다른 id", type: "bubble", text: draft.sourceText, name: "직접 만든 요소" };
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toMatchObject({ id: "seg", translation: "New line", status: "approved" });
    expect(calls[0]?.[1]).toBe("ocr:seg");
    expect(result.imported).toBe(1);
    expect(result.pages[0]?.elements).toEqual([
      { id: "ocr:seg", type: "bubble", text: "새 대사", name: "직접 만든 요소" },
    ]);
  });
});
