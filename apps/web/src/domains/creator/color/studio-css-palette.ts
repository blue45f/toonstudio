/**
 * CSS 팔레트 읽기.
 * 클래스 규칙의 color 속성만 견본으로 본다. 클래스 규칙이 없으면 CSS 변수를 읽는다.
 */

export interface StudioCssPaletteColor {
  readonly hex: string;
  readonly name: string;
}

export interface StudioCssPaletteRead {
  readonly name: string;
  readonly colors: readonly StudioCssPaletteColor[];
  readonly skipped: number;
  readonly alphaDiscarded: boolean;
  readonly fatal: boolean;
}

interface ParsedColor {
  readonly hex: string;
  readonly alpha: number;
}

function hexByte(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
}

function rgbHex(red: number, green: number, blue: number): string {
  return `#${hexByte(red)}${hexByte(green)}${hexByte(blue)}`;
}

function stripCssComments(text: string): string | null {
  let out = "";
  let index = 0;
  while (index < text.length) {
    if (text.startsWith("/*", index)) {
      const end = text.indexOf("*/", index + 2);
      if (end < 0) return null;
      out += " ";
      index = end + 2;
      continue;
    }
    out += text[index];
    index += 1;
  }
  return out;
}

function channel(token: string): number | null {
  const value = token.trim();
  if (value.endsWith("%")) {
    const number = Number(value.slice(0, -1));
    return Number.isFinite(number) ? Math.min(255, Math.max(0, number * 2.55)) : null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(255, Math.max(0, number)) : null;
}

function alphaOf(token: string | undefined): number | null {
  if (token === undefined) return 1;
  const value = token.trim();
  const number = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value);
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : null;
}

function parseHex(value: string): ParsedColor | null {
  const match = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu.exec(value.trim());
  if (!match) return null;
  const raw = match[1]!.toLowerCase();
  const expanded = raw.length <= 4 ? Array.from(raw, (character) => character + character).join("") : raw;
  return {
    hex: `#${expanded.slice(0, 6)}`,
    alpha: expanded.length === 8 ? parseInt(expanded.slice(6), 16) / 255 : 1,
  };
}

function parseRgb(value: string): ParsedColor | null {
  const match = /^rgba?\((.*)\)$/iu.exec(value.trim());
  if (!match) return null;
  const body = match[1]!.trim();
  const slash = body.split("/");
  if (slash.length > 2) return null;
  const channelBody = slash[0]!.trim();
  const channelTokens = channelBody.includes(",")
    ? channelBody.split(",").map((token) => token.trim())
    : channelBody.split(/\s+/u);
  let alphaToken: string | undefined = slash[1]?.trim();
  if (channelTokens.length === 4 && alphaToken === undefined) alphaToken = channelTokens.pop();
  if (channelTokens.length !== 3) return null;
  const channels = channelTokens.map(channel);
  const alpha = alphaOf(alphaToken);
  if (channels.some((item) => item === null) || alpha === null) return null;
  return { hex: rgbHex(channels[0]!, channels[1]!, channels[2]!), alpha };
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const wrapped = ((hue % 360) + 360) % 360;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const sector = wrapped / 60;
  const x = chroma * (1 - Math.abs((sector % 2) - 1));
  const [red, green, blue] = sector < 1 ? [chroma, x, 0]
    : sector < 2 ? [x, chroma, 0]
      : sector < 3 ? [0, chroma, x]
        : sector < 4 ? [0, x, chroma]
          : sector < 5 ? [x, 0, chroma]
            : [chroma, 0, x];
  const match = lightness - chroma / 2;
  return [(red + match) * 255, (green + match) * 255, (blue + match) * 255];
}

function percentUnit(token: string): number | null {
  const value = token.trim();
  if (!value.endsWith("%")) return null;
  const number = Number(value.slice(0, -1));
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number / 100)) : null;
}

