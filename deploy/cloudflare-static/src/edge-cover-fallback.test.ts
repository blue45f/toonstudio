import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import {
  EDGE_COVER_ALLOWED_HOSTS,
  EDGE_COVER_CACHE_CONTROL,
  EDGE_COVER_FALLBACK_SOURCE,
  EDGE_COVER_MAX_BYTES,
  EDGE_COVER_SOURCE_HEADER,
  EDGE_COVER_UNAVAILABLE_CACHE_CONTROL,
  fetchEdgeCoverFallback,
  resolveEdgeCoverFallbackUrl,
} from "./edge-cover-fallback";

import { createCloudflareStaticGateway, type CloudflareStaticEnv } from "./index";

const JPEG_MAGIC = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

const USERINFO_SSRF_URL = (() => {
  const url = new URL("https://image-comic.pstatic.net/cover.jpg");
  url.username = "reader";
  url.password = "blocked";
  return url.href;
})();

function environment(overrides: Partial<CloudflareStaticEnv> = {}): CloudflareStaticEnv {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response("static", { status: 200 })),
    },
    CORE_API_ORIGIN: "https://core.example.test",
    ...overrides,
  };
}

describe("resolveEdgeCoverFallbackUrl (SSRF 차단 및 허용 목록 동기화)", () => {
  it("웹 클라이언트 COVER_PROXY_HOSTS와 허용 호스트 정본이 정확히 일치한다", () => {
    const webSource = readFileSync(
      new URL("../../../apps/web/src/shared/lib/cover-proxy.ts", import.meta.url),
      "utf8",
    );
    const match = webSource.match(/const COVER_PROXY_HOSTS[\s\S]*?new Set\(\[([\s\S]*?)\]\);/u);
    expect(match).not.toBeNull();
    const webHosts = [...(match?.[1] ?? "").matchAll(/"([^"]+)"/gu)].map((entry) => entry[1]);
    expect([...EDGE_COVER_ALLOWED_HOSTS].sort()).toEqual([...webHosts].sort());
  });

  it("허용된 HTTPS 표지 CDN URL만 고정 origin authority로 정규화해 허용한다", () => {
    const resolved = resolveEdgeCoverFallbackUrl(
      "https://image-comic.pstatic.net:443/webtoon/1/thumb.jpg?type=m",
    );
    expect(resolved?.origin).toBe("https://image-comic.pstatic.net");
    expect(resolved?.href).toBe("https://image-comic.pstatic.net/webtoon/1/thumb.jpg?type=m");
  });

  it.each([
    "http://image-comic.pstatic.net/webtoon/1/thumb.jpg",
    "https://evil.example/cover.jpg",
    "https://image-comic.pstatic.net.evil.test/cover.jpg",
    "https://sub.image-comic.pstatic.net/cover.jpg",
    "https://www.kmas.or.kr/common/file/atchmnflDownload.ajax?fileImageId=1",
    "https://127.0.0.1/secret.jpg",
    "https://169.254.169.254/latest/meta-data/",
    "https://[::1]/secret.jpg",
    "https://2130706433/secret.jpg",
    USERINFO_SSRF_URL,
    "https://image-comic.pstatic.net@evil.test/cover.jpg",
    "https://image-comic.pstatic.net:8443/cover.jpg",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "",
  ])("비허용 호스트·비-HTTPS·IP·userinfo·비표준 포트 URL을 거절한다: %s", (candidate) => {
    expect(resolveEdgeCoverFallbackUrl(candidate)).toBeNull();
  });
});

