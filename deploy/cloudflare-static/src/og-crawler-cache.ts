import { EDGE_CACHE_HEADER } from "../edge-api-lane-router.mjs";

import { scheduleEdgeCacheWrite } from "./r2-edge-cache";

import type { EdgeCacheStore, EdgeExecutionContext } from "../edge-cache-coalescer.mjs";

const OG_CRAWLER_CACHE_CONTROL =
  "public, max-age=300, s-maxage=900, stale-while-revalidate=86400, stale-if-error=604800";

export function createOgCrawlerShield(options: {
  readonly edgeCacheStore: EdgeCacheStore | null;
  readonly ogInFlight: Map<string, Promise<Response>>;
  readonly withSecurityHeaders: (response: Response) => Response;
}) {
  return async function fetchWithCrawlerShield(
    request: Request,
    requestUrl: URL,
    ogCrawlerPath: boolean,
    ctx: EdgeExecutionContext | undefined,
    proxyToOrderedOrigins: (req: Request) => Promise<Response>,
  ): Promise<Response> {
    if (!ogCrawlerPath || !options.edgeCacheStore || request.method.toUpperCase() !== "GET") {
      return proxyToOrderedOrigins(request);
    }
    const cacheReq = new Request(
      `${requestUrl.origin}/__og-document-cache${requestUrl.pathname}${requestUrl.search}`,
    );
    const key = cacheReq.url;
    try {
      const hit = await options.edgeCacheStore.match(cacheReq);
      if (hit) {
        const hitHeaders = new Headers(hit.headers);
        hitHeaders.set(EDGE_CACHE_HEADER, "HIT");
        return options.withSecurityHeaders(new Response(hit.body, {
          status: hit.status,
          statusText: hit.statusText,
          headers: hitHeaders,
        }));
      }
    } catch {
      // Cache lookup failure falls back cleanly to origin.
    }

    let inflight = options.ogInFlight.get(key);
    if (!inflight) {
      inflight = proxyToOrderedOrigins(request).finally(() => {
        options.ogInFlight.delete(key);
      });
      options.ogInFlight.set(key, inflight);
    }
    const originRes = (await inflight).clone();
    const ccRaw = originRes.headers.get("cache-control")?.toLowerCase() ?? "";
    const safeToCache =
      originRes.status === 200
      && !originRes.headers.has("set-cookie")
      && !ccRaw.includes("private")
      && !ccRaw.includes("no-store");
    if (safeToCache) {
      const cacheHeaders = new Headers(originRes.headers);
      if (!ccRaw) cacheHeaders.set("cache-control", OG_CRAWLER_CACHE_CONTROL);
      const cacheable = options.withSecurityHeaders(new Response(
        originRes.body,
        { status: originRes.status, statusText: originRes.statusText, headers: cacheHeaders },
      ));
      await scheduleEdgeCacheWrite(ctx, options.edgeCacheStore.put(cacheReq, cacheable.clone()));
      return cacheable;
    }
    return originRes;
  };
}
