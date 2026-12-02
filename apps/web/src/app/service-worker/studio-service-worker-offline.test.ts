import { describe, expect, it, vi } from "vitest";

import {
  hasPreparedStudioDrawingResources,
  isAllowedStandaloneOfflineHtmlRedirect,
  prepareStudioOfflineResources,
} from "./studio-service-worker-offline";

describe("Studio offline preparation", () => {
  it("accepts reviewed standalone emergency drawing HTML", async () => {
    const cached = new Map<string, Response>([
      [
        "/offline-draw/index.html",
        new Response("<!doctype html><title>Emergency drawing</title>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      ],
    ]);
    const report = await prepareStudioOfflineResources({
      origin: "https://toonstudio.test",
      buildId: "offline-html",
      urls: [],
      shellUrls: [],
      criticalUrls: ["/offline-draw/index.html"],
      warmUrls: [],
      read: async (url) => cached.get(url)?.clone(),
      write: vi.fn(),
    });

    expect(report).toMatchObject({ checked: 1, cached: 1, complete: true, missing: [] });
  });

  it.each([
    ["/fonts/pretendard/v1.3.9/PretendardVariable.subset.81.woff2", "font/woff2"],
    ["/brand/luminous-atelier-20261114/icon-studio-pen-ink.webp", "image/webp"],
  ])("기기 확인에서 %s의 콘텐츠 형식을 검증한다", async (url, mime) => {
    const options = {
      origin: "https://toonstudio.test", buildId: "offline-ui", urls: [], shellUrls: [],
      criticalUrls: [], warmUrls: [], drawingUrls: [url], write: vi.fn(),
      fetcher: vi.fn(async () => new Response("{}", { headers: { "content-type": "application/json" } })),
    };
    const ready = await prepareStudioOfflineResources({ ...options,
      read: async () => new Response("font-or-icon", { headers: { "content-type": mime } }),
    });
    expect(ready).toMatchObject({ checked: 1, cached: 1, complete: true });
    const invalid = await prepareStudioOfflineResources({ ...options, read: async () => undefined });
    expect(invalid.complete).toBe(false);
    expect(invalid.missing).toContain(url);
  });

  it("still rejects an HTML error page masquerading as JavaScript", async () => {
    const htmlError = () => new Response("<!doctype html><title>Not found</title>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    const report = await prepareStudioOfflineResources({
      origin: "https://toonstudio.test",
      buildId: "html-error",
      urls: [],
      shellUrls: [],
      criticalUrls: ["/bootstrap-compat.js"],
      warmUrls: [],
      read: async () => htmlError(),
      write: vi.fn(),
      fetcher: async () => htmlError(),
    });

    expect(report.complete).toBe(false);
    expect(report.missing).toContain("/bootstrap-compat.js");
  });

  it("Cloudflare pretty-URL 리다이렉트를 거친 오프라인 드로잉 HTML 2종을 정상 캐시하고 교차 출처·임의 경로 리다이렉트는 차단한다", async () => {
    const store = new Map<string, Response>();
    const makeRedirectedHtml = (finalUrl: string) => {
      const response = new Response("<!doctype html><title>Offline draw</title>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      Object.defineProperty(response, "redirected", { value: true });
      Object.defineProperty(response, "url", { value: finalUrl });
      return response;
    };

    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      expect(init?.redirect).toBe("follow");
      if (href.endsWith("/offline-draw/index.html")) {
        return makeRedirectedHtml("https://www.toonstudio.cloud/offline-draw");
      }
      if (href.endsWith("/offline-draw/portable.html")) {
        return makeRedirectedHtml("https://www.toonstudio.cloud/offline-draw/portable");
      }
      throw new Error(`unexpected fetch: ${href}`);
    }) as unknown as typeof fetch;

    const report = await prepareStudioOfflineResources({
      origin: "https://www.toonstudio.cloud",
      buildId: "cf-pretty-url",
      urls: [],
      shellUrls: [],
      criticalUrls: ["/offline-draw/index.html", "/offline-draw/portable.html"],
      warmUrls: [],
      read: async (url) => store.get(url)?.clone(),
      write: async (url, response) => { store.set(url, response.clone()); },
      fetcher,
    });

    expect(report).toMatchObject({ checked: 2, cached: 2, complete: true, missing: [] });
    expect(store.get("/offline-draw/index.html")?.redirected).toBe(false);
    expect(store.get("/offline-draw/portable.html")?.redirected).toBe(false);

    // 교차 출처 또는 임의 경로 리다이렉트는 여전히 차단한다.
    expect(
      isAllowedStandaloneOfflineHtmlRedirect(
        "/offline-draw/index.html",
        { redirected: true, url: "https://evil.example/offline-draw" },
        "https://www.toonstudio.cloud",
      ),
    ).toBe(false);
    expect(
      isAllowedStandaloneOfflineHtmlRedirect(
        "/offline-draw/index.html",
        { redirected: true, url: "https://www.toonstudio.cloud/studio" },
        "https://www.toonstudio.cloud",
      ),
    ).toBe(false);
  });

  it("오프라인 준비 리소스가 1024개를 초과(예: 1067개)해도 정상 준비 완료로 판정한다", async () => {
    const drawingUrls = Array.from({ length: 1067 }, (_, i) => `/assets/chunk-${i}.js`);
    const okJs = new Response("export {};", {
      headers: { "content-type": "application/javascript; charset=utf-8" },
    });

    const ready = await hasPreparedStudioDrawingResources({
      origin: "https://www.toonstudio.cloud",
      shellUrls: [],
      criticalUrls: [],
      warmUrls: [],
      drawingUrls,
      read: async () => okJs.clone(),
    });

    expect(ready).toBe(true);
  });
});
