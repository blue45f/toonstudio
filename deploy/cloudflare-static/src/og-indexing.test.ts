import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { createMemoryEdgeCache } from "../edge-cache-coalescer.mjs";

import { withDocumentCanonical } from "./document-canonical";
import { withCrawlerVary } from "./og-crawler-response";
import { isOgPagePath, mapDynamicPath } from "./og-share-routes";

import { createCloudflareStaticGateway, type CloudflareStaticEnv } from "./index";

const ORIGIN = "https://www.toonstudio.cloud";
const CRAWLERS = ["Googlebot/2.1", "Google-InspectionTool/1.0"];

function environment(): CloudflareStaticEnv {
  return {
    CORE_API_ORIGIN: "https://core.example.test",
    ASSETS: { fetch: vi.fn(async () => new Response("SPA", { headers: { Vary: "Accept-Encoding" } })) },
  };
}

describe("검색 색인용 문서와 상태 코드", () => {
  it("공용 SPA에 모든 경로를 홈으로 지정하는 canonical을 넣지 않는다", () => {
    const html = readFileSync(new URL("../../../apps/web/index.html", import.meta.url), "utf8");
    expect(html).not.toMatch(/<link\b[^>]*rel=["']canonical["']/iu);
    expect(html).toContain('src="/src/app/main.tsx"');
    expect(html).not.toMatch(/<meta\b[^>]*name=["']robots["'][^>]*content=["']noindex/iu);
  });

  it.each(CRAWLERS)("%s와 실제 검색 크롤러에 같은 공개 정보를 요청한다", async (userAgent) => {
    const html = `<html><head><link rel="canonical" href="${ORIGIN}/title/story"></head><body><main>공개 작품</main></body></html>`;
    const upstream = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(new URL(request.url).pathname).toBe("/api/og");
      expect(new URL(request.url).searchParams.get("slug")).toBe("story");
      return new Response(html, { headers: { Vary: "Origin, Accept-Encoding" } });
    });
    const response = await createCloudflareStaticGateway({ fetch: upstream })(
      new Request(`${ORIGIN}/title/story`, { headers: { "User-Agent": userAgent } }), environment(),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(html);
    expect(response.headers.get("Vary")).toBe("Origin, Accept-Encoding, User-Agent");
  });

  it.each([
    "/collaborate/positions", "/collaborate/gallery", "/collaborate/workspace",
    "/collaborate/%70ositions", "/collaborate/%67allery", "/collaborate/%77orkspace",
    "/create/series", "/create/%73eries", "/community/promote/%6Eew",
  ])("공개 목록·예약 경로 %s를 글 ID로 보내지 않는다", async (pathname) => {
    expect(isOgPagePath(pathname)).toBe(false);
    expect(mapDynamicPath(new URL(`${ORIGIN}${pathname}`))).toBeNull();
    const upstream = vi.fn<typeof fetch>();
    const env = environment();
    const response = await createCloudflareStaticGateway({ fetch: upstream })(
      new Request(`${ORIGIN}${pathname}`, { headers: { "User-Agent": "Googlebot/2.1" } }), env,
    );
    expect(await response.text()).toBe("SPA");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("실제 협업 글 ID와 공개 작품 별칭은 계속 올바르게 매핑한다", () => {
    expect(mapDynamicPath(new URL(`${ORIGIN}/collaborate/positions-team`))?.get("collaborationPostId"))
      .toBe("positions-team");
    expect(mapDynamicPath(new URL(`${ORIGIN}/showcase/work/a%2520b`))?.get("creatorWorkId"))
      .toBe("a%20b");
  });

  it.each(["/author/%E0%A4%A", "/title/%ZZ", "/collaborate/%ZZ"])(
    "깨진 URL 인코딩 %s를 정상 SPA로 숨기지 않는다",
    async (pathname) => {
      const upstream = vi.fn<typeof fetch>();
      const env = environment();
      const response = await createCloudflareStaticGateway({ fetch: upstream })(
        new Request(`${ORIGIN}${pathname}`, { headers: { "User-Agent": "Googlebot/2.1" } }), env,
      );
      expect(response.status).toBe(404);
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex,nofollow,noarchive");
      expect(upstream).not.toHaveBeenCalled();
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
    },
  );

  it.each([400, 401, 403, 404, 405, 410, 422, 429, 451, 502, 503, 504])(
    "원본 HTTP %s를 SPA 200으로 바꾸거나 정상 캐시에 저장하지 않는다",
    async (status) => {
      const cache = createMemoryEdgeCache();
      const upstream = vi.fn<typeof fetch>(async () => new Response("제공할 수 없는 문서", { status }));
      const env = environment();
      const gateway = createCloudflareStaticGateway({ fetch: upstream, cache });
      for (const userAgent of CRAWLERS) {
        const response = await gateway(new Request(`${ORIGIN}/title/story`, {
          headers: { "User-Agent": userAgent },
        }), env);
        expect(response.status).toBe(status);
        expect(await response.text()).toBe("제공할 수 없는 문서");
      }
      expect(env.ASSETS.fetch).not.toHaveBeenCalled();
      expect(upstream).toHaveBeenCalledTimes(2);
      expect(cache.size).toBe(0);
    },
  );

  it("연결 실패를 정상 HTML로 숨기거나 내부 예외를 노출하지 않는다", async () => {
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>(async () => {
      throw new Error("private backend detail");
    }) });
    const response = await gateway(new Request(`${ORIGIN}/title/story`, {
      headers: { "User-Agent": "Googlebot/2.1" },
    }), env);
    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).not.toContain("private backend detail");
    expect(env.ASSETS.fetch).not.toHaveBeenCalled();
  });

  it("이전 빈 문서 캐시를 읽지 않고 새 본문·noindex를 함께 캐시한다", async () => {
    const cache = createMemoryEdgeCache();
    await cache.put(new Request(`${ORIGIN}/__og-edge-cache/title/story`), new Response("오래된 빈 문서"));
    const robots = "noindex,nofollow,noarchive";
    const upstream = vi.fn<typeof fetch>(async () => new Response("<main>공개된 작품 정보</main>", {
      headers: { "X-Robots-Tag": robots, "Cache-Control": "public, max-age=60" },
    }));
    const env = environment();
    const gateway = createCloudflareStaticGateway({ fetch: upstream, cache });
    for (const userAgent of CRAWLERS) {
      const response = await gateway(new Request(`${ORIGIN}/title/story`, {
        headers: { "User-Agent": userAgent },
      }), env);
      expect(await response.text()).toBe("<main>공개된 작품 정보</main>");
      expect(response.headers.get("X-Robots-Tag")).toBe(robots);
      expect(response.headers.get("Vary")).toBe("User-Agent");
    }
    expect(upstream).toHaveBeenCalledOnce();
    const browser = await gateway(new Request(`${ORIGIN}/title/story`, {
      headers: { "User-Agent": "Mozilla/5.0" },
    }), env);
    expect(await browser.text()).toBe("SPA");
    expect(browser.headers.get("Vary")).toBe("Accept-Encoding, User-Agent");
  });

  it("HEAD 요청은 캐시 미스 시 Cache.put을 호출하지 않고 색인 제외 헤더를 보존한다", async () => {
    const cache = { match: vi.fn(async () => undefined), put: vi.fn(async () => undefined) };
    const upstream = vi.fn<typeof fetch>(async () => new Response(null, {
      headers: { "X-Robots-Tag": "noindex,nofollow,noarchive" },
    }));
    const response = await createCloudflareStaticGateway({ fetch: upstream, cache })(
      new Request(`${ORIGIN}/title/story`, { method: "HEAD", headers: { "User-Agent": "Googlebot/2.1" } }),
      environment(),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex,nofollow,noarchive");
    expect(cache.match).toHaveBeenCalledOnce();
    expect(cache.put).not.toHaveBeenCalled();
  });

  describe("앱 셸의 첫 응답에 넣는 대표 주소", () => {
    const shell = readFileSync(new URL("../../../apps/web/index.html", import.meta.url), "utf8");
    const canonicals = (html: string) => [...html.matchAll(/<link\b[^>]*rel=["']canonical["'][^>]*href="([^"]*)"/giu)]
      .map((match) => match[1]);

    async function openDocument(pathname: string, init: RequestInit = {}) {
      const env = {
        ASSETS: {
          fetch: vi.fn(async (request: Request) => (new URL(request.url).pathname === "/"
            ? new Response(request.method === "HEAD" ? null : shell, {
              headers: { "content-type": "text/html; charset=utf-8", etag: '"root-shell"' },
            })
            : new Response(null, { status: 404 }))),
        },
      };
      return createCloudflareStaticGateway({ fetch: vi.fn<typeof fetch>() })(
        new Request(`${ORIGIN}${pathname}`, { headers: { "User-Agent": "Googlebot/2.1", accept: "text/html" }, ...init }),
        env,
      );
    }

    it.each([
      ["/recommend", "/recommend"],
      ["/recommend/", "/recommend"],
      ["/explore", "/explore"],
      ["/explore?genre=%EC%95%A1%EC%85%98", "/explore"],
      ["/explore?minRating=4.5&sort=rating", "/explore"],
      ["/learn/lessons/color-script", "/learn/lessons/color-script"],
    ])("%s 첫 응답의 대표 주소는 %s", async (pathname, expected) => {
      const response = await openDocument(pathname);
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(canonicals(html)).toEqual([`${ORIGIN}${expected}`]);
      expect(html).toContain(`<meta property="og:url" content="${ORIGIN}${expected}" />`);
      expect(html.indexOf('rel="canonical"')).toBeLessThan(html.indexOf("</head>"));
      expect(response.headers.get("etag")).toMatch(/^W\/"root-shell-[0-9a-f]{8}"$/u);
      expect(response.headers.get("etag")).not.toBe('"root-shell"');
    });

    it.each(["/studio/character", "/create?topic=career", "/search?q=test", "/settings"])(
      "색인하지 않는 %s에는 대표 주소를 넣지 않고 셸을 그대로 돌려준다",
      async (pathname) => {
        const response = await openDocument(pathname);
        expect(await response.text()).toBe(shell);
        expect(response.headers.get("etag")).toBe('"root-shell"');
      },
    );

    it("HEAD는 본문 없이 같은 약한 ETag와 머리글을 돌려주고 If-None-Match 적중 시 304를 반환한다", async () => {
      const getRes = await openDocument("/recommend");
      const weakEtag = getRes.headers.get("etag");
      expect(weakEtag).toMatch(/^W\/"root-shell-[0-9a-f]{8}"$/u);

      const headRes = await openDocument("/recommend", { method: "HEAD" });
      expect(headRes.status).toBe(200);
      expect(await headRes.text()).toBe("");
      expect(headRes.headers.get("etag")).toBe(weakEtag);

      const notModified = await openDocument("/recommend", {
        headers: { "User-Agent": "Googlebot/2.1", accept: "text/html", "if-none-match": weakEtag! },
      });
      expect(notModified.status).toBe(304);
      expect(notModified.body).toBeNull();
      expect(notModified.headers.get("etag")).toBe(weakEtag);
    });

    it("경로에 섞인 따옴표와 태그 문자를 속성 밖으로 내보내지 않는다", () => {
      const html = withDocumentCanonical("<html><head></head></html>", `${ORIGIN}/learn/a'&"><script>`);
      expect(html).toBe(
        `<html><head><link rel="canonical" href="${ORIGIN}/learn/a&#39;&amp;&quot;&gt;&lt;script&gt;" /></head></html>`,
      );
    });
  });

  it.each(["*", "Origin, user-agent"])("기존 Vary %s를 중복하거나 약화하지 않는다", (vary) => {
    expect(withCrawlerVary(new Response(null, { headers: { Vary: vary } })).headers.get("Vary")).toBe(vary);
  });
});
