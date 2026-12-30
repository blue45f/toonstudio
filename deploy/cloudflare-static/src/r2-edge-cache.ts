import { EDGE_CACHE_HEADER } from "../edge-api-lane-router.mjs";

import {
  CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL,
  cloudflareLargeAssetDescriptor,
  cloudflareLargeAssetKey,
  cloudflareSameOriginOnlyAllows,
  matchesIfNoneMatch,
  matchesIfRange,
  r2AssetResponseHeaders,
  r2PreflightHeaders,
  r2RangeHeaders,
  type AssetsBinding,
  type CloudflareLargeAssetDescriptor,
  type R2BucketBinding,
  type R2ObjectBinding,
  type R2ObjectBodyBinding,
} from "./large-static-assets";

import type { EdgeCacheStore, EdgeExecutionContext } from "../edge-cache-coalescer.mjs";
import type { EdgeErrorDiagnosticsEnv, EdgeErrorReporter } from "./edge-error-diagnostics";

export interface R2EdgeEnv extends EdgeErrorDiagnosticsEnv {
  readonly ASSETS: AssetsBinding;
  readonly LARGE_ASSETS?: R2BucketBinding;
  readonly RELEASE_SHA?: string;
}

export interface R2ResponseDecorators {
  readonly withSecurityHeaders: (response: Response) => Response;
  readonly jsonError: (status: number, code: string, extraHeaders?: Record<string, string>) => Response;
}

/** In-isolate R2 miss coalescing byte cap so large WASM/ONNX binaries stream without isolate OOM. */
const MAX_COALESCED_R2_BYTES = 4 * 1024 * 1024;
/** Total in-flight buffered bytes across all coalesced R2 misses within one Worker isolate. */
const MAX_R2_INFLIGHT_TOTAL_BYTES = 24 * 1024 * 1024;
const MAX_R2_INFLIGHT_ENTRIES = 64;
const MAX_MISSING_BROTLI_KEYS = 256;
const MISSING_BROTLI_TTL_MS = 5 * 60 * 1000;
export const MAX_MISSING_MEDIA_VARIANT_KEYS = 2_048;
export const MISSING_MEDIA_VARIANT_TTL_MS = 5 * 60 * 1000;
const RELEASE_SHA_PATTERN = /^[a-f0-9]{40}$/u;
const CONTENT_ADDRESSED_BROTLI_KEY_PATTERN =
  /^(?:assets\/studio\/wasm-cas\/[a-f0-9]{64}\.wasm|assets\/studio\/bundle-v2\/[a-f0-9]{64}\.glb)$/u;
const SEARCH_RANGE_MANIFEST_KEY = "assets/search/catalog-range-manifest.json";
const SEARCH_RANGE_OBJECT_KEY_PATTERN = /^assets\/search\/catalog-range-[a-f0-9]{64}\.bin$/u;
const SEARCH_RANGE_MANIFEST_EDGE_CACHE_CONTROL = "public, max-age=60";
const R2_CACHED_CONTENT_RANGE_HEADER = "x-toonstudio-r2-content-range";
const R2_CACHED_CONTENT_LENGTH_HEADER = "x-toonstudio-r2-content-length";
const CLOSED_BYTE_RANGE_PATTERN = /^bytes=(\d+)-(\d+)$/u;
const WEAK_ETAG_PREFIX_PATTERN = /^W\//u;
const OUTER_QUOTES_PATTERN = /^"+|"+$/gu;
const POSITIVE_MAX_AGE_PATTERN = /\bmax-age=[1-9]\d*\b/iu;
const RELEASE_VERSIONED_MODEL_KEY_PATTERN = /\.(?:glb|vrm)(?:\.manual-br)?$/iu;

type R2CoalescedEntry =
  | {
      readonly kind: "buffered";
      readonly headers: [string, string][];
      readonly body: ArrayBuffer;
      readonly isBrotli: boolean;
      readonly status?: 200 | 206;
    }
  | { readonly kind: "stream-too-large" };

export interface BoundedTtlKeySet {
  has(key: string, now?: number): boolean;
  mark(key: string, now?: number): void;
  clear(): void;
  readonly size: number;
}

