import { STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";
import { getLocaleCandidates, markAuthoredI18nDictionaryLoaded, registerI18nLocaleEntries } from "@/shared/lib/i18n";

export const STUDIO_I18N_ASSET_LOCALES = [
  "af",
  "am",
  "ar",
  "as",
  "az",
  "be",
  "bg",
  "bn",
  "bs",
  "ca",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "eu",
  "fa",
  "fi",
  "fil",
  "fr",
  "gl",
  "gu",
  "he",
  "hi",
  "hr",
  "hu",
  "hy",
  "id",
  "is",
  "it",
  "ja",
  "ka",
  "kk",
  "km",
  "kn",
  "ko",
  "ky",
  "lo",
  "lt",
  "lv",
  "mk",
  "ml",
  "mn",
  "mr",
  "ms",
  "my",
  "ne",
  "nl",
  "no",
  "or",
  "pa",
  "pl",
  "pt",
  "ro",
  "ru",
  "si",
  "sk",
  "sl",
  "sq",
  "sr",
  "sv",
  "sw",
  "ta",
  "te",
  "th",
  "tr",
  "uk",
  "ur",
  "uz",
  "vi",
  "zh",
  "zh-hant",
  "zu",
] as const;
export const STUDIO_I18N_MAX_ASSET_CHARACTERS = 512_000;
export const STUDIO_I18N_MAX_ENTRY_COUNT = 2_000;
export const STUDIO_I18N_MAX_BUNDLE_CHARACTERS = 2_097_152;
export const STUDIO_I18N_MAX_BUNDLE_ENTRY_COUNT = 8_000;
export const STUDIO_I18N_MAX_VALUE_CHARACTERS = 4_000;

export type StudioI18nAssetLocale =
  (typeof STUDIO_I18N_ASSET_LOCALES)[number];

export type StudioI18nDictionary = Readonly<Record<string, string>>;

export interface StudioI18nLoaderOptions {
  readonly fetchImpl?: typeof fetch;
  readonly baseUrl?: string;
  readonly preferBundle?: boolean;
}

const pendingLoads = new Map<string, Promise<void>>();
const unavailableBundleLocales = new Set<string>();

function normalizedBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

export function studioI18nAssetUrl(
  locale: string,
  baseUrl = import.meta.env.BASE_URL,
  namespace = "mainMenu",
): string {
  return `${normalizedBaseUrl(baseUrl)}i18n/studio/${namespace}/${locale}.json`;
}

export function studioI18nBundleUrl(
  locale: string,
  baseUrl = import.meta.env.BASE_URL,
): string {
  return `${normalizedBaseUrl(baseUrl)}i18n/studio/${locale}.json`;
}

function parseStudioI18nDictionaryWithLimits(
  source: string,
  maxCharacters: number,
  maxEntryCount: number,
): StudioI18nDictionary | null {
  if (source.length === 0 || source.length > maxCharacters) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return null;
  }
  if (
    typeof parsed !== "object"
    || parsed === null
    || Array.isArray(parsed)
  ) {
    return null;
  }

  const entries = Object.entries(parsed);
  if (entries.length === 0 || entries.length > maxEntryCount) {
    return null;
  }
  const dictionary: Record<string, string> = Object.create(null);
  for (const [key, value] of entries) {
    if (
      !key.startsWith("studio.")
      || typeof value !== "string"
      || value.length === 0
      || value.length > STUDIO_I18N_MAX_VALUE_CHARACTERS
    ) {
      return null;
    }
    dictionary[key] = value;
  }
  return Object.freeze(dictionary);
}

export function parseStudioI18nDictionary(
  source: string,
): StudioI18nDictionary | null {
  return parseStudioI18nDictionaryWithLimits(
    source,
    STUDIO_I18N_MAX_ASSET_CHARACTERS,
    STUDIO_I18N_MAX_ENTRY_COUNT,
  );
}

