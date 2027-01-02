import { STUDIO_I18N_NAMESPACES } from "@/shared/lib/i18n-asset-manifest";
import {
  getLang,
  markAuthoredI18nDictionaryLoaded,
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
  triggerTranslationBundleUpdate,
} from "@/shared/lib/i18n-core";
import {
  getLocaleCandidates,
  normalizeLocaleCode,
} from "@/shared/lib/i18n-intl-utils";

import {
  parseStudioI18nBundleDictionary,
  parseStudioI18nDictionary,
  STUDIO_I18N_ASSET_LOCALES,
  studioI18nAssetUrl,
  studioI18nBundleUrl,
  type StudioI18nDictionary,
} from "./studio-i18n-loader";

export type StudioI18nNamespace = (typeof STUDIO_I18N_NAMESPACES)[number];

export const STUDIO_I18N_CORE_NAMESPACES = [
  "mainMenu",
  "canvas",
] as const satisfies readonly StudioI18nNamespace[];

const CORE_NAMESPACE_SET = new Set<StudioI18nNamespace>(
  STUDIO_I18N_CORE_NAMESPACES,
);

export const STUDIO_I18N_DEFERRED_NAMESPACES = STUDIO_I18N_NAMESPACES.filter(
  (namespace) => !CORE_NAMESPACE_SET.has(namespace),
);

/**
 * The legacy runtime loader treats any registered `studio.*` entry as proof that a
 * route-owned Studio loader is managing the catalog. Registering this internal marker
 * synchronously prevents its old sequential full-catalog loop from racing the priority
 * loader while the first core network requests are still pending.
 */
export const STUDIO_I18N_MANAGED_SENTINEL_KEY =
  "studio.__priorityLoader.managed";
const STUDIO_I18N_MANAGED_SENTINEL_VALUE = "managed";

export const STUDIO_I18N_CORE_RETRY_DELAYS_MS = [
  500,
  2_000,
] as const;

export const STUDIO_I18N_DEFERRED_RETRY_DELAYS_MS = [
  1_000,
  4_000,
] as const;

export interface StudioI18nPriorityLoaderOptions {
  readonly locale?: string;
  readonly fetchImpl?: typeof fetch;
  readonly baseUrl?: string;
  readonly signal?: AbortSignal;
  readonly preferBundle?: boolean;
  /** Test/host override. An empty array disables retry after the first attempt. */
  readonly deferredRetryDelaysMs?: readonly number[];
}

export interface StudioI18nLoadReport {
  readonly requestedLocale: string;
  readonly assetLocale: string;
  readonly loadedNamespaces: readonly StudioI18nNamespace[];
  readonly failedNamespaces: readonly StudioI18nNamespace[];
}

type NamespaceLoadResult =
  | { readonly status: "loaded"; readonly dictionary: StudioI18nDictionary }
  | { readonly status: "failed" };

