import { bubbleBoxBeforeRatio } from "./studio-bubble-glyph-ratio";
import {
  BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
  bubbleHorizontalPadding,
  bubbleLetterSpacing,
  bubbleTextBoxHeight,
  bubbleTextBoxWidth,
  bubbleVerticalPadding,
  fitBubbleFontSize,
  resolveBubbleFontFamily,
  resolveBubbleFontSize,
  resolveBubbleFontStyle,
  resolveBubbleLineHeight,
  type BubbleTextMeasurer,
  type BubbleWebtoonTheme,
} from "./studio-bubble-text-fit";
import { hasStudioBubbleMarks, studioBubbleLines, studioBubbleMarks } from "./studio-element-lines";
import { verticalBlockAlign } from "../studio-vertical-text";

import type { BubbleEl } from "../studio-element-model";

type WordedBubble = Pick<BubbleEl, "text" | "width" | "height" | "font" | "fontSize" | "fontStyle" | "lineHeight" | "vertical" | "align"
  | "autoShrinkText" | "autoShrinkMinFontSize" | "rangeFormats" | "rubySpans" | "dynamicText" | "textHorizontalRatio" | "textVerticalRatio">;

/**
 * 말풍선 안에 대사를 놓는 값. 캔버스와 벡터 파일이 함께 써서 글자 크기와 자리가 같다.
 * 비율을 준 대사는 비율로 나눈 상자에 먼저 놓으므로, 상자의 크기도 그 기준이다.
 */
export function resolveStudioBubbleWords(
  el: WordedBubble, theme: BubbleWebtoonTheme | undefined, measurer: BubbleTextMeasurer, fontFamily = resolveBubbleFontFamily(el.font),
) {
  const authored = resolveBubbleFontSize(el.fontSize);
  const type = {
    fontFamily,
    fontStyle: resolveBubbleFontStyle(el.fontStyle),
    lineHeight: resolveBubbleLineHeight({ lineHeight: el.lineHeight, vertical: el.vertical, theme }),
    letterSpacing: bubbleLetterSpacing(theme),
  };
  const marks = studioBubbleMarks(el, authored);
  const blockAlign = verticalBlockAlign(el.align ?? "center");
  // 크기를 고정한 말풍선은 대사가 다 들어갈 때까지 글자를 줄인다. 세로쓰기는 원문 그대로 넘겨 열로 셈한다.
  const fontSize = el.autoShrinkText
    ? fitBubbleFontSize({
        text: el.text, ...type, ...marks, ...bubbleBoxBeforeRatio(el, authored), vertical: el.vertical, blockAlign,
        maxFontSize: authored, minFontSize: el.autoShrinkMinFontSize ?? BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
      }, measurer).fontSize
    : authored;
  const { boxWidth, boxHeight } = bubbleBoxBeforeRatio(el, fontSize);
  return {
    ...type, ...marks, fontSize, blockAlign,
    /** 글자를 나눠 그려야 하는지. */
    marked: hasStudioBubbleMarks(marks),
    align: el.align ?? "center" as const,
    boxWidth,
    textWidth: bubbleTextBoxWidth(boxWidth, fontSize),
    textHeight: bubbleTextBoxHeight(boxHeight, fontSize),
    left: bubbleHorizontalPadding(fontSize),
    top: bubbleVerticalPadding(fontSize).top,
  };
}

export type StudioBubbleWords = ReturnType<typeof resolveStudioBubbleWords>;

/** 가로쓰기 대사의 줄. 글자 상자의 왼쪽 위(`left`, `top`)를 기준으로 하고, 세로 가운데에 놓으려면 `lift`만큼 내린다. */
export function layoutStudioBubbleWords(text: string, words: StudioBubbleWords, measurer: BubbleTextMeasurer) {
  const layout = studioBubbleLines({ text, width: words.textWidth, ...words }, measurer);
  return { layout, lift: (words.textHeight - layout.height) / 2 - layout.top };
}