export function createBoundedTtlKeySet(options: {
  readonly maxEntries: number;
  readonly ttlMs: number;
  readonly now?: () => number;
}): BoundedTtlKeySet {
  const { maxEntries, ttlMs, now = () => Date.now() } = options;
  const entries = new Map<string, number>();
  return {
    has(key: string, currentNow = now()): boolean {
      const expiresAt = entries.get(key);
      if (expiresAt === undefined) return false;
      if (currentNow >= expiresAt) {
        entries.delete(key);
        return false;
      }
      entries.delete(key);
      entries.set(key, expiresAt);
      return true;
    },
    mark(key: string, currentNow = now()): void {
      if (entries.has(key)) {
        entries.delete(key);
      } else if (entries.size >= maxEntries) {
        for (const [entryKey, expiresAt] of entries) {
          if (currentNow >= expiresAt) entries.delete(entryKey);
        }
        while (entries.size >= maxEntries) {
          const oldest = entries.keys().next().value;
          if (oldest === undefined) break;
          entries.delete(oldest);
        }
      }
      entries.set(key, currentNow + ttlMs);
    },
    clear(): void {
      entries.clear();
    },
    get size(): number {
      return entries.size;
    },
  };
}

export function createMissingMediaVariantCache(now?: () => number): BoundedTtlKeySet {
  return createBoundedTtlKeySet({
    maxEntries: MAX_MISSING_MEDIA_VARIANT_KEYS,
    ttlMs: MISSING_MEDIA_VARIANT_TTL_MS,
    now,
  });
}

export function formatMissingAssetCacheKey(key: string, releaseSha?: string): string {
  const namespace = typeof releaseSha === "string" && RELEASE_SHA_PATTERN.test(releaseSha)
    ? releaseSha
    : "unversioned";
  return `${namespace}:${key}`;
}

const r2InFlight = new Map<string, Promise<R2CoalescedEntry | null>>();
let r2InFlightBytes = 0;
const missingBrotliKeys = createBoundedTtlKeySet({
  maxEntries: MAX_MISSING_BROTLI_KEYS,
  ttlMs: MISSING_BROTLI_TTL_MS,
});

function isValidPartialRange(
  range: { readonly offset: number; readonly length: number },
  objectSize: number,
  closedRange: { readonly start: number; readonly end: number } | null,
): boolean {
  if (
    !Number.isSafeInteger(range.offset)
    || !Number.isSafeInteger(range.length)
    || range.offset < 0
    || range.length <= 0
    || range.offset + range.length > objectSize
  ) {
    return false;
  }
  if (closedRange !== null) {
    return range.offset === closedRange.start && range.offset + range.length - 1 <= closedRange.end;
  }
  return true;
}

function rangeNotSatisfiableResponse(objectSize: number, decorators: R2ResponseDecorators): Response {
  return decorators.withSecurityHeaders(new Response(null, {
    status: 416,
    headers: {
      "accept-ranges": "bytes",
      "content-range": `bytes */${objectSize}`,
      "cache-control": "no-store",
    },
  }));
}

/** 테스트 격리용 인아이솔레이트 캐시 상태 초기화. */
export function resetR2EdgeCacheStateForTests(): void {
  r2InFlight.clear();
  r2InFlightBytes = 0;
  missingBrotliKeys.clear();
}

/** 테스트 검증용 현재 인아이솔레이트 코얼레싱 예약 바이트 수. */
export function getR2InFlightBytesForTests(): number {
  return r2InFlightBytes;
}

function parseClosedByteRange(header: string | null): { readonly start: number; readonly end: number } | null {
  if (!header) return null;
  const match = CLOSED_BYTE_RANGE_PATTERN.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) return null;
  return { start, end };
}

function buildRangeEdgeCacheKey(
  request: Request,
  key: string,
  range: { readonly start: number; readonly end: number },
  parsedUrl?: URL,
): Request {
  const origin = parsedUrl ? parsedUrl.origin : new URL(request.url).origin;
  return new Request(`${origin}/__r2-edge-cache/range/${key}?r=${range.start}-${range.end}`, { method: "GET" });
}

export function acceptsBrotli(header: string | null): boolean {
  if (!header) return false;
  let accepted = false;
  for (const rawPart of header.split(",")) {
    const [rawCoding, ...rawParams] = rawPart.split(";");
    if (rawCoding?.trim().toLowerCase() !== "br") continue;
    let q = 1;
    for (const rawParam of rawParams) {
      const eqIdx = rawParam.indexOf("=");
      if (eqIdx <= 0 || rawParam.slice(0, eqIdx).trim().toLowerCase() !== "q") continue;
      const parsed = Number(rawParam.slice(eqIdx + 1).trim());
      q = Number.isFinite(parsed) ? parsed : 0;
      break;
    }
    if (q <= 0) return false;
    accepted = true;
  }
  return accepted;
}

