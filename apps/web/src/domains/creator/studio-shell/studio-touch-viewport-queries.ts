/**
 * 터치 기기 경계 질의. 편집기 진입 그래프(메뉴 카탈로그·기기 안내 채널)가 이 두 문자열만 필요하므로
 * 표면별 터치 계획표(studio-mobile-touch-flow)와 떼어 둔다. 계획표는 이 값을 다시 내보낸다.
 */

/** 좁은 폭 경계: 스튜디오 모바일 레이아웃 분기(useIsMobile)와 같은 1023px. */
export const STUDIO_TOUCH_NARROW_QUERY = "(max-width: 1023px)";
/**
 * 태블릿 가로 경계: 데스크톱 레이아웃 폭(1024px 이상)이지만 주 포인터가 터치인 경우.
 * 이 구간은 모바일 레이아웃도 안내도 없이 데스크톱 크기 대상을 터치로 눌러야 했던 공백이라,
 * 진입 안내만은 띄워 경계를 먼저 알린다. 1366px를 넘는 거친 포인터(대형 터치 모니터 등)는
 * 데스크톱으로 본다 — 그 폭에서는 데스크톱 레이아웃 자체가 동작 범위다.
 */
export const STUDIO_TOUCH_TABLET_QUERY = "(pointer: coarse) and (min-width: 1024px) and (max-width: 1366px)";
