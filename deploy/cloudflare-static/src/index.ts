import {
  API_LANE_HEADER,
  EDGE_CACHE_HEADER,
  EDGE_FALLBACK_HEADER,
  classifyApiLane,
  hasAuthOrSessionHeaders,
} from "../edge-api-lane-router.mjs";
import {
  createEdgeApiCacheCoalescer,
  resolveEdgeCacheStore,
  type EdgeCacheInput,
  type EdgeExecutionContext,
} from "../edge-cache-coalescer.mjs";
import { serveNegotiatedStaticImage } from "../edge-image-negotiator.mjs";

import {
  handleLargeAssetGatewayRequest,
  isNegotiableAssetImageRequest,
  withAssetLaneHeader,
  type AssetOriginLanesEnv,
} from "./asset-origin-lanes";
import { CORE_CLIENT_IP_HEADER, trustedConnectingIp } from "./core-client-ip";
import {
  createEdgeAiFreeAssistHandler,
  isEdgeAiDirectPath,
  isStatelessCreativeAssistOutageFallbackEligible,
  type EdgeAiEnv,
} from "./edge-ai-free-assist";
import {
  composeAbortSignal,
  EDGE_COVER_TIMEOUT_MS,
  fetchEdgeCoverFallback,
  isEdgeCoverRequest,
} from "./edge-cover-fallback";
import {
  createEdgeErrorDiagnostics,
  type EdgeErrorDiagnosticsEnv,
} from "./edge-error-diagnostics";
import { handleEdgePolicyOrAnalyticsPrefetch } from "./edge-policy-routes";
import {
  isPublicReadPath,
  runWithStaticPublicReadFallback,
  tryServeStaticPublicReadFallback,
} from "./edge-public-read-fallback";
import {
  cloudflareLargeAssetDescriptor,
  isCloudflareBundleV2ReleaseIndexNamespacePath,
  isCloudflareOversizedAssetPath,
  isCloudflareWasmCasNamespacePath,
  isPrivateModelLibraryPath,
  type AssetsBinding,
  type R2BucketBinding,
} from "./large-static-assets";
import { createNeisCreatorResourceEdge } from "./neis-creator-resource-edge";
import { createOgCrawlerShield, type OgCrawlerSnapshot } from "./og-crawler-cache";
import { isCrawlerRequest, withCrawlerVary } from "./og-crawler-response";
import { isOgPagePath, mapDynamicPath } from "./og-share-routes";
import {
  createPublicReadCircuitBreaker,
  orderedReadOrigins,
  resolveCircuitBreakerConfig,
  resolvePublicReadTimeoutMs,
  UpstreamExhaustedError,
} from "./public-read-circuit-breaker";
import { createMissingMediaVariantCache } from "./r2-edge-cache";
import { serveStaticNavigation } from "./static-navigation";
import { isTurboRemoteCachePath, serveTurboRemoteCache } from "./turbo-remote-cache";

export type { AssetsBinding, R2BucketBinding, R2ObjectBinding, R2ObjectBodyBinding } from "./large-static-assets";

export interface CloudflareStaticEnv extends EdgeErrorDiagnosticsEnv, EdgeAiEnv, AssetOriginLanesEnv {
  readonly ASSETS: AssetsBinding;
  readonly LARGE_ASSETS?: R2BucketBinding;
  readonly RELEASE_SHA?: string;
  readonly CORE_API_ORIGIN?: string;
  readonly CORE_ORIGIN_SECRET?: string;
  /** Comma-separated stateless read replicas for public/catalog/search traffic. */
  readonly PUBLIC_READ_API_ORIGINS?: string;
  readonly PUBLIC_READ_UPSTREAM_TIMEOUT_MS?: string;
  readonly PUBLIC_READ_CIRCUIT_BREAKER_THRESHOLD?: string;
  readonly PUBLIC_READ_CIRCUIT_BREAKER_COOLDOWN_MS?: string;
  readonly SOCIAL_API_ORIGIN?: string;
  readonly PLAYGROUND_API_ORIGIN?: string;
  readonly ADMIN_API_ORIGIN?: string;
  readonly REALTIME_API_ORIGIN?: string;
  readonly LARGE_ASSET_ORIGIN?: string;
  /** Server-only key for the NEIS creator-resource edge adapter. */
  readonly NEIS_API_KEY?: string;
  /** Turborepo 원격 캐시 Bearer 토큰(Wrangler secret, 32자 이상). 없으면 `/v8/artifacts`는 404. */
  readonly TURBO_REMOTE_CACHE_TOKEN?: string;
  /** Mirrors Core API COVER_IMAGE_POLICY ("off" disables edge cover proxy fallback, REL-001). */
  readonly COVER_IMAGE_POLICY?: string;
}

