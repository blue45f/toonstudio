import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  API_LANES,
  API_LANE_HEADER,
  CORE_BYPASS_CACHE_CONTROL,
  EDGE_CACHE_HEADER,
  EDGE_FALLBACK_HEADER,
  buildCanonicalEdgeCacheKey,
  buildEdgeSingleflightKey,
  buildPublicCacheControl,
  classifyApiLane,
  evaluateStaleIfErrorWindow,
  isEdgeCacheablePublicRead,
} from "./edge-api-lane-router.mjs";
import {
  EDGE_CACHE_STATUS,
  createEdgeApiCacheCoalescer,
  createMemoryEdgeCache,
} from "./edge-cache-coalescer.mjs";

const BASE = "https://www.toonstudio.cloud";

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("classifyApiLane — 목적별 4-Lane 분류", () => {
  it("익명 공개 읽기 GET/HEAD 경로를 명시적 s-maxage·SWR·stale-if-error 정책과 함께 edge-public-read로 분류한다", () => {
    const cases = [
      ["/api/studio/ai/modes", 60, 900, 300, 86400, "studio-ai-modes"],
      ["/api/studio-ai/openai-assist/status", 60, 900, 300, 86400, "studio-ai-openai-status"],
      ["/api/studio/ai/free-quota-status", 30, 120, null, 3600, "studio-ai-free-quota-status"],
      ["/api/catalog/brushes?genre=webtoon", 120, 3600, 600, 86400, "catalog"],
      ["/api/rankings/weekly", 60, 1800, 300, 86400, "rankings"],
      ["/api/ranking?axis=popular&type=all", 60, 1800, 300, 86400, "rankings"],
      ["/api/home", 60, 1800, 300, 86400, "discovery"],
      ["/api/explore?genre=fantasy", 60, 1800, 300, 86400, "discovery"],
      ["/api/calendar", 60, 3600, 600, 86400, "discovery"],
      ["/api/tags", 120, 3600, 900, 86400, "discovery"],
      ["/api/authors/kim-artist", 120, 3600, 600, 86400, "authors"],
      ["/api/titles/sample-title", 120, 3600, 600, 86400, "titles"],
      ["/api/insights", 60, 3600, 600, 86400, "discovery"],
      ["/api/kmas/references?q=sample", 300, 3600, 1800, 86400, "kmas-references"],
      ["/api/creator/users?limit=10", 30, 300, 120, 3600, "creator-users"],
      ["/api/creator/challenges", 60, 600, 300, 86400, "creator-challenges"],
      ["/api/creator/challenges/weekly-1", 60, 600, 300, 86400, "creator-challenges"],
      ["/api/learning/youtube/search?q=webtoon", 300, 1800, 600, 86400, "learning-youtube-search"],
      ["/api/integrations/developer-manifest", 300, 600, 300, 86400, "integration-developer-manifest"],
      ["/api/ip-governance/titles/hwasan-return/trust-seal", 60, 600, 300, 86400, "ip-governance-trust-seal"],
      ["/api/creator-resources/providers", 300, 3600, 1800, 604800, "creator-resources"],
      ["/api/search?q=webtoon", 30, 900, 180, 3600, "search"],
      ["/api/cover?u=https%3A%2F%2Fcdn.example%2Fa.jpg", 3600, 604800, 86400, 604800, "discovery"],
      ["/api/health/live", 10, 30, null, null, "health-live"],
    ];

    for (const [path, ttlSeconds, swrSeconds, sMaxAgeSeconds, staleIfErrorSeconds, routeKey] of cases) {
      const result = classifyApiLane(new Request(`${BASE}${path}`));
      assert.equal(result.lane, API_LANES.EDGE_PUBLIC_READ, path);
      assert.equal(result.cacheable, true, path);
      assert.equal(result.ttlSeconds, ttlSeconds, path);
      assert.equal(result.swrSeconds, swrSeconds, path);
      assert.equal(result.sMaxAgeSeconds, sMaxAgeSeconds, path);
      assert.equal(result.staleIfErrorSeconds, staleIfErrorSeconds, path);
      assert.equal(result.routeKey, routeKey, path);
      assert.equal(
        result.cacheControl,
        buildPublicCacheControl(ttlSeconds, swrSeconds, sMaxAgeSeconds, staleIfErrorSeconds),
        path,
      );
    }

    const headCatalog = classifyApiLane(new Request(`${BASE}/api/catalog/packs`, { method: "HEAD" }));
    assert.equal(headCatalog.lane, API_LANES.EDGE_PUBLIC_READ);
    assert.equal(headCatalog.cacheable, true);
  });

  it("AI 추론·창작 보조 경로를 edge-ai-assist로 격리하고 캐시를 우회한다", () => {
    const paths = [
      ["POST", "/api/studio-ai/openai-assist", { authorization: "Bearer token" }],
      ["POST", "/api/studio/ai/generate", { cookie: "sid=1" }],
      ["POST", "/api/studio/ai/director", {}],
      ["GET", "/api/studio-ai/jobs/job-42", {}],
    ];

    for (const [method, path, headers] of paths) {
      const result = classifyApiLane(new Request(`${BASE}${path}`, { method, headers }));
      assert.equal(result.lane, API_LANES.EDGE_AI_ASSIST, `${method} ${path}`);
      assert.equal(result.cacheable, false, `${method} ${path}`);
      assert.equal(result.cacheControl, CORE_BYPASS_CACHE_CONTROL, `${method} ${path}`);
    }
  });

  it("실시간 협업 시그널링 경로를 realtime-do 레인으로 분류한다", () => {
    const paths = [
      ["GET", "/api/realtime/rooms/room-1"],
      ["POST", "/api/realtime/signal"],
      ["GET", "/ws/collab/room-1"],
      ["GET", "/api/studio-live/session"],
      ["GET", "/socket.io/"],
      ["GET", "/studio-live"],
      ["GET", "/studio-live-collab"],
    ];

    for (const [method, path] of paths) {
      const result = classifyApiLane(new Request(`${BASE}${path}`, { method }));
      assert.equal(result.lane, API_LANES.REALTIME_DO, `${method} ${path}`);
      assert.equal(result.cacheable, false, `${method} ${path}`);
      assert.equal(result.cacheControl, CORE_BYPASS_CACHE_CONTROL, `${method} ${path}`);
    }
  });

  it("인증·변경·결제·관리자·개인 경로와 비정상 입력은 항상 core-stateful-onpod로 닫는다", () => {
    const cases = [
      new Request(`${BASE}/api/auth/session`),
      new Request(`${BASE}/api/billing/checkout`, { method: "POST" }),
      new Request(`${BASE}/api/admin/users`),
      new Request(`${BASE}/api/me`),
      new Request(`${BASE}/api/projects/proj-1`, { method: "DELETE" }),
      new Request(`${BASE}/api/catalog/brushes`, { method: "POST" }),
      new Request(`${BASE}/api/rankings/weekly`, { method: "PUT" }),
      new Request(`${BASE}/api/studio/ai/modes`, { method: "PATCH" }),
      new Request(`${BASE}/api/health/ready`),
      new Request(`${BASE}/api/config`),
      new Request(`${BASE}/api/catalog/ingest`),
      new Request(`${BASE}/api/studio/ai/billing/usage`),
      new Request(`${BASE}/api/production/operation-policy`),
      new Request(`${BASE}/api/titles/sample-work/reviews`),
      new Request(`${BASE}/api/titles/sample-work/reviews/reply`),
      new Request(`${BASE}/api/authors/kim-artist/works`),
      new Request(`${BASE}/api/creator-resources/search?provider=neis&q=school`),
      new Request(`${BASE}/api/creator/users/user-1/profile`),
      new Request(`${BASE}/api/creator/feed/following`),
      new Request(`${BASE}/api/creator/challenges/weekly-1/entries`),
      new Request(`${BASE}/api/integrations/catalog`),
      new Request(`${BASE}/api/ip-governance/titles/hwasan-return/audit`),
      new Request(`${BASE}/api/creator/marketplace/resources/res-1`),
      new Request(`${BASE}/api/creator/marketplace/resources/mine`),
      new Request(`${BASE}/api/creator/marketplace/resources/mine/drafts`),
      new Request(`${BASE}/api/creator/marketplace/resources/moderation`),
      new Request(`${BASE}/api/creator/marketplace/resources/moderation/queue`),
      new Request(`${BASE}/api/creator/marketplace/resources/identity`),
      new Request(`${BASE}/api/creator/marketplace/resources/identity/a/b`),
      new Request(`${BASE}/api/creator/marketplace/resources/history`),
      new Request(`${BASE}/api/creator/marketplace/resources/history/a/b`),
      new Request(`${BASE}/api/creator/marketplace/resources/550e8400-e29b-41d4-a716-446655440000/download`),
      new Request(`${BASE}/api/creator/marketplace/library`),
      new Request(`${BASE}/api/community/posts?mine=true`),
      new Request(`${BASE}/api/community/posts?mine=1`),
      new Request(`${BASE}/api/community/posts?mine=yes`),
      new Request(`${BASE}/api/community/posts?MINE=TRUE`),
      new Request(`${BASE}/api/community/cafes?mine=true`),
      new Request(`${BASE}/api/community/posts/post-1`),
      new Request(`${BASE}/api/community/cafes/cafe-1`),
      new Request(`${BASE}/api/studio-ecosystem/plaza/parties/party-1/starter-kit`),
      new Request(`${BASE}/api/studio-ecosystem/plaza/trust-badges/record`),
      new Request(`${BASE}/api/education/lti/launch`),
      new Request(`${BASE}/api/education/lti/jwks/extra`),
    ];

    for (const request of cases) {
      const result = classifyApiLane(request);
      assert.equal(result.lane, API_LANES.CORE_STATEFUL_ONPOD, `${request.method} ${request.url}`);
      assert.equal(result.cacheable, false);
      assert.equal(result.cacheControl, CORE_BYPASS_CACHE_CONTROL);
    }

    assert.equal(classifyApiLane(null).lane, API_LANES.CORE_STATEFUL_ONPOD);
    assert.equal(classifyApiLane({ url: "not-a-valid-url", headers: new Headers() }).cacheable, false);
  });

  it("긴 후행 슬래시 경로도 선형 시간으로 정규화한다", () => {
    const flood = "/".repeat(50_000);
    const started = performance.now();
    const result = classifyApiLane(new Request(`${BASE}/api/catalog/items${flood}`));
    assert.equal(result.lane, API_LANES.EDGE_PUBLIC_READ);
    assert.ok(performance.now() - started < 200);
  });
});

