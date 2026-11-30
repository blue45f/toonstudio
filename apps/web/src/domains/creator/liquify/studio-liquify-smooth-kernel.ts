/**
 * 리퀴파이 매끄럽게 커널 크기 — Worker 의 필드 보정과 브라우저의 굽기 범위 계획이 같은 값을 쓴다.
 */

/** 매끄럽게의 상자 필터 반복 횟수. 3이면 가우시안에 가까운 종 모양 커널이 된다(중심극한). */
export const STUDIO_LIQUIFY_SMOOTH_BOX_PASSES = 3;

/** 매끄럽게 상자 반경(자연 px). 세 번 거듭한 실효 폭이 브러시 지름 정도가 되게 한다. */
export function studioLiquifySmoothBoxRadius(radiusPx: number): number {
  const radius = Number.isFinite(radiusPx) ? radiusPx : 1;
  return Math.max(1, Math.min(256, Math.round(radius / 2)));
}

/** 매끄럽게가 필드를 넓힐 수 있는 거리(자연 px). 굽기 범위를 미리 잡는 데 쓴다. */
export function studioLiquifySmoothMarginPx(radiusPx: number): number {
  return studioLiquifySmoothBoxRadius(radiusPx) * STUDIO_LIQUIFY_SMOOTH_BOX_PASSES;
}
