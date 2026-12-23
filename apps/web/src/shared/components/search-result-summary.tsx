import { compactNumber } from "./search-explorer-utils";

import type { usePaginatedSearch } from "@/platform/use-paginated-search";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

type SearchSummary = Pick<ReturnType<typeof usePaginatedSearch>,
  "total" | "data" | "loading" | "failed" | "moreFailed"
>;

/** 응답을 받지 못한 상태를 0건으로 해석하지 않는 표시 전용 요약이다. */
export function SearchResultSummary({ query, search, textSettling, hasConditions, errorInResults = false, brief = false }: {
  query: string;
  search: SearchSummary;
  textSettling: boolean;
  hasConditions: boolean;
  errorInResults?: boolean;
  /** 개수만 보이고 검색어·유형은 화면 읽기로만 알린다. */
  brief?: boolean;
}) {
  const t = useT();
  const pending = search.loading || textSettling;
  const confirmed = !pending && !search.failed && search.data !== null;
  const state = pending ? "loading" : search.failed ? "error"
    : !confirmed ? "loading" : search.moreFailed ? "moreError"
      : search.total > 0 ? "success" : query.trim() || hasConditions ? "notfound" : "empty";
  const resultText = state === "error" ? errorInResults ? null : t("search.explorer.error.title")
    : state === "loading" ? t("search.explorer.loading")
      : search.total > 0
        ? t("search.explorer.resultCount").replace("{count}", compactNumber(search.total))
        : t("search.explorer.noResult");
  // 성공 응답의 집계만 쓴다. 페이지 추가 실패는 이미 확인된 개수와 유형을 보존한다.
  const typeCount = confirmed ? search.data?.typeCount : null;
  const typeSummary = !typeCount ? null
    : typeCount.webtoon === 0 && typeCount.webnovel === 0
      ? t("search.explorer.typeSummary.empty")
      : [
          typeCount.webtoon
            ? `${t("search.explorer.type.webtoon")} ${compactNumber(typeCount.webtoon)}` : "",
          typeCount.webnovel
            ? `${t("search.explorer.type.webnovel")} ${compactNumber(typeCount.webnovel)}` : "",
        ].filter(Boolean).join(t("search.explorer.separator"));

  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-fg-3", brief ? "text-sm" : "mt-3 text-xs")}
      role="status" aria-live="polite" data-search-result-state={state}>
      <span className={brief ? "sr-only" : "truncate"}>
        {t("search.explorer.search.label")}: {" "}
        <strong>{query ? `"${query}"` : t("search.queryAll")}</strong>
      </span>
      {resultText !== null ? <>
        {brief ? null : <span className="h-1 w-1 rounded-full bg-line-strong" aria-hidden="true" />}
        <span>{resultText}</span>
      </> : null}
      {typeSummary !== null ? <>
        {brief ? null : <span className="h-1 w-1 rounded-full bg-line-strong" aria-hidden="true" />}
        <span className={brief ? "sr-only" : undefined}>{typeSummary}</span>
      </> : null}
    </div>
  );
}
