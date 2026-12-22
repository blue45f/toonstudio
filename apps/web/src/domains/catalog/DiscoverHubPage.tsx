import "./catalog-page-controls.css";
import "./discover-hub-layout.css";
import "./catalog-reading-room.css";
import "./discover-cover-reel.css";

import {
  CalendarDays, Compass, Headphones, NotebookPen, PenLine, Play, Search, SlidersHorizontal, TrendingUp, X,
} from "lucide-react";
import { Suspense, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { Container } from "@/shared/components/section";
import { catalogDiscoveryHref } from "@/shared/lib/catalog-discovery-state";
import { genreBorder, genreColor, genreTint } from "@/shared/lib/genre-color";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { takePublicOpening } from "@/shared/lib/public-opening";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp, useHydrated } from "@/shared/lib/store";
import { GENRES } from "@/shared/lib/taxonomy";
import Link from "@/shared/navigation/router-link";
import { useApiResource } from "@/platform/use-api-resource";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { DiscoverBelowFold } from "./DiscoverBelowFold";
import { DiscoverCoverReel } from "./DiscoverCoverReel";
import { DiscoverQuickMatches } from "./DiscoverQuickMatches";
import { NightMailExcerpt } from "./NightMailExcerpt";
import { DISCOVER_HOME_SNAPSHOT_URL, webtoonDiscoverSnapshot, type DiscoverHomeSnapshot } from "./discover-home";
import { collectDiscoverLocalMatches } from "./local-catalog-fallback";

/** 장르 조각 수 — 나머지는 "전체"(탐색)로 이어진다. */
const QUICK_GENRE_COUNT = 7;
/** 장르마다 다른 모양을 돌려 쓴다. 색만으로 가르지 않는다. */
const GENRE_SHAPES = ["pill", "tab", "notch", "square"] as const;
const DISCOVER_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["discover-hub"];
const DISCOVER_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];

const LazyDiscoverRecentShelf = lazyRetry(
  () => import("./DiscoverRecentShelf").then((module) => ({ default: module.DiscoverRecentShelf })),
  "DiscoverRecentShelf",
);
const LazyDiscoverShelves = lazyRetry(
  () => import("./DiscoverShelves").then((module) => ({ default: module.DiscoverShelves })),
  "DiscoverShelves",
);
const LazyDiscoverMoodTempoCurator = lazyRetry(
  () => import("./DiscoverMoodTempoCurator").then((module) => ({ default: module.DiscoverMoodTempoCurator })),
  "DiscoverMoodTempoCurator",
);
const LazyDiscoverTasteOnboardingBanner = lazyRetry(
  () => import("./DiscoverHubEnhancementCards").then((module) => ({ default: module.DiscoverTasteOnboardingBanner })),
  "DiscoverTasteOnboardingBanner",
);
// 접힌 탐색 도구와 기억으로 찾기는 처음 펼칠 때만 내려받는다.
const LazyDiscoverMoreTools = lazyRetry(
  () => import("./DiscoverMoreTools").then((module) => ({ default: module.DiscoverMoreTools })),
  "DiscoverMoreTools",
);
const LazyMemoryFinderSection = lazyRetry(
  () => import("./memory-finder/MemoryFinderSection").then((module) => ({ default: module.MemoryFinderSection })),
  "MemoryFinderSection",
);

