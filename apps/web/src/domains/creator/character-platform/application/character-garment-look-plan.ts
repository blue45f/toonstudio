/**
 * 캐릭터 문서 V3 `look.garments`(G09)와 편집기 장착 상태 사이의 투영 · 적용 계획. 순수 함수다.
 *
 * - 투영: 카드에 없는 이너·품·원단·원본 색과 옷의 영역 값을 문서로 옮긴다.
 * - 적용: 문서 값을 편집기에 되돌릴 때 바뀌는 슬롯만 패치한다. 문서의 영역 값은 그 슬롯에 **같은 옷**을 입었을
 *   때만 적용한다(다른 옷이면 영역 구성이 다르다). 문서에 없는 슬롯의 영역 값은 지운다 — 되돌리기 · 가져오기가
 *   이전 값을 남기지 않게 한다.
 */
import {
  characterGarmentLookKey,
  normalizeGarmentHex,
  sanitizeCharacterGarmentLook,
  sanitizeCostumeRegionStyles,
  sanitizeGarmentRegionStyles,
  type CharacterGarmentLookV3,
  type CharacterGarmentSlot,
  type GarmentRegionStyles,
} from "../../contracts/character-document/character-garment-look";
import {
  applyWardrobeItemSelection, createWardrobeEquip, wardrobeFabricById, wardrobeItemById,
  WARDROBE_FIT_MAX, WARDROBE_FIT_MIN, WARDROBE_SLOTS,
} from "../../vrm/studio-vrm-wardrobe";

import type { CharacterApplyStep, CharacterHostSnapshot } from "../sculpt-workspace/character-sculpt-contract";

