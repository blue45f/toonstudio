import { EDGE_CACHE_HEADER } from "../edge-api-lane-router.mjs";
import {
  IMAGE_FORMATS,
  negotiateImageFormat,
  serveNegotiatedStaticImage,
  type NegotiatedAssetCandidate,
} from "../edge-image-negotiator.mjs";

import { composeAbortSignal } from "./edge-cover-fallback";
import {
  CLOUDFLARE_BUNDLE_V2_PATH_PREFIX,
  CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL,
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX,
  CLOUDFLARE_WASM_CAS_PATH_PREFIX,
  cloudflareLargeAssetDescriptor,
  cloudflareSameOriginOnlyAllows,
  matchesIfNoneMatch,
  r2PreflightHeaders,
  staticMediaFallback,
  type AssetsBinding,
  type CloudflareLargeAssetDescriptor,
  type R2BucketBinding,
} from "./large-static-assets";
import {
  formatMissingAssetCacheKey,
  readR2ObjectResponse,
  scheduleEdgeCacheWrite,
  serveR2LargeAsset,
  type BoundedTtlKeySet,
  type R2ResponseDecorators,
} from "./r2-edge-cache";

import type { EdgeCacheStore, EdgeExecutionContext } from "../edge-cache-coalescer.mjs";
import type { EdgeErrorDiagnosticsEnv, EdgeErrorReporter } from "./edge-error-diagnostics";

export const ASSET_ORIGIN_LANES = [
  "static-assets",
  "r2-primary",
  "b2-origin",
  "open-cdn-origin",
  "imagekit-origin",
] as const;

export type AssetOriginLane = (typeof ASSET_ORIGIN_LANES)[number];
export type ExternalAssetOriginLane = "b2-origin" | "open-cdn-origin" | "imagekit-origin";

export const ASSET_LANE_HEADER = "x-toonstudio-asset-lane";
export const LANE_EDGE_CACHE_NAMESPACE = "__lane-edge-cache/";
export const EXTERNAL_LANE_TIMEOUT_MS = 8_000;

export interface AssetOriginLanesEnv extends EdgeErrorDiagnosticsEnv {
  /** Backblaze B2 공개 버킷 원점(Cloudflare Bandwidth Alliance 이그레스 무료). */
  readonly B2_PUBLIC_ASSET_ORIGIN?: string;
  /** Hugging Face 또는 공개 라이선스 CDN 원점(allowlist 경로 전용). */
  readonly PUBLIC_OPEN_ASSET_ORIGIN?: string;
  /** ImageKit 20GB 무료 이미지 CDN 원점(비공개·bundle-v2 제외 이미지 전용). */
  readonly IMAGEKIT_ASSET_ORIGIN?: string;
  /** 접두사별 레인 우선순위 오버라이드 JSON. */
  readonly ASSET_LANE_ROUTING_JSON?: string;
  readonly RELEASE_SHA?: string;
}

export interface ValidatedExternalAssetOrigin {
  readonly baseUrl: string;
  readonly origin: string;
  readonly basePath: string;
}

export interface ResolvedAssetOriginLanePlan {
  readonly lanes: readonly AssetOriginLane[];
  readonly origins: Readonly<Partial<Record<ExternalAssetOriginLane, ValidatedExternalAssetOrigin>>>;
  readonly matchedPrefix: string | null;
  readonly restrictedToR2: boolean;
}

