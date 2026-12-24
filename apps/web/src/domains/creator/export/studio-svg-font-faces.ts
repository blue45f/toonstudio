import { pretendardFaceSource } from "@/shared/lib/pretendard-family";

import { blobToDataUrl } from "../drawing/vector-fill-reference-io";
import { BUBBLE_FONT_FAMILY_DEFAULT, BUBBLE_FONT_STYLE_DEFAULT } from "../lettering/studio-bubble-text-fit";
import { escapeXml } from "./studio-svg-export-geometry";

import type { SvgExportEl } from "./studio-svg-export-types";

/** 웹 글꼴 목록을 받아 볼 수 있는 곳. 그 밖의 다른 출처 스타일시트는 건드리지 않는다. */
const FONT_LIST_ORIGIN = "https://fonts.googleapis.com";
const FONT_FILE_ORIGIN = "https://fonts.gstatic.com";

/** 글꼴 모양(굵기와 기울기까지)마다 그 모양으로 적은 글자. */
export function studioSvgFontUses(elements: readonly SvgExportEl[]): Map<string, string> {
  const uses = new Map<string, Set<string>>();
  const add = (family: string, fontStyle: string, text: string) => {
    const font = `${fontStyle.includes("italic") ? "italic " : ""}${fontStyle.includes("bold") ? 700 : 400} 16px ${family}`;
    const letters = uses.get(font) ?? new Set<string>();
    for (const letter of text) letters.add(letter);
    if (letters.size > 0) uses.set(font, letters);
  };
  for (const el of elements) {
    if (el.type !== "text" && el.type !== "bubble") continue;
    const family = el.font || BUBBLE_FONT_FAMILY_DEFAULT;
    add(family, el.fontStyle ?? BUBBLE_FONT_STYLE_DEFAULT, el.text + (el.rubySpans ?? []).map(({ ruby }) => ruby).join(""));
    for (const { start, end, fontStyle } of el.rangeFormats ?? []) if (fontStyle) add(family, fontStyle, el.text.slice(start, end));
  }
  return new Map([...uses].map(([font, letters]) => [font, [...letters].join("")]));
}

type Face = Pick<FontFace, "family" | "style" | "weight" | "unicodeRange">;

const bareName = (family: string) => family.replace(/["']/gu, "").trim();
const faceKey = ({ family, style, weight, unicodeRange }: Face) => [
  bareName(family), style || "normal", (weight || "400").replace("normal", "400").replace("bold", "700"),
  (unicodeRange || "U+0-10FFFF").toUpperCase().replace(/\s/gu, ""),
].join("|");

/** 스타일시트에 적힌 글꼴 면의 파일 주소. 브라우저는 글꼴 면에서 파일을 알려 주지 않는다. */
async function listedFiles(signal?: AbortSignal): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      // 다른 출처의 목록은 바로 읽을 수 없어 글로 받아 읽는다.
      if (!sheet.href?.startsWith(`${FONT_LIST_ORIGIN}/`)) continue;
      const copy = new CSSStyleSheet();
      const response = await fetch(sheet.href, { signal, credentials: "omit" }).catch(() => null);
      if (!response?.ok) continue;
      copy.replaceSync(await response.text());
      rules = copy.cssRules;
    }
    for (const rule of rules) {
      if (!rule.cssText.startsWith("@font-face")) continue;
      const { style } = rule as CSSFontFaceRule, read = (name: string) => style.getPropertyValue(name);
      const file = fileOf(read("src"), sheet.href ?? document.baseURI);
      if (file) files.set(faceKey({ family: read("font-family"), style: read("font-style"), weight: read("font-weight"), unicodeRange: read("unicode-range") }), file);
    }
  }
  return files;
}

function fileOf(src: string, base: string): string | null {
  const url = /url\(\s*["']?([^"')]+)["']?\s*\)/u.exec(src)?.[1];
  if (!url) return null;
  const file = new URL(url, base);
  return file.protocol === "data:" || file.origin === location.origin || file.origin === FONT_FILE_ORIGIN ? file.href : null;
}

/**
 * 그림이 된 SVG는 화면이 받아 둔 글꼴을 쓰지 못해, 합성본의 대사가 기기의 기본 글꼴로 바뀐다. 대사에 쓰인 글꼴 파일을
 * 담은 `<style>`을 돌려준다. 어느 조각이 필요한지는 브라우저가 고른 대로 따르고, 기기에 설치된 글꼴은 그림에서도 보이므로
 * 담지 않는다. 담을 글꼴이 없으면 빈 글이다.
 */
export async function collectStudioSvgFontFaces(elements: readonly SvgExportEl[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const uses = studioSvgFontUses(elements);
  if (uses.size === 0 || typeof document === "undefined" || !document.fonts?.load) return "";
  const faces = new Map<string, FontFace>();
  await Promise.all([...uses].map(async ([font, letters]) => {
    for (const face of await document.fonts.load(font, letters).catch(() => [])) faces.set(faceKey(face), face);
  }));
  let listed: Promise<Map<string, string>> | undefined;
  const rules = await Promise.all([...faces].map(async ([key, face]) => {
    const own = pretendardFaceSource(face);
    const file = own ? fileOf(own, document.baseURI) : (await (listed ??= listedFiles(signal))).get(key);
    const response = file ? await fetch(file, { signal, credentials: "omit" }).catch(() => null) : null;
    if (!response?.ok) return "";
    const data = await blobToDataUrl(await response.blob(), signal);
    return `@font-face{font-family:"${escapeXml(bareName(face.family))}";font-style:${face.style || "normal"};font-weight:${face.weight || "400"};`
      + `unicode-range:${face.unicodeRange || "U+0-10FFFF"};src:url("${data}")}`;
  }));
  signal?.throwIfAborted();
  const css = rules.join("");
  return css && `<style>${css}</style>`;
}
