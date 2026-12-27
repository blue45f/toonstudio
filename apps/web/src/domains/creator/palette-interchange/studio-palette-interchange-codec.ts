
import { MAX_COLORS_PER_PALETTE } from "../color/palette-library";

/** Palette files stay deliberately small enough to parse synchronously without blocking Studio. */
export const STUDIO_PALETTE_INTERCHANGE_LIMITS = Object.freeze({
  maxBytes: 4 * 1024 * 1024,
  maxColors: MAX_COLORS_PER_PALETTE,
  maxBlocks: 4_096,
  maxNameCodeUnits: 255,
});

export const STUDIO_INDEXED_PALETTE_MAX_COLORS = 256;
export const STUDIO_ACT_TABLE_BYTES = STUDIO_INDEXED_PALETTE_MAX_COLORS * 3;
export const STUDIO_ACT_EXTENDED_BYTES = STUDIO_ACT_TABLE_BYTES + 4;

export type StudioPaletteInterchangeFormat = "aco" | "act" | "ase" | "css" | "gpl" | "json" | "pal";
export type StudioPaletteColorSpace = "display-p3" | "srgb" | "unknown";

export interface StudioPaletteInterchangeColor {
  readonly hex: string;
  readonly name?: string;
  /** Optional source alpha. Current Studio swatches are opaque, so codecs report when this is lost. */
  readonly alpha?: number;
  readonly colorSpace?: StudioPaletteColorSpace;
}

export interface StudioPaletteInterchangeDocument {
  readonly name: string;
  readonly colors: readonly StudioPaletteInterchangeColor[];
}

export type StudioPaletteInterchangeWarningCode =
  | "alpha-discarded"
  | "color-skipped"
  | "names-discarded"
  | "non-rgb-converted"
  | "truncated"
  | "unknown-block-skipped"
  | "wide-gamut-clipped";

/** 같은 경고 코드라도 방출 지점(형식·방향)마다 원문이 달라 리졸버 키를 가르는 접미사. */
export type StudioPaletteInterchangeWarningVariant =
  | "aco" | "act" | "ase" | "css" | "export" | "gpl" | "import" | "json";

export interface StudioPaletteInterchangeWarning {
  readonly code: StudioPaletteInterchangeWarningCode;
  readonly variant?: StudioPaletteInterchangeWarningVariant;
  readonly params?: Readonly<Record<string, string>>;
}

export interface StudioPaletteInterchangeImportResult {
  readonly palette: StudioPaletteInterchangeDocument;
  readonly skippedColors: number;
  readonly truncated: boolean;
  readonly warnings: readonly StudioPaletteInterchangeWarning[];
}

export interface StudioPaletteInterchangeExportResult<T extends string | Uint8Array> {
  readonly data: T;
  readonly exportedColors: number;
  readonly skippedColors: number;
  readonly truncated: boolean;
  readonly warnings: readonly StudioPaletteInterchangeWarning[];
}

export type StudioPaletteInterchangeErrorCode =
  | "empty"
  | "invalid"
  | "no-colors"
  | "size"
  | "unsupported-version";

/**
 * A4 D4 (R11): 생산자는 표시 문구 대신 구조화 코드만 방출한다(message = 코드).
 * 문구는 표시 지점에서 리졸버(status-i18n/studio-producer-error-i18n.ts의
 * palette 구간 — resolveStudioPaletteInterchangeError)로 해석한다.
 */
export class StudioPaletteInterchangeError extends Error {
  constructor(readonly code: StudioPaletteInterchangeErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = "StudioPaletteInterchangeError";
  }
}

export const textEncoder = new TextEncoder();
const fatalTextDecoder = new TextDecoder("utf-8", { fatal: true });

export function fail(code: StudioPaletteInterchangeErrorCode, cause?: unknown): never {
  throw new StudioPaletteInterchangeError(code, cause === undefined ? undefined : { cause });
}

export function assertByteBudget(byteLength: number): void {
  if (!Number.isSafeInteger(byteLength) || byteLength < 1) fail("empty");
  if (byteLength > STUDIO_PALETTE_INTERCHANGE_LIMITS.maxBytes) fail("size");
}

export function decodeText(input: string | Uint8Array): string {
  if (typeof input === "string") {
    assertByteBudget(textEncoder.encode(input).byteLength);
    return input.replace(/^\uFEFF/u, "");
  }
  assertByteBudget(input.byteLength);
  try {
    return fatalTextDecoder.decode(input).replace(/^\uFEFF/u, "");
  } catch (error) {
    return fail("invalid", error);
  }
}

export function inputBytes(input: Uint8Array | ArrayBuffer): Uint8Array {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  assertByteBudget(bytes.byteLength);
  return bytes;
}

