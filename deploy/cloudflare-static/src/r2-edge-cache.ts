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
}

export interface R2ResponseDecorators {
  readonly withSecurityHeaders: (response: Response) => Response;
  readonly jsonError: (status: number, code: string, extraHeaders?: Record<string, string>) => Response;
}

export function buildR2EdgeCacheKey(request: Request, key: string): Request {
  const url = new URL(request.url);
  url.search = "";
  url.hash = "";
  return new Request(`${url.origin}/__r2-edge-cache/${key}`, { method: "GET" });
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
  const canUseEdgeCache = Boolean(
    edgeCache
    && method === "GET"
    && !hasRange
    && effectiveCacheControl.includes("immutable")
  );
  const cacheKeyRequest = canUseEdgeCache ? buildR2EdgeCacheKey(request, key) : null;
  if (edgeCache && cacheKeyRequest) {
    try {
      const cached = await edgeCache.match(cacheKeyRequest);
      if (cached) {
        const cachedEtag = cached.headers.get("etag");
        if (cachedEtag && matchesIfNoneMatch(request, cachedEtag)) {
          const headers = new Headers(cached.headers);
          headers.delete("content-length");
          headers.delete("content-range");
          headers.set("x-toonstudio-large-asset-source", "edge-cache");
          headers.set(EDGE_CACHE_HEADER, "HIT");
          return decorators.withSecurityHeaders(new Response(null, { status: 304, headers }));
        }
        const headers = new Headers(cached.headers);
        headers.set("x-toonstudio-large-asset-source", "edge-cache");
        headers.set(EDGE_CACHE_HEADER, "HIT");
        return decorators.withSecurityHeaders(new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers,
        }));
      }
    } catch {
      // Fall through cleanly to direct R2 read when edge cache is unavailable.
    }
  }
  let operation: "r2_get" | "r2_head" | "r2_response" = method === "HEAD" ? "r2_head" : "r2_get";
  try {
    let partial = false;
    let object: R2ObjectBinding | R2ObjectBodyBinding | null;
    if (method === "HEAD") {
      object = await env.LARGE_ASSETS.head(key);
    } else {
      const requestedRange = r2RangeHeaders(request);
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
    if (!object) return null;

    operation = "r2_response";
    const headers = r2AssetResponseHeaders(object, descriptor, partial);
    if (matchesIfNoneMatch(request, object.httpEtag)) {
      headers.delete("content-length");
      headers.delete("content-range");
      return decorators.withSecurityHeaders(new Response(null, { status: 304, headers }));
    }
    const body = method === "HEAD" ? null : (object as R2ObjectBodyBinding).body;
    const response = decorators.withSecurityHeaders(new Response(body, { status: partial ? 206 : 200, headers }));
    if (edgeCache && cacheKeyRequest && !partial && response.status === 200) {
      await scheduleEdgeCacheWrite(ctx, edgeCache.put(cacheKeyRequest, response.clone()));
    }
    return response;
  } catch (cause) {
    reportError(env, request, { route: "large-asset", operation, attempt: 1, retrying: false }, cause);
    return null;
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
