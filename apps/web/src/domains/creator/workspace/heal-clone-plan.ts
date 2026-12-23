/** 복제·힐링 붓의 기본값과 찍을 자리. 화소를 바꾸는 계산은 `heal-clone.ts`에 있다. */

import { flipNormalizedPoint } from "../studio-magic-wand";
import type { SelPoint } from "../studio-selection-tools";

export const HEAL_CLONE_RADIUS_DEFAULT = 32;
export const HEAL_CLONE_HARDNESS_DEFAULT = 0.55;
export const HEAL_CLONE_OPACITY_DEFAULT = 1;

/** 도장 1개 — src/dst 버퍼(각 함수가 스스로 정의하는 좌표계) 기준 좌표. */
export type HealCloneDab = { srcX: number; srcY: number; destX: number; destY: number };

// ---------------------------------------------------------------------------
// (A) 기하 — 정규화 오프셋 산술
// ---------------------------------------------------------------------------

/** 소스 오프셋 계산 — "source + (currentPos - initialDragPoint)"를 오프셋 형태로 표현. */
export function computeHealCloneSourceOffset(sourceAnchor: SelPoint, firstDestPoint: SelPoint): SelPoint {
  return { x: sourceAnchor.x - firstDestPoint.x, y: sourceAnchor.y - firstDestPoint.y };
}

/** 목적지 점 + 오프셋 → 그 시점의 소스 점(둘 다 정규화, 같은 공간). */
export function healCloneSourcePoint(offset: SelPoint, destPoint: SelPoint): SelPoint {
  return { x: destPoint.x + offset.x, y: destPoint.y + offset.y };
}

/**
 * 정규화 목적지 궤적 + 소스 오프셋 → 디바이스(자연) px 도장 목록.
 * flip 규약은 buildSelectionMaskPlan 과 동일: 화면(반전 표시) 기준 점을 원본 비반전 픽셀 좌표로
 * 되돌린다. dest 와 source 양쪽에 각각 flipNormalizedPoint 를 적용한다 — 오프셋 자체는 화면
 * (반전 표시) 공간의 상수로 유지하고 최종 좌표만 뒤집으면, 반전축 위의 오프셋 부호가 자동으로
 * 뒤집히는 것과 동치다(화면을 거울에 비추면 "오른쪽으로 5px" 오프셋이 "왼쪽으로 5px"가 되는 것과
 * 같은 이치 — 오프셋을 미리 뒤집어 계산하는 것과 결과가 같아 별도 분기가 필요 없다).
 * 비유한 좌표를 만드는 점은 건너뛴다(방어적 — 정상 입력에선 발생하지 않는다).
 */
export function planHealCloneDabs(
  destPointsNorm: readonly SelPoint[],
  sourceOffsetNorm: SelPoint,
  imageW: number,
  imageH: number,
  opts?: { flipX?: boolean; flipY?: boolean }
): HealCloneDab[] {
  const w = Number.isFinite(imageW) && imageW > 0 ? imageW : 0;
  const h = Number.isFinite(imageH) && imageH > 0 ? imageH : 0;
  if (w <= 0 || h <= 0) return [];
  const flipX = opts?.flipX ?? false;
  const flipY = opts?.flipY ?? false;
  const dabs: HealCloneDab[] = [];
  for (const destNorm of destPointsNorm) {
    const srcNorm = healCloneSourcePoint(sourceOffsetNorm, destNorm);
    const destRaw = flipNormalizedPoint(destNorm, flipX, flipY);
    const srcRaw = flipNormalizedPoint(srcNorm, flipX, flipY);
    const srcX = srcRaw.x * w;
    const srcY = srcRaw.y * h;
    const destX = destRaw.x * w;
    const destY = destRaw.y * h;
    if (!Number.isFinite(srcX) || !Number.isFinite(srcY) || !Number.isFinite(destX) || !Number.isFinite(destY)) {
      continue;
    }
    dabs.push({ srcX, srcY, destX, destY });
  }
  return dabs;
}
