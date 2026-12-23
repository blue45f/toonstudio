/** 겹치는 브러시의 ID를 대표 브러시의 ID로 바꾸는 표. */

import {
  BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_ENTRIES,
  resolveCanonicalBrushStudioV6RecipeId,
} from "./stroke-sandbox/brush-studio-recipe-dedupe";
import { isStudioV6BrushCatalogId, studioV6BrushCatalogId, studioV6RecipeIdFromCatalogId } from "./studio-brush-id";

export interface StudioBrushCatalogAliasEntry {
  readonly aliasId: string;
  readonly canonicalId: string;
  readonly scope: "v6-exact-slot" | "cross-catalog-duplicate";
  readonly reason: string;
}

/**
 * 아티스트 라이브러리에서 중복 노출되던 브러시를 단일 정본 ID로 통합하는 매핑표.
 * - 품질 검증 대표(`STUDIO_DEFAULT_QUALITY_BRUSH_CATALOG_ITEMS`)가 존재하는 경우 대표를 정본으로 유지한다.
 * - V6 12슬롯 완전 중복 2건은 V6 정본 레시피로 통합한다.
 */
export const STUDIO_BRUSH_CATALOG_ALIAS_ENTRIES: readonly StudioBrushCatalogAliasEntry[] =
  Object.freeze([
    ...BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_ENTRIES.map((entry) =>
      Object.freeze({
        aliasId: studioV6BrushCatalogId(entry.aliasId),
        canonicalId: studioV6BrushCatalogId(entry.canonicalId),
        scope: "v6-exact-slot" as const,
        reason: entry.reason,
      }),
    ),
    Object.freeze({
      aliasId: "v6:zipper-teeth",
      canonicalId: "material-zipper-teeth",
      scope: "cross-catalog-duplicate" as const,
      reason:
        "품질 검증 대표 material-zipper-teeth(엇갈린 지퍼 이빨)와 동일 의상 장식 기능을 "
        + "중복 노출 — 기본 라이브러리에서는 대표 1종만 노출하고 V6 레시피 ID는 별칭으로 유지.",
    }),
    Object.freeze({
      aliasId: "v6:hatching-crosshatch",
      canonicalId: "web-cross-hatch-pen",
      scope: "cross-catalog-duplicate" as const,
      reason:
        "품질 검증 대표·서브툴 팔레트 대표 web-cross-hatch-pen(교차 해칭 펜)과 교차 해칭 기능 중복.",
    }),
    Object.freeze({
      aliasId: "cross-hatch",
      canonicalId: "web-cross-hatch-pen",
      scope: "cross-catalog-duplicate" as const,
      reason:
        "확장 카탈로그 cross-hatch(교차 해칭)가 품질 검증 대표 web-cross-hatch-pen과 동일 기능 중복.",
    }),
    Object.freeze({
      aliasId: "oil--knife-edge",
      canonicalId: "palette-knife-edge",
      scope: "cross-catalog-duplicate" as const,
      reason:
        "확장 카탈로그 oil--knife-edge(유화 · 팔레트 나이프)가 품질 검증 대표 palette-knife-edge와 동일 기능 중복.",
    }),
  ]);

export const STUDIO_BRUSH_CATALOG_ALIAS_TO_CANONICAL: Readonly<Record<string, string>> =
  Object.freeze(
    Object.fromEntries(
      STUDIO_BRUSH_CATALOG_ALIAS_ENTRIES.map((entry) => [
        entry.aliasId,
        entry.canonicalId,
      ]),
    ),
  );

/**
 * 별칭/레거시 카탈로그 ID를 정본 카탈로그 ID로 해석한다.
 */
export function resolveCanonicalStudioBrushCatalogId(catalogId: string): string {
  const direct = STUDIO_BRUSH_CATALOG_ALIAS_TO_CANONICAL[catalogId];
  if (direct) return direct;
  if (isStudioV6BrushCatalogId(catalogId)) {
    const recipeId = studioV6RecipeIdFromCatalogId(catalogId);
    if (recipeId) {
      const canonicalRecipeId = resolveCanonicalBrushStudioV6RecipeId(recipeId);
      if (canonicalRecipeId !== recipeId) {
        return studioV6BrushCatalogId(canonicalRecipeId);
      }
    }
  }
  return catalogId;
}
