/**
 * Brush Studio V6 레시피 정본(canonical) 중복 통합 및 별칭(alias) 매핑 계층.
 *
 * - 기존 저장 문서·링크·테스트가 참조하는 레시피 ID는 100% 하위 호환을 유지한다.
 * - 12슬롯 실행 그래프가 완전히 동일하고 별도 R8 텍스처/런타임 사양이 없는 중복 레시피는
 *   정본 ID 하나로 수렴시키며, 카탈로그 UI 노출 시 중복 노출을 차단한다.
 * - `BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS`(R8 height-combine 그레인)로 실행 결과가
 *   구분되는 텍스처 프리셋은 의도적 구분으로 명시 기록한다.
 */

export interface BrushStudioV6DuplicateAliasEntry {
  readonly aliasId: string;
  readonly canonicalId: string;
  readonly reason: string;
}

/**
 * 12슬롯 그래프가 완전히 동일하고 별도 텍스처·런타임 사양이 없는 중복 레시피의 정본 매핑.
 * UI 카탈로그에서는 alias ID를 숨기고 정본 ID 하나만 노출하며,
 * 기존 저장 문서·URL·검색 쿼리의 alias ID는 정본으로 해석한다.
 */
export const BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_ENTRIES: readonly BrushStudioV6DuplicateAliasEntry[] =
  Object.freeze([
    Object.freeze({
      aliasId: "v7-split-raking-impasto",
      canonicalId: "v7-split-fan-oil",
      reason:
        "12슬롯 실행 그래프(motion-brush-inertia · carrier-webgpu-ribbon · tip-round-sdf · "
        + "surface-v7-canvas-heavy · deposit-oil · pickup-pigment-reservoir · pigment-open-km · "
        + "physics-bristle+split-merge+height · finish-directional-relief)가 완전 동일하며 "
        + "별도 텍스처 사양 없이 스칼라 굵기·부조 수치만 다름.",
    }),
    Object.freeze({
      aliasId: "mixbox-oil-pastel-film",
      canonicalId: "mixbox-pastel-smudge",
      reason:
        "12슬롯 실행 그래프(motion-adaptive-ema · carrier-libmypaint-dabs · tip-krita-dual · "
        + "surface-printmaking · deposit-dry · pickup-krita-smudge · pigment-mixbox · "
        + "physics-dry-contact · finish-grain)가 완전 동일하며 굵기·불투명도 스칼라만 다름.",
    }),
  ]);

export const BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_TO_CANONICAL: Readonly<Record<string, string>> =
  Object.freeze(
    Object.fromEntries(
      BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_ENTRIES.map((entry) => [
        entry.aliasId,
        entry.canonicalId,
      ]),
    ),
  );

/**
 * 별칭(alias) 또는 정본 레시피 ID를 정본 V6 레시피 ID로 해석한다.
 */
export function resolveCanonicalBrushStudioV6RecipeId(recipeId: string): string {
  return BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_TO_CANONICAL[recipeId] ?? recipeId;
}
