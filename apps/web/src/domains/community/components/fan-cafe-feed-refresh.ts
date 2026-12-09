import type { FanCafePost } from "@/shared/lib/types";

import { api } from "@/platform/api";
import { ensureArray } from "@/shared/lib/http-safe";

/** 이전 목록을 그대로 이어 붙이면 새로 차단된 작성자가 남을 수 있어 읽은 페이지 전체를 재검증한다. */
export async function refreshFanCafeFeed(input: {
  readonly query: string;
  readonly search: string;
  readonly pages: number;
  readonly signal: AbortSignal;
  readonly headers?: Record<string, string>;
  readonly errorMessage: string;
}): Promise<{ items: FanCafePost[]; nextCursor: string | null; hasMore: boolean; pages: number }> {
  const items: FanCafePost[] = [];
  const itemIds = new Set<string>();
  let nextCursor: string | null = null;
  let hasMore: boolean;
  let pages = 0;
  do {
    const params = new URLSearchParams(input.query);
    if (input.search) params.set("q", input.search);
    params.set("limit", "20");
    if (nextCursor) params.set("cursor", nextCursor);
    const data = await api.get<{ items?: unknown; nextCursor?: string | null; hasMore?: boolean }>(
      `/community/posts?${params.toString()}`, {
        signal: input.signal, headers: input.headers, errorMessage: input.errorMessage,
      },
    );
    if (input.signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (!Array.isArray(data.items)) throw new Error("invalid payload");
    for (const post of ensureArray<FanCafePost>(data.items)) {
      if (itemIds.has(post.id)) continue;
      itemIds.add(post.id);
      items.push(post);
    }
    nextCursor = data.nextCursor ?? null;
    hasMore = Boolean(data.hasMore && nextCursor);
    pages += 1;
  } while (hasMore && pages < input.pages);
  return { items, nextCursor, hasMore, pages };
}
