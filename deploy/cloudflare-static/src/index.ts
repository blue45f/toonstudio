import {
  getStaticPolicyDocument,
  isPolicySlug,
} from "../../../packages/core/src/legal-policy";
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
  type EdgeCacheStore,
  type EdgeExecutionContext,
} from "../edge-cache-coalescer.mjs";
import {
  IMAGE_FORMATS,
  negotiateImageFormat,
  serveNegotiatedStaticImage,
  type NegotiatedAssetCandidate,
} from "../edge-image-negotiator.mjs";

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
  type EdgeErrorReporter,
} from "./edge-error-diagnostics";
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
  staticMediaFallback,
  type AssetsBinding,
  type CloudflareLargeAssetDescriptor,
  type R2BucketBinding,
} from "./large-static-assets";
import { createNeisCreatorResourceEdge } from "./neis-creator-resource-edge";
import { createOgCrawlerShield } from "./og-crawler-cache";
import { isCrawlerRequest, withCrawlerVary } from "./og-crawler-response";
import { isOgPagePath, mapDynamicPath } from "./og-share-routes";
import {
  createPublicReadCircuitBreaker,
  orderedReadOrigins,
  resolveCircuitBreakerConfig,
  resolvePublicReadTimeoutMs,
  UpstreamExhaustedError,
} from "./public-read-circuit-breaker";
import {
  readR2ObjectResponse,
  serveR2LargeAsset,
} from "./r2-edge-cache";
import { serveStaticNavigation } from "./static-navigation";

export type { AssetsBinding, R2BucketBinding, R2ObjectBinding, R2ObjectBodyBinding } from "./large-static-assets";

export interface CloudflareStaticEnv extends EdgeErrorDiagnosticsEnv, EdgeAiEnv {
  readonly ASSETS: AssetsBinding;
  readonly LARGE_ASSETS?: R2BucketBinding;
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
  "Content-Security-Policy": "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self' https://sharer.kakao.com https://*.tosspayments.com; script-src 'self' 'sha256-kkze54nwx8aU+CDWMFLW/eV19THEZ3TOHmx9yfUkHhs=' 'sha256-GrX39s3Az4qEddGQLCYCCB+jrL9X7dvOAVgBXB8l6nM=' 'wasm-unsafe-eval' https://accounts.google.com https://t1.kakaocdn.net https://static.cloudflareinsights.com https://js.tosspayments.com; style-src 'self' 'unsafe-inline' https://accounts.google.com https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' blob: https://api.artic.edu https://api.open-meteo.com https://openaccess-api.clevelandart.org https://commons.wikimedia.org https://ko.wikipedia.org https://accounts.google.com https://www.googleapis.com https://graph.microsoft.com https://openidconnect.googleapis.com https://api.dropboxapi.com https://content.dropboxapi.com https://1drv.com https://*.1drv.com https://storage.live.com https://*.storage.live.com https://onedrive.live.com https://*.onedrive.live.com https://sharepoint.com https://*.sharepoint.com https://sharepoint-df.com https://*.sharepoint-df.com https://queue.fal.run https://fal.media https://*.fal.media https://storage.googleapis.com https://api.unsplash.com https://images.unsplash.com https://api.openai.com https://api.anthropic.com https://api.groq.com/openai/v1/audio/transcriptions https://generativelanguage.googleapis.com https://openrouter.ai https://eu.openrouter.ai https://us.openrouter.ai https://api.z.ai https://api.deepseek.com https://ybsgfhofuvkhywbpytnl.supabase.co https://cdn.jsdelivr.net https://kapi.kakao.com https://cloudflareinsights.com https://toonspectrum-realtime.toonspectrum-realtime.workers.dev wss://toonspectrum-realtime.toonspectrum-realtime.workers.dev https://realtime.toonstudio.cloud wss://realtime.toonstudio.cloud https://*.tosspayments.com; frame-src 'self' https://accounts.google.com https://www.youtube-nocookie.com https://player.vimeo.com https://*.tosspayments.com; worker-src 'self' blob:; manifest-src 'self'; upgrade-insecure-requests; block-all-mixed-content",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), cross-origin-isolated=(self)",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
} as const);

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

function edgePolicyResponse(request: Request, requestUrl: URL): Response | null {
  const prefix = "/api/legal/policies/";
  if (!requestUrl.pathname.startsWith(prefix)) return null;
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return withSecurityHeaders(new Response(null, {
      status: 405,
      headers: { allow: "GET, HEAD" },
    }));
  }
  const slug = requestUrl.pathname.slice(prefix.length);
  if (!isPolicySlug(slug) || slug.includes("/")) {
    return jsonError(404, "policy_not_found");
  }
  const body = JSON.stringify(getStaticPolicyDocument(slug));
  return withSecurityHeaders(new Response(method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=86400",
      "x-toonstudio-policy-source": "first-party-release",
    },
  }));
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

