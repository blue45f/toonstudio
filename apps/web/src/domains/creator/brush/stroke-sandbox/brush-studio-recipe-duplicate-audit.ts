/** 레시피 목록에서 겹치는 것을 찾고 걸러 낸다. 대표를 정하는 표는 `brush-studio-recipe-dedupe.ts`에 있다. */

import type { BrushStudioV6Program, BrushStudioV6Recipe } from "./brush-studio-engine";
import {
  BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_ENTRIES,
  BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_TO_CANONICAL,
  resolveCanonicalBrushStudioV6RecipeId,
} from "./brush-studio-recipe-dedupe";

export interface BrushStudioV6IntentionalSlotShareEntry {
  readonly baseId: string;
  readonly companionId: string;
  readonly distinction: string;
}

export interface BrushStudioV6SlotDuplicateGroup {
  readonly signature: string;
  readonly recipeIds: readonly string[];
}

/**
 * 기본 상용 허용 라이선스 프로필(`permissive-only`)에서 차단되는 구형 Mixbox 레시피와
 * 동일한 매체 역할을 수행하는 상용 안전 정본 레시피(7밴드 분광 KM7 · 코어 · 토폴로지) 매핑.
 * 저장 문서 마이그레이션 및 상용 카탈로그 필터링의 기준표로 사용한다.
 */
export const BRUSH_STUDIO_V6_COMMERCIAL_REPLACEMENT_MAP: Readonly<Record<string, string>> =
  Object.freeze({
    "mixbox-oil-bristle": "km7-oil-impasto-bristle",
    "mixbox-watercolor-bloom": "km7-watercolor-wet-edge-bloom",
    "mixbox-gouache-dual": "km7-gouache-opaque-flat",
    "mixbox-pastel-smudge": "km7-dry-pastel-chalk",
    "mixbox-oil-pastel-film": "km7-dry-pastel-chalk",
    "mixbox-palette-knife": "impasto-knife",
    "mixbox-wax-resist": "rebelle-capillary-wash",
    "mixbox-neon-wet": "glass-neon-ribbon",
    "mixbox-linen-weave": "linen-dry-bristle",
    "mixbox-alcohol-marker": "alcohol-bloom",
    "mixbox-phyllotaxis-stipple": "phyllotaxis-stipple",
    "mixbox-braided-paint": "braided-cord",
  });

/**
 * 12슬롯 문자열은 같지만 `BRUSH_STUDIO_V6_TEXTURE_RECIPE_SPECS`의 R8 그레인 타일·결합 모드가
 * 별도 바인딩되어 실제 획 질감이 구분되는 의도적 페어 목록.
 */
export const BRUSH_STUDIO_V6_INTENTIONAL_SLOT_SHARES: readonly BrushStudioV6IntentionalSlotShareEntry[] =
  Object.freeze([
    Object.freeze({
      baseId: "eroding-charcoal",
      companionId: "texture-rough-charcoal",
      distinction:
        "texture-rough-charcoal은 R8 height-combine 그레인 타일(charcoal-tooth)이 추가 바인딩됨.",
    }),
    Object.freeze({
      baseId: "oil-hair-mixer",
      companionId: "texture-canvas-oil",
      distinction:
        "texture-canvas-oil은 R8 height-combine 캔버스 직조 타일(canvas-weave)이 추가 바인딩됨.",
    }),
  ]);

const INTENTIONAL_R8_TEXTURE_COMPANION_IDS: ReadonlySet<string> = new Set(
  BRUSH_STUDIO_V6_INTENTIONAL_SLOT_SHARES.map((entry) => entry.companionId),
);

/**
 * 주어진 V6 레시피 ID가 정본으로 흡수된 중복 별칭인지 판별한다.
 */
export function isBrushStudioV6DuplicateAliasId(recipeId: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_TO_CANONICAL,
    recipeId,
  );
}

/**
 * 라이선스 차단 구형 Mixbox 레시피에 대응하는 상용 안전 정본 레시피 ID를 반환한다.
 */
