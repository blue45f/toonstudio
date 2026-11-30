import { describe, expect, it } from "vitest";

import { buildStudioComicOcrPageInput } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import {
  applyOcrTranslationResults,
  buildOcrImportDrafts,
  ocrDraftsNeedingTranslation,
  setOcrDraftSourceText,
  setOcrDraftTranslation,
  type OcrImportDraft,
} from "./studio-dialogue-ocr-import";
import {
  applyStudioDialogueOcrTranslations,
  createStudioDialogueOcrTranslateRequest,
  ocrDraftsToTranslationItems,
  type StudioDialogueOcrTranslationResult,
} from "./studio-dialogue-ocr-translate";
import { buildTranslationPrompt, chunkDialogueItemsForTranslation } from "./studio-dialogue-translate";

const IMAGE_SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function deviceDrafts(): readonly OcrImportDraft[] {
  const element = { id: "strip", src: IMAGE_SRC, x: 0, y: 0, width: 400, height: 800 };
  const input = buildStudioComicOcrPageInput({
    pageId: "p2",
    element,
    natural: { width: 800, height: 1600 },
    blocks: [
      {
        order: 0,
        kind: "bubble-text",
        text: "어디 가?",
        confidence: 0.92,
        textBox: { x1: 100, y1: 100, x2: 300, y2: 160 },
        container: { x1: 40, y1: 40, x2: 360, y2: 240 },
      },
      {
        order: 1,
        kind: "free-text",
        text: "쾅",
        confidence: 0.71,
        textBox: { x1: 500, y1: 900, x2: 620, y2: 1000 },
      },
    ],
  });
  return buildOcrImportDrafts([
    { pageId: "p1", blocks: [{ text: "붙여넣은 대사" }] },
    input,
  ]).drafts;
}

describe("ocrDraftsToTranslationItems", () => {
  it("미번역 초안을 번역 실행부 항목(pageId·pageIndex·말풍선·숨김/잠금 없음)으로 바꾼다", () => {
    const drafts = deviceDrafts();
    expect(ocrDraftsToTranslationItems(drafts)).toEqual([
      { id: "p1:ocr:0", pageId: "p1", pageIndex: 0, elType: "bubble", text: "붙여넣은 대사", hidden: false, locked: false },
      { id: "strip-ocr-1", pageId: "p2", pageIndex: 1, elType: "bubble", text: "어디 가?", hidden: false, locked: false },
      { id: "strip-ocr-2", pageId: "p2", pageIndex: 1, elType: "bubble", text: "쾅", hidden: false, locked: false },
    ]);
  });

  it("이미 번역된 초안은 보내지 않고(ocrDraftsNeedingTranslation과 같은 선택), 같은 id는 한 번만 보낸다", () => {
    const drafts = applyOcrTranslationResults(deviceDrafts(), new Map([["strip-ocr-1", "Where are you going?"]]));
    const items = ocrDraftsToTranslationItems(drafts);
    expect(items.map((item) => item.id)).toEqual(["p1:ocr:0", "strip-ocr-2"]);
    expect(items.map(({ id, text }) => ({ id, text }))).toEqual(ocrDraftsNeedingTranslation(drafts));
    const repeated = drafts[2];
    if (!repeated) throw new Error("초안이 없습니다");
    expect(ocrDraftsToTranslationItems([...drafts, repeated]).map((item) => item.id)).toEqual([
      "p1:ocr:0",
      "strip-ocr-2",
    ]);
    expect(ocrDraftsToTranslationItems([])).toEqual([]);
  });

  it("보내는 항목과 실제 프롬프트에는 그림(data:image)이 들어가지 않고 읽은 글자만 들어간다", () => {
    const items = ocrDraftsToTranslationItems(deviceDrafts());
    expect(JSON.stringify(items)).not.toContain("data:image");
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(["elType", "hidden", "id", "locked", "pageId", "pageIndex", "text"]);
    }
    const chunks = chunkDialogueItemsForTranslation(items);
    expect(chunks).toHaveLength(1);
    const prompt = buildTranslationPrompt(chunks[0] ?? [], "영어", "");
    expect(prompt.system + prompt.user).not.toContain("data:image");
    expect(JSON.parse(prompt.user)).toEqual([
      { id: "p1:ocr:0", text: "붙여넣은 대사" },
      { id: "strip-ocr-1", text: "어디 가?" },
      { id: "strip-ocr-2", text: "쾅" },
    ]);
  });
});

