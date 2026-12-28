/**
 * Cloudflare Edge 공개 읽기 정적 스냅샷 폴백 (`/api/home`, `/api/ranking`, `/api/explore`, `/api/catalog/*`, `/api/titles/*` 등).
 *
 * 서울 `onpod` Core API가 절전·재시작·과부하로 429/502/503/504 또는 네트워크 오류를
 * 반환하거나 서킷 브레이커가 열려 있을 때, Static Assets(`env.ASSETS`)에 빌드된 공개 JSON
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
  "public, max-age=30, s-maxage=60, stale-while-revalidate=600, stale-if-error=86400";

const PUBLIC_READ_EXACT_PATHS = new Set([
  "/api/random",
  "/api/home",
  "/api/calendar",
  "/api/insights",
  "/api/ranking",
  "/api/rankings",
  "/api/explore",
  "/api/tags",
  "/api/authors",
  "/api/search",
  "/api/titles",
  "/api/kmas/book-webtoons",
  "/api/kmas/references",
  "/api/creator/users",
  "/api/creator/challenges",
  "/api/learning/youtube/search",
  "/api/integrations/developer-manifest",
  "/api/membership/catalog",
  "/api/membership/growth-milestones",
  "/api/membership/decorations/catalog",
  "/api/commerce/config",
  "/api/creator-resources/providers",
  "/api/fortune/characters",
  "/api/fortune/capabilities",
  "/api/fortune/calendar",
  "/api/fortune/special-days",
  "/api/fortune/horoscope",
  "/api/studio/ai/modes",
  "/api/studio-ai/openai-assist/status",
  "/api/studio/ai/free-quota-status",
  "/api/studio-ai/status",
  "/api/studio-ai/3d/smart-broker/presets",
  "/api/studio-ai/motion/capabilities",
  "/api/studio-ai/3d/status",
  "/api/studio-ai/inference/status",
  "/api/studio-ai/media/status",
  "/api/studio/ai/scheduler-status",
  "/api/studio-music/status",
  "/api/research/status",
  "/api/community/boards",
  "/api/community/posts",
  "/api/community/cafes",
  "/api/studio-ecosystem/rbac/roles",
  "/api/creator/marketplace/resources",
  "/api/studio-ecosystem/cafes/posts",
  "/api/studio-ecosystem/plaza/parties",
  "/api/studio-ecosystem/plaza/trust-badges",
  "/api/studio-ecosystem/plaza/messages",
  "/api/studio-ecosystem/plaza/emotes",
  "/api/education/lti/jwks",
  "/api/cover",
]);

const SENSITIVE_PUBLIC_READ_EXCLUSIONS = [
  "/api/admin",
  "/api/organizations",
  "/api/personal-cloud",
  "/api/membership/operations",
  "/api/studio-realtime",
  "/api/catalog/ingest",
  "/api/catalog/admin",
  "/api/catalog/sync",
  "/api/catalog/personal",
  "/api/catalog/bookmarks",
  "/api/titles/purchase",
  "/api/titles/entitlements",
  "/api/ranking/personal",
  "/api/rankings/personal",
  "/api/creator/marketplace/resources/mine",
  "/api/creator/marketplace/resources/moderation",
] as const;

const SUSPICIOUS_ENCODED_PATH_PATTERN = /%(?:2e|2f|5c|00)/iu;

function hasSuspiciousPathSyntax(normalizedPathname: string): boolean {
  if (
    SUSPICIOUS_ENCODED_PATH_PATTERN.test(normalizedPathname)
    || normalizedPathname.includes("\\")
    || normalizedPathname.includes("//")
    || normalizedPathname.includes("?")
    || normalizedPathname.includes("#")
  ) {
    return true;
  }
  for (let index = 0; index < normalizedPathname.length; index += 1) {
    const code = normalizedPathname.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  if (
    normalizedPathname === "."
    || normalizedPathname === ".."
    || normalizedPathname.startsWith("./")
    || normalizedPathname.startsWith("../")
    || normalizedPathname.includes("/.")
  ) {
    for (const segment of normalizedPathname.split("/")) {
      if (segment === "." || segment === "..") return true;
    }
  }
  return false;
}

function pathWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix
    || (pathname.length > prefix.length && pathname.charCodeAt(prefix.length) === 47 && pathname.startsWith(prefix));
}

function isSingleSegmentSubpath(pathname: string, prefix: string): boolean {
  if (pathname === prefix) return true;
  if (pathname.length <= prefix.length + 1 || pathname.charCodeAt(prefix.length) !== 47 || !pathname.startsWith(prefix)) {
    return false;
  }
  const rest = pathname.slice(prefix.length + 1);
  return rest.length > 0 && rest !== "." && rest !== ".." && !rest.includes("/");
}

const MARKETPLACE_RESOURCE_UUID_PATTERN =
  /^\/api\/creator\/marketplace\/resources\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const IP_GOVERNANCE_TITLES_PREFIX = "/api/ip-governance/titles/";
const IP_GOVERNANCE_TRUST_SEAL_SUFFIX = "/trust-seal";

function hasSingleSubsegment(pathname: string, prefix: string): boolean {
  if (pathname.length <= prefix.length + 1 || pathname.charCodeAt(prefix.length) !== 47 || !pathname.startsWith(prefix)) {
    return false;
  }
  const rest = pathname.slice(prefix.length + 1);
  return rest.length > 0 && rest !== "." && rest !== ".." && !rest.includes("/");
}

function isMarketplacePublicResourcePath(pathname: string): boolean {
  return MARKETPLACE_RESOURCE_UUID_PATTERN.test(pathname)
    || hasSingleSubsegment(pathname, "/api/creator/marketplace/resources/identity")
    || hasSingleSubsegment(pathname, "/api/creator/marketplace/resources/history");
}

export function isIpGovernanceTrustSealPath(pathname: string): boolean {
  if (
    !pathname.startsWith(IP_GOVERNANCE_TITLES_PREFIX)
    || !pathname.endsWith(IP_GOVERNANCE_TRUST_SEAL_SUFFIX)
  ) {
    return false;
  }
  const slug = pathname.slice(
    IP_GOVERNANCE_TITLES_PREFIX.length,
    pathname.length - IP_GOVERNANCE_TRUST_SEAL_SUFFIX.length,
  );
  return slug.length > 0 && slug !== "." && slug !== ".." && !slug.includes("/");
}

function stripTrailingSlashes(pathname: string): string {
  let end = pathname.length;
  while (end > 1 && pathname.charCodeAt(end - 1) === 47) end -= 1;
  return end === pathname.length ? pathname : pathname.slice(0, end);
}

function canonicalizePublicReadPathname(rawPathname: string): string | null {
  const normalized = stripTrailingSlashes(rawPathname);
  if (hasSuspiciousPathSyntax(normalized)) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    return null;
  }

  const canonical = stripTrailingSlashes(decoded);
  if (
    hasSuspiciousPathSyntax(canonical)
    || canonical.includes("..")
    || canonical.includes("\0")
  ) {
    return null;
  }
  return canonical.toLowerCase();
}

export function isPublicReadPath(pathname: string): boolean {
  const canonical = canonicalizePublicReadPathname(pathname);
  if (canonical === null) return false;
  for (const excluded of SENSITIVE_PUBLIC_READ_EXCLUSIONS) {
    if (pathWithin(canonical, excluded)) return false;
  }
  return PUBLIC_READ_EXACT_PATHS.has(canonical)
    || pathWithin(canonical, "/api/public")
    || pathWithin(canonical, "/api/catalog")
    || pathWithin(canonical, "/api/legal/policies")
    || isSingleSegmentSubpath(canonical, "/api/titles")
    || isSingleSegmentSubpath(canonical, "/api/authors")
    || isSingleSegmentSubpath(canonical, "/api/creator/challenges")
    || isMarketplacePublicResourcePath(canonical)
    || isIpGovernanceTrustSealPath(canonical)
    || pathWithin(canonical, "/api/ranking")
    || pathWithin(canonical, "/api/rankings");
}

const QUERYLESS_STATIC_SNAPSHOT_CANDIDATES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "/api/home": ["/data/home.json", "/data/api-read-model/home.json"],
  "/api/calendar": ["/data/calendar.json", "/data/api-read-model/calendar.json"],
  "/api/insights": ["/data/insights.json", "/data/api-read-model/insights.json"],
  "/api/tags": ["/data/tags.json", "/data/api-read-model/tags.json"],
  "/api/authors": ["/data/authors.json", "/data/api-read-model/authors.json"],
  "/api/explore": ["/data/api-read-model/explore.json", "/data/explore.json"],
  "/api/titles": ["/data/api-read-model/titles.json", "/data/titles.json"],
  "/api/catalog": ["/data/catalog/manifest.json", "/data/api-read-model/catalog/manifest.json"],
  "/api/catalog/manifest": ["/data/catalog/manifest.json", "/data/api-read-model/catalog/manifest.json"],
});

const ALLOWED_RANKING_TYPES = new Set(["all", "webtoon", "webnovel"]);
const SAFE_RANKING_AXIS_PATTERN = /^[a-z0-9-]{1,32}$/u;
const SAFE_SINGLE_SEGMENT_PATTERN = /^[a-z0-9%._-]{1,96}$/iu;

function normalizeSafeSegment(raw: string): string | null {
  if (!raw || raw.includes("..") || raw.includes("/") || raw.includes("\\")) return null;
  if (!SAFE_SINGLE_SEGMENT_PATTERN.test(raw)) return null;
  return raw;
}

function resolveRankingSnapshotCandidates(params: URLSearchParams): readonly string[] {
  const isDefaultFilter =
    (params.get("period") ?? "weekly") === "weekly"
    && (params.get("platform") ?? "all") === "all"
    && (params.get("genre") ?? "all") === "all"
    && (params.get("status") ?? "all") === "all"
    && (params.get("pricing") ?? "all") === "all"
    && !params.get("minRating")
    && params.get("rising") !== "true"
    && params.get("refresh") !== "true";
  if (!isDefaultFilter) return [];

  const axis = (params.get("axis") ?? "popular").trim().toLowerCase();
  const type = (params.get("type") ?? "all").trim().toLowerCase();
  if (!SAFE_RANKING_AXIS_PATTERN.test(axis) || !ALLOWED_RANKING_TYPES.has(type)) {
    return [];
  }
  return [`/data/ranking/${axis}-${type}.json`, `/data/api-read-model/ranking/${axis}-${type}.json`];
}

/**
 * 익명 GET/HEAD 공개 읽기 요청에 대응하는 정적 JSON 스냅샷 후보 목록을 반환한다.
 * 인증 헤더·민감 경로·동적 필터링 질의는 빈 배열을 반환해 fail-closed로 동작한다.
 */
