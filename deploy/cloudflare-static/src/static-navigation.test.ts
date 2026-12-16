import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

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
    const filePrefixPattern = /^\/(?:offline-draw|sw\.js|i18n|data|assets|vrm|audio|wasm|speculation-rules\.json)(?:\/|$)/u;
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
});
