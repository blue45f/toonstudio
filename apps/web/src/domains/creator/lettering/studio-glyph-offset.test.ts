import { describe, expect, it } from "vitest";

import {
  normalizeStudioGlyphOffsets,
  planStudioGlyphOffsetPlacements,
  STUDIO_GLYPH_OFFSET_LIMIT,
} from "./studio-glyph-offset";

describe("glyph offsets", () => {
  it("drops a run that never leaves its place", () => {
    expect(normalizeStudioGlyphOffsets([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }], 2)).toBeUndefined();
    expect(planStudioGlyphOffsetPlacements({
      text: "가나",
      fontSize: 20,
      letterSpacing: 0,
      align: "left",
      boxWidth: 80,
      offsets: [{ dx: 0, dy: 0 }],
    })).toBeNull();
  });

  it("moves only the chosen glyph and keeps the next glyph on the original step", () => {
    const placements = planStudioGlyphOffsetPlacements({
      text: "가나",
      fontSize: 20,
      letterSpacing: 0,
      align: "left",
      boxWidth: 80,
      offsets: [{ dx: 4, dy: 6 }, { dx: 0, dy: 0 }],
    });
    expect(placements).toEqual([
      { char: "가", x: 4, y: -6 },
      { char: "나", x: 20, y: 0 },
    ]);
  });

  it("ignores a line break and clamps the distance", () => {
    expect(planStudioGlyphOffsetPlacements({
      text: "가\n나",
      fontSize: 20,
      letterSpacing: 0,
      align: "left",
      boxWidth: 80,
      offsets: [{ dx: 4, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }],
    })).toBeNull();
    expect(normalizeStudioGlyphOffsets([{ dx: 400, dy: -400 }], 1)).toEqual([
      { dx: STUDIO_GLYPH_OFFSET_LIMIT, dy: -STUDIO_GLYPH_OFFSET_LIMIT },
    ]);
  });
});