interface GatewayRuntime {
  readonly fetch: typeof globalThis.fetch;
  readonly cache?: EdgeCacheInput;
  readonly now?: () => number;
}

type DynamicRoute =
  | "core"
  | "public-read"
  | "social"
  | "playground"
  | "admin"
  | "realtime"
  | "large-asset";

interface OriginResolution {
  readonly origins: readonly URL[];
  readonly invalidConfiguration: boolean;
}

const DEFAULT_RUNTIME: GatewayRuntime = {
  fetch: globalThis.fetch.bind(globalThis),
};

const RETRYABLE_READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const RETRYABLE_UPSTREAM_STATUSES = new Set([429, 502, 503, 504]);
const PUBLIC_READ_UPSTREAM_TIMEOUT_MS = 7_000;
const MAX_PUBLIC_READ_ORIGINS = 8;
const CORE_ORIGIN_AUTH_HEADER = "x-toonstudio-origin-secret";
const MINIMUM_CORE_ORIGIN_SECRET_BYTES = 32;

export const COMMON_SECURITY_HEADERS = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self' https://sharer.kakao.com https://*.tosspayments.com; script-src 'self' 'sha256-MBLe297kaQlVhgcskwCTYs4ERrYBh828MBUl4ksUQDU=' 'sha256-UC+dRrL5SKCMzn7uXv1SSzg7gv7LaHiBER9mP5hOy9A=' 'sha256-/WGDZ4X2HP+CMZlHVpI597G9oD+1c4fh9/8Z1q8yMMc=' 'wasm-unsafe-eval' https://accounts.google.com https://t1.kakaocdn.net https://static.cloudflareinsights.com https://js.tosspayments.com; style-src 'self' 'unsafe-inline' https://accounts.google.com https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' blob: https://fonts.googleapis.com https://fonts.gstatic.com https://api.artic.edu https://api.open-meteo.com https://openaccess-api.clevelandart.org https://commons.wikimedia.org https://ko.wikipedia.org https://accounts.google.com https://www.googleapis.com https://graph.microsoft.com https://openidconnect.googleapis.com https://api.dropboxapi.com https://content.dropboxapi.com https://1drv.com https://*.1drv.com https://storage.live.com https://*.storage.live.com https://onedrive.live.com https://*.onedrive.live.com https://sharepoint.com https://*.sharepoint.com https://sharepoint-df.com https://*.sharepoint-df.com https://queue.fal.run https://fal.media https://*.fal.media https://storage.googleapis.com https://api.unsplash.com https://images.unsplash.com https://api.openai.com https://api.anthropic.com https://api.groq.com/openai/v1/audio/transcriptions https://generativelanguage.googleapis.com https://openrouter.ai https://eu.openrouter.ai https://us.openrouter.ai https://api.z.ai https://api.deepseek.com https://cdn.jsdelivr.net https://kapi.kakao.com https://cloudflareinsights.com https://toonspectrum-realtime.toonspectrum-realtime.workers.dev wss://toonspectrum-realtime.toonspectrum-realtime.workers.dev https://realtime.toonstudio.cloud wss://realtime.toonstudio.cloud https://*.tosspayments.com; frame-src 'self' https://accounts.google.com https://www.youtube-nocookie.com https://player.vimeo.com https://*.tosspayments.com; worker-src 'self' blob:; manifest-src 'self'; upgrade-insecure-requests; block-all-mixed-content",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), cross-origin-isolated=(self)",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
} as const);

