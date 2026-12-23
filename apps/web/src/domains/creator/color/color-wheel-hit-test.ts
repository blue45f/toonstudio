/** 색상환에서 누른 조각을 찾는다. 여닫는 규칙은 `color-wheel.ts`에 있다. */

import { COLOR_WHEEL_CANCEL_RADIUS_PX } from "./color-wheel";

/** 중심 데드존 반지름(px) — 이 안에서 포인터를 떼면 선택 없이 팝업이 열린 채 유지된다. */
export const COLOR_WHEEL_INNER_DEADZONE_PX = 22;

/** 스와치를 배치하는 반지름(px) — colorWheelSliceOffset 의 기본 반지름. */
export const COLOR_WHEEL_SWATCH_RADIUS_PX = 88;

/** hitTestColorWheel 의 판정 결과 — 판별 유니언으로 세 구역을 명확히 구분한다. */
export type ColorWheelHit = { kind: "slice"; index: number } | { kind: "none" } | { kind: "cancel" };

/**
 * 슬라이스 index(0..total-1)의 각도(라디안)를 반환한다. 0 = 12시 방향(위쪽), 시계 방향 증가.
 * total <= 0 이면 -PI/2(위쪽)를 반환(호출부가 total 을 먼저 체크하지 않아도 안전한 기본값).
 */
export function colorWheelSliceAngle(index: number, total: number): number {
  if (total <= 0) return -Math.PI / 2;
  return -Math.PI / 2 + (index * (2 * Math.PI)) / total;
}

/** 슬라이스 index 를 휠 중심 기준 (x, y) 오프셋(px)으로 변환 — DOM 오버레이가 이 값으로 각 스와치를 배치한다. */
export function colorWheelSliceOffset(index: number, total: number, radiusPx: number = COLOR_WHEEL_SWATCH_RADIUS_PX): { x: number; y: number } {
  const angle = colorWheelSliceAngle(index, total);
  return { x: Math.cos(angle) * radiusPx, y: Math.sin(angle) * radiusPx };
}

/**
 * 휠 중심 기준 포인터 오프셋(dx, dy)이 어느 구역에 있는지 판정한다 — 클래스 상단 JSDoc의
 * 3구역(데드존/링/바깥) 참고. total <= 0(색이 하나도 없음)이면 항상 {kind:"none"}.
 */
export function hitTestColorWheel(
  dx: number,
  dy: number,
  total: number,
  innerDeadzonePx: number = COLOR_WHEEL_INNER_DEADZONE_PX,
  cancelRadiusPx: number = COLOR_WHEEL_CANCEL_RADIUS_PX
): ColorWheelHit {
  if (total <= 0) return { kind: "none" };
  const dist = Math.hypot(dx, dy);
  if (dist < innerDeadzonePx) return { kind: "none" };
  if (dist > cancelRadiusPx) return { kind: "cancel" };
  // atan2(dy, dx): 0 = 3시 방향, 시계 방향 증가(화면 좌표는 y가 아래로 갈수록 커지므로
  // 표준 단위원 공식이 곧바로 "시계 방향"이 된다) — colorWheelSliceAngle 과 동일 기준이라
  // 별도 보정 없이 바로 역변환할 수 있다.
  const angle = Math.atan2(dy, dx);
  const fromTop = angle + Math.PI / 2; // 12시 방향(index 0)을 0으로 맞춘다.
  const twoPi = 2 * Math.PI;
  const normalized = ((fromTop % twoPi) + twoPi) % twoPi; // [0, 2PI) 로 정규화.
  const sliceSize = twoPi / total;
  const index = Math.round(normalized / sliceSize) % total;
  return { kind: "slice", index };
}

/**
 * StudioColorWheelOverlay 스와치 버튼의 onClick 가드 — 이 클릭이 "키보드(Enter/Space)로 활성화된
 * 것"인지 판정한다. 스와치를 마우스/터치로 직접 누르면 그 pointerup이 먼저 부모 오버레이 div로
 * 버블링돼 오버레이의 pointerup 핸들러가 이미 hitTestColorWheel 로 선택을 확정한다 — 뒤이어 같은
 * 상호작용에서 발생하는 click 이벤트에서 버튼의 onClick 이 또 선택을 확정하면 같은 색이 두 번
 * 선택되고 onClose 도 두 번 불린다(콜백에 부수효과가 있으면 그 부수효과도 두 번 실행됨).
 * 브라우저는 실제 포인터로 발생한 click 의 MouseEvent.detail 을 1 이상으로, 키보드/programmatic
 * 활성화(예: 포커스된 버튼에서 Enter/Space, 또는 el.click())의 click 은 detail 0으로 채운다 —
 * 이 값으로 "이미 pointerup 경로에서 처리된 포인터 클릭"과 "pointerup 을 전혀 거치지 않는 키보드
 * 활성화(무시하면 키보드 사용자가 아예 선택할 방법이 없어짐)"를 구분한다.
 */
export function isKeyboardActivatedClick(detail: number): boolean {
  return detail === 0;
}
