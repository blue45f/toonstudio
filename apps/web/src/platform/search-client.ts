import type { CatalogRangeSearchClient, CatalogRangeSearchPage } from "./catalog-range-search/catalog-range-index-client";
import type { SearchPagination } from "@toonstudio/contracts/search-pagination";
import type { PlatformId, Title } from "@/shared/lib/types";

import { withCsrfProtection } from "@/shared/lib/csrf";

import { apiFetch, apiPath, publicCatalogFetch } from "@/platform/api";

export type SearchCatalogMeta = {
  source: string;
  sourceVersion?: string;
  loadedAt: string;
  titleCount: number;
  seedFallback?: boolean;
  platformCoverage: { id: PlatformId; count: number; share: number }[];
  filteredPlatformCoverage: { id: PlatformId; count: number; share: number }[];
};

export interface SearchResponse {
  items: Title[];
  total?: number;
  pagination?: SearchPagination;
  typeCountScope?: "all" | "page";
  typeCount: { webtoon: number; webnovel: number };
  topTags: string[];
  catalog?: SearchCatalogMeta;
}

const SEARCH_CACHE_TTL_MS = 30_000;
const SEARCH_CACHE_MAX = 32;

type CacheEntry = {
  data: SearchResponse;
  expiresAt: number;
};

const responseCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<SearchResponse>>();

function normalizeQuery(query: string | URLSearchParams) {
  const raw = typeof query === "string" ? query : query.toString();
  return raw.startsWith("?") ? raw.slice(1) : raw;
}

function remember(key: string, data: SearchResponse) {
  responseCache.set(key, {
    data,
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
  });

  while (responseCache.size > SEARCH_CACHE_MAX) {
    const firstKey = responseCache.keys().next().value;
    if (!firstKey) break;
    responseCache.delete(firstKey);
  }
}

function abortError() {
  try {
    return new DOMException("The operation was aborted.", "AbortError");
  } catch {
    const error = new Error("The operation was aborted.");
    error.name = "AbortError";
    return error;
  }
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());

  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  });
}

// 2음절·초성 한글 질의만 R2 Range 색인으로 보낸다. 다른 필터가 섞이면 서버 검색이 권위다.
const RANGE_SEARCH_PARAMS = new Set(["q", "sort", "page", "pageSize"]);
const RANGE_SEARCH_HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/u;
const RANGE_SEARCH_MAX_PAGE_SIZE = 80;
let rangeSearchClient: Promise<CatalogRangeSearchClient> | null = null;

function positiveInteger(value: string | null, fallback: number, max: number): number | null {
  if (value === null) return fallback;
  if (!/^\d+$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : null;
}

function rangeSearchResponse(page: CatalogRangeSearchPage): SearchResponse {
  const typeCount = { webtoon: 0, webnovel: 0 };
  const tagCounts = new Map<string, number>();
  for (const item of page.items) {
    typeCount[item.type] += 1;
    for (const tag of item.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const nextPage = page.page * page.pageSize < page.total ? page.page + 1 : null;
  return {
    items: page.items,
    total: page.total,
    pagination: { page: page.page, pageSize: page.pageSize, total: page.total, hasMore: nextPage !== null, nextPage },
    typeCountScope: "page",
    typeCount,
    topTags: [...tagCounts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 8).map(([tag]) => tag),
  };
}

interface RangeSearchRequest {
  readonly q: string;
  readonly page: number;
  readonly pageSize: number;
}

/** 동기 판정: 색인 대상이 아닌 질의는 지연 없이 곧바로 API로 간다. */
function rangeSearchRequest(key: string): RangeSearchRequest | null {
  const params = new URLSearchParams(key);
  if ([...params.keys()].some((name) => !RANGE_SEARCH_PARAMS.has(name))) return null;
  const sort = params.get("sort");
  const q = params.get("q")?.trim() ?? "";
  if ((sort !== null && sort !== "relevance") || !RANGE_SEARCH_HANGUL.test(q)) return null;
  const page = positiveInteger(params.get("page"), 1, 1_000_000);
  const pageSize = positiveInteger(params.get("pageSize"), 24, RANGE_SEARCH_MAX_PAGE_SIZE);
  return page === null || pageSize === null ? null : { q, page, pageSize };
}

/** 색인으로 끝낼 수 있으면 응답을, 아니면(지원 밖 질의·색인 장애) `null`을 돌려 API로 넘긴다. */
async function tryRangeIndexedSearch(request: RangeSearchRequest): Promise<SearchResponse | null> {
  try {
    rangeSearchClient ??= import("./catalog-range-search/catalog-range-index-client")
      .then((module) => module.createCatalogRangeSearchClient());
    const result = await (await rangeSearchClient).search(request.q, { page: request.page, pageSize: request.pageSize });
    return result ? rangeSearchResponse(result) : null;
  } catch {
    return null;
  }
}

export function isSearchAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export async function fetchSearchResponse(
  query: string | URLSearchParams,
  signal?: AbortSignal
): Promise<SearchResponse> {
  const key = normalizeQuery(query);
  const cached = responseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  let request = inFlight.get(key);
  if (!request) {
    const params = new URLSearchParams(key);
    const savedQuery = params.has("ids");
    const fromApi = () => (savedQuery
      ? apiFetch(apiPath("/search"), withCsrfProtection({
          method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.fromEntries(params)),
        }))
      : publicCatalogFetch(apiPath(`/search?${key}`)))
      .then((response) => {
        if (!response.ok) throw new Error("search_request_failed");
        return response.json() as Promise<SearchResponse>;
      });
    const indexedRequest = savedQuery ? null : rangeSearchRequest(key);
    request = (indexedRequest
      ? tryRangeIndexedSearch(indexedRequest).then((indexed) => indexed ?? fromApi())
      : fromApi())
      .then((data) => {
        remember(key, data);
        return data;
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, request);
  }

  return withAbort(request, signal);
}

export function clearSearchClientCacheForTests() {
  responseCache.clear();
  inFlight.clear();
  rangeSearchClient = null;
}
