import { EDGE_CACHE_HEADER } from "../edge-api-lane-router.mjs";

import { matchesIfNoneMatch } from "./large-static-assets";
import { mapDynamicPath } from "./og-share-routes";
import { scheduleEdgeCacheWrite } from "./r2-edge-cache";

import type { EdgeCacheStore, EdgeExecutionContext } from "../edge-cache-coalescer.mjs";

const OG_CRAWLER_CACHE_CONTROL =
  "public, max-age=300, s-maxage=900, stale-while-revalidate=86400, stale-if-error=604800";

export interface OgCrawlerSnapshot {
  readonly status: number;
  readonly statusText: string;
  readonly headers: [string, string][];
  readonly body: ArrayBuffer;
  readonly safeToCache: boolean;
}

async function cancelBodyQuietly(body: ReadableStream | null | undefined): Promise<void> {
  if (!body) return;
  try {
    await body.cancel();
  } catch {
    return;
  }
}

export function buildOgCrawlerCacheKey(requestUrl: URL): string {
  const mapped = mapDynamicPath(requestUrl);
  if (mapped) {
    return `${requestUrl.origin}/__og-document-cache?${mapped.toString()}`;
  }
  return `${requestUrl.origin}/__og-document-cache${requestUrl.pathname}`;
}

export function createOgCrawlerShield(options: {
  readonly edgeCacheStore: EdgeCacheStore | null;
  readonly ogInFlight: Map<string, Promise<OgCrawlerSnapshot>>;
  readonly withSecurityHeaders: (response: Response) => Response;
}) {
  return async function fetchWithCrawlerShield(
    request: Request,
    requestUrl: URL,
    ogCrawlerPath: boolean,
    ctx: EdgeExecutionContext | undefined,
    proxyToOrderedOrigins: (req: Request) => Promise<Response>,
  ): Promise<Response> {
    const method = request.method.toUpperCase();
    if (!ogCrawlerPath || !options.edgeCacheStore || (method !== "GET" && method !== "HEAD")) {
      return proxyToOrderedOrigins(request);
    }

    const key = buildOgCrawlerCacheKey(requestUrl);
    const cacheReq = new Request(key, { method: "GET" });

    try {
      const hit = await options.edgeCacheStore.match(cacheReq);
      if (hit) {
        const hitHeaders = new Headers(hit.headers);
        hitHeaders.set(EDGE_CACHE_HEADER, "HIT");
        const hitEtag = hitHeaders.get("etag");
        if (hitEtag && matchesIfNoneMatch(request, hitEtag)) {
          await cancelBodyQuietly(hit.body);
          hitHeaders.delete("content-length");
          return options.withSecurityHeaders(new Response(null, {
            status: 304,
            headers: hitHeaders,
          }));
        }
        if (method === "HEAD") {
          await cancelBodyQuietly(hit.body);
          return options.withSecurityHeaders(new Response(null, {
            status: hit.status,
            statusText: hit.statusText,
            headers: hitHeaders,
          }));
        }
        return options.withSecurityHeaders(new Response(hit.body, {
          status: hit.status,
          statusText: hit.statusText,
          headers: hitHeaders,
        }));
      }
    } catch {
      // Cache lookup failure falls back cleanly to origin.
    }

    // HEAD miss proxies directly without populating the shared GET cache.
    if (method === "HEAD") {
      return proxyToOrderedOrigins(request);
    }

    let inflight = options.ogInFlight.get(key);
    let isLeader = false;
    if (!inflight) {
      isLeader = true;
      const upstreamHeaders = new Headers(request.headers);
      upstreamHeaders.delete("if-none-match");
      upstreamHeaders.delete("if-modified-since");
      // Decouple upstream fetch signal from leader request so leader abort does not cancel followers.
      const decoupledRequest = new Request(request.url, {
        method: "GET",
        headers: upstreamHeaders,
      });
      const edgeCacheStore = options.edgeCacheStore;
      inflight = (async (): Promise<OgCrawlerSnapshot> => {
        const originRes = await proxyToOrderedOrigins(decoupledRequest);
        const body = await originRes.arrayBuffer();
        const ccRaw = originRes.headers.get("cache-control")?.toLowerCase() ?? "";
        const safeToCache =
          originRes.status === 200
          && !originRes.headers.has("set-cookie")
          && !ccRaw.includes("private")
          && !ccRaw.includes("no-store");
        const snapshotHeaders = new Headers(originRes.headers);
        if (safeToCache) {
          if (!ccRaw) snapshotHeaders.set("cache-control", OG_CRAWLER_CACHE_CONTROL);
          const cacheable = options.withSecurityHeaders(new Response(body.slice(0), {
            status: originRes.status,
            statusText: originRes.statusText,
            headers: new Headers(snapshotHeaders),
          }));
          await scheduleEdgeCacheWrite(ctx, edgeCacheStore.put(cacheReq, cacheable));
        }
        return {
          status: originRes.status,
          statusText: originRes.statusText,
          headers: [...snapshotHeaders.entries()],
          body,
          safeToCache,
        };
      })().finally(() => {
        options.ogInFlight.delete(key);
      });
      options.ogInFlight.set(key, inflight);
    }

    const snapshot = await inflight;
    if (!snapshot.safeToCache && !isLeader) {
      return proxyToOrderedOrigins(request);
    }
    const responseHeaders = new Headers(snapshot.headers);
    if (snapshot.safeToCache) {
      const etag = responseHeaders.get("etag");
      if (etag && matchesIfNoneMatch(request, etag)) {
        responseHeaders.delete("content-length");
        return options.withSecurityHeaders(new Response(null, {
          status: 304,
          headers: responseHeaders,
        }));
      }
      return options.withSecurityHeaders(new Response(snapshot.body.slice(0), {
        status: snapshot.status,
        statusText: snapshot.statusText,
        headers: responseHeaders,
      }));
    }
    return new Response(snapshot.body.slice(0), {
      status: snapshot.status,
      statusText: snapshot.statusText,
      headers: responseHeaders,
    });
  };
}
