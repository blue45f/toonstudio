import { describe, expect, it, vi } from "vitest";

import {
  CORE_BYPASS_CACHE_CONTROL,
  EDGE_CACHE_HEADER,
  EDGE_FALLBACK_HEADER,
} from "./edge-api-lane-router.mjs";
import {
  DEFAULT_MAX_INFLIGHT_BUFFERED_BYTES,
  createEdgeApiCacheCoalescer,
  createMemoryEdgeCache,
} from "./edge-cache-coalescer.mjs";

const URL = "https://www.toonstudio.cloud/api/catalog/brushes";
const ORIGINAL_VARY_HEADER = "x-toonstudio-cache-original-vary";

function createGate() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release: () => release() };
}

/** Cloudflare Workers(`workerd`) `caches.default.put`의 `Vary` 제약을 충실히 재현하는 모의 엣지 캐시. */
function createWorkerdEdgeCache() {
  const backing = createMemoryEdgeCache();
  const putVaryValues: Array<string | null> = [];
  const storedKeys: string[] = [];
  return {
    get size() { return backing.size; },
    get putVaryValues() { return putVaryValues; },
    get storedKeys() { return storedKeys; },
    match(keyRequest: Request) { return backing.match(keyRequest); },
    async put(keyRequest: Request, response: Response) {
      const varyRaw = response.headers.get("vary");
      if (varyRaw !== null) {
        const hasUnsupportedToken = varyRaw
          .split(",")
          .some((token) => token.trim().toLowerCase() !== "accept-encoding");
        if (hasUnsupportedToken) {
          throw new TypeError("Unsupported Vary header for Cloudflare Cache API");
        }
      }
      putVaryValues.push(varyRaw);
      storedKeys.push(keyRequest.url);
      return backing.put(keyRequest, response);
    },
    delete(keyRequest: Request) { return backing.delete(keyRequest); },
    clear() {
      putVaryValues.length = 0;
      storedKeys.length = 0;
      backing.clear();
    },
  };
}

