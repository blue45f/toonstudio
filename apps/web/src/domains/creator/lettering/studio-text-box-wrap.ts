/** 가로쓰기 글자를 상자 너비 안에서 줄바꿈한다. 한글·한자는 글자 단위, 라틴은 낱말 단위다. */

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

function wrapToken(token: string, boxWidth: number, fontSize: number, letterSpacing: number): string[] {
  const lines: string[] = [];
  let current = "";
  let width = 0;
  for (const char of token) {
    const next = glyphWidth(char, fontSize, letterSpacing);
    if (current && width + next > boxWidth) {
      lines.push(current);
      current = char;
      width = next;
    } else {
      current += char;
      width += next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function wrapParagraph(paragraph: string, boxWidth: number, fontSize: number, letterSpacing: number): string {
  const tokens = paragraph.split(/(\s+)/u);
  const lines: string[] = [];
  let current = "";
  let width = 0;
  for (const token of tokens) {
    if (!token) continue;
    const tokenWidth = Array.from(token).reduce((sum, char) => sum + glyphWidth(char, fontSize, letterSpacing), 0);
    const breakable = token.trim().length > 0 && (isCjk(token[0] ?? "") || tokenWidth > boxWidth);
    if (breakable && tokenWidth > boxWidth) {
      if (current.trim()) lines.push(current.replace(/\s+$/u, ""));
      lines.push(...wrapToken(token.trim(), boxWidth, fontSize, letterSpacing));
      current = "";
      width = 0;
      continue;
    }
    if (current && width + tokenWidth > boxWidth) {
      lines.push(current.replace(/\s+$/u, ""));
      current = token.trimStart();
      width = Array.from(current).reduce((sum, char) => sum + glyphWidth(char, fontSize, letterSpacing), 0);
    } else {
      current += token;
      width += tokenWidth;
    }
  }
  if (current.trim()) lines.push(current.replace(/\s+$/u, ""));
  return lines.join("\n");
}

export function wrapTextInBox(
  text: string,
  boxWidth: number,
  fontSize: number,
  letterSpacing = 0,
): string {
  if (!text || !Number.isFinite(boxWidth) || boxWidth < fontSize || !Number.isFinite(fontSize) || fontSize <= 0) {
    return text;
  }
  return text
    .split("\n")
    .map((paragraph) => wrapParagraph(paragraph, boxWidth, fontSize, letterSpacing))
    .join("\n");
}

export function lineWidths(text: string, fontSize: number, letterSpacing = 0): number[] {
  return text.split("\n").map((line) =>
    Array.from(line).reduce((sum, char) => sum + glyphWidth(char, fontSize, letterSpacing), 0),
  );
}
