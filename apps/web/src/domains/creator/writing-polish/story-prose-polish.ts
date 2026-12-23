/**
 * 이야기 글의 지문만 골라 다듬을 곳을 찾는다.
 *
 * 대사는 인물의 말투라 고치자고 하지 않는다. 따옴표 안의 글과 '이름: 대사' 줄은 건너뛴다.
 * 첫머리의 '사실'과 문장 끝의 '~는 것이다'는 빼면 뜻이나 말투가 달라져 이 화면에서는 쓰지 않는다.
 */

import { readScriptCut } from "../ai/assist/script-cut-notation";
import { suggestWritingPolishForText, type WritingPolishSuggestion } from "./studio-writing-polish";

/** 닫지 않은 따옴표는 그 줄 끝까지만 대사로 센다. */
const QUOTED = /“[^”\n]*”?|"[^"\n]*"?|‘[^’\n]*’?|'[^'\n]*'?|「[^」\n]*」?|『[^』\n]*』?/gu;

/** 이보다 긴 덩어리는 고치기 전과 후를 나란히 놓고 견줄 수 없다. */
const MAX_COMPARED_CHARS = 500;

type TextRange = readonly [start: number, end: number];

function spokenRanges(text: string): readonly TextRange[] {
  const ranges: TextRange[] = [];
  for (const match of text.matchAll(QUOTED)) ranges.push([match.index, match.index + match[0].length]);
  let start = 0;
  for (const line of text.split("\n")) {
    if (line.includes(":") || line.includes("：")) {
      if (readScriptCut(line).speaker) ranges.push([start, start + line.length]);
    }
    start += line.length + 1;
  }
  return ranges;
}

/** 되풀이한 문장 가운데 컷 구분선(-----)과 '장면: …' 같은 머리말은 뺀다. 문장 부호로 끝난 글만 문장이다. */
function isRepeatedProse(item: WritingPolishSuggestion): boolean {
  return !item.ruleIds.includes("duplicate-sentence") || /[가-힣]/u.test(item.original) && /[.!?…][)\]]?$/u.test(item.original);
}

export function suggestStoryPolish(text: string): readonly WritingPolishSuggestion[] {
  if (!/[가-힣]/u.test(text)) return [];
  const spoken = spokenRanges(text);
  return suggestWritingPolishForText(
    { id: "story", label: "", kind: "synopsis", text },
    { disabledRules: ["filler-opener", "nominal-ending"] },
  ).filter((item) => item.original.length <= MAX_COMPARED_CHARS && isRepeatedProse(item)
    && !spoken.some(([from, to]) => item.start < to && from < item.end));
}
