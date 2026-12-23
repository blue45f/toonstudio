/** 닷지·번 붓의 기본값과 가장자리의 세기. 화소를 바꾸는 계산은 `dodge-burn.ts`에 있다. */

export const DODGE_BURN_RADIUS_DEFAULT = 32;
export const DODGE_BURN_HARDNESS_DEFAULT = 0.5;
export const DODGE_BURN_EXPOSURE_DEFAULT = 50;

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 브러시 중심에서 dist 만큼 떨어진 픽셀의 감쇠(0..1) — stampHealCloneDab 과 동일한 선형 엣지
 * 페더: edgeStart = radius*hardness 까지 1, 그 밖은 radius 까지 1→0. radius 이상이면 0. 순수.
 */
export function dodgeBurnBrushFalloff(dist: number, radiusPx: number, hardness: number): number {
  const r = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 0;
  if (r <= 0 || !Number.isFinite(dist) || dist > r) return 0;
  const edgeStart = r * clamp01(hardness);
  if (dist <= edgeStart) return 1;
  const span = Math.max(1e-6, r - edgeStart);
  return Math.max(0, 1 - (dist - edgeStart) / span);
}
