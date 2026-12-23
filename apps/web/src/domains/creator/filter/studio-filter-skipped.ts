let skipped = false;

/** 필터 함수가 그림이 커서 아무것도 하지 않고 돌아갈 때 부른다. */
export function noteStudioFilterSkipped(): void {
  skipped = true;
}

/**
 * 필터를 계산하고, 그동안 건너뛴 필터가 있었는지 돌려준다. 필터 함수는 픽셀만 고치고 값을 돌려주지 않아서 이렇게 센다.
 * 알리지 않으면 «적용»해도 아무 일이 없는 것처럼 보인다.
 */
export function studioFilterSkippedDuring(calculate: () => void): boolean {
  skipped = false;
  calculate();
  return skipped;
}
