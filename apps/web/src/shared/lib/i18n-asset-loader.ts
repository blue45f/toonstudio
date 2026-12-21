import {
  DICT,
  markAuthoredI18nDictionaryLoaded,
  registerI18nLocaleEntries,
  triggerTranslationBundleUpdate,
} from "./i18n-dictionary";
import {
  FALLBACK_LANG,
  getLocaleCandidateChain,
  getLocaleCandidates,
  type Dict,
} from "./i18n-constants";
import { normalizeLocaleCode } from "./i18n-locale-list";
import { APP_I18N_NAMESPACES, STUDIO_I18N_NAMESPACES } from "./i18n-asset-manifest";
import { APP_I18N_BUILT_IN_LOCALES } from "./i18n-locale-catalog";
import {
  getAppI18nCompletenessRatio,
  getAppI18nTranslatedRatio,
  isAppI18nTranslationInProgress,
  isFullyTranslatedAppLocale,
  resolveAppI18nAssetLocale,
} from "./i18n-locale-metrics";

export {
  getAppI18nCompletenessRatio,
  getAppI18nTranslatedRatio,
  isAppI18nTranslationInProgress,
  isFullyTranslatedAppLocale,
  resolveAppI18nAssetLocale,
};

/* ------------------------------------------------------------------------ *
 * 앱 셸 로케일 자산 (public/i18n/app/<locale>.json 우선, 404 시 <namespace>/<locale>.json 폴백)
 *
 * 계약:
 *  1. ko/en 은 번들에 컴파일된다 — 폴백 체인은 절대 I/O 를 기다리지 않는다.
 *  2. 그 외 로케일은 요청 시 1회 로드된다. 활성 로케일 하나만 받는다.
 *  3. 자산이 없거나(unavailable) 로드가 실패해도(failed) 화면은 en → ko 로 계속 동작하되,
 *     그 사실은 getAppI18nLocaleStatus()로 항상 조회 가능하고 failed 는 콘솔에도 남는다.
 * ------------------------------------------------------------------------ */


const APP_I18N_BUILT_IN_LOCALE_SET: ReadonlySet<string> = new Set(
  APP_I18N_BUILT_IN_LOCALES,
);
const APP_I18N_MAX_ASSET_CHARACTERS = 1_024_000;
// 단일 로케일 번들이 2,964키 이상으로 커져 3,000 상한에 임박했으므로 여유 있게 올린다.
const APP_I18N_MAX_ENTRY_COUNT = 5_000;
const APP_I18N_MAX_VALUE_CHARACTERS = 4_000;

export type AppI18nLocaleState =
  /** 앱 셸에 컴파일된 사전이 직접 처리한다(ko/en). */
  | "builtin"
  /** 지연 자산을 받아 DICT 에 등록했다. */
  | "loaded"
  /** 이 로케일용으로 배포된 자산 자체가 없다 — 설계상 en → ko 폴백. */
  | "unavailable"
  /** 자산은 있는데 받지 못했다 — 폴백은 되지만 회귀 신호다. */
  | "failed";

export interface AppI18nLocaleStatus {
  /** 정규화된 요청 로케일. */
  readonly requested: string;
  /** 실제로 문자열을 공급하는 자산 로케일. 없으면 null. */
  readonly served: string | null;
  readonly state: AppI18nLocaleState;
  /** resolveTranslation 이 이 로케일에 대해 실제로 훑는 순서. */
  readonly chain: readonly string[];
  /** unavailable/failed 사유(사람이 읽는 문장). */
  readonly reason?: string;
}

export interface AppI18nLoadOptions {
  readonly fetchImpl?: typeof fetch;
  readonly baseUrl?: string;
}

/**
 * 자산 본문을 공급하는 대체 경로. 브라우저에서는 항상 null 이며, HTTP 서버가 없는
 * 테스트 그래프가 같은 자산을 디스크에서 읽도록 열어 둔 유일한 이음새다.
 */
export type AppI18nAssetSource = (
  assetLocale: string,
) => Promise<string | null>;

let appI18nAssetSource: AppI18nAssetSource | null = null;

