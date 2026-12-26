import type { CharacterDocumentV3 } from "../document/character-document-document";

const sections: readonly (keyof CharacterDocumentV3)[] = [
  "model", "compatibility", "topology", "recipe", "deformation", "groom", "look", "expression", "pose",
  "surfacePaint", "surfaceInk", "geometryStrokes", "linkedLayers", "camera", "output", "runtimeRequirements", "sourceReceipts",
];

export function sameValue(left: unknown, right: unknown): boolean {
  return Object.is(left, right) || JSON.stringify(left) === JSON.stringify(right);
}

export function operationSections(before: CharacterDocumentV3, after: CharacterDocumentV3): readonly string[] {
  return Object.freeze(sections.filter((section) => !sameValue(before[section], after[section])));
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
  const projectInk = after.surfaceInk.layers.length > 0 && (changedShape
    || changed.includes("expression") || changed.includes("look") || changed.includes("surfacePaint"));
  const changedLook = changed.includes("look");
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
