/** 도형 안에 글을 흘릴 때 쓰는 글자 폭 어림. */

export function glyphWidth(char: string, fontSize: number, letterSpacing: number): number {
  const code = char.codePointAt(0) ?? 0;
  const base = code <= 0x7f ? fontSize * 0.56 : fontSize;
  return base + Math.max(0, letterSpacing);
}

export function isCjk(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x3130 && code <= 0x318f) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0x4e00 && code <= 0x9fff)
  );
}

export function lineWidths(text: string, fontSize: number, letterSpacing = 0): number[] {
  return text.split("\n").map((line) =>
    Array.from(line).reduce((sum, char) => sum + glyphWidth(char, fontSize, letterSpacing), 0),
  );
}
