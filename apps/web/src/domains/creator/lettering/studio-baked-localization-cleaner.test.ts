import { describe, expect, it, vi } from "vitest";

import type { StudioComicOcrBlock } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { PageState } from "../project/page-state";
import type { BubbleEl, ImageEl } from "../studio-element-model";

import type { BubbleTextMeasurer } from "./studio-bubble-text-fit";
import { createStudioDialogueOcrDraftSources } from "./studio-dialogue-ocr-commit-plan";
import { buildOcrImportDrafts, ocrElementIdForDraft } from "./studio-dialogue-ocr-import";
import { toOcrTextBlocksFromVisionOcr, type VisionOcrBlock } from "./studio-dialogue-vision-ocr";
import {
  BakedLocalizationCleanerError,
  cleanBakedPagesAndPromoteOcrBubbles,
  hasOriginalBakedBackups,
  restoreOriginalBakedPages,
  type RgbaImageBuffer,
} from "./studio-baked-localization-cleaner";
import { runEpisodeLocalizationBatch } from "./studio-episode-localization-batch";

const stubMeasurer: BubbleTextMeasurer = {
  measureWidth: (text: string, fontSize: number) => text.length * fontSize * 0.52,
};

function makeBakedPage(overrides: Partial<ImageEl> = {}): PageState {
  return {
    id: "page-1",
    name: "1페이지",
    canvasW: 720,
    canvasH: 1200,
    bg: "#ffffff",
    bgGrad: null,
    groups: [],
    elements: [
      {
        id: "img-1",
        type: "image",
        name: "구워진 원고",
        src: "data:image/png;base64,ORIGINAL",
        x: 0,
        y: 0,
        width: 720,
        height: 1200,
        rotation: 0,
        ...overrides,
      },
    ],
  };
}

function makeOnnxBlock(kind: "bubble-text" | "free-text", id: string, text: string): StudioComicOcrBlock {
  return {
    id,
    kind,
    order: 0,
    text,
    confidence: 0.94,
    lineHeight: 24,
    textBox: { x1: 120, y1: 100, x2: 320, y2: 180 },
    textBoxes: [{ x1: 120, y1: 100, x2: 320, y2: 180 }],
    ...(kind === "bubble-text" ? { container: { x1: 80, y1: 70, x2: 360, y2: 210 } } : {}),
    lines: [{ box: { x1: 120, y1: 100, x2: 320, y2: 180 }, text, confidence: 0.94 }],
    colors: {
      background: { r: 255, g: 255, b: 255 },
      ink: { r: 20, g: 24, b: 32 },
      backgroundSpread: 0,
    },
  };
}

function makeSyntheticSfxPanel(width: number, height: number): RgbaImageBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const off = (y * width + x) * 4;
      // 균일한 하늘색 배경 + 중앙 사각형 영역에 선명한 붉은 SFX 획
      const isSfxStroke = x >= 28 && x <= 40 && y >= 24 && y <= 38;
      data[off] = isSfxStroke ? 225 : 220;
      data[off + 1] = isSfxStroke ? 25 : 235;
      data[off + 2] = isSfxStroke ? 25 : 248;
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

