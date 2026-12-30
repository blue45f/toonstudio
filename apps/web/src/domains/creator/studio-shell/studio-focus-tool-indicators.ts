import type { ArtworkGlyph } from "@/shared/components/icons/IconArtwork";

/** Short, visible names for tools that have no button of their own on the focus bar. */
const indicators = {
  "tool.select": ["select", "대상 선택", "Select"],
  "tool.hand": ["hand", "화면 이동", "Pan"],
  "tool.fill": ["fill", "채우기", "Fill"],
  "tool.eyedropper": ["dropper", "스포이드", "Pick color"],
  "tool.marquee-rect": ["selectRect", "사각 선택", "Rectangle"],
  "tool.marquee-ellipse": ["selectCircle", "타원 선택", "Ellipse"],
  "tool.marquee-circle": ["selectCircle", "원형 선택", "Circle"],
  "tool.lasso": ["lasso", "올가미", "Lasso"],
  "tool.poly-lasso": ["lasso", "다각 선택", "Polygon"],
  "tool.magic-wand": ["magic", "자동 선택", "Magic wand"],
  "tool.quick-select": ["select", "빠른 선택", "Quick select"],
  "tool.selection-brush": ["brush", "선택 브러시", "Select brush"],
  "tool.lasso-fill": ["lassoFill", "올가미 채색", "Lasso fill"],
  "tool.pixel-pen": ["pixel", "픽셀 펜", "Pixel pen"],
  "tool.smart-shape": ["shapes", "도형", "Shape"],
  "tool.crop": ["crop", "자르기", "Crop"],
  "tool.comment": ["pin", "위치 댓글", "Comment"],
  "tool.liquify": ["liquify", "액화", "Liquify"],
  "tool.dodge-burn": ["lightDark", "밝기 조절", "Dodge / burn"],
  "tool.wet-mix": ["wetMix", "물감 섞기", "Wet mix"],
  "tool.smudge": ["blend", "문지르기", "Smudge"],
  "select.quick-mask": ["select", "퀵 마스크", "Quick mask"],
} as const satisfies Record<string, readonly [ArtworkGlyph, string, string]>;

export type FocusToolIndicatorId = keyof typeof indicators;

export function hasFocusToolIndicator(id: string | null): id is FocusToolIndicatorId {
  return id !== null && Object.hasOwn(indicators, id);
}

export function focusToolIndicator(id?: string) {
  return id && hasFocusToolIndicator(id) ? indicators[id] : null;
}
