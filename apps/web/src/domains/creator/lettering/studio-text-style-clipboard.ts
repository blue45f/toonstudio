import type { TextEl } from "../studio-element-model";

type TextStyleSource = Pick<
  TextEl,
  "font" | "fontSize" | "fill" | "fontStyle" | "stroke" | "strokeWidth" | "letterSpacing" | "lineHeight"
  | "textHorizontalRatio" | "textVerticalRatio"
>;

const OPTIONAL_STYLE_KEYS = [
  "font", "fontStyle", "stroke", "strokeWidth", "letterSpacing", "lineHeight", "textHorizontalRatio", "textVerticalRatio",
] as const;

/** 글자 내용과 위치는 빼고, 다른 글 블록에 붙일 모양만 고른다. */
export function textCharacterStylePatch(source: TextStyleSource): Partial<TextEl> {
  const patch: Partial<TextEl> = {
    fontSize: source.fontSize,
    fill: source.fill,
  };
  for (const key of OPTIONAL_STYLE_KEYS) {
    const value = source[key];
    if (value !== undefined) {
      Object.assign(patch, { [key]: value });
    }
  }
  return patch;
}

let savedStyle: Partial<TextEl> | null = null;

export function copyTextCharacterStyle(source: TextStyleSource): Partial<TextEl> {
  savedStyle = textCharacterStylePatch(source);
  return savedStyle;
}

export function peekTextCharacterStyle(): Partial<TextEl> | null {
  return savedStyle;
}

export function clearTextCharacterStyle(): void {
  savedStyle = null;
}