export function DiscoverHubPage() {
  const bt = useBilingual("DiscoverHubPage");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(() => urlQuery);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isComposingRef = useRef(false);
  const [memoryFinderOpened, setMemoryFinderOpened] = useState(false);
  const [moreToolsOpened, setMoreToolsOpened] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);

  useLayoutEffect(() => {
    setQuery(urlQuery);
    return takePublicOpening("discover", setQuery);
  }, [urlQuery]);

  const home = useApiResource<DiscoverHomeSnapshot>(
    DISCOVER_HOME_SNAPSHOT_URL,
    bt("추천 작품을 불러오지 못했어요.", "Couldn't load story picks."),
  );
  const webtoonSnapshot = useMemo(() => webtoonDiscoverSnapshot(home.data), [home.data]);
  const hydrated = useHydrated();
  const recentlyViewedIds = useApp((state) => state.recentlyViewed);
  const ratedTitleCount = useApp((state) => Object.keys(state.ratings).length);
  const hasHistory = hydrated && recentlyViewedIds.length > 0;
  // 추천이 비었을 때 빈 목록에 취향 선택을 권하지 않는다.
  const hasStories = Boolean(webtoonSnapshot && (
    webtoonSnapshot.spotlight?.id || [
      webtoonSnapshot.featured, webtoonSnapshot.todayReleases, webtoonSnapshot.topRated, webtoonSnapshot.waitFree, webtoonSnapshot.newest,
    ].some((titles) => titles?.some((title) => title.id?.trim()))
  ));
  // 조합 중에도 자모를 인식하는 미리보기는 즉시 갱신하고, 주소만 조합 완료 후 갱신한다.
  const localMatches = useMemo(
    () => (query.trim().length > 0 ? collectDiscoverLocalMatches(webtoonSnapshot, query, 6) : null),
    [webtoonSnapshot, query],
  );

  useDocumentTitle(bt("작품 찾기", "Discover"));

  const updateDiscoverQuery = (nextValue: string) => {
    setQuery(nextValue);
    if (isComposingRef.current || nextValue === urlQuery) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextValue.trim()) next.set("q", nextValue);
        else next.delete("q");
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const clearQuery = () => {
    isComposingRef.current = false;
    updateDiscoverQuery("");
    searchInputRef.current?.focus({ preventScroll: true });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isComposingRef.current) return;
    const trimmed = query.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  };

  const searchLabel = bt("작품명·작가·태그 검색", "Search stories, creators or tags");
  const moreItems = [
    { label: bt("장르·조건", "Explore"), icon: SlidersHorizontal, to: "/explore" },
    { label: bt("인기", "Popular"), icon: TrendingUp, to: "/ranking" },
    { label: bt("요일별", "By day"), icon: CalendarDays, to: "/calendar" },
    { label: bt("검색", "Search"), icon: Search, to: catalogDiscoveryHref("search", searchParams) },
    { label: bt("3컷 시작", "Start 3 panels"), icon: PenLine, to: "/create?intent=my-story" },
  ];

  return (
    <PageEntrance variant="rise">
    <Container size="wide" className="discover-hub-page min-w-0 py-3 sm:py-5 lg:py-6">
      <div className="discover-hub-hero" data-searching={localMatches ? "true" : undefined}>
        <header className="discover-hub-header discover-hub-bar" aria-labelledby="discover-title">
          <h1 id="discover-title" className="discover-hub-title">{bt("작품 찾기", "Discover")}</h1>
          <form onSubmit={submit} role="search" className="discover-hub-search-form">
            <label className="discover-hub-search-field">
              <span className="sr-only">{searchLabel}</span>
              <input
                ref={searchInputRef}
                type="search"
                aria-label={searchLabel}
                placeholder={bt("작품명·작가·태그", "Title, creator or tag")}
                value={query}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(event) => {
                  isComposingRef.current = false;
                  updateDiscoverQuery(event.currentTarget.value);
                }}
                onChange={(event) => updateDiscoverQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Escape" || !query || isComposingRef.current ||
                    event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                  event.preventDefault();
                  event.stopPropagation();
                  clearQuery();
                }}
                enterKeyHint="search"
                autoComplete="off"
                className="discover-hub-search-input"
              />
              {query ? (
                <button type="button" onClick={clearQuery} aria-label={bt("검색어 지우기", "Clear search query")}
                  className="discover-hub-search-clear">
                  <X size={15} aria-hidden="true" />
                </button>
              ) : null}
            </label>
            <button type="submit" aria-label={bt("작품 검색", "Search stories")} title={bt("검색", "Search")}
              className="discover-hub-submit">
              <Search size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </form>
          <MoreMenu label={bt("더보기", "More")} items={moreItems} />
        </header>

        {localMatches ? null : (
          <>
            <DiscoverCoverReel snapshot={webtoonSnapshot} loading={home.loading} />
            <nav aria-label={bt("장르로 바로 찾기", "Jump in by genre")} className="discover-hub-genre-row">
              <ul className="discover-hub-quick-genres">
                {GENRES.slice(0, QUICK_GENRE_COUNT).map((genre, index) => {
                  const pigment = genreColor(genre, 0.72);
                  const border = genreBorder(genre, 0.45);
                  return (
                    <li key={genre} className="discover-hub-quick-genre">
                      <Link
                        href={`/explore?genre=${encodeURIComponent(genre)}`}
                        data-shape={GENRE_SHAPES[index % GENRE_SHAPES.length]}
                        style={{
                          "--genre-pigment": pigment,
                          backgroundColor: genreTint(genre, 0.18),
                          borderColor: border,
                        } as CSSProperties}
                        className="discover-hub-genre"
                      >
                        <span aria-hidden="true" className="discover-hub-genre__mark" />
                        {genre}
                      </Link>
                    </li>
                  );
                })}
                <li className="shrink-0">
                  <Link href="/explore" className="discover-hub-genre" data-shape="all">
                    <Compass size={15} aria-hidden="true" />
                    {bt("전체", "All")}
                  </Link>
                </li>
              </ul>
            </nav>
            {hasHistory ? (
              <Suspense fallback={null}>
                <LazyDiscoverRecentShelf />
              </Suspense>
            ) : null}
          </>
        )}
      </div>

      <section aria-labelledby="discover-shelves-title" className="discover-hub-shelves min-w-0">
        <h2 id="discover-shelves-title" className="sr-only">{bt("작품 둘러보기", "Browse stories")}</h2>
        {localMatches ? (
          <DiscoverQuickMatches matches={localMatches} query={query} loading={home.loading} unavailable={Boolean(home.error)} />
        ) : (
          <div className="flex min-w-0 flex-col gap-8">
            <Suspense fallback={<div className="h-[30rem]" role="status" aria-label={bt("작품을 불러오는 중", "Loading stories")} />}>
              <LazyDiscoverShelves snapshot={webtoonSnapshot} loading={home.loading} error={home.error} onRetry={home.reload} />
              {hasStories ? (
                <DiscoverBelowFold reserve="h-[30rem]">
                  <div className="flex min-w-0 flex-col gap-8">
                    <Suspense fallback={null}>
                      <LazyDiscoverTasteOnboardingBanner hydrated={hydrated} ratedTitleCount={ratedTitleCount} />
                    </Suspense>
                    <Suspense fallback={<div aria-hidden="true" className="h-[30rem]" />}>
                      <LazyDiscoverMoodTempoCurator snapshot={webtoonSnapshot} loading={home.loading} />
                    </Suspense>
                  </div>
                </DiscoverBelowFold>
              ) : null}
            </Suspense>
          </div>
        )}
      </section>

      <div className="mt-8 space-y-3">
        {localMatches ? null : (
          <>
            <AtelierPageVisualHero
              testId="discover-atelier-visual-hero"
              imageSrc={DISCOVER_HERO.src}
              imageAlt={bt(DISCOVER_HERO.altKo, DISCOVER_HERO.altEn)}
              eyebrow={bt(DISCOVER_HERO.eyebrowKo, DISCOVER_HERO.eyebrowEn)}
              title={bt(DISCOVER_HERO.titleKo, DISCOVER_HERO.titleEn)}
              subtitle={bt(DISCOVER_HERO.subtitleKo, DISCOVER_HERO.subtitleEn)}
              chips={DISCOVER_HERO.chips.map((chip) => ({
                label: bt(chip.labelKo, chip.labelEn),
                value: bt(chip.valueKo, chip.valueEn),
              }))}
              actions={
                DISCOVER_AUDIO_GUIDE ? (
                  <div className="grid w-full gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="discover-audio-guide-toggle"
                        aria-pressed={heroAudioOpen}
                        onClick={() => setHeroAudioOpen((open) => !open)}
                        className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                          heroAudioOpen
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                        }`}
                      >
                        {heroAudioOpen ? (
                          <X size={14} aria-hidden="true" className="shrink-0" />
                        ) : (
                          <Play size={14} aria-hidden="true" className="shrink-0" />
                        )}
                        <Headphones size={14} aria-hidden="true" className="shrink-0" />
                        <span>
                          {heroAudioOpen
                            ? bt("오디오 가이드 닫기", "Close audio guide")
                            : bt("작품 발견·랭킹 오디오 가이드 듣기", "Listen to discovery & ranking audio guide")}
                        </span>
                      </button>
                    </div>
                    {heroAudioOpen ? (
                      <div
                        data-testid="discover-audio-guide-slot"
                        className="grid gap-1.5 rounded-xl border border-accent/40 bg-panel p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-fg">
                            {bt(DISCOVER_AUDIO_GUIDE.titleKo, DISCOVER_AUDIO_GUIDE.titleEn)}
                          </span>
                          <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent">
                            {bt(DISCOVER_AUDIO_GUIDE.badgeKo, DISCOVER_AUDIO_GUIDE.badgeEn)}
                          </span>
                        </div>
                        <audio
                          controls
                          preload="none"
                          src={DISCOVER_AUDIO_GUIDE.src}
                          aria-label={bt(DISCOVER_AUDIO_GUIDE.titleKo, DISCOVER_AUDIO_GUIDE.titleEn)}
                          className="w-full"
                        >
                          <track
                            kind="captions"
                            src={DISCOVER_AUDIO_GUIDE.captionsSrc}
                            srcLang="ko"
                            label={bt("한국어 자막", "Korean captions")}
                            default
                          />
                        </audio>
                      </div>
                    ) : null}
                  </div>
                ) : null
              }
            />
            <NightMailExcerpt />
          </>
        )}
        <div className="space-y-3" data-testid="discover-bottom-tools">
          <SiteDisclosure
            id="memory-finder"
            icon={NotebookPen}
            title={bt("기억으로 찾기", "Find by memory")}
            summary={bt("확인된 것과 짐작한 것을 나눠서 말해요.", "Confirmed and guessed matches are kept apart.")}
            onToggle={(open) => {
              if (open) setMemoryFinderOpened(true);
            }}
          >
            {memoryFinderOpened ? (
              <Suspense fallback={<div role="status" aria-busy="true" className="skeleton h-40 rounded-xl" />}>
                <LazyMemoryFinderSection />
              </Suspense>
            ) : null}
          </SiteDisclosure>
          <SiteDisclosure
            id="discover-more-tools"
            className="discover-hub-track-disclosure"
            icon={Compass}
            title={bt("탐색 도구", "Discovery tools")}
            onToggle={(open) => {
              if (open) setMoreToolsOpened(true);
            }}
          >
            {moreToolsOpened ? (
              <Suspense fallback={<div role="status" aria-busy="true" className="skeleton h-40 rounded-xl" />}>
                <LazyDiscoverMoreTools snapshot={webtoonSnapshot} loading={home.loading} />
              </Suspense>
            ) : null}
          </SiteDisclosure>
        </div>
      </div>
    </Container>
    </PageEntrance>
  );
}