function appendVaryToken(headers: Headers, token: string): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("vary", token);
    return;
  }
  const parts = existing.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.some((part) => part === "*" || part.toLowerCase() === token.toLowerCase())) return;
  headers.set("vary", [...parts, token].join(", "));
}

function formatBrotliEtag(httpEtag: string): string {
  const normalized = httpEtag.trim().replace(WEAK_ETAG_PREFIX_PATTERN, "").replace(OUTER_QUOTES_PATTERN, "");
  return `"${normalized}-br"`;
}

function withManualBodyEncoding(response: Response): Response {
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    encodeBody: "manual",
  } as ResponseInit);
}

async function cancelStreamQuietly(body: ReadableStream | null | undefined): Promise<void> {
  if (!body) return;
  try {
    await body.cancel();
  } catch {
    return;
  }
}

function notModifiedR2Response(headers: Headers, decorators: R2ResponseDecorators): Response {
  headers.delete("content-length");
  headers.delete("content-range");
  return decorators.withSecurityHeaders(new Response(null, { status: 304, headers }));
}

function buildBrotliHeaders(
  brObject: R2ObjectBinding,
  descriptor: CloudflareLargeAssetDescriptor,
): { readonly headers: Headers; readonly brotliEtag: string } {
  const headers = r2AssetResponseHeaders(brObject, descriptor, false);
  const brotliEtag = formatBrotliEtag(brObject.httpEtag);
  headers.set("etag", brotliEtag);
  headers.set("content-encoding", "br");
  headers.set("x-toonstudio-wasm-cas-encoding", "br");
  // Keep Vary: Accept-Encoding + encodeBody: "manual" (with .manual-br cache key isolation)
  // so Cloudflare Workers does not double-compress R2 .br bytes, without setting
  // cloudflare-cdn-cache-control: no-store (which causes caches.default.put to drop every entry).
  appendVaryToken(headers, "Accept-Encoding");
  return { headers, brotliEtag };
}

function isBrandMediaKey(key: string): boolean {
  return key.startsWith("brand/");
}

function isSearchRangeManifestKey(key: string): boolean {
  return key === SEARCH_RANGE_MANIFEST_KEY;
}

function isCacheableR2Asset(key: string, cacheControl: string): boolean {
  if (cacheControl.includes("immutable")) return true;
  if (isSearchRangeManifestKey(key)) return true;
  return isBrandMediaKey(key) && POSITIVE_MAX_AGE_PATTERN.test(cacheControl);
}

export function buildR2EdgeCacheKey(
  request: Request,
  key: string,
  releaseSha?: string,
  parsedUrl?: URL,
): Request | null {
  const validReleaseSha = typeof releaseSha === "string" && RELEASE_SHA_PATTERN.test(releaseSha);
  // 모델·브랜드는 서버의 배포 SHA로만 분리한다. 요청 쿼리는 캐시를 늘리지 않는다.
  let namespace = "";
  if (RELEASE_VERSIONED_MODEL_KEY_PATTERN.test(key)) {
    if (!validReleaseSha) return null;
    namespace = `release/${releaseSha}/`;
  } else if (isBrandMediaKey(key)) {
    if (!validReleaseSha) return null;
    namespace = `release/${releaseSha}/`;
  } else if (isSearchRangeManifestKey(key) && validReleaseSha) {
    namespace = `release/${releaseSha}/`;
  }
  const origin = parsedUrl ? parsedUrl.origin : new URL(request.url).origin;
  return new Request(`${origin}/__r2-edge-cache/${namespace}${key}`, { method: "GET" });
}

export async function scheduleEdgeCacheWrite(
  ctx: EdgeExecutionContext | undefined,
  write: Promise<void>,
): Promise<void> {
  const safeWrite = write.catch(() => undefined);
  if (ctx?.waitUntil) {
    ctx.waitUntil(safeWrite);
    return;
  }
  await safeWrite;
}

