import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import "./vitest.setup.dom";
import { APP_I18N_NAMESPACES, STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";
import { DICT, setAppI18nAssetSource } from "@/shared/lib/i18n";
import { parseStudioI18nDictionary, STUDIO_I18N_ASSET_LOCALES } from "@/domains/creator/localization/studio-i18n-loader";
import "@/domains/catalog/references/reference-i18n";

const WEB_PUBLIC = path.resolve(import.meta.dirname, "apps/web/public");
const BUILTIN_BASE_LOCALES = new Set<string>(["ko", "en"]);
const I18N_CACHE_SYMBOL = Symbol.for("toonstudio.vitest.setup.i18nCache");

interface VitestI18nCache {
  studioEntries: Map<string, Readonly<Record<string, string>>>;
  appAssets: Map<string, string | null>;
}

function getVitestI18nCache(): VitestI18nCache {
  const host = globalThis as Record<PropertyKey, unknown>;
  const existing = host[I18N_CACHE_SYMBOL] as VitestI18nCache | undefined;
  if (existing) return existing;
  const created: VitestI18nCache = {
    studioEntries: new Map(),
    appAssets: new Map(),
  };
  host[I18N_CACHE_SYMBOL] = created;
  return created;
}

function loadStudioLocaleEntries(locale: string): Record<string, string> {
  const { studioEntries } = getVitestI18nCache();
  const cached = studioEntries.get(locale);
  if (cached) return Object.assign({}, cached);

  const merged: Record<string, string> = {};
  for (const namespace of STUDIO_I18N_NAMESPACES) {
    const source = readFileSync(path.join(WEB_PUBLIC, "i18n", "studio", namespace, `${locale}.json`), "utf8");
    const dictionary = parseStudioI18nDictionary(source);
    if (!dictionary) throw new Error(`Invalid Studio test translation asset: ${locale}/${namespace}`);
    Object.assign(merged, dictionary);
  }
  const frozen = Object.freeze(merged);
  studioEntries.set(locale, frozen);
  return Object.assign({}, frozen);
}

for (const locale of STUDIO_I18N_ASSET_LOCALES) {
  const existing = Object.getOwnPropertyDescriptor(DICT, locale);
  if (existing && !BUILTIN_BASE_LOCALES.has(locale)) continue;
  const baseEntries = existing && "value" in existing
    ? existing.value as Record<string, string>
    : undefined;
  if (existing && !baseEntries) continue;
  Object.defineProperty(DICT, locale, {
    configurable: true,
    enumerable: true,
    get() {
      const studioEntries = loadStudioLocaleEntries(locale);
      const loaded = baseEntries ? Object.assign({}, baseEntries, studioEntries) : studioEntries;
      Object.defineProperty(DICT, locale, {
        value: loaded,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      return loaded;
    },
    set(value) {
      Object.defineProperty(DICT, locale, {
        value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    },
  });
}

function loadAppI18nAsset(assetLocale: string): string | null {
  const { appAssets } = getVitestI18nCache();
  if (appAssets.has(assetLocale)) return appAssets.get(assetLocale) ?? null;

  const merged: Record<string, string> = {};
  for (const namespace of APP_I18N_NAMESPACES) {
    const assetPath = path.join(WEB_PUBLIC, "i18n", "app", namespace, `${assetLocale}.json`);
    // contact/fortune/play ship only for a subset of locales (orphan key surfaces).
    if (!existsSync(assetPath)) continue;
    Object.assign(merged, JSON.parse(readFileSync(assetPath, "utf8")));
  }
  const serialized = Object.keys(merged).length > 0 ? JSON.stringify(merged) : null;
  appAssets.set(assetLocale, serialized);
  return serialized;
}

setAppI18nAssetSource(async (assetLocale) => loadAppI18nAsset(assetLocale));
