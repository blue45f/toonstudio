import { describe, expect, it } from "vitest";

import {
  STUDIO_CANONICAL_LIBRARY_BRUSH_CATALOG_ITEMS,
  filterStudioBrushCatalogItems,
  studioBrushCatalogItemById,
} from "../studio-brush-catalog";
import { STUDIO_V6_BRUSH_CATALOG_ITEMS } from "../studio-brush-catalog-brush";
import { studioV6BrushCatalogSelectionBlock } from "../studio-brush-catalog-runtime";
import { studioBrushIconId } from "../studio-brush-icons";
import { materializeStudioBrushCatalogSelection } from "../studio-brush-selection";
import {
  planLiveInkStabilizer,
  runStudioLiveInkStabilizerPlan,
} from "../../live/studio-live-ink-stabilizer-plan";
import {
  BRUSH_STUDIO_V6_FULL_CAPABILITIES,
  BRUSH_STUDIO_V6_RECIPES,
  analyzeBrushStudioV6Program,
  createBrushStudioV6Program,
  normalizeBrushStudioV6Program,
} from "./brush-studio-engine";
import {
  BRUSH_STUDIO_V10_EXTREME_KM38_RECIPE_SEEDS,
  BRUSH_STUDIO_V10_EXTREME_KM38_SPECS,
  findBrushStudioExtremeKm38PresetSpec,
  resolveExtremeBrushStabilizerGraph,
  resolveExtremeKmSpectralBandTier,
} from "./brush-studio-recipe-catalog-extreme-km38";

const EXPECTED_V10_EXTREME_IDS = [
  "v10-extreme-razor-gpen-ink",
  "v10-extreme-watercolor-clean-wash",
  "v10-extreme-palette-knife-impasto",
] as const;

