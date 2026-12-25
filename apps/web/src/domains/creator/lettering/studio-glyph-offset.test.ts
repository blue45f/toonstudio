import { describe, expect, it } from "vitest";

import { normalizeStudioGlyphOffsets, STUDIO_GLYPH_OFFSET_LIMIT } from "./studio-glyph-offset";

// 옮긴 글자를 줄 위에 놓는 계산은 studio-line-layout.test.ts가 확인한다.
describe("glyph offsets", () => {
  it("drops a run that never leaves its place", () => {
    expect(normalizeStudioGlyphOffsets([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }], 2)).toBeUndefined();
  });

  it("clamps the distance", () => {
    expect(normalizeStudioGlyphOffsets([{ dx: 400, dy: -400 }], 1)).toEqual([
      { dx: STUDIO_GLYPH_OFFSET_LIMIT, dy: -STUDIO_GLYPH_OFFSET_LIMIT },
    ]);
  });
});