function parseHsl(value: string): ParsedColor | null {
  const match = /^hsla?\((.*)\)$/iu.exec(value.trim());
  if (!match) return null;
  const body = match[1]!.trim();
  const slash = body.split("/");
  if (slash.length > 2) return null;
  const parts = slash[0]!.includes(",")
    ? slash[0]!.split(",").map((token) => token.trim())
    : slash[0]!.trim().split(/\s+/u);
  const slashAlpha = slash[1]?.trim();
  const alphaToken = slashAlpha ?? (parts.length === 4 ? parts.pop() : undefined);
  if (parts.length !== 3) return null;
  const hue = Number(parts[0]);
  const saturation = percentUnit(parts[1]!);
  const lightness = percentUnit(parts[2]!);
  const alpha = alphaOf(alphaToken);
  if (!Number.isFinite(hue) || saturation === null || lightness === null || alpha === null) return null;
  const [red, green, blue] = hslToRgb(hue, saturation, lightness);
  return { hex: rgbHex(red, green, blue), alpha };
}

function parseCssColor(value: string): ParsedColor | null {
  return parseHex(value) ?? parseRgb(value) ?? parseHsl(value);
}

function colorDeclarations(body: string): string[] {
  const found: string[] = [];
  for (const part of body.split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    if (part.slice(0, colon).trim().toLowerCase() !== "color") continue;
    found.push(part.slice(colon + 1).trim());
  }
  return found;
}

function variableColors(text: string): { colors: StudioCssPaletteColor[]; skipped: number; alphaDiscarded: boolean } {
  const colors: StudioCssPaletteColor[] = [];
  let skipped = 0;
  let alphaDiscarded = false;
  const declaration = /--([\p{L}\p{N}_-]{1,255})\s*:\s*([^;{}]{1,256})\s*;/gu;
  for (const match of text.matchAll(declaration)) {
    const parsed = parseCssColor(match[2]!);
    if (!parsed) {
      skipped += 1;
      continue;
    }
    if (parsed.alpha < 1) alphaDiscarded = true;
    const name = match[1]!.replaceAll("-", " ").trim() || "색상";
    colors.push({ hex: parsed.hex, name });
  }
  return { colors, skipped, alphaDiscarded };
}

/** 클래스 color 견본을 읽고, 없으면 CSS 변수를 읽는다. 문법 오류는 fatal이다. */
export function readStudioCssPalette(text: string): StudioCssPaletteRead {
  const stripped = stripCssComments(text);
  if (stripped === null) {
    return { name: "CSS 클래스 팔레트", colors: [], skipped: 0, alphaDiscarded: false, fatal: true };
  }
  const colors: StudioCssPaletteColor[] = [];
  let alphaDiscarded = false;
  let sawClassRule = false;
  const rule = /([^{}]+)\{([^{}]*)\}/gu;
  for (const match of stripped.matchAll(rule)) {
    const selector = match[1]!.trim();
    const declarations = colorDeclarations(match[2]!);
    const className = /^\.([\p{L}\p{N}_-]*)$/u.exec(selector);
    if (!className) {
      if (declarations.length > 0) {
        return { name: "CSS 클래스 팔레트", colors: [], skipped: 0, alphaDiscarded: false, fatal: true };
      }
      continue;
    }
    if (declarations.length === 0) continue;
    sawClassRule = true;
    const parsed = parseCssColor(declarations[declarations.length - 1]!);
    if (!parsed) {
      return { name: "CSS 클래스 팔레트", colors: [], skipped: 0, alphaDiscarded: false, fatal: true };
    }
    if (parsed.alpha < 1) alphaDiscarded = true;
    colors.push({ hex: parsed.hex, name: className[1]!.trim() || "색상" });
  }
  if (sawClassRule) {
    return { name: "CSS 클래스 팔레트", colors, skipped: 0, alphaDiscarded, fatal: false };
  }
  const variables = variableColors(stripped);
  return {
    name: "CSS 변수 팔레트",
    colors: variables.colors,
    skipped: variables.skipped,
    alphaDiscarded: variables.alphaDiscarded,
    fatal: false,
  };
}