export function resolveBrushStudioV6CommercialReplacementId(recipeId: string): string | null {
  return BRUSH_STUDIO_V6_COMMERCIAL_REPLACEMENT_MAP[recipeId] ?? null;
}

/**
 * 정본 레시피 ID에 흡수된 별칭 ID 목록을 반환한다.
 */
export function listBrushStudioV6AliasIdsForCanonical(canonicalId: string): readonly string[] {
  return Object.freeze(
    BRUSH_STUDIO_V6_EXACT_SLOT_ALIAS_ENTRIES.filter((entry) => entry.canonicalId === canonicalId)
      .map((entry) => entry.aliasId),
  );
}

/**
 * 프로그램의 12슬롯 실행 서명을 계산한다.
 * R8 텍스처 결합 사양이 별도로 연결된 레시피는 텍스처 구분자를 서명에 포함해 오탐을 방지한다.
 */
export function brushStudioV6ExecutionSignature(
  program: Pick<BrushStudioV6Program, "id" | "slots">,
  hasDedicatedR8TextureSpec = INTENTIONAL_R8_TEXTURE_COMPANION_IDS.has(program.id),
): string {
  const { slots } = program;
  return [
    slots.input,
    slots.motion,
    slots.carrier,
    slots.tip,
    slots.surface,
    slots.deposition,
    slots.pickup,
    slots.pigment,
    [...slots.physics].sort().join("+"),
    slots.pattern,
    [...slots.finish].sort().join("+"),
    slots.output,
    hasDedicatedR8TextureSpec ? `r8-texture:${program.id}` : "r8-texture:none",
  ].join("|");
}

/**
 * 레시피 목록에서 중복 별칭을 제거해 정본 목록만 반환한다.
 * `excludeCommercialSuperseded: true`를 넘기면 상용 KM7/코어 정본으로 대체된 구형 Mixbox 중복도 함께 제외한다.
 */
export function dedupeBrushStudioV6Recipes<T extends { readonly id: string }>(
  recipes: readonly T[],
  options: { readonly excludeCommercialSuperseded?: boolean } = {},
): readonly T[] {
  const seenCanonicalIds = new Set<string>();
  const result: T[] = [];
  for (const recipe of recipes) {
    if (isBrushStudioV6DuplicateAliasId(recipe.id)) continue;
    if (
      options.excludeCommercialSuperseded
      && resolveBrushStudioV6CommercialReplacementId(recipe.id) !== null
    ) {
      continue;
    }
    const canonicalId = resolveCanonicalBrushStudioV6RecipeId(recipe.id);
    if (seenCanonicalIds.has(canonicalId)) continue;
    seenCanonicalIds.add(canonicalId);
    result.push(recipe);
  }
  return Object.freeze(result);
}

/**
 * 전달된 V6 레시피 집합에서 실행 서명이 완전히 겹치는 중복 그룹을 감사한다.
 * 정본 레시피 목록(`BRUSH_STUDIO_V6_CANONICAL_RECIPES`)에서는 반환 배열이 반드시 비어 있어야 한다.
 */
export function auditBrushStudioV6ExactSlotDuplicates(
  recipes: readonly BrushStudioV6Recipe[],
  r8TextureRecipeIds?: ReadonlySet<string>,
): readonly BrushStudioV6SlotDuplicateGroup[] {
  const bySignature = new Map<string, string[]>();
  for (const recipe of recipes) {
    const program = recipe.create();
    const hasTexture = r8TextureRecipeIds
      ? r8TextureRecipeIds.has(recipe.id)
      : INTENTIONAL_R8_TEXTURE_COMPANION_IDS.has(recipe.id);
    const sig = brushStudioV6ExecutionSignature(program, hasTexture);
    const bucket = bySignature.get(sig) ?? [];
    bucket.push(recipe.id);
    bySignature.set(sig, bucket);
  }
  const collisions: BrushStudioV6SlotDuplicateGroup[] = [];
  for (const [signature, recipeIds] of bySignature) {
    if (recipeIds.length > 1) {
      collisions.push(Object.freeze({ signature, recipeIds: Object.freeze(recipeIds) }));
    }
  }
  return Object.freeze(collisions);
}
