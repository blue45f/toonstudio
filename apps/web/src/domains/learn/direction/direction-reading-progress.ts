/** 읽은 화면 위치이며 과제 완료·학습 성취도와는 별도로 계산한다. */
export function directionReadingPercent(top: number, height: number, viewport: number): number {
  if (![top, height, viewport].every(Number.isFinite) || height <= 0 || viewport <= 0) return 0;
  if (height <= viewport) return top >= 0 && top + height <= viewport ? 100 : 0;
  return Math.round(Math.min(1, Math.max(0, -top / (height - viewport))) * 100);
}