export function resolveStaticPublicReadSnapshotCandidates(
  request: Request,
  url: URL,
): readonly string[] {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return [];
  if (hasAuthOrSessionHeaders(request)) return [];

  const pathname = canonicalizePublicReadPathname(url.pathname);
  if (pathname === null) return [];
  for (const excluded of SENSITIVE_PUBLIC_READ_EXCLUSIONS) {
    if (pathWithin(pathname, excluded)) return [];
  }

  const params = url.searchParams;
  const hasParams = url.search.length > 1 && params.keys().next().done !== true;
  const exactCandidates = QUERYLESS_STATIC_SNAPSHOT_CANDIDATES[pathname];
  if (exactCandidates) {
    return hasParams ? [] : exactCandidates;
  }

  if (pathname === "/api/ranking" || pathname === "/api/rankings" || pathname === "/api/rankings/weekly") {
    return resolveRankingSnapshotCandidates(params);
  }

  if (hasParams) {
    return [];
  }

  if (pathname.startsWith("/api/catalog/")) {
    const rest = pathname.slice("/api/catalog/".length);
    const segment = normalizeSafeSegment(rest.endsWith(".json") ? rest.slice(0, -5) : rest);
    if (!segment) return [];
    return [`/data/catalog/${segment}.json`, `/data/api-read-model/catalog/${segment}.json`];
  }

  if (pathname.startsWith("/api/titles/")) {
    const rest = pathname.slice("/api/titles/".length);
    const segment = normalizeSafeSegment(rest);
    if (!segment) return [];
    return [`/data/api-read-model/titles/${segment}.json`, `/data/titles/${segment}.json`];
  }

  if (pathname.startsWith("/api/authors/")) {
    const rest = pathname.slice("/api/authors/".length);
    const segment = normalizeSafeSegment(rest);
    if (!segment) return [];
    return [`/data/api-read-model/authors/${segment}.json`, `/data/authors/${segment}.json`];
  }

  return [];
}

