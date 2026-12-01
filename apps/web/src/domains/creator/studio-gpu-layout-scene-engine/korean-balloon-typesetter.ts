/**
 * 한국어 `keep-all` 어절 보존 · 행두 금칙(禁則) · 말풍선 형태별 현폭(chord) 인식 줄바꿈 엔진.
 *
 * - 타원(`ellipse`), 둥근 사각형(`rounded-rect`), 폭발형(`burst`) 말풍선에서 글자 상·하단 가장자리
 *   (`yEdge = (|yPx - cy| + fontSizePx / 2) / ry`) 기준 유효 현폭을 계산해 모서리 돌출을 방지한다.
 * - 상단 좁은 현에서 어절이 안 들어가도 뒤쪽 더 넓은 중앙 현에 온전히 들어가면 어절을 쪼개지 않고 넘긴다(`keep-all`).
 * - 전각 문장부호(`！？。、，}`)를 포함한 행두 금칙을 준수하고, 폭 초과 줄도 빠짐없이 `overflowed: true`로 보고한다.
 */

import { MIN_READABLE_FONT_SIZE_PX } from "./magic-resize-reflow";
import { clampFinite, type BalloonShapeKind } from "./soa-scene-graph-and-hit-test";

/** 한국어·웹툰 식자 행두 금칙(禁則) 문자 집합(반각·전각 문장부호 포함). */
export const KOREAN_LINE_START_FORBIDDEN_CHARS = ".,!?)]:;}…~”’》」』】〉%‰°！？。、，";
const FORBIDDEN_LINE_START_SET = new Set<string>(Array.from(KOREAN_LINE_START_FORBIDDEN_CHARS));
const SPACE_PRESERVING_MERGE_PREFIXES = new Set<string>(["…", "~"]);

export interface BalloonWrapInput {
  readonly shape: BalloonShapeKind;
  readonly width: number;
  readonly height: number;
  readonly paddingX?: number;
  readonly paddingY?: number;
  readonly fontSizePx?: number;
  readonly lineHeightRatio?: number;
}

export interface WrappedBalloonLine {
  readonly lineIndex: number;
  readonly text: string;
  readonly yNorm: number;
  readonly yPx: number;
  readonly chordWidthPx: number;
  readonly measuredWidthPx: number;
}

export interface KoreanBalloonWrapResult {
  readonly shape: BalloonShapeKind;
  readonly lines: readonly WrappedBalloonLine[];
  readonly overflowed: boolean;
  readonly overflowText: string;
  readonly forbiddenStartViolations: number;
  readonly maxLinesAvailable: number;
  readonly utilizationRatio: number;
  readonly recommendedScaleFactor: number;
}

/** 말풍선 형태(`ellipse` · `rounded-rect` · `burst`)와 `yNorm ∈ [-1, 1]`에 따른 유효 줄 현폭(px). */
export function computeBalloonLineChordWidth(
  shape: BalloonShapeKind,
  innerWidth: number,
  innerHeight: number,
  yNorm: number,
): number {
  if (!Number.isFinite(innerWidth) || !Number.isFinite(innerHeight) || !Number.isFinite(yNorm) || innerWidth <= 0 || innerHeight <= 0) {
    return 0;
  }
  const absY = Math.abs(yNorm);
  if (absY >= 0.96) return 0;

  const rx = innerWidth * 0.5;
  if (shape === "ellipse") {
    return 2 * rx * Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
  }
  if (shape === "burst") {
    return 2 * rx * 0.78 * Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
  }
  const cornerR = Math.min(innerWidth, innerHeight) * 0.22;
  const halfH = innerHeight * 0.5;
  const distFromCenter = absY * halfH;
  const straightHalfH = Math.max(0, halfH - cornerR);
  if (distFromCenter <= straightHalfH || cornerR <= 0) return innerWidth;
  const dy = Math.min(cornerR, distFromCenter - straightHalfH);
  const inset = cornerR - Math.sqrt(Math.max(0, cornerR * cornerR - dy * dy));
  return Math.max(0, innerWidth - inset * 2);
}

/** 한국어·영문·전각 문장부호 결정론 글자 폭 측정(DOM/Canvas 의존 0). */
export function measureKoreanTextWidthPx(text: string, fontSizePx: number): number {
  const safeFont = clampFinite(fontSizePx, 8, 240, 16);
  let total = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === " ") {
      total += safeFont * 0.34;
    } else if (
      (code >= 0xac00 && code <= 0xd7af)
      || (code >= 0x1100 && code <= 0x11ff)
      || (code >= 0x3130 && code <= 0x318f)
      || (code >= 0x3000 && code <= 0x9fff)
      || (code >= 0xff00 && code <= 0xffef)
    ) {
      total += safeFont * 0.98;
    } else if (".,!':;|ilI1()[]{}".includes(ch)) {
      total += safeFont * 0.36;
    } else if ("…—~?\"”’".includes(ch)) {
      total += safeFont * 0.68;
    } else {
      total += safeFont * 0.58;
    }
  }
  return total;
}

