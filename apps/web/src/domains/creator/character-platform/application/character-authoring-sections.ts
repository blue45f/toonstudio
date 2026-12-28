import type { CharacterDocumentV3 } from "../document/character-document-document";

const sections: readonly (keyof CharacterDocumentV3)[] = [
  "model", "compatibility", "topology", "recipe", "deformation", "groom", "look", "expression", "pose",
  "surfacePaint", "surfaceInk", "geometryStrokes", "linkedLayers", "camera", "output", "runtimeRequirements", "sourceReceipts",
];

export function sameValue(left: unknown, right: unknown): boolean {
  return Object.is(left, right) || JSON.stringify(left) === JSON.stringify(right);
}

export function operationSections(before: CharacterDocumentV3, after: CharacterDocumentV3): readonly string[] {
  return Object.freeze(sections.filter((section) => {
    if (section === "surfaceInk" && before.surfaceInk.version === after.surfaceInk.version
      && before.surfaceInk.layers === after.surfaceInk.layers) return false;
    return !sameValue(before[section], after[section]);
  }));
}

// 정점과 재질의 색만 바꾸는 입력이다. 커트·길이·원본 모발 표시 등 나머지 값은 모두 비교한다.
const hairPigments = new Set([
  "hair.baseColor", "hair.tipColor", "hair.shadowColor", "hair.accentColor",
  "hair.gradientPosition", "hair.gradientSoftness",
]);
const sectionTints = new Set(["hair.frontTint", "hair.sideTint", "hair.backTint"]);

function inkRecipe(recipe: CharacterDocumentV3["recipe"]) {
  const hair = recipe.slots.hair;
  if (!hair?.overrides) return recipe;
  // 부분 염색을 처음 켜거나 끄면 composeHairSections가 가닥 순서를 바꿀 수 있다.
  const shape = Object.entries(hair.overrides).filter(([key]) => !hairPigments.has(key))
    .map(([key, value]) => sectionTints.has(key) && typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
      ? [key] : [key, value]);
  const overrides = shape.length ? shape : undefined;
  return { ...recipe, slots: { ...recipe.slots, hair: { ...hair, overrides } } };
}

export function characterSurfaceInkProjectionKey(document: CharacterDocumentV3): string {
  if (!document.surfaceInk.layers.length) return "";
  return JSON.stringify([document.documentId, inkRecipe(document.recipe), document.deformation]);
}

function inkLook(look: CharacterDocumentV3["look"]) {
  // 의상 색과 무늬는 파츠 자체가 교체될 수 있어 기존 투영 경로를 유지한다.
  return { ...look, colors: { ...look.colors, skin: undefined, iris: undefined, hairBase: undefined, hairTip: undefined } };
}

/**
 * 매 드래그 때 전체 문서를 검증하면 새 배열이 생긴다. 검증을 통과한 같은 배우의 불변 데이터끼리만
 * 명령이 이미 비교한 결과를 재사용해 무관한 편집 때문에 렌더러가 이전 메시를 버리지 않게 한다.
 */
export function reuseCharacterRenderInputs(
  before: CharacterDocumentV3, after: CharacterDocumentV3, changed: readonly string[],
): CharacterDocumentV3 {
  if (before === after || changed.includes("model") || changed.includes("topology")) return after;
  const changedShape = changed.includes("recipe") || changed.includes("deformation");
  const rebindScalp = changedShape && after.groom.groups.some((group) =>
    group.guides.some((guide) => guide.points.some((point) => point.surfaceAnchor)));
  // 같은 지점의 펜선도 얼굴 표정에 따라 다시 투영해야 한다. 자세만 바뀌면 이미 연결된 뼈를 따라간다.
  const changedLook = changed.includes("look");
  const projectInk = after.surfaceInk.layers.length > 0 && (
    changed.includes("deformation") || changed.includes("expression") || changed.includes("surfacePaint")
    || (changed.includes("recipe") && !sameValue(inkRecipe(before.recipe), inkRecipe(after.recipe)))
    || (changedLook && !sameValue(inkLook(before.look), inkLook(after.look))));
  const look = !changedLook && !(changedShape && after.look.materialOverrides.length) ? before.look : Object.freeze({
    ...after.look,
    materialOverrides: !changedLook || sameValue(before.look.materialOverrides, after.look.materialOverrides)
      ? before.look.materialOverrides : after.look.materialOverrides,
  });
  return Object.freeze({
    ...after,
    look,
    groom: rebindScalp || changed.includes("groom") ? after.groom : before.groom,
    geometryStrokes: changed.includes("geometryStrokes") ? after.geometryStrokes : before.geometryStrokes,
    surfaceInk: projectInk || changed.includes("surfaceInk") ? after.surfaceInk : before.surfaceInk,
  });
}