const COMMON_SECURITY_HEADER_ENTRIES = Object.freeze(Object.entries(COMMON_SECURITY_HEADERS));

function jsonError(status: number, code: string, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: code }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...COMMON_SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function isEdgeLivenessRequest(request: Request, url: URL): boolean {
  const method = request.method.toUpperCase();
  return (method === "GET" || method === "HEAD")
    && (url.pathname === "/api/health" || url.pathname === "/api/health/live");
}

function edgeLivenessResponse(request: Request): Response {
  const body = request.method.toUpperCase() === "HEAD"
    ? null
    : JSON.stringify({ status: "ok" });
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      pragma: "no-cache",
      "x-toonstudio-health-source": "cloudflare-edge",
      ...COMMON_SECURITY_HEADERS,
    },
  });
}

const UTF8_ENCODER = new TextEncoder();
const VALIDATED_SECRET_CACHE = new Map<string, string | null>();

function validatedCoreOriginSecret(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  if (VALIDATED_SECRET_CACHE.has(raw)) return VALIDATED_SECRET_CACHE.get(raw) ?? null;
  const normalized = raw.trim();
  const valid = raw === normalized && UTF8_ENCODER.encode(normalized).byteLength >= MINIMUM_CORE_ORIGIN_SECRET_BYTES ? normalized : null;
  if (VALIDATED_SECRET_CACHE.size >= 4) VALIDATED_SECRET_CACHE.delete(VALIDATED_SECRET_CACHE.keys().next().value!);
  VALIDATED_SECRET_CACHE.set(raw, valid);
  return valid;
}

function validatedOrigin(raw: string | undefined): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:"
    || url.username !== ""
    || url.password !== ""
    || url.pathname !== "/"
    || url.search !== ""
    || url.hash !== ""
  ) {
    return null;
  }
  return url;
}

function isDynamicPath(pathname: string, ogPath: boolean): boolean {
  return ogPath
    || isCloudflareOversizedAssetPath(pathname)
    || pathname === "/api"
    || pathname.startsWith("/api/")
    || pathWithin(pathname, "/socket.io")
    || pathWithin(pathname, "/studio-live")
    || pathWithin(pathname, "/studio-live-collab");
}

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get("upgrade")?.toLowerCase() === "websocket";
}

function pathWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix
    || (pathname.length > prefix.length && pathname.charCodeAt(prefix.length) === 47 && pathname.startsWith(prefix));
}

function classifyDynamicRoute(request: Request, requestUrl: URL): DynamicRoute {
  if (isCloudflareOversizedAssetPath(requestUrl.pathname)) {
    return "large-asset";
  }
  if (
    pathWithin(requestUrl.pathname, "/socket.io")
    || pathWithin(requestUrl.pathname, "/studio-live")
    || pathWithin(requestUrl.pathname, "/studio-live-collab")
    || pathWithin(requestUrl.pathname, "/api/realtime")
    || pathWithin(requestUrl.pathname, "/api/studio-live")
  ) {
    return "realtime";
  }
  if (pathWithin(requestUrl.pathname, "/api/admin")) return "admin";
  if (
    pathWithin(requestUrl.pathname, "/api/community")
    || pathWithin(requestUrl.pathname, "/api/reviews")
  ) {
    return "social";
  }
  if (
    RETRYABLE_READ_METHODS.has(request.method.toUpperCase())
    && !hasAuthOrSessionHeaders(request)
    && isPublicReadPath(requestUrl.pathname)
  ) {
    return "public-read";
  }
  if (
    pathWithin(requestUrl.pathname, "/api/fortune")
    || pathWithin(requestUrl.pathname, "/api/play")
  ) {
    return "playground";
  }
  return "core";
}

