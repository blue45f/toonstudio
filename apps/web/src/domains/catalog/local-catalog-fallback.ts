import { useCallback, useEffect, useLayoutEffect, useState } from "react";

import type { DiscoverHomeSnapshot } from "./discover-home";
import {
  collectDiscoverLocalMatches,
  computeLocalPlatformCoverage,
  type DiscoverLocalMatchResult,
  filterTitlesByLocalQuery,
  isPlaceholderAuthorName,
  matchesHangulAwareQuery,
  normalizePlatformId,
  primaryAuthorName,
  sanitizeCatalogApiData,
  sanitizeDiscoverHomeSnapshot,
  sanitizeExternalCatalogUrl,
  sanitizePlatformCoverageList,
  sanitizeTitleArray,
  sanitizeTitleRecord,
  splitAuthorNames,
} from "./local-catalog-sanitize";
import type { PlatformId, SerialStatus, Title, WorkType } from "@/shared/lib/types";

export {
  collectDiscoverLocalMatches,
  computeLocalPlatformCoverage,
  type DiscoverLocalMatchResult,
  filterTitlesByLocalQuery,
  isPlaceholderAuthorName,
  matchesHangulAwareQuery,
  normalizePlatformId,
  primaryAuthorName,
  sanitizeCatalogApiData,
  sanitizeDiscoverHomeSnapshot,
  sanitizeExternalCatalogUrl,
  sanitizePlatformCoverageList,
  sanitizeTitleRecord,
  splitAuthorNames,
};

const STATIC_DIRECT_FILES: Record<string, string> = {
  "/api/home": "/data/home.json",
  "/api/calendar": "/data/calendar.json",
  "/api/insights": "/data/insights.json",
  "/api/tags": "/data/tags.json",
  "/api/authors": "/data/authors.json",
};

interface LightweightLocalPool {
  readonly titles: Title[];
  readonly tags: { readonly tag: string; readonly count: number }[];
  readonly generatedAt: string;
  readonly anySourceLoaded: boolean;
}

let cachedLocalPoolPromise: Promise<LightweightLocalPool> | null = null;

export function resetLocalCatalogFallbackCache(): void {
  cachedLocalPoolPromise = null;
}

async function loadLightweightLocalPool(): Promise<LightweightLocalPool> {
  if (!cachedLocalPoolPromise) {
    cachedLocalPoolPromise = (async () => {
      const fetchJson = async <R>(url: string): Promise<{ ok: boolean; data: R | null }> => {
        try {
          const res = await globalThis.fetch(url, { cache: "no-store" });
          const ct = res.headers.get("content-type") ?? "";
          if (!res.ok || !ct.includes("application/json")) {
            return { ok: false, data: null };
          }
          return { ok: true, data: (await res.json()) as R };
        } catch {
          return { ok: false, data: null };
        }
      };

      const [homeRes, firstShardRes, tagsRes] = await Promise.all([
        fetchJson<DiscoverHomeSnapshot>("/data/home.json"),
        fetchJson<Title[]>("/data/catalog/00.json"),
        fetchJson<{ readonly tags?: { readonly tag: string; readonly count: number }[] }>(
          "/data/tags.json",
        ),
      ]);

      const anySourceLoaded = homeRes.ok || firstShardRes.ok || tagsRes.ok;
      if (!anySourceLoaded) {
        // 모든 정적 소스가 실패한 경우 캐시를 고정하지 않고 다음 재시도에서 다시 요청하도록 비운다.
        cachedLocalPoolPromise = null;
        return { titles: [], tags: [], generatedAt: "", anySourceLoaded: false };
      }

      const pool: Title[] = [];
      const seen = new Set<string>();
      const pushList = (items: unknown) => {
        const sanitizedList = sanitizeTitleArray(items);
        for (const item of sanitizedList) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          pool.push(item);
        }
      };

      const homeSnap = homeRes.data ? sanitizeDiscoverHomeSnapshot(homeRes.data) : null;
      if (homeSnap) {
        if (homeSnap.spotlight) pushList([homeSnap.spotlight]);
        pushList(homeSnap.featured);
        pushList(homeSnap.todayReleases);
        pushList(homeSnap.topRated);
        pushList(homeSnap.waitFree);
        pushList(homeSnap.newest);
      }
      if (Array.isArray(firstShardRes.data)) {
        pushList(firstShardRes.data);
      }

      const sanitizedTags =
        tagsRes.data && Array.isArray(tagsRes.data.tags)
          ? tagsRes.data.tags
              .filter(
                (entry): entry is { readonly tag: string; readonly count: number } =>
                  Boolean(entry) &&
                  typeof entry === "object" &&
                  typeof entry.tag === "string" &&
                  entry.tag.trim().length > 0,
              )
              .map((entry) => ({
                tag: entry.tag.trim(),
                count:
                  typeof entry.count === "number" && Number.isFinite(entry.count) && entry.count >= 0
                    ? entry.count
                    : 0,
              }))
              .slice(0, 18)
          : [];

      const generatedAt =
        typeof homeSnap?.generatedAt === "string" && homeSnap.generatedAt.trim().length > 0
          ? homeSnap.generatedAt.trim()
          : "";

      return {
        titles: pool,
        tags: sanitizedTags,
        generatedAt,
        anySourceLoaded: true,
      };
    })();
  }
  return cachedLocalPoolPromise;
}

