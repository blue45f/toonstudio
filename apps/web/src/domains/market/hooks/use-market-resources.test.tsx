// @vitest-environment jsdom

import { randomUUID } from "node:crypto";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { authoritativeMarketCacheKey } from "../models/market-authority";
import { useMarketResources } from "./use-market-resources";

import {
  creatorMarketplaceJsonByteSize,
  type CreatorMarketplaceResourceListPage,
  type CreatorMarketplaceResourceRecord,
  type CreatorMarketplaceResourceSort,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { listCreatorMarketplaceResources } from "@/domains/market/remotes/market-resource-remote";

vi.mock("@/domains/market/remotes/market-resource-remote", () => ({
  listCreatorMarketplaceResources: vi.fn(),
}));

const listResources = vi.mocked(listCreatorMarketplaceResources);
const PUBLISHER_ID = randomUUID();
const STORAGE_PREFIX = "toonstudio.market.page.v1:";

function resource(id: string, name = id): CreatorMarketplaceResourceRecord {
  return { id, name } as CreatorMarketplaceResourceRecord;
}

function cacheStorageKey(query: object): string {
  return `${STORAGE_PREFIX}${authoritativeMarketCacheKey(JSON.stringify(query))}`;
}

function cachedResource(id: string): CreatorMarketplaceResourceRecord {
  const payload = {
    schemaVersion: 1 as const,
    resourceKind: "brush" as const,
    runtime: "studio-brush-v1" as const,
    definition: {
      snapshot: {
        presetId: "cached-brush",
        renderer: "perfect-freehand",
        settings: { opacity: 1, size: 7 },
      },
    },
  };
  return {
    schemaVersion: 1,
    packageId: `cached/brush/${id}`,
    name: "캐시 브러시",
    description: "오프라인 캐시 경계 테스트",
    kind: "brush",
    resourceVersion: "1.0.0",
    minimumStudioVersion: "1.0.0",
    tags: ["캐시"],
    license: "cc0-1.0",
    attributionText: "",
    containsAi: false,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [{
      id: `brush/${id}`,
      kind: "brush",
      name: "캐시 브러시 항목",
      delivery: {
        mode: "portable-json",
        mediaType: "application/vnd.toonstudio.brush+json",
        payload,
        byteSize: creatorMarketplaceJsonByteSize(payload),
        sha256: "a".repeat(64),
      },
    }],
    id,
    manifestHash: "b".repeat(64),
    manifestByteSize: 512,
    publisher: { id: "cached-publisher", name: "캐시 작가", avatar: null },
    createdAt: "2026-08-30T00:00:00.000Z",
    updatedAt: "2026-08-30T00:00:00.000Z",
    isOwner: false,
    access: "free",
  };
}

function page(
  items: CreatorMarketplaceResourceRecord[],
  nextCursor: string | null = null,
): CreatorMarketplaceResourceListPage {
  return {
    items,
    limit: 12,
    hasMore: nextCursor !== null,
    nextCursor,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("useMarketResources", () => {

  it.each(["nameAsc", "nameDesc", "priceAsc", "priceDesc", "reviewCount", "helpfulCount"] as const)("%s의 다음 페이지도 서버 정렬과 같은 커서를 사용한다", async (sort) => {
    listResources
      .mockResolvedValueOnce(page([resource("first")], "name-cursor"))
      .mockResolvedValueOnce(page([resource("second")], null));
    const { result } = renderHook(() => useMarketResources({ limit: 12, sort }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(listResources).toHaveBeenNthCalledWith(
      1, expect.objectContaining({ sort, cursor: undefined }), expect.any(AbortSignal),
    );

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(["first", "second"]));
    expect(listResources).toHaveBeenNthCalledWith(
      2, expect.objectContaining({ sort, cursor: "name-cursor" }), expect.any(AbortSignal),
    );
    expect(result.current.hasMore).toBe(false);
  });

  it("이름 정렬 방향을 바꾸면 이전 꼬리 페이지를 취소하고 새 첫 페이지에서 이어간다", async () => {
    const obsoleteTail = deferred<CreatorMarketplaceResourceListPage>();
    listResources
      .mockResolvedValueOnce(page([resource("alpha")], "ascending-cursor"))
      .mockReturnValueOnce(obsoleteTail.promise)
      .mockResolvedValueOnce(page([resource("zeta")], "descending-cursor"))
      .mockResolvedValueOnce(page([resource("beta")], null));
    const { result, rerender } = renderHook(
      ({ sort }: { sort: CreatorMarketplaceResourceSort }) => useMarketResources({ limit: 12, sort }),
      { initialProps: { sort: "nameAsc" } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.loadMore());
    const obsoleteSignal = listResources.mock.calls[1]?.[1];

    rerender({ sort: "nameDesc" });
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(["zeta"]));
    expect(obsoleteSignal?.aborted).toBe(true);
    expect(listResources).toHaveBeenNthCalledWith(
      3, expect.objectContaining({ sort: "nameDesc", cursor: undefined }), expect.any(AbortSignal),
    );

    await act(async () => obsoleteTail.resolve(page([resource("obsolete")], null)));
    expect(result.current.items.map((item) => item.id)).toEqual(["zeta"]);
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(["zeta", "beta"]));
    expect(listResources).toHaveBeenNthCalledWith(
      4, expect.objectContaining({ sort: "nameDesc", cursor: "descending-cursor" }), expect.any(AbortSignal),
    );
  });

  it("passes the publisher UUID through the first page and guarded load-more request", async () => {
    listResources
      .mockResolvedValueOnce(page([resource("resource-1")], "cursor-2"))
      .mockResolvedValueOnce(page([resource("resource-2")], null));

    const query = {
      limit: 12,
      publisher: PUBLISHER_ID,
      kind: "brush" as const,
      sort: "newest" as const,
    };
    const { result } = renderHook(() => useMarketResources(query));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(listResources).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        publisher: PUBLISHER_ID,
        kind: "brush",
        limit: 12,
        sort: "newest",
      }),
      expect.any(AbortSignal),
    );
    const cachedPage = JSON.parse(
      localStorage.getItem(cacheStorageKey(query)) ?? "null",
    ) as { hasMore?: unknown; nextCursor?: unknown } | null;
    expect(cachedPage).toMatchObject({ hasMore: true, nextCursor: "cursor-2" });

    act(() => {
      result.current.loadMore();
      result.current.loadMore();
    });

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(listResources).toHaveBeenCalledTimes(2);
    expect(listResources).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        publisher: PUBLISHER_ID,
        cursor: "cursor-2",
        sort: "newest",
      }),
      expect.any(AbortSignal),
    );
    expect(result.current.hasMore).toBe(false);
  });

  it("exposes a retryable load-more error and reuses the same cursor", async () => {
    listResources
      .mockResolvedValueOnce(page([resource("resource-1")], "cursor-2"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(page([resource("resource-2")], null));

    const { result } = renderHook(() => useMarketResources({
      limit: 12,
      sort: "newest",
    }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.loadMore());
    await waitFor(() => {
      expect(result.current.loadingMore).toBe(false);
      expect(result.current.loadMoreError).toBe("추가 리소스를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
    });

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toHaveLength(2));

    expect(listResources).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ cursor: "cursor-2" }),
      expect.any(AbortSignal),
    );
    expect(listResources).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ cursor: "cursor-2" }),
      expect.any(AbortSignal),
    );
    expect(result.current.loadMoreError).toBeNull();
  });

  it("aborts and ignores a load-more response from an obsolete query generation", async () => {
    const obsoleteLoadMore = deferred<CreatorMarketplaceResourceListPage>();
    listResources
      .mockResolvedValueOnce(page([resource("old-1")], "old-cursor"))
      .mockReturnValueOnce(obsoleteLoadMore.promise)
      .mockResolvedValueOnce(page([resource("new-1")], null));

    const { result, rerender } = renderHook(
      ({ search }) => useMarketResources({ limit: 12, search, sort: "newest" }),
      { initialProps: { search: "old" } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.loadMore());
    const obsoleteSignal = listResources.mock.calls[1]?.[1];
    expect(obsoleteSignal?.aborted).toBe(false);

    rerender({ search: "new" });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(obsoleteSignal?.aborted).toBe(true);

    act(() => obsoleteLoadMore.resolve(page([resource("old-2")], null)));
    await act(async () => {
      await obsoleteLoadMore.promise;
      await Promise.resolve();
    });

    expect(result.current.items.map((item) => item.id)).toEqual(["new-1"]);
    expect(result.current.loadMoreError).toBeNull();
  });

  it("aborts and ignores a slow first page after the query changes", async () => {
    const oldPage = deferred<CreatorMarketplaceResourceListPage>();
    const newPage = deferred<CreatorMarketplaceResourceListPage>();
    listResources
      .mockReturnValueOnce(oldPage.promise)
      .mockReturnValueOnce(newPage.promise);

    const { result, rerender } = renderHook(
      ({ search }) => useMarketResources({ limit: 12, search, sort: "newest" }),
      { initialProps: { search: "old" } },
    );
    const oldSignal = listResources.mock.calls[0]?.[1];

    rerender({ search: "new" });
    expect(oldSignal?.aborted).toBe(true);

    act(() => oldPage.resolve(page([resource("old")], null)));
    act(() => newPage.resolve(page([resource("new")], null)));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.items.map((item) => item.id)).toEqual(["new"]);
  });

  it("keeps newest and relevance pages in separate authoritative cache generations", async () => {
    listResources
      .mockResolvedValueOnce(page([resource("newest-result")], null))
      .mockResolvedValueOnce(page([resource("relevance-result")], null));

    const newestQuery = { limit: 12, search: "ink", sort: "newest" as const };
    const relevanceQuery = { limit: 12, search: "ink", sort: "relevance" as const };
    const { result, rerender } = renderHook(
      ({ sort }: { sort: "newest" | "relevance" }) => useMarketResources({
        limit: 12,
        search: "ink",
        sort,
      }),
      { initialProps: { sort: "newest" as "newest" | "relevance" } },
    );
    await waitFor(() => expect(result.current.items[0]?.id).toBe("newest-result"));

    rerender({ sort: "relevance" });
    await waitFor(() => expect(result.current.items[0]?.id).toBe("relevance-result"));

    expect(localStorage.getItem(cacheStorageKey(newestQuery))).not.toBeNull();
    expect(localStorage.getItem(cacheStorageKey(relevanceQuery))).not.toBeNull();
  });

  it("does not paginate or refresh an authoritative stale head with a newly fetched tail", async () => {
    const query = { limit: 12, sort: "newest" as const };
    const cacheKey = cacheStorageKey(query);
    const savedAt = new Date().toISOString();
    localStorage.setItem(cacheKey, JSON.stringify({
      savedAt,
      items: [cachedResource("123e4567-e89b-42d3-a456-426614174000")],
      hasMore: true,
      nextCursor: "stale-cursor",
    }));
    listResources.mockRejectedValueOnce(new Error("offline"));

    const { result } = renderHook(() => useMarketResources(query));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.stale).toBe(true);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.items).toHaveLength(1);

    act(() => result.current.loadMore());
    await act(async () => Promise.resolve());

    expect(listResources).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(cacheKey) ?? "null")).toMatchObject({
      savedAt,
      nextCursor: "stale-cursor",
    });
  });

  it("fails closed when the server is unavailable and no authoritative cache exists", async () => {
    listResources.mockRejectedValue(new Error("503 Service Unavailable"));
    const { result } = renderHook(() => useMarketResources({ limit: 12, sort: "newest" }));

    // 캐시가 없으면 백오프(1초·3초) 자동 재시도 2회를 소진한 뒤에만 에러로 닫힌다.
    await waitFor(() => expect(result.current.error).not.toBeNull(), { timeout: 10_000 });
    expect(listResources).toHaveBeenCalledTimes(3);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe("공개 마켓을 불러올 수 없어요. 잠시 후 다시 시도해 주세요.");
    expect(result.current.items).toEqual([]);
    expect(result.current.stale).toBe(false);
  });

  it("recovers without an error when an automatic retry succeeds", async () => {
    listResources
      .mockRejectedValueOnce(new Error("503 Service Unavailable"))
      .mockResolvedValueOnce(page([resource("resource-1")], null));
    const { result } = renderHook(() => useMarketResources({ limit: 12, sort: "newest" }));

    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 10_000 });
    expect(listResources).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
    expect(result.current.items.map((item) => item.id)).toEqual(["resource-1"]);
  });
});
