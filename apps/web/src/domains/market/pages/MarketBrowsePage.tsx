import { AlertTriangle, Check, ChevronDown, Download, Link2, RefreshCw, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router-dom";

import { MarketBrowseAppliedFilterChips } from "../components/MarketBrowseAppliedFilterChips";
import { MarketBrowseStagePresetsMenu, MarketBrowseSubcategorySection } from "../components/MarketBrowseCategoryAndStagePanel";
import { MarketBrowseEmptyState } from "../components/MarketBrowseEmptyState";
import { MarketBrowseFacetBar } from "../components/MarketBrowseFacetBar";
import { MarketBrowseQuickFilters } from "../components/MarketBrowseQuickFilters";
import { Market3dCreationLinks } from "../components/Market3dCreationLinks";
import { MarketCatalogSortSelect } from "../components/MarketCatalogSortSelect";
import { MarketCompareShelf } from "../components/MarketCompareShelf";
import { MarketFamilyPicker } from "../components/MarketFamilyPicker";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketRecentlyViewedStrip } from "../components/MarketRecentlyViewedStrip";
import { MarketViewToggle } from "../components/MarketViewToggle";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketSentenceSearch } from "../components/MarketSentenceSearch";
import { MarketAiRecommendations } from "../components/MarketAiRecommendations";
import { MARKET_COMPARE_MAX_ITEMS, useMarketCompare } from "../hooks/use-market-compare";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketSearchHistory } from "../hooks/use-market-search-history";
import { MarketResourceCard } from "../components/MarketResourceCard";
import { StaleNoticeBar } from "../components/StaleNoticeBar";
import { MarketBrowseGuideSection } from "../components/MarketBrowseGuideSection";
import { useMarketResources } from "../hooks/use-market-resources";
import { marketBrowseJsonLd } from "../models/market-jsonld";
import { MARKET_LICENSE_GUIDE, marketKindMeta } from "../models/market-kind";
import { marketResourceFamilyForKind, type MarketResourceFamily } from "../models/market-resource-taxonomy";
import { parseMarketBrowseQuery, resolveMarketBrowseSort } from "../models/market-query";
import { buildMarketEmptyRecoveryActions, extractMarketInlineOperators, filterVisibleMarketResources } from "../models/market-search-operators";
import { sortMarketResourcesForDisplay } from "../models/market-similar-resources";
import { marketResultHref } from "../models/market-result-navigation";
import { buildMarketBrowseResultsCsv, buildMarketBrowseShareSearch, downloadMarketBrowseCsv, parseMarketBrowseDisplaySortParam } from "./market-browse-csv";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { InfiniteScrollFooter } from "@/shared/components/infinite-scroll-footer";
import { ListTemplate } from "@/shared/components/layout/ListTemplate";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useInfiniteScrollSentinel } from "@/shared/hooks/use-infinite-scroll-sentinel";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS, CreatorMarketplaceResourceSearchQuerySchema, type CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useJsonLd, useMetaDescription, usePageSocialMeta } from "@/shared/seo/use-document-title";

import "../components/market-atelier.css";
import "./market-browse-search.css";
import "../components/market-sheets.css";

const PAGE_SIZE = 12;
const MARKET_BROWSE_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["market-browse"];

