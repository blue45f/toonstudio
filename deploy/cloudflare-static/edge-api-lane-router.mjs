/**
 * 목적별 4-Lane 엣지 API 라우터 및 fail-closed 공개 캐시 자격 판별기.
 *
 * 서울 `onpod` 코어 API 부하를 엣지 캐시 실드와 워크로드 격리로 절감하되,
 * 인증·쿠키·세션·변경 요청 또는 민감 응답은 단 한 건도 공유 캐시에 들어가지 않도록
 * fail-closed 경계를 강제한다.
 */

export const API_LANES = Object.freeze({
  EDGE_PUBLIC_READ: "edge-public-read",
  EDGE_AI_ASSIST: "edge-ai-assist",
  REALTIME_DO: "realtime-do",
  CORE_STATEFUL_ONPOD: "core-stateful-onpod",
});

export const API_LANE_HEADER = "X-ToonStudio-Api-Lane";
export const EDGE_CACHE_HEADER = "X-ToonStudio-Edge-Cache";
export const EDGE_FALLBACK_HEADER = "X-ToonStudio-Edge-Fallback";
export const CORE_BYPASS_CACHE_CONTROL = "private, no-store";

const SAFE_PUBLIC_READ_METHODS = Object.freeze(new Set(["GET", "HEAD"]));

const EXACT_SENSITIVE_REQUEST_HEADERS = Object.freeze(new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "proxy-cookie",
  "x-session-token",
  "x-api-key",
  "x-id-token",
  "cf-access-jwt-assertion",
  "x-toonstudio-origin-secret",
  "x-studio-3d-provider-key",
  "x-motion-api-key",
]));

const SENSITIVE_REQUEST_HEADER_PREFIXES = Object.freeze([
  "x-session-",
  "x-auth-",
  "x-user-",
  "x-admin-",
  "x-csrf-",
  "x-forwarded-user",
  "x-authorization",
]);

const REALTIME_PREFIXES = Object.freeze([
  "/api/realtime",
  "/api/studio-live",
  "/ws",
  "/socket.io",
  "/studio-live",
  "/studio-live-collab",
]);

const SENSITIVE_CORE_PREFIXES = Object.freeze([
  "/api/auth",
  "/api/oauth",
  "/api/session",
  "/api/sessions",
  "/api/tokens",
  "/api/admin",
  "/api/billing",
  "/api/payment",
  "/api/payments",
  "/api/checkout",
  "/api/orders",
  "/api/webhooks",
  "/api/subscriptions",
  "/api/entitlements",
  "/api/me",
  "/api/account",
  "/api/users",
  "/api/organizations",
  "/api/projects",
  "/api/health/ready",
  "/api/health/capabilities",
  "/api/config",
  "/api/catalog/ingest",
  "/api/catalog/admin",
  "/api/catalog/sync",
  "/api/catalog/personal",
  "/api/catalog/bookmarks",
  "/api/rankings/personal",
  "/api/ranking/personal",
  "/api/titles/purchase",
  "/api/titles/entitlements",
  "/api/studio/ai/billing",
  "/api/studio/ai/credits",
  "/api/studio-ai/billing",
  "/api/studio-ai/credits",
  "/api/personal-cloud",
  "/api/membership/operations",
  "/api/studio-realtime",
  "/api/creator/marketplace/resources/mine",
  "/api/creator/marketplace/resources/moderation",
]);

const MINE_QUERY_BYPASS_PATHS = Object.freeze(new Set([
  "/api/community/posts",
  "/api/community/cafes",
]));

const AI_ASSIST_PREFIXES = Object.freeze([
  "/api/studio-ai",
  "/api/studio/ai",
]);

function routePolicy(
  routeKey,
  matchType,
  path,
  ttlSeconds,
  swrSeconds,
  sMaxAgeSeconds = null,
  staleIfErrorSeconds = null,
) {
  return Object.freeze({
    routeKey,
    matchType,
    path,
    ttlSeconds,
    swrSeconds,
    sMaxAgeSeconds,
    staleIfErrorSeconds,
  });
}

