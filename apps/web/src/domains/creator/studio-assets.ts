// 창작 스튜디오 "쉽게 만들기" 프리셋 — 컷 레이아웃 템플릿·말풍선 종류·만화 효과·배경.
// 라이선스 이슈 없는 자체 벡터/텍스트 프리셋만 사용(외부 아트 에셋 없음).

import { STUDIO_CANVAS_WIDTH } from "./canvas/studio-canvas-constants";

export const CANVAS_W = STUDIO_CANVAS_WIDTH;

export type BubbleVariant =
  | "speech"
  | "double"
  | "thought"
  | "shout"
  | "box"
  | "whisper"
  | "scared"
  | "system"
  | "heart"
  | "phone"
  | "angry"
  | "explosive"
  | "cloud-soft"
  | "digital-code"
  | "sparkle-magical"
  | "comic-narrative";
export const BUBBLE_VARIANTS: { id: BubbleVariant; label: string; hint: string }[] = [
  { id: "speech", label: "말하기", hint: "기본 대사" },
  { id: "double", label: "이어 말하기", hint: "긴 대사·시간차" },
  { id: "thought", label: "생각", hint: "속마음·독백" },
  { id: "shout", label: "외침", hint: "큰 소리·충격" },
  { id: "whisper", label: "속삭임", hint: "작은 목소리" },
  { id: "scared", label: "소심·공포", hint: "떨림·불안" },
  { id: "system", label: "상태창", hint: "퀘스트·알림" },
  { id: "heart", label: "러블리", hint: "호감·설렘" },
  { id: "phone", label: "메신저", hint: "채팅·문자" },
  { id: "angry", label: "격앙", hint: "분노·절규" },
  { id: "box", label: "내레이션", hint: "시간·장소 설명" },
  { id: "explosive", label: "임팩트 폭발", hint: "격렬한 액션 충격" },
  { id: "cloud-soft", label: "몽환 구름", hint: "꿈결·회상 독백" },
  { id: "digital-code", label: "SF 디지털", hint: "게임·홀로그램 통신" },
  { id: "sparkle-magical", label: "마법 반짝이", hint: "마법·신비로운 대사" },
  { id: "comic-narrative", label: "만화 해설 띠", hint: "상단 긴 내레이션 띠" },
];

// 만화 효과 이모지(스티커).
export const EFFECT_EMOJIS = [
  "💢", "💦", "🌟", "💕", "💥", "😱", "🔥", "⚡", "😤", "💧", "❗", "❓", "💤", "🎶", "👊", "🌀",
  "⭐", "🌸", "💬", "🗯️", "💭", "☀️", "🌙", "💫", "💘", "🎉", "📢", "⚠️", "🔮", "💡",
];

// ── 에셋 피커 검색(효과·배경 씬 메뉴) ──────────────────────────
// 라벨 부분일치(대소문자 무시·공백 트림)로 에셋 목록을 거른다. 빈 검색어는 원본 그대로.
export function filterAssetsByLabel<T extends { label: string }>(assets: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return assets;
  return assets.filter((asset) => asset.label.toLowerCase().includes(q));
}

// 장르 섹션 배열을 같은 규칙으로 거르고, 결과가 빈 섹션은 숨긴다(배경 씬 메뉴용).
export function filterBgSceneSections<T extends { label: string }>(
  sections: { genre: string; scenes: T[] }[],
  query: string
): { genre: string; scenes: T[] }[] {
  if (!query.trim()) return sections;
  return sections
    .map((section) => ({ ...section, scenes: filterAssetsByLabel(section.scenes, query) }))
    .filter((section) => section.scenes.length > 0);
}
