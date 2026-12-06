import { glyphWidth } from "./studio-text-box-wrap";

/** 한 글자가 제자리에서 벗어나는 거리. 양수 가로는 오른쪽, 양수 세로는 위다. */
export interface StudioGlyphOffset {
  readonly dx: number;
  readonly dy: number;
}

export const STUDIO_GLYPH_OFFSET_LIMIT = 80;

export function clampStudioGlyphOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(STUDIO_GLYPH_OFFSET_LIMIT, Math.max(-STUDIO_GLYPH_OFFSET_LIMIT, Math.round(value)));
}

/** 전부 0이거나 글자가 없으면 필드를 남기지 않는다. */
export function normalizeStudioGlyphOffsets(
  offsets: readonly StudioGlyphOffset[] | undefined,
  glyphCount: number,
): StudioGlyphOffset[] | undefined {
  if (!offsets || glyphCount < 1) return undefined;
  const next = Array.from({ length: glyphCount }, (_, index) => ({
    dx: clampStudioGlyphOffset(offsets[index]?.dx ?? 0),
    dy: clampStudioGlyphOffset(offsets[index]?.dy ?? 0),
  }));
  return next.some((offset) => offset.dx !== 0 || offset.dy !== 0) ? next : undefined;
}

export interface StudioGlyphOffsetPlacement {
  readonly char: string;
  readonly x: number;
  readonly y: number;
}

export function planStudioGlyphOffsetPlacements(input: {
  readonly text: string;
  readonly fontSize: number;
  readonly letterSpacing: number;
  readonly align: "left" | "center" | "right";
  readonly boxWidth: number;
  readonly offsets: readonly StudioGlyphOffset[] | undefined;
}): StudioGlyphOffsetPlacement[] | null {
  if (!input.offsets || input.offsets.length === 0 || input.text.includes("\n")) return null;
  const chars = Array.from(input.text);
  const normalized = normalizeStudioGlyphOffsets(input.offsets, chars.length);
  if (!normalized) return null;
  const widths = chars.map((char) => glyphWidth(char, input.fontSize, input.letterSpacing));
  const natural = widths.reduce((sum, width) => sum + width, 0);
  const origin = input.align === "center"
    ? (input.boxWidth - natural) / 2
    : input.align === "right"
      ? input.boxWidth - natural
      : 0;
  let cursor = origin;
  return chars.map((char, index) => {
    const placement = {
      char,
      x: cursor + normalized[index]!.dx,
      y: normalized[index]!.dy === 0 ? 0 : -normalized[index]!.dy,
    };
    cursor += widths[index]!;
    return placement;
  });
}
