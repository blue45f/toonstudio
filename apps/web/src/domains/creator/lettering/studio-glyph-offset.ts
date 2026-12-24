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
