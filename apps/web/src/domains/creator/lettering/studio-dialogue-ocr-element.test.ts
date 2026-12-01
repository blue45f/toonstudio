import { describe, expect, it } from "vitest";

import { BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT } from "./studio-bubble-text-fit";
import {
  OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE,
  createOcrImportBubbleElement,
  ocrImportBalloonInnerRect,
  ocrImportBubbleFontSize,
  ocrImportRgbHex,
  type OcrImportBubbleSource,
  type OcrImportBubbleSourceBlock,
} from "./studio-dialogue-ocr-element";
import type { OcrImportApprovedDraft } from "./studio-dialogue-ocr-import";

const NATURAL = { width: 800, height: 1600 };
/** 읽은 그림 요소: 자연 크기의 절반으로 놓였다(축척 0.5). */
const IMAGE = { x: 100, y: 200, width: 400, height: 800 };

const COLORS = {
  background: { r: 250, g: 250, b: 250 },
  ink: { r: 17, g: 26, b: 34 },
  backgroundSpread: 2,
};

const BUBBLE_BLOCK: OcrImportBubbleSourceBlock = {
  kind: "bubble-text",
  // 페이지 좌표: (220, 350) 160×40
  textBox: { x1: 240, y1: 300, x2: 560, y2: 380 },
  // 페이지 좌표: (180, 320) 240×160
  container: { x1: 160, y1: 240, x2: 640, y2: 560 },
  lineHeight: 40,
  colors: COLORS,
};

const FREE_BLOCK: OcrImportBubbleSourceBlock = {
  kind: "free-text",
  // 페이지 좌표: (120, 700) 100×30
  textBox: { x1: 40, y1: 1000, x2: 240, y2: 1060 },
  lineHeight: 30,
  colors: COLORS,
};

const DRAFT: Pick<OcrImportApprovedDraft, "sourceText" | "translation" | "placement"> = {
  sourceText: "안녕하세요",
  translation: "Hello",
  placement: { x: 10, y: 20, width: 180, height: 60, source: "ocr-box" },
};

function source(block: OcrImportBubbleSourceBlock, element = IMAGE): OcrImportBubbleSource {
  return { block, element, natural: NATURAL };
}