async function matchR2EdgeCache(
  request: Request,
  cacheKeyRequest: Request,
  descriptor: CloudflareLargeAssetDescriptor,
  decorators: R2ResponseDecorators,
  edgeCache: EdgeCacheStore,
  isBrotliVariant: boolean,
): Promise<Response | null> {
  try {
    const cached = await edgeCache.match(cacheKeyRequest);
    if (!cached) return null;
    const headers = new Headers(cached.headers);
    if (descriptor.contentType === "application/wasm" && descriptor.supportsPrecompressedBrotli) {
      const encoding = headers.get("content-encoding");
      const marker = headers.get("x-toonstudio-wasm-cas-encoding");
      // An identity hit must never replay a precompressed body; an encoded hit needs its header.
      if (isBrotliVariant ? encoding !== "br" || marker !== "br" : Boolean(encoding && encoding !== "identity") || marker === "br") {
        await cancelStreamQuietly(cached.body);
        return null;
      }
      if (descriptor.cacheControl) headers.set("cache-control", descriptor.cacheControl);
    }
    if (descriptor.supportsPrecompressedBrotli) {
      appendVaryToken(headers, "Accept-Encoding");
    }
    const storedContentRange = headers.get(R2_CACHED_CONTENT_RANGE_HEADER);
    const storedContentLength = headers.get(R2_CACHED_CONTENT_LENGTH_HEADER);
    let responseStatus = cached.status;
    if (storedContentRange) {
      headers.delete(R2_CACHED_CONTENT_RANGE_HEADER);
      headers.delete(R2_CACHED_CONTENT_LENGTH_HEADER);
      headers.set("content-range", storedContentRange);
      if (storedContentLength) headers.set("content-length", storedContentLength);
      headers.set("accept-ranges", "bytes");
      responseStatus = 206;
    } else if (descriptor.cacheControl === CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL) {
      headers.set("cache-control", CLOUDFLARE_SEARCH_RANGE_MANIFEST_CACHE_CONTROL);
    }
    headers.set("x-toonstudio-large-asset-source", "edge-cache");
    headers.set(EDGE_CACHE_HEADER, "HIT");
    const cachedEtag = headers.get("etag");
    if (cachedEtag && matchesIfNoneMatch(request, cachedEtag)) {
      await cancelStreamQuietly(cached.body);
      return notModifiedR2Response(headers, decorators);
    }
    const isHead = request.method.toUpperCase() === "HEAD";
    if (isHead) {
      await cancelStreamQuietly(cached.body);
    }
    const init: ResponseInit = isBrotliVariant
      ? ({ status: responseStatus, statusText: cached.statusText, headers, encodeBody: "manual" } as ResponseInit)
      : { status: responseStatus, statusText: cached.statusText, headers };
    // decorators.withSecurityHeaders already preserves encodeBody: "manual" when content-encoding is set.
    return decorators.withSecurityHeaders(new Response(isHead ? null : cached.body, init));
  } catch {
    return null;
  }
}

function buildEdgeCacheCopy(
  response: Response,
  isManifest: boolean,
  isRangeSlice: boolean,
  decorators: R2ResponseDecorators,
): Response {
  if (!isManifest && !isRangeSlice) return response.clone();
  const cacheHeaders = new Headers(response.headers);
  if (isManifest) {
    cacheHeaders.set("cache-control", SEARCH_RANGE_MANIFEST_EDGE_CACHE_CONTROL);
  }
  if (isRangeSlice) {
    const contentRange = cacheHeaders.get("content-range");
    const contentLength = cacheHeaders.get("content-length");
    if (contentRange) cacheHeaders.set(R2_CACHED_CONTENT_RANGE_HEADER, contentRange);
    if (contentLength) cacheHeaders.set(R2_CACHED_CONTENT_LENGTH_HEADER, contentLength);
    cacheHeaders.delete("content-range");
  }
  return decorators.withSecurityHeaders(new Response(response.clone().body, {
    status: 200,
    headers: cacheHeaders,
  }));
}

function buildCoalescedR2Response(
  entry: Extract<R2CoalescedEntry, { readonly kind: "buffered" }>,
  decorators: R2ResponseDecorators,
): Response {
  const headers = new Headers(entry.headers);
  const status = entry.status ?? 200;
  const init: ResponseInit = entry.isBrotli
    ? ({ status, headers, encodeBody: "manual" } as ResponseInit)
    : { status, headers };
  // Per Fetch spec (Node undici and workerd), new Response(ArrayBuffer) copies bytes without
  // detaching or mutating entry.body, so skipping .slice(0) avoids an extra JS heap copy.
  const secured = decorators.withSecurityHeaders(new Response(entry.body, init));
  return entry.isBrotli ? withManualBodyEncoding(secured) : secured;
}

