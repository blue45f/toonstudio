/**
 * 속성 패널 이름표의 영어 짝.
 *
 * 한국어 이름은 `STUDIO_INSPECTOR_CANONICAL_LABELS`에서 온다. 영어 화면의 검색도 «Settings › Selection › …»로 같은 구역을
 * 부르므로, 두 곳의 이름이 갈리지 않게 시험이 견준다.
 */
import { STUDIO_INSPECTOR_CANONICAL_LABELS, STUDIO_INSPECTOR_DENSITY } from "../studio-inspector-density";

import type { StudioInspectorCanonicalKey } from "../studio-inspector-density";

type Bilingual = (ko: string, en: string) => string;

const NAMES_EN: Readonly<Record<StudioInspectorCanonicalKey, string>> = {
  color: "Color",
  opacity: "Opacity",
  "blend-mode": "Blend mode",
  clipping: "Clip to layer below",
  group: "Group",
  "pixel-tools": "Pixel tools",
  "edit-text": "Edit text",
  duplicate: "Duplicate",
  delete: "Delete",
  size: "Size",
  "stamp-tuning": "Flow and hardness",
  "quick-shape": "Quick shape",
  "shape-style": "Shape style",
  "text-fill": "Text fill style",
  bubble: "Speech balloon style",
  typography: "Font",
  "typography-appearance": "Text outline and shadow",
  "typography-advanced": "Advanced typesetting",
  "text-align": "Paragraph",
  constraints: "Placement limits",
  "blend-extended": "Extended blend",
  layout: "Placement",
  geometry: "Position and size",
  skew: "Slant",
  "effect-lines": "Focus and speed lines",
  "cut-frame": "Cut split and border",
  "order-align": "Alignment and order",
  "line-correction": "Line correction",
  "brush-studio": "Edit current brush",
  "brush-engines": "Brush engine",
  symmetry: "Symmetry ruler",
  rulers: "Rulers and guides",
  "canvas-background": "Background color",
  "canvas-height": "Height",
  "canvas-grid": "Show grid",
  "canvas-snap": "Object & grid snapping",
  "canvas-webtoon-guides": "Webtoon safe-area guide",
  "canvas-surface": "Background and paper texture",
  "canvas-resize": "Size and margins",
  "canvas-guide-lines": "Guide lines",
  "canvas-style": "Comic/Webtoon style",
  "canvas-page-crop": "Crop or extend the page",
  "canvas-vertical-space": "Open or close vertical space",
};

const NAME_OF_SECTION = new Map(
  Object.values(STUDIO_INSPECTOR_DENSITY).flatMap(({ groups }) => groups.map(({ id, canonical }) => [id, canonical] as const)),
);

/** 화면 언어로 보여 줄 속성 이름. */
export function inspectorName(bt: Bilingual, key: StudioInspectorCanonicalKey): string {
  return bt(STUDIO_INSPECTOR_CANONICAL_LABELS[key], NAMES_EN[key]);
}

/** 화면 언어로 보여 줄 접는 구역의 제목. 이름표에 없는 구역이면 `null`이다. */
export function inspectorSectionName(bt: Bilingual, sectionId: string): string | null {
  const key = NAME_OF_SECTION.get(sectionId);
  return key === undefined ? null : inspectorName(bt, key);
}
