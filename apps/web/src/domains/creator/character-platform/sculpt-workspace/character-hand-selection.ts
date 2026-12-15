import type { CharacterHandSide, CharacterRecipe } from "./character-sculpt-contract";

type Hands = NonNullable<CharacterRecipe["handPoses"]>;

/** 양손을 편집할 때 양쪽이 다르면 아직 같은 동작을 고르지 않은 상태다. */
export function selectedHandEntry(hands: Hands, side: CharacterHandSide): string | null {
  if (side === "both") return hands.left === hands.right ? hands.left ?? null : null;
  return hands[side] ?? null;
}

function entryOnSide(recipe: CharacterRecipe, side: "left" | "right"): string | null {
  if (recipe.handPoses !== undefined) return recipe.handPoses[side] ?? null;
  // 양손별 기록이 없는 원고는 불러오기와 같은 규칙으로 앞서 지정한 쪽에만 적용한다.
  return recipe.handSide === "both" || recipe.handSide === side ? recipe.slots["hand-pose"] : null;
}

/** 조절 중인 손을 바꾸는 것과 실제 포즈를 바꾸는 것을 구분한다. */
export function sameHandEntries(a: CharacterRecipe, b: CharacterRecipe): boolean {
  return entryOnSide(a, "left") === entryOnSide(b, "left") && entryOnSide(a, "right") === entryOnSide(b, "right");
}