export function setAppI18nAssetSource(source: AppI18nAssetSource | null): void {
  appI18nAssetSource = source;
}

const appLocaleStatuses = new Map<string, AppI18nLocaleStatus>();
const appLocaleLoads = new Map<string, Promise<AppI18nLocaleStatus>>();
const reportedAppLocaleFailures = new Set<string>();

function appI18nBaseUrl(): string {
  const configured =
    typeof window !== "undefined"
      ? (window as unknown as Record<string, string | undefined>)
          .__VITE_BASE_URL__
      : undefined;
  const baseUrl = configured || "/";
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

function normalizeI18nBaseUrl(baseUrl?: string): string {
  const configured = baseUrl || appI18nBaseUrl();
  return configured.endsWith("/") ? configured : `${configured}/`;
}

function isStringDictionary(data: unknown): data is Record<string, string> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const values = Object.values(data);
  return values.length > 0 && values.every((value) => typeof value === "string");
}

export function appI18nAssetUrl(
  assetLocale: string,
  baseUrl?: string,
  namespace = "nav",
): string {
  return `${normalizeI18nBaseUrl(baseUrl)}i18n/app/${namespace}/${assetLocale}.json`;
}

/** resolveTranslation 이 이 로케일에 대해 훑는 후보 순서 — 폴백이 암묵적이지 않다는 증거. */
export function getAppI18nFallbackChain(locale: string): readonly string[] {
  return getLocaleCandidates(locale);
}

export function parseAppI18nDictionary(source: string): Dict | null {
  if (source.length === 0 || source.length > APP_I18N_MAX_ASSET_CHARACTERS)
    return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return null;

  const entries = Object.entries(parsed);
  if (entries.length === 0 || entries.length > APP_I18N_MAX_ENTRY_COUNT)
    return null;

  const dictionary: Dict = {};
  for (const [key, value] of entries) {
    // An empty string is a legitimate translation: several locales render no unit suffix at all
    // (`ageGate.yearSuffix`), which is exactly why resolveTranslation treats "present" — not
    // "truthy" — as an answer.
    if (
      key.length === 0 ||
      typeof value !== "string" ||
      value.length > APP_I18N_MAX_VALUE_CHARACTERS
    ) {
      return null;
    }
    dictionary[key] = value;
  }
  return dictionary;
}

function recordAppLocaleStatus(
  status: AppI18nLocaleStatus,
): AppI18nLocaleStatus {
  appLocaleStatuses.set(status.requested, status);
  if (
    status.state === "failed" &&
    !reportedAppLocaleFailures.has(status.requested)
  ) {
    reportedAppLocaleFailures.add(status.requested);
    // 폴백은 동작하지만 배포된 번역이 사라진 상태다. 조용히 영어로 렌더하고 끝내지 않는다.
    console.warn(
      `[i18n] locale asset "${status.served}" failed to load; falling back through ${status.chain.join(" → ")}.`,
      status.reason,
    );
  }
  return status;
}

/** 이 로케일이 어떤 자산으로 해소됐는지 — 로드 전이면 undefined. */
export function getAppI18nLocaleStatus(
  locale: string,
): AppI18nLocaleStatus | undefined {
  return appLocaleStatuses.get(normalizeLocaleCode(locale));
}

/** 로드가 시도된 모든 로케일의 상태(진단·테스트용). */
export function getAppI18nLocaleStatuses(): readonly AppI18nLocaleStatus[] {
  return [...appLocaleStatuses.values()];
}

/**
 * 지연 등록된 앱 사전을 DICT 에 병합하고 상태를 "loaded"로 고정한다. 프로덕션 로더와,
 * HTTP 서버가 없는 테스트 그래프가 공유하는 단일 등록 경로다.
 */
