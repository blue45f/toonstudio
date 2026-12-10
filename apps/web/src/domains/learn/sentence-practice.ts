export const PRACTICE_SAMPLE = "지우가 파란 우산을 펼쳤다.\n우산 안쪽에는 작은 별들이 빛났다.\n비가 그치자 별들은 하늘로 돌아갔다.";

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko", { granularity: "grapheme" }) : null;
const sentences = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko", { granularity: "sentence" }) : null;

function letters(value: string) {
  const normalized = value.normalize("NFC");
  return graphemes ? Array.from(graphemes.segment(normalized), (part) => part.segment) : Array.from(normalized);
}

export interface PracticeSentence {
  readonly text: string;
  readonly prompt: string;
  readonly answer: string;
}

function makeSentence(text: string): PracticeSentence | undefined {
  // 한 어절이 여러 번 나오면 빈칸 옆에 정답이 남지 않도록 모든 일치를 가린다.
  const words = text.match(/[\p{L}\p{M}\p{N}]+/gu);
  if (!words) return;
  let answer = words[0];
  for (const word of words) {
    if (word.length > answer.length) answer = word;
  }
  const prompt = text.replace(/[\p{L}\p{M}\p{N}]+/gu, (word) => word === answer ? "____" : word);
  return { text, prompt, answer };
}

interface PracticeDraft {
  readonly items: PracticeSentence[];
  readonly error?: "length" | "sentence" | "empty";
}

/** 연습용 복사본만 정규화한다. 사용자가 쓴 원고는 공백, 줄바꿈까지 그대로 내려받는다. */
export function preparePractice(draft: string): PracticeDraft {
  if (draft.length > 12_000 || letters(draft).length > 2_000) return { items: [], error: "length" };
  const items: PracticeSentence[] = [];
  for (const line of draft.normalize("NFC").split(/\r?\n/u)) {
    const parts = sentences
      ? Array.from(sentences.segment(line), (part) => part.segment)
      : line.split(/(?<=[.!?。！？])\s+/u);
    for (const part of parts) {
      const text = part.trim().replace(/\s+/gu, " ");
      if (letters(text).length > 180) return { items: [], error: "sentence" };
      const item = makeSentence(text);
      if (item) items.push(item);
    }
  }
  return items.length === 0 ? { items, error: "empty" } : { items };
}

/** 오탈자 한 개로 뒷부분이 모두 오답이 되지 않게 삽입·삭제·교체 편집 거리를 구한다. */
export function scoreTyping(target: string, typed: string) {
  const expected = letters(target);
  const input = letters(typed);
  let row = Array.from({ length: expected.length + 1 }, (_, index) => index);
  let matched = 0;
  for (const [i, letter] of input.entries()) {
    if (matched === i && letter === expected[i]) matched += 1;
    const next = [i + 1];
    for (const [j, correct] of expected.entries()) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(correct !== letter)));
    }
    row = next;
  }
  const distance = row[expected.length];
  const size = Math.max(1, expected.length, input.length);
  return {
    correct: distance === 0,
    percent: distance === 0 ? 100 : Math.min(99, Math.round(100 * (1 - distance / size))),
    firstMismatch: distance === 0 ? null : matched + 1,
  };
}