/**
 * 익명 GET/HEAD 요청에 한해 엣지 캐시 및 Singleflight를 허용하는 공개 읽기 정책 표.
 * 브라우저 max-age는 신선하게 유지하되 Cloudflare Edge s-maxage·SWR·stale-if-error를
 * 넉넉하게 배정해 서울 onpod 코어 API로의 버스트 유입을 90%+ 흡수한다.
 */
export const PUBLIC_READ_ROUTE_POLICIES = Object.freeze([
  routePolicy("health-live", "exact", "/api/health/live", 10, 30),
  routePolicy("health-live", "exact", "/api/health", 10, 30),
  routePolicy("studio-ai-modes", "exact", "/api/studio/ai/modes", 60, 900, 300, 86400),
  routePolicy("studio-ai-openai-status", "exact", "/api/studio-ai/openai-assist/status", 60, 900, 300, 86400),
  routePolicy("studio-ai-free-quota-status", "exact", "/api/studio/ai/free-quota-status", 30, 120, null, 3600),
  routePolicy("catalog", "prefix", "/api/catalog", 120, 3600, 600, 86400),
  routePolicy("rankings", "prefix", "/api/rankings", 60, 1800, 300, 86400),
  routePolicy("rankings", "prefix", "/api/ranking", 60, 1800, 300, 86400),
  routePolicy("public", "prefix", "/api/public", 120, 3600, 600, 86400),
  routePolicy("titles", "single-segment", "/api/titles", 120, 3600, 600, 86400),
  routePolicy("authors", "single-segment", "/api/authors", 120, 3600, 600, 86400),
  routePolicy("discovery", "exact", "/api/home", 60, 1800, 300, 86400),
  routePolicy("discovery", "exact", "/api/explore", 60, 1800, 300, 86400),
  routePolicy("discovery", "exact", "/api/tags", 120, 3600, 900, 86400),
  routePolicy("discovery", "exact", "/api/calendar", 60, 3600, 600, 86400),
  routePolicy("discovery", "exact", "/api/insights", 60, 3600, 600, 86400),
  routePolicy("discovery", "exact", "/api/kmas/book-webtoons", 120, 3600, 600, 86400),
  routePolicy("kmas-references", "exact", "/api/kmas/references", 300, 3600, 1800, 86400),
  routePolicy("discovery", "exact", "/api/cover", 3600, 604800, 86400, 604800),
  routePolicy("search", "exact", "/api/search", 30, 900, 180, 3600),
  routePolicy("creator-users", "exact", "/api/creator/users", 30, 300, 120, 3600),
  routePolicy("creator-challenges", "single-segment", "/api/creator/challenges", 60, 600, 300, 86400),
  routePolicy("learning-youtube-search", "exact", "/api/learning/youtube/search", 300, 1800, 600, 86400),
  routePolicy("integration-developer-manifest", "exact", "/api/integrations/developer-manifest", 300, 600, 300, 86400),
  routePolicy("ip-governance-trust-seal", "pattern", "/api/ip-governance/titles/:slug/trust-seal", 60, 600, 300, 86400),
  routePolicy("membership-catalog", "exact", "/api/membership/catalog", 300, 3600, 1800, 604800),
  routePolicy("membership-milestones", "exact", "/api/membership/growth-milestones", 300, 3600, 1800, 604800),
  routePolicy("membership-decorations", "exact", "/api/membership/decorations/catalog", 300, 3600, 1800, 604800),
  routePolicy("commerce-config", "exact", "/api/commerce/config", 300, 3600, 1800, 604800),
  routePolicy("creator-resources", "exact", "/api/creator-resources/providers", 300, 3600, 1800, 604800),
  routePolicy("fortune-characters", "exact", "/api/fortune/characters", 300, 3600, 1800, 604800),
  routePolicy("fortune-capabilities", "exact", "/api/fortune/capabilities", 60, 1800, 300, 86400),
  routePolicy("fortune-calendar", "exact", "/api/fortune/calendar", 60, 1800, 300, 86400),
  routePolicy("fortune-special-days", "exact", "/api/fortune/special-days", 60, 1800, 300, 86400),
  routePolicy("fortune-horoscope", "exact", "/api/fortune/horoscope", 60, 1800, 300, 86400),
  routePolicy("legal-policies", "prefix", "/api/legal/policies", 300, 1800, 300, 86400),
  routePolicy("studio-ai-status", "exact", "/api/studio-ai/status", 15, 120, 30, 3600),
  routePolicy("studio-ai-3d-presets", "exact", "/api/studio-ai/3d/smart-broker/presets", 300, 3600, 1800, 86400),
  routePolicy("studio-ai-motion-capabilities", "exact", "/api/studio-ai/motion/capabilities", 300, 3600, 1800, 86400),
  routePolicy("studio-ai-3d-status", "exact", "/api/studio-ai/3d/status", 60, 900, 300, 86400),
  routePolicy("studio-ai-inference-status", "exact", "/api/studio-ai/inference/status", 60, 1800, 300, 86400),
  routePolicy("studio-ai-media-status", "exact", "/api/studio-ai/media/status", 60, 1800, 300, 86400),
  routePolicy("studio-ai-scheduler-status", "exact", "/api/studio/ai/scheduler-status", 15, 120, 30, 3600),
  routePolicy("studio-music-status", "exact", "/api/studio-music/status", 15, 120, 30, 3600),
  routePolicy("research-status", "exact", "/api/research/status", 15, 120, 30, 3600),
  routePolicy("community-boards", "exact", "/api/community/boards", 120, 1800, 600, 86400),
  routePolicy("community-posts", "exact", "/api/community/posts", 30, 300, 120, 86400),
  routePolicy("community-cafes", "exact", "/api/community/cafes", 30, 300, 120, 86400),
  routePolicy("studio-ecosystem-rbac-roles", "exact", "/api/studio-ecosystem/rbac/roles", 300, 3600, 1800, 86400),
  routePolicy("creator-marketplace-resources", "exact", "/api/creator/marketplace/resources", 30, 600, 180, 86400),
  routePolicy("creator-marketplace-resource-detail", "pattern", "/api/creator/marketplace/resources/:uuid", 30, 600, 180, 86400),
  routePolicy("creator-marketplace-resource-identity", "pattern", "/api/creator/marketplace/resources/identity/:id", 30, 600, 180, 86400),
  routePolicy("creator-marketplace-resource-history", "pattern", "/api/creator/marketplace/resources/history/:id", 30, 600, 180, 86400),
  routePolicy("studio-ecosystem-cafes-posts", "exact", "/api/studio-ecosystem/cafes/posts", 15, 180, 60, 86400),
  routePolicy("studio-ecosystem-plaza-parties", "exact", "/api/studio-ecosystem/plaza/parties", 15, 300, 60, 3600),
  routePolicy("studio-ecosystem-plaza-trust-badges", "exact", "/api/studio-ecosystem/plaza/trust-badges", 15, 300, 60, 3600),
  routePolicy("studio-ecosystem-plaza-messages", "exact", "/api/studio-ecosystem/plaza/messages", 15, 180, 60, 86400),
  routePolicy("studio-ecosystem-plaza-emotes", "exact", "/api/studio-ecosystem/plaza/emotes", 15, 180, 60, 86400),
  routePolicy("education-lti-jwks", "exact", "/api/education/lti/jwks", 300, 3600, 3600, 86400),
]);