/**
 * 기존 단일 스냅샷 경로 해석기 호환용.
 */
export function resolveStaticPublicReadSnapshotPath(
  request: Request,
  url: URL,
): string | null {
  return resolveStaticPublicReadSnapshotCandidates(request, url)[0] ?? null;
}

/**
 * Static Assets에서 검증된 JSON 스냅샷을 조회해 엣지 폴백 응답을 구성한다.
 * SPA HTML 폴백(`text/html`)이나 비-JSON 응답은 즉시 거부하고 다음 후보를 확인한다.
 */
export async function tryServeStaticPublicReadFallback(
  request: Request,
  url: URL,
  assets: AssetsBinding | undefined,
  extraHeaders?: Readonly<Record<string, string>>,
): Promise<Response | null> {
  if (!assets || typeof assets.fetch !== "function") return null;
  const candidates = resolveStaticPublicReadSnapshotCandidates(request, url);
  if (candidates.length === 0) return null;

  const method = request.method.toUpperCase() === "HEAD" ? "HEAD" : "GET";
  for (const snapshotPath of candidates) {
    let assetResponse: Response;
    try {
      assetResponse = await assets.fetch(new Request(`${url.origin}${snapshotPath}`, { method }));
    } catch {
      continue;
    }

    const contentType = assetResponse.headers.get("content-type")?.toLowerCase() ?? "";
    if (assetResponse.status !== 200 || !contentType.includes("application/json")) {
      try {
        await assetResponse.body?.cancel();
      } catch {
        // 본문 정리 실패는 무시한다.
      }
      continue;
    }

    const headers = new Headers(assetResponse.headers);
    headers.set("content-type", "application/json; charset=utf-8");
    headers.set("cache-control", EDGE_STATIC_SNAPSHOT_CACHE_CONTROL);
    headers.set(API_LANE_HEADER, API_LANES.EDGE_PUBLIC_READ);
    headers.set(EDGE_CACHE_HEADER, "BYPASS");
    headers.set(EDGE_FALLBACK_HEADER, EDGE_STATIC_SNAPSHOT_FALLBACK_VALUE);
    if (extraHeaders) {
      for (const [name, value] of Object.entries(extraHeaders)) {
        headers.set(name, value);
      }
    }
    return new Response(method === "HEAD" ? null : assetResponse.body, {
      status: 200,
      headers,
    });
  }

  return null;
}

export async function runWithStaticPublicReadFallback(options: {
  readonly request: Request;
  readonly requestUrl: URL;
  readonly isPublicRead: boolean;
  readonly assets: AssetsBinding | undefined;
  readonly retryableStatuses: ReadonlySet<number>;
  readonly execute: () => Promise<Response>;
  readonly withSecurityHeaders: (response: Response) => Response;
  readonly takePrefetchedSnapshot?: (circuitHeader: string | null) => Response | null;
}): Promise<Response> {
  try {
    const response = await options.execute();
    if (
      options.isPublicRead
      && options.retryableStatuses.has(response.status)
      && !options.request.signal?.aborted
    ) {
      const circuitHeader = response.headers.get("x-toonstudio-edge-circuit");
      const staticSnapshot = options.takePrefetchedSnapshot?.(circuitHeader)
        ?? await tryServeStaticPublicReadFallback(
          options.request,
          options.requestUrl,
          options.assets,
          circuitHeader ? { "x-toonstudio-edge-circuit": circuitHeader } : undefined,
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
      const staticSnapshot = options.takePrefetchedSnapshot?.(null)
        ?? await tryServeStaticPublicReadFallback(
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
