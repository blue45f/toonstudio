import {
  DICT,
  FALLBACK_LANG,
  FALLBACK_CHAIN,
  resolveTranslation,
} from "./i18n-core";

export {
  DICT,
  applyDocumentLocale,
  formatMissingTranslationKey,
  getI18nRuntimeTranslationSourceKeys,
  getI18nRuntimeTranslationSources,
  getLang,
  markAuthoredI18nDictionaryLoaded,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  registerI18nRuntimeSourceEntries,
  resolveTranslation,
  resolveTranslationForDisplay,
  translateNow,
  triggerTranslationBundleUpdate,
  useI18n,
  useT,
} from "./i18n-core";
export type {
  Dict,
  I18nRuntimeTranslationSource,
  I18nState,
  Lang,
  LanguageLocaleOption,
} from "./i18n-core";
export {
  EXTENDED_LANGUAGE_LOCALE_LIST,
  GOOGLE_PLAY_LOCALE_LIST,
  ISO_639_1_LANGUAGE_LOCALE_LIST,
  NORMALIZED_LOCALE_OPTIONS,
  REGIONAL_AND_SCRIPT_LOCALE_LIST,
  WORLD_LANGUAGE_LOCALE_LIST,
  normalizeLocaleCode,
} from "./i18n-locale-list";
export {
  detectBrowserLocale,
  detectDocumentPreferredLocale,
  getCollator,
  getDisplayNamesFormatter,
  getLanguageDisplayName,
  getLanguageOptionLookup,
  getLanguageOptions,
  getLocaleCandidateChain,
  getLocaleCandidates,
  getLocaleDirection,
  getSupportedIntlLocale,
  isWellFormedLocaleCode,
  resolveSelectableLocale,
} from "./i18n-intl-utils";
export {
  appI18nAssetUrl,
  getAppI18nCompletenessRatio,
  getAppI18nFallbackChain,
  getAppI18nLocaleStatus,
  getAppI18nLocaleStatuses,
  getAppI18nTranslatedRatio,
  isAppI18nTranslationInProgress,
  isFullyTranslatedAppLocale,
  loadAppI18nLocale,
  loadStudioAssetIfAvailable,
  parseAppI18nDictionary,
  registerAppI18nLocaleDictionary,
  resolveAppI18nAssetLocale,
  setAppI18nAssetSource,
} from "./i18n-asset-loader";
export type {
  AppI18nAssetSource,
  AppI18nLoadOptions,
  AppI18nLocaleState,
  AppI18nLocaleStatus,
} from "./i18n-asset-loader";
export {
  ensureRuntimeLocaleBundle,
  getRuntimeTranslationBundle,
  getRuntimeTranslationPendingKeys,
  loadRuntimeTranslationBundle,
  protectRuntimeTranslationPlaceholders,
} from "./i18n-runtime-translation";
export {
  DICT as i18nDict,
  FALLBACK_LANG,
  FALLBACK_CHAIN,
  resolveTranslation as resolveI18nValue,
};