describe("기기 안 식자 요소(투명 상자형 말풍선)", () => {
  it("BubbleEl 필수 필드를 모두 갖춘 투명 상자형 말풍선이고, text는 번역이 아니라 OCR 원문이다", () => {
    const element = createOcrImportBubbleElement({
      id: "ocr:strip-ocr-1",
      draft: DRAFT,
      name: "OCR 대사 1",
      source: source(BUBBLE_BLOCK),
    });
    expect(element).toMatchObject({
      id: "ocr:strip-ocr-1",
      type: "bubble",
      variant: "box",
      text: "안녕하세요",
      fill: "transparent",
      stroke: "transparent",
      strokeWidth: 0,
      shadowColor: "transparent",
      shadowOpacity: 0,
      shadowBlur: 0,
      tail: "none",
      textFill: "#111a22",
      rotation: 0,
      align: "center",
      autoShrinkText: true,
      autoShrinkMinFontSize: BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
      name: "OCR 대사 1",
    });
    expect(BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT).toBe(10);
  });

  it("말풍선 안 글자: 줄인 말풍선 ∪ 글자 상자를 말풍선으로 자른 칸에 패딩을 더해 상자를 정한다", () => {
    const element = createOcrImportBubbleElement({ id: "ocr:a", draft: DRAFT, source: source(BUBBLE_BLOCK) });
    // 줄 높이 40 → 페이지 20 → 첫 글자 크기 round(1.05 × 20) = 21, 패딩 좌우 13·위 10·아래 13.
    expect(element.fontSize).toBe(21);
    // 글자 칸 = 말풍선(180,320,240×160)을 가로 15%·세로 18%씩 줄인 (216, 348.8, 168×102.4).
    expect(element).toMatchObject({ x: 203, y: 338.8, width: 194, height: 125.4 });
  });

  it("글자 상자가 줄인 말풍선보다 크면 합쳐서 쓰되 말풍선 밖으로는 넓히지 않는다", () => {
    const wideText: OcrImportBubbleSourceBlock = {
      ...BUBBLE_BLOCK,
      // 페이지 좌표: (190, 330) 220×120 — 줄인 말풍선보다 넓다.
      textBox: { x1: 180, y1: 260, x2: 620, y2: 500 },
    };
    const element = createOcrImportBubbleElement({ id: "ocr:a", draft: DRAFT, source: source(wideText) });
    // 글자 칸 = (190, 330)~(410, 451.2) — 아래는 줄인 말풍선 끝, 위·좌우는 글자 상자 끝.
    expect(element).toMatchObject({ x: 177, y: 320, width: 246, height: 144.2 });
    const inner = ocrImportBalloonInnerRect({ x: 0, y: 0, w: 100, h: 100 }, { x: -50, y: 40, w: 300, h: 10 });
    expect(inner).toEqual({ x: 0, y: 18, w: 100, h: 64 });
  });

  it("말풍선 밖 글자는 글자 상자에 패딩만 더하고, 말풍선 상자가 없는 말풍선 안 글자도 같다", () => {
    const element = createOcrImportBubbleElement({ id: "ocr:b", draft: DRAFT, source: source(FREE_BLOCK) });
    // 줄 높이 30 → 페이지 15 → 글자 크기 16, 패딩 좌우 12·위 8·아래 10.
    expect(element).toMatchObject({ fontSize: 16, x: 108, y: 692, width: 124, height: 48 });
    const { container: _container, ...withoutContainer } = BUBBLE_BLOCK;
    const noBalloon = createOcrImportBubbleElement({
      id: "ocr:c",
      draft: DRAFT,
      source: source(withoutContainer),
    });
    // 글자 상자 (220, 350) 160×40 + 패딩(글자 크기 21).
    expect(noBalloon).toMatchObject({ x: 207, y: 340, width: 186, height: 63 });
  });

  it("반영 시점의 그림 위치·반전으로 다시 계산한다(읽은 뒤 옮긴 그림, 좌우 반전)", () => {
    const moved = createOcrImportBubbleElement({
      id: "ocr:b",
      draft: DRAFT,
      source: source(FREE_BLOCK, { ...IMAGE, x: 300, y: 50 }),
    });
    expect(moved).toMatchObject({ x: 308, y: 542, width: 124, height: 48 });
    const flipped = createOcrImportBubbleElement({
      id: "ocr:b",
      draft: DRAFT,
      source: { block: FREE_BLOCK, element: { ...IMAGE, flipped: true }, natural: NATURAL },
    });
    // 자연 x 40~240은 반전되면 800 − 240 = 560에서 시작한다 → 페이지 x 380.
    expect(flipped).toMatchObject({ x: 368, y: 692, width: 124, height: 48 });
  });

  it("그림을 키우면 글자 크기도 페이지 줄 높이를 따라가고, 12~72px로 자른다", () => {
    const doubled = createOcrImportBubbleElement({
      id: "ocr:b",
      draft: DRAFT,
      source: source(FREE_BLOCK, { ...IMAGE, width: 800, height: 1600 }),
    });
    expect(doubled.fontSize).toBe(32);
    expect(ocrImportBubbleFontSize(5)).toBe(OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE.min);
    expect(ocrImportBubbleFontSize(100)).toBe(OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE.max);
    expect(ocrImportBubbleFontSize(Number.NaN)).toBe(24);
    expect(OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE).toEqual({ min: 12, max: 72 });
  });

  it("줄 높이를 쓸 수 없으면 글자 상자 높이 / 원문 줄 수로 추정한다", () => {
    const element = createOcrImportBubbleElement({
      id: "ocr:a",
      draft: { ...DRAFT, sourceText: "두 줄\n대사" },
      source: source({ ...BUBBLE_BLOCK, lineHeight: Number.NaN }),
    });
    // 글자 상자 높이 40 / 2줄 = 20 → 21.
    expect(element.fontSize).toBe(21);
  });

  it("잉크색은 #rrggbb로 바꾸고 범위 밖 값은 자른다", () => {
    expect(ocrImportRgbHex({ r: 17.4, g: 300, b: -5 })).toBe("#11ff00");
    expect(ocrImportRgbHex({ r: 255, g: 255, b: 255 })).toBe("#ffffff");
    expect(ocrImportRgbHex({ r: Number.NaN, g: 128, b: 0 })).toBe("#008000");
  });

  it("자연 크기가 올바르지 않으면 RangeError를 던진다", () => {
    expect(() =>
      createOcrImportBubbleElement({
        id: "ocr:a",
        draft: DRAFT,
        source: { block: BUBBLE_BLOCK, element: IMAGE, natural: { width: 0, height: 1600 } },
      })
    ).toThrow(RangeError);
  });
});

describe("붙여넣기 초안 요소", () => {
  it("자동 배치 자리에 보이는 speech 말풍선을 만들고 text는 번역문이다", () => {
    expect(createOcrImportBubbleElement({ id: "ocr:p1:ocr:0", draft: DRAFT, name: "OCR 대사 2" })).toEqual({
      id: "ocr:p1:ocr:0",
      type: "bubble",
      variant: "speech",
      text: "Hello",
      x: 10,
      y: 20,
      width: 180,
      height: 60,
      fill: "#ffffff",
      textFill: "#1f1a16",
      rotation: 0,
      tail: "none",
      name: "OCR 대사 2",
    });
  });

  it("이름이 비어 있으면 이름 키를 만들지 않는다", () => {
    expect(createOcrImportBubbleElement({ id: "ocr:x", draft: DRAFT, name: "  " })).not.toHaveProperty("name");
  });
});
