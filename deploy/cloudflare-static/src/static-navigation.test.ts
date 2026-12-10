import { describe, expect, it, vi } from "vitest";

import { createCloudflareStaticGateway } from "./index";

const ORIGIN = "https://www.toonstudio.cloud";
const SHELL = "<!doctype html><title>툰스튜디오</title>";

function setup() {
  const upstream = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }));
  const fetchAsset = vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    const body = request.method === "HEAD" ? null : SHELL;
    if (path === "/" || path === "/product-tour") {
      return new Response(body, { headers: { "content-type": "text/html", "cross-origin-opener-policy": "same-origin" } });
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
  it.each(["/assets/editor-old.js", "/assets/editor-old.css", "/sw.js", "/data/missing", "/assets/editor%2ejs"])("%s 누락은 내비게이션에도 404/no-store", async (path) => {
    const { request, fetchAsset, upstream } = setup();
    const response = await request(path, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).not.toContain("text/html");
    expect(await response.text()).not.toContain(SHELL);
    expect(fetchAsset).toHaveBeenCalledTimes(1);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/studio/works/draft_123", "/market", "/title/nw-20853"])("%s 문서로 직접 열면 앱 셸을 반환", async (path) => {
    const { request, upstream } = setup();
    const response = await request(path, { headers: { "sec-fetch-mode": "navigate", accept: "text/html" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(await response.text()).toBe(SHELL);
    expect(upstream).not.toHaveBeenCalled();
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
});
