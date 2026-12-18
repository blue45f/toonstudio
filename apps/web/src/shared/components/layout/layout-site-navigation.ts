/**
 * 일반 셸 탐색: 1024px부터 노트북 폭에 맞는 상단 탐색을 사용한다.
 * 주 메뉴·전체 메뉴·지연 로드 자리·본문 안전 여백은 같은 경계에서 전환한다.
 * 편집기 Workspace의 독립적인 768px 경계에는 적용하지 않는다.
 * CSS 미디어와 Tailwind 정적 클래스는 layout-token-contract의 교차 검사로 이 값과 맞춘다.
 */
export const LAYOUT_SITE_NAVIGATION = {
  desktopMin: "1024px",
  mobileMax: "1023px",
  mobileQuery: "(max-width: 1023px)",
} as const;