export function cleanName(value: unknown, fallback = "가져온 팔레트"): string {
  if (typeof value !== "string") return fallback;
  let cleaned = Array.from(value.normalize("NFC"))
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 0x20 && codePoint !== 0x7f;
    })
    .join("")
    .trim();
  cleaned = cleaned.slice(0, STUDIO_PALETTE_INTERCHANGE_LIMITS.maxNameCodeUnits);
  const finalCodeUnit = cleaned.charCodeAt(cleaned.length - 1);
  if (finalCodeUnit >= 0xd800 && finalCodeUnit <= 0xdbff) cleaned = cleaned.slice(0, -1);
  return cleaned || fallback;
}

function toHexByte(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
}

export function rgbHex(red: number, green: number, blue: number): string {
  return `#${toHexByte(red)}${toHexByte(green)}${toHexByte(blue)}`;
}

interface ParsedColorToken {
  readonly hex: string;
  readonly alpha: number;
}

export function parseHexColorToken(value: string): ParsedColorToken | null {
  const match = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu.exec(value.trim());
  if (!match) return null;
  const raw = match[1]!.toLowerCase();
  const expanded = raw.length <= 4 ? Array.from(raw, (character) => character + character).join("") : raw;
  return {
    hex: `#${expanded.slice(0, 6)}`,
    alpha: expanded.length === 8 ? parseInt(expanded.slice(6), 16) / 255 : 1,
  };
}

export function warning(
  code: StudioPaletteInterchangeWarningCode,
  params?: Readonly<Record<string, string>>,
  variant?: StudioPaletteInterchangeWarningVariant
): StudioPaletteInterchangeWarning {
  return { code, ...(variant ? { variant } : {}), ...(params ? { params } : {}) };
}

export function uniqueWarnings(
  warnings: readonly StudioPaletteInterchangeWarning[]
): StudioPaletteInterchangeWarning[] {
  const seen = new Set<string>();
  return warnings.filter((item) => {
    const key = `${item.code}:${item.variant ?? ""}:${JSON.stringify(item.params ?? {})}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function finalizeImport(
  name: string,
  colors: StudioPaletteInterchangeColor[],
  skippedColors: number,
  warnings: StudioPaletteInterchangeWarning[]
): StudioPaletteInterchangeImportResult {
  if (colors.length === 0) fail("no-colors");
  const truncated = colors.length > STUDIO_PALETTE_INTERCHANGE_LIMITS.maxColors;
  if (truncated) {
    warnings.push(warning("truncated", { max: String(STUDIO_PALETTE_INTERCHANGE_LIMITS.maxColors) }, "import"));
  }
  return {
    palette: {
      name: cleanName(name),
      colors: colors.slice(0, STUDIO_PALETTE_INTERCHANGE_LIMITS.maxColors),
    },
    skippedColors,
    truncated,
    warnings: uniqueWarnings(warnings),
  };
}

export interface PreparedPalette {
  readonly colors: StudioPaletteInterchangeColor[];
  readonly name: string;
  readonly skippedColors: number;
  readonly truncated: boolean;
  readonly warnings: StudioPaletteInterchangeWarning[];
}

export function prepareExport(
  palette: StudioPaletteInterchangeDocument,
  maxColors: number = STUDIO_PALETTE_INTERCHANGE_LIMITS.maxColors
): PreparedPalette {
  const warnings: StudioPaletteInterchangeWarning[] = [];
  const colors: StudioPaletteInterchangeColor[] = [];
  let skippedColors = 0;
  for (const candidate of palette.colors) {
    const parsed = parseHexColorToken(candidate.hex);
    if (!parsed) {
      skippedColors++;
      continue;
    }
    const alpha = candidate.alpha ?? parsed.alpha;
    if (Number.isFinite(alpha) && alpha < 1) {
      warnings.push(warning("alpha-discarded"));
    }
    if (candidate.colorSpace && candidate.colorSpace !== "srgb") {
      warnings.push(warning("wide-gamut-clipped"));
    }
    colors.push({ hex: parsed.hex, ...(candidate.name ? { name: cleanName(candidate.name, "색상") } : {}) });
  }
  const truncated = colors.length > maxColors;
  if (truncated) warnings.push(warning("truncated", { max: String(maxColors) }, "export"));
  const limited = colors.slice(0, maxColors);
  if (limited.length === 0) fail("no-colors");
  if (skippedColors > 0) warnings.push(warning("color-skipped", { count: String(skippedColors) }));
  return {
    colors: limited,
    name: cleanName(palette.name, "ToonStudio 팔레트"),
    skippedColors,
    truncated,
    warnings,
  };
}