function isDynamicPath(pathname: string): boolean {
  return isCloudflareOversizedAssetPath(pathname)
    || pathname === "/api"
    || pathname.startsWith("/api/")
    || pathname === "/socket.io"
    || pathname.startsWith("/socket.io/")
    || isOgPagePath(pathname);
}

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get("upgrade")?.toLowerCase() === "websocket";
}

function pathWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function classifyDynamicRoute(request: Request, requestUrl: URL): DynamicRoute {
  if (isCloudflareOversizedAssetPath(requestUrl.pathname)) {
    return "large-asset";
  }
  if (
    requestUrl.pathname === "/socket.io"
    || requestUrl.pathname.startsWith("/socket.io/")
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
    pathWithin(requestUrl.pathname, "/api/fortune")
    || pathWithin(requestUrl.pathname, "/api/play")
  ) {
    return "playground";
  }
  if (
    RETRYABLE_READ_METHODS.has(request.method.toUpperCase())
    && !hasAuthOrSessionHeaders(request)
    && isPublicReadPath(requestUrl.pathname)
  ) {
    return "public-read";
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
  for (const name of [...headers.keys()]) {
    if (
      name.startsWith("x-user-")
      || name.startsWith("x-admin-")
      || name.startsWith("x-csrf-")
      || name.startsWith("x-session-")
    ) {
      headers.delete(name);
    }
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
): Request {
  const incoming = new URL(request.url);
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
    headers.set(API_LANE_HEADER, classifyApiLane(request).lane);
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
  for (const [name, value] of Object.entries(COMMON_SECURITY_HEADERS)) {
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

const NEGOTIABLE_IMAGE_PATH_PATTERN = /\.(?:png|jpe?g|webp|avif)$/iu;

function isNegotiableImageRequest(request: Request, url: URL): boolean {
  const method = request.method.toUpperCase();
  return (method === "GET" || method === "HEAD") && NEGOTIABLE_IMAGE_PATH_PATTERN.test(url.pathname);
}

const R2_DECORATORS = { withSecurityHeaders, jsonError } as const;

async function serveNegotiatedR2MediaImage(
  request: Request,
  descriptor: CloudflareLargeAssetDescriptor,
  env: CloudflareStaticEnv,
  reportError: EdgeErrorReporter,
  edgeCache: EdgeCacheStore | null = null,
  ctx?: EdgeExecutionContext,
): Promise<Response> {
  const preferredFormat = negotiateImageFormat(request.headers.get("accept"));
  if (env.LARGE_ASSETS) {
    let r2Hit = false;
    const r2Response = await serveNegotiatedStaticImage(
      request,
      async (candidate: NegotiatedAssetCandidate, variantRequest: Request) => {
        if (!candidate.isOriginal && preferredFormat === IMAGE_FORMATS.ORIGINAL && candidate.bucket === null) {
          return null;
        }
        const variantDescriptor = candidate.contentType
          ? { ...descriptor, contentType: candidate.contentType }
          : descriptor;
        const response = await readR2ObjectResponse(
          variantRequest,
          candidate.key,
          variantDescriptor,
          env,
          reportError,
          R2_DECORATORS,
          edgeCache,
          ctx,
        );
        if (response) r2Hit = true;
        return response;
      },
    );
    if (r2Hit) return r2Response;
  }
  return withSecurityHeaders(await serveNegotiatedStaticImage(
    request,
    (_candidate, variantRequest) => env.ASSETS.fetch(variantRequest),
  ));
}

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
  const ogInFlight = new Map<string, Promise<Response>>();
  const fetchWithCrawlerShield = createOgCrawlerShield({
    edgeCacheStore,
    ogInFlight,
    withSecurityHeaders,
  });
  const apiCacheCoalescer = createEdgeApiCacheCoalescer({
    cache: runtime.cache,
    now: runtime.now,
  });
  async function fetchRequest(
    request: Request,
    requestUrl: URL,
    env: CloudflareStaticEnv,
    ctx?: EdgeExecutionContext,
  ): Promise<Response> {
    if (isEdgeLivenessRequest(request, requestUrl)) {
      return edgeLivenessResponse(request);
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
    if (!isDynamicPath(requestUrl.pathname)) {
      if (isNegotiableImageRequest(request, requestUrl)) {
        return withSecurityHeaders(await serveNegotiatedStaticImage(
          request,
          (_candidate, variantRequest) => env.ASSETS.fetch(variantRequest),
        ));
      }
      return serveStaticNavigation(request, requestUrl, env.ASSETS);
    }
    if (isOgPagePath(requestUrl.pathname) && !mapDynamicPath(requestUrl)) {
      return jsonError(404, "PUBLIC_PAGE_NOT_FOUND", { "x-robots-tag": "noindex,nofollow,noarchive" });
    }
    // Human navigation stays on Static Assets. Only recognized crawler traffic wakes the
    // Core API for per-route Open Graph metadata.
    if (isOgPagePath(requestUrl.pathname) && !isCrawlerRequest(request)) {
      return serveStaticNavigation(request, requestUrl, env.ASSETS);
    }

    const policyResponse = edgePolicyResponse(request, requestUrl);
    if (policyResponse) return policyResponse;

    const neisResponse = await neisCreatorResources.search(request, env);
    if (neisResponse) return withSecurityHeaders(neisResponse);

    if (isEdgeAiDirectPath(requestUrl.pathname)) {
      return withSecurityHeaders(await edgeAiFreeAssist.handle(request, requestUrl, env, {
        clientIp: trustedConnectingIp(request) ?? "anonymous",
      }));
    }

    const route = classifyDynamicRoute(request, requestUrl);
    if (route === "large-asset") {
      // 대형 에셋은 R2 원본 그대로만 서빙한다. 압축 sidecar를 Worker가
      // content-encoding과 함께 돌려주면 엣지가 한 겹 더 압축해 단일 라벨
      // 이중 압축이 되었고(2026-10-13 운영 실측: 전 경로 이중 brotli),
      // 어떤 클라이언트도 해제하지 못해 엔진·모델 로딩이 깨졌다.
      // R2 원본 + 엣지 네이티브 압축 조합은 클라이언트별로 정확히 동작한다.
      const largeAsset = cloudflareLargeAssetDescriptor(requestUrl.pathname);
      if (largeAsset?.staticFallback && isNegotiableImageRequest(request, requestUrl)) {
        return serveNegotiatedR2MediaImage(request, largeAsset, env, reportError, edgeCacheStore, ctx);
      }
      const r2Response = await serveR2LargeAsset(request, env, reportError, R2_DECORATORS, edgeCacheStore, ctx);
      if (r2Response) return r2Response;
      // R2 미디어 이관 경로는 R2에 아직 없으면 Static Assets로 돌린다(단계 이관·롤백 안전망).
      if (largeAsset?.staticFallback) return withSecurityHeaders(await staticMediaFallback(request, env.ASSETS));
      // 동일 출처 전용(bundle-v2) 바이트는 R2에만 있다. 폴백 원본의 응답 헤더(CORS 등)가 가드 계약을 깨지 못하게 닫는다.
      if (largeAsset?.sameOriginOnly) {
        const unavailable = jsonError(503, "LARGE_ASSET_UNAVAILABLE", { vary: "Sec-Fetch-Site" });
        return request.method === "HEAD" ? new Response(null, unavailable) : unavailable;
      }
      if (largeAsset?.r2Only) {
        const missing = jsonError(404, "WASM_CAS_NOT_FOUND");
        return request.method === "HEAD" ? new Response(null, missing) : missing;
      }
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

    async function proxyToOrderedOrigins(targetRequest: Request): Promise<Response> {
      const targetUrl = new URL(targetRequest.url);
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
          await cancelRetryResponse(verifiedSnapshot);
          return new Response(null, {
            status: 503,
            headers: { "x-toonstudio-edge-circuit": "open" },
          });
        }
      }
      const coverPolicyOff = env.COVER_IMAGE_POLICY?.trim().toLowerCase() === "off";
      const coverFallbackEligible = !coverPolicyOff && isEdgeCoverRequest(targetRequest, targetUrl);
      const orderedOrigins = retryableRead(targetRequest, route)
        ? circuitBreaker.orderOriginsByHealth(orderedReadOrigins(targetRequest, origins))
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
            const fallbackResponse = await fetchEdgeCoverFallback(targetRequest, runtime.fetch);
            return withSecurityHeaders(fallbackResponse);
          }
          const patchedResponse = await neisCreatorResources.patchProviderAvailability(
            targetRequest,
            response,
            env,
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
        const fallbackResponse = await fetchEdgeCoverFallback(targetRequest, runtime.fetch);
        return withSecurityHeaders(fallbackResponse);
      }
      throw new UpstreamExhaustedError(attempted);
    }

    const ogCrawlerPath = isOgPagePath(requestUrl.pathname);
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
          ? apiCacheCoalescer.handle(request, proxyToOrderedOrigins, ctx)
          : fetchWithCrawlerShield(request, requestUrl, ogCrawlerPath, ctx, proxyToOrderedOrigins)),
        withSecurityHeaders,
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
    }
  }
  return async (request: Request, env: CloudflareStaticEnv, ctx?: EdgeExecutionContext): Promise<Response> => {
    const requestUrl = new URL(request.url);
    const response = await fetchRequest(request, requestUrl, env, ctx);
    return isOgPagePath(requestUrl.pathname) ? withCrawlerVary(response) : response;
  };
}

const fetchRequest = createCloudflareStaticGateway();

export default {
  fetch: fetchRequest,
};
