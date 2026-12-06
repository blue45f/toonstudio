/**
 * 모션 웹툰 오프스크린 비디오/GIF 내보내기용 대사 자막 번인(Burn-in) 렌더러.
 *
 * - `CaptionTrack`(`motion-webtoon-captions.ts`)에서 현재 프레임 시각(`atSeconds`)에 활성화된
 *   자막 큐를 찾고, 한국어 어절 단위(`keep-all`) 줄바꿈을 적용한다.
 * - `CaptionStyle`(`position: "bottom" | "top"`, `size: "small" | "medium" | "large"`)과
 *   플랫폼 화면비 세이프존(`aspectRatio`: `9:16` 릴스·쇼츠 우측 레일·하단 캡션 바 회피 등)을 반영해
 *   WCAG AA 명도비를 만족하는 반투명 스크림 박스와 자막 텍스트를 오프스크린 2D 캔버스에 합성한다.
 */

import {
  computeSafeZoneRect,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import {
  DEFAULT_CAPTION_STYLE,
  type CaptionCue,
  type CaptionLanguage,
  type CaptionSize,
  type CaptionStyle,
  type CaptionTrack,
} from "./motion-webtoon-captions";

export interface SubtitleBurnInLayout {
  readonly lines: readonly string[];
  readonly fontSizePx: number;
  readonly lineHeightPx: number;
  readonly boxX: number;
  readonly boxY: number;
  readonly boxWidth: number;
  readonly boxHeight: number;
  readonly textCenterX: number;
  readonly firstLineCenterY: number;
}

const SIZE_RATIO: Readonly<Record<CaptionSize, number>> = {
  small: 0.028,
  medium: 0.034,
  large: 0.042,
};

const MAX_CHARS_BY_SIZE: Readonly<Record<CaptionSize, number>> = {
  small: 30,
  medium: 24,
  large: 19,
};

/** 주어진 재생 시각(초)에 표시할 활성 자막 큐를 반환한다. */
export function findActiveCaptionCueAtTime(
  track: CaptionTrack,
  atSeconds: number,
): CaptionCue | null {
  if (!Number.isFinite(atSeconds) || atSeconds < 0 || track.cues.length === 0) {
    return null;
  }
  for (let i = track.cues.length - 1; i >= 0; i -= 1) {
    const cue = track.cues[i]!;
    if (atSeconds >= cue.startSeconds && atSeconds < cue.endSeconds) {
      return cue;
    }
  }
  return null;
}

/** 한국어 어절 경계(`keep-all`)를 보존하며 최대 3줄 이내로 줄바꿈한다. */
export function wrapSubtitleKeepAllLines(
  rawText: string,
  maxCharsPerLine: number,
): readonly string[] {
  const cleaned = rawText.replace(/\s+/gu, " ").trim();
  if (!cleaned) return [];
  const limit = Math.max(8, Math.floor(maxCharsPerLine));
  const tokens = cleaned.split(" ");
  const lines: string[] = [];
  let current = "";

  const pushChunkedLongToken = (token: string) => {
    let cursor = 0;
    while (cursor < token.length) {
      lines.push(token.slice(cursor, cursor + limit));
      cursor += limit;
    }
  };

  for (const token of tokens) {
    if (!current) {
      if (token.length <= limit) {
        current = token;
      } else {
        pushChunkedLongToken(token);
      }
      continue;
    }
    if (current.length + 1 + token.length <= limit) {
      current = `${current} ${token}`;
    } else {
      lines.push(current);
      if (token.length <= limit) {
        current = token;
      } else {
        current = "";
        pushChunkedLongToken(token);
      }
    }
  }
  if (current) lines.push(current);

  if (lines.length <= 3) return lines;
  const third = lines.slice(2).join(" ");
  const truncatedThird =
    third.length > limit ? `${third.slice(0, Math.max(1, limit - 1))}…` : third;
  return [lines[0]!, lines[1]!, truncatedThird];
}

/** 프레임 크기·자막 스타일·플랫폼 세이프존에 맞춘 번인 박스·텍스트 좌표를 계산한다. */
export function computeSubtitleBurnInLayout(
  cue: CaptionCue,
  style: CaptionStyle = DEFAULT_CAPTION_STYLE,
  frameWidth: number,
  frameHeight: number,
  lang: CaptionLanguage = "ko",
  aspectRatio?: MotionAspectRatioId,
): SubtitleBurnInLayout | null {
  const speaker = (
    lang === "en"
      ? cue.speakerNameEn || cue.speakerNameKo
      : cue.speakerNameKo || cue.speakerNameEn
  ).trim();
  const fullText = speaker ? `${speaker}: ${cue.text}` : cue.text;
  const lines = wrapSubtitleKeepAllLines(fullText, MAX_CHARS_BY_SIZE[style.size]);
  if (lines.length === 0 || !(frameWidth > 0) || !(frameHeight > 0)) return null;

  const fontSizePx = Math.max(
    13,
    Math.min(44, Math.round(frameWidth * SIZE_RATIO[style.size])),
  );
  const lineHeightPx = Math.round(fontSizePx * 1.42);
  const padX = Math.round(fontSizePx * 0.85);
  const padY = Math.round(fontSizePx * 0.52);

  const longestChars = Math.max(...lines.map((line) => Array.from(line).length));
  const estimatedTextWidth = Math.min(
    frameWidth * 0.86,
    Math.max(fontSizePx * 3, longestChars * fontSizePx * 0.92),
  );
  const boxHeight = lines.length * lineHeightPx + padY * 2;

  if (aspectRatio) {
    const safeRect = computeSafeZoneRect(frameWidth, frameHeight, aspectRatio);
    const boxWidth = Math.min(safeRect.width, Math.round(estimatedTextWidth + padX * 2));
    const boxX = Math.round(safeRect.x + (safeRect.width - boxWidth) / 2);
    const boxY =
      style.position === "top"
        ? safeRect.y
        : Math.max(safeRect.y, safeRect.y + safeRect.height - boxHeight);

    return {
      lines,
      fontSizePx,
      lineHeightPx,
      boxX,
      boxY,
      boxWidth,
      boxHeight,
      textCenterX: Math.round(boxX + boxWidth / 2),
      firstLineCenterY: Math.round(boxY + padY + lineHeightPx / 2),
    };
  }

  const boxWidth = Math.min(
    Math.round(frameWidth * 0.92),
    Math.round(estimatedTextWidth + padX * 2),
  );
  const boxX = Math.round((frameWidth - boxWidth) / 2);
  const marginY = Math.max(14, Math.round(frameHeight * 0.065));
  const boxY =
    style.position === "top"
      ? marginY
      : Math.max(marginY, frameHeight - marginY - boxHeight);

  return {
    lines,
    fontSizePx,
    lineHeightPx,
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    textCenterX: Math.round(frameWidth / 2),
    firstLineCenterY: Math.round(boxY + padY + lineHeightPx / 2),
  };
}

/**
 * 오프스크린 2D 캔버스 위에 활성 대사 자막을 번인 렌더링한다.
 * 실제로 자막이 그려졌으면 `true`, 활성 자막이 없으면 `false`를 반환한다.
 */
export function drawSubtitleBurnInOverlay(
  ctx: CanvasRenderingContext2D,
  cue: CaptionCue | null,
  style: CaptionStyle = DEFAULT_CAPTION_STYLE,
  frameWidth: number,
  frameHeight: number,
  lang: CaptionLanguage = "ko",
  aspectRatio?: MotionAspectRatioId,
): boolean {
  if (!cue) return false;
  const layout = computeSubtitleBurnInLayout(
    cue,
    style,
    frameWidth,
    frameHeight,
    lang,
    aspectRatio,
  );
  if (!layout) return false;

  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = "#0a0c12";
  ctx.fillRect(layout.boxX, layout.boxY, layout.boxWidth, layout.boxHeight);

  ctx.globalAlpha = 1;
  ctx.fillStyle = "#f8fafc";
  if ("font" in ctx) {
    ctx.font = `700 ${layout.fontSizePx}px "Pretendard Variable", Pretendard, system-ui, sans-serif`;
  }
  if ("textAlign" in ctx) {
    ctx.textAlign = "center";
  }
  if ("textBaseline" in ctx) {
    ctx.textBaseline = "middle";
  }
  if ("fillText" in ctx && typeof ctx.fillText === "function") {
    layout.lines.forEach((line, index) => {
      const y = layout.firstLineCenterY + index * layout.lineHeightPx;
      ctx.fillText(line, layout.textCenterX, y, Math.max(24, layout.boxWidth - 16));
    });
  }
  ctx.restore();
  return true;
}
