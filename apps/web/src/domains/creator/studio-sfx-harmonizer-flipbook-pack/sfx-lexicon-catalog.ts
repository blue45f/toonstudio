/**
 * Clean-Plate 비파괴 효과음(SFX) 다국어(ko·en·ja·es·th) 의성어 사전 및 로캘 메타데이터.
 */

export const SUPPORTED_SFX_LOCALES = ["ko", "en", "ja", "es", "th"] as const;
export type SupportedSfxLocale = (typeof SUPPORTED_SFX_LOCALES)[number];

export const CANONICAL_KOREAN_SFX_TOKENS = [
  "쿵!",
  "스윽",
  "두근",
  "번쩍",
  "콰앙!",
  "우르릉",
  "찰칵",
  "휘익",
] as const;
export type CanonicalKoreanSfxToken = (typeof CANONICAL_KOREAN_SFX_TOKENS)[number];

export const SFX_BRUSH_STYLES = [
  "ink-brush",
  "impact-block",
  "whisper-hand",
  "electric-jagged",
] as const;
export type SfxBrushStyle = (typeof SFX_BRUSH_STYLES)[number];

export type SfxWritingOrientation = "horizontal" | "vertical";

export interface SfxLocaleMetadata {
  readonly locale: SupportedSfxLocale;
  readonly nativeLabel: string;
  readonly koreanLabel: string;
  readonly preferredOrientation: SfxWritingOrientation;
  readonly glyphAspectRatio: number;
}

export const SFX_LOCALE_METADATA: Readonly<Record<SupportedSfxLocale, SfxLocaleMetadata>> =
  Object.freeze({
    ko: Object.freeze({
      locale: "ko",
      nativeLabel: "한국어",
      koreanLabel: "한국어",
      preferredOrientation: "horizontal",
      glyphAspectRatio: 0.96,
    }),
    en: Object.freeze({
      locale: "en",
      nativeLabel: "English",
      koreanLabel: "영어",
      preferredOrientation: "horizontal",
      glyphAspectRatio: 0.72,
    }),
    ja: Object.freeze({
      locale: "ja",
      nativeLabel: "日本語",
      koreanLabel: "일본어",
      preferredOrientation: "vertical",
      glyphAspectRatio: 0.94,
    }),
    es: Object.freeze({
      locale: "es",
      nativeLabel: "Español",
      koreanLabel: "스페인어",
      preferredOrientation: "horizontal",
      glyphAspectRatio: 0.74,
    }),
    th: Object.freeze({
      locale: "th",
      nativeLabel: "ไทย",
      koreanLabel: "태국어",
      preferredOrientation: "horizontal",
      glyphAspectRatio: 0.82,
    }),
  });

export interface SfxLexiconEntry {
  readonly text: string;
  readonly orientation: SfxWritingOrientation;
  readonly widthScale: number;
  readonly letterSpacingEm: number;
  readonly visualWeight: number;
}

export const SFX_MULTILINGUAL_LEXICON: Readonly<
  Record<CanonicalKoreanSfxToken, Readonly<Record<SupportedSfxLocale, SfxLexiconEntry>>>
