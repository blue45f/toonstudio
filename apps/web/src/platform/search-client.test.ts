import { afterEach, describe, expect, it, vi } from "vitest";

import { collectCatalogRangeTitleKeys } from "./catalog-range-search/catalog-range-index-client";
import { encodeCatalogRangeIndex } from "./catalog-range-search/catalog-range-index-format";
import { clearSearchClientCacheForTests, fetchSearchResponse } from "./search-client";

import type { Title } from "@/shared/lib/types";

const RANGE_OBJECT_PATH = `/assets/search/catalog-range-${"b".repeat(64)}.bin`;

function rangeTitle(index: number, name: string): Title {
  return {
    id: `range-${index}`, slug: `range-${index}`, type: index % 2 === 0 ? "webtoon" : "webnovel", title: name,
    author: "작가", genres: [], tags: index % 2 === 0 ? ["회귀"] : ["성장"], synopsis: "", cover: ["#000000", "#111111"],
    status: "ongoing", ageRating: "all", releaseYear: 2024, availability: [],
    stats: {
      views: 1, likes: 1, bookmarks: 1, ratingAvg: 4, ratingCount: 1, ratingDist: [0, 0, 0, 1, 0],
      rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0,
    },
  };
}

/** Worker가 R2 객체를 206으로 내주는 것과 같은 응답을 만든다. */
function rangeIndexedFetch(titles: readonly Title[]) {
  const encoded = encodeCatalogRangeIndex(titles.map((row) => ({ row, keys: collectCatalogRangeTitleKeys(row) })), 1024);
  const manifest = { ...encoded.manifest, objectPath: RANGE_OBJECT_PATH };
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/assets/search/catalog-range-manifest.json") return new Response(JSON.stringify(manifest));
    if (url === RANGE_OBJECT_PATH) {
      const [, start, end] = /^bytes=(\d+)-(\d+)$/u.exec(new Headers(init?.headers).get("range") ?? "") ?? [];
      return new Response(encoded.bytes.slice(Number(start), Number(end) + 1), {
        status: 206,
        headers: { "content-range": `bytes ${start}-${end}/${encoded.bytes.byteLength}` },
      });
    }
    return new Response(JSON.stringify({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] }));
  });
}

describe("search-client", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearSearchClientCacheForTests();
    vi.restoreAllMocks();
  });

  it("requests GET /api/search with credentials: omit and cache: default", async () => {
    const payload = {
      items: [],
      typeCount: { webtoon: 0, webnovel: 0 },
      topTags: [],
    };
    const mockFetch = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(fetchSearchResponse("sort=relevance&q=test")).resolves.toEqual(payload);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [input, init] = mockFetch.mock.calls[0] as unknown as [RequestInfo | URL, RequestInit];
    expect(input).toBe("/api/search?sort=relevance&q=test");
    expect(init).toMatchObject({ cache: "default", credentials: "omit" });
  });

  it("dedupes identical in-flight search requests", async () => {
    const payload = {
      items: [],
      typeCount: { webtoon: 0, webnovel: 0 },
      topTags: [],
    };
    let resolveResponse!: (response: Response) => void;
    const mockFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const first = fetchSearchResponse("sort=relevance&q=dedupe");
    const second = fetchSearchResponse("sort=relevance&q=dedupe");

    expect(mockFetch).toHaveBeenCalledTimes(1);
    resolveResponse(new Response(JSON.stringify(payload), { status: 200 }));

    await expect(Promise.all([first, second])).resolves.toEqual([payload, payload]);
  });

  it("serves repeated completed searches from the short-lived cache", async () => {
    const payload = {
      items: [],
      typeCount: { webtoon: 0, webnovel: 0 },
      topTags: [],
    };
    const mockFetch = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await fetchSearchResponse("sort=relevance&q=cached");
    await fetchSearchResponse("sort=relevance&q=cached");

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("lets callers abandon stale searches without failing the shared request", async () => {
    let resolveResponse!: (response: Response) => void;
    const mockFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const controller = new AbortController();

    const abandoned = fetchSearchResponse("sort=relevance&q=abort", controller.signal);
    controller.abort();

    await expect(abandoned).rejects.toMatchObject({ name: "AbortError" });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    resolveResponse(
      new Response(JSON.stringify({ items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] }), { status: 200 })
    );
    await expect(fetchSearchResponse("sort=relevance&q=abort")).resolves.toMatchObject({ items: [] });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
  it("keeps saved IDs out of URLs and includes the standard CSRF proof", async () => {
    const payload = { items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] };
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(payload)));
    globalThis.fetch = mockFetch;
    await fetchSearchResponse("ids=work-159&page=1&pageSize=24");
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/search");
    expect(init?.method).toBe("POST");
    expect(init).toMatchObject({ cache: "no-store", credentials: "include" });
    expect(new Headers(init?.headers).get("x-toonstudio-csrf")).toBe("1");
    expect(JSON.parse(String(init?.body))).toEqual({ ids: "work-159", page: "1", pageSize: "24" });
  });

  it("answers 2-syllable Korean queries from the R2 206 range index without waking /api/search", async () => {
    const titles = Array.from({ length: 90 }, (_, index) => rangeTitle(index, index % 3 === 0 ? `회귀한 레벨 ${index}` : `평범한 일상 ${index}`));
    const mockFetch = rangeIndexedFetch(titles);
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const response = await fetchSearchResponse("q=%EB%A0%88%EB%B2%A8&page=2&pageSize=12");

    expect(mockFetch.mock.calls.map(([input]) => String(input)).some((url) => url.startsWith("/api/"))).toBe(false);
    expect(response.total).toBe(30);
    expect(response.pagination).toEqual({ page: 2, pageSize: 12, total: 30, hasMore: true, nextPage: 3 });
    expect(response.items.map((item) => item.id)).toEqual(Array.from({ length: 12 }, (_, index) => `range-${(index + 12) * 3}`));
    expect(response.typeCountScope).toBe("page");
    expect(response.typeCount.webtoon + response.typeCount.webnovel).toBe(12);
  });

  it("falls back to /api/search when the range index is not published or the query has extra filters", async () => {
    const payload = { items: [], typeCount: { webtoon: 0, webnovel: 0 }, topTags: [] };
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => String(input).startsWith("/assets/search/")
      ? new Response(null, { status: 404 })
      : new Response(JSON.stringify(payload)));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    await expect(fetchSearchResponse("q=%ED%99%94%EC%82%B0")).resolves.toEqual(payload);
    await expect(fetchSearchResponse("q=%ED%99%94%EC%82%B0&type=webtoon")).resolves.toEqual(payload);
    const urls = mockFetch.mock.calls.map(([input]) => String(input));
    expect(urls).toEqual([
      "/assets/search/catalog-range-manifest.json",
      "/api/search?q=%ED%99%94%EC%82%B0",
      "/api/search?q=%ED%99%94%EC%82%B0&type=webtoon",
    ]);
  });

});
