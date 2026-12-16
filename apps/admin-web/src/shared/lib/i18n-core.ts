import { useSyncExternalStore } from "react";

export type Dict = Record<string, string>;
export const FALLBACK_LANG = "ko";
export const FALLBACK_CHAIN: readonly string[] = ["en", FALLBACK_LANG];

const DICT: Record<string, Dict> = { ko: {}, en: {} };
const authoredEpochs: Record<string, number> = {};
const dictionaryListeners = new Set<() => void>();

export interface AdminI18nState {
  lang: string;
  translationBundleRevision: number;
  setLang: (lang: string) => void;
}

export function normalizeLocaleCode(raw?: string | null): string {
  return typeof raw === "string" ? raw.trim().replace(/_/g, "-").toLowerCase() : "";
}

export function getLocaleCandidates(
  raw: string,
  fallbackChain: readonly string[] = FALLBACK_CHAIN,
): string[] {
  const normalized = normalizeLocaleCode(raw);
  const candidates = new Set<string>();
  if (normalized) {
    const parts = normalized.split("-");
    for (let i = parts.length; i >= 1; i -= 1) candidates.add(parts.slice(0, i).join("-"));
  }
  for (const fallback of fallbackChain) candidates.add(fallback);
  return [...candidates];
}

function detectBrowserLang(): string {
  if (typeof document !== "undefined" && document.documentElement?.lang?.trim()) {
    return normalizeLocaleCode(document.documentElement.lang) || FALLBACK_LANG;
  }
  return FALLBACK_LANG;
}

function readStoredLang(): string {
  try {
    const stored = typeof window === "undefined" ? null : window.localStorage.getItem("toonstudio-lang");
    if (stored) {
      const parsed = JSON.parse(stored) as { state?: { lang?: string } };
      if (parsed?.state?.lang) return normalizeLocaleCode(parsed.state.lang) || FALLBACK_LANG;
    }
  } catch {
    return detectBrowserLang();
  }
  return detectBrowserLang();
}

let storeState: AdminI18nState = {
  lang: readStoredLang(),
  translationBundleRevision: 0,
  setLang(nextLang: string) {
    const normalized = normalizeLocaleCode(nextLang) || FALLBACK_LANG;
    if (typeof document !== "undefined") document.documentElement.lang = normalized;
    try {
      window.localStorage?.setItem("toonstudio-lang", JSON.stringify({ state: { lang: normalized }, version: 0 }));
    } catch {
      // Optional storage persistence only.
    }
    setStoreState({ lang: normalized });
  },
};

function notifyStore(): void {
  for (const listener of dictionaryListeners) listener();
}

function setStoreState(
  updater: Partial<AdminI18nState> | ((prev: AdminI18nState) => Partial<AdminI18nState>),
): void {
  const patch = typeof updater === "function" ? updater(storeState) : updater;
  storeState = { ...storeState, ...patch };
  notifyStore();
}

function subscribeStore(listener: () => void): () => void {
  dictionaryListeners.add(listener);
  return () => {
    dictionaryListeners.delete(listener);
  };
}

export function useI18n(): AdminI18nState;
export function useI18n<T>(selector: (state: AdminI18nState) => T): T;
export function useI18n<T = AdminI18nState>(selector?: (state: AdminI18nState) => T): T {
  const snapshot = useSyncExternalStore(subscribeStore, () => storeState, () => storeState);
  return selector ? selector(snapshot) : (snapshot as unknown as T);
}

useI18n.getState = (): AdminI18nState => storeState;
useI18n.setState = setStoreState;

export function getLang(): string {
  return storeState.lang;
}

export function registerI18nLocaleEntries(locale: string, entries: Readonly<Record<string, string>>): boolean {
  const normalized = normalizeLocaleCode(locale);
  if (!normalized) return false;
  const target = DICT[normalized] ?? (DICT[normalized] = {});
  let changed = false;
  for (const [key, value] of Object.entries(entries)) {
    if (target[key] === value) continue;
    target[key] = value;
    changed = true;
  }
  return changed;
}

export function registerI18nEnglishSourceEntries(entries: Readonly<Record<string, string>>): boolean {
  return registerI18nLocaleEntries("en", entries);
}

export function markAuthoredI18nDictionaryLoaded(locale: string): void {
  const normalized = normalizeLocaleCode(locale);
  if (!normalized) return;
  authoredEpochs[normalized] = (authoredEpochs[normalized] ?? 0) + 1;
}

export function resolveI18nValue(
  lang: string,
  key: string,
  fallbackChain: readonly string[] = FALLBACK_CHAIN,
): string {
  for (const candidate of getLocaleCandidates(lang, fallbackChain)) {
    const value = DICT[candidate]?.[key];
    if (value !== undefined) return value;
  }
  return DICT[FALLBACK_LANG]?.[key] ?? key;
}

function formatMissingKey(key: string): string {
  const leaf = key.split(".").filter(Boolean).at(-1) ?? key;
  const readable = leaf.replace(/[_-]+/gu, " ").trim();
  return readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : "Translation unavailable";
}

export function resolveTranslationForDisplay(
  lang: string,
  key: string,
  fallbackChain: readonly string[] = FALLBACK_CHAIN,
  fallbackText?: string,
): string {
  const resolved = resolveI18nValue(lang, key, fallbackChain);
  return resolved === key ? fallbackText ?? formatMissingKey(key) : resolved;
}