export async function resolveFromLocalStaticCatalog<T>(apiUrl: string): Promise<T | null> {
  if (typeof window === "undefined" || typeof globalThis.fetch !== "function") {
    return null;
  }

  const parsed = new URL(apiUrl, window.location.origin);
  const { pathname, searchParams } = parsed;

  if (STATIC_DIRECT_FILES[pathname] && [...searchParams.keys()].length === 0) {
    try {
      const response = await globalThis.fetch(STATIC_DIRECT_FILES[pathname], {
        cache: "default",
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.includes("application/json")) return null;
      const raw = (await response.json()) as T;
      return sanitizeCatalogApiData(pathname, raw);
    } catch {
      return null;
    }
  }

  if (pathname === "/api/explore") {
    const [
      { titles, tags, generatedAt, anySourceLoaded },
      { normalizeExploreParams, EXPLORE_PAGE_SIZE },
      { searchTitles },
      { GENRES },
    ] = await Promise.all([
      loadLightweightLocalPool(),
      import("@/shared/lib/server/explore"),
      import("@/shared/lib/search"),
      import("@/shared/lib/taxonomy"),
    ]);
    if (!anySourceLoaded) return null;

    const sp: Record<string, string | undefined> = {};
    for (const [key, value] of searchParams.entries()) {
      sp[key] = value;
    }
    const filters = normalizeExploreParams(sp);
    const facetMatched = searchTitles(
      titles,
      {
        types: filters.types,
        genres: filters.genres,
        tags: filters.tags,
        status: filters.status,
        platforms: filters.platforms,
        ageRatings: filters.ages,
        minRating: filters.minRating,
        yearMin: filters.yearMin,
        yearMax: filters.yearMax,
        freeOnly: filters.freeOnly || undefined,
        adaptedOnly: filters.adaptedOnly || undefined,
      },
      filters.sort,
    );
    const rawQ = (searchParams.get("q") ?? "").trim();
    let matched = rawQ ? filterTitlesByLocalQuery(facetMatched, rawQ) : facetMatched;
    if (rawQ && filters.sort === "relevance") {
      const scored = searchTitles(matched, { q: rawQ }, "relevance");
      const scoredIds = new Set(scored.map((item) => item.id));
      matched = [...scored, ...matched.filter((item) => !scoredIds.has(item.id))];
    }
    const showCount = Math.min(
      Math.max(Number(sp.show) || EXPLORE_PAGE_SIZE, EXPLORE_PAGE_SIZE),
      Math.max(matched.length, EXPLORE_PAGE_SIZE),
    );
    const shown = matched.slice(0, showCount);
    const platformCoverage = computeLocalPlatformCoverage(titles);
    const filteredPlatformCoverage = computeLocalPlatformCoverage(matched);

    return {
      filters,
      current: {
        genre: filters.genre,
        tag: filters.tag,
        type: filters.type,
        sort: sp.sort ? filters.sort : undefined,
      },
      results: matched,
      shown,
      hasMore: matched.length > shown.length,
      showCount,
      pageSize: EXPLORE_PAGE_SIZE,
      tags,
      genres: GENRES,
      catalog: {
        source: "local-static-fallback",
        titleCount: titles.length,
        loadedAt: generatedAt || null,
        platformCoverage,
        filteredPlatformCoverage,
      },
      generatedAt,
      source: "local-static-fallback",
    } as unknown as T;
  }

  if (pathname === "/api/search") {
    const [{ titles, tags, generatedAt, anySourceLoaded }, { searchTitles }] = await Promise.all([
      loadLightweightLocalPool(),
      import("@/shared/lib/search"),
    ]);
    if (!anySourceLoaded) return null;

    const rawQ = (searchParams.get("q") ?? "").trim();
    const sortParam = searchParams.get("sort") ?? "popular";
    const sort = (
      ["relevance", "rating", "popular", "trending", "bookmarks", "completion", "newest", "title"].includes(
        sortParam,
      )
        ? sortParam
        : "popular"
    ) as Parameters<typeof searchTitles>[2];
    const splitCsv = (val: string | null) =>
      (val ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
    const types = splitCsv(searchParams.get("types")).filter(
      (v): v is WorkType => v === "webtoon" || v === "webnovel",
    );
    const genres = splitCsv(searchParams.get("genres"));
    const tagFilter = splitCsv(searchParams.get("tags"));
    const status = splitCsv(searchParams.get("status")).filter(
      (v): v is SerialStatus => v === "ongoing" || v === "completed" || v === "hiatus",
    );
    const platforms = [
      ...new Set(
        splitCsv(searchParams.get("platforms"))
          .map((v) => normalizePlatformId(v))
          .filter((id): id is PlatformId => id !== null),
      ),
    ];
    const ageRatings = splitCsv(searchParams.get("ages")).filter(
      (v): v is Title["ageRating"] => v === "all" || v === "12" || v === "15" || v === "19",
    );
    const minRatingRaw = searchParams.get("minRating");
    const minRating =
      minRatingRaw && Number.isFinite(Number(minRatingRaw)) ? Number(minRatingRaw) : undefined;
    const yearMinRaw = searchParams.get("yearMin");
    const yearMin =
      yearMinRaw && Number.isFinite(Number(yearMinRaw)) ? Number(yearMinRaw) : undefined;
    const yearMaxRaw = searchParams.get("yearMax");
    const yearMax =
      yearMaxRaw && Number.isFinite(Number(yearMaxRaw)) ? Number(yearMaxRaw) : undefined;
    const idsFilter = splitCsv(searchParams.get("ids"));
    const freeOnly = searchParams.get("freeOnly") === "true" || undefined;
    const adaptedOnly = searchParams.get("adaptedOnly") === "true" || undefined;

    const facetMatched = searchTitles(
      titles,
      {
        ids: searchParams.has("ids") ? new Set(idsFilter) : undefined,
        types: types.length ? types : undefined,
        genres: genres.length ? genres : undefined,
        tags: tagFilter.length ? tagFilter : undefined,
        status: status.length ? status : undefined,
        platforms: platforms.length ? platforms : undefined,
        ageRatings: ageRatings.length ? ageRatings : undefined,
        minRating,
        yearMin,
        yearMax,
        freeOnly,
        adaptedOnly,
      },
      sort,
    );
    let matched = rawQ ? filterTitlesByLocalQuery(facetMatched, rawQ) : facetMatched;
    if (rawQ && sort === "relevance") {
      const scored = searchTitles(matched, { q: rawQ }, "relevance");
      const scoredIds = new Set(scored.map((item) => item.id));
      matched = [...scored, ...matched.filter((item) => !scoredIds.has(item.id))];
    }
    const pageSize = Math.min(
      Math.max(Math.floor(Number(searchParams.get("pageSize") ?? searchParams.get("limit")) || 24), 1),
      80,
    );
    const page = Math.max(Math.floor(Number(searchParams.get("page")) || 1), 1);
    const useLegacyOffset =
      searchParams.has("offset") && !searchParams.has("page") && !searchParams.has("pageSize");
    const offset = useLegacyOffset
      ? Math.max(Math.floor(Number(searchParams.get("offset")) || 0), 0)
      : (page - 1) * pageSize;
    const pageItems = matched.slice(offset, offset + pageSize);
    const total = matched.length;
    const hasMore = useLegacyOffset
      ? offset + pageItems.length < total
      : page * pageSize < total;
    let webtoonCount = 0;
    let webnovelCount = 0;
    for (const item of matched) {
      if (item.type === "webtoon") webtoonCount += 1;
      else if (item.type === "webnovel") webnovelCount += 1;
    }

    return {
      items: pageItems,
      total,
      pagination: useLegacyOffset
        ? {
            offset,
            limit: pageSize,
            hasMore,
            nextOffset: hasMore ? offset + pageItems.length : null,
          }
        : {
            page,
            pageSize,
            total,
            hasMore,
            nextPage: hasMore ? page + 1 : null,
          },
      typeCountScope: "all",
      typeCount: {
        webtoon: webtoonCount,
        webnovel: webnovelCount,
      },
      catalog: {
        source: "local-static-fallback",
        titleCount: titles.length,
        loadedAt: generatedAt || null,
        platformCoverage: computeLocalPlatformCoverage(titles),
        filteredPlatformCoverage: computeLocalPlatformCoverage(matched),
      },
      topTags: tags.map((t) => t.tag),
      generatedAt,
    } as unknown as T;
  }

  if (pathname === "/api/ranking") {
    const minRatingRaw = searchParams.get("minRating");
    const isPrecomputedDefault =
      (searchParams.get("period") ?? "weekly") === "weekly" &&
      (searchParams.get("platform") ?? "all") === "all" &&
      (searchParams.get("genre") ?? "all") === "all" &&
      (searchParams.get("status") ?? "all") === "all" &&
      (searchParams.get("pricing") ?? "all") === "all" &&
      (!minRatingRaw || Number(minRatingRaw) <= 0) &&
      searchParams.get("rising") !== "true" &&
      searchParams.get("refresh") !== "true";
    if (isPrecomputedDefault) {
      const axis = searchParams.get("axis") ?? "popular";
      const type = searchParams.get("type") ?? "all";
      try {
        const precomputed = await globalThis.fetch(
          `/data/ranking/${encodeURIComponent(axis)}-${encodeURIComponent(type)}.json`,
          { cache: "default" },
        );
        const ct = precomputed.headers.get("content-type") ?? "";
        if (precomputed.ok && ct.includes("application/json")) {
          const raw = (await precomputed.json()) as T;
          return sanitizeCatalogApiData(pathname, raw);
        }
      } catch {
        // 정적 사전 집계 파일이 없으면 아래 동적 스냅샷 엔진으로 넘어간다.
      }
    }
  }

  if (pathname === "/api/titles") {
    const { titles, anySourceLoaded } = await loadLightweightLocalPool();
    if (!anySourceLoaded) return null;
    const idsRaw = searchParams.get("ids") ?? "";
    const ids = idsRaw.split(",").map((id) => id.trim()).filter(Boolean);
    const rawQ = (searchParams.get("q") ?? "").trim();
    const baseItems =
      ids.length > 0
        ? titles.filter((item) => ids.includes(item.id))
        : rawQ
          ? filterTitlesByLocalQuery(titles, rawQ).slice(0, 40)
          : titles.slice(0, 40);
    return { items: baseItems, total: baseItems.length } as unknown as T;
  }

  if (pathname.startsWith("/api/authors/")) {
    const authorName = decodeURIComponent(pathname.slice("/api/authors/".length)).trim();
    const { titles, generatedAt, anySourceLoaded } = await loadLightweightLocalPool();
    if (!anySourceLoaded || isPlaceholderAuthorName(authorName)) return null;
    const works = titles.filter(
      (item) =>
        item.author === authorName ||
        item.artist === authorName ||
        splitAuthorNames(item.author).includes(authorName) ||
        splitAuthorNames(item.artist).includes(authorName),
    );
    if (works.length > 0) {
      const genres = [...new Set(works.flatMap((w) => w.genres ?? []))].slice(0, 6);
      const tags = [...new Set(works.flatMap((w) => w.tags ?? []))].slice(0, 10);
      const platforms: PlatformId[] = [
        ...new Set(
          works.flatMap((w) =>
            (w.availability ?? [])
              .map((a) => normalizePlatformId(a?.platformId))
              .filter((id): id is PlatformId => id !== null),
          ),
        ),
      ];
      const totalViews = works.reduce((sum, w) => sum + (w.stats?.views ?? 0), 0);
      const totalLikes = works.reduce((sum, w) => sum + (w.stats?.likes ?? 0), 0);
      const avg =
        works.reduce((sum, w) => sum + (w.stats?.ratingAvg ?? 0), 0) / Math.max(1, works.length);
      return {
        author: authorName,
        works,
        totalViews,
        totalLikes,
        avg,
        avgRating: avg,
        genres,
        tags,
        platforms,
        generatedAt,
        source: "local-static-fallback",
      } as unknown as T;
    }
  }

  if (pathname.startsWith("/api/titles/") && !pathname.endsWith("/episodes")) {
    const rawSlug = decodeURIComponent(pathname.slice("/api/titles/".length)).trim();
    if (!rawSlug) return null;
    const { titles, generatedAt, anySourceLoaded } = await loadLightweightLocalPool();
    if (!anySourceLoaded) return null;
    const title = titles.find((item) => item.slug === rawSlug || item.id === rawSlug) ?? null;
    if (!title) return null;
    const primaryAuthor = primaryAuthorName(title.author);
    const byAuthor = primaryAuthor
      ? titles
          .filter(
            (item) =>
              item.id !== title.id &&
              (item.author === primaryAuthor ||
                splitAuthorNames(item.author).includes(primaryAuthor) ||
                splitAuthorNames(item.artist).includes(primaryAuthor)),
          )
          .slice(0, 6)
      : [];
    const titleGenreSet = new Set(title.genres ?? []);
    const similar = titles
      .filter(
        (item) =>
          item.id !== title.id &&
          (item.genres ?? []).some((genre) => titleGenreSet.has(genre)),
      )
      .slice(0, 6);
    const original = title.adaptedFrom
      ? titles.find((item) => item.id === title.adaptedFrom || item.slug === title.adaptedFrom) ??
        title
      : title;
    const adaptations = titles.filter(
      (item) =>
        item.id !== title.id &&
        (item.adaptedFrom === title.id || item.adaptedFrom === title.slug),
    );
    return {
      title,
      reviews: [],
      reviewsStatus: "unavailable",
      similar,
      byAuthor,
      original,
      adaptations,
      hasFamily: original.id !== title.id || adaptations.length > 0,
      reviewAvg: title.stats?.ratingAvg ?? 0,
      reviewCount: title.stats?.ratingCount ?? 0,
      generatedAt,
      source: "local-static-fallback",
    } as unknown as T;
  }

  try {
    const engine = await import("@/shared/catalog/catalog-static-engine");
    const response = await engine.handleStaticCatalogRequest(
      pathname,
      searchParams,
      undefined,
      globalThis.fetch.bind(window),
    );
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes("application/json")) return null;
    const raw = (await response.json()) as T;
    return sanitizeCatalogApiData(pathname, raw);
  } catch {
    return null;
  }
}

function parseSearchBridgeUrl(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl, window.location.origin);
  } catch {
    return null;
  }
}

