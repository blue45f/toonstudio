import { BookmarkCheck, Check, ChevronDown, Clock, Compass, Link2, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";
import { SearchOtherTypes } from "./SearchOtherTypes";
import { SearchSmartIntentRibbon } from "./discovery-ribbons/SearchSmartIntentRibbon";
import { useInstallLocalSearchBridge } from "./local-catalog-fallback";
import "./catalog-page-controls.css";
import "./search-page-layout.css";

import { sitePageHeaderArtFor, sitePageHeaderArtSource } from "@/domains/legal/public/site-page-header-art";
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import "@/shared/components/search-i18n";
import { SearchExplorer } from "@/shared/components/search-explorer";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { catalogDiscoveryHref, parseCatalogDiscoveryState } from "@/shared/lib/catalog-discovery-state";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { useApp } from "@/shared/lib/store";

const MAX_RECENT_SEARCHES = 6;
const SEARCH_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["search-hub"];

const SEARCH_MODES = [
  { id: "search", icon: Search, ko: "작품 검색", en: "Search" },
  { id: "explore", icon: Compass, ko: "조건으로 찾기", en: "Explore" },
  { id: "recommend", icon: BookmarkCheck, ko: "취향 추천", en: "Recommendations" },
] as const;

const FACET_PARAM_KEYS = ["genres", "status", "pricing", "platforms", "savedOnly"] as const;
type FacetParamKey = (typeof FACET_PARAM_KEYS)[number];

const FACET_KEY_LABELS: Readonly<Record<FacetParamKey, readonly [string, string]>> = {
  genres: ["장르", "Genres"],
  status: ["연재 상태", "Status"],
  pricing: ["가격 방식", "Pricing"],
  platforms: ["플랫폼", "Platform"],
  savedOnly: ["내 서재만", "My library only"],
};

export function SearchPage() {
  useInstallLocalSearchBridge();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = parseCatalogDiscoveryState(searchParams);
  const freeOnly =
    state.filters.pricing.length > 0 &&
    state.filters.pricing.every(
      (pricing) => pricing === "free" || pricing === "wait-free",
    );
  const t = useT();
  const bt = useBilingual("SearchPage");
  const art = sitePageHeaderArtFor("/search");
  const [artFailed, setArtFailed] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<number | null>(null);
  const recentQueries = useApp((store) => store.recentSearches).slice(0, MAX_RECENT_SEARCHES);
  const addRecentSearch = useApp((store) => store.addRecentSearch);
  const clearRecentSearches = useApp((store) => store.clearRecentSearches);
  const resultsRef = useRef<HTMLDivElement>(null);

  const searchCreateParams = new URLSearchParams();
  if (state.filters.genres[0]) searchCreateParams.set("genre", state.filters.genres[0]);
  if (state.query.trim()) searchCreateParams.set("q", state.query.trim());
  const searchCreateQs = searchCreateParams.toString();
  const searchCreateHref = searchCreateQs ? `/create?${searchCreateQs}` : "/create";

  useEffect(() => {
    const trimmed = state.query.trim();
    if (!trimmed) return;
    addRecentSearch(trimmed);
  }, [state.query, addRecentSearch]);

  useEffect(() => {
    setCopyState("idle");
  }, [searchParams]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const activeFacetEntries = FACET_PARAM_KEYS.flatMap((key) => {
    const val = searchParams.get(key);
    return val ? [{ key, val }] : [];
  });

  const handleRemoveFacet = (paramKey: string) => {
    setCopyState("idle");
    const next = new URLSearchParams(searchParams);
    next.delete(paramKey);
    setSearchParams(next, { replace: false, preventScrollReset: true });
    resultsRef.current?.focus();
  };

  const handleApplyRecentQuery = (qValue: string) => {
    setCopyState("idle");
    const next = new URLSearchParams(searchParams);
    next.set("q", qValue);
    setSearchParams(next, { replace: false, preventScrollReset: true });
    resultsRef.current?.focus();
  };

  const handleClearRecentQueries = () => {
    clearRecentSearches();
  };

  const handleCopySearchUrl = async () => {
    const qs = searchParams.toString();
    const shareUrl = `${window.location.origin}/search${qs ? `?${qs}` : ""}`;
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setCopyState("failed");
      return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyState("copied");
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2200);
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <PageEntrance variant="pop">
      <Container size="wide" className="search-page-workspace py-4 sm:py-6">
        <div className="search-page-heading-shell">
          <header className="search-page-heading search-page-heading-compact">
            <h1 data-ink="line" className="text-balance text-xl font-semibold leading-tight text-fg [word-break:keep-all] sm:text-2xl">
              {bt("작품 검색", "Search stories")}
            </h1>
            <details className="search-page-methods" data-testid="search-page-methods">
              <summary className="search-page-methods-summary">
                <span>{bt("다른 찾기 방법", "Other ways to find")}</span>
                <ChevronDown size={16} aria-hidden="true" />
              </summary>
              <nav aria-label={bt("검색 방식", "Search modes")} className="search-page-modes">
                {SEARCH_MODES.map(({ id, icon: Icon, ko, en }) => (
                  <Link
                    key={id}
                    href={catalogDiscoveryHref(id, searchParams)}
                    aria-current={id === "search" ? "page" : undefined}
                    className="search-page-mode"
                  >
                    <Icon size={16} aria-hidden="true" className="hidden shrink-0 sm:block" />
                    <span>{bt(ko, en)}</span>
                  </Link>
                ))}
              </nav>
              <a
                href="#toonstudio-search-explorer-top"
                className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-12 shrink-0 gap-1.5" })}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                {bt("검색·조건으로 이동", "Jump to search and filters")}
              </a>
            </details>
          </header>
        </div>

        <DiscoverHubNavTabs current="search" className="mb-4" />

        <div
          ref={resultsRef}
          id="toonstudio-search-explorer-top"
          role="region"
          aria-label={bt("작품 검색과 결과", "Story search and results")}
          tabIndex={-1}
          className="search-page-results [scroll-margin-top:var(--site-header-sticky-offset)]"
        >
          <SearchExplorer
            fullWidthQuery
            initialQuery={state.query}
            initialFree={freeOnly}
            initialPlatforms={state.filters.platforms}
          />
        </div>

        <SearchOtherTypes query={state.query} />

        <div className="mt-5">
          <AtelierPageVisualHero
            testId="search-atelier-visual-hero"
            imageSrc={SEARCH_HERO.src}
            imageAlt={bt(SEARCH_HERO.altKo, SEARCH_HERO.altEn)}
            eyebrow={bt(SEARCH_HERO.eyebrowKo, SEARCH_HERO.eyebrowEn)}
            title={bt(SEARCH_HERO.titleKo, SEARCH_HERO.titleEn)}
            subtitle={bt(SEARCH_HERO.subtitleKo, SEARCH_HERO.subtitleEn)}
            chips={SEARCH_HERO.chips.map((chip) => ({
              label: bt(chip.labelKo, chip.labelEn),
              value: bt(chip.valueKo, chip.valueEn),
            }))}
            disclosureLabel={bt("검색 조건 · 공유 링크 안내", "Search filters & link sharing guide")}
            disclosureCount={2}
          >
            <p className="m-0">
              {bt(
                "장르·연재 상태·가격·플랫폼 조건은 주소창 쿼리에 자동 반영돼 현재 검색 결과를 그대로 공유할 수 있어요.",
                "Genre, status, pricing, and platform filters stay synced in the URL so you can share exact results.",
              )}
            </p>
            <p className="m-0">
              {bt(
                "최근 검색 기록과 추천 키워드는 아래 탐색 안내 패널을 열면 한 번에 적용하거나 비울 수 있어요.",
                "Open the discovery guide panel below to apply recent queries, quick keywords, or clear saved history.",
              )}
            </p>
          </AtelierPageVisualHero>
        </div>

        <div
          data-testid="search-creation-bridge"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/75 px-4 py-3"
        >
          <p className="text-sm text-fg-2 [word-break:keep-all]">
            {state.query.trim()
              ? bt("이 키워드로 새 작품을 바로 시작할까요?", "Start a new story from this keyword?")
              : bt("찾은 결로 새 작품을 바로 시작해 보세요.", "Start a new story with this direction.")}
          </p>
          <Link
            href={searchCreateHref}
            data-testid="search-create-bridge-link"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft/75 px-3.5 py-2 text-sm font-medium text-accent transition-[background-color,border-color,transform] duration-[180ms] hover:-translate-y-0.5 hover:border-accent hover:bg-accent-soft motion-reduce:transition-none motion-reduce:transform-none"
          >
            {bt("이 주제로 작품 만들기", "Create from this search")}
          </Link>
        </div>

        <details className="search-page-tools mt-6" data-testid="search-page-tools">
          <summary className="search-page-tools-summary">
            <span>{bt("탐색 안내와 빠른 검색", "Discovery guide and quick searches")}</span>
            <ChevronDown size={18} aria-hidden="true" className="search-page-tools-chevron" />
          </summary>
          <div className="space-y-5 border-t border-line p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {activeFacetEntries.length > 0 ? (
                <div data-testid="search-active-facets-bar" className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-fg-3">{bt("적용 조건:", "Active filters:")}</span>
                  {activeFacetEntries.map(({ key, val }) => (
                    <button
                      key={key}
                      type="button"
                      data-testid={`search-remove-facet-${key}`}
                      onClick={() => handleRemoveFacet(key)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-accent/45 bg-accent-soft px-3 text-xs font-medium text-accent break-keep"
                    >
                      <span>{`${bt(...FACET_KEY_LABELS[key])}: ${val === "true" || val === "1" ? bt("적용됨", "On") : val}`}</span>
                      <X size={12} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-fg-3 break-keep">{bt("현재 URL 검색 조건을 복사해 공유할 수 있어요.", "Copy and share your current search URL.")}</span>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="search-copy-url-btn"
                  onClick={() => void handleCopySearchUrl()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:bg-raised"
                >
                  {copyState === "copied" ? <Check size={13} className="text-good" aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
                  <span>
                    {copyState === "copied"
                      ? bt("검색 주소 복사됨", "Search URL copied")
                      : copyState === "failed"
                        ? bt("주소창에서 직접 복사해 주세요", "Copy URL from address bar")
                        : bt("검색 주소 복사", "Copy search URL")}
                  </span>
                </button>
              </div>
            </div>

            {recentQueries.length > 0 ? (
              <div
                data-testid="search-recent-queries"
                className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-panel/60 px-3 py-2"
              >
                <span className="inline-flex items-center gap-1 text-xs font-medium text-fg-3">
                  <Clock size={12} aria-hidden="true" />
                  <span>{bt("최근 검색:", "Recent:")}</span>
                </span>
                {recentQueries.map((item) => (
                  <button
                    key={item}
                    type="button"
                    data-testid={`search-recent-chip-${item}`}
                    onClick={() => handleApplyRecentQuery(item)}
                    className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:border-accent/50 hover:text-fg"
                  >
                    {item}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="search-clear-recent-btn"
                  onClick={handleClearRecentQueries}
                  className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-3 hover:text-fg"
                >
                  <Trash2 size={12} aria-hidden="true" />
                  <span>{bt("기록 비우기", "Clear")}</span>
                </button>
              </div>
            ) : null}

            <SearchSmartIntentRibbon
              searchParams={searchParams}
              state={state}
              onApplyParams={(next) => {
                setSearchParams(next, { replace: false, preventScrollReset: true });
                resultsRef.current?.focus();
              }}
            />
            <div className="flex items-start gap-4">
              {art ? (
                <>
                  <img
                    ref={(node) => {
                      if (node && node.complete && node.naturalWidth === 0 && !artFailed) {
                        setArtFailed(true);
                      }
                    }}
                    src={sitePageHeaderArtSource(art)}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    width={96}
                    height={72}
                    data-fallback-active={artFailed ? "true" : "false"}
                    onError={() => setArtFailed(true)}
                    className={cn(
                      "hidden h-18 w-24 shrink-0 rounded-xl object-cover",
                      artFailed ? "sm:hidden" : "sm:block",
                    )}
                  />
                  {artFailed ? (
                    <span
                      aria-hidden="true"
                      data-testid="search-tools-art-fallback"
                      className="hidden h-18 w-24 shrink-0 place-items-center rounded-lg border border-line bg-panel px-2 text-center text-xs font-medium text-fg-3 sm:grid"
                    >
                      {bt("검색", "Search")}
                    </span>
                  ) : null}
                </>
              ) : null}
              <div className="min-w-0">
                <p className="text-sm leading-relaxed text-fg-2">{t("search.subtitle")}</p>
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-3">
                  <span>{t("search.currentQuery")}: <strong className="text-fg">{state.query ? `"${state.query}"` : t("search.queryAll")}</strong></span>
                  <span>{t("search.freeOnlyLabel")}: {freeOnly ? bt("무료·기다리면 무료", "Free and wait-free") : bt("모든 가격 방식", "All pricing")}</span>
                </p>
              </div>
            </div>
            <div
              role="group"
              aria-label={bt("인기 검색 키워드", "Popular search keywords")}
              data-testid="search-quick-keywords"
              className="flex flex-wrap items-center gap-2"
            >
              <span className="text-xs font-medium text-fg-2">{bt("빠른 추천 검색", "Quick searches")}</span>
              {[
                { label: "#로맨스판타지", href: "/search?q=로맨스판타지" },
                { label: "#사이다회귀", href: "/search?q=회귀" },
                { label: "#일상힐링", href: "/search?q=일상" },
                { label: "#학원액션", href: "/search?q=액션" },
                { label: "#미스터리스릴러", href: "/search?q=스릴러" },
                { label: bt("무료·기다무 작품만", "Free and wait-free titles"), href: "/search?pricing=free" },
              ].map((chip) => (
                <Link key={chip.href} href={chip.href} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 py-1 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg">
                  {chip.label}
                </Link>
              ))}
            </div>
            <Link href="/ranking" className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline-offset-4 hover:underline">
              {t("search.compareFromRanking")}
            </Link>
          </div>
        </details>
      </Container>
    </PageEntrance>
  );
}
