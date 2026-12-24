import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { layoutStudioBubbleWords, resolveStudioBubbleWords } from "../lettering/studio-bubble-words";
import { studioTextLines, studioTextWidth } from "../lettering/studio-element-lines";
import { readDialogueRubySpans } from "../lettering/studio-dialogue-ruby-layout";
import { isFlatTextPath, normalizeTextPath } from "../lettering/studio-text-path";
import { layoutTextInShape, readShapeFlowOutline, resolveStudioTextShapeFlow, textWithShapeFlow, type ShapeFlowLayout } from "../lettering/studio-text-shape-flow";

import type { StudioLineMeasurer } from "../lettering/studio-line-layout";
import type { El, TextEl } from "../studio-element-model";
import type { SvgBubbleElLike, SvgExportEl, SvgExportTheme, SvgLettering, SvgTextElLike } from "./studio-svg-export-types";

/**
 * 벡터 파일은 줄을 스스로 접지 못하고, 파일을 쓰는 워커에는 원고의 글꼴이 없다.
 * 그래서 화면 쪽에서 캔버스와 같은 자로 재어 줄과 자리를 정한 뒤 넘긴다.
 */
export function layoutSvgLettering(elements: readonly SvgExportEl[], theme: SvgExportTheme, measurer: StudioLineMeasurer = BUBBLE_TEXT_MEASURER): SvgLettering {
  const texts = elements.filter((el): el is SvgTextElLike => el.type === "text" && !el.vertical && (!el.textPath || isFlatTextPath(normalizeTextPath(el.textPath))));
  const bubbles = elements.filter((el): el is SvgBubbleElLike => el.type === "bubble");
  const flows = new Map<string, string>(), shapes = new Map<string, ShapeFlowLayout>();
  // 루비가 있는 글은 도형 안에 흘리지 않는다.
  for (const el of texts.filter(({ rubySpans }) => !readDialogueRubySpans(rubySpans))) {
    const outline = readShapeFlowOutline(textWithShapeFlow(el as unknown as TextEl, elements as unknown as readonly El[]));
    const shape = outline && layoutTextInShape(el.text, outline, el.fontSize, el.letterSpacing ?? 0, el.lineHeight ?? 1, { fontFamily: el.font ?? "Pretendard, sans-serif", fontStyle: el.fontStyle });
    if (shape) shapes.set(el.id, shape);
    const flow = resolveStudioTextShapeFlow(el, false, studioTextWidth(el, el.font ?? "Pretendard, sans-serif", measurer));
    if (flow.inShape) flows.set(el.id, flow.text);
  }
  return {
    texts: new Map(texts.map((el) => [el.id, studioTextLines(el, el.font ?? "Pretendard, sans-serif", measurer)])),
    flows,
    shapes,
    bubbles: new Map(bubbles.map((el) => {
      const words = resolveStudioBubbleWords(el, theme, measurer);
      return [el.id, { words, lines: el.vertical ? null : layoutStudioBubbleWords(el.text, words, measurer) }];
    })),
  };
}
