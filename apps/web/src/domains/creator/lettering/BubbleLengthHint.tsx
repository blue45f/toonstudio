import { analyzeWebtoonDialogueReadability, splitDialogueIntoWebtoonBubbles } from "./studio-dialogue-suggest";

import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 대사의 글자 수와, 말풍선 하나에 담기 길 때 나눠 본 글. 띄어쓰기가 없어 그만큼 나누지 못한 글은 개수만 알린다. */
export function BubbleLengthHint({ text }: { readonly text: string }): ReactElement {
  const bt = useBilingual("BubbleLengthHint");
  const { charCount, recommendedBubbleCount } = analyzeWebtoonDialogueReadability(text);
  const bubbles = splitDialogueIntoWebtoonBubbles(text);
  const hint = recommendedBubbleCount > 1
    ? bt("{count}자 · 말풍선 {bubbles}개로 나누면 읽기 편해요", "{count} characters · easier to read as {bubbles} bubbles")
    : bt("{count}자", "{count} characters");
  return (
    <span className="text-xs tabular-nums text-fg-3">
      {hint.replace("{count}", String(charCount)).replace("{bubbles}", String(recommendedBubbleCount))}
      {bubbles.length > 1 && bubbles.length === recommendedBubbleCount ? ` (${bubbles.join(" / ")})` : ""}
    </span>
  );
}
