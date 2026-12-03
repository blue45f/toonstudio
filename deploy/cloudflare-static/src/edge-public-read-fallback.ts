/**
 * Cloudflare Edge 공개 읽기 정적 스냅샷 폴백 (`/api/home`, `/api/ranking`, `/api/explore` 등).
 *
 * 서울 `onpod` Core API가 절전 해제·재시작으로 일시 502/503/504 또는 네트워크 오류를
 * 반환하고 엣지 캐시가 콜드 상태일 때, Static Assets(`env.ASSETS`)에 빌드된 공개 JSON
 * 스냅샷을 검증(200 + `application/json`, SPA HTML 절대 거부)해 무중단으로 응답한다.
 */
import {
  API_LANES,
  API_LANE_HEADER,
  EDGE_CACHE_HEADER,
  EDGE_FALLBACK_HEADER,
  hasAuthOrSessionHeaders,
} from "../edge-api-lane-router.mjs";

import type { AssetsBinding } from "./large-static-assets";

export const EDGE_STATIC_SNAPSHOT_FALLBACK_VALUE = "static-snapshot";
export const EDGE_STATIC_SNAPSHOT_CACHE_CONTROL =
  "public, max-age=30, s-maxage=60, stale-while-revalidate=300, stale-if-error=3600";

const PUBLIC_READ_EXACT_PATHS = new Set([
  "/api/random",
  "/api/home",
  "/api/calendar",
  "/api/insights",
  "/api/ranking",
  "/api/explore",
  "/api/tags",
  "/api/authors",
  "/api/search",
  "/api/titles",
  "/api/kmas/book-webtoons",
  "/api/cover",
]);

function pathWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isPublicReadPath(pathname: string): boolean {
  return PUBLIC_READ_EXACT_PATHS.has(pathname)
    || pathWithin(pathname, "/api/public")
    || pathWithin(pathname, "/api/titles")
    || pathWithin(pathname, "/api/authors")
    || pathWithin(pathname, "/api/ranking")
    || pathWithin(pathname, "/api/rankings");
}

const QUERYLESS_STATIC_SNAPSHOT_MAP: Readonly<Record<string, string>> = Object.freeze({
  "/api/home": "/data/home.json",
  "/api/calendar": "/data/calendar.json",
  "/api/insights": "/data/insights.json",
  "/api/tags": "/data/tags.json",
  "/api/authors": "/data/authors.json",
  "/api/explore": "/data/api-read-model/explore.json",
});

const ALLOWED_RANKING_TYPES = new Set(["all", "webtoon", "webnovel"]);
const SAFE_RANKING_AXIS_PATTERN = /^[a-z0-9-]{1,32}$/u;

function stripTrailingSlashes(pathname: string): string {
  let end = pathname.length;
  while (end > 1 && pathname.charCodeAt(end - 1) === 47) end -= 1;
  return end === pathname.length ? pathname : pathname.slice(0, end);
}

/**
 * 익명 GET/HEAD 공개 읽기 요청에 대응하는 정적 JSON 스냅샷 경로를 결정적으로 해석한다.
 * 인증 헤더가 있거나 필터링된 동적 질의이면 `null`을 반환해 fail-closed로 동작한다.
 */
export function resolveStaticPublicReadSnapshotPath(
  request: Request,
  url: URL,
): string | null {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  if (hasAuthOrSessionHeaders(request)) return null;

  const pathname = stripTrailingSlashes(url.pathname);
  const params = url.searchParams;

  const exactPath = QUERYLESS_STATIC_SNAPSHOT_MAP[pathname];
  if (exactPath) {
    return [...params.keys()].length === 0 ? exactPath : null;
  }

  if (pathname === "/api/ranking") {
    const isDefaultFilter =
      (params.get("period") ?? "weekly") === "weekly"
      && (params.get("platform") ?? "all") === "all"
      && (params.get("genre") ?? "all") === "all"
      && (params.get("status") ?? "all") === "all"
      && (params.get("pricing") ?? "all") === "all"
      && !params.get("minRating")
      && params.get("rising") !== "true"
      && params.get("refresh") !== "true";
    if (!isDefaultFilter) return null;

    const axis = (params.get("axis") ?? "popular").trim().toLowerCase();
    const type = (params.get("type") ?? "all").trim().toLowerCase();
    if (!SAFE_RANKING_AXIS_PATTERN.test(axis) || !ALLOWED_RANKING_TYPES.has(type)) {
      return null;
    }
    return `/data/ranking/${axis}-${type}.json`;
  }

  return null;
}

/**
 * Static Assets에서 검증된 JSON 스냅샷을 조회해 엣지 폴백 응답을 구성한다.
 * SPA HTML 폴백(`text/html`)이나 비-JSON 응답은 즉시 거부(`null`)한다.
 */
export async function tryServeStaticPublicReadFallback(
  request: Request,
  url: URL,
  assets: AssetsBinding | undefined,
): Promise<Response | null> {
  if (!assets || typeof assets.fetch !== "function") return null;
  const snapshotPath = resolveStaticPublicReadSnapshotPath(request, url);
  if (!snapshotPath) return null;

  const method = request.method.toUpperCase() === "HEAD" ? "HEAD" : "GET";
  const assetUrl = new URL(snapshotPath, url.origin);
  let assetResponse: Response;
  try {
    assetResponse = await assets.fetch(new Request(assetUrl, { method }));
  } catch {
    return null;
  }

  const contentType = assetResponse.headers.get("content-type")?.toLowerCase() ?? "";
  if (assetResponse.status !== 200 || !contentType.includes("application/json")) {
    try {
      await assetResponse.body?.cancel();
    } catch {
      // 본문 정리 실패는 무시한다.
    }
    return null;
  }

  const headers = new Headers(assetResponse.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", EDGE_STATIC_SNAPSHOT_CACHE_CONTROL);
  headers.set(API_LANE_HEADER, API_LANES.EDGE_PUBLIC_READ);
  headers.set(EDGE_CACHE_HEADER, "BYPASS");
  headers.set(EDGE_FALLBACK_HEADER, EDGE_STATIC_SNAPSHOT_FALLBACK_VALUE);
  return new Response(method === "HEAD" ? null : assetResponse.body, {
    status: 200,
    headers,
  });
}

export async function runWithStaticPublicReadFallback(options: {
  readonly request: Request;
  readonly requestUrl: URL;
  readonly isPublicRead: boolean;
  readonly assets: AssetsBinding | undefined;
  readonly retryableStatuses: ReadonlySet<number>;
  readonly execute: () => Promise<Response>;
  readonly withSecurityHeaders: (response: Response) => Response;
}): Promise<Response> {
  try {
    const response = await options.execute();
    if (
      options.isPublicRead
      && options.retryableStatuses.has(response.status)
      && !options.request.signal?.aborted
    ) {
      const staticSnapshot = await tryServeStaticPublicReadFallback(
        options.request,
        options.requestUrl,
        options.assets,
      );
      if (staticSnapshot) {
        try {
          await response.body?.cancel();
        } catch {
          // 본문 취소 실패는 무시한다.
        }
        return options.withSecurityHeaders(staticSnapshot);
      }
    }
    return response;
  } catch (cause) {
    if (options.isPublicRead && !options.request.signal?.aborted) {
      const staticSnapshot = await tryServeStaticPublicReadFallback(
        options.request,
        options.requestUrl,
        options.assets,
      );
      if (staticSnapshot) {
        return options.withSecurityHeaders(staticSnapshot);
      }
    }
    throw cause;
  }
}
