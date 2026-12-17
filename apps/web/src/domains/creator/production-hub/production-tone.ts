/**
 * 제작 화면 상태 톤의 색 규칙. 배지 컴포넌트와 화면별 표가 같은 표를 쓴다.
 */

export type ProductionTone = "neutral" | "accent" | "success" | "warning" | "danger";

export const PRODUCTION_TONE_CLASSES: Readonly<Record<ProductionTone, string>> = Object.freeze({
  neutral: "border-line bg-raised text-fg-2",
  accent: "border-accent/35 bg-accent-soft text-accent",
  success: "border-good/35 bg-good/10 text-good",
  warning: "border-warn/35 bg-warn/10 text-warn",
  danger: "border-bad/35 bg-bad/10 text-bad",
});

/** 톤 배지의 테두리·배경·글자 색. 화면마다 복사하지 말고 이 표를 쓴다. */
export function productionToneClass(tone: ProductionTone): string {
  return PRODUCTION_TONE_CLASSES[tone];
}
