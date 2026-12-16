/** 공통 표 프리미티브의 최소 너비 토큰과 숫자 셀 클래스. */

export type ResponsiveTableMinWidth = "compact" | "standard" | "wide";

/** 최소 너비 토큰 3단계: compact 36rem / standard 48rem / wide 60rem. */
export const RESPONSIVE_TABLE_MIN_WIDTH_CLASS: Record<ResponsiveTableMinWidth, string> = {
  compact: "min-w-[36rem]",
  standard: "min-w-[48rem]",
  wide: "min-w-[60rem]",
};

/** 숫자 셀 공통 클래스: 자릿수 고정(tabular-nums) + 우측 정렬. */
export const RESPONSIVE_TABLE_NUMERIC_CELL_CLASS = "text-right tabular-nums";
