import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  BUILD_GENERATED_EARLY_HINT_TARGETS,
  CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES,
  MATERIALIZED_WASM_EARLY_HINT_TARGETS,
  MAX_ROUTE_SPECIFIC_EARLY_HINTS,
  ROUTE_EARLY_HINT_RULES,
  resolveRouteEarlyHintLinks,
} from "./route-early-hints";
import { applyDocumentRouteHeaders, applyRootHintHeaders, resolveConfiguredRootPreloadLinks, serveStaticNavigation } from "./static-navigation";

import { createCloudflareStaticGateway } from "./index";

const ORIGIN = "https://www.toonstudio.cloud";
const SHELL = "<!doctype html><title>툰스튜디오</title>";

function setup() {
  const upstream = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }));
  const fetchAsset = vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    const body = request.method === "HEAD" ? null : SHELL;
    // 실제 Cloudflare _headers에서 루트(/)는 COOP/COEP를 포함하지 않는다(/studio·/draw-app 전용).
    if (path === "/" || path === "/product-tour") {
      return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (path === "/assets/editor-kept.js") {
      return new Response("export {}", { headers: { "content-type": "application/javascript", "cache-control": "public, max-age=31536000, immutable" } });
    }
    return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=31536000, immutable" } });
  });
  const gateway = createCloudflareStaticGateway({ fetch: upstream });
  return { fetchAsset, upstream, request: (path: string, init?: RequestInit) => gateway(new Request(ORIGIN + path, init), {
    ASSETS: { fetch: fetchAsset },
  }) };
}