export function MarketBrowsePage({ embedded = false }: { readonly embedded?: boolean } = {}) {
  const t = useBilingual("MarketBrowsePage");
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const location = useLocation();
  const mobile = useMediaQuery("(max-width: 639px)");
  const searchInputId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const supplementaryMenus = useRef<HTMLDivElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const filterPanel = useRef<HTMLElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [copiedBrowseLink, setCopiedBrowseLink] = useState(false);
  const filterPanelId = `${searchInputId}-filters`;
  useEffect(() => {
    const owner = supplementaryMenus.current;
    if (!owner) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      const details = target instanceof HTMLElement ? target.closest("details") : null;
      if (details?.open && owner.contains(details)) {
        event.preventDefault();
        event.stopPropagation();
        details.open = false;
        details.querySelector("summary")?.focus({ preventScroll: true });
      } else if (target instanceof Node && filterPanel.current?.contains(target)) {
        event.preventDefault();
        event.stopPropagation();
        setFiltersOpen(false);
        filterTrigger.current?.focus();
      }
    };
    owner.addEventListener("keydown", closeOnEscape);
    return () => owner.removeEventListener("keydown", closeOnEscape);
  }, []);
  const { compareCount, clearCompare } = useMarketCompare();
  const { isAcquired, totalCount: acquiredCount } = useMarketLibrary();
  const { recordRecentSearch } = useMarketSearchHistory();
  const [searchParams, setSearchParams] = useSearchParams();
  const displaySort = parseMarketBrowseDisplaySortParam(searchParams.get("displaySort"));
  const returnTo = marketResultHref({ pathname: "/market/browse", search: location.search });
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const marketBrowseDescription = t(
    "웹툰 템플릿, 2D·3D 소재, 브러시, 팔레트와 필터를 제작 목적과 사용권으로 찾아보세요.",
    "Find webtoon templates, 2D/3D assets, brushes, palettes, and filters by production purpose and license.",
  );
  const navigationType = useNavigationType();
  const requestedLayout = searchParams.get("layout");
  const layout = requestedLayout === "grid" || requestedLayout === "list"
    ? requestedLayout : mobile ? "list" : "grid";
  const composingRef = useRef(false);
  const serializedSearchParams = searchParams.toString();
  const searchParamsRef = useRef(new URLSearchParams(searchParams));
  if (searchParamsRef.current.toString() !== serializedSearchParams) {
    searchParamsRef.current = new URLSearchParams(searchParams);
  }
  const parsedUrlQuery = parseMarketBrowseQuery(searchParams);
  const [draftSearch, setDraftSearch] = useState(() => parsedUrlQuery.searchDraft);
  const pendingSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const serverQuery = {
    limit: PAGE_SIZE,
    search: parsedUrlQuery.values.search,
    tag: parsedUrlQuery.values.tag,
    kind: parsedUrlQuery.values.kind,
    license: parsedUrlQuery.values.license,
    publisher: parsedUrlQuery.values.publisher,
    ...(parsedUrlQuery.values.containsAi !== undefined ? { containsAi: parsedUrlQuery.values.containsAi } : {}),
    ...(parsedUrlQuery.values.engine !== undefined ? { engine: parsedUrlQuery.values.engine } : {}),
    ...(parsedUrlQuery.values.commercial !== undefined ? { commercial: parsedUrlQuery.values.commercial } : {}),
    ...(parsedUrlQuery.values.origin !== undefined ? { origin: parsedUrlQuery.values.origin } : {}),
    sort: resolveMarketBrowseSort(parsedUrlQuery.values),
  };
  const query = {
    ...serverQuery,
    ...(parsedUrlQuery.values.excludeTerms ? { excludeTerms: parsedUrlQuery.values.excludeTerms } : {}),
    ...(parsedUrlQuery.values.hideAcquired !== undefined ? { hideAcquired: parsedUrlQuery.values.hideAcquired } : {}),
  };
  const hasInvalidQuery = parsedUrlQuery.issues.length > 0;
  const page = useMarketResources(hasInvalidQuery ? null : serverQuery);
  const activeFamily = marketResourceFamilyForKind(query.kind);
  const pageTitle = activeFamily
    ? t(`${activeFamily.label} 찾기`, `Find ${activeFamily.labelEn}`)
    : query.kind
      ? t(`${marketKindMeta(query.kind).label} 찾기`, `Find ${marketKindMeta(query.kind).label}`)
      : t("소재 찾기", "Find materials");

  useDocumentTitle(pageTitle);
  useMetaDescription(marketBrowseDescription);
  usePageSocialMeta({
    canonicalPath: "/market/browse",
    title: `${pageTitle} · ${t("툰스튜디오", "ToonStudio")}`,
    description: marketBrowseDescription,
  });
  useJsonLd(marketBrowseJsonLd(page.items, query.kind));

  const patchParams = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParamsRef.current);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value.length === 0) next.delete(key);
        else next.set(key, value);
      }
      searchParamsRef.current = next;
      setSearchParams(next, { replace: true, preventScrollReset: true });
    },
    [setSearchParams],
  );

  const activeSearch = query.search;
  const activeKind = query.kind;
  const activeLicense = query.license;
  const activePublisherLabel = query.publisher
    ? page.items.find((record) => record.publisher.id === query.publisher)?.publisher.name ?? t("선택한 배급자", "Selected publisher")
    : null;

  const committedSearch = parsedUrlQuery.searchDraft;
  const cancelPendingSearchCommit = useCallback(() => {
    if (pendingSearchTimerRef.current === null) return;
    clearTimeout(pendingSearchTimerRef.current);
    pendingSearchTimerRef.current = null;
  }, []);

  useEffect(() => {
    cancelPendingSearchCommit();
    setDraftSearch(committedSearch);
    return cancelPendingSearchCommit;
  }, [cancelPendingSearchCommit, committedSearch]);

  useEffect(() => {
    if (navigationType !== "POP") return;
    cancelPendingSearchCommit();
    setDraftSearch(committedSearch);
  }, [cancelPendingSearchCommit, committedSearch, navigationType, serializedSearchParams]);

  const updateDraftSearch = useCallback((value: string) => {
    setDraftSearch(value);
    cancelPendingSearchCommit();
    if (composingRef.current) return;
    const inlineCheck = extractMarketInlineOperators(value);
    if (inlineCheck.hasInlineOperators) return;
    const parsed = CreatorMarketplaceResourceSearchQuerySchema.safeParse(value);
    if (!parsed.success) return;
    pendingSearchTimerRef.current = setTimeout(() => {
      pendingSearchTimerRef.current = null;
      patchParams({ q: parsed.data || null, ...(!parsed.data && searchParamsRef.current.get("sort") === "relevance" ? { sort: null } : {}) });
    }, 300);
  }, [cancelPendingSearchCommit, patchParams, setDraftSearch]);

  const clearSearch = () => {
    cancelPendingSearchCommit();
    setDraftSearch("");
    patchParams({ q: null, ...(query.sort === "relevance" ? { sort: null } : {}) });
  };

  const resetFilters = useCallback(() => {
    cancelPendingSearchCommit(); setDraftSearch("");
    patchParams({ q: null, tag: null, publisher: null, kind: null, license: null, sort: null, containsAi: null, engine: null, commercial: null, origin: null, exclude: null, hideAcquired: null, displaySort: null });
  }, [cancelPendingSearchCommit, patchParams, setDraftSearch]);

  const applySentenceFilters = useCallback((patch: Readonly<Record<string, string | null>>) => { cancelPendingSearchCommit(); patchParams({ ...patch }); }, [cancelPendingSearchCommit, patchParams]);

  const applyPresetSearch = useCallback((rawSearch: string) => {
    cancelPendingSearchCommit();
    const next = new URLSearchParams(rawSearch.startsWith("?") ? rawSearch.slice(1) : rawSearch);
    const currentLayout = searchParamsRef.current.get("layout");
    if (currentLayout === "list" || currentLayout === "grid") next.set("layout", currentLayout);
    searchParamsRef.current = next; setDraftSearch(next.get("q") ?? "");
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }, [cancelPendingSearchCommit, setSearchParams, setDraftSearch]);

  const hasActiveFilters = Boolean(query.search || query.tag || query.publisher || activeKind || activeLicense || query.containsAi !== undefined || query.engine || query.commercial !== undefined || query.origin || (query.excludeTerms && query.excludeTerms.length > 0) || query.hideAcquired);
  const activeFilterCount = [activeKind, activeLicense, query.tag, query.publisher, query.containsAi !== undefined, query.engine, query.commercial !== undefined, query.origin, Boolean(query.excludeTerms && query.excludeTerms.length > 0), query.hideAcquired === true].filter(Boolean).length;

  const filteredItems = filterVisibleMarketResources(page.items, {
    excludeTerms: query.excludeTerms,
    hideAcquired: query.hideAcquired,
    isAcquired,
  });

  const visibleItems = sortMarketResourcesForDisplay(filteredItems, displaySort, query.search);

  const handleCopyBrowseLink = async () => {
    const nextSearch = buildMarketBrowseShareSearch(location.search, displaySort);
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(
        `${window.location.origin}${location.pathname}${nextSearch}${location.hash}`,
      );
      setCopiedBrowseLink(true);
      window.setTimeout(() => setCopiedBrowseLink(false), 1800);
    } catch {
      setCopiedBrowseLink(false);
    }
  };

  const handleExportBrowseCsv = () => {
    if (visibleItems.length === 0) return;
    const csv = buildMarketBrowseResultsCsv(visibleItems, displaySort, isKo);
    downloadMarketBrowseCsv("market-browse-results.csv", csv);
  };

  const recoveryActions = useMemo(
    () => buildMarketEmptyRecoveryActions(parsedUrlQuery.values),
    [parsedUrlQuery.values],
  );

  const canLoadMoreMarket =
    !hasInvalidQuery
    && !page.loading
    && !page.error
    && page.hasMore;
  const {
    sentinelRef: marketSentinelRef,
    isEnd: isMarketEnd,
    triggerManualLoad: triggerMarketLoadMore,
  } = useInfiniteScrollSentinel({
    hasMore: canLoadMoreMarket,
    isLoading: page.loadingMore,
    disabled: Boolean(page.loadMoreError) || Boolean(page.error) || hasInvalidQuery,
    itemCount: visibleItems.length,
    onLoadMore: page.loadMore,
  });

  const selectFamily = (family: MarketResourceFamily | null) => {
    patchParams({ kind: family ? family.subcategories[0].kind : null, tag: null });
  };

  const searchForm = (
            <form
              role="search"
              aria-label={t("소재 검색", "Material search")}
              className="market-browse-head-search grid min-w-0 flex-1 gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                if (composingRef.current) return;
                cancelPendingSearchCommit();
                const inline = extractMarketInlineOperators(draftSearch, query.excludeTerms);
                if (inline.hasInlineOperators) {
                  const cp = CreatorMarketplaceResourceSearchQuerySchema.safeParse(inline.cleanSearch);
                  const nextQ = cp.success ? cp.data || null : null;
                  if (nextQ) recordRecentSearch(nextQ);
                  setDraftSearch(nextQ ?? "");
                  patchParams({ ...inline.patch, q: nextQ, ...(nextQ ? {} : query.sort === "relevance" ? { sort: null } : {}) });
                  return;
                }
                const parsed = CreatorMarketplaceResourceSearchQuerySchema.safeParse(draftSearch);
                if (parsed.success) {
                  if (parsed.data) recordRecentSearch(parsed.data);
                  patchParams({ q: parsed.data || null, ...(!parsed.data && searchParamsRef.current.get("sort") === "relevance" ? { sort: null } : {}) });
                }
              }}
            >
              <label htmlFor={searchInputId} className="sr-only">
                {t("어떤 소재가 필요한가요?", "What material do you need?")}
              </label>
              <div className="flex min-w-0 items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-3"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInput}
                    id={searchInputId}
                    type="search"
                    value={draftSearch}
                    onCompositionStart={() => {
                      composingRef.current = true;
                      cancelPendingSearchCommit();
                    }}
                    onCompositionEnd={(event) => {
                      composingRef.current = false;
                      updateDraftSearch(event.currentTarget.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && event.nativeEvent.isComposing) {
                        event.preventDefault();
                      }
                    }}
                    onChange={(event) => updateDraftSearch(event.target.value)}
                    maxLength={CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS}
                    aria-invalid={
                      parsedUrlQuery.issues.some((issue) => issue.param === "q") || undefined
                    }
                    aria-describedby={
                      parsedUrlQuery.issues.some((issue) => issue.param === "q")
                        ? "market-invalid-query"
                        : undefined
                    }
                    placeholder={t(
                      "예: 학교 배경, 고백 장면, G펜 선화",
                      "e.g. school background, confession scene, G-pen ink",
                    )}
                    className="h-12 w-full appearance-none rounded-[9px] border border-line bg-card pl-10 pr-12 text-base text-fg placeholder:text-fg-3 outline-none transition-colors duration-150 focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/50 sm:text-sm [&::-webkit-search-cancel-button]:hidden"
                  />
                  {draftSearch ? (
                    <button
                      type="button"
                      aria-label={t("검색어 지우기", "Clear search")}
                      onClick={() => { clearSearch(); searchInput.current?.focus({ preventScroll: true }); }}
                      className="absolute right-0 top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-[8px] text-fg-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <button
                  type="submit"
                  aria-label={t("검색", "Search")}
                  title={t("검색", "Search")}
                  className={buttonClass({
                    variant: "outline",
                    size: "md",
                    className: "size-12 shrink-0 rounded-[9px] p-0",
                  })}
                >
                  <Search className="size-5" aria-hidden="true" />
                </button>
              </div>
            </form>
  );

  return (
    <div ref={supplementaryMenus} className="market-browse-page market-browse-search [--site-control-size:48px]">
      <CampusObjectSource objects={hasInvalidQuery ? [] : visibleItems.map((record) => ({
        id: record.id, title: record.name, href: `/market/resource/${encodeURIComponent(record.id)}`,
      }))} />
      {embedded ? null : (
        <Container size="wide" className="pt-3 sm:pt-5">
        <SceneHead
          scene="stall"
          size="strip"
          title={pageTitle}
          moreLabel={t("더보기", "More")}
          more={[
            { id: "copy-link", label: copiedBrowseLink ? t("복사됨", "Copied") : t("주소 복사", "Copy link"), icon: copiedBrowseLink ? Check : Link2, onSelect: () => void handleCopyBrowseLink() },
            { id: "export-csv", label: t("CSV 받기", "Download CSV"), icon: Download, onSelect: handleExportBrowseCsv, disabled: visibleItems.length === 0 },
          ]}
        >
          {searchForm}
        </SceneHead>
        </Container>
      )}
      {embedded ? (
        <Container size="wide" className="pt-4">
          {searchForm}
        </Container>
      ) : null}

      <Container size="wide" className="py-3 sm:py-6">
        {!embedded ? (
          <div className="mb-4">
            <AtelierPageVisualHero
              testId="market-browse-visual-hero"
              imageSrc={MARKET_BROWSE_HERO.src}
              imageAlt={t(MARKET_BROWSE_HERO.altKo, MARKET_BROWSE_HERO.altEn)}
              eyebrow={t(MARKET_BROWSE_HERO.eyebrowKo, MARKET_BROWSE_HERO.eyebrowEn)}
              title={t(MARKET_BROWSE_HERO.titleKo, MARKET_BROWSE_HERO.titleEn)}
              subtitle={t(MARKET_BROWSE_HERO.subtitleKo, MARKET_BROWSE_HERO.subtitleEn)}
              chips={MARKET_BROWSE_HERO.chips.map((c) => ({ label: t(c.labelKo, c.labelEn), value: t(c.valueKo, c.valueEn) }))}
              disclosureLabel={t("무료·상업 이용 조건 안내", "Free vs. commercial license note")}
              disclosureCount={1}
            >
              <p className="m-0">
                {t("무료 여부와 상업 이용 조건은 달라요. 사용하기 전에 상세 화면에서 이용 조건을 확인하세요.", "Free materials can have different commercial-use terms. Check the usage terms on the detail page before using them.")}
              </p>
            </AtelierPageVisualHero>
          </div>
        ) : null}
        {!embedded && !hasInvalidQuery ? (
          <SurfaceTelemetryAudioHud
            testId="market-browse-telemetry-hud"
            locale={isKo ? "ko" : "en"}
            title={t("탐색 소재 무료·상업·보유 분포", "Browse materials free, commercial & acquired mix")}
            summaryBadge={t(`표시 ${visibleItems.length}건 · 필터 ${activeFilterCount}개`, `${visibleItems.length} shown · ${activeFilterCount} filters`)}
            className="mb-4"
            segments={[
              { id: "free", label: t("무료·CC", "Free / CC"), value: visibleItems.filter((r) => (r.catalog?.priceKrw ?? 0) === 0).length, tone: "good" },
              { id: "paid", label: t("유료 라이선스", "Paid license"), value: visibleItems.filter((r) => (r.catalog?.priceKrw ?? 0) > 0).length, tone: "accent" },
              { id: "owned", label: t("보유 소재", "Acquired"), value: visibleItems.filter((r) => isAcquired(r.id)).length, tone: "cool" },
            ]}
          />
        ) : null}
        {compareCount > 0 ? (
          <div
            data-market-compare-tray-banner="true"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-line-strong bg-panel px-4 py-3"
          >
            <p className="text-sm font-medium text-fg tabular-nums">
              {t(
                `선택한 소재 ${compareCount}/${MARKET_COMPARE_MAX_ITEMS}개`,
                `Selected assets ${compareCount}/${MARKET_COMPARE_MAX_ITEMS}`,
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={clearCompare}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12 rounded-[8px]" })}
              >
                {t("비교함 비우기", "Clear comparison tray")}
              </button>
              <Link
                href="/market/compare"
                className={buttonClass({ variant: "solid", size: "sm", className: "min-h-12 rounded-[8px]" })}
              >
                {t("나란히 비교하기", "Compare side by side")}
              </Link>
            </div>
          </div>
        ) : null}
        <ListTemplate
          filters={
            <>
              <div
                data-testid="market-primary-filter-strip"
                className="flex flex-col gap-3 border-b border-line pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
              >
                <div
                  aria-labelledby="market-work-family-title"
                  data-testid="market-work-family-strip"
                  className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-1"
                >
                  <h2 id="market-work-family-title" className="sr-only">
                    {t("소재 종류 선택", "Choose material family")}
                  </h2>
                  <MarketFamilyPicker
                    labelledBy="market-work-family-title"
                    selected={activeFamily?.id ?? (activeKind ? null : "all")}
                    target={{ kind: "button", onSelect: selectFamily }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <MarketCatalogSortSelect
                    sort={query.sort}
                    hasSearch={Boolean(query.search)}
                    onChange={(sort) => patchParams({ sort, displaySort: null })}
                  />
                  <button
                    ref={filterTrigger}
                    type="button"
                    aria-expanded={filtersOpen}
                    aria-controls={filterPanelId}
                    onClick={() => setFiltersOpen((value) => !value)}
                    className={buttonClass({
                      variant: "outline",
                      size: "md",
                      className: cn(
                        "min-h-12 gap-2 rounded-[9px] [word-break:keep-all]",
                        (filtersOpen || activeFilterCount > 0) && "border-accent/60 bg-accent-soft/50 text-accent",
                      ),
                    })}
                  >
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    <span>{t("필터", "Filters")}</span>
                    {activeFilterCount > 0 ? (
                      <span className="numeral tnum rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums">
                        {activeFilterCount}
                      </span>
                    ) : null}
                  </button>
                  {!hasInvalidQuery && !page.loading && !page.error ? (
                    <p className="text-xs text-fg-3 tabular-nums" aria-live="polite">
                      {t("현재", "Showing")} <span className="numeral tnum font-medium text-fg tabular-nums">{visibleItems.length}</span>{t("개 표시", " items")}
                    </p>
                  ) : null}
                  <MarketViewToggle value={layout} onChange={(value) => patchParams({ layout: value })} />
                </div>
              </div>

              {activeFamily?.id === "3d" ? <Market3dCreationLinks /> : null}

              <section
                ref={filterPanel}
                id={filterPanelId}
                data-market-filter-panel=""
                hidden={!filtersOpen}
                aria-label={t("소재 조건과 찾기 방법", "Material filters and search methods")}
                className="market-browse-menu-body mt-3 space-y-4 rounded-[12px] border border-line bg-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-3">
                  <h2 className="text-sm font-semibold text-fg [word-break:keep-all]">{t("세부 필터", "Detailed filters")}</h2>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg [word-break:keep-all]"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      {t("전체 해제", "Clear all")}
                    </button>
                  ) : null}
                </div>

                <MarketBrowseQuickFilters query={parsedUrlQuery.values} displaySort={displaySort} onChange={patchParams} />
                <div className="max-w-xs">
                  <label className="grid gap-1.5 text-sm font-medium text-fg">
                    <span>{t("라이선스", "License")}</span>
                    <select
                      aria-label={t("라이선스 필터", "License filter")}
                      value={activeLicense ?? ""}
                      onChange={(event) => patchParams({ license: event.target.value || null })}
                      className="h-12 min-h-12 rounded-[9px] border border-line bg-card pl-3 pr-9 py-2 text-base leading-snug text-fg sm:text-sm"
                    >
                      <option value="">{t("전체 라이선스", "All licenses")}</option>
                      {MARKET_LICENSE_GUIDE.map((license) => <option key={license.license} value={license.license}>{license.label}</option>)}
                    </select>
                  </label>
                </div>

                {activeFamily ? (
                  <MarketBrowseSubcategorySection
                    activeFamily={activeFamily}
                    activeKind={activeKind}
                    activeTag={query.tag}
                    onPatchParams={patchParams}
                  />
                ) : null}

                <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
                  <MarketBrowseStagePresetsMenu
                    activeKind={activeKind}
                    activeTag={query.tag}
                    activeLicense={activeLicense}
                    onPatchParams={patchParams}
                  />

                  <details className="market-browse-extra-menu" data-market-advanced-filters="">
                    <summary>{t("상업 이용·호환 조건", "Commercial use & compatibility")} <ChevronDown size={16} aria-hidden="true" /></summary>
                    <div className="market-browse-menu-body">
                      <MarketBrowseFacetBar
                        query={parsedUrlQuery.values}
                        hasActiveFilters={hasActiveFilters}
                        displaySort={displaySort}
                        acquiredCount={acquiredCount}
                        onChangeDisplaySort={(mode) => patchParams({ displaySort: mode === "server" ? null : mode })}
                        onPatchParams={patchParams}
                        onApplyPresetSearch={applyPresetSearch}
                      />
                    </div>
                  </details>
                </div>

                <MarketSentenceSearch onApply={applySentenceFilters} />
                <MarketAiRecommendations filters={parsedUrlQuery.values}
                  disabled={hasInvalidQuery || Boolean(query.hideAcquired || query.excludeTerms?.length)} />
              </section>

              {hasActiveFilters ? (
                <MarketBrowseAppliedFilterChips
                  activeKind={activeKind}
                  activeLicense={activeLicense}
                  activePublisherLabel={activePublisherLabel}
                  query={parsedUrlQuery.values}
                  onPatchParams={patchParams}
                  onClearSearch={clearSearch}
                  onResetFilters={resetFilters}
                />
              ) : null}
            </>
          }
        >
        {hasInvalidQuery ? (
          <div id="market-invalid-query" role="alert" className="mt-4 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-fg-2">
            <p className="font-medium text-fg">{t("주소의 검색 조건을 적용할 수 없어요.", "The search conditions in the URL could not be applied.")}</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed">
              {parsedUrlQuery.issues.map((issue) => <li key={`${issue.param}-${issue.code}`}>{issue.message}</li>)}
            </ul>
            <button type="button" onClick={() => { cancelPendingSearchCommit(); const patch = Object.fromEntries([...new Set(parsedUrlQuery.issues.map((issue) => issue.param))].map((param) => [param, null])); if ("q" in patch) setDraftSearch(""); patchParams(patch); }} className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}>
              {t("잘못된 조건 제거", "Remove invalid conditions")}
            </button>
          </div>
        ) : null}

        {!hasInvalidQuery && page.stale ? <StaleNoticeBar savedAt={page.staleSavedAt ?? new Date().toISOString()} onRetry={page.reload} className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2 [&>button]:ml-auto" /> : null}

        {!hasInvalidQuery && page.error && page.items.length === 0 ? (
          <div role="alert" className="mt-8 rounded-2xl border border-warn/30 bg-warn/5 p-8 text-center sm:p-12">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-warn/10 text-warn"><AlertTriangle className="size-6" aria-hidden="true" /></div>
            <h2 className="mt-4 text-base font-bold text-fg">{t("리소스를 불러올 수 없어요", "Resources could not be loaded")}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-fg-2">{t("현재 조건을 유지한 채 다시 불러올 수 있어요.", "Your filters stay intact—try reloading.")}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3"><button type="button" onClick={page.reload} className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}><RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />{t("다시 시도", "Try again")}</button><Link href="/studio" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("Studio로 이동", "Go to Studio")}</Link></div>
          </div>
        ) : null}

        {hasInvalidQuery || (page.error && page.items.length === 0) ? null : (
          <>
            <h2 className="sr-only">{t("탐색 결과", "Browse results")}</h2>
            {page.loading ? <p role="status" className="sr-only">{t("마켓 탐색 결과를 불러오는 중이에요.", "Loading market browse results.")}</p> : null}
            <ul
              key={`${activeKind ?? "all"}-${activeLicense ?? "all"}-${query.tag ?? ""}-${displaySort}-${layout}`}
              aria-busy={page.loading || undefined}
              data-ink-stagger={layout === "grid" ? "panel" : ""}
              className={`market-browse-results market-browse-results--${layout} ink-cascade`}
            >
              {page.loading && page.items.length === 0
                ? Array.from({ length: PAGE_SIZE }, (_, index) => <li key={index} aria-hidden="true"><div className="skeleton aspect-[16/10] w-full rounded-t-[14px]" /><div className="space-y-2 rounded-b-[14px] border border-t-0 border-line bg-card p-3.5"><div className="skeleton h-4 w-4/5" /><div className="skeleton h-3 w-2/5" /></div></li>)
              : visibleItems.map((record, index) => (
                <li key={record.id} {...introItemProps(index)}>
                  <MarketResourceCard record={record} presentation={layout === "list" ? "row" : "card"}
                    onQuickPreview={setQuickPreviewRecord} returnTo={returnTo} className="h-full" />
                </li>
              ))}
            </ul>

            {!page.loading && visibleItems.length === 0 ? (
              <MarketBrowseEmptyState
                keyword={activeSearch}
                filterCount={activeFilterCount}
                recoveryActions={recoveryActions}
                onApplyRecovery={(patch) => patchParams({ ...patch })}
                onEditKeyword={() => {
                  searchInput.current?.focus();
                  searchInput.current?.select();
                }}
                onClearKeyword={() => { clearSearch(); searchInput.current?.focus(); }}
                onShowFilters={() => {
                  setFiltersOpen(true);
                  filterTrigger.current?.focus();
                }}
              />
            ) : null}

            {!page.loading && !page.error ? (
              <InfiniteScrollFooter
                sentinelRef={marketSentinelRef}
                hasMore={canLoadMoreMarket}
                isLoading={page.loadingMore}
                isEnd={isMarketEnd}
                error={page.loadMoreError}
                onLoadMore={page.loadMoreError ? page.loadMore : triggerMarketLoadMore}
                loadMoreLabel={t("더 많은 리소스 불러오기", "Load more resources")}
                loadingLabel={page.loadMoreError ? t("다시 불러오는 중…", "Loading again…") : t("불러오는 중…", "Loading…")}
                retryLabel={t("다시 시도", "Try again")}
                className="mt-8"
              />
            ) : null}
          </>
        )}
        </ListTemplate>
        {!embedded ? (
          <details className="market-browse-extra-menu mt-6" data-market-tools="">
            <summary>{t("마켓 메뉴·제작 도구", "Market menu & creation tools")} <ChevronDown size={16} aria-hidden="true" /></summary>
            <div className="market-browse-menu-body space-y-3">
              <MarketNavHeader />
              <nav aria-label={t("원고와 리서치 도구", "Manuscript and research tools")} className="flex flex-wrap gap-2">
                <Link href="/studio/assets" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("원고의 작품 재료", "Manuscript assets")}</Link>
                <Link href="/studio/brushes" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("브러시 만들기", "Create brushes")}</Link>
                <Link href="/research" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("리서치 데스크", "Research desk")}</Link>
                <Link href="/learn/paths/visual-finish" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("선화·채색 실습", "Line-art & coloring practice")}</Link>
                <Link href="/research/3d-assets" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{t("무료 CC0 재료 찾기", "Find free CC0 materials")}</Link>
              </nav>
            </div>
          </details>
        ) : null}
        {!embedded ? (
          <MarketBrowseGuideSection locale={t("ko", "en") === "en" ? "en" : "ko"} t={t} />
        ) : null}
        <MarketRecentlyViewedStrip className="mt-8" />
        <MarketCompareShelf />
      </Container>
      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        items={visibleItems} onPreview={setQuickPreviewRecord} returnTo={returnTo}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </div>
  );
}
