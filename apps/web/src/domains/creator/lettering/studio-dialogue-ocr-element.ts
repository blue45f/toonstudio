/**
 * 대사 OCR 가져오기의 식자 요소 — 승인된 초안 하나를 **완전한** 말풍선 요소(BubbleEl)로 만든다(순수·결정적).
 *
 * 두 갈래가 있다.
 *  · 기기 안에서 읽은 초안(출처 있음): 원래 말풍선 안쪽(말풍선 밖 글자는 그 글자 자리)에 겹치는 투명
 *    상자형 말풍선이다. 바탕·테두리·그림자·꼬리 없이 글자만 보이고(variant "box", tail "none"), 넘치면
 *    상자 대신 글자 크기를 줄인다(autoShrinkText, 하한 BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT). 글자색은
 *    원래 잉크색이고, 첫 글자 크기는 원래 줄 높이에서 정한다. text는 OCR 원문(한국어)이다 — 번역문은
 *    dialogueI18n[대상 로케일]에 들어가고 로케일 전환이 보여 준다(원문 스냅숏이 대조 검수의 원문이 된다).
 *    상자는 **반영 시점의** 그림 요소 위치·크기·반전으로 자연 좌표에서 다시 계산한다
 *    (studioComicOcrNaturalToPageBox) — 읽은 뒤 그림을 옮기거나 키워도 글자 자리에 맞는다.
 *  · 붙여넣기 초안(출처 없음): 자동 배치 자리에 보이는 speech 말풍선(흰 바탕, 꼬리 없음)이고 text는
 *    번역문이다(예전 의미 그대로).
 *
 * 상자 규칙(설계 §5.6):
 *  · 말풍선 안 글자: 안쪽 상자 = (말풍선 상자를 한 변마다 가로 15%·세로 18% 줄인 상자 ∪ 원래 글자 상자)
 *    ∩ 말풍선 상자. 요소 상자는 안쪽 상자를 말풍선 패딩(studio-bubble-text-fit.ts의 공식)만큼 넓힌 것이라,
 *    렌더러가 패딩을 뺀 글자 칸이 정확히 안쪽 상자가 된다.
 *  · 말풍선 밖 글자(또는 말풍선 상자가 없을 때): 글자 상자를 패딩만큼 넓힌다.
 */
import {
  studioComicOcrNaturalToPageBox,
  type StudioComicOcrNaturalSize,
  type StudioComicOcrPageRect,
  type StudioComicOcrPlacedImage,
} from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import type { StudioComicOcrBlock, StudioComicOcrRgb } from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { El } from "../studio-element-model";
import {
  BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
  BUBBLE_FONT_SIZE_DEFAULT,
  bubbleHorizontalPadding,
  bubbleVerticalPadding,
} from "./studio-bubble-text-fit";
import type { OcrImportApprovedDraft } from "./studio-dialogue-ocr-import";

/** 레이어 메타(name 등)까지 갖춘 문서의 말풍선 요소. */
export type OcrImportBubbleElement = Extract<El, { type: "bubble" }>;

/** 식자에 쓰는 인식 결과 블록의 필드(자연 좌표). */
export type OcrImportBubbleSourceBlock = Pick<
  StudioComicOcrBlock,
  "kind" | "textBox" | "container" | "lineHeight" | "colors"
>;

/** 기기 안에서 읽은 출처 — 반영 시점의 그림 요소와 읽은 자연 크기. */
export interface OcrImportBubbleSource {
  readonly block: OcrImportBubbleSourceBlock;
  /** 반영 시점의 원본 그림 요소(위치·크기·반전). 읽을 때의 위치가 아니다. */
  readonly element: StudioComicOcrPlacedImage;
  /** 읽은 자연 크기(StudioComicOcrResult.width·height). */
  readonly natural: StudioComicOcrNaturalSize;
}

export interface OcrImportBubbleElementInput {
  /** 요소 id — buildOcrImportElements가 넘기는 ocrElementIdForDraft(draft.id). */
  readonly id: string;
  /** 승인된 초안. 출처가 있으면 sourceText를, 없으면 translation과 placement를 쓴다. */
  readonly draft: Pick<OcrImportApprovedDraft, "sourceText" | "translation" | "placement">;
  /** 레이어 이름(예: "OCR 대사 3"). 비어 있으면 이름 키를 만들지 않는다. */
  readonly name?: string;
  /** 기기 안에서 읽은 출처. 있으면 투명 상자형 식자 요소, 없으면 보이는 speech 말풍선. */
  readonly source?: OcrImportBubbleSource;
}

/** 첫 글자 크기 범위(px) — 원래 줄 높이에서 정한 값을 이 안으로 자른다. */
export const OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE = Object.freeze({ min: 12, max: 72 });

/** 원래 줄 높이(페이지 px)에 곱해 첫 글자 크기를 정하는 비율. */
const FONT_SIZE_PER_LINE_HEIGHT = 1.05;
/** 말풍선 상자를 한 변마다 얼마나 안쪽으로 줄여 글자 칸으로 볼지(상자 크기 대비 비율). */
const BALLOON_INSET_RATIO = Object.freeze({ x: 0.15, y: 0.18 });
const TRANSPARENT = "transparent";
const PASTE_BUBBLE_FILL = "#ffffff";
const PASTE_BUBBLE_TEXT_FILL = "#1f1a16";

