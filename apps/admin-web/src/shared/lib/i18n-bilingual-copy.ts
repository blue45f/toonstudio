import { useCallback } from "react";

import { FALLBACK_LANG, getLang, normalizeLocaleCode, useI18n } from "./i18n-core";

export function getCurrentUiLocale(): string {
  return normalizeLocaleCode(getLang()) || "en";
}

export function useBilingual(_scope: string): (ko: string, en: string) => string {
  const lang = useI18n((state) => state.lang);
  return useCallback(
    (ko: string, en: string) => ((lang || FALLBACK_LANG).toLowerCase().startsWith("ko") ? ko : en),
    [lang],
  );
}

export function useBilingualI18nRevision(): void {
  useI18n((state) => state.lang);
  useI18n((state) => state.translationBundleRevision);
}

export function formatI18nTemplate(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{([\p{L}\p{N}_.-]+)\}/gu, (token, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : token,
  );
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
  return (getCurrentUiLocale().startsWith("ko") ? ko : en) as unknown as TKo;
}