function optionalOrigin(
  raw: string | undefined,
  fallback: URL | null,
): OriginResolution {
  if (raw === undefined || raw.trim() === "") {
    return {
      origins: fallback ? [fallback] : [],
      invalidConfiguration: false,
    };
  }
  const origin = validatedOrigin(raw.trim());
  return origin
    ? { origins: [origin], invalidConfiguration: false }
    : { origins: [], invalidConfiguration: true };
}

function publicReadOrigins(
  raw: string | undefined,
  fallback: URL | null,
): OriginResolution {
  if (raw === undefined || raw.trim() === "") {
    return {
      origins: fallback ? [fallback] : [],
      invalidConfiguration: false,
    };
  }
  const values = raw.split(",").map((value) => value.trim());
  if (
    values.length === 0
    || values.length > MAX_PUBLIC_READ_ORIGINS
    || values.some((value) => value === "")
  ) {
    return { origins: [], invalidConfiguration: true };
  }
  const origins: URL[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const origin = validatedOrigin(value);
    if (!origin || seen.has(origin.origin)) {
      return { origins: [], invalidConfiguration: true };
    }
    origins.push(origin);
    seen.add(origin.origin);
  }
  return { origins, invalidConfiguration: false };
}

function resolveOrigins(
  route: DynamicRoute,
  env: CloudflareStaticEnv,
  core: URL | null,
): OriginResolution {
  switch (route) {
    case "public-read":
      return publicReadOrigins(env.PUBLIC_READ_API_ORIGINS, core);
    case "social":
      return optionalOrigin(env.SOCIAL_API_ORIGIN, core);
    case "playground":
      return optionalOrigin(env.PLAYGROUND_API_ORIGIN, core);
    case "admin":
      return optionalOrigin(env.ADMIN_API_ORIGIN, core);
    case "realtime":
      return optionalOrigin(env.REALTIME_API_ORIGIN, core);
    case "large-asset":
      // Static sidecars and R2 are the normal authorities. A final HTTP origin
      // is used only when explicitly configured; never wake the Core API for files.
      return optionalOrigin(env.LARGE_ASSET_ORIGIN, null);
    case "core":
      return {
        origins: core ? [core] : [],
        invalidConfiguration:
          env.CORE_API_ORIGIN !== undefined &&
          env.CORE_API_ORIGIN.trim() !== "" &&
          core === null,
      };
  }
}

function removePublicReadCredentials(headers: Headers): void {
  headers.delete("authorization");
  headers.delete("proxy-authorization");
  headers.delete("cookie");
  headers.delete("proxy-cookie");
  headers.delete("x-api-key");
  headers.delete("x-id-token");
  headers.delete("cf-access-jwt-assertion");
  headers.delete("x-studio-3d-provider-key");
  headers.delete("x-motion-api-key");
  let toDelete: string[] | null = null;
  for (const name of headers.keys()) {
    const lower = name.toLowerCase();
    if (
      lower.startsWith("x-user-")
      || lower.startsWith("x-admin-")
      || lower.startsWith("x-csrf-")
      || lower.startsWith("x-session-")
      || lower.startsWith("x-auth-")
      || lower.startsWith("x-forwarded-user")
      || lower.startsWith("x-authorization")
    ) {
      if (toDelete === null) toDelete = [name];
      else toDelete.push(name);
    }
  }
  if (toDelete !== null) {
    for (const name of toDelete) headers.delete(name);
  }
}

async function cancelRetryResponse(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // A failed best-effort body cancellation must not suppress a safe replica retry.
  }
}