export function parseStudioI18nBundleDictionary(
  source: string,
): StudioI18nDictionary | null {
  return parseStudioI18nDictionaryWithLimits(
    source,
    STUDIO_I18N_MAX_BUNDLE_CHARACTERS,
    STUDIO_I18N_MAX_BUNDLE_ENTRY_COUNT,
  );
}

export async function loadStudioI18nLocale(
  locale: string,
  options: StudioI18nLoaderOptions = {},
): Promise<void> {
  const candidates = getLocaleCandidates(locale);
  const targetAssetLocale = candidates.find((c) =>
    (STUDIO_I18N_ASSET_LOCALES as readonly string[]).includes(c)
  );

  const assetLocale = targetAssetLocale || "en";
  const existing = pendingLoads.get(assetLocale);
  if (existing) return existing;

  const fetchImpl = options.fetchImpl ?? (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined);
  if (typeof fetchImpl !== "function") {
    throw new Error("Studio translation assets require the Fetch API.");
  }
  const bundleKey = `${options.baseUrl ?? import.meta.env.BASE_URL}|${assetLocale}`;
  const tryBundleFirst = (options.preferBundle ?? (options.fetchImpl === undefined))
    && !unavailableBundleLocales.has(bundleKey);
  const registerDictionary = (entries: StudioI18nDictionary) => {
    if (registerI18nLocaleEntries(assetLocale, entries)) markAuthoredI18nDictionaryLoaded(assetLocale);
    if (locale !== assetLocale && registerI18nLocaleEntries(locale, entries)) {
      markAuthoredI18nDictionaryLoaded(locale);
    }
  };
  const job = (async () => {
    if (tryBundleFirst) {
      try {
        const response = await fetchImpl(
          studioI18nBundleUrl(assetLocale, options.baseUrl),
          { cache: "force-cache", credentials: "same-origin" },
        );
        if (response.status === 404) {
          unavailableBundleLocales.add(bundleKey);
        } else if (response.ok) {
          const dictionary = parseStudioI18nBundleDictionary(await response.text());
          if (dictionary) {
            registerDictionary(dictionary);
            return;
          }
        }
      } catch {
        // 단일 번들 요청 실패 시 기존 네임스페이스 분할 로드로 폴백한다.
      }
    }
    // All namespace requests in flight together. Awaiting inside the loop made the Studio
    // route block on 23 sequential round-trips before it could commit.
    const dictionaries = await Promise.all(
      STUDIO_I18N_NAMESPACES.map(async (namespace) => {
        const response = await fetchImpl(
          studioI18nAssetUrl(assetLocale, options.baseUrl, namespace),
          { cache: "force-cache", credentials: "same-origin" },
        );
        if (!response.ok) {
          throw new Error(
            `Studio translation asset failed to load (${assetLocale}/${namespace}, ${response.status}).`,
          );
        }
        const dictionary = parseStudioI18nDictionary(await response.text());
        if (!dictionary) {
          throw new Error(`Studio translation asset is invalid (${assetLocale}/${namespace}).`);
        }
        return dictionary;
      }),
    );
    // Merged in manifest order so the result never depends on response arrival order.
    const merged: Record<string, string> = {};
    for (const dictionary of dictionaries) Object.assign(merged, dictionary);
    registerDictionary(merged);
  })();

  pendingLoads.set(assetLocale, job);
  try {
    await job;
  } catch (error) {
    pendingLoads.delete(assetLocale);
    throw error;
  }
}

export const STUDIO_I18N_PRELOAD_LOCALES = ["ko", "en"] as const;

/**
 * Preloads primary Studio asset locales ("ko", "en") before Studio route commits.
 */
export async function loadStudioI18nDictionaries(
  options: StudioI18nLoaderOptions = {},
): Promise<void> {
  await Promise.all(
    STUDIO_I18N_PRELOAD_LOCALES.map((locale) =>
      loadStudioI18nLocale(locale, options)
    ),
  );
}