describe("엣지 캐시의 조건부 응답 경계", () => {
  it.each([204, 205, 304])("원점의 %s 응답은 null 본문과 상태를 유지하고 공유 캐시에 저장하지 않는다", async (status) => {
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const response = await shield.handle(new Request(URL), async () => new Response(null, {
      status, headers: { etag: '"current"' },
    }));

    expect(response.status).toBe(status);
    expect(response.body).toBeNull();
    expect(await response.text()).toBe("");
    expect(response.headers.get("etag")).toBe('"current"');
    expect(response.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(cache.size).toBe(0);
    expect(shield.getStats().inFlightMisses).toBe(0);
  });

  it.each([204, 205, 304])("인메모리 캐시 snapshot의 %s 응답도 본문을 만들어내지 않는다", async (status) => {
    const cache = createMemoryEdgeCache();
    const key = new Request(URL);
    await cache.put(key, new Response(null, { status }));
    for (let visit = 0; visit < 2; visit += 1) {
      const response = await cache.match(key);
      expect(response?.status).toBe(status);
      expect(response?.body).toBeNull();
    }
  });

  it.each([true, false])("조건부 요청이 먼저 시작하는지(%s)와 무관하게 일반 GET은 304를 공유하지 않는다", async (conditionalFirst) => {
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const entered = createGate();
    const release = createGate();
    const conditionalRequest = new Request(URL, { headers: { "if-none-match": '"current"' } });
    const plainRequest = new Request(URL);
    const originFetch = vi.fn(async (request: Request) => {
      const conditional = request.headers.has("if-none-match");
      if (conditional === conditionalFirst) {
        entered.release();
        await release.promise;
      }
      return conditional
        ? new Response(null, { status: 304, headers: { etag: '"current"' } })
        : new Response("complete catalogue", { headers: { etag: '"current"' } });
    });

    const first = shield.handle(conditionalFirst ? conditionalRequest : plainRequest, originFetch);
    await entered.promise;
    const second = shield.handle(conditionalFirst ? plainRequest : conditionalRequest, originFetch);
    release.release();
    const responses = await Promise.all([first, second]);
    const conditional = responses[conditionalFirst ? 0 : 1];
    const plain = responses[conditionalFirst ? 1 : 0];

    expect(originFetch).toHaveBeenCalledTimes(2);
    expect(conditional?.status).toBe(304);
    expect(conditional?.body).toBeNull();
    expect(conditional?.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(plain?.status).toBe(200);
    expect(await plain?.text()).toBe("complete catalogue");
    expect(cache.size).toBe(1);

    const cached = await shield.handle(plainRequest, originFetch);
    expect(cached.status).toBe(200);
    expect(await cached.text()).toBe("complete catalogue");
    expect(cached.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(originFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["if-match", '"current"'],
    ["if-none-match", '"current"'],
    ["if-modified-since", "Thu, 26 Nov 2026 00:00:00 GMT"],
    ["if-unmodified-since", "Thu, 26 Nov 2026 00:00:00 GMT"],
    ["if-range", '"current"'],
    ["range", "bytes=0-9"],
  ])("%s 헤더는 캐시 적중을 우회하고 기존 공유 표현을 교체하지 않는다", async (header, value) => {
    const shield = createEdgeApiCacheCoalescer({ cache: createMemoryEdgeCache() });
    const originFetch = vi.fn(async () => new Response("cached representation"));
    await shield.handle(new Request(URL), originFetch);
    originFetch.mockImplementation(async () => new Response("conditional representation", {
      headers: { "cache-control": "no-store", "set-cookie": "scope=conditional; Secure" },
    }));
    const request = new Request(URL, { headers: { [header]: value } });
    const response = await shield.handle(request, originFetch);

    expect(await response.text()).toBe("conditional representation");
    expect(response.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(response.headers.get("cache-control")).toBe(header === "range" ? CORE_BYPASS_CACHE_CONTROL : "no-store");
    expect(response.headers.get("set-cookie")).toBe("scope=conditional; Secure");
    expect(originFetch).toHaveBeenLastCalledWith(request);
    const cached = await shield.handle(new Request(URL), originFetch);
    expect(await cached.text()).toBe("cached representation");
    expect(originFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "https://www.toonstudio.cloud/api/studio-ai/3d/status",
      "X-Studio-3D-Provider-Key",
      "Authorization, Cookie, X-User-Id, X-Studio-3D-Provider-Key",
    ],
    [
      "https://www.toonstudio.cloud/api/studio-ai/motion/capabilities",
      "X-Motion-Api-Key",
      "Authorization, Cookie, X-User-Id, X-Motion-Api-Key",
    ],
  ])("익명 public opt-in 응답의 BYOK Vary(%s / %s)는 공유 캐시를 허용하고 키 헤더 요청은 BYPASS한다", async (endpoint, byokHeader, varyHeader) => {
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const originFetch = vi.fn(async (request: Request) => new Response(
      JSON.stringify({ keyed: request.headers.has(byokHeader) }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=60, s-maxage=300",
          vary: varyHeader,
        },
      },
    ));

    const first = await shield.handle(new Request(endpoint), originFetch);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(await first.json()).toEqual({ keyed: false });

    const second = await shield.handle(new Request(endpoint), originFetch);
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(originFetch).toHaveBeenCalledTimes(1);

    const keyed = await shield.handle(
      new Request(endpoint, { headers: { [byokHeader]: "byok-secret" } }),
      originFetch,
    );
    expect(keyed.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(keyed.headers.get("cache-control")).toBe(CORE_BYPASS_CACHE_CONTROL);
    expect(await keyed.json()).toEqual({ keyed: true });
    expect(originFetch).toHaveBeenCalledTimes(2);
  });
});

describe("workerd caches.default Vary 정규화 및 원본 Vary 복원", () => {
  const UPSTREAM_MULTI_VARY = "Accept-Encoding, Authorization, Cookie, X-User-Id, Origin";
  const PUBLIC_CACHE_CONTROL = "public, max-age=120, s-maxage=600";

  it.each([
    "https://www.toonstudio.cloud/api/titles?sort=popular&limit=8",
    "https://www.toonstudio.cloud/api/home",
  ])("workerd 캐시에서 %s 익명 GET은 MISS→HIT→STALE→stale-if-error 전 구간 원본 Vary를 복원하고 인증 GET은 BYPASS한다", async (endpoint) => {
    let currentTime = 1_700_000_000_000;
    const cache = createWorkerdEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache, now: () => currentTime });
    let version = 1;
    let failWith503 = false;

    const originFetch = vi.fn(async (request: Request) => {
      if (failWith503) {
        return new Response("upstream unavailable", { status: 503 });
      }
      const authenticated = request.headers.has("cookie") || request.headers.has("authorization");
      return new Response(JSON.stringify({ version, authenticated }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": PUBLIC_CACHE_CONTROL,
          vary: UPSTREAM_MULTI_VARY,
          ...(authenticated ? { [ORIGINAL_VARY_HEADER]: "forged-upstream-header" } : {}),
        },
      });
    });

    // 1. 첫 익명 GET -> MISS (workerd cache.put에는 Vary: Accept-Encoding만 기록되고 클라이언트엔 원본 Vary 유지)
    const first = await shield.handle(new Request(endpoint), originFetch);
    expect(first.status).toBe(200);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(first.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
    expect(first.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await first.json()).toEqual({ version: 1, authenticated: false });
    expect(cache.size).toBe(1);
    expect(cache.putVaryValues).toEqual(["Accept-Encoding"]);
    expect(originFetch).toHaveBeenCalledTimes(1);

    // 2. 두 번째 익명 GET -> HIT (원점 호출 1회 유지 + 원본 Vary 복원 + 내부 헤더 미노출)
    currentTime += 10_000;
    const second = await shield.handle(new Request(endpoint), originFetch);
    expect(second.status).toBe(200);
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(second.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
    expect(second.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await second.json()).toEqual({ version: 1, authenticated: false });
    expect(originFetch).toHaveBeenCalledTimes(1);

    // 3. 인증 GET(Cookie / Authorization) -> BYPASS 및 원점 직행 + 내부 헤더 제거
    for (const authHeaders of [
      { Cookie: "ts_session=1" },
      { Authorization: "Bearer x" },
    ]) {
      const authRes = await shield.handle(new Request(endpoint, { headers: authHeaders }), originFetch);
      expect(authRes.status).toBe(200);
      expect(authRes.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
      expect(authRes.headers.get("cache-control")).toBe(CORE_BYPASS_CACHE_CONTROL);
      expect(authRes.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
      expect(authRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
      expect(await authRes.json()).toEqual({ version: 1, authenticated: true });
    }
    expect(originFetch).toHaveBeenCalledTimes(3);

    // 4. SWR 구간(STALE) -> 즉시 STALE 응답(원본 Vary 복원) + 백그라운드 재검증도 workerd put 통과
    version = 2;
    currentTime += 601_000;
    const backgroundTasks: Promise<unknown>[] = [];
    const staleRes = await shield.handle(new Request(endpoint), originFetch, {
      waitUntil: (promise) => { backgroundTasks.push(promise); },
    });
    expect(staleRes.status).toBe(200);
    expect(staleRes.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(staleRes.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
    expect(staleRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await staleRes.json()).toEqual({ version: 1, authenticated: false });

    await Promise.all(backgroundTasks);
    expect(originFetch).toHaveBeenCalledTimes(4);
    expect(cache.putVaryValues).toEqual(["Accept-Encoding", "Accept-Encoding"]);

    const refreshedHit = await shield.handle(new Request(endpoint), originFetch);
    expect(refreshedHit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(refreshedHit.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
    expect(refreshedHit.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await refreshedHit.json()).toEqual({ version: 2, authenticated: false });

    // 5. stale-if-error 구간(SWR 만료 이후 원점 503 장애) -> 백업 응답 반환 + 원본 Vary 복원
    failWith503 = true;
    currentTime += 4_300_000;
    const sieRes = await shield.handle(new Request(endpoint), originFetch);
    expect(sieRes.status).toBe(200);
    expect(sieRes.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(sieRes.headers.get(EDGE_FALLBACK_HEADER)).toBe("stale-if-error");
    expect(sieRes.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
    expect(sieRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await sieRes.json()).toEqual({ version: 2, authenticated: false });
    expect(originFetch).toHaveBeenCalledTimes(5);
  });

  it("동시 익명 GET 병합(MISS + COALESCED)에서도 원본 Vary를 유지하고 내부 헤더를 노출하지 않는다", async () => {
    const endpoint = "https://www.toonstudio.cloud/api/titles?sort=popular&limit=8";
    const cache = createWorkerdEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const entered = createGate();
    const release = createGate();
    const originFetch = vi.fn(async () => {
      entered.release();
      await release.promise;
      return new Response(JSON.stringify({ items: 8 }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": PUBLIC_CACHE_CONTROL,
          vary: UPSTREAM_MULTI_VARY,
        },
      });
    });

    const first = shield.handle(new Request(endpoint), originFetch);
    await entered.promise;
    const second = shield.handle(new Request(endpoint), originFetch);
    release.release();
    const [leader, follower] = await Promise.all([first, second]);

    expect(originFetch).toHaveBeenCalledTimes(1);
    expect(leader.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(follower.headers.get(EDGE_CACHE_HEADER)).toBe("COALESCED");
    for (const res of [leader, follower]) {
      expect(res.headers.get("vary")).toBe(UPSTREAM_MULTI_VARY);
      expect(res.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
      expect(await res.json()).toEqual({ items: 8 });
    }
  });

  it("Accept-Encoding이 없는 public opt-in Vary(Authorization, Cookie)는 저장 시 Vary를 제거하고 HIT 시 원본 Vary를 복원한다", async () => {
    const endpoint = "https://www.toonstudio.cloud/api/ranking";
    const cache = createWorkerdEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const originFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=60, s-maxage=300",
        vary: "Authorization, Cookie",
      },
    }));

    const first = await shield.handle(new Request(endpoint), originFetch);
    expect(first.status).toBe(200);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(first.headers.get("vary")).toBe("Authorization, Cookie");
    expect(first.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(cache.size).toBe(1);
    expect(cache.putVaryValues).toEqual([null]);

    const storedEntry = await cache.match(new Request(cache.storedKeys[0]!));
    expect(storedEntry?.headers.get("vary")).toBeNull();
    expect(storedEntry?.headers.get(ORIGINAL_VARY_HEADER)).toBe("Authorization, Cookie");

    const second = await shield.handle(new Request(endpoint), originFetch);
    expect(second.status).toBe(200);
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(second.headers.get("vary")).toBe("Authorization, Cookie");
    expect(second.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await second.json()).toEqual({ ok: true });
    expect(originFetch).toHaveBeenCalledTimes(1);
  });

  it("원점이 위조한 x-toonstudio-cache-original-vary는 GET MISS·COALESCED·HEAD MISS·404/no-cache BYPASS에서 Vary를 변조하거나 유출하지 않는다", async () => {
    const forgedValue = "X-Spoofed-Vary, Cookie";

    // 1. 익명 GET MISS + COALESCED (기존 Vary 보존) 및 후속 HIT
    const cacheWithVary = createWorkerdEdgeCache();
    const shieldWithVary = createEdgeApiCacheCoalescer({ cache: cacheWithVary });
    const entered = createGate();
    const release = createGate();
    const originWithVary = vi.fn(async () => {
      entered.release();
      await release.promise;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": PUBLIC_CACHE_CONTROL,
          vary: "Accept-Encoding, Origin",
          [ORIGINAL_VARY_HEADER]: forgedValue,
        },
      });
    });

    const endpoint = "https://www.toonstudio.cloud/api/titles?sort=popular&limit=8";
    const firstFlight = shieldWithVary.handle(new Request(endpoint), originWithVary);
    await entered.promise;
    const secondFlight = shieldWithVary.handle(new Request(endpoint), originWithVary);
    release.release();
    const [missRes, coalescedRes] = await Promise.all([firstFlight, secondFlight]);
    expect(missRes.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(coalescedRes.headers.get(EDGE_CACHE_HEADER)).toBe("COALESCED");
    for (const res of [missRes, coalescedRes]) {
      expect(res.headers.get("vary")).toBe("Accept-Encoding, Origin");
      expect(res.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    }

    const hitRes = await shieldWithVary.handle(new Request(endpoint), originWithVary);
    expect(hitRes.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(hitRes.headers.get("vary")).toBe("Accept-Encoding, Origin");
    expect(hitRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(originWithVary).toHaveBeenCalledTimes(1);

    // 2. 원점에 Vary가 없고 위조 헤더만 있을 때 MISS·HIT 모두 Vary를 주입하지 않는다
    const cacheWithoutVary = createWorkerdEdgeCache();
    const shieldWithoutVary = createEdgeApiCacheCoalescer({ cache: cacheWithoutVary });
    const originNoVary = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": PUBLIC_CACHE_CONTROL,
        [ORIGINAL_VARY_HEADER]: forgedValue,
      },
    }));
    const noVaryMiss = await shieldWithoutVary.handle(new Request("https://www.toonstudio.cloud/api/home"), originNoVary);
    expect(noVaryMiss.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(noVaryMiss.headers.get("vary")).toBeNull();
    expect(noVaryMiss.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();

    const noVaryHit = await shieldWithoutVary.handle(new Request("https://www.toonstudio.cloud/api/home"), originNoVary);
    expect(noVaryHit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(noVaryHit.headers.get("vary")).toBeNull();
    expect(noVaryHit.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(originNoVary).toHaveBeenCalledTimes(1);

    // 3. 익명 HEAD MISS
    const headShield = createEdgeApiCacheCoalescer({ cache: createWorkerdEdgeCache() });
    const headRes = await headShield.handle(
      new Request("https://www.toonstudio.cloud/api/home", { method: "HEAD" }),
      async () => new Response(null, {
        status: 200,
        headers: {
          "cache-control": PUBLIC_CACHE_CONTROL,
          vary: "Accept-Encoding",
          [ORIGINAL_VARY_HEADER]: forgedValue,
        },
      }),
    );
    expect(headRes.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(headRes.headers.get("vary")).toBe("Accept-Encoding");
    expect(headRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();

    // 4. shared-uncacheable-safe BYPASS (404 / no-cache)
    const bypassShield = createEdgeApiCacheCoalescer({ cache: createWorkerdEdgeCache() });
    const notFoundRes = await bypassShield.handle(
      new Request("https://www.toonstudio.cloud/api/titles/missing-title"),
      async () => new Response("not found", {
        status: 404,
        headers: {
          vary: "Accept-Encoding",
          [ORIGINAL_VARY_HEADER]: forgedValue,
        },
      }),
    );
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(notFoundRes.headers.get("vary")).toBe("Accept-Encoding");
    expect(notFoundRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();

    const noCacheRes = await bypassShield.handle(
      new Request("https://www.toonstudio.cloud/api/home"),
      async () => new Response(JSON.stringify({ fresh: true }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-cache",
          [ORIGINAL_VARY_HEADER]: forgedValue,
        },
      }),
    );
    expect(noCacheRes.status).toBe(200);
    expect(noCacheRes.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(noCacheRes.headers.get("vary")).toBeNull();
    expect(noCacheRes.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
  });

  it("원점이 공백뿐인 Vary 헤더를 보내도 저장 시 Vary를 삭제해 workerd 캐시에 기록하고 HIT을 반환한다", async () => {
    const endpoint = "https://www.toonstudio.cloud/api/home";
    const cache = createWorkerdEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const originFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=60, s-maxage=300",
        vary: "   ",
      },
    }));

    const first = await shield.handle(new Request(endpoint), originFetch);
    expect(first.status).toBe(200);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(first.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(cache.size).toBe(1);
    expect(cache.putVaryValues).toEqual([null]);

    const storedEntry = await cache.match(new Request(cache.storedKeys[0]!));
    expect(storedEntry?.headers.get("vary")).toBeNull();
    expect(storedEntry?.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();

    const second = await shield.handle(new Request(endpoint), originFetch);
    expect(second.status).toBe(200);
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    expect(second.headers.get("vary")).toBeNull();
    expect(second.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(await second.json()).toEqual({ ok: true });
    expect(originFetch).toHaveBeenCalledTimes(1);
  });

  it("원점이 Vary: Accept-Encoding, *를 반환하면 공유·캐시하지 않고 매 요청 BYPASS한다", async () => {
    const endpoint = "https://www.toonstudio.cloud/api/titles?sort=popular&limit=8";
    const cache = createWorkerdEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const originFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": PUBLIC_CACHE_CONTROL,
        vary: "Accept-Encoding, *",
      },
    }));

    const first = await shield.handle(new Request(endpoint), originFetch);
    expect(first.status).toBe(200);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(first.headers.get("vary")).toBe("Accept-Encoding, *");
    expect(first.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(cache.size).toBe(0);

    const second = await shield.handle(new Request(endpoint), originFetch);
    expect(second.status).toBe(200);
    expect(second.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(second.headers.get("vary")).toBe("Accept-Encoding, *");
    expect(second.headers.get(ORIGINAL_VARY_HEADER)).toBeNull();
    expect(originFetch).toHaveBeenCalledTimes(2);
  });

  it("zero-copy 스냅샷에서 동시 다중 조회와 호출자 버퍼 변조 뒤에도 캐시 바이트가 손상되지 않고 content-encoding 응답을 보존한다", async () => {
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache });
    const payload = new Uint8Array([0x54, 0x53, 0x01, 0x02, 0x7f, 0x80, 0xfe, 0xff]);
    const endpoint = "https://www.toonstudio.cloud/api/catalog/brushes";
    const originFetch = vi.fn(async () => new Response(payload, {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": PUBLIC_CACHE_CONTROL,
      },
    }));

    const first = await shield.handle(new Request(endpoint), originFetch);
    expect(first.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    const firstBytes = new Uint8Array(await first.arrayBuffer());
    expect(firstBytes).toEqual(payload);
    firstBytes.fill(0);

    const concurrentHits = await Promise.all(
      Array.from({ length: 8 }, () => shield.handle(new Request(endpoint), originFetch)),
    );
    const buffers = await Promise.all(concurrentHits.map(async (res) => {
      expect(res.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
      return new Uint8Array(await res.arrayBuffer());
    }));
    for (const view of buffers) {
      expect(view).toEqual(payload);
      view.fill(0xaa);
    }

    const finalHit = await shield.handle(new Request(endpoint), originFetch);
    expect(new Uint8Array(await finalHit.arrayBuffer())).toEqual(payload);
    expect(originFetch).toHaveBeenCalledTimes(1);

    // content-encoding: br 응답이 shield.handle() 전체 경로(MISS→COALESCED→HIT)를 거쳐도 원본 압축 바이트를 보존한다.
    const rawCompressed = new Uint8Array([0x8b, 0x01, 0x80, 0x61, 0x62, 0x03]);
    const brEndpoint = "https://www.toonstudio.cloud/api/catalog/br-item";
    const brEntered = createGate();
    const brRelease = createGate();
    const brOrigin = vi.fn(async () => {
      brEntered.release();
      await brRelease.promise;
      return new Response(rawCompressed, {
        status: 200,
        headers: {
          "content-encoding": "br",
          "content-type": "application/json",
          "cache-control": PUBLIC_CACHE_CONTROL,
        },
        encodeBody: "manual",
      } as ResponseInit);
    });
    const brLeader = shield.handle(new Request(brEndpoint), brOrigin);
    await brEntered.promise;
    const brFollower = shield.handle(new Request(brEndpoint), brOrigin);
    brRelease.release();
    const [brMiss, brCoalesced] = await Promise.all([brLeader, brFollower]);
    const brHit = await shield.handle(new Request(brEndpoint), brOrigin);
    expect(brOrigin).toHaveBeenCalledTimes(1);
    expect(brMiss.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(brCoalesced.headers.get(EDGE_CACHE_HEADER)).toBe("COALESCED");
    expect(brHit.headers.get(EDGE_CACHE_HEADER)).toBe("HIT");
    for (const res of [brMiss, brCoalesced, brHit]) {
      expect(res.headers.get("content-encoding")).toBe("br");
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(rawCompressed);
    }
  });
});

describe("엣지 캐시 코얼레서 글로벌 inFlightBufferedBytes 워터마크", () => {
  it("기본 상한은 24 MiB이며 정상 미스 후 예약 바이트가 0으로 해제된다", async () => {
    expect(DEFAULT_MAX_INFLIGHT_BUFFERED_BYTES).toBe(24 * 1024 * 1024);
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({ cache, maxCacheableBytes: 4096, maxInFlightBufferedBytes: 8192 });
    const res = await shield.handle(
      new Request("https://www.toonstudio.cloud/api/home"),
      async () => new Response("ok", {
        status: 200,
        headers: { "content-length": "2", "cache-control": "public, max-age=60, s-maxage=60" },
      }),
    );
    expect(res.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(await res.text()).toBe("ok");
    expect(shield.getStats().inFlightBufferedBytes).toBe(0);
  });

  it("동시 미스 예약이 상한을 채우면 추가 미스는 스트리밍 BYPASS되고 SWR 재검증도 건너뛴다", async () => {
    let currentTime = 1_700_000_000_000;
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({
      cache,
      now: () => currentTime,
      maxCacheableBytes: 1024,
      maxInFlightBufferedBytes: 1024,
    });
    // 먼저 SWR 대상 엔트리를 캐시에 채운다.
    const staleKey = "https://www.toonstudio.cloud/api/ranking";
    await shield.handle(new Request(staleKey), async () => new Response("v1", {
      status: 200,
      headers: { "content-length": "2", "cache-control": "public, max-age=120, s-maxage=600" },
    }));
    currentTime += 601_000;

    // 진행 중 본문 읽기를 붙잡아 1024B 전량을 예약 상태로 고정한다.
    const bodyGate = createGate();
    const bodyStarted = createGate();
    const slowBody = new ReadableStream<Uint8Array>({
      async start(controller) {
        bodyStarted.release();
        await bodyGate.promise;
        controller.enqueue(new Uint8Array(1024));
        controller.close();
      },
    });
    const slowUrl = "https://www.toonstudio.cloud/api/titles?sort=popular&limit=8";
    const slowOrigin = vi.fn(async () => new Response(slowBody, {
      status: 200,
      headers: { "content-length": "1024", "cache-control": "public, max-age=60, s-maxage=60" },
    }));
    const slowPromise = shield.handle(new Request(slowUrl), slowOrigin);
    await bodyStarted.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shield.getStats().inFlightBufferedBytes).toBe(1024);

    // 다른 키 미스 -> 스트리밍 BYPASS (originFetch 즉시 1회 호출, 버퍼 예약 증가 없음)
    const overflowUrl = "https://www.toonstudio.cloud/api/explore";
    const overflowOrigin = vi.fn(async () => new Response("streamed", { status: 200 }));
    const overflowRes = await shield.handle(new Request(overflowUrl), overflowOrigin);
    expect(overflowRes.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(await overflowRes.text()).toBe("streamed");
    expect(overflowOrigin).toHaveBeenCalledTimes(1);

    // 만료 직후 SWR 엔트리 -> STALE 반환하되 재검증은 건너뜀(origin 호출 0회)
    const revalidateOrigin = vi.fn(async () => new Response("v2", { status: 200 }));
    const bgTasks: Promise<unknown>[] = [];
    const staleRes = await shield.handle(new Request(staleKey), revalidateOrigin, {
      waitUntil: (p) => { bgTasks.push(p); },
    });
    expect(staleRes.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(bgTasks).toHaveLength(0);
    expect(revalidateOrigin).toHaveBeenCalledTimes(0);

    bodyGate.release();
    const slowRes = await slowPromise;
    expect(slowRes.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(shield.getStats().inFlightBufferedBytes).toBe(0);
  });

  it.each([503, 429])(
    "버퍼 예약 상한 포화 중 원점이 %i를 반환해도 유효한 stale-if-error 백업을 반환한다",
    async (errorStatus) => {
      let currentTime = 1_700_000_000_000;
      const shield = createEdgeApiCacheCoalescer({
        cache: createMemoryEdgeCache(),
        now: () => currentTime,
        maxCacheableBytes: 1024,
        maxInFlightBufferedBytes: 1024,
      });

      const staleKey = "https://www.toonstudio.cloud/api/ranking";
      await shield.handle(new Request(staleKey), async () => new Response("v1", {
        status: 200,
        headers: { "content-length": "2", "cache-control": "public, max-age=120, s-maxage=600" },
      }));
      // /api/ranking: edge fresh 300s + SWR 1800s 만료 이후 stale-if-error(86400s) 유효 구간
      currentTime += 2_200_000;

      const bodyGate = createGate();
      const bodyStarted = createGate();
      const slowBody = new ReadableStream<Uint8Array>({
        async start(controller) {
          bodyStarted.release();
          await bodyGate.promise;
          controller.enqueue(new Uint8Array(1024));
          controller.close();
        },
      });
      const slowPromise = shield.handle(
        new Request("https://www.toonstudio.cloud/api/titles?sort=popular&limit=8"),
        async () => new Response(slowBody, {
          status: 200,
          headers: { "content-length": "1024", "cache-control": "public, max-age=60, s-maxage=60" },
        }),
      );
      await bodyStarted.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(shield.getStats().inFlightBufferedBytes).toBe(1024);

      let errorBodyCancelled = false;
      const errorBody = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("origin-error"));
          controller.close();
        },
        cancel() {
          errorBodyCancelled = true;
        },
      });
      const fallbackOrigin = vi.fn(async () => new Response(errorBody, { status: errorStatus }));
      const fallbackRes = await shield.handle(new Request(staleKey), fallbackOrigin);
      expect(fallbackRes.status).toBe(200);
      expect(fallbackRes.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
      expect(fallbackRes.headers.get(EDGE_FALLBACK_HEADER)).toBe("stale-if-error");
      expect(await fallbackRes.text()).toBe("v1");
      expect(fallbackOrigin).toHaveBeenCalledTimes(1);
      expect(errorBodyCancelled).toBe(true);
      expect(shield.getStats().inFlightBufferedBytes).toBe(1024);

      const uncachedOrigin = vi.fn(async () => new Response("no-backup", { status: errorStatus }));
      const uncachedRes = await shield.handle(
        new Request("https://www.toonstudio.cloud/api/explore"),
        uncachedOrigin,
      );
      expect(uncachedRes.status).toBe(errorStatus);
      expect(uncachedRes.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
      expect(await uncachedRes.text()).toBe("no-backup");
      expect(uncachedOrigin).toHaveBeenCalledTimes(1);

      bodyGate.release();
      const slowRes = await slowPromise;
      expect(slowRes.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
      expect(shield.getStats().inFlightBufferedBytes).toBe(0);
    },
  );

  it("크기가 확인되지 않은 본문도 전체를 기다리지 않고 원본 바이트를 이어서 전달한다", async () => {
    const shield = createEdgeApiCacheCoalescer({ cache: createMemoryEdgeCache(), maxCacheableBytes: 4, maxInFlightBufferedBytes: 8 });
    const tail = createGate();
    let reads = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        reads++;
        if (reads === 1) controller.enqueue(new Uint8Array([1, 2, 3]));
        else if (reads === 2) controller.enqueue(new Uint8Array([4, 5]));
        else { await tail.promise; controller.enqueue(new Uint8Array([6])); controller.close(); }
      },
    }, { highWaterMark: 0 });
    const response = await shield.handle(new Request("https://www.toonstudio.cloud/api/home"), async () => new Response(body, {
      headers: { "cache-control": "public, max-age=60, s-maxage=60" },
    }));
    expect(response.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    expect(reads).toBe(2);
    expect(shield.getStats().inFlightBufferedBytes).toBe(4);
    tail.release();
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shield.getStats().inFlightBufferedBytes).toBe(0);
  });

  it("실제 수신 바이트가 예약량보다 커지면 완료 전 예약량도 늘어난다", async () => {
    const shield = createEdgeApiCacheCoalescer({ cache: createMemoryEdgeCache(), maxCacheableBytes: 8, maxInFlightBufferedBytes: 8 });
    const waiting = createGate();
    const finish = createGate();
    let first = true;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (first) { first = false; controller.enqueue(new Uint8Array([1, 2, 3])); }
        else { waiting.release(); await finish.promise; controller.close(); }
      },
    }, { highWaterMark: 0 });
    const pending = shield.handle(new Request("https://www.toonstudio.cloud/api/home"), async () => new Response(body, {
      headers: { "content-length": "1", "cache-control": "public, max-age=60, s-maxage=60" },
    }));
    await waiting.promise;
    try { expect(shield.getStats().inFlightBufferedBytes).toBe(3); }
    finally { finish.release(); }
    const response = await pending;
    expect(response.headers.get(EDGE_CACHE_HEADER)).toBe("MISS");
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3]);
    expect(shield.getStats().inFlightBufferedBytes).toBe(0);
  });

  it("스트리밍 전환 뒤 소비자가 취소하면 원점 본문과 예약량을 해제한다", async () => {
    const shield = createEdgeApiCacheCoalescer({ cache: createMemoryEdgeCache(), maxCacheableBytes: 4, maxInFlightBufferedBytes: 8 });
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array([1, 2, 3])); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const response = await shield.handle(new Request("https://www.toonstudio.cloud/api/home"), async () => new Response(body, {
      headers: { "cache-control": "public, max-age=60, s-maxage=60" },
    }));
    expect(response.headers.get(EDGE_CACHE_HEADER)).toBe("BYPASS");
    await response.body?.cancel();
    expect(cancelled).toBe(true);
    expect(shield.getStats().inFlightBufferedBytes).toBe(0);
  });

  it("SWR 갱신의 본문이 캐시 한도를 넘으면 중단하고 기존 응답을 보존한다", async () => {
    let time = 1_700_000_000_000;
    const shield = createEdgeApiCacheCoalescer({ cache: createMemoryEdgeCache(), now: () => time, maxCacheableBytes: 4, maxInFlightBufferedBytes: 8 });
    const url = "https://www.toonstudio.cloud/api/ranking";
    const headers = { "cache-control": "public, max-age=120, s-maxage=600" };
    await shield.handle(new Request(url), async () => new Response("v1", { headers }));
    time += 601_000;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array([1, 2, 3])); },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const jobs: Promise<unknown>[] = [];
    const actual = await shield.handle(new Request(url), async () => new Response(body, { headers }), {
      waitUntil: (job) => { jobs.push(job); },
    });
    expect(actual.headers.get(EDGE_CACHE_HEADER)).toBe("STALE");
    expect(await actual.text()).toBe("v1");
    await Promise.all(jobs);
    expect(jobs).toHaveLength(1);
    expect(cancelled).toBe(true);
    expect(shield.getStats()).toEqual({ inFlightMisses: 0, inFlightRevalidations: 0, inFlightBufferedBytes: 0 });
  });

  it("본문 스트림 예외 후에도 inFlightBufferedBytes가 0으로 복구된다", async () => {
    const cache = createMemoryEdgeCache();
    const shield = createEdgeApiCacheCoalescer({
      cache,
      maxCacheableBytes: 1024,
      maxInFlightBufferedBytes: 1024,
    });
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("boom"));
      },
    });
    await expect(
      shield.handle(new Request("https://www.toonstudio.cloud/api/home"), async () => new Response(broken, {
        status: 200,
        headers: { "content-length": "512", "cache-control": "public, max-age=60, s-maxage=60" },
      })),
    ).rejects.toThrow("boom");
    expect(shield.getStats().inFlightBufferedBytes).toBe(0);
    expect(shield.getStats().inFlightMisses).toBe(0);
  });
});
