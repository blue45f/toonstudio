import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { findMergedMarketResourceById } from "../models/market-custom-registry";
import { getCreatorMarketplaceResource } from "../remotes/market-resource-remote";

import { isAppApiError } from "@/platform/api";
import { NotFoundError } from "@/platform/use-api-resource";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

type RevalidationEntry =
  | { readonly status: "verified"; readonly record: CreatorMarketplaceResourceRecord }
  | { readonly status: "delisted" }
  | { readonly status: "stale" };

function isNotFoundCause(error: unknown): boolean {
  if (error instanceof NotFoundError) return true;
  if (isAppApiError(error) && error.status === 404) return true;
  if (typeof error === "object" && error !== null && "status" in error) {
    return (error as { status?: unknown }).status === 404;
  }
  return false;
}

export interface MarketVerifiedCompareItemsState {
  readonly items: readonly CreatorMarketplaceResourceRecord[];
  readonly delistedIds: readonly string[];
  readonly staleIds: ReadonlySet<string>;
  readonly revalidating: boolean;
  readonly hasStaleError: boolean;
  readonly retryRevalidation: () => void;
}

/**
 * 비교 대상 소재 ID를 서버에서 재검증한다.
 * - 404(비공개·내림·삭제) 소재는 비교표·미리보기·스튜디오 링크에서 제외하고 정리 대상 ID로 분리한다.
 * - 일시적 오프라인/5xx 오류는 캐시 스펙을 보존하되 stale 상태로 표시해 스튜디오·구매 행동을 잠근다.
 */
export function useMarketVerifiedCompareItems({
  sharedIds,
  storedCompareItems,
}: {
  readonly sharedIds: readonly string[];
  readonly storedCompareItems: readonly CreatorMarketplaceResourceRecord[];
}): MarketVerifiedCompareItemsState {
  const [resultsById, setResultsById] = useState<Readonly<Record<string, RevalidationEntry>>>({});
  const [revalidating, setRevalidating] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const generationRef = useRef(0);

  const targetIds = useMemo(
    () => (sharedIds.length > 0 ? sharedIds : storedCompareItems.map((item) => item.id)),
    [sharedIds, storedCompareItems],
  );
  const targetIdsKey = useMemo(() => targetIds.join(","), [targetIds]);

  const fallbackById = useMemo(() => {
    const map = new Map<string, CreatorMarketplaceResourceRecord>();
    for (const item of storedCompareItems) {
      map.set(item.id, item);
    }
    for (const id of targetIds) {
      if (map.has(id)) continue;
      const found = findMergedMarketResourceById(id);
      if (found) map.set(id, found);
    }
    return map;
  }, [storedCompareItems, targetIds]);

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const ids = targetIdsKey ? targetIdsKey.split(",") : [];

    if (ids.length === 0) {
      setResultsById({});
      setRevalidating(false);
      return undefined;
    }

    const controller = new AbortController();
    setRevalidating(true);

    void Promise.all(
      ids.map(async (id): Promise<readonly [string, RevalidationEntry]> => {
        try {
          const fresh = await getCreatorMarketplaceResource(id, controller.signal);
          if (!fresh) return [id, { status: "delisted" }];
          return [id, { status: "verified", record: fresh }];
        } catch (error) {
          if (controller.signal.aborted) {
            return [id, { status: "stale" }];
          }
          if (isNotFoundCause(error)) {
            return [id, { status: "delisted" }];
          }
          return [id, { status: "stale" }];
        }
      }),
    ).then((entries) => {
      if (controller.signal.aborted || generationRef.current !== generation) return;
      const next: Record<string, RevalidationEntry> = {};
      for (const [id, entry] of entries) {
        next[id] = entry;
      }
      setResultsById(next);
      setRevalidating(false);
    });

    return () => {
      controller.abort();
      if (generationRef.current === generation) {
        generationRef.current += 1;
      }
    };
  }, [reloadToken, targetIdsKey]);

  const retryRevalidation = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const derived = useMemo(() => {
    const items: CreatorMarketplaceResourceRecord[] = [];
    const delistedIds: string[] = [];
    const staleIds = new Set<string>();

    for (const id of targetIds) {
      const entry = resultsById[id];
      if (entry?.status === "delisted") {
        delistedIds.push(id);
        continue;
      }
      if (entry?.status === "verified") {
        items.push(entry.record);
        continue;
      }
      if (entry?.status === "stale") {
        staleIds.add(id);
      }
      const fallback = fallbackById.get(id);
      if (fallback) {
        items.push(fallback);
      }
    }

    return {
      items,
      delistedIds,
      staleIds,
      hasStaleError: staleIds.size > 0,
    };
  }, [fallbackById, resultsById, targetIds]);

  return {
    items: derived.items,
    delistedIds: derived.delistedIds,
    staleIds: derived.staleIds,
    revalidating,
    hasStaleError: derived.hasStaleError,
    retryRevalidation,
  };
}
