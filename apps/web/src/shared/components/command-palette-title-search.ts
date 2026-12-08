import { useCallback, useEffect, useState } from "react";

import { fetchSearchResponse, isSearchAbortError } from "@/platform/search-client";
import type { Title } from "@/shared/lib/types";

interface TitleSearchSnapshot {
  readonly key: string;
  readonly phase: "pending" | "ready" | "failed";
  readonly items: Title[];
}

interface PaletteTitleSearchOptions {
  readonly open: boolean;
  readonly enabled: boolean;
  readonly query: string;
  readonly debouncedQuery: string;
  readonly tagSearch: boolean;
}

/** 현재 입력에 속한 응답만 표시하고, 같은 검색어도 실패한 자리에서 다시 시도한다. */
export function useCommandPaletteTitleSearch({
  open, enabled, query, debouncedQuery, tagSearch,
}: PaletteTitleSearchOptions) {
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<TitleSearchSnapshot | null>(null);
  const active = open && enabled && query.length > 0;
  const key = JSON.stringify([tagSearch, query, attempt]);
  const settled = query === debouncedQuery;

  useEffect(() => {
    if (!active || !settled) return;
    const controller = new AbortController();
    setSnapshot({ key, phase: "pending", items: [] });
    const params = tagSearch
      ? `sort=popular&page=1&pageSize=8&tags=${encodeURIComponent(query)}`
      : `sort=relevance&page=1&pageSize=8&q=${encodeURIComponent(query)}`;

    void fetchSearchResponse(params, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot({ key, phase: "ready", items: data.items.slice(0, 8) });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isSearchAbortError(error)) return;
        setSnapshot({ key, phase: "failed", items: [] });
      });

    // debounce를 기다리지 않고 입력·범위가 바뀐 즉시 이전 응답을 차단한다.
    return () => controller.abort();
  }, [active, key, query, settled, tagSearch]);

  const current = active && snapshot?.key === key ? snapshot : null;
  const retry = useCallback(() => setAttempt((previous) => previous + 1), []);

  return {
    results: current?.phase === "ready" ? current.items : [],
    isLoading: active && (!settled || !current || current.phase === "pending"),
    failed: current?.phase === "failed",
    retry,
  };
}