/**
 * 백엔드 API 오프라인 상태(503/네트워크 오류)에서 로컬 정적 폴백 응답을 생성할 때
 * `/api/cover?u=...` 프록시가 필요한 원격 `http(s)://` 표지 URL을 제거해
 * 깨진 이미지(`naturalWidth === 0`) 대신 즉시 자체 타이포·일러스트 표지 폴백이 표시되게 한다.
 */
function stripOfflineRemoteProxyCovers<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripOfflineRemoteProxyCovers(item)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      if (key === "coverImage" && typeof entry === "string" && /^https?:\/\//iu.test(entry.trim())) {
        next[key] = undefined;
      } else {
        next[key] = stripOfflineRemoteProxyCovers(entry);
      }
    }
    return next as T;
  }
  return value;
}

function installLocalSearchBridgeOnWindow(targetWindow: Window & typeof globalThis): () => void {
  const currentFetch = targetWindow.fetch;
  if ((currentFetch as { __localSearchBridgeInstalled?: boolean }).__localSearchBridgeInstalled) {
    return () => undefined;
  }

  const bridgedFetch: typeof window.fetch = async (input, init) => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const parsed = parseSearchBridgeUrl(rawUrl);
    const isSearchApi =
      parsed !== null &&
      parsed.origin === targetWindow.location.origin &&
      (parsed.pathname === "/api/search" ||
        parsed.pathname === "/api/titles" ||
        parsed.pathname === "/api/ranking");

    if (!isSearchApi || !parsed) {
      return currentFetch.call(targetWindow, input, init);
    }

    const buildFallbackUrl = (): string => {
      const merged = new URLSearchParams(parsed.search);
      if (
        parsed.pathname === "/api/search" &&
        (init?.method ?? "GET").toUpperCase() === "POST" &&
        typeof init?.body === "string"
      ) {
        try {
          const parsedBody = JSON.parse(init.body) as Record<string, unknown>;
          for (const [k, v] of Object.entries(parsedBody)) {
            if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
              merged.set(k, String(v));
            }
          }
        } catch {
          // 비정형 POST 본문은 URL 쿼리만 그대로 사용한다.
        }
      }
      const qs = merged.toString();
      return qs ? `${parsed.pathname}?${qs}` : parsed.pathname;
    };

    try {
      const response = await currentFetch.call(targetWindow, input, init);
      const ct = response.headers.get("content-type") ?? "";
      if (response.ok && ct.includes("application/json")) {
        try {
          const rawJson = await response.clone().json();
          const sanitizedJson = sanitizeCatalogApiData(parsed.pathname, rawJson);
          return new Response(JSON.stringify(sanitizedJson), {
            status: response.status,
            headers: { "content-type": "application/json" },
          });
        } catch {
          // 응답 JSON이 손상된 경우 로컬 정적 카탈로그 폴백으로 복구한다.
        }
      }
      const fallbackData = await resolveFromLocalStaticCatalog(buildFallbackUrl());
      if (fallbackData) {
        return new Response(JSON.stringify(stripOfflineRemoteProxyCovers(fallbackData)), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return response;
    } catch (err) {
      const fallbackData = await resolveFromLocalStaticCatalog(buildFallbackUrl());
      if (fallbackData) {
        return new Response(JSON.stringify(stripOfflineRemoteProxyCovers(fallbackData)), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw err;
    }
  };

  Object.defineProperty(bridgedFetch, "__localSearchBridgeInstalled", {
    value: true,
    configurable: true,
  });
  Object.assign(targetWindow, { fetch: bridgedFetch });
  return () => {
    if (targetWindow.fetch === bridgedFetch) {
      Object.assign(targetWindow, { fetch: currentFetch });
    }
  };
}

/**
 * SearchPage(/search) 및 RankingPage(/ranking)에서 백엔드 API 요청이 실패할 때
 * 공유 탐색기·랭킹 보드를 수정하지 않고 로컬 크롤링 스냅샷으로 안전하게 응답을 보강한다.
 * 자식 컴포넌트의 useEffect보다 먼저 브리지가 걸리도록 useLayoutEffect에서 동기 장착한다.
 */
export function useInstallLocalSearchBridge(): void {
  useLayoutEffect(() => {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;
    const isJsdom =
      typeof navigator !== "undefined" && /jsdom/iu.test(navigator.userAgent);
    if (isJsdom) return;

    return installLocalSearchBridgeOnWindow(window);
  }, []);
}

/**
 * 백엔드 API 미기동 또는 일시 장애 시 로컬 크롤링 정적 스냅샷(/data/*.json)으로
 * 안전하게 폴백하는 훅. 단위 테스트(jsdom)의 동기 오류 상태 검증은 그대로 보존한다.
 */
export function useLocalCatalogFallback<T>(
  apiUrl: string | null,
  resource: {
    data: T | null;
    loading: boolean;
    error: string | null;
    notFound?: boolean;
    reload: () => void;
  },
): {
  data: T | null;
  loading: boolean;
  error: string | null;
  notFound: boolean;
  reload: () => void;
  isLocalFallback: boolean;
} {
  const [fallbackState, setFallbackState] = useState<{
    url: string;
    data: T;
  } | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!apiUrl || resource.data) {
      return;
    }
    const isJsdom =
      typeof navigator !== "undefined" && /jsdom/iu.test(navigator.userAgent);
    const isStaticEnv = import.meta.env.VITE_CATALOG_SOURCE === "static";

    if (isJsdom && (resource.loading || !resource.error)) {
      return;
    }
    if (!isStaticEnv && resource.loading && !resource.error && isJsdom) {
      return;
    }

    let cancelled = false;
    const delayMs = resource.error || isStaticEnv || retryTick > 0 ? 0 : 250;
    const timer = globalThis.setTimeout(() => {
      void resolveFromLocalStaticCatalog<T>(apiUrl)
        .then((resolved) => {
          if (!cancelled && resolved) {
            setFallbackState({ url: apiUrl, data: resolved });
          }
        })
        .catch(() => {
          // 정적 카탈로그 샤드가 없는 테스트 환경에서는 원래 API 오류 상태를 유지한다.
        });
    }, delayMs);

    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [apiUrl, resource.data, resource.error, resource.loading, retryTick]);

  const reload = useCallback(() => {
    resetLocalCatalogFallbackCache();
    setFallbackState(null);
    setRetryTick((tick) => tick + 1);
    resource.reload();
  }, [resource]);

  const activeFallback =
    apiUrl && fallbackState?.url === apiUrl && !resource.data
      ? stripOfflineRemoteProxyCovers(fallbackState.data)
      : null;
  const rawData = resource.data ?? activeFallback;
  const sanitizedData = sanitizeCatalogApiData(apiUrl, rawData);

  return {
    data: sanitizedData,
    loading: activeFallback ? false : resource.loading,
    error: activeFallback ? null : resource.error,
    notFound: activeFallback ? false : Boolean(resource.notFound),
    reload,
    isLocalFallback: Boolean(activeFallback),
  };
}
