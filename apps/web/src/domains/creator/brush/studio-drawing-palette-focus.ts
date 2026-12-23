import type { StudioInspectorFocusTarget } from "../studio-inspector-focus";
import type { StudioDrawingPaletteId } from "./studio-drawing-palettes";

/** 검색·메뉴가 가리키는 그리기 설정 자리마다, 그 자리를 담고 있어 먼저 열어야 하는 그리기 팔레트. */
export const DRAWING_PALETTE_FOCUS_TARGETS = {
  "palette.sub-tools": "sub-tools",
  "palette.tool-properties": "tool-properties",
  "tool.brush-studio": "tool-properties",
  "tool.brush-engines": "tool-properties",
  "tool.line-correction": "tool-properties",
  "tool.symmetry": "tool-properties",
  "tool.rulers": "tool-properties",
  "brush.saved-library": "sub-tools",
} as const satisfies Partial<
  Record<StudioInspectorFocusTarget, StudioDrawingPaletteId>
>;

type DrawingPaletteFocusTarget = keyof typeof DRAWING_PALETTE_FOCUS_TARGETS;
type PaletteOnlyFocusTarget = "palette.sub-tools" | "palette.tool-properties";

export function isDrawingPaletteFocusTarget(
  target: StudioInspectorFocusTarget,
): target is DrawingPaletteFocusTarget {
  return target in DRAWING_PALETTE_FOCUS_TARGETS;
}

/** 팔레트 자체만 가리켜, 그 안에서 더 펼칠 칸이 없는 자리. */
export function isPaletteOnlyFocusTarget(
  target: StudioInspectorFocusTarget,
): target is PaletteOnlyFocusTarget {
  return target === "palette.sub-tools" || target === "palette.tool-properties";
}

/** 팔레트 안의 칸. 펜을 고른 상태에서만 화면에 나온다. */
export function isDrawingSectionFocusTarget(target: StudioInspectorFocusTarget): boolean {
  return isDrawingPaletteFocusTarget(target) && !isPaletteOnlyFocusTarget(target);
}
