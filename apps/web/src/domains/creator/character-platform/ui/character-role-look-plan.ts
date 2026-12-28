import { GARMENT_COLOR_REGION_IDS } from "../../contracts/character-document/character-garment-look";
import { applyAvatarForgeBodyPreset, createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { isStudioVrmHairClip } from "../../vrm/studio-vrm-hair-clips";
import { hairClipSide, type HairClipSide } from "../../vrm/studio-vrm-prop-anchors";
import { CHARACTER_BODY_LAYER, characterBodyLayer, writeCharacterBody } from "../application/character-document-body";
import { characterDocumentHair, planCharacterDocumentSteps } from "../application/character-sculpt-document-plan";
import { validateCharacterDocumentV3 } from "../document/character-document-document";
import {
  canEditCharacterAccessories, characterAccessoryEntry, projectCharacterAccessories, readCharacterAccessoryItems,
  validateCharacterAccessoryRestore,
} from "../sculpt-workspace/character-accessory-settings";
import { CHARACTER_ROLE_LOOKS, type CharacterRoleLook } from "../sculpt-workspace/character-role-looks";
import { planCharacterSlotApply } from "../sculpt-workspace/character-sculpt-apply-plan";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { matchesCharacterShaperPatch } from "../sculpt-workspace/character-sculpt-custom-quality";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterApplyStep, CharacterCapabilityProfile, CharacterHostSnapshot } from "../sculpt-workspace/character-sculpt-contract";

type OutfitSlot = "top" | "bottom" | "shoes";
const outfitSlots: readonly OutfitSlot[] = ["top", "bottom", "shoes"];
const roleAccessoryPrefix = "role-look:";
const roleAccessories = new Set(CHARACTER_ROLE_LOOKS.map(look => characterAccessoryEntry(look.accessory.propId)?.id));

export function canApplyCharacterRoleLook(host: StudioVrmPoserHost, profile: CharacterCapabilityProfile) {
  return profile.status === "ready" && profile.humanoid && profile.wardrobeMetricsReady && Boolean(host.avatarForgeState)
    && canEditCharacterAccessories(host, profile.propsReady)
    && typeof host.handleAvatarForgeChange === "function" && typeof host.setCustomColors === "function"
    && typeof host.equipWardrobeItem === "function" && typeof host.setWardrobeState === "function"
    && typeof host.updateWardrobeEquip === "function" && typeof host.updateCostume === "function";
}

/** 직접 꽂은 핀만 자리를 차지한다. 배역이 발급한 핀은 재적용 때 재사용하거나 교체한다. */
export function characterRoleAccessoryPlacement(document: CharacterDocumentV3, look: CharacterRoleLook): {
  readonly clipSide?: HairClipSide;
  readonly issue?: "clips-full" | "invalid";
} {
  if (!isStudioVrmHairClip(look.accessory.propId)) return {};
  const occupied = new Set<HairClipSide>();
  for (const selection of document.recipe.accessories) {
    const apply = findCharacterSlotEntry(selection.entryId)?.apply;
    if (apply?.kind !== "prop" || !isStudioVrmHairClip(apply.propId)) continue;
    if (!Object.keys(selection.overrides ?? {}).length) {
      occupied.add("left");
      continue;
    }
    try {
      for (const item of readCharacterAccessoryItems(selection)) {
        if (item.uid.startsWith(roleAccessoryPrefix)) continue;
        const side = hairClipSide(item);
        if (side) occupied.add(side);
      }
    } catch {
      return { issue: "invalid" };
    }
  }
  if (!occupied.has("left")) return { clipSide: "left" };
  if (!occupied.has("right")) return { clipSide: "right" };
  return { issue: "clips-full" };
}

function palette(look: CharacterRoleLook, profile: CharacterCapabilityProfile) {
  return {
    skin: look.skin, hairBase: look.hair.baseColor, hairTip: look.hair.tipColor,
    ...(profile.irisTintable ? { iris: look.iris } : {}),
    top: look.top.color, bottom: look.bottom.color, shoes: look.shoes.color,
  };
}

function roleBody(document: CharacterDocumentV3, look: CharacterRoleLook) {
  const current = document.deformation.layers.find(layer => layer.layerId === CHARACTER_BODY_LAYER);
  const forge = applyAvatarForgeBodyPreset(createAvatarForgeState(), look.body);
  // 현재 리그에서 재생하지 않는 골반 너비 메타데이터는 원고에 있던 값만 보존한다.
  const width = current?.kind === "proportion" ? current.measurements.legacyHipWidth : undefined;
  if (width === undefined) delete forge.legacyHipWidth;
  else forge.legacyHipWidth = width;
  return forge;
}

/** 직접 착용한 소품은 같은 종류라도 남긴다. 배역 카드를 통해 새로 발급한 인스턴스만 다음 배역에서 벗긴다. */
function withoutPreviousCostumeProps(document: CharacterDocumentV3, keep: string) {
  const accessories = document.recipe.accessories.flatMap(selection => {
    if (selection.entryId === keep || !roleAccessories.has(selection.entryId) || !Object.keys(selection.overrides ?? {}).length) return [selection];
    const items = readCharacterAccessoryItems(selection);
    const remaining = items.filter(item => !item.uid.startsWith(roleAccessoryPrefix));
    if (items.length === remaining.length) return [selection];
    return remaining.length ? projectCharacterAccessories([selection], remaining) : [];
  });
  return { ...document, recipe: { ...document.recipe, accessories } };
}

