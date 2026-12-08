import { useState } from "react";

import {
  clampStudioGlyphOffset,
  normalizeStudioGlyphOffsets,
  STUDIO_GLYPH_OFFSET_LIMIT,
  type StudioGlyphOffset,
} from "./studio-glyph-offset";

import type { TextEl } from "../studio-element-model";

export function StudioGlyphOffsetControls({
  text,
  onChange,
}: {
  readonly text: TextEl;
  readonly onChange: (offsets: StudioGlyphOffset[] | undefined) => void;
}) {
  const chars = Array.from(text.text);
  const [index, setIndex] = useState(0);
  const blocked = text.vertical === true
    || text.wrapInBox === true
    || text.flowInsideCircle === true
    || text.flowInsideTriangle === true
    || Boolean(text.flowShapeId)
    || text.text.includes("\n")
    || chars.length === 0;
  const safeIndex = Math.min(index, Math.max(0, chars.length - 1));
  const current = text.glyphOffsets?.[safeIndex] ?? { dx: 0, dy: 0 };

  const update = (dx: number, dy: number) => {
    const next = chars.map((_, glyphIndex) => {
      const existing = text.glyphOffsets?.[glyphIndex] ?? { dx: 0, dy: 0 };
      return glyphIndex === safeIndex
        ? { dx: clampStudioGlyphOffset(dx), dy: clampStudioGlyphOffset(dy) }
        : { dx: clampStudioGlyphOffset(existing.dx), dy: clampStudioGlyphOffset(existing.dy) };
    });
    onChange(normalizeStudioGlyphOffsets(next, chars.length));
  };

  return (
    <div className="mt-1 space-y-1">
      <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
        <span>옮길 글자</span>
        <select
          aria-label="옮길 글자"
          disabled={blocked}
          value={String(safeIndex)}
          className="min-h-11 rounded border border-line bg-card px-2 text-xs text-fg disabled:opacity-50"
          onChange={(event) => setIndex(Number(event.currentTarget.value))}
        >
          {chars.map((char, glyphIndex) => (
            <option key={`${glyphIndex}-${char}`} value={glyphIndex}>
              {glyphIndex + 1}. {char}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
        <span>가로</span>
        <input
          type="range"
          min={-STUDIO_GLYPH_OFFSET_LIMIT}
          max={STUDIO_GLYPH_OFFSET_LIMIT}
          aria-label="고른 글자 가로 이동"
          disabled={blocked}
          value={current.dx}
          className="h-11 w-28 accent-accent disabled:opacity-50"
          onChange={(event) => update(Number(event.currentTarget.value), current.dy)}
        />
      </label>
      <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
        <span>세로</span>
        <input
          type="range"
          min={-STUDIO_GLYPH_OFFSET_LIMIT}
          max={STUDIO_GLYPH_OFFSET_LIMIT}
          aria-label="고른 글자 세로 이동"
          disabled={blocked}
          value={current.dy}
          className="h-11 w-28 accent-accent disabled:opacity-50"
          onChange={(event) => update(current.dx, Number(event.currentTarget.value))}
        />
      </label>
    </div>
  );
}
