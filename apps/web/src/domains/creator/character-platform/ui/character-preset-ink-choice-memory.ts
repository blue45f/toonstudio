/**
 * 프리셋 펜선 처리 선택(G12)의 마지막 값을 이 브라우저에 기억한다. 저장소를 쓸 수 없으면(사생활 보호 모드 ·
 * 막힌 저장소) 기본값으로 읽고 이번 선택만 쓴다. 적용 팝오버를 열 때만 읽는다.
 */
import { CHARACTER_PRESET_INK_CHOICES, type CharacterPresetInkChoice } from "../presets/character-part-preset-ink";

export const CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY = "toonstudio.character.preset-ink-choice";
const DEFAULT_CHOICE: CharacterPresetInkChoice = "replace";

function isChoice(value: unknown): value is CharacterPresetInkChoice {
  return CHARACTER_PRESET_INK_CHOICES.some((choice) => choice === value);
}

export function readCharacterPresetInkChoice(): CharacterPresetInkChoice {
  try {
    const stored = globalThis.localStorage?.getItem(CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY);
    return isChoice(stored) ? stored : DEFAULT_CHOICE;
  } catch {
    return DEFAULT_CHOICE;
  }
}

export function rememberCharacterPresetInkChoice(choice: CharacterPresetInkChoice): void {
  try {
    globalThis.localStorage?.setItem(CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY, choice);
  } catch {
    // 기억하지 못해도 적용은 그대로 한다.
  }
}