export function matchesCharacterRoleLook(
  document: CharacterDocumentV3, profile: CharacterCapabilityProfile, snapshot: CharacterHostSnapshot, look: CharacterRoleLook,
) {
  if (snapshot.bodyPresetId !== look.body || snapshot.hairStyle !== look.hair.style
    || !matchesCharacterShaperPatch(snapshot.forgeFace, look.face)
    || !matchesCharacterShaperPatch(document.look.colors, palette(look, profile))
    || !matchesCharacterShaperPatch(characterDocumentHair(document), look.hair)) return false;
  const body = document.deformation.layers.find(layer => layer.layerId === CHARACTER_BODY_LAYER);
  const desired = characterBodyLayer(roleBody(document, look));
  if (body?.kind !== "proportion" || !body.enabled || !matchesCharacterShaperPatch(body.measurements, desired.measurements)) return false;
  const accessoryId = characterAccessoryEntry(look.accessory.propId)?.id;
  const accessory = document.recipe.accessories.find(item => item.entryId === accessoryId);
  if (!accessory) return false;
  if (Object.keys(accessory.overrides ?? {}).length) {
    try {
      if (readCharacterAccessoryItems(accessory)
        .some(item => item.uid.startsWith(roleAccessoryPrefix) && item.color !== look.accessory.color)) return false;
    } catch {
      // 복원할 수 없는 외부 장식은 선택됨으로 표시하지 않는다. 실제 변경은 아래 검증에서 막는다.
      return false;
    }
  }
  const oppositeSlot = look.top.slot === "outer" ? "top" : "outer";
  if (document.look.garments?.slots[oppositeSlot]) return false;
  return outfitSlots.every(slot => {
    const item = look[slot];
    const region = document.look.garments?.slots[slot === "top" ? look.top.slot : slot];
    return document.recipe.slots[slot]?.entryId === `${slot}:${item.itemId}`
      && region?.itemId === item.itemId && GARMENT_COLOR_REGION_IDS.every(id =>
        !region.regions[id]?.pattern && region.regions[id]?.color === item.regions[id]?.color);
  });
}

/** 포즈·표정·손 소품·원본 의상 채색은 그대로 두고, 한 번의 문서 명령에 필요한 값만 계산한다. */
export function planCharacterRoleLook(
  document: CharacterDocumentV3, profile: CharacterCapabilityProfile, snapshot: CharacterHostSnapshot,
  host: StudioVrmPoserHost, look: CharacterRoleLook,
): CharacterDocumentV3 {
  const accessory = characterAccessoryEntry(look.accessory.propId);
  if (!canApplyCharacterRoleLook(host, profile) || !accessory) throw new Error("현재 모델에 배역 의상을 입힐 수 없어요.");
  const { clipSide, issue } = characterRoleAccessoryPlacement(document, look);
  if (issue === "clips-full") throw new Error("양쪽에 머리핀이 있어요. 한쪽 핀을 빼고 다시 시도해 주세요.");
  if (issue === "invalid") throw new Error("원고에 저장된 머리핀 위치를 확인해 주세요.");
  const base = withoutPreviousCostumeProps(document, accessory.id);
  const steps: CharacterApplyStep[] = [
    { kind: "forge-face", face: look.face },
    { kind: "forge-hair", hair: { ...look.hair, accentMode: undefined, accentColor: undefined } },
  ];
  for (const slot of outfitSlots) {
    const item = look[slot];
    const entry = findCharacterSlotEntry(`${slot}:${item.itemId}`);
    if (entry?.apply.kind !== "wardrobe" || entry.apply.slot !== (slot === "top" ? look.top.slot : slot)) {
      throw new Error("배역에 맞는 의상을 찾지 못했어요.");
    }
    const plan = planCharacterSlotApply(entry, profile, { snapshot, handSide: snapshot.handSide });
    if (plan.availability.status !== "available") throw new Error("모델의 의상 치수를 확인해 주세요.");
    steps.push(...plan.steps);
  }
  const equipped = base.recipe.accessories.some(selection => selection.entryId === accessory.id);
  if (!equipped) steps.push({ kind: "prop-add", ...look.accessory, ...(clipSide ? { clipSide } : {}) });
  const dressed = planCharacterDocumentSteps(base, profile, snapshot.handSide, steps, palette(look, profile));
  // 배역의 부위별 배색을 입혀도 같은 옷의 맞춤과 모델 원본 색은 그대로 둔다.
  const garments = { ...dressed.look.garments?.slots };
  delete garments[look.top.slot === "outer" ? "top" : "outer"];
  for (const key of outfitSlots) {
    const slot = key === "top" ? look.top.slot : key;
    garments[slot] = { ...garments[slot], itemId: look[key].itemId, regions: look[key].regions };
  }
  const accessories = dressed.recipe.accessories.map(selection => {
    if (selection.entryId !== accessory.id || !Object.keys(selection.overrides ?? {}).length) return selection;
    const items = readCharacterAccessoryItems(selection);
    const marked = items.map(item => {
      if (!equipped) return { ...item, uid: roleAccessoryPrefix + item.uid };
      return item.uid.startsWith(roleAccessoryPrefix) ? { ...item, color: look.accessory.color } : item;
    });
    return projectCharacterAccessories([selection], marked)[0] ?? selection;
  });
  validateCharacterAccessoryRestore(document.recipe.accessories, accessories, host, profile.propsReady);
  return validateCharacterDocumentV3(writeCharacterBody({
    ...dressed,
    recipe: { ...dressed.recipe, accessories },
    look: { ...dressed.look, garments: { slots: garments, costume: dressed.look.garments?.costume ?? {} } },
  }, roleBody(document, look)));
}