const EXACT_PUBLIC_READ_POLICY_MAP = new Map(
  PUBLIC_READ_ROUTE_POLICIES
    .filter((policy) => policy.matchType === "exact")
    .map((policy) => [policy.path, policy]),
);

const PREFIX_PUBLIC_READ_POLICIES = Object.freeze(
  PUBLIC_READ_ROUTE_POLICIES.filter((policy) => policy.matchType === "prefix"),
);

const SINGLE_SEGMENT_PUBLIC_READ_POLICIES = Object.freeze(
  PUBLIC_READ_ROUTE_POLICIES.filter((policy) => policy.matchType === "single-segment"),
);

const MARKETPLACE_RESOURCE_UUID_PATTERN =
  /^\/api\/creator\/marketplace\/resources\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function hasSingleNonEmptySegmentAfter(pathname, prefix) {
  if (
    pathname.length <= prefix.length + 1
    || pathname.charCodeAt(prefix.length) !== 47
    || !pathname.startsWith(prefix)
  ) {
    return false;
  }
  const rest = pathname.slice(prefix.length + 1);
  return rest.length > 0 && rest !== "." && rest !== ".." && !rest.includes("/");
}

const PATTERN_PUBLIC_READ_MATCHERS = new Map([
  [
    "/api/ip-governance/titles/:slug/trust-seal",
    (pathname) => {
      const parts = pathname.split("/");
      return (
        parts.length === 6
        && parts[0] === ""
        && parts[1] === "api"
        && parts[2] === "ip-governance"
        && parts[3] === "titles"
        && parts[4].length > 0
        && parts[4] !== "."
        && parts[4] !== ".."
        && parts[5] === "trust-seal"
      );
    },
  ],
  [
    "/api/creator/marketplace/resources/:uuid",
    (pathname) => MARKETPLACE_RESOURCE_UUID_PATTERN.test(pathname),
  ],
  [
    "/api/creator/marketplace/resources/identity/:id",
    (pathname) =>
      hasSingleNonEmptySegmentAfter(pathname, "/api/creator/marketplace/resources/identity"),
  ],
  [
    "/api/creator/marketplace/resources/history/:id",
    (pathname) =>
      hasSingleNonEmptySegmentAfter(pathname, "/api/creator/marketplace/resources/history"),
  ],
]);