describe("운영 정적 파일과 앱 문서의 폴백 분리", () => {
  it.each(["/assets/editor-old.js", "/assets/editor-old.css", "/sw.js", "/data/missing", "/assets/editor%2ejs", "/wasm/missing.wasm", "/speculation-rules.json"])("%s 누락은 내비게이션에도 404/no-store", async (path) => {
    const { request, fetchAsset, upstream } = setup();
    const response = await request(path, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).not.toContain("text/html");
    expect(await response.text()).not.toContain(SHELL);
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/studio", "/studio/character", "/studio/works/draft_123", "/market", "/title/nw-20853"])("%s 문서로 직접 열면 앱 셸과 경로별 격리 헤더를 반환", async (path) => {
    const { request, upstream } = setup();
    const response = await request(path, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-cache");
    if (path === "/studio" || path.startsWith("/studio/")) {
      expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
      expect(response.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
      expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
    } else {
      expect(response.headers.get("cross-origin-opener-policy")).toBeNull();
      expect(response.headers.get("cross-origin-embedder-policy")).toBeNull();
    }
    expect(await response.text()).toBe(SHELL);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("Node.js fetch(sec-fetch-mode: cors) 배포 점검도 명시적 text/html 요청이면 SPA 문서와 COOP/COEP를 반환한다", async () => {
    const { request } = setup();
    const studio = await request("/studio", {
      headers: {
        "sec-fetch-mode": "cors",
        "sec-fetch-dest": "empty",
        accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
    });
    expect(studio.status).toBe(200);
    expect(studio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(studio.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    expect(await studio.text()).toBe(SHELL);

    const scriptSubresource = await request("/studio/not-a-script", {
      headers: {
        "sec-fetch-mode": "no-cors",
        "sec-fetch-dest": "script",
        accept: "text/html,*/*",
      },
    });
    expect(scriptSubresource.status).toBe(404);

    const encodedStudio = await request("/%73tudio/", {
      headers: { "sec-fetch-mode": "navigate", accept: "text/html" },
    });
    expect(encodedStudio.status).toBe(200);
    expect(encodedStudio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(encodedStudio.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    expect(encodedStudio.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");

    const trailingSlashSearch = await request("/search/", {
      headers: { "sec-fetch-mode": "navigate", accept: "text/html" },
    });
    expect(trailingSlashSearch.status).toBe(200);
    expect(trailingSlashSearch.headers.get("x-robots-tag")).toBe("noindex, follow");
  });

  it("Fetch Metadata 없는 클라이언트의 HEAD 문서 접근과 API형 JSON 요청을 구분", async () => {
    const { request } = setup();
    const head = await request("/studio/works/draft_123", { method: "HEAD", headers: { accept: "text/html" } });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect((await request("/studio/works/draft_123", { headers: { accept: "application/json" } })).status).toBe(404);
    expect((await request("/studio/works/draft_123", { headers: { "sec-fetch-mode": "cors", accept: "*/*" } })).status).toBe(404);
  });

  it("이미 있는 prerender와 보존한 청크는 원본 바이트와 캐시를 유지", async () => {
    const { request, fetchAsset } = setup();
    expect(await (await request("/product-tour")).text()).toBe(SHELL);
    const chunk = await request("/assets/editor-kept.js");
    expect(chunk.headers.get("cache-control")).toContain("immutable");
    expect(await chunk.text()).toBe("export {}");
    expect(fetchAsset).toHaveBeenCalledTimes(2);
  });

  it("config/http-response-headers.json의 모든 문서 경로 규칙과 1:1 동기화를 유지한다", () => {
    const policy = JSON.parse(
      readFileSync(new URL("../../../config/http-response-headers.json", import.meta.url), "utf8"),
    ) as {
      headers?: Array<{
        source?: string;
        headers?: Array<{ key?: string; value?: string }>;
      }>;
    };
    const filePrefixPattern = /^\/(?:offline-draw|sw\.js|i18n|data|assets|vrm|audio|fonts|wasm|speculation-rules\.json|\.vite)(?:\/|$)/u;
    const documentRules = (policy.headers ?? []).filter(
      (rule): rule is { source: string; headers: Array<{ key: string; value: string }> } =>
        typeof rule.source === "string"
        && rule.source !== "/(.*)"
        && !filePrefixPattern.test(rule.source)
        && Array.isArray(rule.headers),
    );
    expect(documentRules.length).toBeGreaterThanOrEqual(20);
    for (const rule of documentRules) {
      const samplePath = rule.source.replace("(.*", "sample-segment").replace(")", "");
      const headers = new Headers();
      applyDocumentRouteHeaders(samplePath, headers);
      for (const expected of rule.headers) {
        expect(headers.get(expected.key), `${rule.source} -> ${expected.key}`).toBe(expected.value);
      }
    }
  });

  it("HTML 문서 응답에 Early Hints Link preload와 Speculation-Rules 헤더를 포함한다", async () => {
    const { request } = setup();
    const rootRes = await request("/");
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get("link")).toContain("rel=preload; as=font");
    expect(rootRes.headers.get("speculation-rules")).toBe('"/speculation-rules.json"');

    const studioRes = await request("/studio", { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
    expect(studioRes.headers.get("link")).toContain("rel=preload; as=font");
    expect(studioRes.headers.get("speculation-rules")).toBe('"/speculation-rules.json"');

    const errorHtmlRes = await serveStaticNavigation(
      new Request("https://www.toonstudio.cloud/oops", { headers: { accept: "text/html" } }),
      new URL("https://www.toonstudio.cloud/oops"),
      {
        fetch: vi.fn(async () => new Response("<h1>Server Error</h1>", {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        })),
      },
    );
    expect(errorHtmlRes.status).toBe(500);
    expect(errorHtmlRes.headers.get("link")).toBeNull();
    expect(errorHtmlRes.headers.get("speculation-rules")).toBeNull();
  });

  it("appends build-synced preload links without duplicating existing Link targets and falls back cleanly", () => {
    expect(resolveConfiguredRootPreloadLinks()).toEqual([
      '</fonts/space-grotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
    ]);

    const mutableGlobal = globalThis as { __TOONSTUDIO_ROOT_PRELOAD_LINKS__?: string[] };
    const previous = mutableGlobal.__TOONSTUDIO_ROOT_PRELOAD_LINKS__;
    try {
      const configured = ["</assets/a.js>; rel=preload; as=script; crossorigin"];
      mutableGlobal.__TOONSTUDIO_ROOT_PRELOAD_LINKS__ = configured;
      const first = resolveConfiguredRootPreloadLinks();
      expect(first).toContain("</assets/a.js>; rel=preload; as=script; crossorigin");
      expect(Object.isFrozen(first)).toBe(true);

      // In-place mutation of the configured global array must invalidate the snapshot cache.
      configured.push("</assets/b.css>; rel=preload; as=style; crossorigin");
      const second = resolveConfiguredRootPreloadLinks();
      expect(second).toContain("</assets/b.css>; rel=preload; as=style; crossorigin");
      expect(second).not.toBe(first);
    } finally {
      if (previous === undefined) delete mutableGlobal.__TOONSTUDIO_ROOT_PRELOAD_LINKS__;
      else mutableGlobal.__TOONSTUDIO_ROOT_PRELOAD_LINKS__ = previous;
    }

    const headers = new Headers({
      link: '</fonts/space-grotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
    });
    const synced = [
      '</fonts/space-grotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4C_k3HqU.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin',
      "</assets/bootstrap-theme-deadbeef.js>; rel=preload; as=script; crossorigin",
      "</assets/SpectrumNavIcon-css123.css>; rel=preload; as=style; crossorigin",
    ];
    applyRootHintHeaders(headers, synced);
    applyRootHintHeaders(headers, synced);

    const linkHeader = headers.get("link") ?? "";
    expect(linkHeader.match(/space-grotesk/gu)).toHaveLength(1);
    expect(linkHeader.match(/bootstrap-theme-deadbeef\.js/gu)).toHaveLength(1);
    expect(linkHeader.match(/SpectrumNavIcon-css123\.css/gu)).toHaveLength(1);
    expect(headers.get("speculation-rules")).toBe('"/speculation-rules.json"');
  });

  it("경로별 103 Early Hints Link를 분기하고 공통 루트 힌트와 중복 없이 합친다", async () => {
    const { request } = setup();
    const navigate = { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } };
    const studio = await request("/studio/works/draft_1", navigate);
    expect(studio.headers.get("link")).toContain("</wasm/studio-wasm64-drawing-core.wasm>; rel=preload; as=fetch");
    expect(studio.headers.get("link")).not.toContain("/data/catalog/manifest.json");

    const search = await request("/search", navigate);
    expect(search.headers.get("link")).toContain('</data/catalog/manifest.json>; rel=preload; as=fetch; type="application/json"; crossorigin');
    expect(search.headers.get("link")).not.toContain("studio-wasm64");
    expect(search.headers.get("link")?.match(/space-grotesk/gu)).toHaveLength(1);

    // `/`는 CreatorHomeExperience를 그려 /data/home.json을 요청하지 않으므로 불필요한 preload를 붙이지 않는다.
    const rootHome = await request("/", navigate);
    expect(rootHome.headers.get("link")).not.toContain("/data/home.json");

    // `/discover`는 첫 페인트에서 무조건 /data/home.json을 읽고 manifest.json은 읽지 않는다.
    const discover = await request("/discover", navigate);
    expect(discover.headers.get("link")).toContain('</data/home.json>; rel=preload; as=fetch; type="application/json"; crossorigin');
    expect(discover.headers.get("link")).not.toContain("/data/catalog/manifest.json");

    // `/ranking` 기본 탭은 popular-all.json과 manifest.json을 모두 선로딩하고, 비기본 필터에서는 popular-all.json을 뺀다.
    const rankingDefault = await request("/ranking", navigate);
    expect(rankingDefault.headers.get("link")).toContain('</data/ranking/popular-all.json>; rel=preload; as=fetch; type="application/json"; crossorigin');
    expect(rankingDefault.headers.get("link")).toContain('</data/catalog/manifest.json>; rel=preload; as=fetch; type="application/json"; crossorigin');

    const rankingRating = await request("/ranking?axis=rating", navigate);
    expect(rankingRating.headers.get("link")).not.toContain("/data/ranking/popular-all.json");
    expect(rankingRating.headers.get("link")).toContain('</data/catalog/manifest.json>; rel=preload; as=fetch; type="application/json"; crossorigin');

    const market = await request("/market/library", navigate);
    expect(market.headers.get("link")).not.toContain("as=fetch");

    // 프리렌더된 문서(존재하는 HTML)도 같은 경로 계약을 받는다.
    const prerendered = await serveStaticNavigation(
      new Request(`${ORIGIN}/draw-app`, navigate),
      new URL(`${ORIGIN}/draw-app`),
      { fetch: vi.fn(async () => new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } })) },
    );
    expect(prerendered.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(prerendered.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
  });

  it("경로 전용 힌트는 상한 이하이고 fetch 힌트는 모두 crossorigin이며 대상 파일이 저장소에 있다", () => {
    for (const rule of ROUTE_EARLY_HINT_RULES) {
      const links = resolveRouteEarlyHintLinks(rule.prefix);
      expect(links.length).toBeGreaterThan(0);
      expect(links.length).toBeLessThanOrEqual(MAX_ROUTE_SPECIFIC_EARLY_HINTS);
      for (const link of links) {
        if (link.includes("as=fetch")) expect(link).toMatch(/; crossorigin$/u);
        const target = /<([^>]+)>/u.exec(link)?.[1] ?? "";
        if (BUILD_GENERATED_EARLY_HINT_TARGETS.includes(target)) {
          const generator = readFileSync(new URL("../../../scripts/build-static-catalog.ts", import.meta.url), "utf8");
          expect(generator, target).toContain(`"${target.replace(/^\/data\//u, "")}"`);
          continue;
        }
        if (MATERIALIZED_WASM_EARLY_HINT_TARGETS.includes(target)) {
          const artifacts = readFileSync(new URL("../../../config/studio-wasm-artifacts.json", import.meta.url), "utf8");
          expect(artifacts, target).toContain(`"path": "apps/web/public${target}"`);
          continue;
        }
        expect(() => readFileSync(new URL(`../../../apps/web/public${target}`, import.meta.url)), target).not.toThrow();
      }
    }
    expect(resolveRouteEarlyHintLinks("/studios")).toEqual([]);
    expect(resolveRouteEarlyHintLinks("/search/")).toEqual(resolveRouteEarlyHintLinks("/search"));
  });

  it.each(CROSS_ORIGIN_ISOLATED_ROUTE_PREFIXES)("%s는 SharedArrayBuffer용 COOP/COEP를 _headers·응답 모두에서 고정한다", async (prefix) => {
    const staticHeaders = readFileSync(new URL("../../../apps/web/public/_headers", import.meta.url), "utf8");
    for (const block of [prefix, `${prefix}/*`]) {
      const section = staticHeaders.split(/\r?\n(?=\S)/u).find((candidate) => candidate.split(/\r?\n/u)[0] === block) ?? "";
      expect(section, block).toContain("Cross-Origin-Opener-Policy: same-origin");
      expect(section, block).toContain("Cross-Origin-Embedder-Policy: credentialless");
    }
    const { request } = setup();
    for (const path of [prefix, `${prefix}/nested/route`]) {
      const response = await request(path, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
      expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
      expect(response.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    }
    const sibling = await request(`${prefix}x`, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
    expect(sibling.headers.get("cross-origin-opener-policy")).toBeNull();
  });

  it("SPA 폴백 문서에 결정적 약한 ETag를 부여하고 If-None-Match 일치 시 shell.text()를 읽지 않고 304를 반환한다", async () => {
    const htmlWithHead = "<!doctype html><html><head><title>툰스튜디오</title></head><body></body></html>";
    const textSpy = vi.fn(async () => htmlWithHead);
    const makeShell = () => {
      const res = new Response(htmlWithHead, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", etag: '"shell-abc"' },
      });
      res.text = textSpy;
      return res;
    };
    const assets = {
      fetch: vi.fn(async (req: Request) => {
        if (new URL(req.url).pathname === "/") return makeShell();
        return new Response(null, { status: 404 });
      }),
    };

    const first = await serveStaticNavigation(
      new Request(`${ORIGIN}/recommend`, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } }),
      new URL(`${ORIGIN}/recommend`),
      assets,
    );
    expect(first.status).toBe(200);
    const etagRecommend = first.headers.get("etag");
    expect(etagRecommend).toMatch(/^W\/"shell-abc-[0-9a-f]{8}"$/u);
    expect(textSpy).toHaveBeenCalledTimes(1);

    // Different canonical path produces a distinct weak ETag.
    const explore = await serveStaticNavigation(
      new Request(`${ORIGIN}/explore`, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } }),
      new URL(`${ORIGIN}/explore`),
      assets,
    );
    expect(explore.headers.get("etag")).not.toBe(etagRecommend);
    expect(textSpy).toHaveBeenCalledTimes(2);

    // Conditional match short-circuits BEFORE shell.text().
    const notModified = await serveStaticNavigation(
      new Request(`${ORIGIN}/recommend/`, {
        headers: { "sec-fetch-mode": "navigate", accept: "text/html", "if-none-match": etagRecommend! },
      }),
      new URL(`${ORIGIN}/recommend/`),
      assets,
    );
    expect(notModified.status).toBe(304);
    expect(notModified.body).toBeNull();
    expect(notModified.headers.get("etag")).toBe(etagRecommend);
    expect(textSpy).toHaveBeenCalledTimes(2);
  });

  it("폰트 매니페스트·무버전 TTF와 무버전 WASM에 immutable을 붙이지 않고 버전 폰트만 장기 캐시한다", () => {
    const policy = JSON.parse(
      readFileSync(new URL("../../../config/http-response-headers.json", import.meta.url), "utf8"),
    ) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const cacheFor = (source: string) =>
      policy.headers.find((rule) => rule.source === source)?.headers.find((header) => header.key === "Cache-Control")?.value;
    expect(cacheFor("/fonts/(.*)")).toBe("public, max-age=300, stale-while-revalidate=3600");
    expect(cacheFor("/fonts/(.*)")).not.toContain("immutable");
    for (const versioned of [
      "/fonts/pretendard/v1.3.9/(.*)",
      "/fonts/nanum-myeongjo/v31/(.*)",
      "/fonts/space-grotesk/v22/(.*)",
    ]) {
      expect(cacheFor(versioned)).toBe("public, max-age=31536000, immutable");
    }
    const wasmRule = policy.headers.find((rule) => rule.source === "/wasm/(.*)");
    expect(wasmRule?.headers.find((h) => h.key === "Cache-Control")?.value).toBe("public, max-age=0, s-maxage=0, must-revalidate");
    expect(wasmRule?.headers.find((h) => h.key === "Cross-Origin-Embedder-Policy")?.value).toBe("credentialless");
    expect(wasmRule?.headers.find((h) => h.key === "Cross-Origin-Resource-Policy")?.value).toBe("same-origin");

    const staticHeaders = readFileSync(new URL("../../../apps/web/public/_headers", import.meta.url), "utf8");
    const block = (source: string) => staticHeaders.split(/\r?\n(?=\S)/u).find((b) => b.split(/\r?\n/u)[0] === source) ?? "";
    expect(block("/fonts/*")).toContain("Cache-Control: public, max-age=300, stale-while-revalidate=3600");
    expect(block("/fonts/pretendard/v1.3.9/*")).toContain("! Cache-Control");
    expect(block("/fonts/pretendard/v1.3.9/*")).toContain("Cache-Control: public, max-age=31536000, immutable");
    expect(block("/wasm/*")).toContain("Cache-Control: public, max-age=0, s-maxage=0, must-revalidate");
  });

  it("Accept-Language가 한국어가 아닐 때 /studio Early Hints에서 ko.json preload를 제외한다", async () => {
    expect(resolveRouteEarlyHintLinks("/studio", undefined, "en-US,en;q=0.9")).toEqual([
      '</wasm/studio-wasm64-drawing-core.wasm>; rel=preload; as=fetch; type="application/wasm"; crossorigin',
    ]);
    expect(resolveRouteEarlyHintLinks("/studio", undefined, "ko-KR,ko;q=0.9,en;q=0.8")).toContain(
      '</i18n/studio/ko.json>; rel=preload; as=fetch; type="application/json"; crossorigin',
    );
    expect(resolveRouteEarlyHintLinks("/studio", undefined, null)).toContain(
      '</i18n/studio/ko.json>; rel=preload; as=fetch; type="application/json"; crossorigin',
    );

    const { request } = setup();
    const enStudio = await request("/studio", {
      headers: { "sec-fetch-mode": "navigate", accept: "text/html", "accept-language": "en-US,en;q=0.9" },
    });
    expect(enStudio.headers.get("link")).toContain("/wasm/studio-wasm64-drawing-core.wasm");
    expect(enStudio.headers.get("link")).not.toContain("/i18n/studio/ko.json");

    const koStudio = await request("/studio", {
      headers: { "sec-fetch-mode": "navigate", accept: "text/html", "accept-language": "ko-KR,ko;q=0.9" },
    });
    expect(koStudio.headers.get("link")).toContain("/i18n/studio/ko.json");
  });
});
