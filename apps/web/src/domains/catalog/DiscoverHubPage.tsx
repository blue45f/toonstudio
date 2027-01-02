import "./catalog-page-controls.css";
import "./discover-hub-layout.css";
import "./catalog-reading-room.css";
import "./discover-cover-reel.css";

import {
  CalendarDays, Compass, NotebookPen, PenLine, Search, SlidersHorizontal, TrendingUp, X,
} from "lucide-react";
import { Suspense, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierFoldedPageGuide } from "@/shared/components/AtelierFoldedPageGuide";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { catalogDiscoveryHref } from "@/shared/lib/catalog-discovery-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { takePublicOpening } from "@/shared/lib/public-opening";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp, useHydrated } from "@/shared/lib/store";
import { GENRES } from "@/shared/lib/taxonomy";
import { useApiResource } from "@/platform/use-api-resource";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import Link from "@/shared/navigation/router-link";

import { DiscoverCoverReel } from "./DiscoverCoverReel";
import { GenrePictures } from "./GenrePictures";
import { DiscoverQuickMatches } from "./DiscoverQuickMatches";
import { NightMailExcerpt } from "./NightMailExcerpt";
import { DISCOVER_HOME_SNAPSHOT_URL, webtoonDiscoverSnapshot, type DiscoverHomeSnapshot } from "./discover-home";
import { collectDiscoverLocalMatches } from "./local-catalog-fallback";

/** 장르 조각 수 — 나머지는 "전체"(탐색)로 이어진다. */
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
  const prevUrlQueryRef = useRef(urlQuery);
  const [genresOpened, setGenresOpened] = useState(false);
  const [moodPicksOpened, setMoodPicksOpened] = useState(false);
  const [memoryFinderOpened, setMemoryFinderOpened] = useState(false);
  const [moreToolsOpened, setMoreToolsOpened] = useState(false);

  useLayoutEffect(() => {
    if (prevUrlQueryRef.current !== urlQuery) {
      prevUrlQueryRef.current = urlQuery;
      setQuery(urlQuery);
    }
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
  const browseItems = [
    { label: bt("장르·조건", "Genres & filters"), icon: SlidersHorizontal, to: "/explore" },
    { label: bt("인기 순위", "Popular stories"), icon: TrendingUp, to: "/ranking" },
    { label: bt("연재 요일", "Release days"), icon: CalendarDays, to: "/calendar" },
  ];
  const moreItems = [
    { label: bt("검색", "Search"), icon: Search, to: catalogDiscoveryHref("search", searchParams) },
    { label: bt("3컷 시작", "Start 3 panels"), icon: PenLine, to: "/create?intent=my-story" },
  ];

  return (
    <PageEntrance variant="rise">
    <Container size="wide" className="discover-hub-page min-w-0 py-3 sm:py-5 lg:py-6">
      <div
        className="discover-hub-hero"
        data-first-screen-decision="discover"
        data-searching={localMatches ? "true" : undefined}
      >
        <SceneHead
          scene="lantern"
          size="strip"
          title={bt("작품 찾기", "Discover")}
          titleId="discover-title"
          className="discover-hub-bar"
          moreLabel={bt("더보기", "More")}
          more={moreItems}
        >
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
                <button
                  type="button"
                  onClick={clearQuery}
                  aria-label={bt("검색어 지우기", "Clear search query")}
                  className="discover-hub-search-clear min-h-11 min-w-11 motion-reduce:transition-none"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              ) : null}
            </label>
            <button
              type="submit"
              data-primary-decision="discover-search"
              aria-label={bt("작품 검색", "Search stories")}
              className="discover-hub-submit min-h-11 [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none"
            >
              <Search size={18} strokeWidth={2} aria-hidden="true" />
              <span>{bt("검색", "Search")}</span>
            </button>
          </form>
        </SceneHead>
        {/* 추천 목록을 읽기 전에도 구경하는 세 길을 바로 선택할 수 있다. */}
        <nav className="discover-hub-purpose-nav" aria-label={bt("작품 탐색 목적", "Browse stories by")}>
          {browseItems.map(({ label, icon: Icon, to }) => (
            <Link key={to} href={to}>
              <Icon size={19} strokeWidth={2} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </nav>

        {localMatches ? null : (
          <>
            <DiscoverCoverReel snapshot={webtoonSnapshot} loading={home.loading} />
            {hasHistory ? (
              <div className="mt-4">
                <Suspense fallback={null}>
                  <LazyDiscoverRecentShelf />
                </Suspense>
              </div>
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
            </Suspense>
          </div>
        )}
      </section>

      <div className="mt-8 space-y-3">
        {localMatches ? null : (
          <NightMailExcerpt />
        )}
        <div className="space-y-3" data-testid="discover-bottom-tools">
          <SiteDisclosure
            id="discover-genres"
            icon={SlidersHorizontal}
            title={bt("장르별로 찾기", "Browse by genre")}
            summary={bt("장르 그림을 골라 조건 탐색으로 바로 가요.", "Pick a genre picture to jump straight into Explore.")}
            onToggle={(open) => {
              if (open) setGenresOpened(true);
            }}
          >
            {genresOpened ? (
              <nav aria-label={bt("장르로 바로 찾기", "Jump in by genre")}>
                <GenrePictures
                  genres={GENRES}
                  label={bt("장르", "Genres")}
                  to={(genre) => `/explore?genre=${encodeURIComponent(genre)}`}
                  lead={4}
                />
              </nav>
            ) : null}
          </SiteDisclosure>
          {hasStories ? (
            <SiteDisclosure
              id="discover-mood-picks"
              className="discover-hub-mood-disclosure"
              icon={TrendingUp}
              title={bt("기분·시간별 추천", "Picks by mood & reading time")}
              summary={bt("지금 기분과 읽을 시간을 고르면 3편을 추려요.", "Choose your mood and reading time for 3 tailored picks.")}
              onToggle={(open) => {
                if (open) setMoodPicksOpened(true);
              }}
            >
              {moodPicksOpened ? (
                <div className="flex min-w-0 flex-col gap-6">
                  <Suspense fallback={null}>
                    <LazyDiscoverTasteOnboardingBanner hydrated={hydrated} ratedTitleCount={ratedTitleCount} />
                  </Suspense>
                  <Suspense fallback={<div role="status" aria-busy="true" className="skeleton h-40 rounded-xl" />}>
                    <LazyDiscoverMoodTempoCurator snapshot={webtoonSnapshot} loading={home.loading} />
                  </Suspense>
                </div>
              ) : null}
            </SiteDisclosure>
          ) : null}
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
        {localMatches ? null : (
          <AtelierFoldedPageGuide
            testId="discover-atelier-visual-hero"
            label={bt("작품 찾는 법", "How to find stories")}
            imageSrc={DISCOVER_HERO.src}
            imageAlt={bt(DISCOVER_HERO.altKo, DISCOVER_HERO.altEn)}
            title={bt(DISCOVER_HERO.titleKo, DISCOVER_HERO.titleEn)}
            description={bt(DISCOVER_HERO.subtitleKo, DISCOVER_HERO.subtitleEn)}
            audio={DISCOVER_AUDIO_GUIDE ? {
              label: bt("작품 찾기와 랭킹 안내 듣기", "Listen: finding stories and rankings"),
              src: DISCOVER_AUDIO_GUIDE.src,
              captionsSrc: DISCOVER_AUDIO_GUIDE.captionsSrc,
            } : undefined}
          />
        )}
      </div>
    </Container>
    </PageEntrance>
  );
}
