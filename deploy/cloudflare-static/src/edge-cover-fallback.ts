/**
 * Cloudflare Edge `/api/cover` 502/503/504 원점 폴백 모듈.
 *
 * 서울 `onpod` Core API가 절전 해제·재시작으로 일시 502/503/504 또는 연결 오류를
 * 반환할 때, 허용 목록(`EDGE_COVER_ALLOWED_HOSTS`)에 등록된 외부 플랫폼 CDN 표지만
 * 엄격한 SSRF·MIME·용량·리다이렉트 검증을 거쳐 엣지에서 직접 중계한다.
 *
 * Core API가 200·400·403·404(저작권 킬스위치 포함)·415를 응답하면 이 폴백은 실행하지 않는다.
 */

export const EDGE_COVER_SOURCE_HEADER = "X-ToonStudio-Cover-Source";
export const EDGE_COVER_FALLBACK_SOURCE = "cloudflare-edge-fallback";
export const EDGE_COVER_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800";
// 원본 접근 거부와 삭제를 성공 이미지처럼 장시간 보관하지 않는다.
// 짧은 실패 캐시는 재시도를 제한하되 원본 복구 후 다시 확인할 수 있게 한다.
export const EDGE_COVER_UNAVAILABLE_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, must-revalidate";

export const EDGE_COVER_MAX_BYTES = 5 * 1024 * 1024;
const EDGE_COVER_MAX_REDIRECTS = 3;
export const EDGE_COVER_TIMEOUT_MS = 8_000;
const MAX_URL_LENGTH = 8_192;

const COVER_STANDARD_WIDTHS: ReadonlySet<number> = new Set([160, 320, 480, 640, 960]);

/**
 * 웹 클라이언트(`apps/web/src/shared/lib/cover-proxy.ts`의 `COVER_PROXY_HOSTS`) 및
 * Core API(`apps/api/src/modules/catalog/catalog-url-policy.ts`의 `COVER_ORIGINS`)와
 * 동기화되는 허용 표지 CDN 호스트 정본(영구 만료된 KMAS 첨부 도메인 제외).
 */
export const EDGE_COVER_ALLOWED_HOSTS: readonly string[] = Object.freeze([
  "image-comic.pstatic.net",
  "comicthumb-phinf.pstatic.net",
  "series-phinf.pstatic.net",
  "bookthumb-phinf.pstatic.net",
  "ssl.pstatic.net",
  "kr-a.kakaopagecdn.com",
  "kr-a2.kakaopagecdn.com",
  "t1.kakaocdn.net",
  "t2.kakaocdn.net",
  "t3.kakaocdn.net",
  "dn-img-page.kakao.com",
  "ccdn.lezhin.com",
  "img.ridicdn.net",
  "cdn1.munpia.com",
  "cf-image.joara.com",
  "images.novelpia.com",
  "novelpia.com",
  "image.balcony.studio",
  "cdn.balcony.studio",
  "toptoon.com",
  "cdn.toptoon.com",
  "smurfs.toptoon.com",
  "toomics.com",
  "cdn.toomics.com",
  "thumb.toomics.com",
  "d3mcojo3jv0dbr.cloudfront.net",
  "img.mrblue.com",
  "bookimg.bookcube.com",
  "img-books.onestore.co.kr",
  "image.yes24.com",
  "contents.kyobobook.co.kr",
  "www.comico.kr",
]);

const ALLOWED_ORIGIN_MAP: ReadonlyMap<string, string> = new Map(
  EDGE_COVER_ALLOWED_HOSTS.map((host) => [`https://${host}`, `https://${host}`]),
);

const IPV4_LITERAL_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/u;
const DIGITS_ONLY_PATTERN = /^\d+$/u;
const COVER_WIDTH_PATTERN = /^\d{1,4}$/u;
const COVER_ALLOWED_IMAGE_TYPE = /^image\/(jpeg|jpg|png|webp|avif|gif)\b/iu;
const COVER_FORBIDDEN_TYPE = /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml)|image\/svg\+xml)/iu;
// 핫링크 우회(Referer 위조) 없이 표준 브라우저 이미지 요청 User-Agent를 사용해 봇 차단 오탐(403)을 줄인다.
const COVER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function isIpLiteralHostname(hostname: string): boolean {
  return (
    hostname.startsWith("[")
    || hostname.includes(":")
    || IPV4_LITERAL_PATTERN.test(hostname)
    || DIGITS_ONLY_PATTERN.test(hostname)
  );
}

