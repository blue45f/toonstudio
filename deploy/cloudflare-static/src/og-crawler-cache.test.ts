import { describe, expect, it, vi } from "vitest";

import { EDGE_CACHE_HEADER } from "../edge-api-lane-router.mjs";
import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import {
  buildOgCrawlerCacheKey,
  createOgCrawlerShield,
  type OgCrawlerSnapshot,
} from "./og-crawler-cache";

const ORIGIN = "https://www.toonstudio.cloud";

function createGate() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release: () => release() };
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

describe("og-crawler-cache shield", () => {
  it("normalizes tracking queries (utm/fbclid) to a single canonical cache and singleflight key", async () => {
    const k1 = buildOgCrawlerCacheKey(new URL(`${ORIGIN}/title/story`));
    const k2 = buildOgCrawlerCacheKey(new URL(`${ORIGIN}/title/story?utm_source=twitter&fbclid=abc123`));
    const k3 = buildOgCrawlerCacheKey(new URL(`${ORIGIN}/title/story?gclid=xyz&ref=share`));
    expect(k1).toBe(k2);
    expect(k2).toBe(k3);

    const cache = createMemoryEdgeCache();
    const shield = createOgCrawlerShield({
      edgeCacheStore: cache,
      ogInFlight: new Map<string, Promise<OgCrawlerSnapshot>>(),
      withSecurityHeaders,
    });
    const proxy = vi.fn(async () => new Response("<html><title>Story</title></html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", etag: '"og-v1"' },
    }));

    const firstUrl = new URL(`${ORIGIN}/title/story?utm_source=naver&fbclid=111`);
    const first = await shield(new Request(firstUrl), firstUrl, true, undefined, proxy);
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("<html><title>Story</title></html>");

    const secondUrl = new URL(`${ORIGIN}/title/story?utm_campaign=launch&fbclid=222`);
    const second = await shield(new Request(secondUrl), secondUrl, true, undefined, proxy);
    expect(second.status).toBe(200);
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(await second.text()).toBe("<html><title>Story</title></html>");
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(1);
  });

  it("serves HEAD hits (body: null) and If-None-Match 304 from cached GET without hitting origin", async () => {
    const cache = createMemoryEdgeCache();
    const shield = createOgCrawlerShield({
      edgeCacheStore: cache,
      ogInFlight: new Map<string, Promise<OgCrawlerSnapshot>>(),
      withSecurityHeaders,
    });
    const proxy = vi.fn(async () => new Response("<html>OG</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", etag: '"og-etag-1"' },
    }));

    const url = new URL(`${ORIGIN}/title/story`);
    await shield(new Request(url), url, true, undefined, proxy);
    expect(proxy).toHaveBeenCalledTimes(1);

    const headUrl = new URL(`${ORIGIN}/title/story?utm_source=bot`);
    const headHit = await shield(new Request(headUrl, { method: "HEAD" }), headUrl, true, undefined, proxy);
    expect(headHit.status).toBe(200);
    expect(headHit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(headHit.headers.get("etag")).toBe('"og-etag-1"');
    expect(headHit.body).toBeNull();
    expect(await headHit.text()).toBe("");

    const condHit = await shield(
      new Request(headUrl, { headers: { "if-none-match": '"og-etag-1"' } }),
      headUrl,
      true,
      undefined,
      proxy,
    );
    expect(condHit.status).toBe(304);
    expect(condHit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(condHit.body).toBeNull();
    expect(proxy).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent misses via ArrayBuffer snapshot with a decoupled upstream signal so leader abort does not fail followers", async () => {
    const cache = createMemoryEdgeCache();
    const putSpy = vi.spyOn(cache, "put");
    const shield = createOgCrawlerShield({
      edgeCacheStore: cache,
      ogInFlight: new Map<string, Promise<OgCrawlerSnapshot>>(),
      withSecurityHeaders,
    });
    const entered = createGate();
    const release = createGate();
    const proxy = vi.fn(async (req: Request) => {
      entered.release();
      await release.promise;
      expect(req.signal.aborted).toBe(false);
      return new Response("<html>Coalesced OG</html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", etag: '"og-sf"' },
      });
    });

    const leaderController = new AbortController();
    const leaderUrl = new URL(`${ORIGIN}/title/story?utm_source=leader`);
    const followerUrl = new URL(`${ORIGIN}/title/story?fbclid=follower`);

    const leaderPromise = shield(
      new Request(leaderUrl, { signal: leaderController.signal }),
      leaderUrl,
      true,
      undefined,
      proxy,
    );
    await entered.promise;
    const followerPromise = shield(
      new Request(followerUrl),
      followerUrl,
      true,
      undefined,
      proxy,
    );

    // Abort the leader while upstream is still in flight; follower must still succeed cleanly.
    leaderController.abort();
    release.release();

    const [leaderRes, followerRes] = await Promise.all([leaderPromise, followerPromise]);
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(putSpy).toHaveBeenCalledTimes(1);
    expect(leaderRes.status).toBe(200);
    expect(followerRes.status).toBe(200);
    expect(await followerRes.text()).toBe("<html>Coalesced OG</html>");
  });

  it("does not fan out non-cacheable Set-Cookie/private responses to concurrent followers", async () => {
    const cache = createMemoryEdgeCache();
    const shield = createOgCrawlerShield({
      edgeCacheStore: cache,
      ogInFlight: new Map<string, Promise<OgCrawlerSnapshot>>(),
      withSecurityHeaders,
    });
    const entered = createGate();
    const release = createGate();
    let call = 0;
    const proxy = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        entered.release();
        await release.promise;
        return new Response("<html>Leader Private</html>", {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "set-cookie": "sid=leader-secret; HttpOnly",
            "cache-control": "private, no-store",
          },
        });
      }
      return new Response("<html>Follower Independent</html>", {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store",
        },
      });
    });

    const url = new URL(`${ORIGIN}/title/private-story`);
    const leaderPromise = shield(new Request(url), url, true, undefined, proxy);
    await entered.promise;
    const followerPromise = shield(new Request(url), url, true, undefined, proxy);
    release.release();

    const [leaderRes, followerRes] = await Promise.all([leaderPromise, followerPromise]);
    expect(proxy).toHaveBeenCalledTimes(2);
    expect(await leaderRes.text()).toBe("<html>Leader Private</html>");
    expect(leaderRes.headers.get("set-cookie")).toContain("leader-secret");
    expect(await followerRes.text()).toBe("<html>Follower Independent</html>");
    expect(followerRes.headers.get("set-cookie")).toBeNull();
    expect(cache.size).toBe(0);
  });
});
