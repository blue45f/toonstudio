// 한국어와 영어 자막의 같은 문장이 끝난 뒤 멈춘다. 원본을 하나만 열어 재탐색에서도 버퍼를 공유한다.
export const TAKES = [
  { start: 59, end: 69, ko: "인물과 세계관", en: "Story & cast" },
  { start: 119, end: 130, ko: "펜과 레이어", en: "Pens & layers" },
  { start: 190, end: 199, ko: "컷과 말풍선", en: "Panels & dialogue" },
  { start: 247, end: 257, ko: "3D 구도", en: "3D camera" },
  { start: 449, end: 458, ko: "수정 요청", en: "Review notes" },
  { start: 535, end: 545, ko: "내보내기", en: "Export" },
] as const;

export const HOME_DEMOS = { draw: TAKES[1], review: TAKES[4], export: TAKES[5] } as const;
export type TourScene = (typeof TAKES)[number];
export type OpenHomeDemo = (clip: TourScene, source: HTMLButtonElement) => void;
