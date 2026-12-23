import {
  SlidersHorizontal,
  X,
  LayoutGrid,
  List,
  RefreshCw,
  Clock3,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useSearchParams } from "react-router-dom";
import { MoreMenu } from "./scene/MoreMenu";
import { PageExtra } from "./scene/PageExtras";
import { SearchCatalogStats } from "./search-catalog-stats";
import { SORTS } from "./search-explorer-constants";
import { SearchFacetPanel } from "./search-explorer-facets";
import { SearchFilterSheet } from "./search-explorer-filter-sheet";
import { SearchExplorerQueryField } from "./search-explorer-query-field";
import { SearchRecentQueries } from "./search-explorer-recent";
import { SearchStart } from "./search-explorer-start";
import { buildSearchFilterTokens } from "./search-explorer-tokens";
import { SearchResultSummary } from "./search-result-summary";
// search.* 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./search-i18n";
import { LoadErrorLine } from "./feedback/load-error-line";
import { buildEmptyQuerySuggestions } from "./search-explorer-suggestions";
import { SearchEmptyQuerySuggestionsPanel } from "./search-explorer-suggestions-panel";
import {
  compactNumber,
  toggle,
} from "./search-explorer-utils";
import { TitleCard, TitleRow } from "./title-card";
import { buttonClass } from "./ui/button-utils";
import { Segmented } from "./ui/segmented";
import { Select } from "./ui/select";
import type { SortKey } from "@/shared/lib/search";
import type { PlatformId } from "@/shared/lib/types";
import {
  hasCatalogDiscoveryFilters,
  parseCatalogDiscoveryState,
  writeCatalogDiscoveryState,
  type CatalogDiscoveryState,
} from "@/shared/lib/catalog-discovery-state";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useT } from "@/shared/lib/i18n";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { normalizeQuery } from "@/shared/lib/recent-searches";
import { useApp, useSavedTitleIds } from "@/shared/lib/store";
import {
  EMPTY_TITLE_FILTERS,
  titleFiltersToParams,
  type TitleFilterState,
} from "@/shared/lib/title-filters";
import { useSearchQueryDraft } from "./use-search-query-draft";
import { usePaginatedSearch } from "@/platform/use-paginated-search";

type FilterSetter<K extends keyof TitleFilterState> = Dispatch<
  SetStateAction<TitleFilterState[K]>
