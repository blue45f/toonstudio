import { EDGE_CACHE_HEADER } from "../edge-api-lane-router.mjs";

import {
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
const MAX_R2_INFLIGHT_ENTRIES = 64;
const RELEASE_SHA_PATTERN = /^[a-f0-9]{40}$/u;

type R2CoalescedEntry =
  | {
      readonly kind: "buffered";
      readonly headers: [string, string][];
      readonly body: ArrayBuffer;
      readonly isBrotli: boolean;
    }
  | { readonly kind: "stream-too-large" };

const r2InFlight = new Map<string, Promise<R2CoalescedEntry | null>>();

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
  const normalized = httpEtag.trim().replace(/^W\//u, "").replace(/^"+|"+$/gu, "");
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
  // Prevent Cloudflare Zone CDN from collapsing Vary: Accept-Encoding or re-transforming R2 .br
  // payloads while keeping Worker edge caches and long-lived browser immutable caching intact.
  headers.set("cloudflare-cdn-cache-control", "no-store");
  appendVaryToken(headers, "Accept-Encoding");
  return { headers, brotliEtag };
}

function isBrandMediaKey(key: string): boolean {
  return key.startsWith("brand/");
}

function isCacheableR2Asset(key: string, cacheControl: string): boolean {
  if (cacheControl.includes("immutable")) return true;
  return isBrandMediaKey(key) && /\bmax-age=[1-9]\d*\b/iu.test(cacheControl);
}

export function buildR2EdgeCacheKey(request: Request, key: string, releaseSha?: string): Request | null {
  const url = new URL(request.url);
  const validReleaseSha = typeof releaseSha === "string" && RELEASE_SHA_PATTERN.test(releaseSha);
  // 모델은 서버의 배포 SHA로만 분리한다. 요청 쿼리는 캐시를 늘리지 않는다.
  let namespace = "";
  if (/\.(?:glb|vrm)(?:\.manual-br)?$/iu.test(key)) {
    if (!validReleaseSha) return null;
    namespace = `release/${releaseSha}/`;
  } else if (isBrandMediaKey(key)) {
    if (!validReleaseSha) return null;
    namespace = `release/${releaseSha}/`;
  }
  return new Request(`${url.origin}/__r2-edge-cache/${namespace}${key}`, { method: "GET" });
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
    if (descriptor.supportsPrecompressedBrotli) {
      appendVaryToken(headers, "Accept-Encoding");
      headers.set("cloudflare-cdn-cache-control", "no-store");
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
      ? ({ status: cached.status, statusText: cached.statusText, headers, encodeBody: "manual" } as ResponseInit)
      : { status: cached.status, statusText: cached.statusText, headers };
    const secured = decorators.withSecurityHeaders(new Response(isHead ? null : cached.body, init));
    return isBrotliVariant ? withManualBodyEncoding(secured) : secured;
  } catch {
    return null;
  }
}

function buildCoalescedR2Response(
  entry: Extract<R2CoalescedEntry, { readonly kind: "buffered" }>,
  decorators: R2ResponseDecorators,
): Response {
  const headers = new Headers(entry.headers);
  const init: ResponseInit = entry.isBrotli
    ? ({ status: 200, headers, encodeBody: "manual" } as ResponseInit)
    : { status: 200, headers };
  const secured = decorators.withSecurityHeaders(new Response(entry.body.slice(0), init));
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
  if (method === "HEAD" || (method === "GET" && hasIfNoneMatch && typeof env.LARGE_ASSETS.head === "function")) {
    const brMeta = await env.LARGE_ASSETS.head(brKey);
    if (!brMeta) return null;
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
    canCoalesce && brotliCacheKey && !r2InFlight.has(brotliCacheKey.url) && r2InFlight.size < MAX_R2_INFLIGHT_ENTRIES,
  );
  let resolveFlight: ((entry: R2CoalescedEntry | null) => void) | undefined;
  let rejectFlight: ((cause: unknown) => void) | undefined;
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
      resolveFlight?.(null);
      return null;
    }

    const { headers, brotliEtag } = buildBrotliHeaders(brObject, descriptor);
    if (matchesIfNoneMatch(request, brotliEtag)) {
      await cancelStreamQuietly(brObject.body);
      resolveFlight?.({ kind: "stream-too-large" });
      return notModifiedR2Response(headers, decorators);
    }

    if (startCoalesced && edgeCache && brotliCacheKey && brObject.size <= MAX_COALESCED_R2_BYTES) {
      const bodyBuffer = await new Response(brObject.body).arrayBuffer();
      const entry: Extract<R2CoalescedEntry, { readonly kind: "buffered" }> = {
        kind: "buffered",
        headers: [...headers.entries()],
        body: bodyBuffer,
        isBrotli: true,
      };
      const cacheCopy = buildCoalescedR2Response(entry, decorators);
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(brotliCacheKey, cacheCopy));
      resolveFlight?.(entry);
      return buildCoalescedR2Response(entry, decorators);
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
): Promise<Response | null> {
  if (!env.LARGE_ASSETS) return null;
  const method = request.method.toUpperCase();
  const hasRange = request.headers.has("range");
  const effectiveCacheControl = descriptor.cacheControl ?? "public, max-age=31536000, immutable, s-maxage=0";
  const cacheableAsset = isCacheableR2Asset(key, effectiveCacheControl);
  const canReadEdgeCache = Boolean(
    edgeCache
    && (method === "GET" || method === "HEAD")
    && !hasRange
    && cacheableAsset
  );
  const canWriteEdgeCache = canReadEdgeCache && method === "GET";
  const wantsBrotli = Boolean(
    descriptor.supportsPrecompressedBrotli
    && !hasRange
    && acceptsBrotli(request.headers.get("accept-encoding"))
  );
  const brotliCacheKey = canReadEdgeCache && wantsBrotli ? buildR2EdgeCacheKey(request, `${key}.manual-br`, env.RELEASE_SHA) : null;
  const identityCacheKey = canReadEdgeCache ? buildR2EdgeCacheKey(request, key, env.RELEASE_SHA) : null;

  if (edgeCache && brotliCacheKey) {
    const brotliHit = await matchR2EdgeCache(request, brotliCacheKey, descriptor, decorators, edgeCache, true);
    if (brotliHit) return brotliHit;
  }

  let operation: "r2_get" | "r2_head" | "r2_response" = method === "HEAD" ? "r2_head" : "r2_get";
  let startedFlightKey: string | null = null;
  let resolveFlight: ((entry: R2CoalescedEntry | null) => void) | undefined;
  let rejectFlight: ((cause: unknown) => void) | undefined;

  try {
    if (wantsBrotli) {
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
      } else if (r2InFlight.size < MAX_R2_INFLIGHT_ENTRIES) {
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
      partial = Boolean(acceptedRange && object?.range);
    }
    if (!object) {
      resolveFlight?.(null);
      return null;
    }

    operation = "r2_response";
    const headers = r2AssetResponseHeaders(object, descriptor, partial);
    if (descriptor.supportsPrecompressedBrotli) {
      appendVaryToken(headers, "Accept-Encoding");
      headers.set("cloudflare-cdn-cache-control", "no-store");
    }
    if (matchesIfNoneMatch(request, object.httpEtag)) {
      if (method !== "HEAD") {
        await cancelStreamQuietly((object as R2ObjectBodyBinding).body);
      }
      resolveFlight?.({ kind: "stream-too-large" });
      return notModifiedR2Response(headers, decorators);
    }

    if (
      startedFlightKey !== null
      && edgeCache
      && identityCacheKey
      && !partial
      && object.size <= MAX_COALESCED_R2_BYTES
    ) {
      const bodyBuffer = await new Response((object as R2ObjectBodyBinding).body).arrayBuffer();
      const entry: Extract<R2CoalescedEntry, { readonly kind: "buffered" }> = {
        kind: "buffered",
        headers: [...headers.entries()],
        body: bodyBuffer,
        isBrotli: false,
      };
      const cacheCopy = buildCoalescedR2Response(entry, decorators);
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(identityCacheKey, cacheCopy));
      resolveFlight?.(entry);
      return buildCoalescedR2Response(entry, decorators);
    }

    resolveFlight?.({ kind: "stream-too-large" });
    const body = method === "HEAD" ? null : (object as R2ObjectBodyBinding).body;
    const response = decorators.withSecurityHeaders(new Response(body, { status: partial ? 206 : 200, headers }));
    if (canWriteEdgeCache && edgeCache && identityCacheKey && !partial && response.status === 200) {
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(identityCacheKey, response.clone()));
    }
    return response;
  } catch (cause) {
    rejectFlight?.(cause);
    reportError(env, request, { route: "large-asset", operation, attempt: 1, retrying: false }, cause);
    return null;
  } finally {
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
): Promise<Response | null> {
  const requestUrl = new URL(request.url);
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
  return readR2ObjectResponse(request, key, descriptor, env, reportError, decorators, edgeCache, ctx);
}
