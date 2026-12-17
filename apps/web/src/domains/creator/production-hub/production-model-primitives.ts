/**
 * 제작 모델들이 저장된 JSON·시각·지표를 읽을 때 함께 쓰는 가장 작은 판정 규칙.
 * 화면·저장소에 의존하지 않는 리프 모듈이라 어느 모델에서 가져와도 순환이 생기지 않는다.
 */

/** 배열이 아닌 객체만 레코드로 본다. 저장된 JSON을 좁힐 때 쓴다. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** ISO 시각 문자열을 epoch ms로. 없거나 읽을 수 없으면 null. */
export function parseProductionTimeMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 지표 값을 소수 자릿수까지 반올림한다(기본 한 자리). */
export function roundProductionMetric(value: number, digits = 1): number {
  const multiplier = 10 ** digits;
  return Math.round(value * multiplier) / multiplier;
}
