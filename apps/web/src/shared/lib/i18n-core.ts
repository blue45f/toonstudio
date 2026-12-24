import { useEffect } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  FALLBACK_CHAIN,
  FALLBACK_LANG,
  type Dict,
  type Lang,
  type LanguageLocaleOption,
} from "./i18n-constants";
import {
  DICT,
  getI18nRuntimeTranslationSourceKeys,
  getI18nRuntimeTranslationSources,
  markAuthoredI18nDictionaryLoaded,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  registerI18nRuntimeSourceEntries,
  subscribeAuthoredDictionaryLoaded,
  subscribeTranslationBundleUpdate,
  triggerTranslationBundleUpdate,
  type I18nRuntimeTranslationSource,
} from "./i18n-dictionary";
import {
  normalizeLocaleCode,
  getLocaleCandidates,
  detectDocumentPreferredLocale,
  getLocaleDirection,
  resolveSelectableLocale,
} from "./i18n-intl-utils";
import {
  getRuntimeTranslationBundle,
  loadRuntimeTranslationBundle,
} from "./i18n-runtime-translation";
import { formatJosaTemplate } from "./resolve-josa";

export {
  DICT,
  FALLBACK_CHAIN,
  FALLBACK_LANG,
  getI18nRuntimeTranslationSourceKeys,
  getI18nRuntimeTranslationSources,
  markAuthoredI18nDictionaryLoaded,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  registerI18nRuntimeSourceEntries,
  triggerTranslationBundleUpdate,
};
export type { Dict, I18nRuntimeTranslationSource, Lang, LanguageLocaleOption };

export interface I18nState {
  lang: Lang;
  translationBundleRevision: number;
  setLang: (lang: Lang) => void;
}

export function resolveTranslation(
  lang: string,
  key: string,
  fallbackChain: readonly string[] = FALLBACK_CHAIN,
): string {
  const candidates = getLocaleCandidates(lang, fallbackChain);
  const englishSource = DICT.en?.[key];
  for (const candidate of candidates) {
    const authoredValue = DICT[candidate]?.[key];

    // Human-authored values always win over cached machine translation. This also protects newly
    // improved locale assets from being shadowed by an older automatic-translation cache.
    if (
      authoredValue !== undefined &&
      (englishSource === undefined || authoredValue !== englishSource)
    ) {
      return authoredValue;
    }

    const runtimeValue = getRuntimeTranslationBundle(candidate)?.[key];
    if (runtimeValue !== undefined) return runtimeValue;

    // A locale that defines a key answers for it — including with "". Several locales
    // deliberately render no unit suffix (`ageGate.yearSuffix`), and a truthiness test used to
    // skip past those empty strings and pull the Korean suffix into every other language.
    if (authoredValue !== undefined) return authoredValue;
  }

  return DICT[FALLBACK_LANG][key] ?? key;
}

/**
 * Turns a missing i18n identifier into a readable emergency label. The low-level resolver keeps
 * returning the raw key for diagnostics/tests, while UI translators use this formatter so users
 * never see implementation identifiers such as `studio.mainMenu.item.view.density-focus`.
 */
export function formatMissingTranslationKey(key: string): string {
  const leaf = key.split(".").filter(Boolean).at(-1) ?? key;
  const readable = leaf
    .replace(/[_-]+/gu, " ")
    .replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, "$1 $2")
    .replace(/\s+/gu, " ")
    .trim();

  if (!readable) return "Translation unavailable";
  return readable.charAt(0).toLocaleUpperCase() + readable.slice(1);
}

/** UI-safe resolver: preserve all normal fallback behavior but never expose a raw translation key. */
export function resolveTranslationForDisplay(
  lang: string,
  key: string,
  fallbackChain: readonly string[] = FALLBACK_CHAIN,
  fallbackText?: string,
): string {
  const resolved = resolveTranslation(lang, key, fallbackChain);
  return resolved === key ? fallbackText ?? formatMissingTranslationKey(key) : resolved;
}

