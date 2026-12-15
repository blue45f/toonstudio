/** 촬영과 카드가 같은 칸을 가리키도록 헤어 카탈로그의 순서를 명시한다. */
const HAIR_SHEET = {
  columns: 6, rows: 3,
  ids: [
    "hair:original", "hair:none", "hair:short", "hair:pixie", "hair:bob",
    "hair:wolf", "hair:long", "hair:wavy", "hair:hime", "hair:ponytail",
    "hair:twintail", "hair:half-up", "hair:bun", "hair:braid", "hair:twin-braid",
    "hair:comma", "hair:crop", "hair:quiff",
  ],
} as const;

export const CHARACTER_HAIR_SHEETS = {
  "hair-front": HAIR_SHEET,
  "hair-profile": HAIR_SHEET,
  "hair-back": HAIR_SHEET,
} as const;

export type CharacterHairView = keyof typeof CHARACTER_HAIR_SHEETS;

export function characterHairView(camera: unknown): CharacterHairView {
  return camera === "hairBack" ? "hair-back" : camera === "hairProfile" ? "hair-profile" : "hair-front";
}