/**
 * 사용자 입력 표지 URL(`u`)을 엄격히 검증해 고정 허용 origin 기반의 안전한 fetch URL을 만든다.
 * 비-HTTPS, 자격증명(userinfo), 비표준 포트, IP 리터럴, 미허용 호스트는 모두 `null`로 거절한다.
 */
export function resolveEdgeCoverFallbackUrl(rawUrl: unknown): URL | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;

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
    || parsed.port !== ""
    || isIpLiteralHostname(parsed.hostname)
  ) {
    return null;
  }

  const fixedOrigin = ALLOWED_ORIGIN_MAP.get(parsed.origin.toLowerCase());
  if (!fixedOrigin) return null;

  // 네트워크 authority는 항상 서버 소유 상수에서만 조합한다.
  const destination = new URL(fixedOrigin);
  destination.pathname = parsed.pathname;
  destination.search = parsed.search;
  return destination;
}

export function isEdgeCoverRequest(request: Request, url: URL): boolean {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return false;
  let pathname = url.pathname;
  while (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }
  return pathname === "/api/cover";
}

function parseCoverWidth(rawWidth: string | null): number | undefined {
  if (!rawWidth || !COVER_WIDTH_PATTERN.test(rawWidth)) return undefined;
  const width = Number(rawWidth);
  return COVER_STANDARD_WIDTHS.has(width) ? width : undefined;
}

function coverUpstreamAccept(clientAccept: string | null): string {
  if (!clientAccept) return "image/avif,image/webp,image/*,*/*;q=0.8";
  const lower = clientAccept.toLowerCase();
  if (lower.includes("image/avif")) return "image/avif,image/webp,image/*,*/*;q=0.8";
  if (lower.includes("image/webp")) return "image/webp,image/*,*/*;q=0.8";
  return "image/*,*/*;q=0.8";
}

function sniffRasterImageType(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0);
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return null;
}

async function cancelBodySafely(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // 본문 취소 실패는 무시한다.
  }
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const declaredRaw = response.headers.get("content-length")?.trim();
  if (declaredRaw && DIGITS_ONLY_PATTERN.test(declaredRaw) && Number(declaredRaw) > maxBytes) {
    await cancelBodySafely(response);
    return null;
  }
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return buffer.byteLength > maxBytes ? null : buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function edgeCoverError(status: number, code: string): Response {
  return new Response(JSON.stringify({ error: code }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      [EDGE_COVER_SOURCE_HEADER]: EDGE_COVER_FALLBACK_SOURCE,
    },
  });
}

/**
 * 요청 취소 신호와 라우트 제한 시간을 안전하게 합성한다.
 * `AbortSignal.any`가 없는 환경에서도 누수 없이 동작하도록 폴백을 제공한다.
 */
export function composeAbortSignal(
  requestSignal: AbortSignal | undefined,
  timeoutMs: number | undefined,
): AbortSignal | undefined {
  const timeoutSignal =
    timeoutMs !== undefined
    && timeoutMs > 0
    && typeof AbortSignal !== "undefined"
    && typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  if (!requestSignal) return timeoutSignal;
  if (!timeoutSignal) return requestSignal;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([requestSignal, timeoutSignal]);
  }
  if (requestSignal.aborted) return requestSignal;
  const controller = new AbortController();
  const onRequestAbort = (): void => {
    timeoutSignal.removeEventListener("abort", onTimeoutAbort);
    controller.abort(requestSignal.reason);
  };
  const onTimeoutAbort = (): void => {
    requestSignal.removeEventListener("abort", onRequestAbort);
    controller.abort(timeoutSignal.reason);
  };
  requestSignal.addEventListener("abort", onRequestAbort, { once: true });
  timeoutSignal.addEventListener("abort", onTimeoutAbort, { once: true });
  return controller.signal;
}

/**
 * 허용 목록에 속한 외부 표지 이미지를 Cloudflare Edge에서 직접 가져온다.
 * Core API가 502/503/504 또는 연결 오류를 냈을 때만 호출된다.
 */
