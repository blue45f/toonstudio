import { BUBBLE_FONT_FAMILY_DEFAULT, BUBBLE_FONT_STYLE_DEFAULT } from "../lettering/studio-bubble-text-fit";
import { findStudioGoogleFont } from "./google-fonts";
import { findStudioPresetFont, firstCssFontFamilyName } from "./preset-font-loading";

/** 글을 가질 수 있는 요소에서 글꼴에 관한 부분. */
export interface StudioFontUser {
  readonly type: string;
  readonly text?: string;
  readonly font?: string | null;
  readonly fontStyle?: string;
  readonly rubySpans?: readonly { readonly ruby: string }[];
  readonly rangeFormats?: readonly { readonly start: number; readonly end: number; readonly fontStyle?: string }[];
}

/** 글꼴 모양(굵기와 기울기까지)마다 그 모양으로 적은 글자. 모양은 CSS `font` 값이라 `document.fonts.load`에 그대로 준다. */
export function studioFontUses(elements: readonly StudioFontUser[]): Map<string, string> {
  const uses = new Map<string, Set<string>>();
  const add = (family: string, fontStyle: string, text: string) => {
    const font = `${fontStyle.includes("italic") ? "italic " : ""}${fontStyle.includes("bold") ? 700 : 400} 16px ${family}`;
    const letters = uses.get(font) ?? new Set<string>();
    for (const letter of text) letters.add(letter);
    if (letters.size > 0) uses.set(font, letters);
  };
  for (const { type, text = "", font, fontStyle, rubySpans = [], rangeFormats = [] } of elements) {
    if (type !== "text" && type !== "bubble") continue;
    const family = font || BUBBLE_FONT_FAMILY_DEFAULT;
    add(family, fontStyle ?? BUBBLE_FONT_STYLE_DEFAULT, text + rubySpans.map(({ ruby }) => ruby).join(""));
    for (const range of rangeFormats) if (range.fontStyle) add(family, range.fontStyle, text.slice(range.start, range.end));
  }
  return new Map([...uses].map(([font, letters]) => [font, [...letters].join("")]));
}

const BUILT_IN = new Set(["pretendard", "pretendard variable", "sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui"]);

/** 앱이 받아 올 줄 모르는 글꼴 이름. 작가가 업로드한 글꼴이거나 기기에 설치된 글꼴이다. */
export function studioUnlistedFonts(elements: readonly StudioFontUser[]): string[] {
  const names = new Map<string, string>();
  for (const { font } of elements) {
    const name = firstCssFontFamilyName(font), key = name.toLowerCase();
    if (name && !BUILT_IN.has(key) && !findStudioPresetFont(name) && !findStudioGoogleFont(name)) names.set(key, name);
  }
  return [...names.values()].sort();
}
