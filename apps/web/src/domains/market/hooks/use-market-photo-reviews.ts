import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-store";
import { getMarketplacePhotoReviewPage } from "@/platform/creator-marketplace-review-photo-client";
import type { CreatorMarketplacePhotoReviewPage } from "@/shared/lib/creator-marketplace-review-photo-contract";

interface PhotoReviewState {
  readonly scope: string;
  readonly items: CreatorMarketplacePhotoReviewPage["items"];
  readonly totalCount: number;
  readonly nextCursor: string | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly loaded: boolean;
}

export function useMarketPhotoReviews(resourceId: string, ownerId: string | null, enabled: boolean) {
  const scope = JSON.stringify([resourceId, ownerId]);
  const empty = useMemo<PhotoReviewState>(() => ({
    scope, items: [], totalCount: 0, nextCursor: null, loading: false, error: null, loaded: false,
  }), [scope]);
  const [state, setState] = useState(empty);
  const request = useRef<AbortController | null>(null);
  const current = state.scope === scope ? state : empty;

  const load = useCallback(async (cursor: string | null): Promise<void> => {
    if (!enabled || (getAuthUserId() || null) !== ownerId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const active = () => request.current === controller && !controller.signal.aborted
      && (getAuthUserId() || null) === ownerId;
    setState((previous) => ({ ...(previous.scope === scope && cursor ? previous : empty), loading: true, error: null }));
    try {
      const page = await getMarketplacePhotoReviewPage(resourceId, cursor, controller.signal);
      if (!active()) return;
      if (cursor && page.nextCursor === cursor) throw new Error("다음 포토 후기 페이지를 확인하지 못했어요.");
      setState((previous) => {
        const items = cursor && previous.scope === scope ? [...previous.items] : [];
        const seen = new Set(items.map((item) => item.review.id));
        for (const item of page.items) {
          if (!seen.has(item.review.id)) { items.push(item); seen.add(item.review.id); }
        }
        return { scope, items, totalCount: page.totalCount, nextCursor: page.nextCursor, loading: false, error: null, loaded: true };
      });
    } catch (error) {
      if (active()) setState((previous) => ({
        ...(previous.scope === scope ? previous : empty),
        loading: false,
        error: error instanceof Error ? error.message : "포토 후기를 불러오지 못했어요.",
      }));
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [empty, enabled, ownerId, resourceId, scope]);

  useEffect(() => {
    if (enabled) void load(null);
    return () => { request.current?.abort(); };
  }, [enabled, load]);

  return {
    ...current,
    refresh: () => load(null),
    loadMore: () => current.loading || !current.nextCursor ? Promise.resolve() : load(current.nextCursor),
  };
}