export function registerAppI18nLocaleDictionary(
  assetLocale: string,
  dictionary: Readonly<Record<string, string>>,
  requestedLocale = assetLocale,
): AppI18nLocaleStatus {
  const normalizedAsset = normalizeLocaleCode(assetLocale);
  const normalizedRequested =
    normalizeLocaleCode(requestedLocale) || normalizedAsset;

  // 화면을 그린 뒤 도착한 사전이면 번역기 참조를 바꿔, 기억해 둔 대체 문구를 새 사전으로 다시 계산하게 한다.
  if (registerI18nLocaleEntries(normalizedAsset, dictionary)) markAuthoredI18nDictionaryLoaded(normalizedAsset);
  if (normalizedRequested !== normalizedAsset && registerI18nLocaleEntries(normalizedRequested, dictionary)) {
    markAuthoredI18nDictionaryLoaded(normalizedRequested);
  }

  return recordAppLocaleStatus({
    requested: normalizedRequested,
    served: normalizedAsset,
    state: "loaded",
    chain: getAppI18nFallbackChain(normalizedRequested),
  });
}

export async function loadAppI18nLocale(
  locale: string,
  options: AppI18nLoadOptions = {},
): Promise<AppI18nLocaleStatus> {
  const normalized = normalizeLocaleCode(locale) || FALLBACK_LANG;
  const chain = getAppI18nFallbackChain(normalized);
  const assetLocale = resolveAppI18nAssetLocale(normalized);

  if (!assetLocale) {
    return recordAppLocaleStatus({
      requested: normalized,
      served: null,
      state: "unavailable",
      chain,
      reason: `No app dictionary is published for "${normalized}"; it renders through the fallback chain.`,
    });
  }

  if (APP_I18N_BUILT_IN_LOCALE_SET.has(assetLocale)) {
    return recordAppLocaleStatus({
      requested: normalized,
      served: assetLocale,
      state: "builtin",
      chain,
    });
  }

  const existingStatus = appLocaleStatuses.get(normalized);
  if (existingStatus?.state === "loaded") return existingStatus;

  const inFlight = appLocaleLoads.get(normalized);
  if (inFlight) return inFlight;

  // An explicitly injected fetch always wins over the ambient asset source, so a caller can
  // exercise the real HTTP path (including its failure modes) even where a source is installed.
  const fetchImpl = options.fetchImpl;
  const job = (async (): Promise<AppI18nLocaleStatus> => {
    try {
      let source: string | null = null;

      if (!fetchImpl && appI18nAssetSource) {
        source = await appI18nAssetSource(assetLocale);
      }
      if (source === null) {
        const resolvedFetch = fetchImpl ?? globalThis.fetch;
        if (typeof resolvedFetch !== "function") {
          throw new Error("The Fetch API is unavailable in this runtime.");
        }
        const normalizedBase = normalizeI18nBaseUrl(options.baseUrl);
        const bundleUrl = `${normalizedBase}i18n/app/${assetLocale}.json`;
        const bundleResponse = await resolvedFetch(bundleUrl, {
          cache: "force-cache",
          credentials: "same-origin",
        });
        if (bundleResponse.ok) {
          source = await bundleResponse.text();
        } else if (bundleResponse.status === 404) {
          // 단일 로케일 번들이 없을 때만 기존 네임스페이스 병렬 fetch로 폴백한다.
          const parts = await Promise.all(APP_I18N_NAMESPACES.map(async (namespace) => {
            const url = appI18nAssetUrl(assetLocale, options.baseUrl, namespace);
            const response = await resolvedFetch(url, {
              cache: "force-cache",
              credentials: "same-origin",
            });
            // Optional namespaces are absent for many locales.
            if (response.status === 404) return null;
            if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
            const part = parseAppI18nDictionary(await response.text());
            if (!part) throw new Error(`Malformed app dictionary asset for "${assetLocale}/${namespace}".`);
            return part;
          }));
          const merged: Record<string, string> = {};
          for (const part of parts) if (part) Object.assign(merged, part);
          const missingNamespaceCount = parts.filter((part) => part === null).length;
          if (Object.keys(merged).length === 0) {
            throw new Error(
              missingNamespaceCount > 0
                ? `HTTP 404 for app dictionary namespaces of "${assetLocale}".`
                : `No app dictionary namespaces published for "${assetLocale}".`,
            );
          }
          source = JSON.stringify(merged);
        } else {
          throw new Error(`HTTP ${bundleResponse.status} for ${bundleUrl}`);
        }
      }

      const dictionary = parseAppI18nDictionary(source);
      if (!dictionary) {
        throw new Error(`Malformed app dictionary asset for "${assetLocale}".`);
      }

      const status = registerAppI18nLocaleDictionary(
        assetLocale,
        dictionary,
        normalized,
      );
      triggerTranslationBundleUpdate();
      // ({

      return status;
    } catch (cause) {
      return recordAppLocaleStatus({
        requested: normalized,
        served: assetLocale,
        state: "failed",
        chain,
        reason: cause instanceof Error ? cause.message : String(cause),
      });
    } finally {
      appLocaleLoads.delete(normalized);
    }
  })();

  appLocaleLoads.set(normalized, job);
  return job;
}

