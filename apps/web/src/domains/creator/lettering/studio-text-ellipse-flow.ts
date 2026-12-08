import { glyphWidth, isCjk } from "./studio-text-box-wrap";

/** 타원 안에서 lineIndex번째 줄이 쓸 수 있는 현의 길이. 타원 밖이면 0이다. */
export function ellipseChordWidth(
  width: number,
  height: number,
  lineIndex: number,
  lineHeightPx: number,
): number {
  if (!(width > 0) || !(height > 0) || !(lineHeightPx > 0) || lineIndex < 0) return 0;
  const verticalRadius = height / 2;
  const fromCenter = (lineIndex + 0.5) * lineHeightPx - verticalRadius;
  const inside = verticalRadius * verticalRadius - fromCenter * fromCenter;
  return inside > 0 ? (width * Math.sqrt(inside)) / verticalRadius : 0;
}

/** 원 안에서 lineIndex번째 줄이 쓸 수 있는 현의 길이. 원 밖이면 0이다. */
export function circleChordWidth(diameter: number, lineIndex: number, lineHeightPx: number): number {
  return ellipseChordWidth(diameter, diameter, lineIndex, lineHeightPx);
}

/** 꼭짓점이 위인 이등변 삼각형에서 lineIndex번째 줄의 너비. 삼각형 밖이면 0이다. */
export function triangleChordWidth(
  width: number,
  height: number,
  lineIndex: number,
  lineHeightPx: number,
): number {
  if (!(width > 0) || !(height > 0) || !(lineHeightPx > 0) || lineIndex < 0) return 0;
  const fromTop = (lineIndex + 1) * lineHeightPx;
  if (fromTop <= 0 || fromTop >= height) return 0;
  return width * (fromTop / height);
}

function tokenWidth(token: string, fontSize: number, letterSpacing: number): number {
  return Array.from(token).reduce((sum, char) => sum + glyphWidth(char, fontSize, letterSpacing), 0);
}

/**
 * 가로쓰기 글자를 지름 `diameter`인 원 안에 흘린다.
 * 위·아래 줄은 짧고 가운데 줄은 길다. 원이 더 이상 줄을 받지 못하면 남은 글자는 마지막 줄에 붙인다.
 */
export function wrapTextInCircle(
  text: string,
  diameter: number,
  fontSize: number,
  letterSpacing = 0,
  lineHeight = 1,
  height = diameter,
): string {
  const ellipseHeight = Number.isFinite(height) && height > 0 ? height : diameter;
  const lineHeightPx = fontSize * (Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1);
  if (!text || !Number.isFinite(diameter) || diameter < fontSize || !(fontSize > 0)) return text;
  if (ellipseChordWidth(diameter, ellipseHeight, 0, lineHeightPx) <= 0) return text;
  return wrapTextInShape(text, fontSize, letterSpacing,
    (lineIndex) => ellipseChordWidth(diameter, ellipseHeight, lineIndex, lineHeightPx));
}

/** 가로쓰기 글자를 너비·높이가 같은 위쪽 꼭짓점 삼각형 안에 흘린다. */
export function wrapTextInTriangle(
  text: string,
  width: number,
  fontSize: number,
  letterSpacing = 0,
  lineHeight = 1,
  height = width,
): string {
  const triangleHeight = Number.isFinite(height) && height > 0 ? height : width;
  const lineHeightPx = fontSize * (Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1);
  if (!text || !Number.isFinite(width) || width < fontSize || !(fontSize > 0)) return text;
  if (triangleChordWidth(width, triangleHeight, 0, lineHeightPx) <= 0) return text;
  return wrapTextInShape(text, fontSize, letterSpacing,
    (lineIndex) => triangleChordWidth(width, triangleHeight, lineIndex, lineHeightPx));
}

function wrapTextInShape(
  text: string,
  fontSize: number,
  letterSpacing: number,
  chordAt: (lineIndex: number) => number,
): string {
  let nextLine = 0;
  return text.split("\n").map((paragraph) => {
    const wrapped = wrapParagraphInShape(paragraph, fontSize, letterSpacing, (index) => chordAt(nextLine + index));
    nextLine += wrapped.split("\n").length;
    return wrapped;
  }).join("\n");
}

function wrapParagraphInShape(
  paragraph: string,
  fontSize: number,
  letterSpacing: number,
  chordAt: (lineIndex: number) => number,
): string {
  const tokens = paragraph.split(/(\s+)/u).filter((token) => token.length > 0);
  const lines: string[] = [];
  let lineIndex = 0;
  let current = "";
  let lineWidth = 0;
  let lastLineEndedWithSpace = false;

  const limit = (): number => chordAt(lineIndex);
  const commitLine = (): void => {
    lastLineEndedWithSpace = /\s$/u.test(current);
    lines.push(current.replace(/\s+$/u, ""));
    current = "";
    lineWidth = 0;
    lineIndex += 1;
  };
  const appendRemainder = (rest: string): void => {
    const extra = rest.trim();
    if (!extra) return;
    if (lines.length === 0 && !current) {
      lines.push(extra);
      return;
    }
    if (current) commitLine();
    const separator = /^\s/u.test(rest) || lastLineEndedWithSpace ? " " : "";
    const last = lines.length - 1;
    lines[last] = `${lines[last] ?? ""}${separator}${extra}`.trim();
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (limit() <= 0) {
      appendRemainder(tokens.slice(index).join(""));
      return lines.filter((line) => line.length > 0).join("\n");
    }
    const size = tokenWidth(token, fontSize, letterSpacing);
    const breakable = token.trim().length > 0 && (isCjk(token[0] ?? "") || size > limit());
    if (breakable && size > limit()) {
      if (current.trim()) commitLine();
      const chars = Array.from(token.trim());
      for (let charIndex = 0; charIndex < chars.length; charIndex += 1) {
        const char = chars[charIndex] ?? "";
        if (limit() <= 0) {
          appendRemainder(chars.slice(charIndex).join("") + tokens.slice(index + 1).join(""));
          return lines.filter((line) => line.length > 0).join("\n");
        }
        const next = glyphWidth(char, fontSize, letterSpacing);
        if (current && lineWidth + next > limit()) commitLine();
        if (limit() <= 0) {
          appendRemainder(chars.slice(charIndex).join("") + tokens.slice(index + 1).join(""));
          return lines.filter((line) => line.length > 0).join("\n");
        }
        current += char;
        lineWidth += next;
      }
      continue;
    }
    if (current && lineWidth + size > limit()) {
      commitLine();
      if (limit() <= 0) {
        appendRemainder(tokens.slice(index).join(""));
        return lines.filter((line) => line.length > 0).join("\n");
      }
      current = token.trimStart();
      lineWidth = tokenWidth(current, fontSize, letterSpacing);
    } else {
      current += token;
      lineWidth += size;
    }
  }
  if (current.trim()) lines.push(current.replace(/\s+$/u, ""));
  return lines.filter((line) => line.length > 0).join("\n");
}
