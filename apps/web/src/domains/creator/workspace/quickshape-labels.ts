import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export const QUICKSHAPE_KIND_LABELS: Record<string, string> = {
  line: "선",
  rect: "사각형",
  ellipse: "타원",
  triangle: "삼각형",
  polygon: "다각형",
};

const LABELS_EN: Readonly<Record<string, string>> = {
  선: "Line", 직선: "Line", 사각형: "Rectangle", 타원: "Ellipse", 삼각형: "Triangle", 다각형: "Polygon",
};

/** 알아본 도형의 이름을 화면 언어로. 한국어 이름은 그림을 고르는 값으로도 쓰이므로 보여 줄 때만 옮긴다. */
export function shownQuickShapeLabel(label: string): string {
  return translateBilingualPair("studio.quickShape", label, LABELS_EN[label] ?? label);
}