function finitePositive(value: number): number | null {
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** 페이지 좌표를 0.01px로 맞춘다(문서에 부동소수 잔차를 남기지 않는다). */
function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 원래 줄 높이(페이지 px)로 첫 글자 크기를 정한다: clamp(round(1.05 × 줄 높이), 12, 72).
 * 줄 높이가 숫자가 아니거나 0 이하면 말풍선 기본 크기를 쓴다.
 */
export function ocrImportBubbleFontSize(lineHeightPagePx: number): number {
  const lineHeight = finitePositive(lineHeightPagePx);
  const raw = lineHeight === null ? BUBBLE_FONT_SIZE_DEFAULT : Math.round(FONT_SIZE_PER_LINE_HEIGHT * lineHeight);
  return Math.min(OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE.max, Math.max(OCR_IMPORT_BUBBLE_FONT_SIZE_RANGE.min, raw));
}

/** 0~255 RGB를 `#rrggbb`로 바꾼다. 범위 밖은 자르고 숫자가 아니면 0으로 본다. */
export function ocrImportRgbHex(rgb: StudioComicOcrRgb): string {
  const channel = (value: number): string =>
    (Number.isFinite(value) ? Math.min(255, Math.max(0, Math.round(value))) : 0).toString(16).padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

function insetRect(rect: StudioComicOcrPageRect, ratioX: number, ratioY: number): StudioComicOcrPageRect {
  const dx = rect.w * ratioX;
  const dy = rect.h * ratioY;
  return { x: rect.x + dx, y: rect.y + dy, w: Math.max(0, rect.w - dx * 2), h: Math.max(0, rect.h - dy * 2) };
}

function unionRect(a: StudioComicOcrPageRect, b: StudioComicOcrPageRect): StudioComicOcrPageRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function intersectRect(a: StudioComicOcrPageRect, b: StudioComicOcrPageRect): StudioComicOcrPageRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  return right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : null;
}

/** 말풍선 안 글자의 글자 칸: (줄인 말풍선 ∪ 글자 상자) ∩ 말풍선. 말풍선이 넓이가 없으면 글자 상자. */
export function ocrImportBalloonInnerRect(
  balloon: StudioComicOcrPageRect,
  text: StudioComicOcrPageRect
): StudioComicOcrPageRect {
  const inset = insetRect(balloon, BALLOON_INSET_RATIO.x, BALLOON_INSET_RATIO.y);
  return intersectRect(unionRect(inset, text), balloon) ?? text;
}

function lineCount(text: string): number {
  return Math.max(1, text.split("\n").length);
}

/** 원래 줄 높이를 페이지 px로 옮긴다. 블록 값이 쓸 수 없으면 글자 상자 높이 / 줄 수로 추정한다. */
function pageLineHeight(source: OcrImportBubbleSource, textRect: StudioComicOcrPageRect, text: string): number {
  const natural = finitePositive(source.block.lineHeight);
  if (natural !== null) {
    return studioComicOcrNaturalToPageBox({ x1: 0, y1: 0, x2: 0, y2: natural }, source.element, source.natural).h;
  }
  return textRect.h / lineCount(text);
}

function withName(name: string | undefined): { name?: string } {
  return name !== undefined && name.trim() !== "" ? { name } : {};
}

function createDeviceBubble(
  input: OcrImportBubbleElementInput,
  source: OcrImportBubbleSource
): OcrImportBubbleElement {
  const { block, element, natural } = source;
  const textRect = studioComicOcrNaturalToPageBox(block.textBox, element, natural);
  const fontSize = ocrImportBubbleFontSize(pageLineHeight(source, textRect, input.draft.sourceText));
  const inner =
    block.kind === "bubble-text" && block.container
      ? ocrImportBalloonInnerRect(studioComicOcrNaturalToPageBox(block.container, element, natural), textRect)
      : textRect;
  const horizontal = bubbleHorizontalPadding(fontSize);
  const vertical = bubbleVerticalPadding(fontSize);
  return {
    id: input.id,
    type: "bubble",
    variant: "box",
    text: input.draft.sourceText,
    x: roundCoordinate(inner.x - horizontal),
    y: roundCoordinate(inner.y - vertical.top),
    width: roundCoordinate(inner.w + horizontal * 2),
    height: roundCoordinate(inner.h + vertical.top + vertical.bottom),
    fill: TRANSPARENT,
    stroke: TRANSPARENT,
    strokeWidth: 0,
    shadowColor: TRANSPARENT,
    shadowOpacity: 0,
    shadowBlur: 0,
    tail: "none",
    textFill: ocrImportRgbHex(block.colors.ink),
    rotation: 0,
    align: "center",
    fontSize,
    autoShrinkText: true,
    autoShrinkMinFontSize: BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
    ...withName(input.name),
  };
}

function createPasteBubble(input: OcrImportBubbleElementInput): OcrImportBubbleElement {
  const { placement, translation } = input.draft;
  return {
    id: input.id,
    type: "bubble",
    variant: "speech",
    text: translation,
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    fill: PASTE_BUBBLE_FILL,
    textFill: PASTE_BUBBLE_TEXT_FILL,
    rotation: 0,
    tail: "none",
    ...withName(input.name),
  };
}

/**
 * 승인된 초안 하나로 완전한 말풍선 요소를 만든다. source가 있으면 기기 안 식자 요소(투명 상자형,
 * text = 원문), 없으면 붙여넣기 요소(보이는 speech 말풍선, text = 번역문)다. 출처의 자연 크기나 그림
 * 요소 크기가 올바르지 않으면 studioComicOcrNaturalToPageBox가 RangeError를 던진다
 * (반영 계획은 inspectStudioComicOcrSource로 먼저 거른다).
 */
export function createOcrImportBubbleElement(input: OcrImportBubbleElementInput): OcrImportBubbleElement {
  return input.source ? createDeviceBubble(input, input.source) : createPasteBubble(input);
}
