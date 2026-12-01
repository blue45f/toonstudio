/**
 * 브러시 필압 평활. Krita 설명서 Freehand Brush Tool › Smoothing 의 Smooth Pressure(위치뿐 아니라 필압 입력에도 평활을 걸어
 * 굵기 등이 더 고르게 됨, https://docs.krita.org/en/reference_manual/tools/freehand_brush.html) 공개 설명을 브러시별 설정으로
 * dab 계획 단계에 옮긴 해석이다(식은 공개되지 않아 아래처럼 정했다).
 *
 * 점을 차례로 보며 한 극 저역 필터를 건다: s₀ = p₀, sᵢ = sᵢ₋₁ + αᵢ (pᵢ − sᵢ₋₁), αᵢ = 1 − exp(−(dᵢ + 1) / L).
 * dᵢ 는 앞 점과의 거리(문서 px), L = 양 × 100 px 이다. 거리에 1px 를 더해, 펜을 멈춘 채 누르는 힘만 바꿔도 샘플마다 조금씩 따라간다.
 * 앞 점만 보므로(인과) 실시간 인과 적층이 앞 샘플에 거른 필압을 들고 다니면 저장 뒤 재생과 같다. 양 0(기본)이면 정규 JSON 에
 * 키가 없고 원래 필압을 그대로 쓴다.
 */

export const STUDIO_BRUSH_PRESSURE_SMOOTHING_LENGTH_PX = 100;

// 입력 필터 정규화 필드를 한곳에서 가져가게 모션 필터링(studio-brush-motion-filter)도 내보낸다.
export { studioBrushMotionFilterFields } from "./studio-brush-motion-filter";

/** 정규화 필드: 0..1, 0 이면 키를 두지 않아 예전 정규 JSON 이 그대로다. */
export function studioBrushPressureSmoothingField(value: unknown): { pressureSmoothing?: number } {
  const amount = typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return amount > 0 ? { pressureSmoothing: amount } : {};
}

/** 앞 점에서 distance px 떨어진 점의 필터 계수(0..1). 평활이 꺼져 있으면 1(원래 필압 그대로). */
export function studioBrushPressureSmoothingAlpha(amount: number | undefined, distance: number): number {
  if (!amount || !(amount > 0)) return 1;
  const step = Number.isFinite(distance) && distance > 0 ? distance : 0;
  return 1 - Math.exp(-(step + 1) / (Math.min(1, amount) * STUDIO_BRUSH_PRESSURE_SMOOTHING_LENGTH_PX));
}

/** 인과 적층용: 앞 샘플(이미 거른 필압)을 보고 새 샘플의 필압만 거른다. 꺼져 있으면 같은 객체를 돌려준다. */
export function smoothStudioBrushSamplePressure<T extends { readonly x: number; readonly y: number; readonly pressure: number }>(
  previous: T,
  next: T,
  amount: number | undefined,
): T {
  if (!amount) return next;
  const alpha = studioBrushPressureSmoothingAlpha(amount, Math.hypot(next.x - previous.x, next.y - previous.y));
  return { ...next, pressure: previous.pressure + alpha * (next.pressure - previous.pressure) };
}

/**
 * 일반 계획용: 평평한 좌표 [x0, y0, x1, y1, …] 와 점별 필압을 같은 필터로 거른 새 배열. 숫자가 아닌 필압은 fallback, 범위 밖은
 * 0..1 로 자른다(인과 적층의 샘플 읽기와 같다). 좌표가 없거나 유한하지 않은 점은 거리 0 으로 본다.
 */
export function smoothStudioBrushPressureSeries(
  points: readonly number[] | null | undefined,
  pressures: readonly number[],
  amount: number,
  fallback: number,
): number[] {
  const out: number[] = [];
  let smoothed = 0;
  for (let index = 0; index < pressures.length; index += 1) {
    const raw = pressures[index];
    const value = Math.min(1, Math.max(0, typeof raw === "number" && Number.isFinite(raw) ? raw : fallback));
    if (index === 0) {
      smoothed = value;
    } else {
      const x0 = points?.[index * 2 - 2], y0 = points?.[index * 2 - 1], x1 = points?.[index * 2], y1 = points?.[index * 2 + 1];
      const distance = typeof x0 === "number" && typeof y0 === "number" && typeof x1 === "number" && typeof y1 === "number"
        ? Math.hypot(x1 - x0, y1 - y0)
        : 0;
      smoothed += studioBrushPressureSmoothingAlpha(amount, distance) * (value - smoothed);
    }
    out.push(smoothed);
  }
  return out;
}