const PATTERN_PUBLIC_READ_POLICIES = Object.freeze(
  PUBLIC_READ_ROUTE_POLICIES.filter((policy) => policy.matchType === "pattern"),
);

const PRECOMPUTED_PUBLIC_DESCRIPTORS = new Map(
  PUBLIC_READ_ROUTE_POLICIES.map((policy) => [
    policy,
    Object.freeze({
      lane: API_LANES.EDGE_PUBLIC_READ,
      cacheable: true,
      routeKey: policy.routeKey,
      ttlSeconds: policy.ttlSeconds,
      swrSeconds: policy.swrSeconds,
      sMaxAgeSeconds: policy.sMaxAgeSeconds,
      staleIfErrorSeconds: policy.staleIfErrorSeconds,
      cacheControl: buildPublicCacheControl(
        policy.ttlSeconds,
        policy.swrSeconds,
        policy.sMaxAgeSeconds,
        policy.staleIfErrorSeconds,
      ),
      reason: "public-read-allowlist",
    }),
  ]),
);

/** 선형 스캔으로 끝 슬래시를 제거해 ReDoS 가능성을 원천 차단한다. */
function normalizePathname(pathname) {
  let end = pathname.length;
  while (end > 1 && pathname.charCodeAt(end - 1) === 47) end -= 1;
  return end === pathname.length ? pathname : pathname.slice(0, end);
}

/**
 * 경로 분류·제외·정책 매칭 전에 원시 pathname을 정규화한다.
 * - 원시 인코딩 우회(`%2e`/`%2f`/`%5c`/`%00`), 역슬래시, 중복 슬래시, 제어문자를 먼저 차단한다.
 * - 비정상 퍼센트 이스케이프(`URIError`) 또는 디코딩 결과의 `..`·`\`·`\0`·`//`·제어문자·`.` 세그먼트·`?`·`#`는
 *   `null`(fail-closed)로 거부한다.
 * - 모든 대소문자·퍼센트 인코딩 우회를 막기 위해 소문자 정규화 경로를 반환한다.
 */
function canonicalizeApiPathname(rawPathname) {
  const normalized = normalizePathname(rawPathname);
  if (hasSuspiciousPathSyntax(normalized)) return null;

  let decoded;
  try {
    decoded = decodeURIComponent(normalized);
  } catch {
    return null;
  }

  const canonical = normalizePathname(decoded);
  if (
    hasSuspiciousPathSyntax(canonical)
    || canonical.includes("..")
    || canonical.includes("?")
    || canonical.includes("#")
  ) {
    return null;
  }
  for (const segment of canonical.split("/")) {
    if (segment === "." || segment === "..") return null;
  }
  return canonical.toLowerCase();
}

/** 템플릿 문자열 재할당(`${prefix}/`) 없이 O(1) 문자 경계 검사로 경로 하위 여부를 판별한다. */
function pathWithin(pathname, prefix) {
  if (pathname === prefix) return true;
  return (
    pathname.length > prefix.length
    && pathname.charCodeAt(prefix.length) === 47
    && pathname.startsWith(prefix)
  );
}