describe("cleanBakedPagesAndPromoteOcrBubbles", () => {
  it("권리 확인(rightsConfirmed !== true)이면 아무 작업도 하지 않고 fail-closed 오류를 던진다", async () => {
    const eraseOnnxBlocks = vi.fn();
    const pages = [makeBakedPage()];
    const block = makeOnnxBlock("bubble-text", "b1", "같이 가자!");
    const sources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "page-1",
      knownSrcs: new Set(["data:image/png;base64,ORIGINAL"]),
      result: { width: 720, height: 1200, blocks: [block] },
    });

    await expect(
      cleanBakedPagesAndPromoteOcrBubbles(
        {
          pages,
          ocrSourcesByPageId: { "page-1": { kind: "onnx", sources } },
          rightsConfirmed: false,
        },
        { eraseOnnxBlocks },
      ),
    ).rejects.toMatchObject({
      name: "BakedLocalizationCleanerError",
      code: "rights_required",
    } satisfies Partial<BakedLocalizationCleanerError>);
    expect(eraseOnnxBlocks).not.toHaveBeenCalled();
  });

  it("ONNX 말풍선을 지우고 숨김 백업을 아래에 남긴 뒤 편집 가능 BubbleEl로 승격해 일괄 번역·리플로우로 이어진다", async () => {
    const pages = [makeBakedPage()];
    const block = makeOnnxBlock("bubble-text", "b1", "지금 출발하자!");
    const sources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "page-1",
      knownSrcs: new Set(["data:image/png;base64,ORIGINAL"]),
      result: { width: 720, height: 1200, blocks: [block] },
    });
    const eraseOnnxBlocks = vi.fn(async () => ({
      src: "data:image/png;base64,CLEANED_ONNX",
      width: 720,
      height: 1200,
    }));

    const cleaned = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages,
        ocrSourcesByPageId: { "page-1": { kind: "onnx", sources } },
        rightsConfirmed: true,
        preserveOriginalBackup: true,
      },
      { eraseOnnxBlocks },
    );

    expect(eraseOnnxBlocks).toHaveBeenCalledTimes(1);
    expect(cleaned.cleanedImageCount).toBe(1);
    expect(cleaned.promotedBubbleCount).toBe(1);
    expect(cleaned.summaries[0]?.lane).toBe("onnx");
    expect(cleaned.summaries[0]?.backupCreated).toBe(true);

    const els = cleaned.pages[0]!.elements;
    expect(els[0]?.id).toBe("img-1-ocr-original");
    expect(els[0]?.type === "image" && els[0].hidden && els[0].locked).toBe(true);
    expect(els[0]?.type === "image" && els[0].src).toBe("data:image/png;base64,ORIGINAL");
    expect(els[1]?.id).toBe("img-1");
    expect(els[1]?.type === "image" && els[1].src).toBe("data:image/png;base64,CLEANED_ONNX");

    const promoted = els[2] as BubbleEl;
    expect(promoted.type).toBe("bubble");
    expect(promoted.id).toBe("ocr:img-1-ocr-1");
    expect(promoted.text).toBe("지금 출발하자!");
    expect(promoted.fill).toBe("transparent");
    expect(promoted.textFill).toBe("#141820");

    // 승격된 말풍선이 runEpisodeLocalizationBatch에서 실제 캔버스 대사로 번역·일본어 세로 리플로우·QA 된다.
    const batch = await runEpisodeLocalizationBatch({
      pages: cleaned.pages,
      sourceLocale: "ko",
      targetLocales: ["ja"],
      verticalJapanese: true,
      measurer: stubMeasurer,
      translateChunk: async (req) => ({
        ok: true,
        data: { translations: req.items.map((it) => ({ id: it.id, text: "今すぐ出発しよう！" })) },
      }),
    });

    expect(batch.ok).toBe(true);
    expect(batch.sourceItems[0]?.canCommitToCanvas).toBe(true);
    const jaBubble = batch.pagesByLocale.ja?.[0]?.elements.find((el) => el.id === "ocr:img-1-ocr-1") as BubbleEl;
    expect(jaBubble.text).toBe("今すぐ出発しよう！");
    expect(jaBubble.vertical).toBe(true);
    expect(batch.localeSummaries[0]?.qaScore).not.toBeNull();
  });

  it("Vision OCR/효과음(free-text) 블록은 잘라낸 ROI에 클린플레이트 인페인팅을 적용하고 마스크 밖 픽셀을 무변경으로 유지한다", async () => {
    const originalPanel = makeSyntheticSfxPanel(72, 72);
    let capturedRestored: RgbaImageBuffer | null = null;

    const cleaned = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages: [makeBakedPage({ width: 720, height: 720 })],
        ocrSourcesByPageId: {
          "page-1": {
            kind: "vision",
            sourceElementId: "img-1",
            blocks: [
              {
                text: "쾅!",
                kind: "free-text",
                writingMode: "vertical-rl",
                confidence: 0.91,
                box: { x: 24 / 72, y: 20 / 72, width: 20 / 72, height: 22 / 72 },
              },
            ],
          },
        },
        rightsConfirmed: true,
      },
      {
        decodeImageRgba: async () => originalPanel,
        encodeRgbaToPngDataUrl: async (panel) => {
          capturedRestored = panel;
          return "data:image/png;base64,CLEANED_SFX";
        },
      },
    );

    expect(cleaned.cleanedImageCount).toBe(1);
    expect(cleaned.promotedBubbleCount).toBe(1);
    expect(cleaned.summaries[0]?.lane).toBe("vision-cleanplate");
    expect(capturedRestored).not.toBeNull();

    // ROI 바깥 좌상단 픽셀(0, 0)은 단 1채널도 바뀌지 않는다.
    expect(capturedRestored!.data[0]).toBe(originalPanel.data[0]);
    expect(capturedRestored!.data[1]).toBe(originalPanel.data[1]);
    expect(capturedRestored!.data[2]).toBe(originalPanel.data[2]);
    // SFX 중앙(34, 31)은 붉은 획(R=225, G=25, B=25)에서 하늘색 배경 쪽으로 복원된다.
    const centerOff = (31 * 72 + 34) * 4;
    expect(capturedRestored!.data[centerOff + 1]!).toBeGreaterThan(180);
    expect(capturedRestored!.data[centerOff + 2]!).toBeGreaterThan(190);

    const promoted = cleaned.pages[0]!.elements.find((el) => el.type === "bubble") as BubbleEl;
    expect(promoted.text).toBe("쾅!");
    expect(promoted.vertical).toBe(true);
    expect(promoted.id).toBe("ocr:img-1-vision-1");
  });

  it("restoreOriginalBakedPages는 백업에서 원본 src를 복원하고 백업·승격 말풍선과 i18n 기록을 정리한다", async () => {
    const pages = [makeBakedPage()];
    const block = makeOnnxBlock("bubble-text", "b1", "안녕!");
    const sources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "page-1",
      knownSrcs: new Set(["data:image/png;base64,ORIGINAL"]),
      result: { width: 720, height: 1200, blocks: [block] },
    });

    const cleaned = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages,
        ocrSourcesByPageId: { "page-1": { kind: "onnx", sources } },
        rightsConfirmed: true,
      },
      {
        eraseOnnxBlocks: async () => ({ src: "data:image/png;base64,CLEANED", width: 720, height: 1200 }),
      },
    );
    const withI18n: PageState[] = cleaned.pages.map((p) => ({
      ...p,
      dialogueI18n: { "ocr:img-1-ocr-1": { source: "안녕!", en: "Hi!" } },
    }));

    expect(hasOriginalBakedBackups(withI18n)).toBe(true);
    const restored = restoreOriginalBakedPages(withI18n);
    expect(hasOriginalBakedBackups(restored)).toBe(false);
    expect(restored[0]!.elements).toHaveLength(1);
    expect((restored[0]!.elements[0] as ImageEl).src).toBe("data:image/png;base64,ORIGINAL");
    expect(restored[0]!.dialogueI18n).toBeUndefined();

    // 백업이 없는 페이지를 다시 복원하면 동일 참조를 그대로 반환한다.
    expect(restoreOriginalBakedPages(restored)).toBe(restored);
  });

  it("잠긴 이미지는 클리닝을 건너뛰고 issues에 사유를 남긴다", async () => {
    const pages = [makeBakedPage({ locked: true })];
    const block = makeOnnxBlock("bubble-text", "b1", "잠긴 그림");
    const sources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "page-1",
      knownSrcs: new Set(["data:image/png;base64,ORIGINAL"]),
      result: { width: 720, height: 1200, blocks: [block] },
    });

    const res = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages,
        ocrSourcesByPageId: { "page-1": { kind: "onnx", sources } },
        rightsConfirmed: true,
      },
      { eraseOnnxBlocks: vi.fn() },
    );

    expect(res.cleanedImageCount).toBe(0);
    expect(res.promotedBubbleCount).toBe(0);
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0]?.error).toContain("locked");
  });

  it("ONNX free-text(효과음) 블록은 ROI 클린플레이트 인페인팅으로 처리하고 preserveOriginalBackup: false면 백업을 만들지 않는다", async () => {
    const panel = makeSyntheticSfxPanel(72, 72);
    const freeBlock: StudioComicOcrBlock = {
      ...makeOnnxBlock("free-text", "f1", "번쩍!"),
      textBox: { x1: 24, y1: 20, x2: 44, y2: 42 },
      textBoxes: [{ x1: 24, y1: 20, x2: 44, y2: 42 }],
    };
    const sources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "page-1",
      knownSrcs: new Set(["data:image/png;base64,ORIGINAL"]),
      result: { width: 72, height: 72, blocks: [freeBlock] },
    });
    const eraseOnnxBlocks = vi.fn();

    const cleaned = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages: [makeBakedPage({ width: 720, height: 720 })],
        ocrSourcesByPageId: { "page-1": { kind: "onnx", sources } },
        rightsConfirmed: true,
        preserveOriginalBackup: false,
      },
      {
        eraseOnnxBlocks,
        decodeImageRgba: async () => panel,
        encodeRgbaToPngDataUrl: async () => "data:image/png;base64,CLEAN_FREETEXT",
      },
    );

    expect(eraseOnnxBlocks).not.toHaveBeenCalled();
    expect(cleaned.cleanedImageCount).toBe(1);
    expect(cleaned.promotedBubbleCount).toBe(1);
    expect(cleaned.summaries[0]?.lane).toBe("vision-cleanplate");
    expect(cleaned.summaries[0]?.backupCreated).toBe(false);
    expect(hasOriginalBakedBackups(cleaned.pages)).toBe(false);
    expect((cleaned.pages[0]!.elements[0] as ImageEl).src).toBe("data:image/png;base64,CLEAN_FREETEXT");
  });

  it("Vision OCR 경로에서 빈 블록·재정렬이 섞여도 ocr:<sourceElementId>-vision-* ID를 유지하고 restoreOriginalBakedPages로 말풍선과 dialogueI18n을 함께 삭제한다", async () => {
    const width = 72;
    const height = 72;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const off = (y * width + x) * 4;
        const isUpperStroke = x >= 28 && x <= 40 && y >= 12 && y <= 22;
        const isLowerStroke = x >= 28 && x <= 40 && y >= 46 && y <= 56;
        const isStroke = isUpperStroke || isLowerStroke;
        data[off] = isStroke ? 225 : 220;
        data[off + 1] = isStroke ? 25 : 235;
        data[off + 2] = isStroke ? 25 : 248;
        data[off + 3] = 255;
      }
    }
    const panel: RgbaImageBuffer = { width, height, data };
    const visionBlocks: readonly VisionOcrBlock[] = [
      {
        id: "server-empty",
        text: "   ",
        kind: "bubble-text",
        box: { x: 4 / 72, y: 2 / 72, width: 12 / 72, height: 10 / 72 },
      },
      {
        id: "server-lower",
        text: "下のセリフ",
        kind: "bubble-text",
        writingMode: "vertical-rl",
        box: { x: 24 / 72, y: 42 / 72, width: 20 / 72, height: 18 / 72 },
      },
      {
        id: "server-upper",
        text: "上のセリフ",
        kind: "free-text",
        writingMode: "vertical-rl",
        box: { x: 24 / 72, y: 8 / 72, width: 20 / 72, height: 18 / 72 },
      },
    ];

    // UI와 동일하게 toOcrTextBlocksFromVisionOcr 결과를 원본 1-based 인덱스 기준 ID로 매핑해 초안을 만든다.
    const remapped = toOcrTextBlocksFromVisionOcr(visionBlocks, { x: 0, y: 0, width: 720, height: 720 }).map(
      (block, originalIndex) => ({ ...block, id: `img-1-vision-${originalIndex + 1}` }),
    );
    const built = buildOcrImportDrafts([{ pageId: "page-1", blocks: remapped }]);
    expect(built.skippedEmpty).toBe(1);
    expect(built.drafts.map((d) => d.id)).toEqual(["img-1-vision-3", "img-1-vision-2"]);

    const cleaned = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages: [makeBakedPage({ width: 720, height: 720 })],
        ocrSourcesByPageId: {
          "page-1": {
            kind: "vision",
            sourceElementId: "img-1",
            blocks: visionBlocks,
          },
        },
        rightsConfirmed: true,
        preserveOriginalBackup: true,
      },
      {
        decodeImageRgba: async () => panel,
        encodeRgbaToPngDataUrl: async () => "data:image/png;base64,CLEANED_VISION",
      },
    );

    const promotedIds = cleaned.pages[0]!.elements
      .filter((el): el is BubbleEl => el.type === "bubble")
      .map((el) => el.id);
    expect(promotedIds).toEqual(["ocr:img-1-vision-2", "ocr:img-1-vision-3"]);
    expect(new Set(promotedIds)).toEqual(new Set(built.drafts.map((d) => ocrElementIdForDraft(d.id))));

    const withI18n: PageState[] = cleaned.pages.map((p) => ({
      ...p,
      dialogueI18n: {
        "ocr:img-1-vision-2": { source: "下のセリフ", en: "Lower line" },
        "ocr:img-1-vision-3": { source: "上のセリフ", en: "Upper line" },
      },
    }));

    expect(hasOriginalBakedBackups(withI18n)).toBe(true);
    const restored = restoreOriginalBakedPages(withI18n);
    expect(hasOriginalBakedBackups(restored)).toBe(false);
    expect(restored[0]!.elements).toHaveLength(1);
    expect((restored[0]!.elements[0] as ImageEl).src).toBe("data:image/png;base64,ORIGINAL");
    expect(restored[0]!.elements.some((el) => el.id.startsWith("ocr:img-1-vision-"))).toBe(false);
    expect(restored[0]!.dialogueI18n).toBeUndefined();
  });

  it("OCR 이후 요소 이미지 src가 교체된 경우 ONNX·Vision 모두 지우기와 대사 승격을 건너뛰고 재인식을 안내한다", async () => {
    const replacedPage = makeBakedPage({ src: "data:image/png;base64,REPLACED_NEW_ART" });
    const eraseOnnxBlocks = vi.fn();
    const decodeImageRgba = vi.fn();
    const onnxSources = createStudioDialogueOcrDraftSources({
      sourceElementId: "img-1",
      pageId: "page-1",
      knownSrcs: new Set(["data:image/png;base64,ORIGINAL"]),
      result: { width: 720, height: 1200, blocks: [makeOnnxBlock("bubble-text", "b1", "옛 대사")] },
    });

    const onnxResult = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages: [replacedPage],
        ocrSourcesByPageId: { "page-1": { kind: "onnx", sources: onnxSources } },
        rightsConfirmed: true,
      },
      { eraseOnnxBlocks, decodeImageRgba },
    );

    expect(eraseOnnxBlocks).not.toHaveBeenCalled();
    expect(decodeImageRgba).not.toHaveBeenCalled();
    expect(onnxResult.cleanedImageCount).toBe(0);
    expect(onnxResult.promotedBubbleCount).toBe(0);
    expect(onnxResult.issues[0]?.error).toContain("다시 OCR 인식");
    expect((onnxResult.pages[0]!.elements[0] as ImageEl).src).toBe("data:image/png;base64,REPLACED_NEW_ART");

    const visionResult = await cleanBakedPagesAndPromoteOcrBubbles(
      {
        pages: [replacedPage],
        ocrSourcesByPageId: {
          "page-1": {
            kind: "vision",
            sourceElementId: "img-1",
            sourceSrc: "data:image/png;base64,ORIGINAL",
            blocks: [{ text: "옛 효과음", kind: "free-text", box: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 } }],
          },
        },
        rightsConfirmed: true,
      },
      { eraseOnnxBlocks, decodeImageRgba },
    );

    expect(decodeImageRgba).not.toHaveBeenCalled();
    expect(visionResult.cleanedImageCount).toBe(0);
    expect(visionResult.promotedBubbleCount).toBe(0);
    expect(visionResult.issues[0]?.error).toContain("다시 OCR 인식");
  });
});
