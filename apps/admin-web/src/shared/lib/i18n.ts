import { useCallback } from "react";

import {
  FALLBACK_CHAIN,
  FALLBACK_LANG,
  getLang,
  getLocaleCandidates,
  markAuthoredI18nDictionaryLoaded,
  normalizeLocaleCode,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  resolveI18nValue,
  resolveTranslationForDisplay,
  useI18n,
  type AdminI18nState,
  type Dict,
} from "./i18n-core";

export const ADMIN_I18N_NAMESPACES = [
  "announcements", "audit", "auditLogs", "campaigns", "commerce", "community", "console",
  "creatorSupport", "dashboard", "desc", "gate", "members", "membership", "membershipOps",
  "moderation", "operatingMode", "ops", "palette", "plans", "promos", "refresh", "reports",
  "revenue", "role", "security", "splitRoutes", "stats", "supporters", "tabs", "title",
  "traffic", "ui", "verifications",
] as const;

export {
  FALLBACK_CHAIN,
  FALLBACK_LANG,
  getLang,
  getLocaleCandidates,
  markAuthoredI18nDictionaryLoaded,
  normalizeLocaleCode,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  resolveI18nValue,
  resolveTranslationForDisplay,
  useI18n,
  type AdminI18nState,
  type Dict,
};

export type TranslationResolver = (
  key: string,
  fallbackOrValues?: string | Readonly<Record<string, string | number>>,
  fallbackText?: string,
) => string;

export function formatI18nTemplate(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{([\p{L}\p{N}_.-]+)\}/gu, (token, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : token,
  );
}

export function useT(): TranslationResolver {
  const lang = useI18n((state) => state.lang);
  useI18n((state) => state.translationBundleRevision);
  return useCallback(
    (key, fallbackOrValues, fallbackText) => {
      const fallback = typeof fallbackOrValues === "string" ? fallbackOrValues : fallbackText;
      const text = resolveTranslationForDisplay(lang, key, FALLBACK_CHAIN, fallback);
      if (!fallbackOrValues || typeof fallbackOrValues === "string") return text;
      return formatI18nTemplate(text, fallbackOrValues);
    },
    [lang],
  );
}

export function getCurrentUiLocale(): string {
  return normalizeLocaleCode(getLang()) || "en";
}

export function useBilingual(_scope: string): (ko: string, en: string) => string {
  const lang = useI18n((state) => state.lang);
  return useCallback(
    (ko: string, en: string) => (lang.toLowerCase().startsWith("ko") ? ko : en),
    [lang],
  );
}

export function useBilingualI18nRevision(): void {
  useI18n((state) => state.lang);
  useI18n((state) => state.translationBundleRevision);
}

export function translateCurrentStaticSourceText(
  _scope: string,
  _sourceLocale: string,
  source: string,
): string {
  return source;
}

export function translateBilingualValueForActiveLocale<TKo, TEn>(
  _scope: string,
  ko: TKo,
  en: TEn,
): TKo {
  return (getLang().toLowerCase().startsWith("ko") ? ko : en) as unknown as TKo;
}