function singleSegmentWithin(pathname, prefix) {
  if (pathname === prefix) return true;
  if (
    pathname.length <= prefix.length + 1
    || pathname.charCodeAt(prefix.length) !== 47
    || !pathname.startsWith(prefix)
  ) {
    return false;
  }
  const rest = pathname.slice(prefix.length + 1);
  return rest.length > 0 && rest !== "." && rest !== ".." && !rest.includes("/");
}

function matchPublicReadPolicy(pathname) {
  const exact = EXACT_PUBLIC_READ_POLICY_MAP.get(pathname);
  if (exact) return exact;
  for (let i = 0; i < SINGLE_SEGMENT_PUBLIC_READ_POLICIES.length; i += 1) {
    const policy = SINGLE_SEGMENT_PUBLIC_READ_POLICIES[i];
    if (singleSegmentWithin(pathname, policy.path)) return policy;
  }
  for (let i = 0; i < PATTERN_PUBLIC_READ_POLICIES.length; i += 1) {
    const policy = PATTERN_PUBLIC_READ_POLICIES[i];
    if (PATTERN_PUBLIC_READ_MATCHERS.get(policy.path)?.(pathname)) return policy;
  }
  for (let i = 0; i < PREFIX_PUBLIC_READ_POLICIES.length; i += 1) {
    const policy = PREFIX_PUBLIC_READ_POLICIES[i];
    if (pathWithin(pathname, policy.path)) return policy;
  }
  return null;
}

function hasTruthyMineQueryParam(searchParams) {
  for (const [key, rawValue] of searchParams.entries()) {
    if (key.toLowerCase() !== "mine") continue;
    const normalized = rawValue.trim().toLowerCase();
    if (normalized !== "" && normalized !== "0" && normalized !== "false") {
      return true;
    }
  }
  return false;
}

function isWebSocketUpgrade(request) {
  return request?.headers?.get("upgrade")?.toLowerCase() === "websocket";
}

/** 요청에 인증·쿠키·세션 헤더가 하나라도 있으면 true를 반환한다(fail-closed). */
export function hasAuthOrSessionHeaders(request) {
  if (!request?.headers || typeof request.headers.keys !== "function") return true;
  for (const rawName of request.headers.keys()) {
    const name = rawName.toLowerCase();
    if (EXACT_SENSITIVE_REQUEST_HEADERS.has(name)) return true;
    for (const prefix of SENSITIVE_REQUEST_HEADER_PREFIXES) {
      if (name.startsWith(prefix)) return true;
    }
  }
  return false;
}

export function buildPublicCacheControl(
  ttlSeconds,
  swrSeconds,
  sMaxAgeSeconds = null,
  staleIfErrorSeconds = null,
) {
  const directives = [`public`, `max-age=${ttlSeconds}`];
  if (typeof sMaxAgeSeconds === "number" && sMaxAgeSeconds > 0) {
    directives.push(`s-maxage=${sMaxAgeSeconds}`);
  }
  directives.push(`stale-while-revalidate=${swrSeconds}`);
  if (typeof staleIfErrorSeconds === "number" && staleIfErrorSeconds > 0) {
    directives.push(`stale-if-error=${staleIfErrorSeconds}`);
  }
  return directives.join(", ");
}

/** 동일 의미의 쿼리 파라미터 순서 차이를 정규화한 캐시 키 URL을 만든다. */
export function buildCanonicalEdgeCacheKey(request, parsedUrl = undefined) {
  const source = parsedUrl instanceof URL ? parsedUrl : null;
  if (
    source !== null
    && source.search === ""
    && source.hash === ""
    && !source.href.includes("?")
    && !source.href.includes("#")
    && (source.pathname.length <= 1 || source.pathname.charCodeAt(source.pathname.length - 1) !== 47)
  ) {
    return source.href;
  }
  const url = new URL(source ? source.href : request.url);
  url.pathname = normalizePathname(url.pathname);
  url.hash = "";
  if (url.search !== "") {
    const entries = [...url.searchParams.entries()].sort(
      ([leftKey, leftValue], [rightKey, rightValue]) =>
        leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue),
    );
    url.search = "";
    for (const [key, value] of entries) {
      url.searchParams.append(key, value);
    }
  } else {
    url.search = "";
  }
  return url.toString();
}