function tokenizeKeepAllParagraph(paragraph: string): string[] {
  const rawTokens = paragraph.trim().split(/\s+/u).filter((t) => t.length > 0);
  const merged: string[] = [];
  for (const token of rawTokens) {
    const firstChar = Array.from(token)[0] ?? "";
    if (merged.length > 0 && FORBIDDEN_LINE_START_SET.has(firstChar)) {
      const separator = SPACE_PRESERVING_MERGE_PREFIXES.has(firstChar) ? " " : "";
      merged[merged.length - 1] = `${merged[merged.length - 1] ?? ""}${separator}${token}`;
    } else {
      merged.push(token);
    }
  }
  return merged;
}

function splitOversizedTokenRespectingForbidden(
  token: string,
  maxWidthPx: number,
  fontSizePx: number,
): { readonly head: string; readonly tail: string } {
  const chars = Array.from(token);
  if (chars.length <= 1) return { head: token, tail: "" };

  let cut = 1;
  let accWidth = measureKoreanTextWidthPx(chars[0] ?? "", fontSizePx);
  for (let i = 1; i < chars.length; i += 1) {
    const ch = chars[i] ?? "";
    const nextW = accWidth + measureKoreanTextWidthPx(ch, fontSizePx);
    if (nextW > maxWidthPx) break;
    accWidth = nextW;
    cut = i + 1;
  }

  while (cut < chars.length && FORBIDDEN_LINE_START_SET.has(chars[cut] ?? "")) {
    if (cut > 1 && !FORBIDDEN_LINE_START_SET.has(chars[cut - 1] ?? "")) {
      cut -= 1;
      break;
    }
    cut += 1;
  }

  return {
    head: chars.slice(0, cut).join(""),
    tail: chars.slice(cut).join(""),
  };
}

