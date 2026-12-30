/**
 * 엣지 공개 읽기용 Singleflight(진행 중 요청 병합기) + Stale-While-Revalidate 캐시 실드.
 *
 * 동일한 공개 GET 캐시 미스가 동시에 N건 들어와도 서울 `onpod` 원점 호출은 정확히 1건으로
 * 합치고(1 MISS + N-1 COALESCED), 만료 직후 SWR 구간에서는 즉시 `STALE` 응답을 돌려준 뒤
 * `ctx.waitUntil`을 통해 백그라운드 갱신을 1건만 수행한다.
 */
import {
  API_LANE_HEADER,
  CORE_BYPASS_CACHE_CONTROL,
  EDGE_CACHE_HEADER,
  EDGE_FALLBACK_HEADER,
  buildCanonicalEdgeCacheKey,
  buildPublicCacheControl,
  classifyApiLane,
  hasExplicitPublicSharedCacheOptIn,
  hasPrivateOrAuthResponseHeaders,
  isEdgeCacheablePublicRead,
} from "./edge-api-lane-router.mjs";
import { negotiateImageFormat } from "./edge-image-negotiator.mjs";

export const EDGE_CACHE_STATUS = Object.freeze({
  HIT: "HIT",
  STALE: "STALE",
  COALESCED: "COALESCED",
  MISS: "MISS",
  BYPASS: "BYPASS",
});

export const DEFAULT_MAX_CACHEABLE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_MAX_INFLIGHT_BUFFERED_BYTES = 24 * 1024 * 1024;

const STORED_AT_HEADER = "x-toonstudio-cache-stored-at";
const FRESH_UNTIL_HEADER = "x-toonstudio-cache-fresh-until";
const STALE_UNTIL_HEADER = "x-toonstudio-cache-stale-until";
const STALE_IF_ERROR_UNTIL_HEADER = "x-toonstudio-cache-stale-if-error-until";
const ORIGINAL_VARY_HEADER = "x-toonstudio-cache-original-vary";
const INTERNAL_HEADERS = Object.freeze([
  STORED_AT_HEADER,
  FRESH_UNTIL_HEADER,
  STALE_UNTIL_HEADER,
  STALE_IF_ERROR_UNTIL_HEADER,
  ORIGINAL_VARY_HEADER,
]);
const STALE_IF_ERROR_STATUSES = Object.freeze(new Set([429, 500, 502, 503, 504]));
const INTERNAL_ACCEPT_VARIANT_PARAM = "__ts_edge_accept_variant";
const INTERNAL_ORIGIN_VARIANT_PARAM = "__ts_edge_origin_variant";
const ACCEPT_NEGOTIATED_PATHS = Object.freeze(new Set(["/api/cover"]));
const ANONYMOUS_PUBLIC_OPT_IN_VARY_TOKENS = Object.freeze(new Set([
  "cookie",
  "authorization",
  "x-user-id",
  "x-studio-3d-provider-key",
  "x-motion-api-key",
]));
const ORIGIN_CONDITION_HEADERS = Object.freeze([
  "if-match", "if-none-match", "if-modified-since", "if-unmodified-since", "if-range", "range",
]);
const DIGITS_ONLY_PATTERN = /^\d+$/u;

const keyOf = (keyRequest) => (typeof keyRequest === "string" ? keyRequest : keyRequest.url);
const isWebSocketUpgradeRequest = (request) =>
  request?.headers?.get("upgrade")?.toLowerCase() === "websocket";
const isNullBodyStatus = (status) => status === 204 || status === 205 || status === 304;

function stripTrailingSlashes(pathname) {
  let end = pathname.length;
  while (end > 1 && pathname.charCodeAt(end - 1) === 47) end -= 1;
  return end === pathname.length ? pathname : pathname.slice(0, end);
}

