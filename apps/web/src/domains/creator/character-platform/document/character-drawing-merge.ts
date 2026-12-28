import { jsonStructuresEqual as equal } from "../../contracts/studio-vrm-scene-document-normalize";

import type { CharacterDocumentV3 } from "./character-document-document";

function conflict(): never {
  throw new Error("같은 펜선, 헤어 가이드, 홍채색 또는 눈 하이라이트가 보관함에서 바뀌었어요. 원본을 덮지 않았어요. 편집한 캐릭터를 다른 이름으로 저장해 주세요.");
}

function changed<T>(base: T, edit: T, saved: T): T {
  if (equal(base, edit)) return saved;
  if (equal(base, saved) || equal(edit, saved)) return edit;
  return conflict();
}

/** 컷에는 없던 정본의 새 항목을 남긴다. 같은 ID를 양쪽에서 다르게 추가·수정한 경우는 자동으로 덮지 않는다. */
function mergeItems<T extends object>(
  base: readonly T[], edit: readonly T[], saved: readonly T[], id: (value: T) => string,
  merge: (before: T, after: T, current: T) => T = changed,
): readonly T[] {
  if (equal(base, edit)) return saved;
  if (equal(base, saved) || equal(edit, saved)) return edit;
  const index = (items: readonly T[]) => new Map(items.map(item => [id(item), item] as const));
  const previous = index(base), proposed = index(edit), current = index(saved);
  const order = equal(base.map(id), edit.map(id)) ? [...current.keys(), ...proposed.keys()] : [...proposed.keys(), ...current.keys()];
  const result: T[] = [];
  for (const key of new Set(order)) {
    const before = previous.get(key), after = proposed.get(key), latest = current.get(key);
    if (!after) {
      if (latest && !before) result.push(latest);
      else if (latest && !equal(before, latest)) conflict();
    } else if (!latest) {
      if (!equal(before, after)) result.push(after);
    } else if (!before) {
      if (!equal(after, latest)) conflict();
      result.push(latest);
    } else {
      result.push(merge(before, after, latest));
    }
  }
  return result;
}

/** 화면의 컷과 원본 사이에서 사용자가 실제로 편집한 가이드·획·눈 설정만 정본에 반영한다. */
export function mergeCharacterDrawing(base: CharacterDocumentV3, edit: CharacterDocumentV3, saved: CharacterDocumentV3) {
  const groups = mergeItems(base.groom.groups, edit.groom.groups, saved.groom.groups, group => group.groupId, (a, b, c) => {
    if (c.locked && !a.locked && !equal(a, b)) conflict();
    const { guides: before, ...original } = a;
    const { guides: after, ...edited } = b;
    const { guides: latest, ...current } = c;
    return { ...changed(original, edited, current), guides: mergeItems(before, after, latest, guide => guide.guideId) };
  });
  const layers = mergeItems(base.surfaceInk.layers, edit.surfaceInk.layers, saved.surfaceInk.layers, layer => layer.layerId, (a, b, c) => {
    if (c.locked && !a.locked && !equal(a, b)) conflict();
    const { strokes: before, ...original } = a;
    const { strokes: after, ...edited } = b;
    const { strokes: latest, ...current } = c;
    return { ...changed(original, edited, current), strokes: mergeItems(before, after, latest, stroke => stroke.strokeId) };
  });
  return {
    groom: { ...edit.groom, groups }, surfaceInk: { ...edit.surfaceInk, layers },
    irisColor: changed(base.look.colors.iris ?? null, edit.look.colors.iris ?? null, saved.look.colors.iris ?? null),
    eyeHighlight: changed(base.look.eyeHighlight, edit.look.eyeHighlight, saved.look.eyeHighlight),
  };
}
