/**
 * 파츠 묶음 프리셋의 체크리스트(G12) — 묶음에 담을 수 있는 파츠와, 각 파츠가 담는 슬롯 · 펜선 범위.
 *
 * 레시피 슬롯이 있는 파츠(눈 · 코 · 입 · 헤어 · 의상 …)는 그 슬롯의 선택 · 세부 조절 · 색을 담는다.
 * 눈썹 · 눈가 주름 · 볼 · 이마는 슬롯이 없는 펜선 전용 파츠다. 「파츠에 그린 펜선 포함」을 켜야 의미가 있다.
 * 예: 「눈 + 눈썹 + 눈가 주름」 묶음은 눈 슬롯 선택과 세 영역 위의 펜선을 함께 담는다.
 */
import type { CharacterSlotKind } from "../../character-shaper/character-shaper-contract";

type CharacterPresetPartId =
  | "face-shape" | "eyes" | "irises" | "eye-creases" | "brows" | "nose" | "mouth" | "cheeks" | "forehead" | "ears"
  | "hair" | "top" | "bottom" | "shoes" | "accessory";

export interface CharacterPresetPartDefinition {
  readonly id: CharacterPresetPartId;
  readonly label: string;
  readonly group: "face" | "hair" | "outfit";
  /** 담을 레시피 슬롯. 없으면 펜선 전용 파츠다. */
  readonly slot?: CharacterSlotKind;
  /** 담을 펜선의 파츠 키(`characterInkPartKey`). `accessory:*` 는 모든 액세서리 인스턴스다. */
  readonly inkKeys: readonly string[];
}

const PART_DEFINITIONS: readonly CharacterPresetPartDefinition[] = [
  { id: "face-shape", label: "얼굴형", group: "face", slot: "face-shape", inkKeys: ["face:face"] },
  { id: "eyes", label: "눈", group: "face", slot: "eyes", inkKeys: ["face:eyes"] },
  { id: "irises", label: "눈동자", group: "face", slot: "irises", inkKeys: [] },
  { id: "eye-creases", label: "눈가 주름", group: "face", inkKeys: ["face:eye-creases"] },
  { id: "brows", label: "눈썹", group: "face", inkKeys: ["face:brows"] },
  { id: "nose", label: "코", group: "face", slot: "nose", inkKeys: ["face:nose"] },
  { id: "mouth", label: "입", group: "face", slot: "mouth", inkKeys: ["face:mouth"] },
  { id: "cheeks", label: "볼", group: "face", inkKeys: ["face:cheeks"] },
  { id: "forehead", label: "이마", group: "face", inkKeys: ["face:forehead"] },
  { id: "ears", label: "귀", group: "face", slot: "ears", inkKeys: ["face:ears"] },
  { id: "hair", label: "헤어", group: "hair", slot: "hair", inkKeys: ["hair"] },
  { id: "top", label: "상의", group: "outfit", slot: "top", inkKeys: ["garment:top"] },
  { id: "bottom", label: "하의", group: "outfit", slot: "bottom", inkKeys: ["garment:bottom"] },
  { id: "shoes", label: "신발", group: "outfit", slot: "shoes", inkKeys: ["garment:shoes"] },
  { id: "accessory", label: "액세서리", group: "outfit", slot: "accessory", inkKeys: ["accessory:*"] },
];

export const CHARACTER_PRESET_PARTS: readonly CharacterPresetPartDefinition[] = Object.freeze(
  PART_DEFINITIONS.map((part) => Object.freeze({ ...part, inkKeys: Object.freeze([...part.inkKeys]) })),
);

const PARTS_BY_ID: ReadonlyMap<string, CharacterPresetPartDefinition> = new Map(CHARACTER_PRESET_PARTS.map((part) => [part.id, part]));

export function characterPresetPartById(id: string): CharacterPresetPartDefinition | undefined {
  return PARTS_BY_ID.get(id);
}

/** 고른 파츠가 담는 펜선 파츠 키(중복 없이, 체크리스트 순서). */
export function characterPresetInkKeysForParts(partIds: readonly string[]): readonly string[] {
  const keys: string[] = [];
  for (const part of CHARACTER_PRESET_PARTS) {
    if (!partIds.includes(part.id)) continue;
    for (const key of part.inkKeys) if (!keys.includes(key)) keys.push(key);
  }
  return Object.freeze(keys);
}

/** 펜선 파츠 키가 고른 파츠에 들어가는지(`accessory:*` 는 모든 액세서리). */
export function characterPresetPartCoversInkKey(part: CharacterPresetPartDefinition, key: string): boolean {
  return part.inkKeys.includes(key) || (part.inkKeys.includes("accessory:*") && key.startsWith("accessory:"));
}

/** 고른 파츠 이름을 화면에 보일 순서로 잇는다(예: "눈 · 눈썹 · 눈가 주름"). */
export function describeCharacterPresetParts(partIds: readonly string[]): string {
  return CHARACTER_PRESET_PARTS.filter((part) => partIds.includes(part.id)).map((part) => part.label).join(" · ");
}
