import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { studioTextRaisedPx } from "../lettering/studio-text-baseline-shift";
import { hasStudioTextBoxStyle } from "../lettering/studio-text-box-style";

import type { TextEl } from "../studio-element-model";

/** 글꼴이 도착하기 전에는 다른 글꼴로 잰다. 그만큼 달라져도 접히지 않는 줄만 «접히지 않는다»고 본다. */
const FONT_SWAP_ROOM = 1.25;

const answers = new WeakMap<TextEl, boolean>();

function drawsAlike(el: TextEl): boolean {
  if (el.wrapInBox || el.flowInsideCircle || el.flowInsideTriangle || el.flowShapeId) return false;
  if (hasStudioTextBoxStyle(el) || studioTextRaisedPx(el) !== 0) return false;
  if (el.glyphOffsets?.some(({ dx, dy }) => dx !== 0 || dy !== 0)) return false;
  return el.text.split("\n").every((line) => {
    const letters = BUBBLE_TEXT_MEASURER.measureWidth(line, el.fontSize, el.font ?? "Pretendard, sans-serif", el.fontStyle ?? "bold");
    return letters * FONT_SWAP_ROOM + Math.max(0, line.length - 1) * (el.letterSpacing ?? 0) <= el.width;
  });
}

/**
 * 빠른 문서 그리기가 캔버스·내보내기와 똑같이 그릴 수 있는 글인지.
 * 도형 안에 흘린 글, 옮긴 글자, 기준선은 빠른 그리기에 없다. 저절로 접히는 줄도 맡기지 않는다. 캔버스는 낱말에서,
 * 빠른 그리기는 음절에서 접어서, 고르기를 풀 때마다 줄이 달라진다.
 */
export function studioSkiaTextDrawsAlike(el: TextEl): boolean {
  let answer = answers.get(el);
  if (answer === undefined) {
    answer = drawsAlike(el);
    answers.set(el, answer);
  }
  return answer;
}
