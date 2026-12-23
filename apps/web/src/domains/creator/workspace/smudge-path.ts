/** 문지르기 붓의 기본값과 획의 간격. 화소를 섞는 계산은 `smudge.ts`에 있다. */

// 픽셀 공간(원본 자연 해상도) 좌표 — SelPoint(정규화 0..1)와는 다른 개념이니 재사용 금지.
// size·strength 는 펜 필압이 정하는 배율이다(retouch-dab-path). 없으면 고른 크기와 세기 그대로다.
export type SmudgePixelPoint = { x: number; y: number; size?: number; strength?: number };
// SELECTION_BRUSH_RADIUS_DEFAULT 와 동일값(다른 픽셀 브러시류와 첫 느낌 통일).
export const SMUDGE_RADIUS_DEFAULT = 28;
export const SMUDGE_STRENGTH_DEFAULT = 45;
// 병적으로 길거나 루프도는 스트로크 방어 상한 — MAGIC_WAND_MAX_LOOPS 와 같은 정신의 안전판.
export const SMUDGE_MAX_RESAMPLED_POINTS = 2000;

/**
 * 폴리라인을 일정 간격(step, 픽셀)으로 리샘플 — screentoneDotsForStroke(studio-brush.ts)와 동일 기법.
 * 0/1점 입력은 그대로 반환. 순수, 결정적. 길이 0인(정지된 두 점 사이) 구간은 건너뛰어 중복/NaN
 * 점을 만들지 않는다. 결과는 SMUDGE_MAX_RESAMPLED_POINTS 개로 상한(병적으로 길거나 루프도는 입력 방어).
 */
export function resampleSmudgePath(points: readonly SmudgePixelPoint[], step: number): SmudgePixelPoint[] {
  if (points.length < 2) return points.slice();
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;

  const out: SmudgePixelPoint[] = [points[0]!];
  let prev = points[0]!;
  let carried = 0;

  for (let i = 1; i < points.length; i++) {
    const curr = points[i]!;
    const segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    if (segLen === 0) continue; // 정지 구간 — 중복점 방지를 위해 그냥 건너뛴다(prev 유지).

    let traveled = safeStep - carried;
    while (traveled <= segLen) {
      const t = traveled / segLen;
      out.push({ x: prev.x + (curr.x - prev.x) * t, y: prev.y + (curr.y - prev.y) * t });
      if (out.length >= SMUDGE_MAX_RESAMPLED_POINTS) return out;
      traveled += safeStep;
    }
    carried = segLen - (traveled - safeStep);
    prev = curr;
  }

  const last = out[out.length - 1]!;
  const finalPt = points[points.length - 1]!;
  if ((last.x !== finalPt.x || last.y !== finalPt.y) && out.length < SMUDGE_MAX_RESAMPLED_POINTS) {
    out.push(finalPt);
  }
  return out;
}