interface IdleScheduler {
  requestIdleCallback?: (
    callback: () => void,
    options?: { readonly timeout: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
}

const pendingNamespaceLoads = new Map<string, Promise<NamespaceLoadResult>>();
const resolvedNamespaceDictionaries = new Map<string, StudioI18nDictionary>();
const pendingBundleLoads = new Map<string, Promise<StudioI18nDictionary | null>>();
const resolvedBundleDictionaries = new Map<string, StudioI18nDictionary>();
const unavailableBundleLocales = new Set<string>();

function resolveBoundFetch(fetchImpl: typeof fetch | undefined): typeof fetch | undefined {
  if (fetchImpl) return fetchImpl;
  return typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined;
}

function waitForSharedLoad<T>(
  job: Promise<T>,
  signal: AbortSignal | undefined,
  failed: T,
): Promise<T> {
  if (!signal) return job;
  if (signal.aborted) return Promise.resolve(failed);
  return new Promise((resolve) => {
    const finish = (result: T) => {
      signal.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => finish(failed);
    signal.addEventListener("abort", onAbort, { once: true });
    void job.then(
      finish,
      () => finish(failed),
    );
  });
}

function resolveStudioAssetLocale(locale: string): string {
  const supported = STUDIO_I18N_ASSET_LOCALES as readonly string[];
  return getLocaleCandidates(locale).find((candidate) => supported.includes(candidate))
    ?? "en";
}

function registerManagedStudioI18nLocale(
  requestedLocale: string,
  assetLocale: string,
): void {
  const marker = { [STUDIO_I18N_MANAGED_SENTINEL_KEY]: STUDIO_I18N_MANAGED_SENTINEL_VALUE };
  registerI18nLocaleEntries(assetLocale, marker);
  const normalizedRequestedLocale = normalizeLocaleCode(requestedLocale);
  if (
    normalizedRequestedLocale
    && normalizedRequestedLocale !== assetLocale
  ) {
    registerI18nLocaleEntries(normalizedRequestedLocale, marker);
  }
}

function namespaceLoadKey(
  assetLocale: string,
  namespace: StudioI18nNamespace,
  baseUrl: string | undefined,
): string {
  return `${baseUrl ?? import.meta.env.BASE_URL}|${assetLocale}|${namespace}`;
}

function bundleLoadKey(
  assetLocale: string,
  baseUrl: string | undefined,
): string {
  return `${baseUrl ?? import.meta.env.BASE_URL}|${assetLocale}`;
}

function applyLoadedStudioI18nEntries(
  requestedLocale: string,
  assetLocale: string,
  entries: StudioI18nDictionary,
): void {
  // 화면을 그린 뒤 도착한 사전이면 번역기 참조를 바꿔 기억해 둔 대체 문구를 다시 계산하게 한다.
  const assetChanged = assetLocale === "en"
    ? registerI18nEnglishSourceEntries(entries)
    : registerI18nLocaleEntries(assetLocale, entries);
  if (assetChanged) markAuthoredI18nDictionaryLoaded(assetLocale);
  const normalizedRequestedLocale = normalizeLocaleCode(requestedLocale);
  if (
    normalizedRequestedLocale
    && normalizedRequestedLocale !== assetLocale
    && registerI18nLocaleEntries(normalizedRequestedLocale, entries)
  ) {
    markAuthoredI18nDictionaryLoaded(normalizedRequestedLocale);
  }
  triggerTranslationBundleUpdate();
}

async function fetchStudioBundle(
  assetLocale: string,
  options: StudioI18nPriorityLoaderOptions,
): Promise<StudioI18nDictionary | null> {
  const key = bundleLoadKey(assetLocale, options.baseUrl);
  if (unavailableBundleLocales.has(key)) return null;

  const fetchImpl = resolveBoundFetch(options.fetchImpl);
  if (typeof fetchImpl !== "function" || options.signal?.aborted) {
    return null;
  }

  let job = pendingBundleLoads.get(key);
  if (!job) {
    job = (async (): Promise<StudioI18nDictionary | null> => {
      try {
        const response = await fetchImpl(
          studioI18nBundleUrl(assetLocale, options.baseUrl),
          {
            cache: "force-cache",
            credentials: "same-origin",
          },
        );
        if (response.status === 404) {
          unavailableBundleLocales.add(key);
          return null;
        }
        if (!response.ok) return null;

        const dictionary = parseStudioI18nBundleDictionary(await response.text());
        if (!dictionary) return null;

        resolvedBundleDictionaries.set(key, dictionary);
        return dictionary;
      } catch {
        return null;
      }
    })();
    pendingBundleLoads.set(key, job);
    void job.finally(() => {
      if (pendingBundleLoads.get(key) === job) {
        pendingBundleLoads.delete(key);
      }
    });
  }

  return waitForSharedLoad(job, options.signal, null);
}

async function fetchStudioNamespace(
  assetLocale: string,
  namespace: StudioI18nNamespace,
  options: StudioI18nPriorityLoaderOptions,
): Promise<NamespaceLoadResult> {
  const key = namespaceLoadKey(assetLocale, namespace, options.baseUrl);
  if (options.signal?.aborted) return { status: "failed" };
  const cached = resolvedNamespaceDictionaries.get(key)
    ?? resolvedBundleDictionaries.get(bundleLoadKey(assetLocale, options.baseUrl));
  if (cached) return { status: "loaded", dictionary: cached };

  const fetchImpl = resolveBoundFetch(options.fetchImpl);
  if (typeof fetchImpl !== "function") return { status: "failed" };

  let job = pendingNamespaceLoads.get(key);
  if (!job) {
    // As with the bundle, the transport belongs to the shared job, not a boot
    // subscriber. Cancellation stops only that subscriber's wait/application.
    job = (async (): Promise<NamespaceLoadResult> => {
      try {
        const response = await fetchImpl(
          studioI18nAssetUrl(assetLocale, options.baseUrl, namespace),
          {
            cache: "force-cache",
            credentials: "same-origin",
          },
        );
        if (!response.ok) return { status: "failed" };

        const dictionary = parseStudioI18nDictionary(await response.text());
        if (!dictionary) return { status: "failed" };

        // A valid dictionary can finish after every subscriber aborts. Retain
        // the dictionary, not a readiness bit, so the next live boot applies it.
        resolvedNamespaceDictionaries.set(key, dictionary);
        return { status: "loaded", dictionary };
      } catch {
        return { status: "failed" };
      }
    })();
    pendingNamespaceLoads.set(key, job);
    void job.finally(() => {
      if (pendingNamespaceLoads.get(key) === job) pendingNamespaceLoads.delete(key);
    });
  }

  return waitForSharedLoad(job, options.signal, { status: "failed" });
}

export async function loadStudioI18nNamespaces(
  namespaces: readonly StudioI18nNamespace[],
  options: StudioI18nPriorityLoaderOptions = {},
): Promise<StudioI18nLoadReport> {
  const requestedLocale = options.locale ?? getLang();
  const assetLocale = resolveStudioAssetLocale(requestedLocale);

  const uniqueNamespaces = [...new Set(namespaces)];
  const cancelledReport = (): StudioI18nLoadReport => Object.freeze({
    requestedLocale,
    assetLocale,
    loadedNamespaces: Object.freeze([]),
    failedNamespaces: Object.freeze(uniqueNamespaces),
  });
  if (options.signal?.aborted) return cancelledReport();

  // This happens before the first await. Route fallbacks that mount while the core
  // request is pending therefore cannot start the legacy sequential catalog loader.
  registerManagedStudioI18nLocale(requestedLocale, assetLocale);

  const tryBundleFirst = options.preferBundle ?? (options.fetchImpl === undefined);
  const bundleKey = bundleLoadKey(assetLocale, options.baseUrl);
  if (uniqueNamespaces.length > 0 && tryBundleFirst) {
    const cachedBundle = resolvedBundleDictionaries.get(bundleKey);
    if (cachedBundle) {
      applyLoadedStudioI18nEntries(requestedLocale, assetLocale, cachedBundle);
      return Object.freeze({
        requestedLocale,
        assetLocale,
        loadedNamespaces: Object.freeze(uniqueNamespaces),
        failedNamespaces: Object.freeze([]),
      });
    }
    if (!unavailableBundleLocales.has(bundleKey)) {
      const bundle = await fetchStudioBundle(assetLocale, options);
      if (options.signal?.aborted) return cancelledReport();
      if (bundle) {
        applyLoadedStudioI18nEntries(requestedLocale, assetLocale, bundle);
        return Object.freeze({
          requestedLocale,
          assetLocale,
          loadedNamespaces: Object.freeze(uniqueNamespaces),
          failedNamespaces: Object.freeze([]),
        });
      }
    }
  }

  const results = await Promise.all(
    uniqueNamespaces.map(async (namespace) => ({
      namespace,
      result: await fetchStudioNamespace(assetLocale, namespace, options),
    })),
  );

  if (options.signal?.aborted) return cancelledReport();

  const merged: Record<string, string> = {};
  const loadedNamespaces: StudioI18nNamespace[] = [];
  const failedNamespaces: StudioI18nNamespace[] = [];

  for (const { namespace, result } of results) {
    if (result.status === "failed") {
      failedNamespaces.push(namespace);
      continue;
    }
    loadedNamespaces.push(namespace);
    if (result.status === "loaded") {
      Object.assign(merged, result.dictionary);
    }
  }

  if (Object.keys(merged).length > 0) {
    applyLoadedStudioI18nEntries(requestedLocale, assetLocale, merged);
  }

  return Object.freeze({
    requestedLocale,
    assetLocale,
    loadedNamespaces: Object.freeze(loadedNamespaces),
    failedNamespaces: Object.freeze(failedNamespaces),
  });
}

/** Starts only the strings needed by the first Studio shell and Canvas frame. */
export function preloadStudioI18nCore(
  options: StudioI18nPriorityLoaderOptions = {},
): Promise<StudioI18nLoadReport> {
  return loadStudioI18nNamespaces(STUDIO_I18N_CORE_NAMESPACES, options);
}

/** Loads panel and feature strings after the first Studio route has committed. */
export function loadStudioI18nDeferred(
  options: StudioI18nPriorityLoaderOptions = {},
): Promise<StudioI18nLoadReport> {
  return loadStudioI18nNamespaces(STUDIO_I18N_DEFERRED_NAMESPACES, options);
}

function waitForStudioI18nRetry(
  delayMs: number,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(handle);
      resolve(false);
    };
    const handle = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Retries only namespaces that failed in a previous priority-load report. */
export async function retryFailedStudioI18nNamespaces(
  initialReport: StudioI18nLoadReport,
  options: StudioI18nPriorityLoaderOptions = {},
  retryDelays: readonly number[] = STUDIO_I18N_CORE_RETRY_DELAYS_MS,
): Promise<StudioI18nLoadReport> {
  let report = initialReport;
  for (const delayMs of retryDelays) {
    if (report.failedNamespaces.length === 0 || options.signal?.aborted) break;
    if (!await waitForStudioI18nRetry(delayMs, options.signal)) break;
    report = await loadStudioI18nNamespaces(report.failedNamespaces, options);
  }
  return report;
}

function shouldLoadStudioEnglishTranslationSource(locale: string): boolean {
  const normalized = normalizeLocaleCode(locale);
  if (!normalized) return false;
  const root = normalized.split("-")[0];
  if (root === "en" || root === "ko") return false;
  return resolveStudioAssetLocale(normalized) !== "en";
}

/**
 * Loads the canonical Studio English source only after the first route has committed. This keeps
 * the critical-path invariant (core requests still fetch only the active locale) while giving the
 * runtime translator an exact English reference for lazy Studio keys whose locale asset still
 * contains English placeholder copy.
 */
async function loadStudioEnglishTranslationSource(
  options: StudioI18nPriorityLoaderOptions,
): Promise<void> {
  const requestedLocale = options.locale ?? getLang();
  if (!shouldLoadStudioEnglishTranslationSource(requestedLocale)) return;

  const report = await loadStudioI18nNamespaces(STUDIO_I18N_NAMESPACES, {
    ...options,
    locale: "en",
  });
  if (report.failedNamespaces.length > 0) {
    console.warn(
      `[i18n] ${report.failedNamespaces.length} Studio English source namespace(s) failed to load; `
        + "display fallback remains available and a later navigation can retry.",
      report.failedNamespaces,
    );
  }
}

export function scheduleStudioI18nDeferredLoad(
  options: StudioI18nPriorityLoaderOptions = {},
): () => void {
  let active = true;
  let idleHandle: number | null = null;
  let delayHandle: ReturnType<typeof setTimeout> | null = null;
  const retryDelays = options.deferredRetryDelaysMs
    ?? STUDIO_I18N_DEFERRED_RETRY_DELAYS_MS;

  const clearDelay = () => {
    if (delayHandle === null) return;
    clearTimeout(delayHandle);
    delayHandle = null;
  };

  const runAttempt = async (
    namespaces: readonly StudioI18nNamespace[],
    attempt: number,
  ): Promise<void> => {
    if (!active || options.signal?.aborted || namespaces.length === 0) return;
    const report = await loadStudioI18nNamespaces(namespaces, options);
    if (
      !active
      || options.signal?.aborted
      || report.failedNamespaces.length === 0
      || attempt >= retryDelays.length
    ) {
      return;
    }

    const retryDelay = retryDelays[attempt];
    if (retryDelay === undefined) return;
    delayHandle = setTimeout(() => {
      delayHandle = null;
      void runAttempt(report.failedNamespaces, attempt + 1);
    }, retryDelay);
  };

  const run = () => {
    idleHandle = null;
    void runAttempt(STUDIO_I18N_DEFERRED_NAMESPACES, 0);
    void loadStudioEnglishTranslationSource(options);
  };

  const scheduler = globalThis as typeof globalThis & IdleScheduler;
  if (typeof scheduler.requestIdleCallback === "function") {
    idleHandle = scheduler.requestIdleCallback(run, { timeout: 2_000 });
  } else {
    delayHandle = setTimeout(run, 250);
  }

  return () => {
    active = false;
    if (idleHandle !== null) scheduler.cancelIdleCallback?.(idleHandle);
    clearDelay();
  };
}
