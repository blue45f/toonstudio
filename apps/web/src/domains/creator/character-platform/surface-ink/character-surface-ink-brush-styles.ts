/**
 * 3D 펜선 붓 스타일(G03). 고르면 런타임이 `setStyle(entry.style)` 로 현재 스타일에 덮어쓴다. 리본이 실제로 읽는
 * 값만 담고(굵기 · 양끝 가늘기 · 필압 반응 · 불투명도 · 색 출처 · 표면 띄우기), 사용자가 고른 색은 건드리지 않는다.
 * 네 스타일이 같은 값 묶음을 모두 정하므로 앞서 무엇을 골랐든 같은 모양이 된다. 선을 더 만들어 내지는 않는다
 * (해칭도 한 획은 선 하나).
 *
 * 고른 스타일 식별자는 화면 상태다(문서에 적지 않는다). 획에 남는 것은 덮어쓴 스타일 값뿐이다.
 *
 * 순수 모듈이다(three 없음).
 */
import {
  sanitizeCharacterSurfaceInkStyle,
  type CharacterSurfaceInkColorSource,
  type CharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";

export type CharacterSurfaceInkBrushStyleId = "wrinkle" | "hatching" | "eyelash" | "contour";

/** 붓 스타일이 정하는 값. 네 스타일 모두 이 값을 빠짐없이 정한다. */
export type CharacterSurfaceInkBrushStylePatch = Readonly<
  Pick<CharacterSurfaceInkStyle, "baseWidth" | "taperStart" | "taperEnd" | "pressureWidth" | "opacity" | "surfaceOffset">
> & {
  readonly colorSource: CharacterSurfaceInkColorSource;
};

export interface CharacterSurfaceInkBrushStyle {
  readonly id: CharacterSurfaceInkBrushStyleId;
  /** 번역 키. 화면은 `t(labelKey, label)` 로 쓴다. */
  readonly labelKey: string;
  readonly label: string;
  readonly style: CharacterSurfaceInkBrushStylePatch;
}

/** 런타임 기본 스타일과 같은 표면 띄우기. */
const SURFACE_OFFSET = 0.0008;

function brushStyle(
  id: CharacterSurfaceInkBrushStyleId,
  label: string,
  style: CharacterSurfaceInkBrushStylePatch,
): CharacterSurfaceInkBrushStyle {
  return Object.freeze({ id, labelKey: `studio.character.ink.brush.${id}`, label, style: Object.freeze({ ...style }) });
}

export const CHARACTER_SURFACE_INK_BRUSH_STYLES: readonly CharacterSurfaceInkBrushStyle[] = Object.freeze([
  // 주름: 가늘고 양끝이 길게 빠진다. 필압에 크게 반응해 눌러 그린 곳만 깊어 보인다.
  brushStyle("wrinkle", "주름", {
    baseWidth: 0.004, taperStart: 0.25, taperEnd: 0.35, pressureWidth: 0.8, opacity: 1, colorSource: "fixed", surfaceOffset: SURFACE_OFFSET,
  }),
  // 해칭: 가장 가늘고 옅다. 짧은 선을 겹쳐 그늘을 만든다.
  brushStyle("hatching", "해칭", {
    baseWidth: 0.003, taperStart: 0.15, taperEnd: 0.15, pressureWidth: 0.5, opacity: 0.7, colorSource: "fixed", surfaceOffset: SURFACE_OFFSET,
  }),
  // 속눈썹: 뿌리는 뭉툭하고 끝이 길게 가늘어진다.
  brushStyle("eyelash", "속눈썹", {
    baseWidth: 0.006, taperStart: 0.02, taperEnd: 0.6, pressureWidth: 0.9, opacity: 1, colorSource: "fixed", surfaceOffset: SURFACE_OFFSET,
  }),
  // 윤곽 보강: 가장 굵고 고르며, 외곽선 색을 따라간다.
  brushStyle("contour", "윤곽 보강", {
    baseWidth: 0.012, taperStart: 0.05, taperEnd: 0.05, pressureWidth: 0.25, opacity: 1, colorSource: "outline", surfaceOffset: SURFACE_OFFSET,
  }),
]);

/** 붓 스타일을 현재 스타일에 덮어쓴 결과(런타임 `setStyle` 과 같은 합치기). */
export function applyCharacterSurfaceInkBrushStyle(
  style: CharacterSurfaceInkStyle,
  id: CharacterSurfaceInkBrushStyleId,
): CharacterSurfaceInkStyle {
  const entry = CHARACTER_SURFACE_INK_BRUSH_STYLES.find((candidate) => candidate.id === id);
  return entry ? sanitizeCharacterSurfaceInkStyle({ ...style, ...entry.style }) : style;
}