describe("BRUSH_STUDIO_V10_EXTREME_KM38_RECIPE_SEEDS (05 다음 단계 실전 프리셋 3종 + 자동 폴백)", () => {
  it("웹툰 실전 프리셋 3종이 V6 카탈로그·아티스트 정본 라이브러리·툴바 아이콘·검색에 모두 바인딩된다", () => {
    expect(BRUSH_STUDIO_V10_EXTREME_KM38_SPECS).toHaveLength(3);
    expect(BRUSH_STUDIO_V10_EXTREME_KM38_RECIPE_SEEDS.map((s) => s.id)).toEqual(
      EXPECTED_V10_EXTREME_IDS,
    );

    const v6CatalogById = new Map(STUDIO_V6_BRUSH_CATALOG_ITEMS.map((item) => [item.id, item]));
    const canonicalById = new Map(
      STUDIO_CANONICAL_LIBRARY_BRUSH_CATALOG_ITEMS.map((item) => [item.id, item]),
    );
    const recipeIds = new Set(BRUSH_STUDIO_V6_RECIPES.map((r) => r.id));

    for (const spec of BRUSH_STUDIO_V10_EXTREME_KM38_SPECS) {
      const catalogId = `v6:${spec.id}`;
      expect(recipeIds.has(spec.id)).toBe(true);
      expect(v6CatalogById.has(catalogId)).toBe(true);
      // 12슬롯 중복 접기(dedupeCanonical)에서도 정본으로 살아남아야 함
      expect(canonicalById.has(catalogId)).toBe(true);
      expect(studioBrushCatalogItemById(catalogId)?.name).toBe(spec.labelKo);
      expect(spec.labelEn).not.toMatch(/[가-힣]/u);
      expect(spec.descriptionEn).not.toMatch(/[가-힣]/u);
      expect(findBrushStudioExtremeKm38PresetSpec(catalogId)?.id).toBe(spec.id);

      const searchHits = filterStudioBrushCatalogItems({
        includeV6: true,
        query: spec.labelKo.split(" · ")[0],
      });
      expect(searchHits.some((item) => item.id === catalogId)).toBe(true);
    }

    expect(studioBrushIconId("v6:v10-extreme-razor-gpen-ink")).toBe("pen-line");
    expect(studioBrushIconId("v6:v10-extreme-watercolor-clean-wash")).toBe("droplets");
    expect(studioBrushIconId("v6:v10-extreme-palette-knife-impasto")).toBe("paintbrush");
  });

  it.each(EXPECTED_V10_EXTREME_IDS)(
    "%s 프리셋이 상용 기본 권리 프로필(permissive-only) 무폴백 실체화와 one-euro 라이브 스태빌라이저를 통과한다",
    async (recipeId) => {
      const program = createBrushStudioV6Program(recipeId);
      expect(program.id).toBe(recipeId);
      expect(normalizeBrushStudioV6Program(program)).toEqual(program);

      const analysis = analyzeBrushStudioV6Program(program, BRUSH_STUDIO_V6_FULL_CAPABILITIES);
      expect(analysis.valid).toBe(true);
      expect(analysis.rightsProfile).toBe("commercial-safe");
      expect(analysis.providerPlan.blockedNodeIds).toEqual([]);
      expect(analysis.issues.filter((issue) => issue.severity === "error")).toEqual([]);

      const catalogId = `v6:${recipeId}`;
      expect(studioV6BrushCatalogSelectionBlock(catalogId)).toBeNull();
      const selection = await materializeStudioBrushCatalogSelection(catalogId);
      expect(selection).not.toBeNull();
      expect(selection?.catalogId).toBe(catalogId);

      // Live-ink stabilizer plan routes this preset onto the "one-euro" WASM64 centripetal lane
      const graph = resolveExtremeBrushStabilizerGraph(catalogId);
      expect(graph?.kind).toBe("one-euro");
      const plan = planLiveInkStabilizer({
        stabilizer: graph!,
        brushFamily: recipeId,
        pointRateHz: 240,
        pointerType: "pen",
      });
      expect(plan.status).toBe("selected");
      expect(plan.lane).toBe("one-euro");
      expect(plan.backendId).toBe("one-euro");

      const rawSamples = Array.from({ length: 16 }, (_, idx) => ({
        x: idx * 5,
        y: (idx % 2 === 0 ? 1 : -1) * 0.9,
        tMs: idx * 4.1667,
        pressure: 0.7,
        velocity: 120,
        altitudeDeg: 65,
        azimuthDeg: 25,
      }));
      const smoothed = runStudioLiveInkStabilizerPlan(plan, rawSamples);
      expect(smoothed).toHaveLength(rawSamples.length);
      expect(smoothed[0]?.x).toBe(rawSamples[0]?.x);
      expect(smoothed.at(-1)?.x).toBe(rawSamples.at(-1)?.x);
    },
  );

  it("4096x4096 더티 타일 > 65% 및 GPU p99 > 6.50ms 임계치에서 38-밴드 -> 8-밴드 고속 폴백 및 히스테리시스 복귀가 동작한다", () => {
    const normal = resolveExtremeKmSpectralBandTier({
      dirtyTileCount: 48,
      totalCanvasTiles: 256,
      gpuTimestampP99Ms: 2.1,
    });
    expect(normal.spectralBands).toBe(38);
    expect(normal.fallbackTriggered).toBe(false);

    // 180 / 256 = 70.3% (> 65%) and 6.9ms (> 6.5ms) -> flips to 8-band fast Gaussian quadrature
    const flipped = resolveExtremeKmSpectralBandTier({
      dirtyTileCount: 180,
      totalCanvasTiles: 256,
      gpuTimestampP99Ms: 6.9,
    });
    expect(flipped.spectralBands).toBe(8);
    expect(flipped.fallbackTriggered).toBe(true);
    expect(flipped.reason).toBe("decision-flip-8band-fast-fallback");

    // Hysteresis hold while p99 is still 5.6ms (> 5.0ms recovery floor)
    const held = resolveExtremeKmSpectralBandTier({
      dirtyTileCount: 90,
      totalCanvasTiles: 256,
      gpuTimestampP99Ms: 5.6,
      currentTier: 8,
    });
    expect(held.spectralBands).toBe(8);
    expect(held.reason).toBe("hysteresis-hold-8band");

    // Full recovery once dirty tiles <= 50% and p99 <= 5.0ms
    const recovered = resolveExtremeKmSpectralBandTier({
      dirtyTileCount: 64,
      totalCanvasTiles: 256,
      gpuTimestampP99Ms: 3.4,
      currentTier: 8,
    });
    expect(recovered.spectralBands).toBe(38);
    expect(recovered.fallbackTriggered).toBe(false);
  });
});
