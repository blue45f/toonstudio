import type { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { createStageSelectionCheck } from "./studio-stage-selection";

/** 같은 이름만 앞에 번호를 붙인다. 숨긴 물체가 다시 나타나도 나머지 번호는 유지한다. */
function distinguishNames<T extends { readonly name: string }>(items: readonly T[]) {
  const occupied = new Set<string>();
  const duplicates = new Map<string, number>();
  for (const { name } of items) {
    if (occupied.has(name)) duplicates.set(name, 0);
    occupied.add(name);
  }
  return items.map(item => {
    let number = duplicates.get(item.name);
    if (number === undefined) return item;
    let name: string;
    do {
      number += 1;
      name = number + ". " + item.name;
    } while (occupied.has(name));
    duplicates.set(item.name, number);
    occupied.add(name);
    return { ...item, name };
  });
}

/** 목록과 조정 도구가 중복 이름의 번호, 잠금, 원고 인물 구분을 똑같이 표시한다. */
export function readStageObjectChoices(h: StudioBg3dSceneAssistantHost, bt: ReturnType<typeof useBilingual>) {
  const choose = h.selectSceneEntity;
  const chooseCharacter = h.setSelectedSharedCharacterElementId;
  const clearObjects = h.setSelectedIds;
  const labels = new Map(h.layerListItems?.map(item => [item.id, item.label]));
  const objects = [
    ...(h.customModels ?? []).map((model, index) => ({
      ...model, name: model.name?.trim() || labels.get(model.id) || bt("모델 " + (index + 1), "Model " + (index + 1)),
    })),
    ...(h.primitives ?? []).map((node, index) => ({
      ...node, name: node.name?.trim() || labels.get(node.id) || bt("도형 " + (index + 1), "Shape " + (index + 1)),
    })),
  ];
  const check = createStageSelectionCheck(objects, h.effectivelyVisibleLayerIds);
  const visible = distinguishNames(objects).flatMap(item => {
    const issue = check(item.id);
    return issue === "hidden" || issue === "stale" ? [] : [{ ...item, locked: issue === "locked" }];
  });
  const cast = chooseCharacter && clearObjects ? h.sharedCharacters ?? [] : [];
  const objectCount = h.selectedIds?.size ?? 0;
  const linked = distinguishNames(cast.map(actor => {
    let id = "linked:" + actor.elementId;
    while (objects.some(node => node.id === id)) id = ":" + id;
    return { id, linkedId: actor.elementId, name: actor.label + bt(" · 원고 인물", " · Linked character"), locked: actor.locked,
      active: !objectCount && h.effectiveSelectedSharedCharacterElementId === actor.elementId,
      choose: () => {
        clearObjects?.(new Set());
        chooseCharacter?.(actor.elementId);
      } };
  }));
  const nodes = [
    ...(choose ? visible.map(node => ({ id: node.id, name: node.name, locked: node.locked,
      active: h.selectedIds?.has(node.id), choose: () => choose(node.id, false) })) : []),
    ...linked,
  ];
  const active = objectCount > 1 ? -1 : nodes.findIndex(node => node.active);
  const count = objectCount || (active >= 0 ? 1 : 0);
  return { choose, chooseCharacter, clearObjects, visible, cast, linked, nodes, active, count, objectCount };
}