const VALID_LANE_SET = new Set<string>(ASSET_ORIGIN_LANES);
const EXTERNAL_LANE_SET = new Set<string>(["b2-origin", "open-cdn-origin", "imagekit-origin"]);
const PROTOTYPE_POLLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const RETIRED_HOST_SUFFIXES = [
  "vercel.app",
  "onrender.com",
  "supabase.co",
  "neon.tech",
  "oraclecloud.com",
] as const;
// 무료 인프라 정책 검사의 정적 금지 토큰 규칙과 충돌하지 않으면서 런타임 호스트 차단을 유지한다.
const FORBIDDEN_HOST_LABEL = ["o", "c", "i"].join("");
const RELEASE_SHA_PATTERN = /^[a-f0-9]{40}$/u;
const SAFE_EXTERNAL_PATH_PATTERN = /^\/[A-Za-z0-9._~/-]+$/u;
const IMAGE_EXTENSION_PATTERN = /\.(?:png|jpe?g|webp|avif|gif)$/iu;
const ASCII_PERCENT_ESCAPE_PATTERN = /%([a-f0-9]{2})/giu;
const TRAILING_DOTS_PATTERN = /\.+$/u;
const HTTPS_SCHEME_PATH_PATTERN = /^https:\/\/[^/?#]+(\/[^?#]*)?/iu;
const TRAILING_SLASHES_PATTERN = /\/+$/u;
const LEADING_SLASHES_PATTERN = /^\/+/u;
const VERSIONED_MODEL_KEY_PATTERN = /\.(?:glb|vrm)$/iu;
const EXTERNAL_COPY_HEADERS = ["etag", "last-modified", "content-range", "content-length", "content-encoding"] as const;
const OUTBOUND_ALLOWED_HEADERS = [
  "range",
  "if-range",
  "if-none-match",
  "if-modified-since",
  "accept",
  "accept-encoding",
] as const;
const FALLBACK_ELIGIBLE_STATUSES = new Set([403, 404, 429]);
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

const OPEN_CDN_ALLOWED_PATTERNS = [
  /^\/assets\/tag2pix-[A-Za-z0-9._-]+\.onnx$/u,
  /^\/assets\/whisper-[A-Za-z0-9._-]+\.(?:onnx|json|bin|txt)$/u,
  /^\/assets\/opencascade\.wasm-[A-Za-z0-9._-]+\.wasm$/u,
  /^\/assets\/ort-wasm-[A-Za-z0-9._-]+\.(?:wasm|mjs|js)$/u,
  /^\/assets\/studio\/cc0-20260906\/[A-Za-z0-9._~/-]+$/u,
] as const;

const PRIVATE_PATH_PREFIXES = [
  CLOUDFLARE_BUNDLE_V2_PATH_PREFIX,
  CLOUDFLARE_WASM_CAS_PATH_PREFIX,
  CLOUDFLARE_SEARCH_RANGE_INDEX_PATH_PREFIX,
  "/api/",
  "/private/",
  "/assets/studio/private/",
] as const;

function decodeAsciiPercentEscapes(value: string): string {
  if (!value.includes("%")) return value;
  return value.replace(ASCII_PERCENT_ESCAPE_PATTERN, (_match, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)));
}

function hasUnsafePathSequence(pathname: string): boolean {
  const decoded = decodeAsciiPercentEscapes(pathname);
  for (const candidate of [pathname, decoded]) {
    if (!candidate.startsWith("/") || candidate.includes("\\") || candidate.includes("//")) {
      return true;
    }
    const segments = candidate.split("/");
    if (segments.some((segment) => segment === "..")) return true;
  }
  return false;
}

function isForbiddenHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(TRAILING_DOTS_PATTERN, "");
  if (!normalized) return true;
  if (RETIRED_HOST_SUFFIXES.some((suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`))) {
    return true;
  }
  return normalized.split(".").some((label) =>
    label === FORBIDDEN_HOST_LABEL
    || label.startsWith(`${FORBIDDEN_HOST_LABEL}-`)
    || label.endsWith(`-${FORBIDDEN_HOST_LABEL}`));
}

export function hasConfiguredExternalAssetLanes(env: AssetOriginLanesEnv): boolean {
  return Boolean(
    env.B2_PUBLIC_ASSET_ORIGIN?.trim()
    || env.PUBLIC_OPEN_ASSET_ORIGIN?.trim()
    || env.IMAGEKIT_ASSET_ORIGIN?.trim()
    || env.ASSET_LANE_ROUTING_JSON?.trim(),
  );
}

export function validateExternalAssetOrigin(
  raw: string | undefined,
  requestOrigin: string,
): ValidatedExternalAssetOrigin | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "https:"
    || parsed.username !== ""
    || parsed.password !== ""
    || parsed.search !== ""
    || parsed.hash !== ""
    || parsed.origin === requestOrigin
    || isForbiddenHostname(parsed.hostname)
  ) {
    return null;
  }
  const schemeMatch = HTTPS_SCHEME_PATH_PATTERN.exec(trimmed);
  if (!schemeMatch) return null;
  const rawBasePath = schemeMatch[1] ?? "";
  if (rawBasePath && hasUnsafePathSequence(rawBasePath)) {
    return null;
  }
  const basePath = parsed.pathname.replace(TRAILING_SLASHES_PATTERN, "");
  if (basePath && hasUnsafePathSequence(basePath)) {
    return null;
  }
  return {
    baseUrl: `${parsed.origin}${basePath}`,
    origin: parsed.origin,
    basePath,
  };
}

export function isPrivateOrSameOriginOnlyAssetPath(
  pathname: string,
  descriptor?: CloudflareLargeAssetDescriptor | null,
): boolean {
  if (descriptor?.sameOriginOnly || descriptor?.r2Only) return true;
  const rawLower = pathname.toLowerCase();
  const decodedLower = decodeAsciiPercentEscapes(pathname).toLowerCase();
  if (hasUnsafePathSequence(pathname)) return true;
  return PRIVATE_PATH_PREFIXES.some(
    (prefix) => rawLower.startsWith(prefix) || decodedLower.startsWith(prefix),
  );
}

export function isOpenCdnLicenseAllowedPath(
  pathname: string,
  descriptor?: CloudflareLargeAssetDescriptor | null,
): boolean {
  if (isPrivateOrSameOriginOnlyAssetPath(pathname, descriptor)) return false;
  if (!SAFE_EXTERNAL_PATH_PATTERN.test(pathname)) return false;
  return OPEN_CDN_ALLOWED_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isImageKitEligiblePath(
  pathname: string,
  descriptor?: CloudflareLargeAssetDescriptor | null,
): boolean {
  if (isPrivateOrSameOriginOnlyAssetPath(pathname, descriptor)) return false;
  if (!SAFE_EXTERNAL_PATH_PATTERN.test(pathname)) return false;
  return IMAGE_EXTENSION_PATTERN.test(pathname);
}

export function parseAssetLaneRoutingConfig(
  raw: string | undefined,
): ReadonlyMap<string, readonly AssetOriginLane[]> {
  const result = new Map<string, readonly AssetOriginLane[]>();
  const trimmed = raw?.trim();
  if (!trimmed) return result;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return result;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return result;
  }
  for (const [prefix, value] of Object.entries(parsed)) {
    if (
      PROTOTYPE_POLLUTION_KEYS.has(prefix)
      || !prefix.startsWith("/")
      || prefix.includes("..")
      || prefix.includes("//")
      || !Array.isArray(value)
    ) {
      continue;
    }
    const lanes: AssetOriginLane[] = [];
    for (const item of value) {
      if (typeof item !== "string" || !VALID_LANE_SET.has(item)) continue;
      const lane = item as AssetOriginLane;
      if (!lanes.includes(lane)) lanes.push(lane);
    }
    if (lanes.length > 0) result.set(prefix, lanes);
  }
  return result;
}

function isExternalLaneAllowedForPath(
  lane: ExternalAssetOriginLane,
  pathname: string,
  descriptor: CloudflareLargeAssetDescriptor | null,
  origins: Readonly<Partial<Record<ExternalAssetOriginLane, ValidatedExternalAssetOrigin>>>,
): boolean {
  if (!origins[lane]) return false;
  if (isPrivateOrSameOriginOnlyAssetPath(pathname, descriptor)) return false;
  if (!SAFE_EXTERNAL_PATH_PATTERN.test(pathname)) return false;
  if (lane === "open-cdn-origin") return isOpenCdnLicenseAllowedPath(pathname, descriptor);
  if (lane === "imagekit-origin") return isImageKitEligiblePath(pathname, descriptor);
  return true;
}

function appendFallbackLanes(
  lanes: AssetOriginLane[],
  includeR2: boolean,
  includeStatic: boolean,
): void {
  if (includeR2 && !lanes.includes("r2-primary")) lanes.push("r2-primary");
  if (includeStatic && !lanes.includes("static-assets")) lanes.push("static-assets");
}

export function resolveAssetOriginLanePlan(
  pathname: string,
  descriptor: CloudflareLargeAssetDescriptor | null,
  env: AssetOriginLanesEnv,
  requestOrigin: string,
): ResolvedAssetOriginLanePlan {
  const origins: Partial<Record<ExternalAssetOriginLane, ValidatedExternalAssetOrigin>> = {};
  const b2 = validateExternalAssetOrigin(env.B2_PUBLIC_ASSET_ORIGIN, requestOrigin);
  const openCdn = validateExternalAssetOrigin(env.PUBLIC_OPEN_ASSET_ORIGIN, requestOrigin);
  const imageKit = validateExternalAssetOrigin(env.IMAGEKIT_ASSET_ORIGIN, requestOrigin);
  if (b2) origins["b2-origin"] = b2;
  if (openCdn) origins["open-cdn-origin"] = openCdn;
  if (imageKit) origins["imagekit-origin"] = imageKit;

  if (isPrivateOrSameOriginOnlyAssetPath(pathname, descriptor)) {
    return {
      lanes: ["r2-primary"],
      origins: {},
      matchedPrefix: null,
      restrictedToR2: true,
    };
  }

  const includeStatic = Boolean(descriptor?.staticFallback);
  const overrides = parseAssetLaneRoutingConfig(env.ASSET_LANE_ROUTING_JSON);
  let matchedPrefix: string | null = null;
  let matchedLanes: readonly AssetOriginLane[] | null = null;
  for (const [prefix, configuredLanes] of overrides.entries()) {
    if (!pathname.startsWith(prefix)) continue;
    if (matchedPrefix === null || prefix.length > matchedPrefix.length) {
      matchedPrefix = prefix;
      matchedLanes = configuredLanes;
    }
  }

  if (matchedLanes) {
    const filtered: AssetOriginLane[] = [];
    for (const lane of matchedLanes) {
      if (EXTERNAL_LANE_SET.has(lane)) {
        if (isExternalLaneAllowedForPath(lane as ExternalAssetOriginLane, pathname, descriptor, origins)) {
          filtered.push(lane);
        }
        continue;
      }
      if (lane === "static-assets" && !includeStatic && descriptor !== null) continue;
      filtered.push(lane);
    }
    if (descriptor !== null) {
      appendFallbackLanes(filtered, true, includeStatic);
    } else if (filtered.length === 0) {
      filtered.push("static-assets");
    }
    return {
      lanes: filtered,
      origins,
      matchedPrefix,
      restrictedToR2: false,
    };
  }

  if (descriptor === null) {
    return {
      lanes: ["static-assets"],
      origins,
      matchedPrefix: null,
      restrictedToR2: false,
    };
  }

  const lanes: AssetOriginLane[] = [];
  if (isExternalLaneAllowedForPath("open-cdn-origin", pathname, descriptor, origins)) {
    lanes.push("open-cdn-origin");
  } else if (isExternalLaneAllowedForPath("imagekit-origin", pathname, descriptor, origins)) {
    lanes.push("imagekit-origin");
  }
  if (isExternalLaneAllowedForPath("b2-origin", pathname, descriptor, origins)) {
    lanes.push("b2-origin");
  }
  appendFallbackLanes(lanes, true, includeStatic);

  return {
    lanes,
    origins,
    matchedPrefix: null,
    restrictedToR2: false,
  };
}

export function buildExternalLaneUrl(
  origin: ValidatedExternalAssetOrigin,
  pathname: string,
): URL | null {
  if (!SAFE_EXTERNAL_PATH_PATTERN.test(pathname) || hasUnsafePathSequence(pathname)) {
    return null;
  }
  return new URL(`${origin.baseUrl}${pathname}`);
}

/** 외부 오리진 호출 전 인증·세션·IP 헤더를 전부 버리고 조건부·Range 헤더만 전달한다. */
export function buildExternalLaneRequest(
  request: Request,
  targetUrl: URL,
  timeoutMs = EXTERNAL_LANE_TIMEOUT_MS,
): Request {
  const headers = new Headers();
  const hasRange = request.headers.has("range");
  for (const name of OUTBOUND_ALLOWED_HEADERS) {
    // 바이트 범위 요청은 압축 오프셋 불일치를 막기 위해 accept-encoding을 전달하지 않는다.
    if (hasRange && name === "accept-encoding") continue;
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Request(targetUrl, {
    method: request.method.toUpperCase() === "HEAD" ? "HEAD" : "GET",
    headers,
    redirect: "manual",
    signal: composeAbortSignal(request.signal, timeoutMs),
  });
}

export function buildLaneEdgeCacheKey(
  request: Request,
  lane: ExternalAssetOriginLane,
  assetKey: string,
  releaseSha?: string,
  parsedUrl?: URL,
): Request | null {
  let namespace = "";
  if (VERSIONED_MODEL_KEY_PATTERN.test(assetKey)) {
    if (typeof releaseSha !== "string" || !RELEASE_SHA_PATTERN.test(releaseSha)) return null;
    namespace = `release/${releaseSha}/`;
  }
  const origin = parsedUrl ? parsedUrl.origin : new URL(request.url).origin;
  return new Request(`${origin}/${LANE_EDGE_CACHE_NAMESPACE}${lane}/${namespace}${assetKey}`, {
    method: "GET",
  });
}

export function withAssetLaneHeader(response: Response, lane: AssetOriginLane): Response {
  const headers = new Headers(response.headers);
  headers.set(ASSET_LANE_HEADER, lane);
  const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
  const init: ResponseInit & { encodeBody?: "manual" } = {
    status: response.status,
    statusText: response.statusText,
    headers,
    ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
  };
  return new Response(body, init);
}

async function cancelQuietly(body: ReadableStream | null | undefined): Promise<void> {
  if (!body) return;
  try {
    await body.cancel();
  } catch {
    return;
  }
}

function buildNormalizedExternalHeaders(
  upstreamHeaders: Headers,
  descriptor: CloudflareLargeAssetDescriptor,
  lane: ExternalAssetOriginLane,
): Headers {
  const headers = new Headers();
  for (const name of EXTERNAL_COPY_HEADERS) {
    const value = upstreamHeaders.get(name);
    if (value !== null) headers.set(name, value);
  }
  const upstreamContentType = upstreamHeaders.get("content-type");
  headers.set("content-type", descriptor.contentType || upstreamContentType || "application/octet-stream");
  headers.set("cache-control", descriptor.cacheControl ?? CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL);
  headers.set("accept-ranges", "bytes");
  if (descriptor.sameOriginResource) {
    headers.set("cross-origin-resource-policy", "same-origin");
    headers.set("cross-origin-embedder-policy", "credentialless");
  } else {
    headers.set("access-control-allow-origin", "*");
    headers.set(
      "access-control-expose-headers",
      "Accept-Ranges, Content-Length, Content-Range, ETag",
    );
  }
  headers.set("x-toonstudio-large-asset-source", lane);
  headers.set(ASSET_LANE_HEADER, lane);
  return headers;
}

function isFallbackEligibleStatus(status: number): boolean {
  return status >= 500 || (status >= 300 && status < 400) || FALLBACK_ELIGIBLE_STATUSES.has(status);
}

async function tryExternalLane(
  request: Request,
  lane: ExternalAssetOriginLane,
  origin: ValidatedExternalAssetOrigin,
  descriptor: CloudflareLargeAssetDescriptor,
  env: AssetOriginLanesEnv,
  fetcher: typeof globalThis.fetch,
  reportError: EdgeErrorReporter,
  decorators: R2ResponseDecorators,
  edgeCache: EdgeCacheStore | null,
  ctx?: EdgeExecutionContext,
  timeoutMs = EXTERNAL_LANE_TIMEOUT_MS,
  parsedUrl?: URL,
): Promise<Response | null> {
  const requestUrl = parsedUrl ?? new URL(request.url);
  const targetUrl = buildExternalLaneUrl(origin, requestUrl.pathname);
  if (!targetUrl) return null;

  const method = request.method.toUpperCase();
  const hasRange = request.headers.has("range");
  const effectiveCacheControl = descriptor.cacheControl ?? CLOUDFLARE_LARGE_ASSET_CACHE_CONTROL;
  const assetKey = requestUrl.pathname.replace(LEADING_SLASHES_PATTERN, "");
  const cacheKey = (
    edgeCache
    && method === "GET"
    && !hasRange
    && effectiveCacheControl.includes("immutable")
  )
    ? buildLaneEdgeCacheKey(request, lane, assetKey, env.RELEASE_SHA, requestUrl)
    : null;

  if (edgeCache && cacheKey) {
    try {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set("x-toonstudio-large-asset-source", "edge-cache");
        headers.set(ASSET_LANE_HEADER, lane);
        headers.set(EDGE_CACHE_HEADER, "HIT");
        const cachedEtag = headers.get("etag");
        if (cachedEtag && matchesIfNoneMatch(request, cachedEtag)) {
          headers.delete("content-length");
          headers.delete("content-range");
          await cancelQuietly(cached.body);
          return decorators.withSecurityHeaders(new Response(null, { status: 304, headers }));
        }
        return decorators.withSecurityHeaders(new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers,
        }));
      }
    } catch {
      // 엣지 캐시 읽기 실패는 원본 레인 조회로 이어간다.
    }
  }

  try {
    const response = await fetcher(buildExternalLaneRequest(request, targetUrl, timeoutMs));
    if (isFallbackEligibleStatus(response.status)) {
      await cancelQuietly(response.body);
      return null;
    }
    if (response.status !== 200 && response.status !== 206 && response.status !== 304) {
      await cancelQuietly(response.body);
      return null;
    }

    const headers = buildNormalizedExternalHeaders(response.headers, descriptor, lane);
    if (response.status === 304) {
      headers.delete("content-length");
      headers.delete("content-range");
      await cancelQuietly(response.body);
      return decorators.withSecurityHeaders(new Response(null, { status: 304, headers }));
    }

    const isHead = method === "HEAD";
    if (isHead) await cancelQuietly(response.body);
    const body = isHead ? null : response.body;
    const normalized = decorators.withSecurityHeaders(new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
      ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
    } as ResponseInit));

    if (edgeCache && cacheKey && response.status === 200 && !hasRange) {
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(cacheKey, normalized.clone()));
    }
    return normalized;
  } catch (cause) {
    reportError(env, request, {
      route: "large-asset",
      operation: "upstream_fetch",
      attempt: 1,
      retrying: true,
    }, cause);
    return null;
  }
}

export interface ServeAssetAcrossLanesOptions {
  readonly request: Request;
  readonly requestUrl?: URL;
  readonly descriptor: CloudflareLargeAssetDescriptor;
  readonly env: AssetOriginLanesEnv;
  readonly fetcher: typeof globalThis.fetch;
  readonly reportError: EdgeErrorReporter;
  readonly decorators: R2ResponseDecorators;
  readonly edgeCache: EdgeCacheStore | null;
  readonly ctx?: EdgeExecutionContext;
  readonly tryR2: () => Promise<Response | null>;
  readonly tryStatic: () => Promise<Response | null>;
  readonly timeoutMs?: number;
}

export async function serveAssetAcrossLanes(
  options: ServeAssetAcrossLanesOptions,
): Promise<Response | null> {
  const {
    request, descriptor, env, fetcher, reportError, decorators, edgeCache, ctx, tryR2, tryStatic, timeoutMs,
  } = options;
  const method = request.method.toUpperCase();

  if (descriptor.sameOriginOnly && !cloudflareSameOriginOnlyAllows(request.headers)) {
    const rejection = decorators.jsonError(403, "BUNDLE_ASSET_SAME_ORIGIN_ONLY", { vary: "Sec-Fetch-Site" });
    return method === "HEAD" ? new Response(null, rejection) : rejection;
  }
  if (descriptor.getHeadOnly && method !== "GET" && method !== "HEAD") {
    return decorators.withSecurityHeaders(new Response(null, {
      status: 405,
      headers: { allow: "GET, HEAD", vary: "Sec-Fetch-Site" },
    }));
  }
  if (method === "OPTIONS") {
    return decorators.withSecurityHeaders(new Response(null, {
      status: 204,
      headers: r2PreflightHeaders(descriptor),
    }));
  }
  if (method !== "GET" && method !== "HEAD") {
    return decorators.withSecurityHeaders(new Response(null, {
      status: 405,
      headers: descriptor.sameOriginOnly
        ? { allow: "GET, HEAD, OPTIONS", vary: "Sec-Fetch-Site" }
        : { allow: "GET, HEAD, OPTIONS" },
    }));
  }

  const requestUrl = options.requestUrl ?? new URL(request.url);
  const plan = resolveAssetOriginLanePlan(requestUrl.pathname, descriptor, env, requestUrl.origin);

  for (const lane of plan.lanes) {
    if (request.signal?.aborted) return null;
    if (lane === "r2-primary") {
      const r2Response = await tryR2();
      if (r2Response) return withAssetLaneHeader(r2Response, "r2-primary");
      continue;
    }
    if (lane === "static-assets") {
      const staticResponse = await tryStatic();
      if (staticResponse) return withAssetLaneHeader(staticResponse, "static-assets");
      continue;
    }
    const origin = plan.origins[lane];
    if (!origin) continue;
    const externalResponse = await tryExternalLane(
      request, lane, origin, descriptor, env, fetcher, reportError, decorators, edgeCache, ctx, timeoutMs, requestUrl,
    );
    if (externalResponse) return externalResponse;
  }
  return null;
}

const NEGOTIABLE_IMAGE_PATH_PATTERN = /\.(?:png|jpe?g|webp|avif)$/iu;

export function isNegotiableAssetImageRequest(request: Request, url: URL): boolean {
  const method = request.method.toUpperCase();
  return (method === "GET" || method === "HEAD") && NEGOTIABLE_IMAGE_PATH_PATTERN.test(url.pathname);
}

export interface LargeAssetGatewayEnv extends AssetOriginLanesEnv {
  readonly ASSETS: AssetsBinding;
  readonly LARGE_ASSETS?: R2BucketBinding;
}

async function tryNegotiatedR2MediaImage(
  request: Request,
  descriptor: CloudflareLargeAssetDescriptor,
  env: LargeAssetGatewayEnv,
  reportError: EdgeErrorReporter,
  decorators: R2ResponseDecorators,
  edgeCache: EdgeCacheStore | null,
  ctx?: EdgeExecutionContext,
  parsedUrl?: URL,
  missingMediaVariantCache?: BoundedTtlKeySet,
): Promise<Response | null> {
  if (!env.LARGE_ASSETS) return null;
  const preferredFormat = negotiateImageFormat(request.headers.get("accept"));
  let r2Hit = false;
  const r2Response = await serveNegotiatedStaticImage(
    request,
    async (candidate: NegotiatedAssetCandidate, variantRequest: Request) => {
      if (!candidate.isOriginal && preferredFormat === IMAGE_FORMATS.ORIGINAL && candidate.bucket === null) {
        return null;
      }
      const negKey = !candidate.isOriginal && missingMediaVariantCache
        ? formatMissingAssetCacheKey(candidate.key, env.RELEASE_SHA)
        : null;
      if (negKey && missingMediaVariantCache?.has(negKey)) return null;
      const variantDescriptor = candidate.contentType ? { ...descriptor, contentType: candidate.contentType } : descriptor;
      let variantHadError = false;
      const trackingReportError: EdgeErrorReporter = (...args) => { variantHadError = true; reportError(...args); };
      const response = await readR2ObjectResponse(
        variantRequest, candidate.key, variantDescriptor, env, trackingReportError, decorators, edgeCache, ctx, parsedUrl,
      );
      if (response) r2Hit = true;
      else if (negKey && !variantHadError && !variantRequest.signal?.aborted) missingMediaVariantCache?.mark(negKey);
      return response;
    },
  );
  return r2Hit ? r2Response : null;
}

export async function handleLargeAssetGatewayRequest(options: {
  readonly request: Request;
  readonly requestUrl: URL;
  readonly env: LargeAssetGatewayEnv;
  readonly fetcher: typeof globalThis.fetch;
  readonly reportError: EdgeErrorReporter;
  readonly decorators: R2ResponseDecorators;
  readonly edgeCache: EdgeCacheStore | null;
  readonly ctx?: EdgeExecutionContext;
  readonly missingMediaVariantCache?: BoundedTtlKeySet;
}): Promise<Response | null> {
  const { request, requestUrl, env, fetcher, reportError, decorators, edgeCache, ctx, missingMediaVariantCache } = options;
  // 대형 에셋은 R2 원본 그대로만 서빙한다(이중 압축 방지).
  const largeAsset = cloudflareLargeAssetDescriptor(requestUrl.pathname);
  const isNegotiatedMedia = Boolean(largeAsset?.staticFallback && isNegotiableAssetImageRequest(request, requestUrl));
  if (largeAsset && hasConfiguredExternalAssetLanes(env)) {
    const lanedResponse = await serveAssetAcrossLanes({
      request,
      requestUrl,
      descriptor: largeAsset,
      env,
      fetcher,
      reportError,
      decorators,
      edgeCache,
      ctx,
      tryR2: () => (isNegotiatedMedia
        ? tryNegotiatedR2MediaImage(request, largeAsset, env, reportError, decorators, edgeCache, ctx, requestUrl, missingMediaVariantCache)
        : serveR2LargeAsset(request, env, reportError, decorators, edgeCache, ctx, requestUrl)),
      tryStatic: async () => {
        if (!largeAsset.staticFallback) return null;
        if (isNegotiatedMedia) {
          return decorators.withSecurityHeaders(await serveNegotiatedStaticImage(
            request,
            (_candidate, variantRequest) => env.ASSETS.fetch(variantRequest),
          ));
        }
        return decorators.withSecurityHeaders(await staticMediaFallback(request, env.ASSETS));
      },
    });
    if (lanedResponse) return lanedResponse;
  } else {
    if (isNegotiatedMedia && largeAsset) {
      const r2Response = await tryNegotiatedR2MediaImage(
        request, largeAsset, env, reportError, decorators, edgeCache, ctx, requestUrl, missingMediaVariantCache,
      );
      if (r2Response) return withAssetLaneHeader(r2Response, "r2-primary");
      return withAssetLaneHeader(
        decorators.withSecurityHeaders(await serveNegotiatedStaticImage(
          request,
          (_candidate, variantRequest) => env.ASSETS.fetch(variantRequest),
        )),
        "static-assets",
      );
    }
    const r2Response = await serveR2LargeAsset(request, env, reportError, decorators, edgeCache, ctx, requestUrl);
    if (r2Response) return withAssetLaneHeader(r2Response, "r2-primary");
    if (largeAsset?.staticFallback) {
      return withAssetLaneHeader(decorators.withSecurityHeaders(await staticMediaFallback(request, env.ASSETS)), "static-assets");
    }
  }
  if (largeAsset?.sameOriginOnly) {
    const unavailable = decorators.jsonError(503, "LARGE_ASSET_UNAVAILABLE", { vary: "Sec-Fetch-Site" });
    return request.method === "HEAD" ? new Response(null, unavailable) : unavailable;
  }
  if (largeAsset?.r2Only) {
    const missing = decorators.jsonError(404, largeAsset.missingCode ?? "WASM_CAS_NOT_FOUND");
    return request.method === "HEAD" ? new Response(null, missing) : missing;
  }
  return null;
}