export function createUpstreamApiRequest(
  request: Request,
  origin: URL,
  route: DynamicRoute,
  attempt: number,
  coreOriginSecret?: string,
  publicReadTimeoutMs = PUBLIC_READ_UPSTREAM_TIMEOUT_MS,
  parsedUrl?: URL,
): Request {
  const incoming = parsedUrl ?? new URL(request.url);
  const upstream = new URL(incoming.pathname + incoming.search, origin);
  const ogQuery = mapDynamicPath(incoming);
  if (ogQuery) {
    upstream.pathname = "/api/og";
    upstream.search = ogQuery.toString();
  }

  const headers = new Headers(request.headers);
  const connectingIp = trustedConnectingIp(request);
  headers.delete("host");
  headers.delete("cf-connecting-ip");
  headers.delete("cf-ipcountry");
  headers.delete("cf-ray");
  headers.delete("forwarded");
  headers.delete("true-client-ip");
  headers.delete("x-forwarded-for");
  headers.delete("x-real-ip");
  headers.delete(CORE_ORIGIN_AUTH_HEADER);
  headers.delete(CORE_CLIENT_IP_HEADER);
  headers.delete(API_LANE_HEADER);
  headers.delete(EDGE_CACHE_HEADER);
  headers.delete(EDGE_FALLBACK_HEADER);
  if (route === "public-read" || route === "large-asset" || ogQuery) {
    removePublicReadCredentials(headers);
  } else if (connectingIp) {
    headers.set("x-forwarded-for", connectingIp);
    // 출처 비밀과 함께 보낼 때만 싣는다. Core API 는 같은 요청이 비밀을 증명할 때만 이 헤더를 신뢰한다.
    if (coreOriginSecret) headers.set(CORE_CLIENT_IP_HEADER, connectingIp);
  }
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", "https");
  headers.set("x-toonstudio-edge", "cloudflare-static-gateway-v2");
  headers.set("x-toonstudio-edge-route", route);
  headers.set("x-toonstudio-edge-attempt", String(attempt));
  if (!ogQuery && route !== "large-asset") {
    headers.set(API_LANE_HEADER, classifyApiLane(request, incoming).lane);
  }
  if (coreOriginSecret) {
    headers.set(CORE_ORIGIN_AUTH_HEADER, coreOriginSecret);
  }

  const timeoutMs = incoming.pathname === "/api/cover"
    ? EDGE_COVER_TIMEOUT_MS
    : (route === "public-read" || ogQuery !== null ? publicReadTimeoutMs : undefined);
  const upstreamRequest = new Request(upstream, request);
  return new Request(upstreamRequest, {
    headers,
    redirect: "manual",
    signal: composeAbortSignal(request.signal, timeoutMs),
  });
}

export function createCoreApiRequest(request: Request, origin: URL): Request {
  return createUpstreamApiRequest(request, origin, "core", 0);
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of COMMON_SECURITY_HEADER_ENTRIES) {
    if (!headers.has(name)) headers.set(name, value);
  }
  const init: ResponseInit & { encodeBody?: "manual" } = {
    status: response.status,
    statusText: response.statusText,
    headers,
    // Pre-encoded payloads (.wasm.br) must preserve encodeBody: "manual" across wrappers so
    // Cloudflare Workers does not Brotli-compress an already-compressed stream on egress.
    ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
  };
  return new Response(response.body, init);
}

function retryableRead(request: Request, route: DynamicRoute): boolean {
  return route === "public-read"
    && RETRYABLE_READ_METHODS.has(request.method.toUpperCase())
    && !isWebSocketUpgrade(request);
}

const R2_DECORATORS = { withSecurityHeaders, jsonError } as const;

