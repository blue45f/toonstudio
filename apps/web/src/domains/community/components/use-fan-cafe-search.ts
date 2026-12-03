import { useEffect, useState, type ComponentProps } from "react";

import { useSearchQueryDraft } from "@/shared/components/use-search-query-draft";

export interface FanCafeRouteSearch {
  readonly query: string;
  readonly onChange: (query: string) => void;
}

export const FAN_CAFE_SEARCH_LIMIT = 80;

export function normalizeFanCafeSearch(value: string): string {
  return value.trim().slice(0, FAN_CAFE_SEARCH_LIMIT).trimEnd();
}

export function useFanCafeSearch(route: FanCafeRouteSearch | undefined) {
  const routeQuery = route?.query;
  const [localQuery, setLocalQuery] = useState("");
  const base = routeQuery ?? "";
  const [compositionBase, setCompositionBase] = useState<string | null>(null);
  const composing = compositionBase === base;
  const { q, setQ, debouncedQ, canCommitQuery } = useSearchQueryDraft(base);
  const commit = route?.onChange ?? setLocalQuery;
  const committed = routeQuery ?? localQuery;

  useEffect(() => {
    const normalized = normalizeFanCafeSearch(debouncedQ);
    if (!composing && canCommitQuery && committed !== normalized) commit(normalized);
  }, [canCommitQuery, commit, committed, composing, debouncedQ]);

  const searchField: Pick<ComponentProps<"input">, "value" | "onChange" | "onCompositionStart" | "onCompositionEnd"> = {
    value: q,
    onChange: (event) => setQ(event.currentTarget.value),
    onCompositionStart: () => setCompositionBase(base),
    onCompositionEnd: (event) => {
      if (composing) setQ(event.currentTarget.value);
      setCompositionBase(null);
    },
  };
  return {
    searchField,
    queryText: committed.toLowerCase(),
    resetSearch: () => {
      setQ("");
      if (committed) commit("");
    },
  };
}
