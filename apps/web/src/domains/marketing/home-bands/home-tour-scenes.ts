// 한국어와 영어 자막의 같은 문장이 끝난 뒤 멈춘다. 원본을 하나만 열어 재탐색에서도 버퍼를 공유한다.
export const TAKES = [
  {
    start: 59, end: 69, ko: "인물과 세계관", en: "Story & cast",
    action: { href: "/studio/assets/characters/new", ko: "캐릭터 만들기", en: "Create a character" },
  },
  {
    start: 119, end: 130, ko: "펜과 레이어", en: "Pens & layers",
    action: { href: "/studio/canvas", ko: "저장 없이 그려 보기", en: "Draw without saving" },
  },
  {
    start: 190, end: 199, ko: "컷과 말풍선", en: "Panels & dialogue",
    action: { href: "/studio/comic", ko: "웹툰 편집기 열기", en: "Open the webtoon editor" },
  },
  {
    start: 247, end: 257, ko: "3D 구도", en: "3D camera",
    action: { href: "/studio/bg3d", ko: "3D 배경 열기", en: "Open 3D backgrounds" },
  },
  {
    start: 449, end: 458, ko: "수정 요청", en: "Review notes",
    action: { href: "/production/projects/sample-project/review", ko: "예시 원고 검수하기", en: "Review a sample episode" },
  },
  {
    start: 535, end: 545, ko: "내보내기", en: "Export",
    action: { href: "/studio/publish", ko: "검수·내보내기 열기", en: "Review and export" },
  },
] as const;

export const HOME_DEMOS = { draw: TAKES[1], review: TAKES[4], export: TAKES[5] } as const;
export type TourScene = (typeof TAKES)[number];
export type OpenHomeDemo = (clip: TourScene, source: HTMLButtonElement) => void;
