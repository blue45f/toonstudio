import { isStudioVrmPropSelectable } from "../vrm/studio-vrm-prop-quality-policy";
import {
  createPropInstance, inspectVrmPropsDocumentForProjection, paintedVrmPropOriginalId,
  paintedVrmPropRevisionId, serializeVrmProps, VRM_PROPS_VERSION,
} from "../vrm/studio-vrm-props";
import { findCharacterSlotEntry, listCharacterSlotEntries } from "./character-shaper-catalog";

import type { CharacterSlotSelectionV2 } from "../character-platform/document/character-document-v2";
import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";
import type { PropInstance } from "../vrm/studio-vrm-props";
import type { CharacterApplyStep } from "./character-shaper-contract";

export type CharacterAccessoryEdit =
  | { readonly kind: "color"; readonly color: string }
  | { readonly kind: "scale"; readonly scale: number }
  | { readonly kind: "remove" };

type Selection = CharacterSlotSelectionV2;
type PropStep = Extract<CharacterApplyStep, { kind: "prop-add" }>;

// 같은 카드를 여러 개 착용할 수 있다. 원고의 단일 값 override에는 기존 소품 직렬화 형식을 그대로 담는다.
const ACCESSORY_INSTANCES = "accessory.instances";

export function characterAccessoryEntry(propId: string) {
  const original = paintedVrmPropOriginalId(propId);
  return listCharacterSlotEntries("accessory").find(entry => entry.apply.kind === "prop" && entry.apply.propId === original);
}

function accessoryPropId(selection: Selection): string {
  const entry = findCharacterSlotEntry(selection.entryId);
  if (entry?.slot !== "accessory" || entry.apply.kind !== "prop") throw new Error("액세서리 카드를 찾지 못했어요.");
  return entry.apply.propId;
}

function inspectInstances(selection: Selection, raw: unknown) {
  const propId = accessoryPropId(selection);
  const result = inspectVrmPropsDocumentForProjection(raw);
  if (result.status !== "ready" || result.sourceVersion !== VRM_PROPS_VERSION || result.document.items.length === 0
    || result.document.items.some(item => paintedVrmPropOriginalId(item.propId) !== propId)) {
    throw new Error("액세서리의 종류·색상·크기 또는 부착 위치를 확인해 주세요.");
  }
  return result.document;
}