function buildShieldCacheKey(request, parsedUrl = undefined) {
  const canonicalUrl = buildCanonicalEdgeCacheKey(request, parsedUrl);
  const parsed = parsedUrl instanceof URL && parsedUrl.href === canonicalUrl
    ? parsedUrl
    : new URL(canonicalUrl);
  const pathname = stripTrailingSlashes(parsed.pathname);
  const requestOrigin = request?.headers?.get("origin")?.trim() ?? "";
  const hasForeignOrigin =
    requestOrigin !== "" && requestOrigin.toLowerCase() !== parsed.origin.toLowerCase();
  const keyedByOrigin = !hasForeignOrigin;
  const originVariant = requestOrigin === "" ? null : keyedByOrigin ? "same-origin" : null;
  const keyedByAccept = ACCEPT_NEGOTIATED_PATHS.has(pathname);
  const acceptVariant = keyedByAccept
    ? negotiateImageFormat(request?.headers?.get("accept") ?? "")
    : null;

  if (!keyedByAccept && originVariant === null) {
    return {
      flightKey: canonicalUrl,
      cacheKeyUrl: canonicalUrl,
      keyedByAccept: false,
      keyedByOrigin,
      hasForeignOrigin,
    };
  }
  const mutated = parsed === parsedUrl ? new URL(canonicalUrl) : parsed;
  if (acceptVariant !== null) {
    mutated.searchParams.set(INTERNAL_ACCEPT_VARIANT_PARAM, acceptVariant);
  }
  if (originVariant !== null) {
    mutated.searchParams.set(INTERNAL_ORIGIN_VARIANT_PARAM, originVariant);
  }
  const flightKeyParts = [canonicalUrl];
  if (acceptVariant !== null) flightKeyParts.push(`accept=${acceptVariant}`);
  if (originVariant !== null) flightKeyParts.push(`origin=${originVariant}`);
  return {
    flightKey: flightKeyParts.join("\0"),
    cacheKeyUrl: mutated.toString(),
    keyedByAccept,
    keyedByOrigin,
    hasForeignOrigin,
  };
}

function hasNoStoreDirective(headers) {
  const raw = headers?.get("cache-control");
  if (!raw) return false;
  for (const part of raw.split(",")) {
    const token = part.split("=", 1)[0]?.trim().toLowerCase();
    if (token === "no-store") return true;
  }
  return false;
}

function hasUncoveredVaryHeader(response, keyedByAccept, keyedByOrigin) {
  const varyRaw = response?.headers?.get("vary");
  if (!varyRaw) return false;
  const explicitPublicOptIn = hasExplicitPublicSharedCacheOptIn(response);
  for (const part of varyRaw.split(",")) {
    const token = part.trim().toLowerCase();
    if (!token || token === "accept-encoding") continue;
    if (token === "accept" && keyedByAccept) continue;
    if (token === "origin" && keyedByOrigin) continue;
    if (explicitPublicOptIn && ANONYMOUS_PUBLIC_OPT_IN_VARY_TOKENS.has(token)) continue;
    return true;
  }
  return false;
}

function isUnshareableOriginResponse(response, keyedByAccept, keyedByOrigin) {
  return (
    hasPrivateOrAuthResponseHeaders(response)
    || hasNoStoreDirective(response?.headers)
    || hasUncoveredVaryHeader(response, keyedByAccept, keyedByOrigin)
  );
}

async function cancelBodySafely(response) {
  try {
    await response?.body?.cancel();
  } catch {
    // 본문 취소 실패가 응답 반환이나 정리 경로를 막지 않도록 무시한다.
  }
}

function parseFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseContentLength(headers) {
  const raw = headers.get("content-length")?.trim() ?? "";
  if (!DIGITS_ONLY_PATTERN.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function stripInternalHeaders(headers) {
  for (const name of INTERNAL_HEADERS) headers.delete(name);
}

function normalizeStoredEdgeCacheVary(varyRaw) {
  if (!varyRaw) return null;
  let hasAcceptEncoding = false;
  for (const part of varyRaw.split(",")) {
    const token = part.trim().toLowerCase();
    if (token === "*") return "*";
    if (token === "accept-encoding") hasAcceptEncoding = true;
  }
  return hasAcceptEncoding ? "Accept-Encoding" : null;
}

function cloneSnapshot(meta) {
  const headers = new Headers(meta.headers);
  // 사전 압축(.br) 스냅샷을 복원할 때도 encodeBody: "manual"을 유지해야 Workers가 이미 압축된
  // 바이트를 다시 압축하지 않는다(Cloudflare caches.default의 원본 바이트 보존 계약과 동일).
  // Fetch 명세(Node undici·workerd)상 new Response(ArrayBuffer)는 원본 버퍼를 분리·변경하지 않으므로
  // .slice(0) 힙 복사를 생략해도 캐시된 스냅샷 바이트가 안전하게 유지된다.
  return new Response(isNullBodyStatus(meta.status) ? null : meta.bodyBytes, {
    status: meta.status,
    statusText: meta.statusText,
    headers,
    ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
  });
}

async function captureSnapshot(response) {
  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers.entries()],
    bodyBytes: await response.arrayBuffer(),
  };
}

function adaptMapToEdgeCache(map) {
  const snapshots = new WeakMap();
  return {
    async match(keyRequest) {
      const stored = map.get(keyOf(keyRequest));
      if (!stored) return undefined;
      const meta = snapshots.get(stored);
      return meta ? cloneSnapshot(meta) : stored.clone();
    },
    async put(keyRequest, response) {
      const meta = await captureSnapshot(response);
      const cached = cloneSnapshot(meta);
      snapshots.set(cached, meta);
      map.set(keyOf(keyRequest), cached);
    },
    async delete(keyRequest) {
      return map.delete(keyOf(keyRequest));
    },
  };
}

export function resolveEdgeCacheStore(cacheOption) {
  if (cacheOption === null) return null;
  if (cacheOption === undefined) {
    const candidate = globalThis.caches?.default;
    return candidate && typeof candidate.match === "function" && typeof candidate.put === "function"
      ? candidate
      : null;
  }
  if (cacheOption instanceof Map) return adaptMapToEdgeCache(cacheOption);
  return typeof cacheOption.match === "function" && typeof cacheOption.put === "function"
    ? cacheOption
    : null;
}

/** Cloudflare `caches.default`와 동일한 `match/put/delete` 계약을 제공하는 인메모리 엣지 캐시. */
export function createMemoryEdgeCache({ maxEntries = 512 } = {}) {
  const entries = new Map();
  return {
    get size() { return entries.size; },
    async match(keyRequest) {
      const meta = entries.get(keyOf(keyRequest));
      return meta ? cloneSnapshot(meta) : undefined;
    },
    async put(keyRequest, response) {
      const key = keyOf(keyRequest);
      const meta = await captureSnapshot(response);
      if (!entries.has(key) && entries.size >= maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey !== undefined) entries.delete(oldestKey);
      }
      entries.set(key, meta);
    },
    async delete(keyRequest) { return entries.delete(keyOf(keyRequest)); },
    clear() { entries.clear(); },
  };
}

async function safeCacheMatch(cacheStore, keyRequest) {
  if (!cacheStore) return undefined;
  try { return await cacheStore.match(keyRequest); } catch { return undefined; }
}

async function safeCachePut(cacheStore, keyRequest, response) {
  if (!cacheStore) return;
  try { await cacheStore.put(keyRequest, response); } catch { /* 캐시 기록 실패는 fail-open */ }
}

function buildBypassResponse(response, classification, enforcePrivateCacheControl) {
  const headers = new Headers(response.headers);
  stripInternalHeaders(headers);
  headers.set(API_LANE_HEADER, classification.lane);
  headers.set(EDGE_CACHE_HEADER, EDGE_CACHE_STATUS.BYPASS);
  if (enforcePrivateCacheControl) headers.set("cache-control", CORE_BYPASS_CACHE_CONTROL);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
    ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
  });
}