> = Object.freeze({
  "쿵!": Object.freeze({
    ko: Object.freeze({ text: "쿵!", orientation: "horizontal", widthScale: 1.0, letterSpacingEm: 0.04, visualWeight: 1.16 }),
    en: Object.freeze({ text: "BOOM!", orientation: "horizontal", widthScale: 1.22, letterSpacingEm: 0.06, visualWeight: 1.2 }),
    ja: Object.freeze({ text: "ドン!", orientation: "vertical", widthScale: 0.94, letterSpacingEm: 0.05, visualWeight: 1.16 }),
    es: Object.freeze({ text: "¡BUM!", orientation: "horizontal", widthScale: 1.14, letterSpacingEm: 0.05, visualWeight: 1.15 }),
    th: Object.freeze({ text: "ตูม!", orientation: "horizontal", widthScale: 1.04, letterSpacingEm: 0.03, visualWeight: 1.12 }),
  }),
  "스윽": Object.freeze({
    ko: Object.freeze({ text: "스윽", orientation: "horizontal", widthScale: 1.0, letterSpacingEm: 0.06, visualWeight: 0.88 }),
    en: Object.freeze({ text: "SWISH", orientation: "horizontal", widthScale: 1.16, letterSpacingEm: 0.05, visualWeight: 0.92 }),
    ja: Object.freeze({ text: "スッ", orientation: "vertical", widthScale: 0.92, letterSpacingEm: 0.04, visualWeight: 0.88 }),
    es: Object.freeze({ text: "FUUUSH", orientation: "horizontal", widthScale: 1.24, letterSpacingEm: 0.04, visualWeight: 0.9 }),
    th: Object.freeze({ text: "ฟุ่บ", orientation: "horizontal", widthScale: 1.02, letterSpacingEm: 0.02, visualWeight: 0.88 }),
  }),
  "두근": Object.freeze({
    ko: Object.freeze({ text: "두근", orientation: "horizontal", widthScale: 1.0, letterSpacingEm: 0.05, visualWeight: 0.98 }),
    en: Object.freeze({ text: "BA-DUMP", orientation: "horizontal", widthScale: 1.28, letterSpacingEm: 0.04, visualWeight: 1.02 }),
    ja: Object.freeze({ text: "ドキッ", orientation: "vertical", widthScale: 0.95, letterSpacingEm: 0.04, visualWeight: 1.0 }),
    es: Object.freeze({ text: "PUM-PUM", orientation: "horizontal", widthScale: 1.26, letterSpacingEm: 0.04, visualWeight: 1.0 }),
    th: Object.freeze({ text: "ตึกตัก", orientation: "horizontal", widthScale: 1.12, letterSpacingEm: 0.02, visualWeight: 0.96 }),
  }),
  "번쩍": Object.freeze({
    ko: Object.freeze({ text: "번쩍", orientation: "horizontal", widthScale: 1.0, letterSpacingEm: 0.04, visualWeight: 1.12 }),
    en: Object.freeze({ text: "FLASH!", orientation: "horizontal", widthScale: 1.22, letterSpacingEm: 0.06, visualWeight: 1.15 }),
    ja: Object.freeze({ text: "ピカッ", orientation: "vertical", widthScale: 0.94, letterSpacingEm: 0.05, visualWeight: 1.12 }),
    es: Object.freeze({ text: "¡ZAS!", orientation: "horizontal", widthScale: 1.08, letterSpacingEm: 0.05, visualWeight: 1.12 }),
    th: Object.freeze({ text: "แวบ!", orientation: "horizontal", widthScale: 1.04, letterSpacingEm: 0.03, visualWeight: 1.1 }),
  }),
  "콰앙!": Object.freeze({
    ko: Object.freeze({ text: "콰앙!", orientation: "horizontal", widthScale: 1.06, letterSpacingEm: 0.04, visualWeight: 1.26 }),
    en: Object.freeze({ text: "CRASH!", orientation: "horizontal", widthScale: 1.26, letterSpacingEm: 0.06, visualWeight: 1.28 }),
    ja: Object.freeze({ text: "ドゴォン!", orientation: "vertical", widthScale: 1.02, letterSpacingEm: 0.04, visualWeight: 1.25 }),
    es: Object.freeze({ text: "¡CRAC!", orientation: "horizontal", widthScale: 1.16, letterSpacingEm: 0.05, visualWeight: 1.22 }),
    th: Object.freeze({ text: "โครม!", orientation: "horizontal", widthScale: 1.1, letterSpacingEm: 0.03, visualWeight: 1.22 }),
  }),
  "우르릉": Object.freeze({
    ko: Object.freeze({ text: "우르릉", orientation: "horizontal", widthScale: 1.08, letterSpacingEm: 0.05, visualWeight: 1.1 }),
    en: Object.freeze({ text: "RUMBLE", orientation: "horizontal", widthScale: 1.24, letterSpacingEm: 0.05, visualWeight: 1.12 }),
    ja: Object.freeze({ text: "ゴゴゴ", orientation: "vertical", widthScale: 0.96, letterSpacingEm: 0.06, visualWeight: 1.14 }),
    es: Object.freeze({ text: "¡BRUUM!", orientation: "horizontal", widthScale: 1.24, letterSpacingEm: 0.05, visualWeight: 1.12 }),
    th: Object.freeze({ text: "ครืน", orientation: "horizontal", widthScale: 1.04, letterSpacingEm: 0.03, visualWeight: 1.08 }),
  }),
  "찰칵": Object.freeze({
    ko: Object.freeze({ text: "찰칵", orientation: "horizontal", widthScale: 0.96, letterSpacingEm: 0.04, visualWeight: 0.94 }),
    en: Object.freeze({ text: "CLICK", orientation: "horizontal", widthScale: 1.12, letterSpacingEm: 0.05, visualWeight: 0.96 }),
    ja: Object.freeze({ text: "カシャッ", orientation: "vertical", widthScale: 0.96, letterSpacingEm: 0.04, visualWeight: 0.96 }),
    es: Object.freeze({ text: "¡CLIC!", orientation: "horizontal", widthScale: 1.1, letterSpacingEm: 0.05, visualWeight: 0.95 }),
    th: Object.freeze({ text: "แชะ", orientation: "horizontal", widthScale: 0.98, letterSpacingEm: 0.02, visualWeight: 0.94 }),
  }),
  "휘익": Object.freeze({
    ko: Object.freeze({ text: "휘익", orientation: "horizontal", widthScale: 1.0, letterSpacingEm: 0.06, visualWeight: 0.9 }),
    en: Object.freeze({ text: "WHOOSH", orientation: "horizontal", widthScale: 1.26, letterSpacingEm: 0.05, visualWeight: 0.94 }),
    ja: Object.freeze({ text: "ヒュッ", orientation: "vertical", widthScale: 0.94, letterSpacingEm: 0.05, visualWeight: 0.92 }),
    es: Object.freeze({ text: "¡ZUUM!", orientation: "horizontal", widthScale: 1.16, letterSpacingEm: 0.05, visualWeight: 0.94 }),
    th: Object.freeze({ text: "ฟิ้ว", orientation: "horizontal", widthScale: 1.0, letterSpacingEm: 0.03, visualWeight: 0.9 }),
  }),
});

