import { readDialogueRubySpans, type StudioRubySpanInput } from "./studio-dialogue-ruby-layout";
import { layoutStudioLines, type StudioLineLayout, type StudioLineLayoutInput, type StudioLineMeasurer } from "./studio-line-layout";

import type { BubbleEl, StudioDialogueRangeFormat, TextEl } from "../studio-element-model";
import type { StudioTextWidth } from "./studio-text-ellipse-flow";

type LinedText = Pick<TextEl, "text" | "width" | "fontSize" | "fontStyle" | "lineHeight" | "letterSpacing" | "align"
  | "rangeFormats" | "glyphOffsets" | "dominantBaseline" | "alignmentBaseline" | "rubySpans" | "dynamicText">;

/** 글자를 나눠 그려야 하는 글인지. 나머지는 캔버스 글자 하나로 그린다. */
export function studioTextNeedsLines(el: Pick<LinedText, "rangeFormats" | "glyphOffsets" | "rubySpans" | "dynamicText">): boolean {
  return !!el.dynamicText || !!el.rubySpans?.length || !!el.rangeFormats?.length || !!el.glyphOffsets?.some(({ dx, dy }) => dx !== 0 || dy !== 0);
}

/** 원이나 삼각형 안에 흘릴 때 쓰는 글의 폭. */
export function studioTextWidth(el: Pick<LinedText, "fontSize" | "fontStyle" | "letterSpacing">, fontFamily: string, measurer: StudioLineMeasurer): StudioTextWidth {
  return (text) => measurer.measureWidth(text, el.fontSize, fontFamily, el.fontStyle ?? "bold") + Array.from(text).length * (el.letterSpacing ?? 0);
}

/** 가로쓰기 글자의 줄과 글자 자리. 캔버스와 벡터 파일이 함께 쓴다. */
export function studioTextLines(el: LinedText, fontFamily: string, measurer: StudioLineMeasurer): StudioLineLayout {
  const anchor = el.alignmentBaseline ?? el.dominantBaseline;
  return layoutStudioLines({
    text: el.text,
    width: el.width,
    fontSize: el.fontSize,
    fontFamily,
    fontStyle: el.fontStyle ?? "bold",
    lineHeight: el.lineHeight ?? 1,
    letterSpacing: el.letterSpacing ?? 0,
    align: el.align ?? "left",
    ranges: el.rangeFormats,
    moves: el.glyphOffsets,
    rubySpans: readDialogueRubySpans(el.rubySpans),
    sizeAnchor: anchor === "hanging" ? "top" : anchor === "central" ? "middle" : "baseline",
    balance: el.dynamicText,
  }, measurer);
}

/** 가로쓰기 말풍선 대사에 붙은 구간 서식과 루비, 줄 길이 고르게. 없거나 세로쓰기이면 빈 값이다. */
export interface StudioBubbleMarks {
  readonly ranges?: readonly StudioDialogueRangeFormat[];
  readonly rubySpans?: readonly StudioRubySpanInput[];
  /** 구간의 크기를 정할 때의 글자 크기. 글자를 줄여 넣으면 구간도 같은 비율로 줄인다. */
  readonly markedFontSize?: number;
  readonly balance?: boolean;
}

export function studioBubbleMarks(el: Pick<BubbleEl, "rangeFormats" | "rubySpans" | "vertical" | "dynamicText">, fontSize: number): StudioBubbleMarks {
  if (el.vertical || !studioTextNeedsLines(el)) return {};
  return { ranges: el.rangeFormats, rubySpans: readDialogueRubySpans(el.rubySpans), markedFontSize: fontSize, balance: el.dynamicText };
}

export const hasStudioBubbleMarks = (marks: StudioBubbleMarks) => !!marks.balance || !!marks.ranges?.length || !!marks.rubySpans?.length;

/** 가로쓰기 말풍선 대사의 줄과 글자 자리. */
export function studioBubbleLines(input: Omit<StudioLineLayoutInput, "moves" | "sizeAnchor"> & StudioBubbleMarks, measurer: StudioLineMeasurer): StudioLineLayout {
  const scale = input.fontSize / (input.markedFontSize ?? input.fontSize);
  const ranges = scale === 1 ? input.ranges : input.ranges?.map((range) => (range.fontSize ? { ...range, fontSize: range.fontSize * scale } : range));
  return layoutStudioLines({ ...input, ranges }, measurer);
}