export async function fetchEdgeCoverFallback(
  request: Request,
  runtimeFetch: typeof globalThis.fetch,
  parsedUrl?: URL,
): Promise<Response> {
  const incomingUrl = parsedUrl ?? new URL(request.url);
  const rawTarget = incomingUrl.searchParams.get("u");
  if (!rawTarget) {
    return edgeCoverError(400, "EDGE_COVER_MISSING_URL");
  }

  let currentUrl = resolveEdgeCoverFallbackUrl(rawTarget);
  if (!currentUrl) {
    return edgeCoverError(403, "EDGE_COVER_FORBIDDEN_HOST");
  }

  const method = request.method.toUpperCase();
  const width = parseCoverWidth(incomingUrl.searchParams.get("w"));
  const upstreamAccept = coverUpstreamAccept(request.headers.get("accept"));
  const upstreamHeaders: Record<string, string> = {
    "User-Agent": COVER_USER_AGENT,
    Accept: upstreamAccept,
    ...(width ? { Width: String(width) } : {}),
  };

  try {
    let upstream: Response | null = null;
    for (let hop = 0; hop <= EDGE_COVER_MAX_REDIRECTS; hop += 1) {
      const response = await runtimeFetch(currentUrl.toString(), {
        method: method === "HEAD" ? "HEAD" : "GET",
        headers: upstreamHeaders,
        redirect: "manual",
        signal: composeAbortSignal(request.signal, EDGE_COVER_TIMEOUT_MS),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await cancelBodySafely(response);
        if (!location) return edgeCoverError(502, "EDGE_COVER_BAD_REDIRECT");
        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          return edgeCoverError(502, "EDGE_COVER_BAD_REDIRECT");
        }
        const validatedNext = resolveEdgeCoverFallbackUrl(nextUrl.toString());
        if (!validatedNext) {
          return edgeCoverError(403, "EDGE_COVER_FORBIDDEN_REDIRECT");
        }
        currentUrl = validatedNext;
        continue;
      }

      upstream = response;
      break;
    }

    if (!upstream) {
      return edgeCoverError(502, "EDGE_COVER_TOO_MANY_REDIRECTS");
    }

    if (!upstream.ok) {
      await cancelBodySafely(upstream);
      if (upstream.status === 403 || upstream.status === 404 || upstream.status === 410) {
        return new Response(method === "HEAD" ? null : JSON.stringify({ error: "EDGE_COVER_UPSTREAM_UNAVAILABLE" }), {
          status: 404,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": EDGE_COVER_UNAVAILABLE_CACHE_CONTROL,
            vary: "Accept",
            [EDGE_COVER_SOURCE_HEADER]: EDGE_COVER_FALLBACK_SOURCE,
            "X-ToonStudio-Cover-Status": "upstream-unavailable",
            "X-ToonStudio-Cover-Upstream-Status": String(upstream.status),
          },
        });
      }
      return edgeCoverError(502, "EDGE_COVER_UPSTREAM_ERROR");
    }

    const headerType = (upstream.headers.get("content-type") ?? "").trim();
    if (COVER_FORBIDDEN_TYPE.test(headerType)) {
      await cancelBodySafely(upstream);
      return edgeCoverError(415, "EDGE_COVER_UNSUPPORTED_MEDIA_TYPE");
    }

    if (method === "HEAD") {
      await cancelBodySafely(upstream);
      const declaredRaw = upstream.headers.get("content-length")?.trim();
      if (declaredRaw && DIGITS_ONLY_PATTERN.test(declaredRaw) && Number(declaredRaw) > EDGE_COVER_MAX_BYTES) {
        return edgeCoverError(502, "EDGE_COVER_TOO_LARGE");
      }
      if (!COVER_ALLOWED_IMAGE_TYPE.test(headerType)) {
        return edgeCoverError(415, "EDGE_COVER_UNSUPPORTED_MEDIA_TYPE");
      }
      const headers = new Headers({
        "content-type": headerType,
        "cache-control": EDGE_COVER_CACHE_CONTROL,
        vary: "Accept",
        [EDGE_COVER_SOURCE_HEADER]: EDGE_COVER_FALLBACK_SOURCE,
      });
      if (declaredRaw) headers.set("content-length", declaredRaw);
      return new Response(null, { status: 200, headers });
    }

    const bytes = await readBoundedBytes(upstream, EDGE_COVER_MAX_BYTES);
    if (!bytes) {
      return edgeCoverError(502, "EDGE_COVER_TOO_LARGE");
    }

    const sniffed = sniffRasterImageType(bytes);
    if (!COVER_ALLOWED_IMAGE_TYPE.test(headerType) && !sniffed) {
      return edgeCoverError(415, "EDGE_COVER_UNSUPPORTED_MEDIA_TYPE");
    }

    const servedType = sniffed ?? headerType;
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": servedType,
        "content-length": String(bytes.byteLength),
        "cache-control": EDGE_COVER_CACHE_CONTROL,
        vary: "Accept",
        [EDGE_COVER_SOURCE_HEADER]: EDGE_COVER_FALLBACK_SOURCE,
      },
    });
  } catch {
    return edgeCoverError(502, "EDGE_COVER_FETCH_FAILED");
  }
}