>;
function resolveAction<T>(action: SetStateAction<T>, current: T): T {
  return typeof action === "function"
    ? (action as (value: T) => T)(current)
    : action;
}
export function SearchExplorer({
  fullWidthQuery = false,
  initialQuery = "",
  initialFree = false,
  initialPlatforms = [],
  reloadKey = 0,
}: {
  fullWidthQuery?: boolean;
  initialQuery?: string;
  initialFree?: boolean;
  initialPlatforms?: PlatformId[];
  /** 바깥 더보기에서 새로고침을 고를 때마다 커지는 수. */
  reloadKey?: number;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const explicitFilters = hasCatalogDiscoveryFilters(searchParams);
  const parsed = useMemo(() => {
    const current = parseCatalogDiscoveryState(searchParams, {
      fallbackQuery: initialQuery,
    });
    if (explicitFilters) return current;
    return {
      ...current,
      filters: {
        ...current.filters,
        platforms: initialPlatforms,
        pricing: initialFree ? ["free", "wait-free"] : current.filters.pricing,
      },
    } satisfies CatalogDiscoveryState;
  }, [
    explicitFilters,
    initialFree,
    initialPlatforms,
    initialQuery,
    searchParams,
  ]);
  const { q, setQ, debouncedQ, canCommitQuery } = useSearchQueryDraft(parsed.query);
  const [showFilters, setShowFilters] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const closeFilters = useCallback(() => setShowFilters(false), []);
  // 옆 판은 결과가 세 칸 넘게 남는 폭부터. 1024px 태블릿 가로까지는 아래 시트를 쓴다.
  const wide = useMediaQuery("(min-width: 1100px)");
  // 첫 화면에서 목록을 바로 훑고 싶을 때만 켠다. 주소에 남길 조건은 아니다.
  const [browseAll, setBrowseAll] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const t = useT();
  const updateState = useCallback(
    (update: (current: CatalogDiscoveryState) => CatalogDiscoveryState) => {
      const next = update(parsed);
      setSearchParams(writeCatalogDiscoveryState(searchParams, next), {
        replace: true,
        preventScrollReset: true,
      });
    },
    [parsed, searchParams, setSearchParams],
  );
  const updateFilters = useCallback(
    (action: SetStateAction<TitleFilterState>) => {
      updateState((current) => ({
        ...current,
        filters: resolveAction(action, current.filters),
      }));
    },
    [updateState],
  );
  const filterSetter = useCallback(
    <K extends keyof TitleFilterState>(key: K): FilterSetter<K> =>
      (action) => {
        updateFilters((current) => ({
          ...current,
          [key]: resolveAction(action, current[key]),
        }));
      },
    [updateFilters],
  );
  const { filters, sort, view } = parsed;
  const {
    types,
    genres,
    status,
    platforms,
    ages,
    minRating,
    tags,
    yearRange,
    adaptedOnly,
  } = filters;
  const savedOnly = filters.savedOnly;
  const freeOnly =
    filters.pricing.length > 0 &&
    filters.pricing.every(
      (pricing) => pricing === "free" || pricing === "wait-free",
    );
  const setTypes = filterSetter("types");
  const setGenres = filterSetter("genres");
  const setStatus = filterSetter("status");
  const setPlatforms = filterSetter("platforms");
  const setAges = filterSetter("ages");
  const setMinRating = filterSetter("minRating");
  const setTags = filterSetter("tags");
  const setYearRange = filterSetter("yearRange");
  const setAdaptedOnly = filterSetter("adaptedOnly");
  const setSavedOnly: Dispatch<SetStateAction<boolean>> = (action) => {
    updateFilters((current) => ({
      ...current,
      savedOnly: resolveAction(action, current.savedOnly),
    }));
  };
  const setFreeOnly: Dispatch<SetStateAction<boolean>> = (action) => {
    const next = resolveAction(action, freeOnly);
    updateFilters((current) => ({
      ...current,
      pricing: next ? ["free", "wait-free"] : [],
    }));
  };
  const setSort = (next: SortKey) =>
    updateState((current) => ({ ...current, sort: next }));
  const setView = (next: "grid" | "list") =>
    updateState((current) => ({ ...current, view: next }));
  useEffect(() => {
    if (!canCommitQuery || debouncedQ.trim() === parsed.query.trim()) return;
    updateState((current) => ({
      ...current,
      query: debouncedQ,
      sort:
        debouncedQ.trim() && current.sort === "popular"
          ? "relevance"
          : current.sort,
    }));
  }, [canCommitQuery, debouncedQ, parsed.query, updateState]);
  const recentSearches = useApp((s) => s.recentSearches);
  const recordRecentSearch = useApp((s) => s.addRecentSearch);
  const textSettling = q.trim() !== debouncedQ.trim();
  const savedIds = useSavedTitleIds();
  const query = useMemo(() => {
    const params = new URLSearchParams(titleFiltersToParams(filters, { sort }));
    if (debouncedQ) params.set("q", debouncedQ);
    if (savedOnly) params.set("ids", [...savedIds].sort().join(","));
    return params.toString();
  }, [debouncedQ, filters, savedIds, savedOnly, sort]);

  const search = usePaginatedSearch(query, !textSettling, retryKey + reloadKey);
  const results = search.items;
  const loading = search.loading;
  const error = search.failed ? t("search.explorer.error.description") : null;
  // `?? []` 는 데이터가 없을 때 렌더마다 새 배열이라 아래 emptyQuerySuggestions 메모가 매번 깨진다.
  const searchTopTags = search.data?.topTags;
  const topTags = useMemo(() => searchTopTags ?? [], [searchTopTags]);
  const catalog = search.data?.catalog ?? null;

  // 빈 쿼리 추천 — 인기 검색어(서버 topTags 집계)와 장르 추천 태그(taxonomy GENRES).
  // 칩 클릭은 실제 동선에 연결한다: 인기 칩은 그 검색어로 검색을 실행하고(최근 검색 칩과
  // 동일하게 popular 정렬이면 relevance로 전환), 장르 태그는 장르 필터를 토글해
  // URL→재검색으로 결과를 좁힌다.
  const isEmptyQuery = !q.trim();
  const emptyQuerySuggestions = useMemo(
    () => buildEmptyQuerySuggestions({ topTags, selectedGenres: genres }),
    [genres, topTags],
  );
  const suggestionsState = search.failed
    ? "error"
    : loading || textSettling
      ? "loading"
      : "ready";
  // 아래 핸들러들은 setSort/setGenres처럼 렌더마다 새로 만드는 plain 함수로 둔다
  // (useCallback으로 묶으면 updateState 클로저가 낡을 수 있어 파일 기존 방식을 따른다).
  const runSuggestedTerm = (term: string) => {
    setQ(term);
    if (sort === "popular") setSort("relevance");
  };
  const toggleSuggestedGenre = (genre: string) => {
    setGenres((prev) => toggle(prev, genre));
  };
  const retrySuggestions = () => {
    setRetryKey((value) => value + 1);
  };
  useEffect(() => {
    if (!loading && normalizeQuery(debouncedQ) && results.length > 0)
      recordRecentSearch(debouncedQ);
  }, [debouncedQ, loading, results.length, recordRecentSearch]);

  const shown = results;
  const hasResult = Boolean(shown.length);
  // 플랫폼 필터는 카탈로그에 실제로 존재하는 플랫폼만 노출(빈 슬롯 방지). 커버리지 정보가
  // 아직 없으면 전체를 보여주고, 이미 선택된 플랫폼은 사라지지 않게 유지한다.
  const presentPlatformIds = new Set(
    (catalog?.platformCoverage ?? []).map((entry) => entry.id),
  );
  const platformOptions = presentPlatformIds.size
    ? PLATFORM_LIST.filter(
        (entry) =>
          presentPlatformIds.has(entry.id) || platforms.includes(entry.id),
      )
    : PLATFORM_LIST;

  const activeCount =
    types.length +
    genres.length +
    tags.length +
    status.length +
    platforms.length +
    ages.length +
    (minRating ? 1 : 0) +
    (yearRange ? 1 : 0) +
    (freeOnly ? 1 : 0) +
    (adaptedOnly ? 1 : 0) +
    (savedOnly ? 1 : 0);

  // 아직 아무것도 찾지 않은 상태. 검색 전용 화면은 결과 대신 장르 그림으로 시작한다.
  const starting =
    fullWidthQuery && !browseAll && isEmptyQuery && !debouncedQ.trim() && activeCount === 0 &&
    !searchParams.has("sort") && !searchParams.has("view");

  const selectedTokens = buildSearchFilterTokens(filters, freeOnly, t);

  const reset = () => {
    updateFilters(EMPTY_TITLE_FILTERS);
  };

  const facets = (
    <SearchFacetPanel
      t={t} collapsible={fullWidthQuery}
      types={types}
      setTypes={setTypes}
      genres={genres}
      setGenres={setGenres}
      topTags={topTags}
      tags={tags}
      setTags={setTags}
      yearRange={yearRange}
      setYearRange={setYearRange}
      status={status}
      setStatus={setStatus}
      platformOptions={platformOptions}
      platforms={platforms}
      setPlatforms={setPlatforms}
      minRating={minRating}
      setMinRating={setMinRating}
      ages={ages}
      setAges={setAges}
      freeOnly={freeOnly}
      setFreeOnly={setFreeOnly}
      adaptedOnly={adaptedOnly}
      setAdaptedOnly={setAdaptedOnly}
      savedOnly={savedOnly}
      setSavedOnly={setSavedOnly}
    />
  );

  const filterButton = (
    <button
      ref={filterButtonRef}
      type="button"
      className={buttonClass({ variant: "outline", className: "min-h-12 shrink-0 gap-1.5" })}
      onClick={() => setShowFilters((value) => !value)}
      aria-expanded={showFilters}
      aria-controls="search-filter-panel"
    >
      <SlidersHorizontal size={16} aria-hidden="true" />
      {t("search.explorer.filter")}
      {activeCount > 0 && <span className="numeral text-accent">{activeCount}</span>}
    </button>
  );
  const queryField = <SearchExplorerQueryField query={q} onQueryChange={setQ}
    onInputChange={(value) => {
      setQ(value);
      if (value && sort === "popular") setSort("relevance");
    }}
    onReload={fullWidthQuery ? undefined : () => setRetryKey((value) => value + 1)}
    trailing={filterButton}
  />;
  const summary = <SearchResultSummary
    query={q} search={search} textSettling={textSettling}
    hasConditions={activeCount > 0} brief={fullWidthQuery}
    errorInResults={Boolean(error) && !hasResult}
  />;
  const sortKey = SORTS.find((entry) => entry.value === sort)?.labelKey ?? "search.explorer.sort.label";
  const panelOpen = showFilters && wide;
  return (
    <section
      className={panelOpen ? "grid gap-6 lg:grid-cols-[16rem_1fr]" : "grid gap-3 [grid-template-columns:minmax(0,1fr)]!"}
    >
      {fullWidthQuery && queryField}
      {panelOpen ? (
        <aside id="search-filter-panel" aria-label={t("search.explorer.filter")}>
          <div className="sticky top-[var(--site-header-sticky-offset,5rem)] rounded-2xl border border-line bg-panel/40 p-4">
            {activeCount > 0 && (
              <button type="button" onClick={reset} className="mb-1 min-h-11 text-sm text-accent underline underline-offset-2">
                {t("search.explorer.filterReset")}
              </button>
            )}
            {facets}
          </div>
        </aside>
      ) : null}
      {showFilters && !wide ? (
        <SearchFilterSheet
          activeCount={activeCount}
          total={search.total}
          triggerRef={filterButtonRef}
          onClose={closeFilters}
          onReset={reset}
        >
          {facets}
        </SearchFilterSheet>
      ) : null}

      {starting ? (
        <SearchStart
          suggestions={emptyQuerySuggestions}
          suggestionsState={suggestionsState}
          onPickTerm={runSuggestedTerm}
          onPickGenre={toggleSuggestedGenre}
          onBrowseAll={() => setBrowseAll(true)}
          onRetry={retrySuggestions}
        />
      ) : (
      <div data-search-results="">
        <div className={fullWidthQuery ? undefined : "rounded-2xl border border-line bg-card p-3 sm:p-4"}>
          {!fullWidthQuery && queryField}

          {/* 검색 전용 화면은 정렬 이름표와 개수만 남긴다. 보기 전환·새로고침은 머리의 더보기, 수치는 그림 귀퉁이에 있다. */}
          {fullWidthQuery ? (
            <div className="flex items-center justify-between gap-3">
              <MoreMenu
                label={`${t("search.explorer.sort.label")}: ${t(sortKey)}`}
                text={t(sortKey)}
                items={SORTS.map((entry) => ({ id: entry.value, label: t(entry.labelKey), active: entry.value === sort, onSelect: () => setSort(entry.value) }))}
              />
              {summary}
            </div>
          ) : <><div className="mt-3 flex flex-wrap items-center gap-2">
            <Select
              value={sort}
              onValueChange={(value) => setSort(value as SortKey)}
              ariaLabel={t("search.explorer.sort.label")}
              triggerClassName="h-8 rounded-lg border border-line bg-card px-2.5 text-[0.8125rem] text-fg-2 max-md:min-h-11 pointer-coarse:min-h-11"
              options={SORTS.map((entry) => ({ value: entry.value, label: t(entry.labelKey) }))}
            />

            <Segmented
              size="sm"
              value={view}
              onChange={(value) => setView(value)}
              items={[
                { value: "grid", label: <LayoutGrid size={14} />, hint: t("search.explorer.view.grid") },
                { value: "list", label: <List size={14} />, hint: t("search.explorer.view.list") },
              ]}
              className="ml-auto [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
            />

            <button
              type="button"
              onClick={() => setRetryKey((value) => value + 1)}
              className={buttonClass({ size: "sm", variant: "quiet", className: "gap-1.5" })}
            >
              <RefreshCw size={14} />
              {t("search.explorer.refresh")}
            </button>
          </div>

          {summary}</>}

          {/* 최근 검색어 — 입력이 비었을 때만 노출(검색 전용 화면은 첫 화면의 접기 안), 칩 클릭으로 즉시 복귀(각 칩은 개별 삭제 가능). */}
          {!q && !fullWidthQuery && <SearchRecentQueries onPick={runSuggestedTerm} />}

          {/* 빈 쿼리 추천 — 입력이 비었을 때만 노출. 인기 검색어 칩은 클릭 즉시
              그 검색어로 검색을 실행하고, 장르 추천 태그는 장르 필터를 켠다. */}
          {isEmptyQuery && !fullWidthQuery && (
            <SearchEmptyQuerySuggestionsPanel
              t={t}
              state={suggestionsState}
              suggestions={emptyQuerySuggestions}
              onPickTerm={runSuggestedTerm}
              onPickGenre={toggleSuggestedGenre}
              onRetry={retrySuggestions} errorPresentation="note"
            />
          )}

          {catalog && !fullWidthQuery ? <SearchCatalogStats catalog={catalog} className="mt-4 border-t border-line pt-3" /> : null}
          {catalog && fullWidthQuery ? <PageExtra><SearchCatalogStats catalog={catalog} /></PageExtra> : null}

          {selectedTokens.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs uppercase tracking-[0.06em] text-fg-3">
                {t("search.explorer.currentFilter")}
              </span>
              {selectedTokens.map((token) => (
                <button
                  type="button"
                  key={token.key}
                  onClick={() => updateFilters(token.without)}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-panel/45 px-2.5 py-1 text-xs text-fg-2 transition-[background-color,border-color,color] duration-150 hover:border-accent/50 hover:text-fg motion-reduce:transition-none max-md:min-h-11 pointer-coarse:min-h-11"
                  aria-label={t("search.explorer.token.remove").replace("{label}", token.label)}
                >
                  <span>{token.label}</span>
                  <span aria-hidden>×</span>
                </button>
              ))}

              <button
                type="button"
                onClick={reset}
                className="ml-auto text-xs text-accent underline underline-offset-2"
              >
                {t("search.explorer.filterReset")}
              </button>
            </div>
          )}
        </div>

        {loading && !hasResult ? (
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="space-y-3">
                <div className="skeleton aspect-[3/4] rounded-xl" />
                <div className="skeleton h-4 w-3/4" />
                <div className="skeleton h-3 w-1/2" />
              </div>
            ))}
          </div>
        ) : error && !hasResult ? (
          <LoadErrorLine
            title={t("search.explorer.error.title")}
            detail={error}
            onRetry={() => setRetryKey((value) => value + 1)}
            className="mt-5"
          />
        ) : !hasResult ? (
          <div className="mt-10 rounded-xl border border-dashed border-line bg-card/40 px-5 py-12 text-center">
            {/* 검색 빈 상태 키 비주얼 — 장식용. */}
            <img
              src="/brand/ink-tide/states/search.webp"
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              className="mx-auto mb-5 size-40 rounded-2xl object-cover"
            />
            <p className="text-sm font-medium text-fg">
              {t("search.explorer.noResults")}
            </p>
            <p className="mt-1 text-sm text-fg-2">
              {q
                ? t("search.explorer.hint.search")
                : t("search.explorer.hint.filter")}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  className={buttonClass({
                    size: "sm",
                    variant: "outline",
                    className: "gap-1.5",
                  })}
                >
                  <X size={14} />
                  {t("search.explorer.search.clear")}
                </button>
              )}
              {activeCount > 0 && (
                <button
                  type="button"
                  onClick={reset}
                  className="text-sm text-accent underline underline-offset-2"
                >
                  {t("search.explorer.filterReset")}
                </button>
              )}
            </div>
            {q && recentSearches.filter((entry) => entry !== q).length > 0 && (
              <div className="mt-5 border-t border-line/70 pt-4">
                <p className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-fg-3">
                  <Clock3 size={13} />
                  {t("search.explorer.recent.searchAgain")}
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {recentSearches
                    .filter((entry) => entry !== q)
                    .slice(0, 6)
                    .map((entry) => (
                      <button
                        key={entry}
                        type="button"
                        onClick={() => setQ(entry)}
                        className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
                      >
                        {entry}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {view === "grid" ? (
              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">
                {shown.map((title) => (
                  <TitleCard key={title.id} title={title} />
                ))}
              </div>
            ) : (
              <div className="mt-5 flex flex-col gap-2">
                {shown.map((title) => (
                  <TitleRow key={title.id} title={title} />
                ))}
              </div>
            )}

            {search.moreFailed && (
              <p role="alert" className="mt-4 text-center text-sm text-bad">
                {t("search.explorer.error.description")}
              </p>
            )}
            {search.hasMore && (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  onClick={search.loadMore}
                  disabled={search.loadingMore}
                  aria-busy={search.loadingMore}
                  className={buttonClass({ size: "sm", className: "gap-1.5" })}
                >
                  {search.loadingMore
                    ? t("search.explorer.loading")
                    : search.moreFailed
                      ? t("search.explorer.retry")
                      : t("search.explorer.loadMore")}
                  <span className="text-on-accent/80">
                    ({compactNumber(Math.max(0, search.total - shown.length))}
                    {t("search.explorer.unit.itemSuffix")})
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
      )}
    </section>
  );
}
