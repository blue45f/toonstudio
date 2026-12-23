import type { BenchmarkSupportLevel } from "./benchmark-types";

export const SUPPORT_LEVELS: readonly BenchmarkSupportLevel[] = ["full", "partial", "plugin", "none"];

/** 색만으로 구분하지 않게 부분·외부는 테두리를 달리하고, 이름은 화면 읽기에 따로 준다. */
export const SUPPORT_TONE_CLASS: Readonly<Record<BenchmarkSupportLevel, string>> = {
  full: "bg-good",
  partial: "bg-warn",
  plugin: "border-2 border-cool",
  none: "bg-raised",
};
