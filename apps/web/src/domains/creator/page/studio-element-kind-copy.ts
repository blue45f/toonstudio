import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { isStudioEraseStroke } from "../layer/studio-layer-erase-scope";

import type { El } from "../studio-element-model";

/** 종류마다 한국어, 영어 하나일 때, 영어 여럿일 때. */
const KINDS = {
  frame: ["컷 {n}개", "{n} cut", "{n} cuts"],
  image: ["그림 {n}개", "{n} image", "{n} images"],
  stroke: ["획 {n}개", "{n} stroke", "{n} strokes"],
  shape: ["도형 {n}개", "{n} shape", "{n} shapes"],
  erased: ["지운 자국 {n}개", "{n} eraser mark", "{n} eraser marks"],
  text: ["글자 {n}개", "{n} text", "{n} texts"],
  bubble: ["말풍선 {n}개", "{n} speech bubble", "{n} speech bubbles"],
  sticker: ["효과음 {n}개", "{n} sound effect", "{n} sound effects"],
  lines: ["집중선·속도선 {n}개", "{n} focus or speed line effect", "{n} focus or speed line effects"],
  adjustment: ["보정 레이어 {n}개", "{n} adjustment layer", "{n} adjustment layers"],
} as const satisfies Record<string, readonly [string, string, string]>;

function kindOf(element: El): keyof typeof KINDS {
  if (element.type === "draw") {
    if (isStudioEraseStroke(element)) return "erased";
    return element.kind === undefined || element.kind === "freehand" ? "stroke" : "shape";
  }
  return element.type === "focusLines" || element.type === "speedLines" ? "lines" : element.type;
}

/** 무엇이 몇 개인지 적는다. 예: «컷 1개, 그림 2개». 한국어는 늘 «개»로 끝나므로 뒤에 «가», «는»을 붙인다. */
export function describeStudioElementKinds(elements: readonly El[]): string {
  const counts = new Map<keyof typeof KINDS, number>();
  for (const element of elements) counts.set(kindOf(element), (counts.get(kindOf(element)) ?? 0) + 1);
  return [...counts].map(([kind, count]) => {
    const [ko, one, many] = KINDS[kind];
    return formatI18nTemplate(translateBilingualPair("studio.elementKinds", ko, count === 1 ? one : many), { n: count });
  }).join(", ");
}