const studioAssetLoadStatus = new Map<string, Promise<void>>();

export async function loadStudioAssetIfAvailable(
  locale: string,
): Promise<void> {
  const normalized = normalizeLocaleCode(locale);
  if (!normalized) return;
  const candidates = getLocaleCandidateChain(normalized, [FALLBACK_LANG]);
  for (const candidate of candidates) {
    if (
      DICT[candidate] &&
      Object.keys(DICT[candidate]).some((k) => k.startsWith("studio."))
    ) {
      return;
    }
  }
  const assetLocale =
    candidates.find(
      (c) =>
        DICT[c] ||
        c === "ko" ||
        c === "en" ||
        c === "ja" ||
        c === "zh" ||
        !c.includes("-"),
    ) ||
    candidates[0].split("-")[0] ||
    "en";

  const existingJob = studioAssetLoadStatus.get(assetLocale);
  if (existingJob) return existingJob;

  const job = (async () => {
    try {
      if (typeof fetch !== "function") return;
      const normBaseUrl = normalizeI18nBaseUrl(
        typeof window !== "undefined"
          ? (window as unknown as Record<string, string | undefined>).__VITE_BASE_URL__
          : undefined,
      );
      const registerStudioEntries = (entries: Record<string, string>): void => {
        if (registerI18nLocaleEntries(assetLocale, entries)) markAuthoredI18nDictionaryLoaded(assetLocale);
        if (assetLocale !== normalized && registerI18nLocaleEntries(normalized, entries)) {
          markAuthoredI18nDictionaryLoaded(normalized);
        }
        triggerTranslationBundleUpdate();
      };

      // 단일 로케일 번들을 우선 1회 요청하고, 404 또는 실패 시 네임스페이스 병렬 요청으로 폴백한다.
      try {
        const bundleResponse = await fetch(
          `${normBaseUrl}i18n/studio/${assetLocale}.json`,
          { cache: "force-cache", credentials: "same-origin" },
        );
        if (bundleResponse.ok) {
          const data: unknown = await bundleResponse.json();
          if (isStringDictionary(data)) {
            registerStudioEntries(data);
            return;
          }
        }
      } catch {
        // 단일 번들 요청 실패 시 네임스페이스 분할 fetch로 폴백한다.
      }

      // Optional Studio loading keeps available namespaces when another request fails.
      const parts = await Promise.all(STUDIO_I18N_NAMESPACES.map(async (namespace) => {
        try {
          const response = await fetch(
            `${normBaseUrl}i18n/studio/${namespace}/${assetLocale}.json`,
            { cache: "force-cache", credentials: "same-origin" },
          );
          if (!response.ok) return null;
          const data: unknown = await response.json();
          return isStringDictionary(data) ? data : null;
        } catch {
          return null;
        }
      }));
      const merged: Record<string, string> = {};
      for (const part of parts) if (part) Object.assign(merged, part);
      if (Object.keys(merged).length > 0) {
        registerStudioEntries(merged);
      }
    } catch {
      // Ignore if fetch not available or file not found
    }
  })();

  studioAssetLoadStatus.set(assetLocale, job);
  studioAssetLoadStatus.set(normalized, job);
  return job;
}
