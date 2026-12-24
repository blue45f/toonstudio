import { describe, expect, it } from "vitest";

import { serializeFreehandMedia } from "./studio-svg-export-freehand-media";
import type { ExportCtx, SvgDrawElLike } from "./studio-svg-export-types";

function context(): ExportCtx {
  return {
    defs: [],
    skips: [],
    fonts: new Set(),
    theme: "classic",
    brushTextureAssets: new Map(),
    brushTextureAssetsByAlphaMap: new Map(),
    brushTextureSerializedUtf16Bytes: 0,
    r8EmbeddedRgbaBytes: 0,
    seq: 0,
    lettering: { texts: new Map(), flows: new Map(), shapes: new Map(), bubbles: new Map() },
  };
}

function freehand(fillRule?: SvgDrawElLike["fillRule"]): SvgDrawElLike {
  return {
    id: "cross",
    type: "draw",
    kind: "freehand",
    mode: "pen",
    points: [0, 10, 20, 10, 10, 0, 10, 20],
    stroke: "#222222",
    strokeWidth: 2,
    fill: "#3366cc",
    fillRule,
  };
}

describe("freehand svg fill rule", () => {
  it("writes the stored rule onto a filled freehand path", () => {
    const even = serializeFreehandMedia(context(), freehand("evenodd"), freehand().points, "#222222", 2, "", 1, "pen", "pen", 4, 2);
    const plain = serializeFreehandMedia(context(), freehand(), freehand().points, "#222222", 2, "", 1, "pen", "pen", 4, 2);
    expect(even).toContain('fill-rule="evenodd"');
    expect(plain).toContain('fill-rule="nonzero"');
  });
});
