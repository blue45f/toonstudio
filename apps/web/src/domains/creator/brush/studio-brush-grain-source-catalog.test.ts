import { describe, expect, it, vi } from "vitest";

import { STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS } from "./studio-brush-grain-tile";
import { bakeStudioBrushPatternTileBytes, bakeStudioPaperMediaTileBytes } from "./studio-brush-grain-tile-fields";
import { STUDIO_BRUSH_GRAIN_SOURCES } from "./studio-brush-grain-source-catalog";
import { normalizeStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

vi.mock("./studio-brush-grain-tile-fields", async (importOriginal) => {
  const original = await importOriginal<typeof import("./studio-brush-grain-tile-fields")>();
  return {
    ...original,
    bakeStudioBrushPatternTileBytes: vi.fn(original.bakeStudioBrushPatternTileBytes),
    bakeStudioPaperMediaTileBytes: vi.fn(original.bakeStudioPaperMediaTileBytes),
  };
});

describe("고를 수 있는 질감 목록", () => {
  it("종이 여섯 장과 무늬 네 가지를 타일 이름 순서 그대로 보인다", () => {
    expect(STUDIO_BRUSH_GRAIN_SOURCES.map((entry) => entry.id)).toEqual(STUDIO_BRUSH_BUILTIN_GRAIN_TILE_IDS);
    // «캔버스 직조»는 종이에도 무늬에도 있어 무늬 이름에 머리말을 붙여 가른다.
    expect(STUDIO_BRUSH_GRAIN_SOURCES.map((entry) => entry.label)).toEqual([
      "수채 황목", "수채 세목", "켄트지", "캔버스 직조", "신문지", "판화지",
      "패턴 · 거친 노이즈", "패턴 · 종이 섬유", "패턴 · 캔버스 직조", "패턴 · 망점 도트",
    ]);
    for (const entry of STUDIO_BRUSH_GRAIN_SOURCES) expect(entry.description).not.toBe("");
  });

  it("고른 질감은 이름만 적히고 정규화를 거쳐도 그대로다", () => {
    for (const { id, tile } of STUDIO_BRUSH_GRAIN_SOURCES) {
      expect(tile).toEqual({ kind: "builtin", id });
      expect(normalizeStudioBrushGrainSettings({ amount: 0.6, tile }).tile).toEqual(tile);
    }
  });

  it("목록을 읽고 고르는 것만으로 그림을 굽지 않는다", () => {
    expect(STUDIO_BRUSH_GRAIN_SOURCES).toHaveLength(10);
    expect(bakeStudioPaperMediaTileBytes).not.toHaveBeenCalled();
    expect(bakeStudioBrushPatternTileBytes).not.toHaveBeenCalled();
  });
});
