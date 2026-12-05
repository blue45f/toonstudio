/**
 * 조판에서 마지막 글자를 다음 모양으로 바꾼다.
 * 글꼴 내부 대체 글리프가 아니라, 소리 효과와 한자 쌍으로 직접 정한 순환이다.
 */
const GLYPH_CYCLES: readonly (readonly string[])[] = [
  ["크", "ㅋ"],
  ["아", "ㅏ"],
  ["樂", "楽"],
  ["國", "国"],
  ["韓", "韩"],
  ["!", "！"],
  ["?", "？"],
  ["~", "～"],
  [".", "·"],
  ["-", "—"],
];

function characters(text: string): string[] {
  return Array.from(text);
}

export function glyphChoicesFor(char: string): readonly string[] {
  return GLYPH_CYCLES.find((group) => group.includes(char)) ?? [];
}

export function cycleLastGlyph(text: string): string {
  const chars = characters(text);
  const last = chars.at(-1);
  if (!last) return text;
  const cycle = glyphChoicesFor(last);
  if (cycle.length < 2) return text;
  const next = cycle[(cycle.indexOf(last) + 1) % cycle.length] ?? last;
  chars[chars.length - 1] = next;
  return chars.join("");
}