async function readPrecompressedBrotliObject(
  request: Request,
  key: string,
  descriptor: CloudflareLargeAssetDescriptor,
  env: R2EdgeEnv,
  decorators: R2ResponseDecorators,
  edgeCache: EdgeCacheStore | null,
  brotliCacheKey: Request | null,
  ctx?: EdgeExecutionContext,
): Promise<Response | null> {
  if (!env.LARGE_ASSETS) return null;
  const method = request.method.toUpperCase();
  const hasIfNoneMatch = request.headers.has("if-none-match");
  const brKey = `${key}.br`;
  const negativeCacheKey = formatMissingAssetCacheKey(brKey, env.RELEASE_SHA);
  const rememberMissing = CONTENT_ADDRESSED_BROTLI_KEY_PATTERN.test(key);
  if (method === "HEAD" || (method === "GET" && hasIfNoneMatch && typeof env.LARGE_ASSETS.head === "function")) {
    const brMeta = await env.LARGE_ASSETS.head(brKey);
    if (!brMeta) {
      if (rememberMissing) missingBrotliKeys.mark(negativeCacheKey);
      return null;
    }
    const { headers, brotliEtag } = buildBrotliHeaders(brMeta, descriptor);
    if (matchesIfNoneMatch(request, brotliEtag)) {
      return notModifiedR2Response(headers, decorators);
    }
    if (method === "HEAD") {
      const headRaw = new Response(null, { status: 200, headers, encodeBody: "manual" } as ResponseInit);
      return withManualBodyEncoding(decorators.withSecurityHeaders(headRaw));
    }
  }

  const canCoalesce = Boolean(
    method === "GET" && !hasIfNoneMatch && edgeCache && brotliCacheKey,
  );
  if (canCoalesce && brotliCacheKey) {
    const existing = r2InFlight.get(brotliCacheKey.url);
    if (existing) {
      const coalesced = await existing;
      if (coalesced === null) return null;
      if (coalesced.kind === "buffered") {
        return buildCoalescedR2Response(coalesced, decorators);
      }
    }
  }

  const startCoalesced = Boolean(
    canCoalesce
    && brotliCacheKey
    && !r2InFlight.has(brotliCacheKey.url)
    && r2InFlight.size < MAX_R2_INFLIGHT_ENTRIES
    && r2InFlightBytes < MAX_R2_INFLIGHT_TOTAL_BYTES,
  );
  let resolveFlight: ((entry: R2CoalescedEntry | null) => void) | undefined;
  let rejectFlight: ((cause: unknown) => void) | undefined;
  let reservedBytes = 0;
  if (startCoalesced && brotliCacheKey) {
    const flightKey = brotliCacheKey.url;
    const flight = new Promise<R2CoalescedEntry | null>((resolve, reject) => {
      resolveFlight = resolve;
      rejectFlight = reject;
    });
    // Prevent unhandled rejection if no follower awaits a failing leader flight.
    flight.catch(() => undefined);
    r2InFlight.set(flightKey, flight);
  }

  try {
    const brObject = await env.LARGE_ASSETS.get(brKey);
    if (!brObject) {
      if (rememberMissing) missingBrotliKeys.mark(negativeCacheKey);
      resolveFlight?.(null);
      return null;
    }

    const { headers, brotliEtag } = buildBrotliHeaders(brObject, descriptor);
    if (matchesIfNoneMatch(request, brotliEtag)) {
      await cancelStreamQuietly(brObject.body);
      resolveFlight?.({ kind: "stream-too-large" });
      return notModifiedR2Response(headers, decorators);
    }

    if (
      startCoalesced
      && edgeCache
      && brotliCacheKey
      && Number.isSafeInteger(brObject.size)
      && brObject.size >= 0
      && brObject.size <= MAX_COALESCED_R2_BYTES
      && r2InFlightBytes + brObject.size <= MAX_R2_INFLIGHT_TOTAL_BYTES
    ) {
      reservedBytes = brObject.size;
      r2InFlightBytes += reservedBytes;
      const bodyBuffer = await new Response(brObject.body).arrayBuffer();
      const entry: Extract<R2CoalescedEntry, { readonly kind: "buffered" }> = {
        kind: "buffered",
        headers: [...headers.entries()],
        body: bodyBuffer,
        isBrotli: true,
      };
      const clientResponse = buildCoalescedR2Response(entry, decorators);
      const cacheCopy = clientResponse.clone();
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(brotliCacheKey, cacheCopy));
      resolveFlight?.(entry);
      return clientResponse;
    }

    resolveFlight?.({ kind: "stream-too-large" });
    const raw = new Response(brObject.body, { status: 200, headers, encodeBody: "manual" } as ResponseInit);
    const response = withManualBodyEncoding(decorators.withSecurityHeaders(raw));
    if (edgeCache && brotliCacheKey && method === "GET") {
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(brotliCacheKey, response.clone()));
    }
    return response;
  } catch (cause) {
    rejectFlight?.(cause);
    throw cause;
  } finally {
    if (reservedBytes > 0) {
      r2InFlightBytes = Math.max(0, r2InFlightBytes - reservedBytes);
    }
    if (startCoalesced && brotliCacheKey) {
      r2InFlight.delete(brotliCacheKey.url);
    }
  }
}

