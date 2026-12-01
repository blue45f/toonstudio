/**
 * 브러시 모션 필터링. Procreate 핸드북 Brush Studio › Stabilization › Motion Filtering 의 공개 설명("획 흔들림의 끝을 평균 내거나
 * 눌러 펴지 않고 통째로 지운다", Expression 은 "획에 표현감을 되돌린다")을 브러시별 설정으로 dab 계획 단계에 옮긴 해석이다
 * (식은 공개되지 않아 아래처럼 정했다).
 *
 * 앞 출력 점 o 에서 새 입력 p 로의 변위 v = p − o 에 데드존을 건다: 길이가 반경 R = 양 × 8 px(문서 px) 안쪽이면 흔들림으로 보고
 * 지우고, 넘으면 넘은 만큼만 따라간다. Expression e 는 지운 몫을 e 만큼 되돌린다.
 *   oᵢ = oᵢ₋₁ + v · ((1 − e) · max(0, |v| − R) / |v| + e)
 * 앞 출력 점만 보므로(인과) 실시간 인과 적층이 앞 샘플에 거른 좌표를 들고 다니면 저장 뒤 재생과 같다. 양 0(기본)이면 정규 JSON 에
 * 키가 없고 원래 좌표를 그대로 쓴다.
 */

export const STUDIO_BRUSH_MOTION_FILTER_RADIUS_PX = 8;

function unit(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** 정규화 필드: 양 0..1, 0 이면 두 키를 모두 두지 않아 예전 정규 JSON 이 그대로다. Expression 도 0 이면 키가 없다. */
export function studioBrushMotionFilterFields(
  source: { readonly motionFilter?: unknown; readonly motionFilterExpression?: unknown },
): { motionFilter?: number; motionFilterExpression?: number } {
  const amount = unit(source.motionFilter);
  if (amount <= 0) return {};
  const expression = unit(source.motionFilterExpression);
  return expression > 0 ? { motionFilter: amount, motionFilterExpression: expression } : { motionFilter: amount };
}

/** 앞 출력 점(ox, oy)에서 입력(x, y)로 한 걸음 거른 좌표. 꺼져 있거나 값이 유한하지 않으면 입력을 그대로 돌려준다. */
export function studioBrushMotionFilterStep(
  ox: number,
  oy: number,
  x: number,
  y: number,
  amount: number | undefined,
  expression: number | undefined,
): readonly [number, number] {
  if (!amount || !(amount > 0)) return [x, y];
  if (![ox, oy, x, y].every(Number.isFinite)) return [x, y];
  const dx = x - ox;
  const dy = y - oy;
  const length = Math.hypot(dx, dy);
  if (length <= 0) return [x, y];
  const radius = Math.min(1, amount) * STUDIO_BRUSH_MOTION_FILTER_RADIUS_PX;
  const keep = unit(expression);
  const gain = (1 - keep) * (Math.max(0, length - radius) / length) + keep;
  return [ox + dx * gain, oy + dy * gain];
}

/** 인과 적층용: 앞 샘플(이미 거른 좌표)을 보고 새 샘플의 좌표만 거른다. 꺼져 있으면 같은 객체를 돌려준다. */
export function filterStudioBrushSampleMotion<T extends { readonly x: number; readonly y: number }>(
  previous: T,
  next: T,
  amount: number | undefined,
  expression: number | undefined,
): T {
  if (!amount) return next;
  const [x, y] = studioBrushMotionFilterStep(previous.x, previous.y, next.x, next.y, amount, expression);
  return x === next.x && y === next.y ? next : { ...next, x, y };
}

/**
 * 일반 계획용: 평평한 좌표 [x0, y0, x1, y1, …] 를 같은 필터로 거른 새 배열. 첫 점은 그대로 두고, 유한하지 않은 점은 건너뛰어
 * (그대로 복사) 기준점을 바꾸지 않는다. 꺼져 있으면 입력 배열을 그대로 돌려준다.
 */
export function filterStudioBrushMotionPoints(
  points: readonly number[],
  amount: number | undefined,
  expression: number | undefined,
): readonly number[] {
  if (!amount || !(amount > 0) || points.length < 4) return points;
  const out = points.slice();
  let ox = Number.NaN;
  let oy = Number.NaN;
  for (let index = 0; index + 1 < out.length; index += 2) {
    const x = out[index]!;
    const y = out[index + 1]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Number.isFinite(ox)) {
      const [fx, fy] = studioBrushMotionFilterStep(ox, oy, x, y, amount, expression);
      out[index] = fx;
      out[index + 1] = fy;
    }
    ox = out[index]!;
    oy = out[index + 1]!;
  }
  return out;
}