export function readCharacterAccessoryItems(selection: Selection): readonly PropInstance[] {
  const encoded = selection.overrides?.[ACCESSORY_INSTANCES];
  if (typeof encoded !== "string" || Object.keys(selection.overrides ?? {}).length !== 1) {
    throw new Error("지원하지 않는 액세서리 설정이에요.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(encoded);
  } catch {
    throw new Error("액세서리 설정을 읽지 못했어요.");
  }
  return inspectInstances(selection, raw).items;
}

function withInstances(selection: Selection, items: PropInstance[]): Selection {
  const document = inspectInstances(selection, serializeVrmProps(items));
  return { ...selection, overrides: { [ACCESSORY_INSTANCES]: JSON.stringify(document) } };
}

export function projectCharacterAccessories(selections: readonly Selection[], items: readonly PropInstance[]) {
  return selections.map(selection => {
    const id = accessoryPropId(selection);
    const matches = items.filter(item => paintedVrmPropOriginalId(item.propId) === id);
    return matches.length ? withInstances(selection, matches) : selection;
  });
}

function createCharacterProp(step: PropStep) {
  const revision = paintedVrmPropRevisionId(step.propId);
  // 채색된 개정판은 색을 바꿀 수 없으므로 색을 지정한 카드에는 염색 가능한 원본을 사용한다.
  const item = isStudioVrmPropSelectable(revision) ? createPropInstance(step.color ? step.propId : revision) : null;
  if (!item || (step.color && (item.color === null || !/^#[0-9a-f]{6}$/iu.test(step.color)))) {
    throw new Error("현재 착용할 수 없는 소품 또는 색상이에요.");
  }
  return step.color ? { ...item, color: step.color } : item;
}

export function createCharacterAccessorySelection(selection: Selection, step: PropStep): Selection {
  return withInstances(selection, [createCharacterProp(step)]);
}

export function editCharacterAccessory(selections: readonly Selection[], item: PropInstance, edit: CharacterAccessoryEdit) {
  const entry = characterAccessoryEntry(item.propId);
  const selected = selections.find(selection => selection.entryId === entry?.id);
  if (!selected) throw new Error("원고에 남아 있는 액세서리를 선택해 주세요.");
  const instances = readCharacterAccessoryItems(selected);
  const active = instances.find(candidate => candidate.uid === item.uid && candidate.propId === item.propId);
  if (!active) throw new Error("액세서리를 다시 선택해 주세요.");
  const next = instances.flatMap(candidate => {
    if (candidate !== active) return [candidate];
    if (edit.kind === "remove") return [];
    if (edit.kind === "color") return [{ ...active, color: edit.color }];
    return [active.rig ? { ...active, rig: { ...active.rig, deltaScale: edit.scale } } : { ...active, scale: edit.scale }];
  });
  return selections.flatMap(selection => selection !== selected ? [selection] : next.length ? [withInstances(selected, next)] : []);
}

export function canEditCharacterAccessories(host: StudioVrmPoserHost, propsReady: boolean): boolean {
  return propsReady && typeof host.setVrmPropItems === "function" && typeof host.setSelectedVrmPropUid === "function"
    && typeof host.removeVrmProp === "function";
}

/** 손 소품·귀 등 다른 슬롯의 인스턴스 키를 빼앗는 복원을 호스트 변경 전에 거부한다. */
export function validateCharacterAccessorySteps(steps: readonly CharacterApplyStep[], current: readonly PropInstance[] = []) {
  if (!steps.some(step => step.kind === "prop-add" && step.selection)) return;
  const ids = new Map(current.map(item => [item.uid, paintedVrmPropOriginalId(item.propId)]));
  for (const step of steps) {
    if (step.kind !== "prop-add" || !step.selection) continue;
    for (const item of readCharacterAccessoryItems(step.selection)) {
      if (paintedVrmPropOriginalId(item.propId) !== step.propId || (ids.has(item.uid) && ids.get(item.uid) !== step.propId)) {
        throw new Error("이미 다른 소품이 사용하는 액세서리 식별자예요.");
      }
      ids.set(item.uid, step.propId);
    }
  }
}

function replaceCharacterAccessoryItems(items: readonly PropInstance[], propId: string, next: readonly PropInstance[]) {
  let index = 0;
  const existing = new Set(items.map(item => item.uid));
  const result: PropInstance[] = [];
  for (const item of items) {
    if (paintedVrmPropOriginalId(item.propId) !== propId) result.push(item);
    else if (next[index] && (next[index].uid === item.uid || !existing.has(next[index].uid))) result.push(next[index++]);
  }
  return [...result, ...next.slice(index)];
}

export function characterAccessoriesMatch(current: readonly Selection[], target: readonly Selection[]) {
  const remaining = new Map(current.map(selection => [selection.entryId, selection]));
  if (current.length !== target.length || current.length !== remaining.size) return false;
  for (const selection of target) {
    const previous = remaining.get(selection.entryId);
    if (!previous) return false;
    remaining.delete(selection.entryId);
    if (Object.keys(selection.overrides ?? {}).length === 0) continue;
    if (selection.overrides?.[ACCESSORY_INSTANCES] === previous.overrides?.[ACCESSORY_INSTANCES]
      && typeof previous.overrides?.[ACCESSORY_INSTANCES] === "string" && Object.keys(selection.overrides ?? {}).length === 1) continue;
    const restored = readCharacterAccessoryItems(selection);
    if (!previous.overrides || JSON.stringify(readCharacterAccessoryItems(previous)) !== JSON.stringify(restored)) return false;
  }
  return true;
}

/** 백업이나 외형을 원고로 확정하기 전에 현재 모델에서 재생할 수 있는지 확인한다. */
export function validateCharacterAccessoryRestore(current: readonly Selection[], target: readonly Selection[], host: StudioVrmPoserHost, propsReady: boolean) {
  if (characterAccessoriesMatch(current, target)) return;
  if (!canEditCharacterAccessories(host, propsReady)) throw new Error("이 모델에서는 액세서리를 복원할 수 없어요.");
  if (new Set(target.map(selection => selection.entryId)).size !== target.length) throw new Error("중복된 액세서리 카드가 있어요.");
  const steps = target.map((selection): PropStep => {
    const propId = accessoryPropId(selection);
    if (Object.keys(selection.overrides ?? {}).length) return { kind: "prop-add", propId, selection };
    if (!isStudioVrmPropSelectable(paintedVrmPropRevisionId(propId)) || typeof host.addVrmProp !== "function") {
      throw new Error("현재 착용할 수 없는 액세서리예요.");
    }
    return { kind: "prop-add", propId };
  });
  validateCharacterAccessorySteps(steps, host.vrmPropItems);
}

export function applyCharacterPropAdd(host: StudioVrmPoserHost, step: PropStep) {
  if (step.selection) {
    const next = readCharacterAccessoryItems(step.selection);
    const items: readonly PropInstance[] = host.vrmPropItems ?? [];
    const previous = items.filter(item => paintedVrmPropOriginalId(item.propId) === step.propId);
    host.setVrmPropItems((all: PropInstance[]) => replaceCharacterAccessoryItems(all, step.propId, next));
    if (!previous.length || (previous.some(item => item.uid === host.selectedVrmPropUid) && !next.some(item => item.uid === host.selectedVrmPropUid))) {
      host.setSelectedVrmPropUid(next[0].uid);
    }
  } else if (step.color) {
    const instance = createCharacterProp(step);
    host.setVrmPropItems?.((prev: PropInstance[]) => [...prev, instance]);
    host.setSelectedVrmPropUid?.(instance.uid);
  } else host.addVrmProp?.(paintedVrmPropRevisionId(step.propId));
}
