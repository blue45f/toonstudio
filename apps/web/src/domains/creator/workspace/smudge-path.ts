/** 문지르기 붓의 기본값과 획의 간격. 화소를 섞는 계산은 `smudge.ts`에 있다. */

// 픽셀 공간(원본 자연 해상도) 좌표 — SelPoint(정규화 0..1)와는 다른 개념이니 재사용 금지.
// size·strength 는 펜 필압이 정하는 배율이다(retouch-dab-path). 없으면 고른 크기와 세기 그대로다.
export type SmudgePixelPoint = { x: number; y: number; size?: number; strength?: number };
// SELECTION_BRUSH_RADIUS_DEFAULT 와 동일값(다른 픽셀 브러시류와 첫 느낌 통일).
export const SMUDGE_RADIUS_DEFAULT = 28;
export const SMUDGE_STRENGTH_DEFAULT = 45;

/** 그림을 아주 작게 놓고 큰 붓을 쓰면 반지름이 수천 px 이 된다. 도장 사이가 이보다 멀면 읽어 둘 자리만 커진다. */
const MOST_STRIDE = 512;

/**
 * 도장 사이의 거리(px). 촘촘할수록 매끄럽고 느리다. 반지름의 0.15배이고, 큰 붓은 도장 하나가 무거우므로 0.25배(100px부터), 아주 큰 붓은
 * 0.35배(560px부터)까지 띄운다. 띄운 만큼은 읽는 색을 평균내어 메운다(`smudge-ground`).
 */
export function smudgeStride(radiusPx: number): number {
  const ratio = Math.max(0.15, Math.min(0.25, radiusPx / 400), Math.min(0.35, radiusPx / 1600));
  return Math.min(MOST_STRIDE, radiusPx * ratio);
}

/**
 * 그림의 일부만 떼어 문지를 때, 도장이 닿는 자리에서 이만큼(px) 넉넉히 뗀다. 완만하게 꺾인 자리에서는 앞 도장 너머를 한 도장만큼 곧게 이어
 * 읽으므로, 붓이 닿은 적 없는 곳의 색을 조금 읽는다.
 */
export function smudgeReadMargin(radiusPx: number): number {
  return Math.ceil(smudgeStride(Math.max(1, radiusPx))) + 2;
}
