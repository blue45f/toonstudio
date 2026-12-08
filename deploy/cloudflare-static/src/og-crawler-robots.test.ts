import { describe, expect, it, vi } from "vitest";

import { createCloudflareStaticGateway } from "./index";

describe("크롤러 HTML의 색인 제외 헤더 전달", () => {
  it.each(["nw-846883", "nw-822640"])("성인 작품 %s의 canonical과 noindex를 엣지가 보존한다", async (slug) => {
    const canonical = `https://www.toonstudio.cloud/title/${slug}`;
    const robots = "noindex,nofollow,noarchive";
    const html = `<html><head><link rel="canonical" href="${canonical}"><meta name="robots" content="${robots}"></head><body></body></html>`;
    const upstream = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(new URL(request.url).pathname).toBe("/api/og");
      expect(new URL(request.url).searchParams.get("slug")).toBe(slug);
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Robots-Tag": robots,
          "Cache-Control": "public, max-age=300, s-maxage=3600",
        },
      });
    });
    const assets = vi.fn(async () => new Response("SPA"));
    const gateway = createCloudflareStaticGateway({ fetch: upstream });
    const response = await gateway(new Request(canonical, {
      headers: { "User-Agent": "Googlebot/2.1", "Sec-Fetch-Mode": "navigate" },
    }), { CORE_API_ORIGIN: "https://core.example.test", ASSETS: { fetch: assets } });

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Robots-Tag")).toBe(robots);
    expect(await response.text()).toBe(html);
    expect(upstream).toHaveBeenCalledOnce();
    expect(assets).not.toHaveBeenCalled();
  });
});