function edgeFreshSecondsOf(classification) {
  return typeof classification.sMaxAgeSeconds === "number" && classification.sMaxAgeSeconds > 0
    ? classification.sMaxAgeSeconds
    : classification.ttlSeconds;
}

function staleIfErrorSecondsOf(classification) {
  return typeof classification.staleIfErrorSeconds === "number" && classification.staleIfErrorSeconds > 0
    ? classification.staleIfErrorSeconds
    : 0;
}

function buildStoredCacheEntry(snapshot, classification, storedAtMs) {
  const edgeFreshSeconds = edgeFreshSecondsOf(classification);
  const staleIfErrorSeconds = staleIfErrorSecondsOf(classification);
  const retentionWindowSeconds = edgeFreshSeconds + Math.max(classification.swrSeconds, staleIfErrorSeconds);
  const freshUntilMs = storedAtMs + edgeFreshSeconds * 1000;
  const staleUntilMs = storedAtMs + (edgeFreshSeconds + classification.swrSeconds) * 1000;
  const staleIfErrorUntilMs = storedAtMs + retentionWindowSeconds * 1000;
  const headers = new Headers(snapshot.headers);
  stripInternalHeaders(headers);
  const originalVary = headers.get("vary");
  if (originalVary !== null) {
    if (originalVary.trim() !== "") headers.set(ORIGINAL_VARY_HEADER, originalVary);
    const normalizedVary = normalizeStoredEdgeCacheVary(originalVary);
    if (normalizedVary !== null) headers.set("vary", normalizedVary);
    else headers.delete("vary");
  }
  headers.set(
    "cache-control",
    buildPublicCacheControl(
      classification.ttlSeconds,
      classification.swrSeconds,
      retentionWindowSeconds,
      staleIfErrorSeconds > 0 ? staleIfErrorSeconds : null,
    ),
  );
  headers.set(STORED_AT_HEADER, String(storedAtMs));
  headers.set(FRESH_UNTIL_HEADER, String(freshUntilMs));
  headers.set(STALE_UNTIL_HEADER, String(staleUntilMs));
  headers.set(STALE_IF_ERROR_UNTIL_HEADER, String(staleIfErrorUntilMs));
  return new Response(isNullBodyStatus(snapshot.status) ? null : snapshot.bodyBytes, {
    status: snapshot.status,
    statusText: snapshot.statusText,
    headers,
    ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
  });
}

function buildClientResponse(
  source,
  { method, lane, cacheStatus, clientCacheControl, ageSeconds, edgeFallback, restoreVaryFromCache = false },
) {
  const headers = new Headers(source.headers);
  if (restoreVaryFromCache) {
    const savedVary = headers.get(ORIGINAL_VARY_HEADER);
    if (savedVary !== null) headers.set("vary", savedVary);
  }
  stripInternalHeaders(headers);
  if (clientCacheControl) headers.set("cache-control", clientCacheControl);
  if (ageSeconds !== undefined) headers.set("age", String(Math.max(0, ageSeconds)));
  headers.set(API_LANE_HEADER, lane);
  headers.set(EDGE_CACHE_HEADER, cacheStatus);
  if (edgeFallback) headers.set(EDGE_FALLBACK_HEADER, edgeFallback);
  const body = method === "HEAD" || isNullBodyStatus(source.status)
    ? null
    : source.bodyBytes !== undefined ? source.bodyBytes : source.body;
  if (method === "HEAD" && source.body) void cancelBodySafely(source);
  return new Response(body, {
    status: source.status,
    statusText: source.statusText,
    headers,
    ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
  });
}

