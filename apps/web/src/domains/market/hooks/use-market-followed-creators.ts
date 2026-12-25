import { useCallback, useEffect, useRef, useState } from "react";

import { MARKET_STARTER_PUBLISHER_IDS } from "../models/market-starter-publishers";
import {
  readScopedMarketJson,
  scopedMarketStorageKey,
  useMarketStorageOwnerKey,
  writeScopedMarketJson,
} from "./use-market-storage-owner";

import { toggleFollow } from "@/platform/creator-client";

export const MARKET_FOLLOWED_CREATORS_STORAGE_KEY = "toonspectrum:market:followed-creators:v1";
export const MARKET_FOLLOWED_CREATORS_EVENT = "toonspectrum:market:followed-creators-changed";
const MAX_FOLLOWED_CREATORS = 64;
const OFFICIAL_PUBLISHER_ID_SET = new Set<string>(MARKET_STARTER_PUBLISHER_IDS);

export interface MarketFollowedCreator {
  readonly id: string;
  readonly name: string;
  readonly avatar: string | null;
  readonly followedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseFollowedCreators(raw: unknown): MarketFollowedCreator[] {
  if (!Array.isArray(raw)) return [];
  const list: MarketFollowedCreator[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim()) continue;
    const normalizedId = item.id.trim().toLowerCase();
    if (seen.has(normalizedId)) continue;
    if (typeof item.name !== "string" || !item.name.trim()) continue;
    seen.add(normalizedId);
    list.push({
      id: normalizedId,
      name: item.name.trim(),
      avatar: typeof item.avatar === "string" ? item.avatar : null,
      followedAt: typeof item.followedAt === "string"
        ? item.followedAt
        : new Date().toISOString(),
    });
    if (list.length >= MAX_FOLLOWED_CREATORS) break;
  }
  return list;
}

function applyFollowState(
  current: readonly MarketFollowedCreator[],
  publisher: { id: string; name: string; avatar: string | null },
  shouldFollow: boolean,
  priorEntry?: MarketFollowedCreator,
): MarketFollowedCreator[] {
  const normalizedId = publisher.id.trim().toLowerCase();
  const filtered = current.filter((creator) => creator.id !== normalizedId);
  if (!shouldFollow) return filtered;
  return [
    priorEntry ?? {
      id: normalizedId,
      name: publisher.name.trim() || normalizedId,
      avatar: publisher.avatar,
      followedAt: new Date().toISOString(),
    },
    ...filtered,
  ].slice(0, MAX_FOLLOWED_CREATORS);
}

export function useMarketFollowedCreators() {
  const ownerKey = useMarketStorageOwnerKey();
  const ownerKeyRef = useRef(ownerKey);
  const mountedRef = useRef(true);
  const [followedCreators, setFollowedCreators] = useState<readonly MarketFollowedCreator[]>(() =>
    readScopedMarketJson(
      MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
      ownerKey,
      parseFollowedCreators,
      [],
    ),
  );
  const [followError, setFollowError] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    ownerKeyRef.current = ownerKey;
    setFollowedCreators(
      readScopedMarketJson(
        MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
        ownerKey,
        parseFollowedCreators,
        [],
      ),
    );
    setFollowError(null);
    setPendingIds(new Set());
  }, [ownerKey]);

  useEffect(() => {
    const sync = (event: Event) => {
      if (event.type === "storage") {
        const storageEvent = event as StorageEvent;
        const expected = scopedMarketStorageKey(MARKET_FOLLOWED_CREATORS_STORAGE_KEY, ownerKey);
        if (storageEvent.key !== null && storageEvent.key !== expected) return;
      }
      setFollowedCreators(
        readScopedMarketJson(
          MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
          ownerKey,
          parseFollowedCreators,
          [],
        ),
      );
    };
    window.addEventListener(MARKET_FOLLOWED_CREATORS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MARKET_FOLLOWED_CREATORS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [ownerKey]);

  const isFollowingCreator = useCallback(
    (publisherId: string) => {
      const normalized = publisherId.trim().toLowerCase();
      return followedCreators.some((creator) => creator.id === normalized);
    },
    [followedCreators],
  );

  const isFollowPending = useCallback(
    (publisherId: string) => pendingIds.has(publisherId.trim().toLowerCase()),
    [pendingIds],
  );

  const clearFollowError = useCallback(() => setFollowError(null), []);

  const toggleFollowCreator = useCallback(
    (publisher: { id: string; name: string; avatar: string | null }): boolean => {
      const normalizedId = publisher.id.trim().toLowerCase();
      if (!normalizedId || pendingIds.has(normalizedId)) return isFollowingCreator(normalizedId);

      const current = readScopedMarketJson(
        MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
        ownerKey,
        parseFollowedCreators,
        [],
      );
      const priorEntry = current.find((creator) => creator.id === normalizedId);
      const wasFollowing = Boolean(priorEntry);
      const nextFollowing = !wasFollowing;
      const next = applyFollowState(current, publisher, nextFollowing);

      if (
        !writeScopedMarketJson(
          MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
          ownerKey,
          MARKET_FOLLOWED_CREATORS_EVENT,
          next,
        )
      ) {
        return wasFollowing;
      }
      setFollowedCreators(next);
      setFollowError(null);

      // 로그인 계정 + 비공식 배급자는 서버 팔로우 상태와 동기화하고, 실패 시 로컬 상태를 롤백한다.
      if (ownerKey !== "guest" && !OFFICIAL_PUBLISHER_ID_SET.has(normalizedId)) {
        const activeOwner = ownerKey;
        setPendingIds((prev) => new Set([...prev, normalizedId]));
        void toggleFollow(normalizedId)
          .then((result) => {
            if (!mountedRef.current || ownerKeyRef.current !== activeOwner) return;
            if (typeof result?.following === "boolean" && result.following !== nextFollowing) {
              const latest = readScopedMarketJson(
                MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
                activeOwner,
                parseFollowedCreators,
                [],
              );
              const reconciled = applyFollowState(latest, publisher, result.following, priorEntry);
              writeScopedMarketJson(
                MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
                activeOwner,
                MARKET_FOLLOWED_CREATORS_EVENT,
                reconciled,
              );
              setFollowedCreators(reconciled);
            }
          })
          .catch((error: unknown) => {
            if (!mountedRef.current || ownerKeyRef.current !== activeOwner) return;
            const latest = readScopedMarketJson(
              MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
              activeOwner,
              parseFollowedCreators,
              [],
            );
            const rolledBack = applyFollowState(latest, publisher, wasFollowing, priorEntry);
            writeScopedMarketJson(
              MARKET_FOLLOWED_CREATORS_STORAGE_KEY,
              activeOwner,
              MARKET_FOLLOWED_CREATORS_EVENT,
              rolledBack,
            );
            setFollowedCreators(rolledBack);
            setFollowError(
              error instanceof Error && error.message
                ? error.message
                : "팔로우 상태를 서버에 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
            );
          })
          .finally(() => {
            if (!mountedRef.current || ownerKeyRef.current !== activeOwner) return;
            setPendingIds((prev) => {
              const nextSet = new Set(prev);
              nextSet.delete(normalizedId);
              return nextSet;
            });
          });
      }

      return nextFollowing;
    },
    [isFollowingCreator, ownerKey, pendingIds],
  );

  return {
    followedCreators,
    followedCount: followedCreators.length,
    followError,
    clearFollowError,
    isFollowPending,
    isFollowingCreator,
    toggleFollowCreator,
  };
}