function makeDescriptor(
  lane,
  cacheable,
  routeKey,
  ttlSeconds,
  swrSeconds,
  cacheControl,
  reason,
  sMaxAgeSeconds = null,
  staleIfErrorSeconds = null,
) {
  return Object.freeze({
    lane,
    cacheable,
    routeKey,
    ttlSeconds,
    swrSeconds,
    sMaxAgeSeconds,
    staleIfErrorSeconds,
    cacheControl,
    reason,
  });
}

function coreBypassDescriptor(routeKey, reason) {
  return makeDescriptor(
    API_LANES.CORE_STATEFUL_ONPOD,
    false,
    routeKey,
    0,
    0,
    CORE_BYPASS_CACHE_CONTROL,
    reason,
  );
}

/**
 * `/api/*` 및 `/ws/*` 요청을 목적별 4-Lane 중 하나로 순수 분류한다.
 * 비정상 입력이나 알 수 없는 경로는 항상 `core-stateful-onpod`(캐시 우회)로 닫는다.
 */
export function classifyApiLane(request, providedUrl = undefined) {
  if (!request || typeof request.url !== "string" || !request.headers) {
    return coreBypassDescriptor("core-stateful", "invalid-request");
  }

  let parsedUrl;
  if (providedUrl instanceof URL) {
    parsedUrl = providedUrl;
  } else {
    try {
      parsedUrl = new URL(request.url);
    } catch {
      return coreBypassDescriptor("core-stateful", "invalid-url");
    }
  }

  const method = String(request.method ?? "").toUpperCase();
  const pathname = canonicalizeApiPathname(parsedUrl.pathname);

  if (pathname === null) {
    return coreBypassDescriptor("core-stateful", "suspicious-path-syntax");
  }

  if (REALTIME_PREFIXES.some((prefix) => pathWithin(pathname, prefix))) {
    return makeDescriptor(
      API_LANES.REALTIME_DO,
      false,
      "realtime-do",
      0,
      0,
      CORE_BYPASS_CACHE_CONTROL,
      "realtime-signaling",
    );
  }

  if (SENSITIVE_CORE_PREFIXES.some((prefix) => pathWithin(pathname, prefix))) {
    return coreBypassDescriptor("core-stateful", "sensitive-core-route");
  }

  const publicPolicy = matchPublicReadPolicy(pathname);
  if (publicPolicy) {
    const safeMethod = SAFE_PUBLIC_READ_METHODS.has(method);
    const hasCredentials = hasAuthOrSessionHeaders(request);
    const wsUpgrade = isWebSocketUpgrade(request);
    const hasRange = request.headers.has("range");
    const hasPersonalQuery =
      MINE_QUERY_BYPASS_PATHS.has(pathname) && hasTruthyMineQueryParam(parsedUrl.searchParams);

    if (safeMethod && !hasCredentials && !wsUpgrade && !hasRange && !hasPersonalQuery) {
      return PRECOMPUTED_PUBLIC_DESCRIPTORS.get(publicPolicy);
    }

    const bypassReason = !safeMethod
      ? "mutating-method"
      : hasCredentials
        ? "auth-header-present"
        : wsUpgrade
          ? "websocket-upgrade"
          : hasRange
            ? "range-request"
            : "personal-query-param";
    return coreBypassDescriptor(publicPolicy.routeKey, bypassReason);
  }

  if (AI_ASSIST_PREFIXES.some((prefix) => pathWithin(pathname, prefix))) {
    return makeDescriptor(
      API_LANES.EDGE_AI_ASSIST,
      false,
      "edge-ai-assist",
      0,
      0,
      CORE_BYPASS_CACHE_CONTROL,
      "ai-inference-isolation",
    );
  }

  const defaultReason = hasAuthOrSessionHeaders(request)
    ? "auth-header-present"
    : SAFE_PUBLIC_READ_METHODS.has(method)
      ? "default-core-route"
      : "mutating-method";
  return coreBypassDescriptor("core-stateful", defaultReason);
}

export function isEdgeCacheablePublicReadRequest(request) {
  return classifyApiLane(request).cacheable;
}