/** 4-Lane 분류 + Singleflight 요청 병합 + SWR 엣지 캐시 실드 핸들러를 생성한다. */
export function createEdgeApiCacheCoalescer(options = {}) {
  const now = typeof options.now === "function" ? options.now : () => Date.now();
  const maxCacheableBytes = Number.isInteger(options.maxCacheableBytes) && options.maxCacheableBytes > 0
    ? options.maxCacheableBytes
    : DEFAULT_MAX_CACHEABLE_BYTES;
  const maxInFlightBufferedBytes = Number.isInteger(options.maxInFlightBufferedBytes) && options.maxInFlightBufferedBytes > 0
    ? options.maxInFlightBufferedBytes
    : DEFAULT_MAX_INFLIGHT_BUFFERED_BYTES;
  const cacheOption = options.cache;
  const inFlightMisses = new Map();
  const inFlightRevalidations = new Map();
  let inFlightBufferedBytes = 0;

  function releaseReservation(reservation) {
    if (reservation.bytes > 0) {
      inFlightBufferedBytes = Math.max(0, inFlightBufferedBytes - reservation.bytes);
      reservation.bytes = 0;
    }
  }

  async function readBoundedSnapshot(response, reservation) {
    const declaredBytes = parseContentLength(response.headers);
    const stream = (response) => ({ kind: "stream", response });
    if (declaredBytes !== null && declaredBytes > maxCacheableBytes) return stream(response);
    const estimate = declaredBytes !== null ? declaredBytes : maxCacheableBytes;
    if (inFlightBufferedBytes + estimate > maxInFlightBufferedBytes) return stream(response);
    inFlightBufferedBytes += estimate;
    reservation.bytes = estimate;
    const meta = {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
    };
    if (!response.body) return { ...meta, bodyBytes: new ArrayBuffer(0) };
    const reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    let handedOff = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength === 0) continue;
        const next = bytes + value.byteLength;
        const additional = Math.max(0, next - reservation.bytes);
        if (next > maxCacheableBytes || inFlightBufferedBytes + additional > maxInFlightBufferedBytes) {
          // 본문 길이는 헤더와 다를 수 있다. 읽은 조각을 그대로 돌려주고 나머지는
          // 요청자에게 스트리밍한다. 캐시용 전체 본문 버퍼를 만들지 않는다.
          chunks.push(value);
          let index = 0;
          const body = new ReadableStream({
            async pull(controller) {
              try {
                if (index < chunks.length) {
                  controller.enqueue(chunks[index]);
                  chunks[index++] = null;
                  if (index === chunks.length) releaseReservation(reservation);
                  return;
                }
                const part = await reader.read();
                if (part.done) {
                  reader.releaseLock();
                  controller.close();
                } else {
                  controller.enqueue(part.value);
                }
              } catch (error) {
                releaseReservation(reservation);
                reader.releaseLock();
                controller.error(error);
              }
            },
            async cancel(reason) {
              chunks.length = 0;
              releaseReservation(reservation);
              try { await reader.cancel(reason); } finally { reader.releaseLock(); }
            },
          }, { highWaterMark: 0 });
          const headers = new Headers(response.headers);
          const bypass = new Response(body, {
            status: response.status,
            statusText: response.statusText,
            headers,
            ...(headers.has("content-encoding") ? { encodeBody: "manual" } : {}),
          });
          handedOff = true;
          reservation.handedOff = true;
          return stream(bypass);
        }
        inFlightBufferedBytes += additional;
        reservation.bytes += additional;
        chunks.push(value);
        bytes = next;
      }
      const body = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { ...meta, bodyBytes: body.buffer };
    } finally {
      if (!handedOff) reader.releaseLock();
    }
  }

  function createDetachedOriginRequest(request, method = request.method) {
    return new Request(request.url, {
      method,
      headers: new Headers(request.headers),
    });
  }

  async function executeOriginFlight(request, classification, flightKey, cacheKeyRequest, keyedByAccept, keyedByOrigin, cacheStore, originFetch) {
    const reservation = { bytes: 0, handedOff: false };
    try {
      // 선두 탭이 요청 도중 닫혀 request.signal이 취소되더라도 병합 대기 중인 팔로워와 엣지 캐시 채우기는 중단되지 않도록 분리한다.
      const sharedRequest = createDetachedOriginRequest(request);
      const originResponse = await originFetch(sharedRequest);
      if (isUnshareableOriginResponse(originResponse, keyedByAccept, keyedByOrigin)) {
        return { kind: "private-unshareable", leaderResponse: originResponse };
      }
      const cacheable = isEdgeCacheablePublicRead(sharedRequest, originResponse);
      const snapshot = await readBoundedSnapshot(originResponse, reservation);
      if (snapshot.kind === "stream") {
        return { kind: "private-unshareable", leaderResponse: snapshot.response };
      }
      if (!cacheable) return { kind: "shared-uncacheable-safe", snapshot };

      if (cacheStore) {
        await safeCachePut(cacheStore, cacheKeyRequest, buildStoredCacheEntry(snapshot, classification, now()));
      }
      return { kind: "shared-cacheable", snapshot };
    } finally {
      if (!reservation.handedOff) releaseReservation(reservation);
      inFlightMisses.delete(flightKey);
    }
  }

  function triggerBackgroundRevalidate(request, classification, flightKey, cacheKeyRequest, keyedByAccept, keyedByOrigin, cacheStore, originFetch, ctx) {
    if (inFlightRevalidations.has(flightKey) || inFlightBufferedBytes >= maxInFlightBufferedBytes) return;
    const refreshRequest = createDetachedOriginRequest(request, "GET");

    const refreshPromise = (async () => {
      const reservation = { bytes: 0, handedOff: false };
      try {
        const refreshed = await originFetch(refreshRequest);
        if (isUnshareableOriginResponse(refreshed, keyedByAccept, keyedByOrigin) || !isEdgeCacheablePublicRead(refreshRequest, refreshed)) {
          await cancelBodySafely(refreshed);
          return;
        }
        const snapshot = await readBoundedSnapshot(refreshed, reservation);
        if (snapshot.kind === "stream") {
          await cancelBodySafely(snapshot.response);
          return;
        }
        await safeCachePut(cacheStore, cacheKeyRequest, buildStoredCacheEntry(snapshot, classification, now()));
      } catch {
        // 백그라운드 재검증 실패는 이미 반환된 STALE 응답을 깨뜨리지 않는다.
      } finally {
        if (!reservation.handedOff) releaseReservation(reservation);
        inFlightRevalidations.delete(flightKey);
      }
    })();

    inFlightRevalidations.set(flightKey, refreshPromise);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(refreshPromise);
  }

  async function renderOutcome(outcome, { isLeader, request, classification, method, originFetch }) {
    if (outcome.kind === "shared-cacheable") {
      return buildClientResponse(outcome.snapshot, {
        method, lane: classification.lane,
        cacheStatus: isLeader ? EDGE_CACHE_STATUS.MISS : EDGE_CACHE_STATUS.COALESCED,
        clientCacheControl: classification.cacheControl,
      });
    }
    if (outcome.kind === "shared-uncacheable-safe") {
      return buildClientResponse(outcome.snapshot, {
        method, lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.BYPASS, clientCacheControl: null,
      });
    }
    if (isLeader) return buildBypassResponse(outcome.leaderResponse, classification, false);
    // 원점이 Set-Cookie/private/no-store 또는 키 미반영 Vary를 반환했다면 다른 대기자에게 절대 공유하지 않는다(fail-closed).
    return buildBypassResponse(await originFetch(request), classification, false);
  }

  async function handle(request, originFetch, ctx, parsedUrl = undefined) {
    const classification = classifyApiLane(request, parsedUrl);
    const method = String(request?.method ?? "GET").toUpperCase();
    if (!classification.cacheable) {
      const originResponse = await originFetch(request);
      if (isWebSocketUpgradeRequest(request) || originResponse.status === 101) return originResponse;
      return buildBypassResponse(originResponse, classification, true);
    }

    // 조건·범위 헤더는 URL 캐시 키에 포함되지 않는다. 원점에 그대로 전달해
    // 304/412/206을 일반 GET의 캐시 적중이나 진행 중 요청과 섞지 않는다.
    if (ORIGIN_CONDITION_HEADERS.some((name) => request.headers.has(name))) {
      return buildBypassResponse(await originFetch(request), classification, false);
    }

    const { flightKey, cacheKeyUrl, keyedByAccept, keyedByOrigin, hasForeignOrigin } = buildShieldCacheKey(request, parsedUrl);
    if (hasForeignOrigin) {
      // 외부 출처(CORS) 요청은 동일 출처/무출처 공유 캐시를 읽거나 오염시키지 않고 원점으로 우회한다.
      return buildBypassResponse(await originFetch(request), classification, false);
    }
    const cacheKeyRequest = new Request(cacheKeyUrl, { method: "GET" });
    const cacheStore = resolveEdgeCacheStore(cacheOption);

    async function lookupStaleIfErrorFallback() {
      const candidate = await safeCacheMatch(cacheStore, cacheKeyRequest);
      if (!candidate) return null;
      const currentTime = now();
      const storedAt = parseFiniteNumber(candidate.headers.get(STORED_AT_HEADER)) ?? currentTime;
      const freshUntil = parseFiniteNumber(candidate.headers.get(FRESH_UNTIL_HEADER))
        ?? (storedAt + edgeFreshSecondsOf(classification) * 1000);
      const staleIfErrorUntil = parseFiniteNumber(candidate.headers.get(STALE_IF_ERROR_UNTIL_HEADER))
        ?? (freshUntil + Math.max(classification.swrSeconds, staleIfErrorSecondsOf(classification)) * 1000);
      if (currentTime < staleIfErrorUntil) {
        return {
          response: candidate,
          ageSeconds: Math.max(0, Math.floor((currentTime - storedAt) / 1000)),
        };
      }
      await cancelBodySafely(candidate);
      return null;
    }

    if (method === "GET") {
      const activeBeforeLookup = inFlightMisses.get(flightKey);
      if (activeBeforeLookup) {
        try {
          const outcome = await activeBeforeLookup;
          const rendered = await renderOutcome(outcome, { isLeader: false, request, classification, method, originFetch });
          if (STALE_IF_ERROR_STATUSES.has(rendered.status)) {
            const fallback = await lookupStaleIfErrorFallback();
            if (fallback) {
              await cancelBodySafely(rendered);
              return buildClientResponse(fallback.response, {
                method, lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.STALE,
                clientCacheControl: classification.cacheControl, ageSeconds: fallback.ageSeconds,
                edgeFallback: "stale-if-error", restoreVaryFromCache: true,
              });
            }
          }
          return rendered;
        } catch (error) {
          const fallback = await lookupStaleIfErrorFallback();
          if (fallback) {
            return buildClientResponse(fallback.response, {
              method, lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.STALE,
              clientCacheControl: classification.cacheControl, ageSeconds: fallback.ageSeconds,
              edgeFallback: "stale-if-error", restoreVaryFromCache: true,
            });
          }
          throw error;
        }
      }
    }

    let staleIfErrorBackup = null;
    const cached = await safeCacheMatch(cacheStore, cacheKeyRequest);
    if (cached) {
      const currentTime = now();
      const storedAt = parseFiniteNumber(cached.headers.get(STORED_AT_HEADER)) ?? currentTime;
      const freshUntil = parseFiniteNumber(cached.headers.get(FRESH_UNTIL_HEADER))
        ?? (storedAt + edgeFreshSecondsOf(classification) * 1000);
      const staleUntil = parseFiniteNumber(cached.headers.get(STALE_UNTIL_HEADER))
        ?? (freshUntil + classification.swrSeconds * 1000);
      const staleIfErrorUntil = parseFiniteNumber(cached.headers.get(STALE_IF_ERROR_UNTIL_HEADER))
        ?? (freshUntil + Math.max(classification.swrSeconds, staleIfErrorSecondsOf(classification)) * 1000);
      const ageSeconds = Math.max(0, Math.floor((currentTime - storedAt) / 1000));

      if (currentTime < freshUntil) {
        return buildClientResponse(cached, {
          method, lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.HIT,
          clientCacheControl: classification.cacheControl, ageSeconds, restoreVaryFromCache: true,
        });
      }
      if (currentTime < staleUntil) {
        triggerBackgroundRevalidate(request, classification, flightKey, cacheKeyRequest, keyedByAccept, keyedByOrigin, cacheStore, originFetch, ctx);
        return buildClientResponse(cached, {
          method, lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.STALE,
          clientCacheControl: classification.cacheControl, ageSeconds, restoreVaryFromCache: true,
        });
      }
      if (currentTime < staleIfErrorUntil) {
        staleIfErrorBackup = { response: cached, ageSeconds };
      } else {
        await cancelBodySafely(cached);
      }
    }

    const consumeStaleIfError = async (failedResponse) => {
      if (!staleIfErrorBackup) return null;
      const backup = staleIfErrorBackup;
      staleIfErrorBackup = null;
      if (failedResponse) await cancelBodySafely(failedResponse);
      return buildClientResponse(backup.response, {
        method, lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.STALE,
        clientCacheControl: classification.cacheControl, ageSeconds: backup.ageSeconds,
        edgeFallback: "stale-if-error", restoreVaryFromCache: true,
      });
    };

    try {
      if (method === "HEAD") {
        const originResponse = await originFetch(request);
        if (STALE_IF_ERROR_STATUSES.has(originResponse.status)) {
          const fallback = await consumeStaleIfError(originResponse);
          if (fallback) return fallback;
        }
        return !isUnshareableOriginResponse(originResponse, keyedByAccept, keyedByOrigin) && isEdgeCacheablePublicRead(request, originResponse)
          ? buildClientResponse(originResponse, {
            method: "HEAD", lane: classification.lane, cacheStatus: EDGE_CACHE_STATUS.MISS,
            clientCacheControl: classification.cacheControl,
          })
          : buildBypassResponse(originResponse, classification, false);
      }

      // await 이후 동기 구간에서 즉시 inFlightMisses를 확인·등록해 N건 동시 미스를 정확히 1건으로 병합한다.
      const existingFlight = inFlightMisses.get(flightKey);
      if (!existingFlight && inFlightBufferedBytes >= maxInFlightBufferedBytes) {
        const originResponse = await originFetch(request);
        if (STALE_IF_ERROR_STATUSES.has(originResponse.status)) {
          const fallback = await consumeStaleIfError(originResponse);
          if (fallback) return fallback;
        }
        return buildBypassResponse(originResponse, classification, false);
      }
      const isLeader = !existingFlight;
      const flightPromise = existingFlight ?? (() => {
        const created = executeOriginFlight(request, classification, flightKey, cacheKeyRequest, keyedByAccept, keyedByOrigin, cacheStore, originFetch);
        inFlightMisses.set(flightKey, created);
        return created;
      })();
      const rendered = await renderOutcome(await flightPromise, { isLeader, request, classification, method, originFetch });
      if (STALE_IF_ERROR_STATUSES.has(rendered.status)) {
        const fallback = await consumeStaleIfError(rendered);
        if (fallback) return fallback;
      }
      return rendered;
    } catch (error) {
      const fallback = await consumeStaleIfError(null);
      if (fallback) return fallback;
      throw error;
    } finally {
      if (staleIfErrorBackup) {
        const unused = staleIfErrorBackup.response;
        staleIfErrorBackup = null;
        await cancelBodySafely(unused);
      }
    }
  }

  return {
    handle,
    getStats() {
      return Object.freeze({
        inFlightMisses: inFlightMisses.size,
        inFlightRevalidations: inFlightRevalidations.size,
        inFlightBufferedBytes,
      });
    },
  };
}
