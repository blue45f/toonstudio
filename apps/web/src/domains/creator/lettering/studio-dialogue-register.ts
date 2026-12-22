/**
 * 원고 대사를 말투별로 나눈다.
 *
 * 말풍선에는 누가 말했는지가 적혀 있지 않다. 그래서 "이 인물의 평소 말투와 다르다"는 말은 하지 않고,
 * 화자를 몰라도 맞는 일만 한다: 말끝으로 대사를 나누고, 한 말풍선 안에서 존댓말과 반말이 섞인
 * 대사를 찾는다. 말풍선 하나는 한 사람의 말이기 때문이다.
 */

import { classifyKoreanSentenceRegister, type SpeechRegister } from "../writing-polish/korean-sentence-register";
import type { DialogueBatchItem } from "./studio-dialogue-batch";
import { splitDialogueSentences } from "./studio-dialogue-voice";

/** 존댓말 · 반말(-다 포함) · 예스러운 말투 · 말끝만으로 알 수 없음 */
export type DialogueRegisterGroup = "polite" | "casual" | "old" | "unknown";

export interface DialogueRegisterSentence {
  readonly text: string;
  readonly group: DialogueRegisterGroup;
}

export interface DialogueRegisterLine {
  readonly id: string;
  readonly pageId: string;
  readonly pageIndex: number;
  readonly text: string;
  readonly group: DialogueRegisterGroup;
  readonly sentences: readonly DialogueRegisterSentence[];
}

export interface DialogueRegisterReport {
  readonly lines: readonly DialogueRegisterLine[];
  readonly counts: Readonly<Record<DialogueRegisterGroup, number>>;
  /** 말풍선 하나에 존댓말과 반말이 함께 있는 대사. `lines`에도 들어 있다. */
  readonly mixed: readonly DialogueRegisterLine[];
}

const GROUP_OF: Readonly<Record<SpeechRegister | "neutral", DialogueRegisterGroup>> = {
  haeyo: "polite", hapsyo: "polite", banmal: "casual", haoche: "old", archaic: "old", neutral: "unknown",
};

const QUOTED = /“[^”]*”|"[^"]*"|‘[^’]*’|「[^」]*」|『[^』]*』/gu;

function readSentences(text: string): readonly DialogueRegisterSentence[] {
  // 줄은 말풍선 모양에 맞춰 나눈 것이라 문장 끝이 아니다.
  const joined = text.replace(/\s*\n\s*/gu, " ").trim();
  // 옮긴 말은 그 사람의 말투가 아니다. 다만 대사 전체가 따옴표 안이면 그대로 읽는다.
  const own = joined.replace(QUOTED, "");
  return splitDialogueSentences(/[가-힣]/u.test(own) ? own : joined).map((sentence) => ({
    text: sentence,
    group: GROUP_OF[classifyKoreanSentenceRegister(sentence)],
  }));
}

/** "야!", "네?" 같은 짧은 말은 부름이나 되물음이라 말투를 견주는 데 쓰지 않는다. */
const isShortCall = (text: string) => text.replace(/[^가-힣]/gu, "").length <= 2;

export function analyzeDialogueRegister(items: readonly DialogueBatchItem[]): DialogueRegisterReport {
  const counts: Record<DialogueRegisterGroup, number> = { polite: 0, casual: 0, old: 0, unknown: 0 };
  const lines: DialogueRegisterLine[] = [];
  const mixed: DialogueRegisterLine[] = [];
  for (const { id, pageId, pageIndex, text, hidden, elType } of items) {
    if (hidden || !text.trim()) continue;
    const sentences = readSentences(text);
    const group = sentences.findLast((sentence) => sentence.group !== "unknown")?.group ?? "unknown";
    const line = { id, pageId, pageIndex, text: text.trim(), group, sentences };
    lines.push(line);
    counts[group] += 1;
    const spoken = new Set(sentences.filter((sentence) => !isShortCall(sentence.text)).map((sentence) => sentence.group));
    if (elType === "bubble" && spoken.has("polite") && spoken.has("casual")) mixed.push(line);
  }
  return { lines, counts, mixed };
}