/** 한국어 `keep-all` 어절 보존 · 행두 금칙 · 말풍선 외곽선 현폭 인식 줄바꿈을 수행한다. */
export function wrapKoreanTextInBalloonShape(text: string, balloon: BalloonWrapInput): KoreanBalloonWrapResult {
  const cleaned = text.replaceAll("\r\n", "\n").trim();
  const fontSizePx = clampFinite(balloon.fontSizePx ?? 16, MIN_READABLE_FONT_SIZE_PX, 120, 16);
  const lineHeightRatio = clampFinite(balloon.lineHeightRatio ?? 1.32, 1.05, 2.2, 1.32);
  const lineHeightPx = fontSizePx * lineHeightRatio;

  if (!Number.isFinite(balloon.width) || !Number.isFinite(balloon.height) || balloon.width <= 0 || balloon.height <= 0) {
    return {
      shape: balloon.shape,
      lines: [],
      overflowed: cleaned.length > 0,
      overflowText: cleaned,
      forbiddenStartViolations: 0,
      maxLinesAvailable: 0,
      utilizationRatio: 0,
      recommendedScaleFactor: 1,
    };
  }

  const paddingX = clampFinite(balloon.paddingX ?? balloon.width * 0.08, 0, balloon.width * 0.4, balloon.width * 0.08);
  const paddingY = clampFinite(balloon.paddingY ?? balloon.height * 0.1, 0, balloon.height * 0.4, balloon.height * 0.1);
  const innerW = Math.max(0, balloon.width - paddingX * 2);
  const innerH = Math.max(0, balloon.height - paddingY * 2);
  const maxLinesAvailable = Math.max(0, Math.floor(innerH / lineHeightPx));

  if (cleaned.length === 0 || maxLinesAvailable === 0 || innerW < fontSizePx) {
    return {
      shape: balloon.shape,
      lines: [],
      overflowed: cleaned.length > 0,
      overflowText: cleaned,
      forbiddenStartViolations: 0,
      maxLinesAvailable,
      utilizationRatio: 0,
      recommendedScaleFactor: cleaned.length > 0 ? 0.75 : 1,
    };
  }

  const paragraphs = cleaned.split("\n").map(tokenizeKeepAllParagraph);
  const cy = balloon.height * 0.5;
  const ry = Math.max(1, innerH * 0.5);

  const attemptLayout = (slotCount: number): { readonly lines: WrappedBalloonLine[]; readonly overflowTokens: string[] } => {
    const startY = cy - (slotCount * lineHeightPx) * 0.5 + lineHeightPx * 0.5;
    const slotGeoms: { readonly yPx: number; readonly yNorm: number; readonly chordWidthPx: number }[] = [];
    for (let s = 0; s < slotCount; s += 1) {
      const yPx = startY + s * lineHeightPx;
      const yNorm = clampFinite((yPx - cy) / ry, -0.99, 0.99, 0);
      // 글자 상·하단 끝선에서 현폭을 평가해 타원·폭발형 말풍선 밖으로 모서리가 튀어나가지 않도록 방지
      const yEdge = clampFinite((Math.abs(yPx - cy) + fontSizePx * 0.5) / ry, 0, 0.99, 0);
      const chordWidthPx = computeBalloonLineChordWidth(balloon.shape, innerW, innerH, yEdge);
      if (chordWidthPx >= fontSizePx * 0.9) {
        slotGeoms.push({ yPx, yNorm, chordWidthPx });
      }
    }

    const lines: WrappedBalloonLine[] = [];
    const overflowTokens: string[] = [];
    let slotIdx = 0;

    for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
      const queue = [...(paragraphs[pIdx] ?? [])];
      if (queue.length === 0) continue;

      let currentLine = "";
      let currentWidth = 0;

      while (queue.length > 0) {
        const slot = slotGeoms[slotIdx];
        if (!slot) {
          overflowTokens.push(...queue);
          break;
        }
        const token = queue.shift() ?? "";
        const tokenWidth = measureKoreanTextWidthPx(token, fontSizePx);
        const spaceWidth = currentLine.length > 0 ? measureKoreanTextWidthPx(" ", fontSizePx) : 0;

        if (currentLine.length === 0) {
          if (tokenWidth <= slot.chordWidthPx) {
            currentLine = token;
            currentWidth = tokenWidth;
          } else {
            // 뒤쪽 더 넓은 중앙 현에 온전히 들어가면 어절을 쪼개지 않고 다음 슬롯으로 이동(keep-all)
            let maxLaterChord = 0;
            for (let k = slotIdx + 1; k < slotGeoms.length; k += 1) {
              const later = slotGeoms[k];
              if (later && later.chordWidthPx > maxLaterChord) maxLaterChord = later.chordWidthPx;
            }
            if (tokenWidth <= maxLaterChord) {
              slotIdx += 1;
              queue.unshift(token);
              continue;
            }
            const split = splitOversizedTokenRespectingForbidden(token, slot.chordWidthPx, fontSizePx);
            currentLine = split.head;
            currentWidth = measureKoreanTextWidthPx(split.head, fontSizePx);
            if (split.tail.length > 0) queue.unshift(split.tail);
            lines.push({
              lineIndex: lines.length,
              text: currentLine,
              yNorm: slot.yNorm,
              yPx: slot.yPx,
              chordWidthPx: slot.chordWidthPx,
              measuredWidthPx: currentWidth,
            });
            currentLine = "";
            currentWidth = 0;
            slotIdx += 1;
          }
        } else if (currentWidth + spaceWidth + tokenWidth <= slot.chordWidthPx) {
          currentLine = `${currentLine} ${token}`;
          currentWidth += spaceWidth + tokenWidth;
        } else {
          lines.push({
            lineIndex: lines.length,
            text: currentLine,
            yNorm: slot.yNorm,
            yPx: slot.yPx,
            chordWidthPx: slot.chordWidthPx,
            measuredWidthPx: currentWidth,
          });
          currentLine = "";
          currentWidth = 0;
          slotIdx += 1;
          queue.unshift(token);
        }
      }

      if (currentLine.length > 0) {
        const slot = slotGeoms[slotIdx];
        if (slot) {
          lines.push({
            lineIndex: lines.length,
            text: currentLine,
            yNorm: slot.yNorm,
            yPx: slot.yPx,
            chordWidthPx: slot.chordWidthPx,
            measuredWidthPx: currentWidth,
          });
          slotIdx += 1;
        } else {
          overflowTokens.push(currentLine);
        }
      }
    }

    return { lines, overflowTokens };
  };

  let chosen = attemptLayout(maxLinesAvailable);
  for (let count = 1; count <= maxLinesAvailable; count += 1) {
    const candidate = attemptLayout(count);
    const hasWidthOver = candidate.lines.some((line) => line.measuredWidthPx > line.chordWidthPx + 0.5);
    if (candidate.overflowTokens.length === 0 && !hasWidthOver) {
      chosen = candidate;
      break;
    }
  }

  let forbiddenStartViolations = 0;
  let widthUtilSum = 0;
  const widthOverflowLines: string[] = [];
  for (const line of chosen.lines) {
    const firstChar = Array.from(line.text)[0] ?? "";
    if (FORBIDDEN_LINE_START_SET.has(firstChar)) forbiddenStartViolations += 1;
    if (line.measuredWidthPx > line.chordWidthPx + 0.5) {
      widthOverflowLines.push(line.text);
    }
    widthUtilSum += line.chordWidthPx > 0 ? Math.min(1, line.measuredWidthPx / line.chordWidthPx) : 0;
  }

  const overflowed = chosen.overflowTokens.length > 0 || widthOverflowLines.length > 0;
  const overflowText = chosen.overflowTokens.length > 0
    ? chosen.overflowTokens.join(" ")
    : widthOverflowLines.join(" ");
  const utilizationRatio = chosen.lines.length > 0 ? widthUtilSum / chosen.lines.length : 0;
  const recommendedScaleFactor = overflowed
    ? clampFinite(
        Math.max(0.65, chosen.lines.length / (chosen.lines.length + Math.max(1, Math.ceil(chosen.overflowTokens.length * 0.5)))),
        0.65,
        0.95,
        0.8,
      )
    : 1;

  return {
    shape: balloon.shape,
    lines: chosen.lines,
    overflowed,
    overflowText,
    forbiddenStartViolations,
    maxLinesAvailable,
    utilizationRatio,
    recommendedScaleFactor,
  };
}