export async function readR2ObjectResponse(
  request: Request,
  key: string,
  descriptor: CloudflareLargeAssetDescriptor,
  env: R2EdgeEnv,
  reportError: EdgeErrorReporter,
  decorators: R2ResponseDecorators,
  edgeCache: EdgeCacheStore | null = null,
  ctx?: EdgeExecutionContext,
  parsedUrl?: URL,
): Promise<Response | null> {
  if (!env.LARGE_ASSETS) return null;
  const method = request.method.toUpperCase();
  const hasRange = request.headers.has("range");
  const effectiveCacheControl = descriptor.cacheControl ?? "public, max-age=31536000, immutable, s-maxage=0";
  const isManifest = isSearchRangeManifestKey(key);
  const cacheableAsset = isCacheableR2Asset(key, effectiveCacheControl);
  const closedRange = hasRange && method === "GET" && SEARCH_RANGE_OBJECT_KEY_PATTERN.test(key)
    && !request.headers.has("if-range") && !request.headers.has("if-none-match")
    ? parseClosedByteRange(request.headers.get("range"))
    : null;
  const canReadEdgeCache = Boolean(
    edgeCache
    && (method === "GET" || method === "HEAD")
    && !hasRange
    && cacheableAsset
  );
  const canCacheRangeSlice = Boolean(edgeCache && closedRange);
  const canWriteEdgeCache = (canReadEdgeCache && method === "GET") || canCacheRangeSlice;
  const wantsBrotli = Boolean(
    descriptor.supportsPrecompressedBrotli
    && !hasRange
    && acceptsBrotli(request.headers.get("accept-encoding"))
  );
  const negativeCacheKey = formatMissingAssetCacheKey(`${key}.br`, env.RELEASE_SHA);
  const skipMissingBrotli = CONTENT_ADDRESSED_BROTLI_KEY_PATTERN.test(key) && missingBrotliKeys.has(negativeCacheKey);
  const effectiveUrl = (canReadEdgeCache || canCacheRangeSlice) ? (parsedUrl ?? new URL(request.url)) : undefined;
  const brotliCacheKey = canReadEdgeCache && wantsBrotli && !skipMissingBrotli
    ? buildR2EdgeCacheKey(request, `${key}.manual-br`, env.RELEASE_SHA, effectiveUrl)
    : null;
  const identityCacheKey = canCacheRangeSlice && closedRange
    ? buildRangeEdgeCacheKey(request, key, closedRange, effectiveUrl)
    : (canReadEdgeCache ? buildR2EdgeCacheKey(request, key, env.RELEASE_SHA, effectiveUrl) : null);

  if (edgeCache && brotliCacheKey) {
    const brotliHit = await matchR2EdgeCache(request, brotliCacheKey, descriptor, decorators, edgeCache, true);
    if (brotliHit) return brotliHit;
  }

  let operation: "r2_get" | "r2_head" | "r2_response" = method === "HEAD" ? "r2_head" : "r2_get";
  let startedFlightKey: string | null = null;
  let resolveFlight: ((entry: R2CoalescedEntry | null) => void) | undefined;
  let rejectFlight: ((cause: unknown) => void) | undefined;
  let reservedBytes = 0;

  try {
    if (wantsBrotli && !skipMissingBrotli) {
      const brotliResponse = await readPrecompressedBrotliObject(
        request, key, descriptor, env, decorators, edgeCache, canWriteEdgeCache ? brotliCacheKey : null, ctx,
      );
      if (brotliResponse) return brotliResponse;
    }

    if (edgeCache && identityCacheKey) {
      const identityHit = await matchR2EdgeCache(request, identityCacheKey, descriptor, decorators, edgeCache, false);
      if (identityHit) return identityHit;
    }

    const canCoalesceIdentity = Boolean(
      canWriteEdgeCache && identityCacheKey && !request.headers.has("if-none-match"),
    );
    if (canCoalesceIdentity && identityCacheKey) {
      const existing = r2InFlight.get(identityCacheKey.url);
      if (existing) {
        const coalesced = await existing;
        if (coalesced === null) return null;
        if (coalesced.kind === "buffered") {
          return buildCoalescedR2Response(coalesced, decorators);
        }
      } else if (r2InFlight.size < MAX_R2_INFLIGHT_ENTRIES && r2InFlightBytes < MAX_R2_INFLIGHT_TOTAL_BYTES) {
        startedFlightKey = identityCacheKey.url;
        const flight = new Promise<R2CoalescedEntry | null>((resolve, reject) => {
          resolveFlight = resolve;
          rejectFlight = reject;
        });
        flight.catch(() => undefined);
        r2InFlight.set(startedFlightKey, flight);
      }
    }

    let partial = false;
    let rangeSatisfied = false;
    let object: R2ObjectBinding | R2ObjectBodyBinding | null;
    if (method === "HEAD") {
      object = await env.LARGE_ASSETS.head(key);
    } else {
      const requestedRange = r2RangeHeaders(request);
      if (!requestedRange && request.headers.has("if-none-match") && typeof env.LARGE_ASSETS.head === "function") {
        operation = "r2_head";
        const meta = await env.LARGE_ASSETS.head(key);
        if (meta && matchesIfNoneMatch(request, meta.httpEtag)) {
          const headHeaders = r2AssetResponseHeaders(meta, descriptor, false);
          if (descriptor.supportsPrecompressedBrotli) appendVaryToken(headHeaders, "Accept-Encoding");
          return notModifiedR2Response(headHeaders, decorators);
        }
      }
      let acceptedRange = requestedRange;
      if (requestedRange && request.headers.has("if-range")) {
        operation = "r2_head";
        const metadata = await env.LARGE_ASSETS.head(key);
        if (!metadata) return null;
        acceptedRange = matchesIfRange(request, metadata.httpEtag) ? requestedRange : undefined;
      }
      operation = "r2_get";
      object = await env.LARGE_ASSETS.get(key, acceptedRange ? { range: acceptedRange } : undefined);
      if (object && acceptedRange) {
        if (closedRange && closedRange.start >= object.size) {
          await cancelStreamQuietly((object as R2ObjectBodyBinding).body);
          resolveFlight?.({ kind: "stream-too-large" });
          return rangeNotSatisfiableResponse(object.size, decorators);
        }
        if (object.range) {
          if (!isValidPartialRange(object.range, object.size, closedRange)) {
            await cancelStreamQuietly((object as R2ObjectBodyBinding).body);
            resolveFlight?.({ kind: "stream-too-large" });
            return rangeNotSatisfiableResponse(object.size, decorators);
          }
          partial = true;
          rangeSatisfied = true;
        }
      }
    }
    if (!object) {
      resolveFlight?.(null);
      return null;
    }

    operation = "r2_response";
    const headers = r2AssetResponseHeaders(object, descriptor, partial);
    if (descriptor.supportsPrecompressedBrotli) {
      appendVaryToken(headers, "Accept-Encoding");
    }
    if (matchesIfNoneMatch(request, object.httpEtag)) {
      if (method !== "HEAD") {
        await cancelStreamQuietly((object as R2ObjectBodyBinding).body);
      }
      resolveFlight?.({ kind: "stream-too-large" });
      return notModifiedR2Response(headers, decorators);
    }

    const canPersistRangeSlice = Boolean(
      canCacheRangeSlice && partial && rangeSatisfied && closedRange && closedRange.end < object.size,
    );
    const shouldPersistEntry = canWriteEdgeCache && edgeCache && identityCacheKey
      && ((closedRange === null && !partial) || canPersistRangeSlice);
    const bufferedSize = partial && object.range ? object.range.length : object.size;
    if (
      startedFlightKey !== null
      && shouldPersistEntry
      && edgeCache
      && identityCacheKey
      && Number.isSafeInteger(bufferedSize)
      && bufferedSize >= 0
      && bufferedSize <= MAX_COALESCED_R2_BYTES
      && r2InFlightBytes + bufferedSize <= MAX_R2_INFLIGHT_TOTAL_BYTES
    ) {
      reservedBytes = bufferedSize;
      r2InFlightBytes += reservedBytes;
      const bodyBuffer = await new Response((object as R2ObjectBodyBinding).body).arrayBuffer();
      const entry: Extract<R2CoalescedEntry, { readonly kind: "buffered" }> = {
        kind: "buffered",
        headers: [...headers.entries()],
        body: bodyBuffer,
        isBrotli: false,
        status: partial ? 206 : 200,
      };
      const clientResponse = buildCoalescedR2Response(entry, decorators);
      const cacheCopy = buildEdgeCacheCopy(clientResponse, isManifest, canPersistRangeSlice, decorators);
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(identityCacheKey, cacheCopy));
      resolveFlight?.(entry);
      return clientResponse;
    }

    resolveFlight?.({ kind: "stream-too-large" });
    const body = method === "HEAD" ? null : (object as R2ObjectBodyBinding).body;
    const response = decorators.withSecurityHeaders(new Response(body, { status: partial ? 206 : 200, headers }));
    if (
      shouldPersistEntry
      && edgeCache
      && identityCacheKey
      && ((response.status === 200 && !partial && closedRange === null) || (response.status === 206 && canPersistRangeSlice))
    ) {
      const cacheCopy = buildEdgeCacheCopy(response, isManifest, canPersistRangeSlice, decorators);
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(identityCacheKey, cacheCopy));
    }
    return response;
  } catch (cause) {
    rejectFlight?.(cause);
    reportError(env, request, { route: "large-asset", operation, attempt: 1, retrying: false }, cause);
    return null;
  } finally {
    if (reservedBytes > 0) {
      r2InFlightBytes = Math.max(0, r2InFlightBytes - reservedBytes);
    }
    if (startedFlightKey !== null) {
      r2InFlight.delete(startedFlightKey);
    }
  }
}

