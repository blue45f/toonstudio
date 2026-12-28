/**
 * 캐릭터 문서 V3 `look.garments`(G09)와 편집기 장착 상태 사이의 투영 · 적용 계획. 순수 함수다.
 *
 * - 투영: 입힌 옷의 영역 값(`WardrobeEquip.regions`)과 원본 의상 영역(`CostumeState.regions`)을 문서로 옮긴다.
 * - 적용: 문서 값을 편집기에 되돌릴 때 바뀌는 슬롯만 패치한다. 문서의 영역 값은 그 슬롯에 **같은 옷**을 입었을
 *   때만 적용한다(다른 옷이면 영역 구성이 다르다). 문서에 없는 슬롯의 영역 값은 지운다 — 되돌리기 · 가져오기가
 *   이전 값을 남기지 않게 한다.
 */
import {
  characterGarmentLookKey,
  sanitizeCharacterGarmentLook,
  sanitizeCostumeRegionStyles,
  sanitizeGarmentRegionStyles,
  type CharacterGarmentLookV3,
  type GarmentRegionStyles,
} from "../../contracts/character-document/character-garment-look";
import {
  applyWardrobeItemSelection, wardrobeItemById, WARDROBE_FIT_MAX, WARDROBE_FIT_MIN, WARDROBE_SLOTS,
} from "../../vrm/studio-vrm-wardrobe";

import type { CharacterApplyStep } from "../sculpt-workspace/character-sculpt-contract";

import type { CostumeState } from "../../vrm/studio-vrm-costume";
import type { WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";

export type CharacterWardrobeChange =
  | { readonly itemId: string | null }
  | { readonly color: string }
  | { readonly fit: number };

/** 원고의 상의 카드는 바깥 옷을 가리키며 안에 입은 옷과 품은 장면의 옷장에 함께 남긴다. */
export function planCharacterWardrobeChange(before: WardrobeState, slot: WardrobeSlot, edit: CharacterWardrobeChange) {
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
    if (previous?.color !== next?.color || previous?.itemId !== next?.itemId) colors[key] = next?.color ?? null;
  }
  return { layers, steps, colors };
}

export function projectCharacterGarmentLook(
  wardrobe: WardrobeState | null | undefined,
  costume: CostumeState | null | undefined,
): CharacterGarmentLookV3 | undefined {
  const slots: Record<string, { itemId: string; regions: GarmentRegionStyles }> = {};
  for (const slot of WARDROBE_SLOTS) {
    const equip = wardrobe?.[slot];
    const regions = sanitizeGarmentRegionStyles(equip?.regions);
    if (equip && regions) slots[slot] = { itemId: equip.itemId, regions };
  }
  return sanitizeCharacterGarmentLook({ slots, costume: costume?.regions ?? {} });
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
    const desired = entry && entry.itemId === equip.itemId ? entry.regions : undefined;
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
