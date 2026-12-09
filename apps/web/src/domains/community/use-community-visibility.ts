import { useCallback, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { getMemberBlockRefreshRevision, getMemberBlockVisibility, getMemberBlockVisibilityKey, subscribeMemberBlockVisibility } from "@/domains/community/public/member-block-visibility";

export function useCommunityVisibilityKey(): string {
  return useSyncExternalStore(subscribeMemberBlockVisibility, getMemberBlockVisibilityKey, getMemberBlockVisibilityKey);
}

export function useCommunityRefreshRevision(): number {
  return useSyncExternalStore(subscribeMemberBlockVisibility, getMemberBlockRefreshRevision, getMemberBlockRefreshRevision);
}

export function useCommunityAuthorHidden(userId: string | undefined): boolean {
  const snapshot = useSyncExternalStore(subscribeMemberBlockVisibility, getMemberBlockVisibility, getMemberBlockVisibility);
  return Boolean(userId && snapshot.hiddenUserIds.has(userId));
}

/** 차단·인증 변경 전 결과는 보이지 않으며 늦은 setter도 현재 목록을 덮지 못한다. */
export function useCommunityItems<T>(initial: T[] = []): readonly [T[], Dispatch<SetStateAction<T[]>>] {
  const key = useCommunityVisibilityKey();
  const [state, setState] = useState({ key, items: initial });
  const setItems = useCallback<Dispatch<SetStateAction<T[]>>>((update) => {
    if (getMemberBlockVisibilityKey() !== key) return;
    setState((previous) => {
      if (getMemberBlockVisibilityKey() !== key) return previous;
      const items = previous.key === key ? previous.items : [];
      return { key, items: typeof update === "function" ? update(items) : update };
    });
  }, [key]);
  return [state.key === key ? state.items : [], setItems];
}
