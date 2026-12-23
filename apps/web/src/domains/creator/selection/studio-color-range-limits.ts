/** 색 범위 선택의 기본 허용 범위와 견본의 수. 선택하는 계산은 `studio-color-range.ts`에 있다. */

/** fuzziness 기본값 — 포토샵 기본값과 동일(40). */
export const COLOR_RANGE_FUZZINESS_DEFAULT = 40;
/** 패널에 보관할 수 있는 최대 샘플 색 수 — UI 폭주 방지(초과 시 호출자가 가장 오래된 것을 버린다). */
export const COLOR_RANGE_MAX_SAMPLES = 8;