describe("fetchEdgeCoverFallback & Cloudflare gateway 503 회복성", () => {
  it("Core API가 503을 반환하면 허용된 CDN 표지를 엣지에서 직접 중계하고 장기 캐시한다", async () => {
    const cache = createMemoryEdgeCache();
    const fetchedUrls: string[] = [];
    const runtimeFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      fetchedUrls.push(url);
      if (url.startsWith("https://core.example.test/api/cover")) {
        return new Response("origin waking up", { status: 503 });
      }
      if (url === "https://image-comic.pstatic.net/webtoon/769209/thumb.jpg") {
        return new Response(JPEG_MAGIC, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache });
    const env = environment();
    const coverRequestUrl =
      "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fwebtoon%2F769209%2Fthumb.jpg&w=320";

    const first = await gateway(
      new Request(coverRequestUrl, { headers: { accept: "image/webp,image/*,*/*;q=0.8" } }),
      env,
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("image/jpeg");
    expect(first.headers.get("cache-control")).toBe(EDGE_COVER_CACHE_CONTROL);
    expect(first.headers.get(EDGE_COVER_SOURCE_HEADER)).toBe(EDGE_COVER_FALLBACK_SOURCE);
    expect(first.headers.get("vary")).toBe("Accept");
    expect(first.headers.get("x-toonstudio-edge-cache")).toBe("MISS");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(JPEG_MAGIC);
    expect(fetchedUrls).toEqual([
      "https://core.example.test/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fwebtoon%2F769209%2Fthumb.jpg&w=320",
      "https://image-comic.pstatic.net/webtoon/769209/thumb.jpg",
    ]);

    // 두 번째 동일 요청은 엣지 캐시 HIT로 Core API·외부 CDN 모두 깨우지 않는다.
    const second = await gateway(
      new Request(coverRequestUrl, { headers: { accept: "image/webp,image/*,*/*;q=0.8" } }),
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(second.headers.get(EDGE_COVER_SOURCE_HEADER)).toBe(EDGE_COVER_FALLBACK_SOURCE);
    expect(runtimeFetch).toHaveBeenCalledTimes(2);
  });

  it("Core API 연결 실패(타임아웃·네트워크 오류) 시에도 엣지 표지 폴백이 동작한다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://core.example.test/")) {
        throw new TypeError("origin connect timeout");
      }
      return new Response(JPEG_MAGIC, {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      });
    });
    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache: createMemoryEdgeCache() });
    const response = await gateway(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimg.ridicdn.net%2Fcover%2F1%2Fxxlarge",
      ),
      environment(),
    );

    expect(response.status).toBe(200);
    // octet-stream으로 와도 매직바이트로 JPEG를 정확히 판별한다.
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get(EDGE_COVER_SOURCE_HEADER)).toBe(EDGE_COVER_FALLBACK_SOURCE);
  });

  it("정상 Core API 200 응답에도 효율적인 엣지 캐시 헤더를 적용한다", async () => {
    const cache = createMemoryEdgeCache();
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response(JPEG_MAGIC, {
      status: 200,
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
        vary: "Accept",
      },
    }));
    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache });
    const response = await gateway(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg",
      ),
      environment(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(EDGE_COVER_CACHE_CONTROL);
    expect(response.headers.get(EDGE_COVER_SOURCE_HEADER)).toBeNull();
    expect(runtimeFetch).toHaveBeenCalledOnce();
  });

  it("Core API가 404(저작권 킬스위치 등)를 반환하면 엣지 폴백으로 우회하지 않는다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response("cover image disabled", { status: 404 }));
    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache: createMemoryEdgeCache() });
    const response = await gateway(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg",
      ),
      environment(),
    );
    expect(response.status).toBe(404);
    expect(runtimeFetch).toHaveBeenCalledOnce();
  });

  it("Core API 503 상황에서 SSRF 대상 호스트는 절대 fetch하지 않고 403으로 차단한다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://core.example.test/")) {
        return new Response("503", { status: 503 });
      }
      throw new Error(`SSRF fetch must never occur: ${url}`);
    });
    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache: createMemoryEdgeCache() });
    const env = environment();

    for (const ssrfUrl of [
      "http://169.254.169.254/latest/meta-data",
      "https://evil.example/cover.jpg",
      USERINFO_SSRF_URL,
    ]) {
      const response = await gateway(
        new Request(`https://www.toonstudio.cloud/api/cover?u=${encodeURIComponent(ssrfUrl)}`),
        env,
      );
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    // Core API 호출 3회만 발생하고 외부 SSRF fetch는 0회다.
    expect(runtimeFetch).toHaveBeenCalledTimes(3);
  });

  it.each(["text/html; charset=utf-8", "application/json", "image/svg+xml"])(
    "외부 CDN이 비이미지 또는 SVG(%s)를 반환하면 415로 거절한다",
    async (contentType) => {
      const runtimeFetch = vi.fn<typeof fetch>(async () => new Response("<svg><script/></svg>", {
        status: 200,
        headers: { "content-type": contentType },
      }));
      const response = await fetchEdgeCoverFallback(
        new Request(
          "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg",
        ),
        runtimeFetch,
      );
      expect(response.status).toBe(415);
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );

  it("리다이렉트 대상이 비허용 호스트나 사설 IP이면 즉시 403으로 차단한다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 302,
      headers: { location: "http://169.254.169.254/latest/meta-data" },
    }));
    const response = await fetchEdgeCoverFallback(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg",
      ),
      runtimeFetch,
    );
    expect(response.status).toBe(403);
    expect(runtimeFetch).toHaveBeenCalledOnce();
  });

  it("상한(5MiB)을 초과하는 응답은 502로 거절한다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response(JPEG_MAGIC, {
      status: 200,
      headers: {
        "content-type": "image/jpeg",
        "content-length": String(EDGE_COVER_MAX_BYTES + 1),
      },
    }));
    const response = await fetchEdgeCoverFallback(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.jpg",
      ),
      runtimeFetch,
    );
    expect(response.status).toBe(502);
  });

  it("HEAD /api/cover 503 폴백은 빈 본문과 이미지·캐시 헤더를 반환한다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 200,
      headers: { "content-type": "image/webp", "content-length": "12345" },
    }));
    const response = await fetchEdgeCoverFallback(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fa.webp",
        { method: "HEAD" },
      ),
      runtimeFetch,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe(EDGE_COVER_CACHE_CONTROL);
    expect(response.headers.get(EDGE_COVER_SOURCE_HEADER)).toBe(EDGE_COVER_FALLBACK_SOURCE);
  });

  it.each([403, 404, 410])("원본 %i는 진단 가능한 404와 짧은 실패 캐시로 응답한다", async (status) => {
    const cancel = vi.fn(async () => undefined);
    const runtimeFetch = vi.fn<typeof fetch>(async () => ({
      ok: false,
      status,
      headers: new Headers({ "content-type": "text/html" }),
      body: { cancel },
    }) as unknown as Response);
    const response = await fetchEdgeCoverFallback(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fhotlink.jpg",
      ),
      runtimeFetch,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe(EDGE_COVER_UNAVAILABLE_CACHE_CONTROL);
    expect(response.headers.get("cache-control")).toBe("public, max-age=60, s-maxage=300, must-revalidate");
    expect(response.headers.get("X-ToonStudio-Cover-Status")).toBe("upstream-unavailable");
    expect(response.headers.get("X-ToonStudio-Cover-Upstream-Status")).toBe(String(status));
    expect(response.headers.get("vary")).toBe("Accept");
    expect(response.headers.get(EDGE_COVER_SOURCE_HEADER)).toBe(EDGE_COVER_FALLBACK_SOURCE);
    expect(await response.json()).toEqual({ error: "EDGE_COVER_UPSTREAM_UNAVAILABLE" });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("HEAD 실패도 원본 상태 헤더를 유지하며 본문은 비운다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 403 }));
    const response = await fetchEdgeCoverFallback(
      new Request("https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fcover.jpg", { method: "HEAD" }),
      runtimeFetch,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("X-ToonStudio-Cover-Upstream-Status")).toBe("403");
    expect(response.headers.get("cache-control")).toBe(EDGE_COVER_UNAVAILABLE_CACHE_CONTROL);
    expect(await response.text()).toBe("");
  });

  it.each([400, 403, 404, 410, 415])("Core의 %i 응답은 CDN 재요청으로 우회하지 않는다", async (status) => {
    const headers: Record<string, string> = status === 404 ? {
      "Cache-Control": EDGE_COVER_UNAVAILABLE_CACHE_CONTROL,
      "X-ToonStudio-Cover-Status": "upstream-unavailable",
      "X-ToonStudio-Cover-Upstream-Status": "403",
    } : { "Cache-Control": "no-store" };
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response("core rejected", { status, headers }));
    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache: createMemoryEdgeCache() });
    const response = await gateway(
      new Request("https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fcover.jpg"),
      environment(),
    );
    expect(response.status).toBe(status);
    expect(runtimeFetch).toHaveBeenCalledOnce();
    expect(response.headers.get(EDGE_COVER_SOURCE_HEADER)).toBeNull();
    if (status === 404) {
      expect(response.headers.get("cache-control")).toBe(EDGE_COVER_UNAVAILABLE_CACHE_CONTROL);
      expect(response.headers.get("X-ToonStudio-Cover-Upstream-Status")).toBe("403");
      expect(response.headers.get("x-toonstudio-edge-cache")).toBe("BYPASS");
    }
  });

  it("원본 403 이후 회복한 이미지를 읽고 성공 응답만 엣지 캐시에 저장한다", async () => {
    let denied = true;
    const coverHeaders: Headers[] = [];
    const runtimeFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith("https://core.example.test/")) return new Response("unavailable", { status: 503 });
      coverHeaders.push(new Headers(init?.headers));
      return denied
        ? new Response("denied", { status: 403 })
        : new Response(JPEG_MAGIC, { headers: { "content-type": "image/jpeg" } });
    });
    const gateway = createCloudflareStaticGateway({ fetch: runtimeFetch, cache: createMemoryEdgeCache() });
    const request = new Request("https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fcover.jpg", {
      headers: { "User-Agent": "Googlebot", Referer: "https://comic.naver.com/", Accept: "image/jpeg" },
    });
    const unavailable = await gateway(request.clone(), environment());
    expect(unavailable.status).toBe(404);
    expect(unavailable.headers.get("x-toonstudio-edge-cache")).toBe("BYPASS");
    expect(unavailable.headers.get("X-ToonStudio-Cover-Upstream-Status")).toBe("403");

    denied = false;
    const recovered = await gateway(request.clone(), environment());
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get("content-type")).toBe("image/jpeg");
    expect(recovered.headers.get("cache-control")).toBe(EDGE_COVER_CACHE_CONTROL);
    expect(recovered.headers.has("X-ToonStudio-Cover-Upstream-Status")).toBe(false);
    expect(recovered.headers.has("X-Robots-Tag")).toBe(false);
    expect(new Uint8Array(await recovered.arrayBuffer())).toEqual(JPEG_MAGIC);

    const cached = await gateway(request.clone(), environment());
    expect(cached.status).toBe(200);
    expect(cached.headers.get("x-toonstudio-edge-cache")).toBe("HIT");
    expect(runtimeFetch).toHaveBeenCalledTimes(4);
    expect(coverHeaders).toHaveLength(2);
    for (const headers of coverHeaders) {
      expect(headers.get("user-agent")).toBe("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
      expect(headers.has("referer")).toBe(false);
    }
  });

  it("업스트림 5xx 일시 장애는 502와 no-store를 유지한다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () => new Response("error", { status: 503 }));
    const response = await fetchEdgeCoverFallback(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Ftransient.jpg",
      ),
      runtimeFetch,
    );
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("봇 차단 오탐을 피하기 위해 표준 브라우저 User-Agent로 요청하고 Referer를 위조하지 않는다", async () => {
    const runtimeFetch = vi.fn<typeof fetch>(async () =>
      new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );
    const response = await fetchEdgeCoverFallback(
      new Request(
        "https://www.toonstudio.cloud/api/cover?u=https%3A%2F%2Fimage-comic.pstatic.net%2Fwebtoon%2Fthumb.jpg",
      ),
      runtimeFetch,
    );
    expect(response.status).toBe(200);
    const init = runtimeFetch.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get("user-agent")).toMatch(/^Mozilla\/5\.0\b/u);
    expect(headers.get("user-agent")).not.toContain("crawler");
    expect(headers.get("referer")).toBeNull();
  });
});
