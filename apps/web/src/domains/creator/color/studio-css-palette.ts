import { MAX_COLORS_PER_PALETTE } from "../studio-palette-library";

/**
 * CSS 팔레트 읽기·단일 클래스 직렬화.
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

const MAX_CSS_BYTES = 4 * 1024 * 1024;
const MAX_CSS_RULES = 4_096;

/** Scan each code unit once; comments inside quoted strings remain literal. */
function stripCssComments(text: string): string | null {
  const chunks: string[] = [];
  let start = 0;
  let quote = "";
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "/" && text[index + 1] === "*") {
      const end = text.indexOf("*/", index + 2);
      if (end < 0) return null;
      chunks.push(text.slice(start, index), " ");
      index = end + 1;
      start = end + 2;
    }
  }
  if (quote) return null;
  chunks.push(text.slice(start));
  return chunks.join("");
}

/** CSS numbers exclude empty strings, JavaScript hex literals and infinities. */
function cssNumber(value: string): number | null {
  if (value.length > 64 || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function channel(token: string): number | null {
  const value = token.trim();
  const percent = value.endsWith("%");
  const number = cssNumber(percent ? value.slice(0, -1) : value);
  return number === null ? null : Math.min(255, Math.max(0, percent ? (number / 100) * 255 : number));
}

function alphaOf(token: string | undefined): number | null {
  if (token === undefined) return 1;
  const value = token.trim();
  const percent = value.endsWith("%");
  const number = cssNumber(percent ? value.slice(0, -1) : value);
  return number === null ? null : Math.min(1, Math.max(0, percent ? number / 100 : number));
}

/** Comma syntax and modern space/slash syntax must not be mixed. */
function functionChannels(body: string): { channels: string[]; alpha?: string } | null {
  if (body.includes(",")) {
    if (body.includes("/")) return null;
    const channels = body.split(",").map((token) => token.trim());
    const alpha = channels.length === 4 ? channels.pop() : undefined;
    return channels.length === 3 ? { channels, alpha } : null;
  }
  const parts = body.split("/");
  if (parts.length > 2) return null;
  const channels = parts[0]!.trim().split(/\s+/u);
  return channels.length === 3 ? { channels, alpha: parts[1]?.trim() } : null;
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
  const match = /^rgba?\(([\s\S]*)\)$/iu.exec(value.trim());
  const parsed = match ? functionChannels(match[1]!.trim()) : null;
  if (!parsed) return null;
  const channels = parsed.channels.map(channel);
  const alpha = alphaOf(parsed.alpha);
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
  const number = cssNumber(value.slice(0, -1));
  return number === null ? null : Math.min(1, Math.max(0, number / 100));
}

function hueDegrees(token: string): number | null {
  const value = token.trim().toLowerCase();
  const unit = /(deg|grad|rad|turn)$/u.exec(value)?.[1];
  const number = cssNumber(unit ? value.slice(0, -unit.length) : value);
  if (number === null) return null;
  const degrees = number * (unit === "turn" ? 360 : unit === "grad" ? 0.9 : unit === "rad" ? 180 / Math.PI : 1);
  return Number.isFinite(degrees) ? degrees : null;
}

function parseHsl(value: string): ParsedColor | null {
  const match = /^hsla?\(([\s\S]*)\)$/iu.exec(value.trim());
  const parsed = match ? functionChannels(match[1]!.trim()) : null;
  if (!parsed) return null;
  const hue = hueDegrees(parsed.channels[0]!);
  const saturation = percentUnit(parsed.channels[1]!);
  const lightness = percentUnit(parsed.channels[2]!);
  const alpha = alphaOf(parsed.alpha);
  if (hue === null || saturation === null || lightness === null || alpha === null) return null;
  const [red, green, blue] = hslToRgb(hue, saturation, lightness);
  return { hex: rgbHex(red, green, blue), alpha };
}

function parseCssColor(value: string): ParsedColor | null {
  if (value.length > 256) return null;
  return parseHex(value) ?? parseRgb(value) ?? parseHsl(value);
}

interface CssRule {
  readonly selector: string;
  readonly body: string;
}

/** Flat palette rules only; reject incomplete or nested rules without backtracking. */
function flatRules(text: string): CssRule[] | null {
  const rules: CssRule[] = [];
  let start = 0;
  let selector: string | null = null;
  let quote = "";
  let parentheses = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(") parentheses += 1;
    else if (character === ")") {
      parentheses -= 1;
      if (parentheses < 0) return null;
    } else if (parentheses === 0 && character === "{") {
      if (selector !== null || rules.length >= MAX_CSS_RULES) return null;
      selector = text.slice(start, index).trim();
      if (!selector) return null;
      start = index + 1;
    } else if (parentheses === 0 && character === "}") {
      if (selector === null) return null;
      rules.push({ selector, body: text.slice(start, index) });
      selector = null;
      start = index + 1;
    }
  }
  if (quote || parentheses !== 0 || selector !== null || text.slice(start).trim()) return null;
  return rules;
}

/** Delimit declarations outside quoted strings and function arguments only. */
function* declarations(body: string): Generator<{ property: string; value: string; important: boolean }> {
  let start = 0;
  let quote = "";
  let parentheses = 0;
  for (let index = 0; index <= body.length; index += 1) {
    const character = body[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") quote = character;
    else if (character === "(") parentheses += 1;
    else if (character === ")") parentheses -= 1;
    else if (index === body.length || (character === ";" && parentheses === 0)) {
      const part = body.slice(start, index);
      start = index + 1;
      const colon = part.indexOf(":");
      if (colon < 0) continue;
      const property = part.slice(0, colon).trim();
      const raw = part.slice(colon + 1).trim();
      const important = /!\s*important\s*$/iu.test(raw);
      const value = important ? raw.replace(/!\s*important\s*$/iu, "").trim() : raw;
      yield { property, value, important };
    }
  }
}

function appendColor(colors: StudioCssPaletteColor[], color: StudioCssPaletteColor): void {
  // One extra swatch lets the interchange layer report truncation; validate the rest.
  if (colors.length <= MAX_COLORS_PER_PALETTE) colors.push(color);
}

function invalidPalette(): StudioCssPaletteRead {
  return { name: "CSS 클래스 팔레트", colors: [], skipped: 0, alphaDiscarded: false, fatal: true };
}

/** 클래스 color 견본을 읽고, 없으면 CSS 변수를 읽는다. 문법 오류는 fatal이다. */
export function readStudioCssPalette(text: string): StudioCssPaletteRead {
  if (text.length > MAX_CSS_BYTES || new TextEncoder().encode(text).byteLength > MAX_CSS_BYTES) {
    return invalidPalette();
  }
  const stripped = stripCssComments(text);
  const rules = stripped === null ? null : flatRules(stripped);
  if (rules === null) return invalidPalette();
  const colors: StudioCssPaletteColor[] = [];
  const variables: StudioCssPaletteColor[] = [];
  let alphaDiscarded = false;
  let variableAlphaDiscarded = false;
  let skipped = 0;
  let nonClassColor = false;
  for (const rule of rules) {
    let selected: { value: string; important: boolean } | undefined;
    for (const declaration of declarations(rule.body)) {
      if (declaration.property.toLowerCase() === "color") {
        if (!selected?.important || declaration.important) selected = declaration;
      } else if (/^--[\p{L}\p{N}_-]{1,255}$/u.test(declaration.property)) {
        const parsed = parseCssColor(declaration.value);
        if (!parsed) skipped += 1;
        else {
          variableAlphaDiscarded ||= parsed.alpha < 1;
          const name = declaration.property.slice(2).replaceAll("-", " ").trim() || "색상";
          appendColor(variables, { hex: parsed.hex, name });
        }
      }
    }
    if (!selected) continue;
    const className = /^\.([\p{L}\p{N}_-]{0,255})$/u.exec(rule.selector);
    if (!className) {
      nonClassColor = true;
      continue;
    }
    const parsed = parseCssColor(selected.value);
    if (!parsed) return invalidPalette();
    alphaDiscarded ||= parsed.alpha < 1;
    appendColor(colors, { hex: parsed.hex, name: className[1]!.trim() || "색상" });
  }
  if (colors.length > 0) {
    return nonClassColor ? invalidPalette() : {
      name: "CSS 클래스 팔레트", colors, skipped: 0, alphaDiscarded, fatal: false,
    };
  }
  // Existing variable files may also contain ordinary :root/body color declarations.
  if (nonClassColor && variables.length === 0 && skipped === 0) return invalidPalette();
  return {
    name: "CSS 변수 팔레트", colors: variables, skipped,
    alphaDiscarded: variableAlphaDiscarded, fatal: false,
  };
}

/** `readStudioCssPalette`와 1:1 무손실 왕복되는 단일 클래스(`.스와치명 { color: #rrggbb; }`) CSS 문자열을 조립한다. */
export function formatStudioCssClassPalette(
  paletteName: string,
  colors: ReadonlyArray<{ readonly hex: string; readonly name?: string }>,
): string {
  const used = new Set<string>();
  const safeCommentTitle = paletteName.replace(/\*\//gu, "* /");
  const lines = [`/* ${safeCommentTitle} — ToonStudio CSS Class Palette */`];
  colors.forEach((color, index) => {
    const base =
      (color.name ?? "")
        .normalize("NFC")
        .replace(/[^\p{L}\p{N}_-]+/gu, "_")
        .replace(/^_+|_+$/gu, "")
        .slice(0, 240) || `색상-${index + 1}`;
    let className = base;
    let suffix = 2;
    while (used.has(className)) {
      className = `${base.slice(0, 232)}-${suffix++}`;
    }
    used.add(className);
    lines.push(`.${className} {`, `  color: ${color.hex};`, "}");
  });
  lines.push("");
  return lines.join("\n");
}