import type { CostumeState } from "../../vrm/studio-vrm-costume";
import type { WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";

export type CharacterWardrobeChange =
  | { readonly itemId: string | null }
  | { readonly color: string }
  | { readonly fit: number };

/** 원고의 상의 카드는 바깥 옷을 가리킨다. 마지막 옷을 벗으면 가려진 원본 색을 다시 표시한다. */
export function planCharacterWardrobeChange(
  before: WardrobeState, slot: WardrobeSlot, edit: CharacterWardrobeChange, originals: CharacterHostSnapshot["customColors"] = {},
) {
  const current = before[slot];
  let layers: WardrobeState;
  if ("itemId" in edit) {
    if ((current?.itemId ?? null) === edit.itemId) return null;
    const item = edit.itemId !== null ? wardrobeItemById(edit.itemId) : null;
    if (edit.itemId !== null && (item?.slot !== slot || item.catalogStatus !== "selectable")) {
      throw new Error("선택한 층에 입힐 수 없는 옷이에요.");
    }
    layers = applyWardrobeItemSelection(before, slot, edit.itemId);
  } else {
    if (!current) throw new Error("먼저 옷을 골라 주세요.");
    if ("color" in edit) {
      if (!/^#[0-9a-f]{6}$/iu.test(edit.color)) throw new Error("여섯 자리 색상 코드를 확인해 주세요.");
      const color = edit.color.toLowerCase();
      if (current.color === color) return null;
      layers = { ...before, [slot]: { ...current, color } };
    } else {
      if (!Number.isFinite(edit.fit) || edit.fit < WARDROBE_FIT_MIN || edit.fit > WARDROBE_FIT_MAX) {
        throw new Error("옷의 품을 조절할 수 있는 범위를 확인해 주세요.");
      }
      if (current.fit === edit.fit) return null;
      layers = { ...before, [slot]: { ...current, fit: edit.fit } };
    }
  }

  const steps: CharacterApplyStep[] = [];
  const colors: Partial<Record<"top" | "bottom" | "shoes", string | null>> = {};
  for (const key of ["top", "bottom", "shoes"] as const) {
    const oldSlot = key === "top" && before.outer ? "outer" : key;
    const nextSlot = key === "top" && layers.outer ? "outer" : key;
    const previous = before[oldSlot], next = layers[nextSlot];
    if (previous === next) continue;
    if (previous?.itemId !== next?.itemId) {
      if (previous) steps.push({ kind: "wardrobe-equip", slot: oldSlot, itemId: null });
      if (next) steps.push({ kind: "wardrobe-equip", slot: nextSlot, itemId: next.itemId, color: next.color });
    }
    if (previous?.color !== next?.color || previous?.itemId !== next?.itemId) {
      colors[key] = next?.color ?? normalizeGarmentHex(key === "top" ? originals.tops : key === "bottom" ? originals.bottoms : null);
    }
  }
  return { layers, steps, colors };
}

export function projectCharacterGarmentLook(
  wardrobe: WardrobeState | null | undefined,
  costume: Partial<CostumeState> | null | undefined,
  originals: CharacterHostSnapshot["customColors"] = {},
): CharacterGarmentLookV3 | undefined {
  const slots: Partial<Record<WardrobeSlot, CharacterGarmentSlot>> = {};
  for (const slot of WARDROBE_SLOTS) {
    const equip = wardrobe?.[slot];
    if (!equip) continue;
    const { itemId, color, fit, fitMode, fabricId, regions } = equip;
    const inner = slot === "top" && wardrobe?.outer;
    const originalColor = slot === "bottom" ? originals.bottoms : slot === "shoes" || inner ? undefined : originals.tops;
    const tailored = fit !== 1 || fitMode !== "auto" || fabricId !== wardrobeItemById(itemId)?.defaultFabricId;
    if (regions || inner || originalColor || tailored) slots[slot] = {
      itemId, regions: regions ?? {}, ...(inner ? { innerColor: color } : {}), ...(originalColor ? { originalColor } : {}),
      ...(tailored ? { tailoring: { fit, fitMode, fabricId } } : {}),
    };
  }
  return sanitizeCharacterGarmentLook({ slots, costume: costume?.regions ?? {} });
}

/** 대표 카드로 먼저 옷을 고른 뒤, 그 옷에 저장한 맞춤과 겉옷 아래의 상의를 복원한다. */
export function characterWardrobeFromCards(
  cards: CharacterHostSnapshot["wardrobe"], look: CharacterGarmentLookV3 | undefined, restoreInner = true,
): WardrobeState {
  const layers: WardrobeState = {};
  for (const slot of WARDROBE_SLOTS) {
    const saved = look?.slots[slot];
    const inner = restoreInner && slot === "top" && cards.outer && saved?.innerColor;
    const worn = cards[slot] ?? (inner && saved ? { itemId: saved.itemId, color: inner } : undefined);
    if (!worn) continue;
    const def = wardrobeItemById(worn.itemId);
    const base = createWardrobeEquip(worn.itemId);
    if (!base || def?.slot !== slot || (inner && (def.catalogStatus !== "selectable" || (worn.itemId === "dress" && cards.bottom)))) continue;
    const detail = saved?.itemId === worn.itemId ? saved : undefined;
    const sizing = detail?.tailoring;
    const fabric = sizing && wardrobeFabricById(sizing.fabricId);
    layers[slot] = {
      ...base, color: worn.color,
      ...(sizing && fabric ? { fit: sizing.fit, fitMode: sizing.fitMode, fabricId: fabric.id } : {}),
      ...(detail && Object.keys(detail.regions).length ? { regions: detail.regions } : {}),
    };
  }
  return layers;
}

/** 대표 카드가 일치해도 안쪽 상의나 품은 다를 수 있다. 알 수 없는 다른 옷에는 손대지 않는다. */
export function planCharacterWardrobeRestore(current: WardrobeState, desired: WardrobeState): WardrobeState | null {
  const next = { ...current };
  let changed = false;
  for (const slot of WARDROBE_SLOTS) {
    const worn = current[slot], target = desired[slot];
    const inner = slot === "top" && desired.outer && desired.outer.itemId === current.outer?.itemId;
    if (!inner && worn?.itemId !== target?.itemId) continue;
    if (!target) {
      if (worn && inner) { delete next[slot]; changed = true; }
      continue;
    }
    if (worn?.itemId === target.itemId && worn.color === target.color && worn.fit === target.fit
      && worn.fitMode === target.fitMode && worn.fabricId === target.fabricId) continue;
    next[slot] = target;
    changed = true;
  }
  return changed ? next : null;
}

export interface CharacterGarmentLookApplyPlan {
  readonly wardrobe: readonly { readonly slot: WardrobeSlot; readonly regions: GarmentRegionStyles | undefined }[];
  /** 바꿀 원본 의상 상태. 바꿀 게 없으면 null. */
  readonly costume: CostumeState | null;
}

/** 문서 값과 편집기 상태가 같으면(키 비교) 빈 계획이다. */
export function planCharacterGarmentLookApply(
  target: CharacterGarmentLookV3 | undefined,
  wardrobe: WardrobeState | null | undefined,
  costume: CostumeState | null | undefined,
): CharacterGarmentLookApplyPlan {
  const look = sanitizeCharacterGarmentLook(target);
  const patches: { slot: WardrobeSlot; regions: GarmentRegionStyles | undefined }[] = [];
  for (const slot of WARDROBE_SLOTS) {
    const equip = wardrobe?.[slot];
    if (!equip) continue;
    const entry = look?.slots[slot];
    const desired = entry && entry.itemId === equip.itemId ? sanitizeGarmentRegionStyles(entry.regions) : undefined;
    const current = sanitizeGarmentRegionStyles(equip.regions);
    if (characterGarmentLookKey(desired ? { slots: { [slot]: { itemId: equip.itemId, regions: desired } }, costume: {} } : undefined)
      === characterGarmentLookKey(current ? { slots: { [slot]: { itemId: equip.itemId, regions: current } }, costume: {} } : undefined)) continue;
    patches.push({ slot, regions: desired });
  }
  const desiredCostume = look?.costume && Object.keys(look.costume).length > 0 ? look.costume : undefined;
  const currentCostume = sanitizeCostumeRegionStyles(costume?.regions);
  const costumeChanged = characterGarmentLookKey(desiredCostume ? { slots: {}, costume: desiredCostume } : undefined)
    !== characterGarmentLookKey(currentCostume ? { slots: {}, costume: currentCostume } : undefined);
  let nextCostume: CostumeState | null = null;
  if (costumeChanged) {
    const base: CostumeState = costume ? { hidden: [...costume.hidden], recolor: { ...costume.recolor } } : { hidden: [], recolor: {} };
    nextCostume = desiredCostume ? { ...base, regions: desiredCostume } : base;
  }
  return { wardrobe: patches, costume: nextCostume };
}