describe("isEdgeCacheablePublicRead — 100% fail-closed 캐시 자격 가드", () => {
  const okPublicResponse = () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  it("익명 공개 GET/HEAD + 안전한 200 응답만 허용한다", () => {
    assert.equal(
      isEdgeCacheablePublicRead(new Request(`${BASE}/api/catalog/items`), okPublicResponse()),
      true,
    );
    assert.equal(
      isEdgeCacheablePublicRead(new Request(`${BASE}/api/studio/ai/modes`, { method: "HEAD" }), okPublicResponse()),
      true,
    );
  });

  it("인증·쿠키·세션 헤더나 비-GET/HEAD 메서드가 하나라도 있으면 무조건 거부한다", () => {
    const blockedRequests = [
      new Request(`${BASE}/api/catalog/items`, { headers: { Authorization: "Bearer secret" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { Cookie: "session=user-a" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { "X-Session-Token": "tok-1" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { "Proxy-Authorization": "Basic abc" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { "X-User-Id": "u-1" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { "X-Admin-Key": "k-1" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { "X-Csrf-Token": "csrf" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { Cookie: "" } }),
      new Request(`${BASE}/api/studio/ai/free-quota-status`, { headers: { Cookie: "sid=u1" } }),
      new Request(`${BASE}/api/catalog/items`, { method: "POST" }),
      new Request(`${BASE}/api/catalog/items`, { method: "PUT" }),
      new Request(`${BASE}/api/catalog/items`, { method: "PATCH" }),
      new Request(`${BASE}/api/catalog/items`, { method: "DELETE" }),
      new Request(`${BASE}/api/catalog/items`, { method: "OPTIONS" }),
      new Request(`${BASE}/api/catalog/items`, { headers: { Range: "bytes=0-10" } }),
      new Request(`${BASE}/api/catalog/items`, { headers: { Upgrade: "websocket" } }),
    ];

    for (const request of blockedRequests) {
      assert.equal(isEdgeCacheablePublicRead(request, okPublicResponse()), false);
    }
  });

  it("Set-Cookie, private/no-store/no-cache, Vary 민감 헤더, 비-200 응답은 무조건 거부한다", () => {
    const publicRequest = new Request(`${BASE}/api/catalog/items`);
    const blockedResponses = [
      null,
      undefined,
      new Response("ok", { status: 200, headers: { "Set-Cookie": "sid=abc; HttpOnly" } }),
      new Response("ok", { status: 200, headers: { "Cache-Control": "private, max-age=60" } }),
      new Response("ok", { status: 200, headers: { "Cache-Control": "no-store" } }),
      new Response("ok", { status: 200, headers: { "Cache-Control": "no-cache" } }),
      new Response("ok", { status: 200, headers: { "Cache-Control": "public, max-age=0" } }),
      new Response("ok", { status: 200, headers: { "Cache-Control": "public, s-maxage=0" } }),
      new Response("ok", { status: 200, headers: { Pragma: "no-cache" } }),
      new Response("ok", { status: 200, headers: { Vary: "Cookie" } }),
      new Response("ok", { status: 200, headers: { Vary: "Accept-Encoding, Authorization" } }),
      new Response("ok", { status: 200, headers: { Vary: "*" } }),
      new Response("ok", { status: 200, headers: { "WWW-Authenticate": "Bearer" } }),
      new Response("created", { status: 201 }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 304 }),
      new Response("not found", { status: 404 }),
      new Response("error", { status: 500 }),
      new Response("unavailable", { status: 503 }),
    ];

    for (const response of blockedResponses) {
      assert.equal(isEdgeCacheablePublicRead(publicRequest, response), false);
    }
  });
});

describe("createEdgeApiCacheCoalescer — Singleflight·SWR·보안 격리 증명", () => {
  it("동시 50건의 공개 카탈로그·AI 모드 GET 미스를 정확히 1건의 원점 호출로 병합한다", async () => {
    const cache = createMemoryEdgeCache();
    let currentTime = 1_700_000_000_000;
    const coalescer = createEdgeApiCacheCoalescer({ cache, now: () => currentTime });

    for (const [label, urls] of [
      [
        "catalog",
        Array.from({ length: 50 }, (_, index) =>
          index % 2 === 0
            ? `${BASE}/api/catalog/brushes?page=1&sort=popular`
            : `${BASE}/api/catalog/brushes?sort=popular&page=1`),
      ],
      [
        "studio-ai-modes",
        Array.from({ length: 50 }, () => `${BASE}/api/studio/ai/modes`),
      ],
    ]) {
      let originCalls = 0;
      const gate = createDeferred();
      const originFetch = async () => {
        originCalls += 1;
        await gate.promise;
        return new Response(JSON.stringify({ label, rev: originCalls }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      };

      const pending = urls.map((url) => coalescer.handle(new Request(url), originFetch));
      // 50건이 모두 진입한 뒤 원점 응답을 한 번에 해제한다.
      await Promise.resolve();
      gate.resolve();

      const responses = await Promise.all(pending);
      assert.equal(originCalls, 1, `${label}: origin must be fetched exactly once`);
      assert.equal(coalescer.getStats().inFlightMisses, 0, `${label}: singleflight map must clean up`);

      const statuses = responses.map((response) => response.headers.get(EDGE_CACHE_HEADER));
      assert.equal(statuses.filter((status) => status === EDGE_CACHE_STATUS.MISS).length, 1, label);
      assert.equal(statuses.filter((status) => status === EDGE_CACHE_STATUS.COALESCED).length, 49, label);

      for (const response of responses) {
        assert.equal(response.status, 200);
        assert.equal(response.headers.get(API_LANE_HEADER), API_LANES.EDGE_PUBLIC_READ);
        assert.deepEqual(await response.json(), { label, rev: 1 });
      }

      // 직후 51번째 요청은 원점 호출 없이 즉시 HIT 되어야 한다.
      currentTime += 5_000;
      const hitResponse = await coalescer.handle(new Request(urls[0]), originFetch);
      assert.equal(originCalls, 1);
      assert.equal(hitResponse.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
      assert.equal(hitResponse.headers.get("age"), "5");
      assert.deepEqual(await hitResponse.json(), { label, rev: 1 });
    }
  });

  it("Singleflight 원점 오류가 발생하면 모든 대기자가 오류를 받고 맵을 깨끗이 정리한다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache });
    let originCalls = 0;
    const gate = createDeferred();

    const failingFetch = async () => {
      originCalls += 1;
      await gate.promise;
      throw new Error("onpod upstream timeout");
    };

    const requests = Array.from({ length: 10 }, () =>
      coalescer.handle(new Request(`${BASE}/api/rankings/daily`), failingFetch));
    await Promise.resolve();
    gate.reject(new Error("onpod upstream timeout"));

    const settled = await Promise.allSettled(requests);
    assert.equal(originCalls, 1);
    assert.equal(settled.every((item) => item.status === "rejected"), true);
    assert.equal(coalescer.getStats().inFlightMisses, 0);
    assert.equal(cache.size, 0);

    // 정리 후 후속 요청은 정상 복구되어야 한다.
    const recovered = await coalescer.handle(
      new Request(`${BASE}/api/rankings/daily`),
      async () => new Response(JSON.stringify({ recovered: true }), { status: 200 }),
    );
    assert.equal(recovered.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.deepEqual(await recovered.json(), { recovered: true });
  });

  it("SWR 구간에서는 즉시 STALE 응답을 반환하고 ctx.waitUntil로 백그라운드 갱신을 정확히 1건만 실행한다", async () => {
    const cache = createMemoryEdgeCache();
    let currentTime = 1_700_000_000_000;
    const coalescer = createEdgeApiCacheCoalescer({ cache, now: () => currentTime });

    let originCalls = 0;
    let deferredRefresh = null;
    const originFetch = async () => {
      originCalls += 1;
      if (originCalls === 1) {
        return new Response(JSON.stringify({ version: 1 }), { status: 200 });
      }
      if (originCalls === 2) {
        deferredRefresh = createDeferred();
        return deferredRefresh.promise;
      }
      return new Response(JSON.stringify({ version: originCalls }), { status: 200 });
    };

    const url = `${BASE}/api/studio/ai/modes`; // max-age 60s, s-maxage 300s, SWR 900s (Rust PUBLIC_ASSIST_CACHE 정합)
    const waitUntilPromises = [];
    const ctx = { waitUntil: (promise) => { waitUntilPromises.push(promise); } };

    // 1. t=0: 초기 MISS
    const first = await coalescer.handle(new Request(url), originFetch, ctx);
    assert.equal(first.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.deepEqual(await first.json(), { version: 1 });
    assert.equal(originCalls, 1);
    assert.equal(waitUntilPromises.length, 0);

    // 2. t=299s: s-maxage(300s) 내부 -> HIT
    currentTime += 299_000;
    const fresh = await coalescer.handle(new Request(url), originFetch, ctx);
    assert.equal(fresh.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
    assert.equal(originCalls, 1);
    assert.equal(waitUntilPromises.length, 0);

    // 3. t=301s: s-maxage 초과, SWR 창 내부 -> 동시 5건 모두 즉시 STALE 반환, 백그라운드 갱신은 1건만!
    currentTime += 2_000;
    const staleResponses = await Promise.all(
      Array.from({ length: 5 }, () => coalescer.handle(new Request(url), originFetch, ctx)),
    );
    assert.equal(originCalls, 2);
    assert.equal(waitUntilPromises.length, 1);
    assert.equal(coalescer.getStats().inFlightRevalidations, 1);

    for (const response of staleResponses) {
      assert.equal(response.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE);
      assert.equal(response.headers.get(API_LANE_HEADER), API_LANES.EDGE_PUBLIC_READ);
      assert.deepEqual(await response.json(), { version: 1 });
    }

    // 4. 백그라운드 갱신 완료 후 다음 요청은 version 2로 HIT!
    deferredRefresh.resolve(new Response(JSON.stringify({ version: 2 }), { status: 200 }));
    await Promise.all(waitUntilPromises);
    assert.equal(coalescer.getStats().inFlightRevalidations, 0);

    currentTime += 1_000;
    const refreshedHit = await coalescer.handle(new Request(url), originFetch, ctx);
    assert.equal(refreshedHit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
    assert.deepEqual(await refreshedHit.json(), { version: 2 });
    assert.equal(originCalls, 2);

    // 5. s-maxage(300s) + SWR(900s) 모두 지난 뒤에는 만료되어 동기 MISS로 원점 재조회!
    currentTime += 1_300_000;
    const expiredMiss = await coalescer.handle(new Request(url), originFetch, ctx);
    assert.equal(expiredMiss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.deepEqual(await expiredMiss.json(), { version: 3 });
    assert.equal(originCalls, 3);
  });

  it("인증·쿠키·POST·Set-Cookie·private 응답은 캐시를 절대 우회해 사용자 간 캐시 유출이 0건임을 증명한다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache });
    let originCalls = 0;

    // 1. 인증된 사용자 A, B 요청은 절대 캐시에 저장되지 않고 각자 원점에서 응답을 받는다.
    const authFetch = async (request) => {
      originCalls += 1;
      return new Response(JSON.stringify({
        cookie: request.headers.get("cookie"),
        auth: request.headers.get("authorization"),
        call: originCalls,
      }), { status: 200 });
    };

    const userA = await coalescer.handle(
      new Request(`${BASE}/api/catalog/brushes`, { headers: { Cookie: "sid=user-A" } }),
      authFetch,
    );
    const userB = await coalescer.handle(
      new Request(`${BASE}/api/catalog/brushes`, { headers: { Cookie: "sid=user-B" } }),
      authFetch,
    );
    assert.equal(userA.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
    assert.equal(userB.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
    assert.equal(userA.headers.get("cache-control"), CORE_BYPASS_CACHE_CONTROL);
    assert.equal(userB.headers.get("cache-control"), CORE_BYPASS_CACHE_CONTROL);
    assert.equal(cache.size, 0);
    assert.deepEqual(await userA.json(), { cookie: "sid=user-A", auth: null, call: 1 });
    assert.deepEqual(await userB.json(), { cookie: "sid=user-B", auth: null, call: 2 });

    // 2. 익명 캐시가 채워진 뒤에도 Authorization/X-Session-Token 요청은 캐시 HIT 없이 BYPASS한다.
    const anonMiss = await coalescer.handle(
      new Request(`${BASE}/api/catalog/brushes`),
      async () => new Response(JSON.stringify({ scope: "public" }), { status: 200 }),
    );
    assert.equal(anonMiss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.equal(cache.size, 1);

    const authBypassAfterWarm = await coalescer.handle(
      new Request(`${BASE}/api/catalog/brushes`, { headers: { "X-Session-Token": "user-c-token" } }),
      authFetch,
    );
    assert.equal(authBypassAfterWarm.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
    assert.equal(authBypassAfterWarm.headers.get(API_LANE_HEADER), API_LANES.CORE_STATEFUL_ONPOD);
    assert.equal(originCalls, 3);

    // 3. 원점이 Set-Cookie 또는 private 응답을 반환하면 캐시하지 않으며 대기자에게도 절대 공유하지 않는다.
    let setCookieCalls = 0;
    const setCookieGate = createDeferred();
    const setCookieFetch = async () => {
      setCookieCalls += 1;
      const ticket = setCookieCalls;
      if (ticket === 1) await setCookieGate.promise;
      return new Response(JSON.stringify({ ticket }), {
        status: 200,
        headers: {
          "Set-Cookie": `sid=ticket-${ticket}; HttpOnly`,
          "Cache-Control": "private, no-store",
        },
      });
    };

    const setCookieUrl = `${BASE}/api/rankings/private-accident`;
    const concurrentPrivate = [
      coalescer.handle(new Request(setCookieUrl), setCookieFetch),
      coalescer.handle(new Request(setCookieUrl), setCookieFetch),
      coalescer.handle(new Request(setCookieUrl), setCookieFetch),
    ];
    await Promise.resolve();
    setCookieGate.resolve();
    const privateResponses = await Promise.all(concurrentPrivate);

    assert.equal(setCookieCalls, 3);
    const tickets = new Set();
    for (const response of privateResponses) {
      assert.equal(response.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
      tickets.add((await response.json()).ticket);
    }
    assert.equal(tickets.size, 3, "each waiter must receive its own response, never another user's Set-Cookie");
    assert.equal(await cache.match(new Request(setCookieUrl)), undefined);
  });

  it("원시 Map 주입 캐시와 HEAD 요청, 정규화 캐시 키가 결정적으로 동작한다", async () => {
    const rawMap = new Map();
    const coalescer = createEdgeApiCacheCoalescer({ cache: rawMap });
    let originCalls = 0;

    // 1. 콜드 HEAD는 GET 캐시 키를 빈 본문으로 오염시키지 않는다.
    const coldHead = await coalescer.handle(
      new Request(`${BASE}/api/catalog/packs`, { method: "HEAD" }),
      async () => {
        originCalls += 1;
        return new Response(null, { status: 200, headers: { "x-origin": "head" } });
      },
    );
    assert.equal(coldHead.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.equal(coldHead.body, null);
    assert.equal(rawMap.size, 0);

    // 2. GET이 캐시를 채운 뒤에는 쿼리 순서가 다른 GET과 HEAD 모두 HIT 된다.
    const warmGet = await coalescer.handle(
      new Request(`${BASE}/api/catalog/packs?b=2&a=1`),
      async () => {
        originCalls += 1;
        return new Response(JSON.stringify({ packs: [1, 2] }), { status: 200 });
      },
    );
    assert.equal(warmGet.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.equal(rawMap.size, 1);
    assert.equal(
      buildCanonicalEdgeCacheKey(new Request(`${BASE}/api/catalog/packs?b=2&a=1#frag`)),
      `${BASE}/api/catalog/packs?a=1&b=2`,
    );

    for (let index = 0; index < 20; index += 1) {
      const hit = await coalescer.handle(
        new Request(`${BASE}/api/catalog/packs?a=1&b=2`),
        async () => { throw new Error("must not reach origin on cache hit"); },
      );
      assert.equal(hit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
      assert.deepEqual(await hit.json(), { packs: [1, 2] });
    }

    const warmHead = await coalescer.handle(
      new Request(`${BASE}/api/catalog/packs?a=1&b=2`, { method: "HEAD" }),
      async () => { throw new Error("must not reach origin on HEAD hit"); },
    );
    assert.equal(warmHead.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
    assert.equal(warmHead.body, null);
    assert.equal(originCalls, 2);
  });

  it("SWR 백그라운드 갱신이 실패하거나 Set-Cookie를 반환해도 STALE 응답을 보호하고 캐시를 오염시키지 않는다", async () => {
    const cache = createMemoryEdgeCache();
    let currentTime = 1_700_000_000_000;
    const coalescer = createEdgeApiCacheCoalescer({ cache, now: () => currentTime });

    let call = 0;
    const originFetch = async () => {
      call += 1;
      if (call === 1) return new Response(JSON.stringify({ version: 1 }), { status: 200 });
      if (call === 2) throw new Error("temporary network failure");
      return new Response(JSON.stringify({ version: 3 }), {
        status: 200,
        headers: { "Set-Cookie": "sid=poison" },
      });
    };

    const url = `${BASE}/api/studio-ai/openai-assist/status`; // max-age 60s, s-maxage 300s, SWR 900s (Rust PUBLIC_ASSIST_CACHE 정합)
    const first = await coalescer.handle(new Request(url), originFetch);
    assert.equal(first.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);

    // SWR 구간에서 네트워크 오류 발생 -> STALE은 정상 응답되고 재검증 상태도 정리된다.
    currentTime += 305_000;
    const wait1 = [];
    const stale1 = await coalescer.handle(new Request(url), originFetch, { waitUntil: (p) => wait1.push(p) });
    assert.equal(stale1.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE);
    assert.deepEqual(await stale1.json(), { version: 1 });
    await Promise.all(wait1);
    assert.equal(coalescer.getStats().inFlightRevalidations, 0);

    // 다음 SWR 갱신이 Set-Cookie를 반환해도 캐시를 덮어쓰지 않는다.
    currentTime += 5_000;
    const wait2 = [];
    const stale2 = await coalescer.handle(new Request(url), originFetch, { waitUntil: (p) => wait2.push(p) });
    assert.equal(stale2.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE);
    await Promise.all(wait2);
    assert.equal(coalescer.getStats().inFlightRevalidations, 0);

    const stillClean = await cache.match(new Request(url));
    assert.deepEqual(await stillClean.json(), { version: 1 });
  });

  it("비-200 오류 폭주를 1건으로 흡수하되 캐시하지 않으며, 초과 크기·비캐시 레인·caches.default를 정확히 처리한다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache, maxCacheableBytes: 16 });

    // 1. 동시 10건 503 오류: 원점은 1건만 호출하고 캐시에 저장하지 않는다.
    let errCalls = 0;
    const errGate = createDeferred();
    const errPending = Array.from({ length: 10 }, () =>
      coalescer.handle(new Request(`${BASE}/api/rankings/storm`), async () => {
        errCalls += 1;
        await errGate.promise;
        return new Response("upstream busy", { status: 503 });
      }));
    await Promise.resolve();
    errGate.resolve();
    const errResponses = await Promise.all(errPending);
    assert.equal(errCalls, 1);
    assert.equal(cache.size, 0);
    for (const response of errResponses) {
      assert.equal(response.status, 503);
      assert.equal(response.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
    }

    // 2. maxCacheableBytes 초과 응답은 캐시하지 않고 BYPASS로 전달한다.
    const oversized = await coalescer.handle(
      new Request(`${BASE}/api/catalog/large`),
      async () => new Response("0123456789abcdefghijklmnopqrstuvwxyz", { status: 200 }),
    );
    assert.equal(oversized.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
    assert.equal(cache.size, 0);

    // 3. AI-assist / realtime-do / core-stateful-onpod 레인은 BYPASS + private, no-store 헤더를 붙인다.
    const aiRes = await coalescer.handle(
      new Request(`${BASE}/api/studio-ai/openai-assist`, { method: "POST", body: "{}" }),
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    assert.equal(aiRes.headers.get(API_LANE_HEADER), API_LANES.EDGE_AI_ASSIST);
    assert.equal(aiRes.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);
    assert.equal(aiRes.headers.get("cache-control"), CORE_BYPASS_CACHE_CONTROL);

    const rtRes = await coalescer.handle(
      new Request(`${BASE}/api/realtime/rooms/r1`),
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    assert.equal(rtRes.headers.get(API_LANE_HEADER), API_LANES.REALTIME_DO);
    assert.equal(rtRes.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS);

    // 4. globalThis.caches.default 자동 감지 호환성 확인.
    const defaultStore = createMemoryEdgeCache();
    const previousCaches = globalThis.caches;
    Object.defineProperty(globalThis, "caches", {
      value: { default: defaultStore },
      configurable: true,
      writable: true,
    });
    try {
      const autoCoalescer = createEdgeApiCacheCoalescer();
      const miss = await autoCoalescer.handle(
        new Request(`${BASE}/api/studio/ai/free-quota-status`),
        async () => new Response(JSON.stringify({ remaining: 5 }), { status: 200 }),
      );
      assert.equal(miss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
      const hit = await autoCoalescer.handle(
        new Request(`${BASE}/api/studio/ai/free-quota-status`),
        async () => { throw new Error("should hit caches.default"); },
      );
      assert.equal(hit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
      assert.deepEqual(await hit.json(), { remaining: 5 });
    } finally {
      Object.defineProperty(globalThis, "caches", {
        value: previousCaches,
        configurable: true,
        writable: true,
      });
    }
  });

  it("/api/cover는 Accept 협상 변형별로 캐시·Singleflight를 분리하고 no-store 및 미반영 Vary 응답은 동시 공유하지 않는다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache });
    const coverUrl = `${BASE}/api/cover?url=https%3A%2F%2Fcdn.example.com%2Fa.jpg`;

    // 1. AVIF와 JPEG 동시 요청이 서로 다른 Singleflight/캐시 버킷으로 분리된다.
    let coverCalls = 0;
    const gate = createDeferred();
    const coverOrigin = async (req) => {
      coverCalls += 1;
      const accept = req.headers.get("accept") ?? "";
      const isAvif = accept.includes("image/avif");
      await gate.promise;
      return new Response(isAvif ? "AVIF-BYTES" : "JPEG-BYTES", {
        status: 200,
        headers: { "content-type": isAvif ? "image/avif" : "image/jpeg", vary: "Accept" },
      });
    };

    const avif1 = coalescer.handle(new Request(coverUrl, { headers: { Accept: "image/avif,image/webp,*/*" } }), coverOrigin);
    const avif2 = coalescer.handle(new Request(coverUrl, { headers: { Accept: "image/avif,*/*" } }), coverOrigin);
    const jpeg1 = coalescer.handle(new Request(coverUrl, { headers: { Accept: "image/jpeg,*/*" } }), coverOrigin);
    await Promise.resolve();
    gate.resolve();
    const [rAvif1, rAvif2, rJpeg1] = await Promise.all([avif1, avif2, jpeg1]);
    assert.equal(coverCalls, 2);
    assert.equal(await rAvif1.text(), "AVIF-BYTES");
    assert.equal(await rAvif2.text(), "AVIF-BYTES");
    assert.equal(rAvif2.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.COALESCED);
    assert.equal(await rJpeg1.text(), "JPEG-BYTES");
    assert.equal(rJpeg1.headers.get("content-type"), "image/jpeg");

    // 캐시 HIT에서도 AVIF와 JPEG가 섞이지 않는다.
    const jpegHit = await coalescer.handle(
      new Request(coverUrl, { headers: { Accept: "image/jpeg" } }),
      async () => { throw new Error("JPEG cache should hit without origin"); },
    );
    assert.equal(jpegHit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
    assert.equal(await jpegHit.text(), "JPEG-BYTES");

    // 2. 원점이 Cache-Control: no-store를 반환하면 동시 대기자에게 절대 공유하지 않는다.
    let noStoreCalls = 0;
    const noStoreGate = createDeferred();
    const noStoreUrl = `${BASE}/api/rankings/live-no-store`;
    const noStoreOrigin = async () => {
      noStoreCalls += 1;
      const n = noStoreCalls;
      if (n === 1) await noStoreGate.promise;
      return new Response(JSON.stringify({ n }), { status: 200, headers: { "Cache-Control": "no-store" } });
    };
    const nsPending = [
      coalescer.handle(new Request(noStoreUrl), noStoreOrigin),
      coalescer.handle(new Request(noStoreUrl), noStoreOrigin),
    ];
    await Promise.resolve();
    noStoreGate.resolve();
    const nsResults = await Promise.all(nsPending);
    assert.equal(noStoreCalls, 2);
    assert.deepEqual(new Set(await Promise.all(nsResults.map(async (r) => (await r.json()).n))), new Set([1, 2]));
    assert.equal(await cache.match(new Request(noStoreUrl)), undefined);

    // 3. /api/cover 외 경로가 Vary: Accept를 반환하면 캐시·공유하지 않고 fail-closed 우회한다.
    let varyCalls = 0;
    const varyGate = createDeferred();
    const varyUrl = `${BASE}/api/public/format-negotiated`;
    const varyOrigin = async (req) => {
      varyCalls += 1;
      if (varyCalls === 1) await varyGate.promise;
      return new Response(req.headers.get("accept") ?? "none", { status: 200, headers: { Vary: "Accept" } });
    };
    const vPending = [
      coalescer.handle(new Request(varyUrl, { headers: { Accept: "application/json" } }), varyOrigin),
      coalescer.handle(new Request(varyUrl, { headers: { Accept: "text/plain" } }), varyOrigin),
    ];
    await Promise.resolve();
    varyGate.resolve();
    const [v1, v2] = await Promise.all(vPending);
    assert.equal(varyCalls, 2);
    assert.equal(await v1.text(), "application/json");
    assert.equal(await v2.text(), "text/plain");
    assert.equal(await cache.match(new Request(varyUrl)), undefined);
  });

  it("SWR 만료 이후에도 stale-if-error 구간에서는 원점 503·오류 시 마지막 정상 캐시로 무중단 응답한다", async () => {
    const cache = createMemoryEdgeCache();
    let currentTime = 1_700_000_000_000;
    const coalescer = createEdgeApiCacheCoalescer({ cache, now: () => currentTime });
    const homeUrl = `${BASE}/api/home`; // s-maxage 300s, swr 1800s, stale-if-error 86400s

    // 1. t=0: 초기 MISS로 캐시 적재
    const initial = await coalescer.handle(
      new Request(homeUrl),
      async () => new Response(JSON.stringify({ snapshot: "live-v1" }), { status: 200 }),
    );
    assert.equal(initial.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS);
    assert.deepEqual(await initial.json(), { snapshot: "live-v1" });

    // 2. t=290s: s-maxage(300s) 내부 -> 원점 미호출 HIT (브라우저 max-age=60s를 넘겨도 엣지가 흡수)
    currentTime += 290_000;
    const edgeHit = await coalescer.handle(
      new Request(homeUrl),
      async () => { throw new Error("must stay on edge within s-maxage"); },
    );
    assert.equal(edgeHit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
    assert.deepEqual(await edgeHit.json(), { snapshot: "live-v1" });

    // 3. t=2500s: s-maxage(300s)+SWR(1800s)=2100s 경과, stale-if-error(86400s) 내부에서 원점 503 -> STALE 생존
    currentTime += 2_210_000;
    const survived503 = await coalescer.handle(
      new Request(homeUrl),
      async () => new Response("onpod sleeping", { status: 503 }),
    );
    assert.equal(survived503.status, 200);
    assert.equal(survived503.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE);
    assert.equal(survived503.headers.get(EDGE_FALLBACK_HEADER), "stale-if-error");
    assert.deepEqual(await survived503.json(), { snapshot: "live-v1" });

    // 4. 같은 구간에서 원점 네트워크 예외 발생 시에도 STALE 생존
    const survivedThrow = await coalescer.handle(
      new Request(homeUrl),
      async () => { throw new Error("upstream connection reset"); },
    );
    assert.equal(survivedThrow.status, 200);
    assert.equal(survivedThrow.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE);
    assert.equal(survivedThrow.headers.get(EDGE_FALLBACK_HEADER), "stale-if-error");
    assert.deepEqual(await survivedThrow.json(), { snapshot: "live-v1" });
  });

  it("공개 카탈로그 경로(/api/home·ranking·explore·tags·calendar·titles/*)는 익명 요청을 캐시(MISS→HIT)하고 인증·외부 Origin은 BYPASS한다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache });
    const publicPaths = [
      "/api/home",
      "/api/ranking",
      "/api/explore",
      "/api/tags",
      "/api/calendar",
      "/api/titles/sample-work",
    ];

    for (const path of publicPaths) {
      let originCalls = 0;
      const originFetch = async () => {
        originCalls += 1;
        // 신규 Core API(max-age=30, s-maxage=120, Vary: Origin, Accept-Encoding) 및
        // 롤링 배포 중 구 Core API(max-age=0, s-maxage=30, Vary: Origin, Cookie, Authorization, X-User-Id, Accept-Encoding) 모두 검증
        const rollingLegacy = path === "/api/home";
        return new Response(JSON.stringify({ path, call: originCalls }), {
          status: 200,
          headers: rollingLegacy
            ? {
                "content-type": "application/json",
                "cache-control": "public, max-age=0, s-maxage=30",
                vary: "Origin, Cookie, Authorization, X-User-Id, Accept-Encoding",
              }
            : {
                "content-type": "application/json",
                "cache-control": "public, max-age=30, s-maxage=120, stale-while-revalidate=600",
                vary: "Origin, Accept-Encoding",
              },
        });
      };

      const first = await coalescer.handle(new Request(`${BASE}${path}`), originFetch);
      assert.equal(first.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS, `${path}: first must MISS & store`);
      assert.equal(originCalls, 1, path);

      const second = await coalescer.handle(new Request(`${BASE}${path}`), originFetch);
      assert.equal(second.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT, `${path}: second must HIT`);
      assert.equal(originCalls, 1, `${path}: origin must not be called on HIT`);

      // 동일 출처 Origin 헤더 포함 브라우저 요청도 안전하게 캐시 적중
      const sameOriginMiss = await coalescer.handle(
        new Request(`${BASE}${path}`, { headers: { Origin: BASE } }),
        originFetch,
      );
      assert.equal(sameOriginMiss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS, `${path}: same-origin MISS`);
      const sameOriginHit = await coalescer.handle(
        new Request(`${BASE}${path}`, { headers: { Origin: BASE } }),
        originFetch,
      );
      assert.equal(sameOriginHit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT, `${path}: same-origin HIT`);

      // 인증 헤더(Cookie / Authorization / X-User-Id) 포함 요청은 무조건 BYPASS
      for (const authHeaders of [
        { Cookie: "sid=member-1" },
        { Authorization: "Bearer secret" },
        { "X-User-Id": "user-1" },
      ]) {
        const authed = await coalescer.handle(
          new Request(`${BASE}${path}`, { headers: authHeaders }),
          originFetch,
        );
        assert.equal(authed.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS, `${path}: auth must BYPASS`);
        assert.equal(authed.headers.get("cache-control"), CORE_BYPASS_CACHE_CONTROL, path);
      }

      // 외부 Origin 헤더는 Vary: Origin 응답을 공유 캐시에 넣지 않고 BYPASS(CORS 유출 방지)
      const crossOrigin = await coalescer.handle(
        new Request(`${BASE}${path}`, { headers: { Origin: "https://untrusted.example" } }),
        originFetch,
      );
      assert.equal(crossOrigin.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS, `${path}: foreign origin must BYPASS`);
    }
  });

  it("선두 요청이 도중에 취소(abort)되어도 병합 중인 팔로워의 원점 요청과 캐시 저장은 중단되지 않는다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache });
    let releaseOrigin;
    const originReady = new Promise((resolve) => { releaseOrigin = resolve; });
    let seenSignalAbortedAtFinish = true;

    const leaderController = new AbortController();
    const leaderPromise = coalescer.handle(
      new Request(`${BASE}/api/titles?page=1`, { signal: leaderController.signal }),
      async (req) => {
        await originReady;
        seenSignalAbortedAtFinish = Boolean(req.signal?.aborted);
        return new Response(JSON.stringify({ items: ["w1"] }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "cache-control": "public, max-age=30, s-maxage=120",
          },
        });
      },
    );

    const followerPromise = coalescer.handle(
      new Request(`${BASE}/api/titles?page=1`),
      async () => {
        throw new Error("must coalesce into singleflight instead of calling origin twice");
      },
    );

    leaderController.abort(new DOMException("Client tab closed", "AbortError"));
    releaseOrigin();

    const [, followerResponse] = await Promise.all([leaderPromise, followerPromise]);
    assert.equal(seenSignalAbortedAtFinish, false);
    assert.equal(followerResponse.status, 200);
    assert.equal(followerResponse.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.COALESCED);
    assert.deepEqual(await followerResponse.json(), { items: ["w1"] });
    const cachedHit = await coalescer.handle(new Request(`${BASE}/api/titles?page=1`), async () => {
      throw new Error("cache should be populated");
    });
    assert.equal(cachedHit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT);
  });
});

describe("엣지 Singleflight·경로 우회 차단·stale-if-error 경계 검증", () => {
  it("경로 역탐색·인코딩 우회·중복 슬래시·신규 민감 헤더는 fail-closed로 core-stateful-onpod에 격리한다", () => {
    const bypassRequests = [
      new Request(`${BASE}/api/catalog/%2e%2e/auth/session`),
      new Request(`${BASE}/api/rankings/%2e/personal`),
      new Request(`${BASE}/api/catalog/%2fadmin%2fusers`),
      new Request(`${BASE}/api/catalog//items`),
      new Request(`${BASE}/api/catalog/personal`),
      new Request(`${BASE}/api/rankings/personal`),
      new Request(`${BASE}/api/titles/purchase/item-1`),
      new Request(`${BASE}/api/health/capabilities`),
      new Request(`${BASE}/api/payment/webhook`),
      new Request(`${BASE}/api/sessions/current`),
      new Request(`${BASE}/api/catalog/brushes`, { headers: { "CF-Access-Jwt-Assertion": "jwt-1" } }),
      new Request(`${BASE}/api/rankings/weekly`, { headers: { "X-Api-Key": "secret-key" } }),
      new Request(`${BASE}/api/home`, { headers: { "X-Id-Token": "oidc-token" } }),
    ];

    for (const req of bypassRequests) {
      const classified = classifyApiLane(req);
      assert.equal(classified.lane, API_LANES.CORE_STATEFUL_ONPOD, req.url);
      assert.equal(classified.cacheable, false, req.url);
      assert.equal(classified.cacheControl, CORE_BYPASS_CACHE_CONTROL, req.url);
      assert.equal(buildEdgeSingleflightKey(req), null, `singleflight must stay disabled for ${req.url}`);
    }
  });

  it("공개 카탈로그·랭킹은 정규화된 Singleflight 키와 stale-if-error 폴백 창을 갖고, 4xx 및 민감 경로는 폴백을 거부한다", () => {
    const catalogReqA = new Request(`${BASE}/api/catalog/brushes?sort=popular&page=1`);
    const catalogReqB = new Request(`${BASE}/api/catalog/brushes?page=1&sort=popular`);
    const keyA = buildEdgeSingleflightKey(catalogReqA);
    const keyB = buildEdgeSingleflightKey(catalogReqB);
    assert.ok(keyA);
    assert.deepEqual(keyA, keyB);
    assert.equal(keyA.routeKey, "catalog");

    const catalogClass = classifyApiLane(catalogReqA);
    const storedAtMs = 1_780_000_000_000;
    const withinWindow = evaluateStaleIfErrorWindow(catalogClass, {
      storedAtMs,
      nowMs: storedAtMs + 10_000 * 1000,
      upstreamStatus: 503,
    });
    assert.equal(withinWindow.eligible, true);
    assert.equal(withinWindow.fallbackHeaderValue, "stale-if-error");
    assert.equal(withinWindow.cacheHeaderValue, "STALE");

    const onClient404 = evaluateStaleIfErrorWindow(catalogClass, {
      storedAtMs,
      nowMs: storedAtMs + 10_000 * 1000,
      upstreamStatus: 404,
    });
    assert.equal(onClient404.eligible, false);
    assert.equal(onClient404.reason, "non-transient-upstream-status");

    const readyClass = classifyApiLane(new Request(`${BASE}/api/health/ready`));
    const onReadyFail = evaluateStaleIfErrorWindow(readyClass, {
      storedAtMs,
      nowMs: storedAtMs + 10_000,
      upstreamStatus: 503,
    });
    assert.equal(onReadyFail.eligible, false);
    assert.equal(onReadyFail.reason, "non-cacheable-lane");
  });

  it("동시 100건의 공개 랭킹·카탈로그 폭주에서도 Singleflight 1회 호출 후 장애 시 stale-if-error로 버틴다", async () => {
    let now = 2_000_000;
    let originCalls = 0;
    let mode = "healthy";

    const cache = createMemoryEdgeCache();
    const rankedCoalescer = createEdgeApiCacheCoalescer({ cache, now: () => now });

    const originFetch = async () => {
      originCalls += 1;
      if (mode === "outage") {
        return new Response(JSON.stringify({ error: "ORIGIN_DOWN" }), { status: 503 });
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(JSON.stringify({ ranking: ["top-1", "top-2"] }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=1800, stale-if-error=86400",
        },
      });
    };

    const storm = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        rankedCoalescer.handle(
          new Request(
            i % 2 === 0
              ? `${BASE}/api/rankings/weekly?tab=all&tag=action`
              : `${BASE}/api/rankings/weekly?tag=action&tab=all`,
          ),
          originFetch,
        ),
      ),
    );
    assert.equal(originCalls, 1);
    for (const res of storm) {
      assert.equal(res.status, 200);
    }

    now += 2_400 * 1000; // s-maxage(300)+SWR(1800)=2100s 경과, stale-if-error(86400s) 내부
    mode = "outage";
    const failoverRes = await rankedCoalescer.handle(
      new Request(`${BASE}/api/rankings/weekly?tag=action&tab=all`),
      originFetch,
    );
    assert.equal(failoverRes.status, 200);
    assert.equal(failoverRes.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE);
    assert.equal(failoverRes.headers.get(EDGE_FALLBACK_HEADER), "stale-if-error");
  });

  it("원점 429 과부하 응답은 공개 읽기 stale-if-error 백업을 허용하고 403/404는 계속 거부한다", () => {
    const storedAtMs = 5_000_000;
    const catalogClass = classifyApiLane(new Request(`${BASE}/api/catalog/popular`));
    const on429 = evaluateStaleIfErrorWindow(catalogClass, {
      storedAtMs,
      nowMs: storedAtMs + 600 * 1000,
      upstreamStatus: 429,
    });
    assert.equal(on429.eligible, true);
    assert.equal(on429.fallbackHeaderValue, "stale-if-error");

    const on403 = evaluateStaleIfErrorWindow(catalogClass, {
      storedAtMs,
      nowMs: storedAtMs + 600 * 1000,
      upstreamStatus: 403,
    });
    assert.equal(on403.eligible, false);
    assert.equal(on403.reason, "non-transient-upstream-status");
  });
});

describe("Rust 네이티브 공개 읽기 엣지 캐시 실드 확장 및 비공개 형제 경로 fail-closed 검증", () => {
  const expandedPublicReadCases = [
    ["/api/fortune/capabilities", 60, 1800, 300, 86400, "fortune-capabilities"],
    ["/api/fortune/calendar?month=2026-12", 60, 1800, 300, 86400, "fortune-calendar"],
    ["/api/fortune/special-days?month=2026-12&category=holidays", 60, 1800, 300, 86400, "fortune-special-days"],
    ["/api/fortune/horoscope?sign=aries&period=daily", 60, 1800, 300, 86400, "fortune-horoscope"],
    ["/api/legal/policies", 300, 1800, 300, 86400, "legal-policies"],
    ["/api/legal/policies/privacy-policy", 300, 1800, 300, 86400, "legal-policies"],
    ["/api/legal/policies/terms-of-service", 300, 1800, 300, 86400, "legal-policies"],
    ["/api/studio-ai/status", 15, 120, 30, 3600, "studio-ai-status"],
    ["/api/studio-ai/3d/smart-broker/presets", 300, 3600, 1800, 86400, "studio-ai-3d-presets"],
    ["/api/studio-ai/motion/capabilities", 300, 3600, 1800, 86400, "studio-ai-motion-capabilities"],
    ["/api/studio-ai/3d/status", 60, 900, 300, 86400, "studio-ai-3d-status"],
    ["/api/studio-ai/inference/status", 60, 1800, 300, 86400, "studio-ai-inference-status"],
    ["/api/studio-ai/media/status", 60, 1800, 300, 86400, "studio-ai-media-status"],
    ["/api/studio/ai/scheduler-status", 15, 120, 30, 3600, "studio-ai-scheduler-status"],
    ["/api/studio-music/status", 15, 120, 30, 3600, "studio-music-status"],
    ["/api/research/status", 15, 120, 30, 3600, "research-status"],
    ["/api/community/boards", 120, 1800, 600, 86400, "community-boards"],
    ["/api/community/posts", 30, 300, 120, 86400, "community-posts"],
    ["/api/community/posts?mine=false&page=1", 30, 300, 120, 86400, "community-posts"],
    ["/api/community/posts?mine=0", 30, 300, 120, 86400, "community-posts"],
    ["/api/community/cafes", 30, 300, 120, 86400, "community-cafes"],
    ["/api/community/cafes?mine=false", 30, 300, 120, 86400, "community-cafes"],
    ["/api/creator/challenges/weekly-1", 60, 600, 300, 86400, "creator-challenges"],
    ["/api/learning/youtube/search?q=anatomy", 300, 1800, 600, 86400, "learning-youtube-search"],
    ["/api/studio-ecosystem/rbac/roles", 300, 3600, 1800, 86400, "studio-ecosystem-rbac-roles"],
    ["/api/creator/marketplace/resources", 30, 600, 180, 86400, "creator-marketplace-resources"],
    ["/api/creator/marketplace/resources/550e8400-e29b-41d4-a716-446655440000", 30, 600, 180, 86400, "creator-marketplace-resource-detail"],
    ["/api/creator/marketplace/resources/550E8400-E29B-41D4-A716-446655440000", 30, 600, 180, 86400, "creator-marketplace-resource-detail"],
    ["/api/creator/marketplace/resources/identity/brush-pack-01", 30, 600, 180, 86400, "creator-marketplace-resource-identity"],
    ["/api/creator/marketplace/resources/history/brush-pack-01", 30, 600, 180, 86400, "creator-marketplace-resource-history"],
    ["/api/studio-ecosystem/cafes/posts", 15, 180, 60, 86400, "studio-ecosystem-cafes-posts"],
    ["/api/studio-ecosystem/plaza/parties", 15, 300, 60, 3600, "studio-ecosystem-plaza-parties"],
    ["/api/studio-ecosystem/plaza/trust-badges", 15, 300, 60, 3600, "studio-ecosystem-plaza-trust-badges"],
    ["/api/studio-ecosystem/plaza/messages", 15, 180, 60, 86400, "studio-ecosystem-plaza-messages"],
    ["/api/studio-ecosystem/plaza/emotes", 15, 180, 60, 86400, "studio-ecosystem-plaza-emotes"],
    ["/api/education/lti/jwks", 300, 3600, 3600, 86400, "education-lti-jwks"],
  ];

  it("확장된 공개 읽기 GET/HEAD 경로는 명시적 s-maxage·SWR·stale-if-error 정책으로 edge-public-read에 분류된다", () => {
    for (const [path, ttlSeconds, swrSeconds, sMaxAgeSeconds, staleIfErrorSeconds, routeKey] of expandedPublicReadCases) {
      for (const method of ["GET", "HEAD"]) {
        const result = classifyApiLane(new Request(`${BASE}${path}`, { method }));
        assert.equal(result.lane, API_LANES.EDGE_PUBLIC_READ, `${method} ${path}`);
        assert.equal(result.cacheable, true, `${method} ${path}`);
        assert.equal(result.ttlSeconds, ttlSeconds, `${method} ${path}`);
        assert.equal(result.swrSeconds, swrSeconds, `${method} ${path}`);
        assert.equal(result.sMaxAgeSeconds, sMaxAgeSeconds, `${method} ${path}`);
        assert.equal(result.staleIfErrorSeconds, staleIfErrorSeconds, `${method} ${path}`);
        assert.equal(result.routeKey, routeKey, `${method} ${path}`);
        assert.equal(
          result.cacheControl,
          buildPublicCacheControl(ttlSeconds, swrSeconds, sMaxAgeSeconds, staleIfErrorSeconds),
          `${method} ${path}`,
        );
      }

      const key = buildEdgeSingleflightKey(new Request(`${BASE}${path}`));
      assert.ok(key, `singleflight key required for ${path}`);
      assert.equal(key.routeKey, routeKey, path);
    }

    // 쿼리 순서 정규화 검증
    assert.equal(
      buildCanonicalEdgeCacheKey(new Request(`${BASE}/api/fortune/horoscope?sign=aries&period=daily`)),
      buildCanonicalEdgeCacheKey(new Request(`${BASE}/api/fortune/horoscope?period=daily&sign=aries`)),
    );
    assert.equal(
      buildCanonicalEdgeCacheKey(new Request(`${BASE}/api/legal/policies///`)),
      `${BASE}/api/legal/policies`,
    );
    // 빈 후행 `?`·`#`가 캐시 키 및 Singleflight 키를 분할하지 않도록 정규화한다.
    const bareRanking = `${BASE}/api/ranking`;
    for (const variant of [
      `${BASE}/api/ranking`,
      `${BASE}/api/ranking?`,
      `${BASE}/api/ranking?#section`,
      `${BASE}/api/ranking#`,
      `${BASE}/api/ranking/?`,
    ]) {
      const req = new Request(variant);
      assert.equal(buildCanonicalEdgeCacheKey(req), bareRanking, variant);
      assert.equal(buildCanonicalEdgeCacheKey(req, new URL(variant)), bareRanking, `${variant} (parsedUrl)`);
    }
  });

  it("확장된 공개 읽기 경로가 다중 읽기 복제본 장애 전환·Singleflight·캐시 적중·stale-if-error까지 완주한다", async () => {
    const cache = createMemoryEdgeCache();
    let currentTime = 1_760_000_000_000;
    const coalescer = createEdgeApiCacheCoalescer({ cache, now: () => currentTime });
    const replicas = [
      "https://read-1.example.test",
      "https://read-2.example.test",
      "https://read-3.example.test",
    ];

    for (const [path, , swrSeconds, sMaxAgeSeconds] of expandedPublicReadCases) {
      let attemptLog = [];
      let allReplicasDown = false;
      const multiOriginFetch = async () => {
        for (const [index, origin] of replicas.entries()) {
          attemptLog.push(origin);
          if (allReplicasDown || index === 0) {
            if (index + 1 < replicas.length) continue;
            return new Response("replicas busy", { status: 503 });
          }
          return new Response(JSON.stringify({ path, origin }), {
            status: 200,
            headers: {
              "content-type": "application/json",
              "cache-control": "public, max-age=30, s-maxage=60",
            },
          });
        }
        return new Response("exhausted", { status: 503 });
      };

      // 1. 첫 번째 복제본 503 -> 두 번째 복제본으로 정상 전환 후 캐시 저장
      const miss = await coalescer.handle(new Request(`${BASE}${path}`), multiOriginFetch);
      assert.equal(miss.status, 200, path);
      assert.equal(miss.headers.get(API_LANE_HEADER), API_LANES.EDGE_PUBLIC_READ, path);
      assert.equal(miss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS, path);
      assert.deepEqual(attemptLog, [replicas[0], replicas[1]], path);
      assert.deepEqual(await miss.json(), { path, origin: replicas[1] }, path);

      // 2. s-maxage 이내 재요청은 원점 호출 0회 HIT
      attemptLog = [];
      const hit = await coalescer.handle(new Request(`${BASE}${path}`), multiOriginFetch);
      assert.equal(hit.status, 200, path);
      assert.equal(hit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT, path);
      assert.equal(attemptLog.length, 0, `${path}: cache HIT must not call origin`);

      // 3. s-maxage + SWR 경과 후 전 복제본 503 -> stale-if-error 생존
      currentTime += (sMaxAgeSeconds + swrSeconds + 5) * 1000;
      allReplicasDown = true;
      const survived = await coalescer.handle(new Request(`${BASE}${path}`), multiOriginFetch);
      assert.equal(survived.status, 200, path);
      assert.equal(survived.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.STALE, path);
      assert.equal(survived.headers.get(EDGE_FALLBACK_HEADER), "stale-if-error", path);
      assert.deepEqual(await survived.json(), { path, origin: replicas[1] }, path);
    }
  });

  it("인증 헤더·비-GET/HEAD 메서드·비공개 형제 경로는 절대 edge-public-read 캐시 레인에 진입하지 않는다", () => {
    // 1. 확장된 공개 경로라도 인증 헤더·세션 쿠키·비-GET/HEAD 메서드가 있으면 즉시 fail-closed 우회
    for (const [path] of expandedPublicReadCases) {
      const blockedVariants = [
        new Request(`${BASE}${path}`, { headers: { Authorization: "Bearer secret" } }),
        new Request(`${BASE}${path}`, { headers: { Cookie: "sid=member-1" } }),
        new Request(`${BASE}${path}`, { headers: { Cookie: "" } }),
        new Request(`${BASE}${path}`, { headers: { "X-Session-Token": "tok-1" } }),
        new Request(`${BASE}${path}`, { headers: { "X-Studio-3D-Provider-Key": "byok-3d-secret" } }),
        new Request(`${BASE}${path}`, { headers: { "X-Motion-Api-Key": "byok-motion-secret" } }),
        new Request(`${BASE}${path}`, { method: "POST", body: "{}" }),
        new Request(`${BASE}${path}`, { method: "PUT", body: "{}" }),
        new Request(`${BASE}${path}`, { method: "DELETE" }),
        new Request(`${BASE}${path}`, { method: "OPTIONS" }),
      ];

      for (const req of blockedVariants) {
        const result = classifyApiLane(req);
        assert.equal(result.lane, API_LANES.CORE_STATEFUL_ONPOD, `${req.method} ${path}`);
        assert.equal(result.cacheable, false, `${req.method} ${path}`);
        assert.equal(result.cacheControl, CORE_BYPASS_CACHE_CONTROL, `${req.method} ${path}`);
        assert.equal(buildEdgeSingleflightKey(req), null, `${req.method} ${path}`);
      }
    }

    // 2. 비공개 운세·협업·경력·개인 클라우드·관리자·멤버십 운영·실시간 티켓·비공개 상태 형제 경로
    const nonPublicSiblingRequests = [
      new Request(`${BASE}/api/fortune/used`, { method: "POST" }),
      new Request(`${BASE}/api/fortune/used`),
      new Request(`${BASE}/api/fortune/tarot`, { method: "POST" }),
      new Request(`${BASE}/api/fortune/tarot`),
      new Request(`${BASE}/api/fortune/prescription`, { method: "POST" }),
      new Request(`${BASE}/api/fortune/prescription`),
      new Request(`${BASE}/api/fortune/source/zodiac`, { method: "POST" }),
      new Request(`${BASE}/api/fortune/source/zodiac`),
      new Request(`${BASE}/api/fortune/today`),
      new Request(`${BASE}/api/collaborations/career`),
      new Request(`${BASE}/api/collaborations/career`, { method: "POST" }),
      new Request(`${BASE}/api/collaborations/career/me`),
      new Request(`${BASE}/api/collaborations/career/activity/me`),
      new Request(`${BASE}/api/collaborations/career/gallery`),
      new Request(`${BASE}/api/collaborations/career/gallery/`),
      new Request(`${BASE}/api/collaborations/career/gallery/private`),
      new Request(`${BASE}/api/collaborations/career-confirmations`),
      new Request(`${BASE}/api/collaborations/teams`),
      new Request(`${BASE}/api/collaborations/rooms`),
      new Request(`${BASE}/api/admin/workspaces/toonstudio`),
      new Request(`${BASE}/api/personal-cloud/status`),
      new Request(`${BASE}/api/personal-cloud/sync`, { method: "POST" }),
      new Request(`${BASE}/api/membership/operations/status`),
      new Request(`${BASE}/api/membership/operations/reconcile`, { method: "POST" }),
      new Request(`${BASE}/api/studio-realtime/tickets`),
      new Request(`${BASE}/api/studio-realtime/tickets`, { method: "POST" }),
      new Request(`${BASE}/api/legal/policies-internal`),
      new Request(`${BASE}/api/legal/policies/%2e%2e/admin`),
      new Request(`${BASE}/api/studio-music/generate`, { method: "POST" }),
      new Request(`${BASE}/api/research/brief`, { method: "POST" }),
      new Request(`${BASE}/api/community/posts?mine=true`),
      new Request(`${BASE}/api/community/posts?mine=1`),
      new Request(`${BASE}/api/community/posts?mine=yes`),
      new Request(`${BASE}/api/community/posts?mine=false&mine=true`),
      new Request(`${BASE}/api/community/cafes?mine=true`),
      new Request(`${BASE}/api/community/cafes?mine=1`),
      new Request(`${BASE}/api/community/posts`, { method: "POST", body: "{}" }),
      new Request(`${BASE}/api/community/cafes`, { method: "POST", body: "{}" }),
      new Request(`${BASE}/api/community/posts/post-1`),
      new Request(`${BASE}/api/community/cafes/cafe-1`),
      new Request(`${BASE}/api/community/boards/general`),
      new Request(`${BASE}/api/creator/marketplace/resources/mine`),
      new Request(`${BASE}/api/creator/marketplace/resources/mine/drafts`),
      new Request(`${BASE}/api/creator/marketplace/resources/moderation`),
      new Request(`${BASE}/api/creator/marketplace/resources/moderation/pending`),
      new Request(`${BASE}/api/creator/marketplace/resources/res-1`),
      new Request(`${BASE}/api/creator/marketplace/resources/identity`),
      new Request(`${BASE}/api/creator/marketplace/resources/identity/%2e%2e%2fmine`),
      new Request(`${BASE}/api/creator/marketplace/resources/identity/a/b`),
      new Request(`${BASE}/api/creator/marketplace/resources/history`),
      new Request(`${BASE}/api/creator/marketplace/resources/history/%2e%2e%2fmine`),
      new Request(`${BASE}/api/creator/marketplace/resources/history/a/b`),
      new Request(`${BASE}/api/creator/challenges/weekly-1/entries`),
      new Request(`${BASE}/api/studio-ecosystem/cafes/posts/post-1`),
      new Request(`${BASE}/api/studio-ecosystem/plaza/messages/msg-1`),
      new Request(`${BASE}/api/studio-ecosystem/plaza/emotes/emote-1`),
      new Request(`${BASE}/api/studio-ecosystem/rbac/assign`),
      new Request(`${BASE}/api/studio-ecosystem/rbac/assign`, { method: "POST", body: "{}" }),
      new Request(`${BASE}/api/studio-ecosystem/rbac/roles/editor`),
      new Request(`${BASE}/api/studio-ecosystem/events/stream`),
    ];

    for (const req of nonPublicSiblingRequests) {
      const result = classifyApiLane(req);
      assert.equal(result.lane, API_LANES.CORE_STATEFUL_ONPOD, `${req.method} ${req.url}`);
      assert.equal(result.cacheable, false, `${req.method} ${req.url}`);
      assert.equal(result.cacheControl, CORE_BYPASS_CACHE_CONTROL, `${req.method} ${req.url}`);
      assert.equal(buildEdgeSingleflightKey(req), null, `${req.method} ${req.url}`);
    }

    // AI 추론 형제 경로는 edge-ai-assist로 격리되며 절대 캐시되지 않는다.
    for (const nonCacheableAiReq of [
      new Request(`${BASE}/api/studio-ai/chat`, { method: "POST" }),
      new Request(`${BASE}/api/studio-ai/motion/catalog/balance`),
      new Request(`${BASE}/api/studio-ai/3d/jobs`),
      new Request(`${BASE}/api/studio-ai/3d/artifacts`),
    ]) {
      const aiRes = classifyApiLane(nonCacheableAiReq);
      assert.equal(aiRes.lane, API_LANES.EDGE_AI_ASSIST, nonCacheableAiReq.url);
      assert.equal(aiRes.cacheable, false, nonCacheableAiReq.url);
      assert.equal(aiRes.cacheControl, CORE_BYPASS_CACHE_CONTROL, nonCacheableAiReq.url);
      assert.equal(buildEdgeSingleflightKey(nonCacheableAiReq), null, nonCacheableAiReq.url);
    }

    // /api/organizations 하위 경로는 sensitive-core-route로 fail-closed 격리된다.
    for (const orgPath of ["/api/organizations", "/api/organizations/org-1/members"]) {
      const orgReq = new Request(`${BASE}${orgPath}`);
      const orgRes = classifyApiLane(orgReq);
      assert.equal(orgRes.lane, API_LANES.CORE_STATEFUL_ONPOD, orgPath);
      assert.equal(orgRes.cacheable, false, orgPath);
      assert.equal(orgRes.reason, "sensitive-core-route", orgPath);
      assert.equal(orgRes.cacheControl, CORE_BYPASS_CACHE_CONTROL, orgPath);
      assert.equal(buildEdgeSingleflightKey(orgReq), null, orgPath);
    }
  });

  it("BYOK 키 헤더(X-Studio-3D-Provider-Key, X-Motion-Api-Key) Vary는 익명 공개 캐시를 허용하되 키 포함 요청은 fail-closed BYPASS한다", async () => {
    const cases = [
      {
        path: "/api/studio-ai/3d/status",
        byokHeader: "X-Studio-3D-Provider-Key",
        vary: "Authorization, Cookie, X-User-Id, X-Studio-3D-Provider-Key",
      },
      {
        path: "/api/studio-ai/motion/capabilities",
        byokHeader: "X-Motion-Api-Key",
        vary: "Authorization, Cookie, X-User-Id, X-Motion-Api-Key",
      },
    ];

    for (const { path, byokHeader, vary } of cases) {
      const cache = createMemoryEdgeCache();
      const coalescer = createEdgeApiCacheCoalescer({ cache });
      let originCalls = 0;
      const originFetch = async (req) => {
        originCalls += 1;
        const hasKey = req.headers.has(byokHeader);
        return new Response(JSON.stringify({ keyed: hasKey, call: originCalls }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "cache-control": "public, max-age=60, s-maxage=300",
            vary,
          },
        });
      };

      const anonMiss = await coalescer.handle(new Request(`${BASE}${path}`), originFetch);
      assert.equal(anonMiss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS, path);
      assert.deepEqual(await anonMiss.json(), { keyed: false, call: 1 }, path);

      const anonHit = await coalescer.handle(new Request(`${BASE}${path}`), originFetch);
      assert.equal(anonHit.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT, path);
      assert.equal(originCalls, 1, `${path}: anonymous HIT must not call origin`);

      const keyed = await coalescer.handle(
        new Request(`${BASE}${path}`, { headers: { [byokHeader]: "secret-user-key" } }),
        originFetch,
      );
      assert.equal(keyed.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS, `${path} (${byokHeader})`);
      assert.equal(keyed.headers.get("cache-control"), CORE_BYPASS_CACHE_CONTROL, `${path} (${byokHeader})`);
      assert.deepEqual(await keyed.json(), { keyed: true, call: 2 }, path);
      assert.equal(originCalls, 2, path);

      // 키 포함 요청 이후에도 익명 공유 캐시는 오염되지 않고 HIT을 유지한다.
      const anonHitAfter = await coalescer.handle(new Request(`${BASE}${path}`), originFetch);
      assert.equal(anonHitAfter.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.HIT, path);
      assert.deepEqual(await anonHitAfter.json(), { keyed: false, call: 1 }, path);
      assert.equal(originCalls, 2, path);
    }
  });

  it("커뮤니티 ?mine=true 질의는 인증 헤더 없이도 personal-query-param 사유로 캐시를 우회한다", async () => {
    const cache = createMemoryEdgeCache();
    const coalescer = createEdgeApiCacheCoalescer({ cache });
    let originCalls = 0;

    for (const basePath of ["/api/community/posts", "/api/community/cafes"]) {
      const anonMiss = await coalescer.handle(
        new Request(`${BASE}${basePath}`),
        async () => {
          originCalls += 1;
          return new Response(JSON.stringify({ scope: "public", call: originCalls }), { status: 200 });
        },
      );
      assert.equal(anonMiss.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.MISS, basePath);

      for (const truthyMine of ["true", "1", "yes", "TRUE", "custom"]) {
        const mineReq = new Request(`${BASE}${basePath}?mine=${truthyMine}`);
        const classified = classifyApiLane(mineReq);
        assert.equal(classified.lane, API_LANES.CORE_STATEFUL_ONPOD, `${basePath}?mine=${truthyMine}`);
        assert.equal(classified.cacheable, false, `${basePath}?mine=${truthyMine}`);
        assert.equal(classified.reason, "personal-query-param", `${basePath}?mine=${truthyMine}`);

        const mineRes = await coalescer.handle(mineReq, async () => {
          originCalls += 1;
          return new Response(JSON.stringify({ scope: "mine", call: originCalls }), { status: 200 });
        });
        assert.equal(mineRes.headers.get(EDGE_CACHE_HEADER), EDGE_CACHE_STATUS.BYPASS, `${basePath}?mine=${truthyMine}`);
        assert.equal(mineRes.headers.get("cache-control"), CORE_BYPASS_CACHE_CONTROL);
      }
    }
  });

  it("대소문자·퍼센트 인코딩·비정상 이스케이프 우회 시도를 모두 정규화 후 fail-closed로 차단한다", () => {
    const validMixedCaseTitle = classifyApiLane(new Request(`${BASE}/api/titles/Webtoon-1`));
    assert.equal(validMixedCaseTitle.lane, API_LANES.EDGE_PUBLIC_READ);
    assert.equal(validMixedCaseTitle.cacheable, true);
    assert.equal(validMixedCaseTitle.routeKey, "titles");

    const realtimeUpper = classifyApiLane(new Request(`${BASE}/api/REALTIME/rooms/room-1`));
    assert.equal(realtimeUpper.lane, API_LANES.REALTIME_DO);
    assert.equal(realtimeUpper.cacheable, false);

    const bypassVectors = [
      "/api/titles/Purchase",
      "/api/titles/%70urchase",
      "/api/titles/Entitlements",
      "/api/catalog/Personal",
      "/api/catalog/%70ersonal",
      "/api/catalog/Bookmarks",
      "/api/catalog/Admin",
      "/api/ranking/Personal",
      "/api/rankings/%70ersonal",
      "/api/creator/marketplace/resources/MINE",
      "/api/creator/marketplace/resources/%6dine",
      "/api/titles/%ZZ",
      "/api/titles/%E0%A4%A",
      "/api/catalog/%252e%252e/admin",
      "/api/titles/a%00b",
      "/api/titles/a%5cb",
      "/api/titles/a..b",
      "/api/community/POSTS?mine=true",
      "/api/community/%70osts?mine=true",
    ];

    for (const path of bypassVectors) {
      const req = new Request(`${BASE}${path}`);
      const classified = classifyApiLane(req);
      assert.equal(classified.lane, API_LANES.CORE_STATEFUL_ONPOD, path);
      assert.equal(classified.cacheable, false, path);
      assert.equal(classified.cacheControl, CORE_BYPASS_CACHE_CONTROL, path);
      assert.equal(buildEdgeSingleflightKey(req), null, `singleflight must stay disabled for ${path}`);
    }
  });
});
