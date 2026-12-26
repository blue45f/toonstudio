import { CHARACTER_PRESET_PARTS, type CharacterPresetPartDefinition } from "../presets/character-part-preset-bundle";
import type { CharacterPartPreset, CharacterPresetScope } from "../presets/character-part-preset";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

type Copy = (ko: string, en: string) => string;
export const presetNoticeCopy: Copy = (ko, en) => translateBilingualPair("CharacterPresetNotice", ko, en);
export const presetNotice = (ko: string, en: string, values: Readonly<Record<string, string | number>> = {}) =>
  formatI18nTemplate(presetNoticeCopy(ko, en), values);
const PARTS_EN: Readonly<Record<CharacterPresetPartDefinition["id"], string>> = {
  "face-shape": "Face shape", eyes: "Eyes", irises: "Irises", "eye-creases": "Eye creases",
  brows: "Eyebrows", nose: "Nose", mouth: "Mouth", cheeks: "Cheeks", forehead: "Forehead",
  ears: "Ears", hair: "Hair", top: "Top", bottom: "Bottom", shoes: "Shoes", accessory: "Accessories",
};

export function presetPartLabel(bt: Copy, part: CharacterPresetPartDefinition): string {
  return bt(part.label, PARTS_EN[part.id]);
}

export function presetPartsLabel(bt: Copy, ids: readonly string[]): string {
  return CHARACTER_PRESET_PARTS.filter(part => ids.includes(part.id)).map(part => presetPartLabel(bt, part)).join(" · ");
}

export function presetScopeLabel(bt: Copy, scope: CharacterPresetScope): string {
  switch (scope) {
    case "personal": return bt("나만", "Only me");
    case "project": return bt("이 프로젝트", "This project");
    case "team": return bt("팀", "Team");
  }
}

export function presetStrokeLabel(bt: Copy, count: number): string {
  return formatI18nTemplate(bt("펜선 {count}획", count === 1 ? "{count} ink stroke" : "{count} ink strokes"), { count });
}

export function presetTypeLabel(bt: Copy, preset: CharacterPartPreset): string {
  if (preset.kind === "bundle") return presetPartsLabel(bt, preset.payload.parts ?? []) || bt("묶음", "Bundle");
  const part = CHARACTER_PRESET_PARTS.find(item => item.slot === preset.payload.slot && item.slot !== undefined);
  if (part) return presetPartLabel(bt, part);
  // Only authored enum values are registered with the translator, not imported names.
  switch (preset.payload.slot ?? preset.kind) {
    case "body": return bt("몸", "Body");
    case "hand-pose": return bt("손 포즈", "Hand pose");
    case "pose": return bt("포즈", "Pose");
    case "slot": return bt("슬롯", "Slot");
    case "palette": return bt("팔레트", "Palette");
    case "outfit": return bt("의상", "Outfit");
    case "expression": return bt("표정", "Expression");
    case "partial-pose": return bt("부분 포즈", "Partial pose");
    case "full-pose": return bt("전체 포즈", "Full pose");
    case "hand-grip": return bt("손 그립", "Hand grip");
    case "character-variant": return bt("캐릭터 변형", "Character variant");
    case "camera-shot": return bt("카메라 구도", "Camera shot");
    default: return preset.payload.slot ?? preset.kind;
  }
}

export function presetStoreErrorLabel(bt: Copy, message: string): string {
  // Do not register arbitrary storage/driver error details as i18n source.
  switch (message) {
    case "프리셋 SQLite 저장소를 사용하지 못했어요.": return bt("프리셋 SQLite 저장소를 사용하지 못했어요.", "Could not access the preset SQLite store.");
    case "저장된 캐릭터 프리셋 데이터가 허용 크기를 넘었어요.": return bt("저장된 캐릭터 프리셋 데이터가 허용 크기를 넘었어요.", "Saved character preset data exceeds the size limit.");
    case "저장된 캐릭터 프리셋 목록이 올바르지 않아요.": return bt("저장된 캐릭터 프리셋 목록이 올바르지 않아요.", "The saved character preset list is invalid.");
    case "일부 캐릭터 프리셋 형식이 올바르지 않아요.": return bt("일부 캐릭터 프리셋 형식이 올바르지 않아요.", "Some character presets have an invalid format.");
    case "프리셋 저장 공간이 가득 찼어요. 사용하지 않는 프리셋을 삭제해 주세요.": return bt("프리셋 저장 공간이 가득 찼어요. 사용하지 않는 프리셋을 삭제해 주세요.", "Preset storage is full. Delete unused presets.");
    case "프리셋 이름과 식별자가 필요해요.": return bt("프리셋 이름과 식별자가 필요해요.", "A preset name and ID are required.");
    case "파츠 프리셋에는 슬롯이 필요해요.": return bt("파츠 프리셋에는 슬롯이 필요해요.", "A part preset needs a slot.");
    case "고른 파츠에 담을 선택이나 펜선이 없어요.": return bt("고른 파츠에 담을 선택이나 펜선이 없어요.", "The selected parts have no selections or ink to save.");
    case "캐릭터 프리셋 형식이 올바르지 않아요.": return bt("캐릭터 프리셋 형식이 올바르지 않아요.", "The character preset format is invalid.");
    case "프리셋 목록 형식이 올바르지 않아요.": return bt("프리셋 목록 형식이 올바르지 않아요.", "The preset list format is invalid.");
    case "프리셋을 저장하지 못했어요.": return bt("프리셋을 저장하지 못했어요.", "Could not save the preset.");
    case "프리셋 저장에 실패했어요.": return bt("프리셋 저장에 실패했어요.", "Could not save the presets.");
    default: return message;
  }
}