// 비동기로 도착한 저작 사전(앱·스튜디오 번역 자산)이 로케일마다 몇 번째인지. 번역기는 (로케일, 이 값)마다 하나다.
// useT가 훅 상태로 읽어야 React Compiler가 번역기 선택을 이 값에도 묶는다(언어 값에만 묶으면 바뀐 사전이 화면에 닿지 않는다).
// 화면 상태일 뿐이라 언어 저장소(persist)와 따로 둔다.
const useAuthoredDictionaryEpochs = create<{ readonly epochs: Readonly<Record<string, number>> }>(() => ({ epochs: {} }));

subscribeAuthoredDictionaryLoaded((normalized) => {
  useAuthoredDictionaryEpochs.setState((state) => ({
    epochs: { ...state.epochs, [normalized]: (state.epochs[normalized] ?? 0) + 1 },
  }));
});

function authoredDictionaryEpoch(normalizedLocale: string): number {
  return useAuthoredDictionaryEpochs.getState().epochs[normalizedLocale] ?? 0;
}

type TranslationResolver = (
  key: string,
  fallbackOrValues?: string | Readonly<Record<string, string | number>>,
  fallbackText?: string,
) => string;

// A translator is part of effect dependencies in data-fetching and OAuth surfaces. Returning a
// fresh closure from useT() on every render would restart those effects (and can create a render /
// request loop when an effect updates local state). Cache one resolver per normalized locale and
// authored-dictionary epoch so callers get referential stability. Runtime bundle updates remain
// visible to uncached calls because resolveTranslation reads the bundle map at call time; an authored
// dictionary that arrives after the first render bumps the epoch once so compiler-memoized labels
// (keyed on the resolver) are recomputed instead of keeping the fallback text.
const translationResolvers = new Map<string, { readonly epoch: number; readonly resolver: TranslationResolver }>();

function getTranslationResolver(lang: string, authoredEpoch?: number): TranslationResolver {
  const normalized = normalizeLocaleCode(lang) || FALLBACK_LANG;
  const epoch = authoredEpoch ?? authoredDictionaryEpoch(normalized);
  const cached = translationResolvers.get(normalized);
  if (cached?.epoch === epoch) return cached.resolver;

  const resolver: TranslationResolver = (key, fallbackOrValues, fallbackText) => {
    const fallback = typeof fallbackOrValues === "string" ? fallbackOrValues : fallbackText;
    const text = resolveTranslationForDisplay(normalized, key, FALLBACK_CHAIN, fallback);
    if (!fallbackOrValues || typeof fallbackOrValues === "string") return text;
    // Replace once so literal braces inside user-supplied values are never reinterpreted.
    return formatJosaTemplate(text, /\{([A-Za-z0-9_]+)\}/gu, (token) =>
      Object.hasOwn(fallbackOrValues, token) ? fallbackOrValues[token] : undefined,
    );
  };
  translationResolvers.set(normalized, { epoch, resolver });
  return resolver;
}

export function applyDocumentLocale(lang: string) {
  if (typeof document === "undefined") return;
  const normalized = normalizeLocaleCode(lang) || FALLBACK_LANG;
  document.documentElement.lang = normalized;
  document.documentElement.dir = getLocaleDirection(normalized);
}