// 제어 문자(C0/C1)와 Bidi 제어·제로폭 문자를 제거한다(U+202A–202E, U+2066–2069, U+200E–200F, U+200B).
const UNSAFE_SFX_CONTROL_RE =
  /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu;

export function isSupportedSfxLocale(value: string): value is SupportedSfxLocale {
  return (SUPPORTED_SFX_LOCALES as readonly string[]).includes(value);
}

export function isCanonicalKoreanSfxToken(value: string): value is CanonicalKoreanSfxToken {
  return (CANONICAL_KOREAN_SFX_TOKENS as readonly string[]).includes(value);
}

/**
 * NFC 정규화 및 제어·Bidi 문자 제거 후 Intl.Segmenter(미지원 시 무손실 정규식 폴백)로
 * 국제 그래핌 클러스터를 분할한다. 태국어 결합 모음·성조와 선행 결합 문자를 보존한다.
 */
export function splitSfxGraphemes(text: string, locale?: string): readonly string[] {
  const sanitized = text.normalize("NFC").replace(UNSAFE_SFX_CONTROL_RE, "").trim();
  if (sanitized.length === 0) return [];

  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const safeLocale = locale && isSupportedSfxLocale(locale) ? locale : "und";
    const segmenter = new Intl.Segmenter(safeLocale, { granularity: "grapheme" });
    const segments: string[] = [];
    for (const part of segmenter.segment(sanitized)) {
      if (part.segment.length > 0) segments.push(part.segment);
    }
    if (segments.length > 0) return segments;
  }

  const fallbackMatches = sanitized.match(/(?:\P{M}\p{M}*|\p{M}+)/gu);
  if (fallbackMatches && fallbackMatches.length > 0) return fallbackMatches;
  return Array.from(sanitized);
}
