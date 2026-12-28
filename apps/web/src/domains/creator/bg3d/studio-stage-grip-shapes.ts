/** 가져오기와 장면 편집, 손가락 계산에서 같은 종류의 손 소품만 허용한다. */
const shapes = [
  { id: "meshy-prop-handheld-smartphone", kind: "phone", label: "휴대폰 쥐기", ko: "휴대폰", en: "Phone" },
  { id: "meshy-prop-iced-coffee-cup", kind: "cup", label: "아이스 커피 들기", ko: "아이스 커피", en: "Iced coffee" },
  { id: "webtoon-peony-bouquet", kind: "bouquet", label: "작약 꽃다발 들기", ko: "작약 꽃다발", en: "Peony bouquet" },
  { id: "webtoon-strawberry-gelato", kind: "cone", label: "토끼 젤라토 들기", ko: "토끼 젤라토", en: "Bunny gelato" },
  { id: "ceramic-courier", kind: "satchel", label: "가죽 공구 가방 들기", ko: "가죽 공구 가방", en: "Leather tool bag" },
] as const;

export type StageGripKind = (typeof shapes)[number]["kind"];

export function stageGripShape(assetId?: string) {
  return shapes.find(item => item.id === assetId);
}

export function isStageHandProp(assetId?: string) {
  return Boolean(stageGripShape(assetId));
}
