import { isStudioVrmHairClip } from "../../vrm/studio-vrm-hair-clips";
import { HAIR_CLIP_ANCHORS, hairClipSide, type HairClipSide } from "../../vrm/studio-vrm-prop-anchors";
import { insertStudioVrmProp, updateStudioVrmProp, withoutReplacedHairClips } from "../../vrm/studio-vrm-prop-placement";
import { isStudioVrmPropSelectable } from "../../vrm/studio-vrm-prop-quality-policy";
import {
  createPropInstance, inspectVrmPropsDocumentForProjection, paintedVrmPropOriginalId,
  paintedVrmPropRevisionId, serializeVrmProps, VRM_PROPS_VERSION,
} from "../../vrm/studio-vrm-props";
import { keepHandSelectionOnAccessoryRestore } from "./character-saved-hand-props";
import { findCharacterSlotEntry, listCharacterSlotEntries } from "./character-sculpt-catalog";

import type { CharacterSlotSelectionV2 } from "../document/character-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { PropInstance } from "../../vrm/studio-vrm-props";
import type { CharacterApplyStep } from "./character-sculpt-contract";

export type CharacterAccessoryEdit =
  | { readonly kind: "color"; readonly color: string }
  | { readonly kind: "scale"; readonly scale: number }
  | { readonly kind: "clip-side"; readonly side: HairClipSide }
  | { readonly kind: "remove" };

type Selection = CharacterSlotSelectionV2;
type PropStep = Extract<CharacterApplyStep, { kind: "prop-add" }>;

// 같은 카드를 여러 개 착용할 수 있다. 원고의 단일 값 override에는 기존 소품 직렬화 형식을 그대로 담는다.
const ACCESSORY_INSTANCES = "accessory.instances";

// 카드로 새로 붙인 장식은 첫 적용 때만 선택한다. 이력 재생이나 저장한 원고에는 선택 의도를 남기지 않는다.
const pendingAccessorySelections = new WeakSet<Selection>();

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
  const placed = step.color ? { ...item, color: step.color } : item;
  if (step.clipSide === undefined) return placed;
  return { ...placed, ...accessoryPatch(placed, { kind: "clip-side", side: step.clipSide }) };
}

function replaceOccupiedClips(selections: Selection[], placed: PropInstance): Selection[] {
  const side = hairClipSide(placed);
  if (!side) return selections;
  return selections.flatMap(selection => {
    const apply = findCharacterSlotEntry(selection.entryId)?.apply;
    if (apply?.kind !== "prop" || !isStudioVrmHairClip(apply.propId)) return [selection];
    // 개별 보정이 없는 카드는 카탈로그 기본 소켓인 왼쪽 관자놀이에 착용한다.
    if (!Object.keys(selection.overrides ?? {}).length) return side === "left" ? [] : [selection];
    const items = readCharacterAccessoryItems(selection);
    const kept = withoutReplacedHairClips(items, placed);
    if (kept.length === items.length) return [selection];
    return kept.length ? [withInstances(selection, [...kept])] : [];
  });
}

export function addCharacterAccessory(selections: Selection[], selection: Selection, step: PropStep): Selection[] {
  const item = createCharacterProp(step);
  const added = withInstances(selection, [item]);
  pendingAccessorySelections.add(added);
  return [...replaceOccupiedClips(selections, item), added];
}

function accessoryPatch(active: PropInstance, edit: Exclude<CharacterAccessoryEdit, { kind: "remove" }>): Partial<PropInstance> | null {
  if (edit.kind === "clip-side") {
    const current = hairClipSide(active);
    if (!current || !active.rig || !Object.hasOwn(HAIR_CLIP_ANCHORS, edit.side)) throw new Error("머리에 장착한 머리핀을 선택해 주세요.");
    return current === edit.side ? null : { rig: { ...active.rig, anchorId: HAIR_CLIP_ANCHORS[edit.side] } };
  }
  if (edit.kind === "color") return active.color === edit.color ? null : { color: edit.color };
  if ((active.rig?.deltaScale ?? active.scale) === edit.scale) return null;
  return active.rig ? { rig: { ...active.rig, deltaScale: edit.scale } } : { scale: edit.scale };
}

export function editCharacterAccessory(selections: readonly Selection[], item: PropInstance, edit: CharacterAccessoryEdit) {
  const entry = characterAccessoryEntry(item.propId);
  const selected = selections.find(selection => selection.entryId === entry?.id);
  if (!selected) throw new Error("원고에 남아 있는 액세서리를 선택해 주세요.");
  const instances = readCharacterAccessoryItems(selected);
  const active = instances.find(candidate => candidate.uid === item.uid && candidate.propId === item.propId);
  if (!active) throw new Error("액세서리를 다시 선택해 주세요.");
  const patch = edit.kind === "remove" ? null : accessoryPatch(active, edit);
  if (!patch && edit.kind !== "remove") return [...selections];
  const changed = patch ? { ...active, ...patch } : null;
  const next = instances.flatMap(candidate => candidate !== active ? [candidate] : changed ? [changed] : []);
  const updated = selections.flatMap(selection => selection !== selected ? [selection] : next.length ? [withInstances(selected, next)] : []);
  return changed && edit.kind === "clip-side" ? replaceOccupiedClips(updated, changed) : updated;
}

/** 독립 작업실도 현재 인스턴스에서 변경분만 만들고, 실제로 변경할 때만 이력을 남긴다. */
export function commitHostAccessory(
  host: StudioVrmPoserHost, item: PropInstance, edit: CharacterAccessoryEdit,
  commit: (apply: () => boolean) => void = apply => apply(),
) {
  const items: readonly PropInstance[] = host.vrmPropItems ?? [];
  const active = items.find(candidate => candidate.uid === item.uid && candidate.propId === item.propId);
  if (!active) return { ok: false, reason: "액세서리를 다시 선택해 주세요." };
  try {
    commit(() => {
      if (edit.kind === "remove") { host.removeVrmProp(active.uid); return true; }
      const patch = accessoryPatch(active, edit);
      if (!patch) return false;
      if (typeof host.updateVrmProp === "function" && (edit.kind !== "clip-side" || typeof host.setVrmPropItems !== "function")) {
        host.updateVrmProp(active.uid, patch);
      } else {
        host.setVrmPropItems((all: PropInstance[]) => updateStudioVrmProp(all, active.uid, patch));
        if (edit.kind === "clip-side" && items.some(prop => prop.uid === host.selectedVrmPropUid && hairClipSide(prop) === edit.side)) {
          host.setSelectedVrmPropUid?.(active.uid);
        }
      }
      return true;
    });
    return { ok: true, reason: null };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "액세서리를 변경하지 못했어요." };
  }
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
    const selected = items.find(item => item.uid === host.selectedVrmPropUid);
    const keepHand = !pendingAccessorySelections.has(step.selection) && keepHandSelectionOnAccessoryRestore(items, selected);
    if ((!previous.length && !keepHand) || (selected && previous.includes(selected) && !next.some(item => item.uid === selected.uid))) {
      host.setSelectedVrmPropUid(next[0].uid);
    }
    pendingAccessorySelections.delete(step.selection);
  } else if (step.color || (isStudioVrmHairClip(step.propId) && typeof host.setVrmPropItems === "function")) {
    const instance = createCharacterProp(step);
    host.setVrmPropItems?.((prev: PropInstance[]) => insertStudioVrmProp(prev, instance));
    host.setSelectedVrmPropUid?.(instance.uid);
  } else host.addVrmProp?.(paintedVrmPropRevisionId(step.propId));
}