const safeI18nStorage = {
  getItem(name: string): string | null {
    try {
      return typeof window === "undefined" ? null : window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name: string, value: string): void {
    try {
      if (typeof window !== "undefined") window.localStorage.setItem(name, value);
    } catch {
      // Keep language state in memory when browser storage is blocked or full.
    }
  },
  removeItem(name: string): void {
    try {
      if (typeof window !== "undefined") window.localStorage.removeItem(name);
    } catch {
      // Browser storage is optional.
    }
  },
};

// 언어 설정은 사용자가 명시적으로 바꿀 때만 저장한다(lazy-write). persist 미들웨어는 첫 로드·
// rehydration·번들 revision 갱신 같은 상태 변경마다 저장소에 쓰는데, 그러면 언어를 건드린 적 없는
// 표면에서도 `toonstudio-lang` 키가 생겨 "이 기기에 아무것도 저장하지 않는다"는 계약(조직 홈페이지
// 등)을 깼다. 읽기는 항상 허용하므로 기존 저장값 복원 동작과 저장 포맷은 그대로 유지된다.
let langStorageWriteEnabled = false;

const lazyLangStorage = {
  getItem: (name: string): string | null => safeI18nStorage.getItem(name),
  setItem: (name: string, value: string): void => {
    if (langStorageWriteEnabled) safeI18nStorage.setItem(name, value);
  },
  removeItem: (name: string): void => {
    safeI18nStorage.removeItem(name);
  },
};

export const useI18n = create<I18nState>()(
  persist(
    (set) => ({
      lang: detectDocumentPreferredLocale(),
      translationBundleRevision: 0,
      setLang: (lang) => {
        const normalized = resolveSelectableLocale(lang);
        applyDocumentLocale(normalized);
        // 이후의 쓰기는 전부 사용자가 고른 언어 값을 담으므로 세션 동안 허용한다.
        // 언어를 명시적으로 바꾼 적이 없으면 어떤 상태 변경도 저장소에 닿지 않는다.
        langStorageWriteEnabled = true;
        set({ lang: normalized });
        void loadRuntimeTranslationBundle(normalized);
      },
    }),
    {
      name: "toonstudio-lang",
      storage: createJSONStorage(() => lazyLangStorage),
      onRehydrateStorage: () => (state) => {
        if (state) {
          const normalized = resolveSelectableLocale(state.lang || FALLBACK_LANG);
          state.lang = normalized;
          applyDocumentLocale(normalized);
          // Hydration runs during store construction, before circular locale-loader
          // imports have finished. Restore state here; useT's effect loads the saved
          // locale when a translated surface mounts, after module initialization.
        }
      },
    },
  ),
);

export function getLang(): string {
  return useI18n.getState().lang;
}

const requestedLocales = new Set<string>();

/** 번역 훅이 수백 개 붙은 화면도 한 번에 언어마다 한 번만 번역할 글을 훑게 한다. */
function requestRuntimeTranslation(lang: string): void {
  if (requestedLocales.has(lang)) return;
  requestedLocales.add(lang);
  queueMicrotask(() => requestedLocales.delete(lang));
  void loadRuntimeTranslationBundle(lang);
}

export function useT(): TranslationResolver {
  const lang = useI18n((s) => s.lang);
  const translationBundleRevision = useI18n((s) => s.translationBundleRevision);
  // 사전 도착 차례를 훅 상태로 읽어 번역기 선택의 입력으로 넘긴다. React Compiler는 아래 호출을 입력값에 묶어 기억한다.
  const authoredEpoch = useAuthoredDictionaryEpochs((s) => s.epochs[normalizeLocaleCode(lang) || FALLBACK_LANG] ?? 0);
  useEffect(() => {
    // Route-owned dictionaries (Studio/Admin) arrive after the app-shell bundle. Re-run the
    // automatic translator when a route registers new source keys so non-English locales are not
    // permanently left with English copies merely because the first app-shell pass already ran.
    requestRuntimeTranslation(lang);
  }, [lang, translationBundleRevision]);
  return getTranslationResolver(lang, authoredEpoch);
}

/**
 * 호출한 시점의 언어로 바로 번역한다. 훅이 아니라서 효과·콜백의 의존성에 넣지 않아도 되고, 언어를 바꿀 때 그 효과가
 * 다시 돌지 않는다. 실패 안내처럼 문구가 만들어지는 순간의 언어로 풀면 되는 곳에 쓰고, 화면에 그리는 문구에는 useT 를 쓴다.
 */
export function translateNow(
  key: string,
  fallbackOrValues?: string | Readonly<Record<string, string | number>>,
  fallbackText?: string,
): string {
  return getTranslationResolver(getLang())(key, fallbackOrValues, fallbackText);
}

subscribeTranslationBundleUpdate(() => {
  useI18n.setState((state) => ({
    translationBundleRevision: state.translationBundleRevision + 1,
  }));
});