describe("createStudioDialogueOcrTranslateRequest", () => {
  it("미번역 초안 항목과 빈 입력 문구를 담고, 결과는 요청한 id만 보낸 원문과 함께 대상 로케일로 넘긴다", () => {
    const drafts = applyOcrTranslationResults(deviceDrafts(), new Map([["p1:ocr:0", "Pasted line"]]));
    const received: Array<[ReadonlyMap<string, StudioDialogueOcrTranslationResult>, string]> = [];
    const request = createStudioDialogueOcrTranslateRequest(drafts, {
      nothingMessage: "번역할 OCR 초안이 없어요.",
      onCollected(results, locale) {
        received.push([results, locale]);
      },
    });
    expect(request.nothingMessage).toBe("번역할 OCR 초안이 없어요.");
    expect(request.items).toEqual(ocrDraftsToTranslationItems(drafts));
    request.onCollected(
      new Map([
        ["strip-ocr-1", "Where are you going?"],
        ["p1:ocr:0", "덮어쓰면 안 되는 결과"],
        ["환각 id", "???"],
      ]),
      "en"
    );
    expect(received).toHaveLength(1);
    expect([...(received[0]?.[0] ?? new Map())]).toEqual([
      ["strip-ocr-1", { text: "Where are you going?", sourceText: "어디 가?", translation: null }],
    ]);
    expect(received[0]?.[1]).toBe("en");
  });

  it("보낼 초안이 없으면 항목이 비어 있다(실행부가 nothingMessage를 보여 준다)", () => {
    const drafts = applyOcrTranslationResults(
      deviceDrafts(),
      new Map([
        ["p1:ocr:0", "a"],
        ["strip-ocr-1", "b"],
        ["strip-ocr-2", "c"],
      ])
    );
    const request = createStudioDialogueOcrTranslateRequest(drafts, {
      nothingMessage: "없음",
      onCollected() {
        throw new Error("호출되면 안 됩니다");
      },
    });
    expect(request.items).toEqual([]);
  });
});

describe("applyStudioDialogueOcrTranslations — 번역하는 동안 고친 초안 지키기", () => {
  it("보낼 때와 원문·번역문이 같은 초안만 그 로케일로 채우고, 고친 원문·직접 쓴 번역문은 그대로 둔다", () => {
    const drafts = deviceDrafts();
    let collected: ReadonlyMap<string, StudioDialogueOcrTranslationResult> = new Map();
    const request = createStudioDialogueOcrTranslateRequest(drafts, {
      nothingMessage: "없음",
      onCollected(results) {
        collected = results;
      },
    });
    // 요청이 도는 동안: 원문 고치기(번역이 지워진다)와 번역문 직접 쓰기.
    let edited = setOcrDraftSourceText(drafts, "strip-ocr-1", "어디 갔어?");
    edited = setOcrDraftTranslation(edited, "strip-ocr-2", "Boom!", "en");
    request.onCollected(
      new Map([
        ["p1:ocr:0", "Pasted line"],
        ["strip-ocr-1", "Where are you going?"],
        ["strip-ocr-2", "Bang"],
      ]),
      "en"
    );
    const next = applyStudioDialogueOcrTranslations(edited, collected, "en");
    expect(next.map((draft) => [draft.id, draft.sourceText, draft.translation, draft.translationLocale])).toEqual([
      ["p1:ocr:0", "붙여넣은 대사", "Pasted line", "en"],
      ["strip-ocr-1", "어디 갔어?", null, undefined],
      ["strip-ocr-2", "쾅", "Boom!", "en"],
    ]);
    expect(applyStudioDialogueOcrTranslations(edited, new Map(), "en")).toBe(edited);
  });
});