const OUTER_DOUBLE_QUOTES_PATTERN = /^"|"$/gu;

function parseCacheControlTokens(rawHeader) {
  const directives = new Map();
  if (!rawHeader) return directives;
  for (const part of rawHeader.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) {
      directives.set(trimmed.toLowerCase(), "");
    } else {
      const key = trimmed.slice(0, eqIndex).trim().toLowerCase();
      const rawValue = trimmed.slice(eqIndex + 1).trim();
      const value = rawValue.replace(OUTER_DOUBLE_QUOTES_PATTERN, "").toLowerCase();
      directives.set(key, value);
    }
  }
  return directives;
}

export function hasSetCookieHeader(headers) {
  if (!headers) return true;
  if (typeof headers.getSetCookie === "function" && headers.getSetCookie().length > 0) {
    return true;
  }
  return headers.has("set-cookie");
}

function parsePositiveSeconds(value) {
  if (value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * 원점이 `Cache-Control: public`과 양의 `s-maxage > 0`을 명시하고
 * `Set-Cookie`/`WWW-Authenticate`/`private`/`no-store`/`no-cache`를 선언하지 않았는지 확인한다.
 */
export function hasExplicitPublicSharedCacheOptIn(response) {
  if (!response?.headers) return false;
  if (hasSetCookieHeader(response.headers)) return false;
  if (response.headers.has("www-authenticate")) return false;
  const cc = parseCacheControlTokens(response.headers.get("cache-control"));
  if (cc.has("private") || cc.has("no-store") || cc.has("no-cache")) return false;
  if (!cc.has("public")) return false;
  return parsePositiveSeconds(cc.get("s-maxage")) !== null;
}

export function hasPrivateOrAuthResponseHeaders(response) {
  if (!response?.headers) return true;
  if (hasSetCookieHeader(response.headers)) return true;
  if (response.headers.has("www-authenticate")) return true;
  const cc = parseCacheControlTokens(response.headers.get("cache-control"));
  if (cc.has("private")) return true;
  const explicitPublicOptIn =
    !cc.has("no-store")
    && !cc.has("no-cache")
    && cc.has("public")
    && parsePositiveSeconds(cc.get("s-maxage")) !== null;
  const varyRaw = response.headers.get("vary");
  if (varyRaw) {
    for (const token of varyRaw.split(",")) {
      const normalized = token.trim().toLowerCase();
      if (normalized === "*") return true;
      if ((normalized === "cookie" || normalized === "authorization") && !explicitPublicOptIn) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 요청과 응답 쌍이 공유 엣지 캐시에 들어가도 안전한지 fail-closed로 판정한다.
 * 인증/쿠키/세션 헤더, 비-GET/HEAD 메서드, Set-Cookie, private/no-store/no-cache,
 * s-maxage=0, s-maxage 없는 max-age=0, Vary: *, 비-200 상태는 모두 거부한다.
 * 단, 익명 공개 요청에 대해 원점이 `public`과 양의 `s-maxage > 0`을 명시하면
 * 브라우저 `max-age=0`이더라도 RFC 9111에 따라 공유 엣지 캐시를 허용한다.
 */
export function isEdgeCacheablePublicRead(request, response) {
  if (!isEdgeCacheablePublicReadRequest(request)) return false;
  if (!response || typeof response.status !== "number" || !response.headers) return false;
  if (response.status !== 200) return false;
  if (hasPrivateOrAuthResponseHeaders(response)) return false;

  const pragma = response.headers.get("pragma")?.toLowerCase() ?? "";
  if (pragma.includes("no-cache")) return false;

  const cc = parseCacheControlTokens(response.headers.get("cache-control"));
  if (cc.has("no-store") || cc.has("no-cache")) return false;
  if (cc.has("s-maxage")) {
    if (parsePositiveSeconds(cc.get("s-maxage")) === null) return false;
    if (cc.get("max-age") === "0" && !cc.has("public")) return false;
  } else if (cc.get("max-age") === "0") {
    return false;
  }

  return true;
}

const SUSPICIOUS_ENCODED_PATH_PATTERN = /%(?:2e|2f|5c|00)/i;

function containsControlChar(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasSuspiciousPathSyntax(normalizedPathname) {
  return (
    SUSPICIOUS_ENCODED_PATH_PATTERN.test(normalizedPathname)
    || normalizedPathname.includes("\\")
    || normalizedPathname.includes("\0")
    || normalizedPathname.includes("//")
    || containsControlChar(normalizedPathname)
  );
}

/**
 * 동시 요청 병합(Singleflight) 키를 정규화해 생성한다.
 * 공개 읽기(`edge-public-read`) 익명 GET/HEAD 요청만 키를 발급하고,
 * 인증·세션·결제·비공개 경로는 null(병합 금지, fail-closed)을 반환한다.
 */
export function buildEdgeSingleflightKey(request) {
  const classification = classifyApiLane(request);
  if (classification.lane !== API_LANES.EDGE_PUBLIC_READ || !classification.cacheable) {
    return null;
  }
  const method = String(request.method ?? "GET").toUpperCase();
  const canonicalUrl = buildCanonicalEdgeCacheKey(request);
  const canonicalPathname = canonicalizeApiPathname(new URL(canonicalUrl).pathname);
  const acceptHeader =
    classification.routeKey === "discovery" && canonicalPathname === "/api/cover"
      ? `|accept=${String(request.headers.get("accept") ?? "*/*").toLowerCase().trim()}`
      : "";
  return {
    key: `${method}:${canonicalUrl}${acceptHeader}`,
    routeKey: classification.routeKey,
    lane: classification.lane,
    staleIfErrorSeconds: classification.staleIfErrorSeconds,
  };
}

/**
 * 원점 장애(5xx, 429 또는 네트워크 오류) 시 `stale-if-error` 백업 서빙 가능 여부를 판정한다.
 * 공개 읽기 외 레인(인증/결제/ready/capabilities 등)과 영구 4xx(400/401/403/404 등) 응답은
 * 항상 fail-closed로 거부한다.
 */
export function evaluateStaleIfErrorWindow(
  classification,
  {
    storedAtMs,
    nowMs = Date.now(),
    upstreamStatus = null,
    hasNetworkError = false,
  } = {},
) {
  if (
    !classification
    || classification.lane !== API_LANES.EDGE_PUBLIC_READ
    || classification.cacheable !== true
  ) {
    return { eligible: false, reason: "non-cacheable-lane", remainingSeconds: 0 };
  }

  const sieSeconds =
    typeof classification.staleIfErrorSeconds === "number"
    && Number.isFinite(classification.staleIfErrorSeconds)
    && classification.staleIfErrorSeconds > 0
      ? classification.staleIfErrorSeconds
      : 0;
  if (sieSeconds <= 0) {
    return { eligible: false, reason: "stale-if-error-disabled", remainingSeconds: 0 };
  }

  const isTransientUpstreamFailure =
    hasNetworkError === true
    || upstreamStatus === 429
    || (typeof upstreamStatus === "number" && upstreamStatus >= 500 && upstreamStatus < 600);
  if (!isTransientUpstreamFailure) {
    return { eligible: false, reason: "non-transient-upstream-status", remainingSeconds: 0 };
  }

  if (!Number.isFinite(storedAtMs) || !Number.isFinite(nowMs) || nowMs < storedAtMs) {
    return { eligible: false, reason: "invalid-timestamps", remainingSeconds: 0 };
  }

  const freshBaseSeconds =
    typeof classification.sMaxAgeSeconds === "number" && classification.sMaxAgeSeconds > 0
      ? classification.sMaxAgeSeconds
      : Math.max(0, Number(classification.ttlSeconds ?? 0));
  const swrSeconds = Math.max(0, Number(classification.swrSeconds ?? 0));
  const retentionSeconds = freshBaseSeconds + Math.max(swrSeconds, sieSeconds);
  const elapsedSeconds = (nowMs - storedAtMs) / 1000;
  if (elapsedSeconds >= retentionSeconds) {
    return { eligible: false, reason: "retention-window-expired", remainingSeconds: 0 };
  }

  return {
    eligible: true,
    reason: "stale-if-error-active",
    remainingSeconds: Math.max(0, Math.floor(retentionSeconds - elapsedSeconds)),
    fallbackHeaderValue: "stale-if-error",
    cacheHeaderValue: "STALE",
  };
}