export function createCloudflareStaticGateway(
  runtime: GatewayRuntime = DEFAULT_RUNTIME,
) {
  const neisCreatorResources = createNeisCreatorResourceEdge(runtime);
  const edgeAiFreeAssist = createEdgeAiFreeAssistHandler({
    fetch: runtime.fetch,
    now: runtime.now,
  });
  const circuitBreaker = createPublicReadCircuitBreaker({ now: runtime.now });
  const reportError = createEdgeErrorDiagnostics();
  const edgeCacheStore = resolveEdgeCacheStore(runtime.cache);
  const ogInFlight = new Map<string, Promise<OgCrawlerSnapshot>>();
  const fetchWithCrawlerShield = createOgCrawlerShield({
    edgeCacheStore,
    ogInFlight,
    withSecurityHeaders,
  });
  const apiCacheCoalescer = createEdgeApiCacheCoalescer({
    cache: runtime.cache,
    now: runtime.now,
  });
  const missingMediaVariantCache = createMissingMediaVariantCache(runtime.now);
  async function fetchRequest(
    request: Request,
    requestUrl: URL,
    ogCrawlerPath: boolean,
    env: CloudflareStaticEnv,
    ctx?: EdgeExecutionContext,
  ): Promise<Response> {
    if (isEdgeLivenessRequest(request, requestUrl)) {
      return edgeLivenessResponse(request);
    }
    if (isPrivateModelLibraryPath(requestUrl.pathname)) {
      const rejection = jsonError(404, "MODEL_NOT_FOUND");
      return request.method === "HEAD" ? new Response(null, rejection) : rejection;
    }
    if (isCloudflareBundleV2ReleaseIndexNamespacePath(requestUrl.pathname)
      && !cloudflareLargeAssetDescriptor(requestUrl.pathname)) {
      const rejection = jsonError(404, "BUNDLE_RELEASE_INDEX_NOT_FOUND");
      return request.method === "HEAD" ? new Response(null, rejection) : rejection;
    }
    if (isCloudflareWasmCasNamespacePath(requestUrl.pathname)
      && !cloudflareLargeAssetDescriptor(requestUrl.pathname)) {
      const rejection = jsonError(404, "WASM_CAS_NOT_FOUND");
      return request.method === "HEAD" ? new Response(null, rejection) : rejection;
    }
    if (isTurboRemoteCachePath(requestUrl.pathname)) {
      return withSecurityHeaders(await serveTurboRemoteCache(request, requestUrl, env));
    }
    if (!isDynamicPath(requestUrl.pathname, ogCrawlerPath)) {
      if (isNegotiableAssetImageRequest(request, requestUrl)) {
        return withAssetLaneHeader(
          withSecurityHeaders(await serveNegotiatedStaticImage(
            request,
            (_candidate, variantRequest) => env.ASSETS.fetch(variantRequest),
          )),
          "static-assets",
        );
      }
      return serveStaticNavigation(request, requestUrl, env.ASSETS);
    }
    if (ogCrawlerPath && !mapDynamicPath(requestUrl)) {
      return jsonError(404, "PUBLIC_PAGE_NOT_FOUND", { "x-robots-tag": "noindex,nofollow,noarchive" });
    }
    // Human navigation stays on Static Assets. Only recognized crawler traffic wakes the
    // Core API for per-route Open Graph metadata.
    if (ogCrawlerPath && !isCrawlerRequest(request)) {
      return serveStaticNavigation(request, requestUrl, env.ASSETS);
    }

    const policyResponse = handleEdgePolicyOrAnalyticsPrefetch(request, requestUrl, R2_DECORATORS);
    if (policyResponse) return policyResponse;

    const neisResponse = await neisCreatorResources.search(request, env, requestUrl);
    if (neisResponse) return withSecurityHeaders(neisResponse);

    if (isEdgeAiDirectPath(requestUrl.pathname)) {
      return withSecurityHeaders(await edgeAiFreeAssist.handle(request, requestUrl, env, {
        clientIp: trustedConnectingIp(request) ?? "anonymous",
      }));
    }

    const route = classifyDynamicRoute(request, requestUrl);
    if (route === "large-asset") {
      const assetResponse = await handleLargeAssetGatewayRequest({
        request,
        requestUrl,
        env,
        fetcher: runtime.fetch,
        reportError,
        decorators: R2_DECORATORS,
        edgeCache: edgeCacheStore,
        ctx,
        missingMediaVariantCache,
      });
      if (assetResponse) return assetResponse;
    }

    const configuredCoreSecret = env.CORE_ORIGIN_SECRET;
    const coreOriginSecret = validatedCoreOriginSecret(configuredCoreSecret);
    if (configuredCoreSecret !== undefined && coreOriginSecret === null) {
      return jsonError(503, "CORE_API_UNAVAILABLE");
    }
    const coreOrigin = validatedOrigin(env.CORE_API_ORIGIN?.trim());
    const resolution = resolveOrigins(route, env, coreOrigin);
    const selfReferential = resolution.origins.some(
      (origin) => origin.origin === requestUrl.origin,
    );
    const origins = resolution.origins.filter(
      (origin) => origin.origin !== requestUrl.origin,
    );
    if (
      resolution.invalidConfiguration
      || selfReferential
      || origins.length === 0
    ) {
      return jsonError(
        503,
        route === "large-asset"
          ? "LARGE_ASSET_UNAVAILABLE"
          : "CORE_API_UNAVAILABLE",
      );
    }

    const cbConfig = resolveCircuitBreakerConfig(env);
    const publicReadTimeoutMs = resolvePublicReadTimeoutMs(env.PUBLIC_READ_UPSTREAM_TIMEOUT_MS);
    let prefetchedCircuitSnapshot: Response | null = null;

    async function proxyToOrderedOrigins(targetRequest: Request): Promise<Response> {
      const targetUrl = targetRequest.url === request.url ? requestUrl : new URL(targetRequest.url);
      if (
        route === "public-read"
        && retryableRead(targetRequest, route)
        && circuitBreaker.areAllOriginsOpen(origins)
        && !hasAuthOrSessionHeaders(targetRequest)
      ) {
        const verifiedSnapshot = await tryServeStaticPublicReadFallback(
          targetRequest,
          targetUrl,
          env.ASSETS,
        );
        if (verifiedSnapshot) {
          if (prefetchedCircuitSnapshot) await cancelRetryResponse(prefetchedCircuitSnapshot);
          prefetchedCircuitSnapshot = verifiedSnapshot;
          return new Response(null, {
            status: 503,
            headers: { "x-toonstudio-edge-circuit": "open" },
          });
        }
      }
      const coverPolicyOff = env.COVER_IMAGE_POLICY?.trim().toLowerCase() === "off";
      const coverFallbackEligible = !coverPolicyOff && isEdgeCoverRequest(targetRequest, targetUrl);
      const orderedOrigins = retryableRead(targetRequest, route)
        ? circuitBreaker.orderOriginsByHealth(orderedReadOrigins(targetRequest, origins, targetUrl))
        : origins.slice(0, 1);
      let attempted = 0;
      for (const [index, origin] of orderedOrigins.entries()) {
        attempted += 1;
        let operation: "upstream_fetch" | "upstream_response" = "upstream_fetch";
        try {
          const response = await runtime.fetch(
            createUpstreamApiRequest(
              targetRequest,
              origin,
              route,
              index,
              coreOrigin?.origin === origin.origin
                ? coreOriginSecret ?? undefined
                : undefined,
              publicReadTimeoutMs,
              targetUrl,
            ),
          );
          operation = "upstream_response";
          if (isWebSocketUpgrade(targetRequest) || response.status === 101) return response;
          const isRetryableStatus = RETRYABLE_UPSTREAM_STATUSES.has(response.status);
          if (route === "public-read") {
            if (isRetryableStatus) circuitBreaker.recordFailure(origin.origin, cbConfig);
            else circuitBreaker.recordSuccess(origin.origin);
          }
          const shouldRetry = retryableRead(targetRequest, route)
            && isRetryableStatus
            && index + 1 < orderedOrigins.length;
          if (shouldRetry) {
            await cancelRetryResponse(response);
            continue;
          }
          if (
            coverFallbackEligible
            && isRetryableStatus
            && !targetRequest.signal?.aborted
            && response.headers.get("x-toonstudio-cover-policy")?.trim().toLowerCase() !== "off"
          ) {
            await cancelRetryResponse(response);
            const fallbackResponse = await fetchEdgeCoverFallback(targetRequest, runtime.fetch, targetUrl);
            return withSecurityHeaders(fallbackResponse);
          }
          const patchedResponse = await neisCreatorResources.patchProviderAvailability(
            targetRequest,
            response,
            env,
            targetUrl,
          );
          return withSecurityHeaders(patchedResponse);
        } catch (cause) {
          if (route === "public-read" && !targetRequest.signal?.aborted) {
            circuitBreaker.recordFailure(origin.origin, cbConfig);
          }
          const retrying = retryableRead(targetRequest, route) && index + 1 < orderedOrigins.length;
          reportError(env, targetRequest, { route, operation, attempt: attempted, retrying }, cause);
          if (retrying) {
            continue;
          }
        }
      }
      if (coverFallbackEligible && !targetRequest.signal?.aborted) {
        const fallbackResponse = await fetchEdgeCoverFallback(targetRequest, runtime.fetch, targetUrl);
        return withSecurityHeaders(fallbackResponse);
      }
      throw new UpstreamExhaustedError(attempted);
    }

    const useEdgeApiShield = !isWebSocketUpgrade(request) && !ogCrawlerPath && route !== "large-asset";
    const creativeFallbackClone = isStatelessCreativeAssistOutageFallbackEligible(
      request,
      requestUrl.pathname,
      env,
    )
      ? request.clone()
      : null;

    try {
      const response = await runWithStaticPublicReadFallback({
        request,
        requestUrl,
        isPublicRead: route === "public-read",
        assets: env.ASSETS,
        retryableStatuses: RETRYABLE_UPSTREAM_STATUSES,
        execute: () => (useEdgeApiShield
          ? apiCacheCoalescer.handle(request, proxyToOrderedOrigins, ctx, requestUrl)
          : fetchWithCrawlerShield(request, requestUrl, ogCrawlerPath, ctx, proxyToOrderedOrigins)),
        withSecurityHeaders,
        takePrefetchedSnapshot: (circuitHeader) => {
          const snapshot = prefetchedCircuitSnapshot;
          prefetchedCircuitSnapshot = null;
          if (!snapshot) return null;
          if (circuitHeader && !snapshot.headers.has("x-toonstudio-edge-circuit")) {
            snapshot.headers.set("x-toonstudio-edge-circuit", circuitHeader);
          }
          return snapshot;
        },
      });
      if (
        creativeFallbackClone
        && RETRYABLE_UPSTREAM_STATUSES.has(response.status)
        && !request.signal?.aborted
      ) {
        await cancelRetryResponse(response);
        return withSecurityHeaders(await edgeAiFreeAssist.handle(creativeFallbackClone, requestUrl, env, {
          clientIp: trustedConnectingIp(request) ?? "anonymous",
          fallbackReason: `upstream_status_${response.status}`,
        }));
      }
      return response;
    } catch (cause) {
      if (creativeFallbackClone && !request.signal?.aborted) {
        return withSecurityHeaders(await edgeAiFreeAssist.handle(creativeFallbackClone, requestUrl, env, {
          clientIp: trustedConnectingIp(request) ?? "anonymous",
          fallbackReason: "upstream_unavailable",
        }));
      }
      const code = cause instanceof UpstreamExhaustedError && cause.attempted === 0
        ? "CORE_API_UNAVAILABLE"
        : "CORE_API_UPSTREAM_FAILED";
      return jsonError(502, code);
    } finally {
      if (prefetchedCircuitSnapshot) {
        const leftover = prefetchedCircuitSnapshot;
        prefetchedCircuitSnapshot = null;
        await cancelRetryResponse(leftover);
      }
    }
  }
  return async (request: Request, env: CloudflareStaticEnv, ctx?: EdgeExecutionContext): Promise<Response> => {
    const requestUrl = new URL(request.url);
    const ogPath = isOgPagePath(requestUrl.pathname);
    const response = await fetchRequest(request, requestUrl, ogPath, env, ctx);
    return ogPath ? withCrawlerVary(response) : response;
  };
}

const fetchRequest = createCloudflareStaticGateway();

export default {
  fetch: fetchRequest,
};
