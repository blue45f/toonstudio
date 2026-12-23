export function keepInlineText(value: string): string {
  return value.replace(/\s+/g, "\u00a0");
}

/** 번역 팩에 글자 그대로 적힌 `\n`을 실제 줄바꿈으로 바꾼다. 여러 줄 입력 칸의 안내에 쓴다. */
export function withLineBreaks(value: string): string {
  return value.replace(/\\n/gu, "\n");
}
