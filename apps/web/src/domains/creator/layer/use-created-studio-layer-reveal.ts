import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { LayerGroup } from "./layers";

interface PendingCreatedLayer {
  readonly pageKey: string;
  readonly name: string;
  readonly knownIds: ReadonlySet<string>;
}

/**
 * '새 레이어'로 만든 줄이 목록 밖에 생기면 만든 줄도 모르게 된다.
 * 만들기 직전에 이름을 알려 두면, 문서에 반영된 뒤 그 줄이 보일 만큼만 목록을 민다.
 */
export function useCreatedStudioLayerReveal({ groups, pageKey, rowRefs }: {
  readonly groups: readonly LayerGroup[];
  readonly pageKey: string;
  readonly rowRefs: RefObject<Map<string, HTMLElement>>;
}): (name: string) => void {
  const pendingRef = useRef<PendingCreatedLayer | null>(null);
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (pending.pageKey !== pageKey) {
      pendingRef.current = null;
      return;
    }
    const created = groups.find((group) => group.name === pending.name && !pending.knownIds.has(group.id));
    if (!created) return;
    pendingRef.current = null;
    const key = [...rowRefs.current.keys()].find((candidate) => candidate.startsWith(`group:${created.id}:`));
    if (!key) return;
    const reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    rowRefs.current.get(key)?.scrollIntoView?.({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }, [groups, pageKey, rowRefs]);
  return useCallback((name: string) => {
    pendingRef.current = { pageKey, name, knownIds: new Set(groups.map((group) => group.id)) };
  }, [groups, pageKey]);
}