export async function serveR2LargeAsset(
  request: Request,
  env: R2EdgeEnv,
  reportError: EdgeErrorReporter,
  decorators: R2ResponseDecorators,
  edgeCache: EdgeCacheStore | null = null,
  ctx?: EdgeExecutionContext,
  parsedUrl?: URL,
): Promise<Response | null> {
  const requestUrl = parsedUrl ?? new URL(request.url);
  const descriptor = cloudflareLargeAssetDescriptor(requestUrl.pathname);
  if (!descriptor) return null;

  const method = request.method.toUpperCase();
  if (descriptor.sameOriginOnly && !cloudflareSameOriginOnlyAllows(request.headers)) {
    const rejection = decorators.jsonError(403, "BUNDLE_ASSET_SAME_ORIGIN_ONLY", { vary: "Sec-Fetch-Site" });
    return method === "HEAD" ? new Response(null, rejection) : rejection;
  }
  if (descriptor.getHeadOnly && method !== "GET" && method !== "HEAD") {
    return decorators.withSecurityHeaders(new Response(null, {
      status: 405, headers: { allow: "GET, HEAD", vary: "Sec-Fetch-Site" },
    }));
  }
  const key = cloudflareLargeAssetKey(requestUrl.pathname);
  if (!key || !env.LARGE_ASSETS) return null;

  if (method === "OPTIONS") {
    return decorators.withSecurityHeaders(new Response(null, { status: 204, headers: r2PreflightHeaders(descriptor) }));
  }
  if (method !== "GET" && method !== "HEAD") {
    return decorators.withSecurityHeaders(new Response(null, {
      status: 405,
      headers: descriptor.sameOriginOnly ? { allow: "GET, HEAD, OPTIONS", vary: "Sec-Fetch-Site" } : { allow: "GET, HEAD, OPTIONS" },
    }));
  }
  return readR2ObjectResponse(request, key, descriptor, env, reportError, decorators, edgeCache, ctx, requestUrl);
}
