import { communityStatusText } from "./community-status-i18n";
import { BarChart3, Check, ChevronDown, Link2, MessageSquareQuote, PenLine, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { ReviewCard } from "./components/review-card";
import { ReactionSummaryPanel } from "./reviews-components/reaction-summary-panel";
import { ReviewControls } from "./reviews-components/review-controls";
import { parseReviewRating, parseReviewSort } from "./reviews-components/review-query";
import { ReviewStatsSummary } from "./reviews-components/review-stats-summary";
import { ReviewsSentimentVisualHud } from "./reviews-components/ReviewsSentimentVisualHud";
import { normalizeReviewsResponse, type ReviewsPageData } from "./reviews-components/reviews-response";
import { TopReviewedList, type TopReviewedStatus } from "./reviews-components/top-reviewed-list";

import type { ReviewFeedItem, ReviewsResponse } from "@/shared/lib/types";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { fetchApiResource, useCommunityResource } from "./use-community-resource";
import { getMemberBlockRefreshRevision, getMemberBlockVisibilityKey } from "@/domains/community/public/member-block-visibility";
import { useCommunityRefreshRevision, useCommunityVisibilityKey } from "./use-community-visibility";
import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

/** 한 번에 가져오는 리뷰 수 — 무제한 렌더 방지용 페이지 크기. */
const REVIEWS_PAGE_SIZE = 30;
const SKELETON_CARD_COUNT = 9;

const REVIEWS_FETCH_ERROR = communityStatusText("community.status.reviews.loadFailed", "리뷰 데이터를 불러오지 못했어요.");
const REVIEWS_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["reader-reviews"];

interface FollowingPages {
  readonly base: ReviewsPageData;
  readonly items: readonly ReviewFeedItem[];
  readonly nextOffset: number | null;
}

function ReviewFeedSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
        <div key={index} className="rounded-2xl border border-line bg-card/75 p-5">
          <span className="skeleton mb-3 block h-4 w-28 rounded-md" />
          <span className="skeleton mb-2 block h-4 w-full" />
          <span className="skeleton mb-3 block h-4 w-5/6" />
          <div className="flex items-center gap-2.5 border-t border-line/60 pt-3">
            <span className="skeleton size-8 rounded-full" />
            <span className="skeleton block h-3 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReviewsPage() {
  const visibilityKey = useCommunityVisibilityKey();
  const refreshRevision = useCommunityRefreshRevision();
  const readKey = `${visibilityKey}:${refreshRevision}`;
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const t = useBilingual("domains.community.ReviewsPage");
  const uiLocale = getCurrentUiLocale();
  const sort = parseReviewSort(searchParams.get("sort"));
  const rating = parseReviewRating(searchParams.get("rating"));
  const spoilerHidden = searchParams.get("spoiler") === "hide";
  const summaryView = searchParams.get("view") === "summary";
  const baseParams = new URLSearchParams({ sort });
  if (spoilerHidden) baseParams.set("spoiler", "hide");
  if (rating !== "all") baseParams.set("rating", rating);
  const baseQuery = baseParams.toString();

  const { data: response, loading, error, reload } = useCommunityResource<ReviewsResponse>(
    `/api/reviews?${baseQuery}&limit=${REVIEWS_PAGE_SIZE}&offset=0`,
    REVIEWS_FETCH_ERROR,
  );
  const data = useMemo(() => (response ? normalizeReviewsResponse(response) : null), [response]);

  const [following, setFollowing] = useState<FollowingPages | null>(null);
  const [moreFailedFor, setMoreFailedFor] = useState<ReviewsPageData | null>(null);
  const [loadingMoreFor, setLoadingMoreFor] = useState<string | null>(null);
  const loadingMore = loadingMoreFor === readKey;
  const [keyword, setKeyword] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [copyLinkFailed, setCopyLinkFailed] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef<{ key: string; controller: AbortController } | null>(null);

  useEffect(() => () => {
    if (loadingMoreRef.current?.key === readKey) {
      loadingMoreRef.current.controller.abort();
      loadingMoreRef.current = null;
    }
  }, [readKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const current = data && following?.base === data ? following : null;
  const feed = useMemo<readonly ReviewFeedItem[]>(
    () => (data ? (current ? [...data.feed, ...current.items] : data.feed) : []),
    [current, data],
  );
  const normalizedKeyword = keyword.trim().toLowerCase();
  const visibleFeed = useMemo<readonly ReviewFeedItem[]>(() => {
    if (!normalizedKeyword) return feed;
    return feed.filter((item) => {
      const titleMatch = item.title?.title?.toLowerCase().includes(normalizedKeyword) ?? false;
      const authorMatch = item.author.toLowerCase().includes(normalizedKeyword);
      const bodyMatch = item.text.toLowerCase().includes(normalizedKeyword);
      const tagMatch = item.tags.some((tag) => tag.toLowerCase().includes(normalizedKeyword));
      return titleMatch || authorMatch || bodyMatch || tagMatch;
    });
  }, [feed, normalizedKeyword]);
  const nextOffset = current ? current.nextOffset : data?.nextOffset ?? null;
  const moreFailed = data !== null && moreFailedFor === data;

  const copyReviewsLink = async () => {
    setCopyLinkFailed(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-unavailable");
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
      setCopyLinkFailed(true);
    }
  };

  const loadMore = useCallback(async () => {
    if (!data || loading || nextOffset == null || loadingMoreRef.current?.key === readKey) return;
    const base = data;
    loadingMoreRef.current?.controller.abort();
    const request = { key: readKey, controller: new AbortController() };
    loadingMoreRef.current = request;
    setLoadingMoreFor(readKey);
    setMoreFailedFor(null);
    try {
      const page = normalizeReviewsResponse(
        await fetchApiResource<ReviewsResponse>(
          `/api/reviews?${baseQuery}&limit=${REVIEWS_PAGE_SIZE}&offset=${nextOffset}`,
          REVIEWS_FETCH_ERROR,
          request.controller.signal,
        ),
      );
      if (request.controller.signal.aborted || visibilityKey !== getMemberBlockVisibilityKey() || refreshRevision !== getMemberBlockRefreshRevision()) return;
      setFollowing((previous) => ({
        base,
        items: [...(previous?.base === base ? previous.items : []), ...page.feed],
        nextOffset: page.nextOffset,
      }));
    } catch {
      if (!request.controller.signal.aborted && visibilityKey === getMemberBlockVisibilityKey() && refreshRevision === getMemberBlockRefreshRevision()) setMoreFailedFor(base);
    } finally {
      if (loadingMoreRef.current === request) { loadingMoreRef.current = null; setLoadingMoreFor(null); }
    }
  }, [baseQuery, data, loading, nextOffset, readKey, refreshRevision, visibilityKey]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || nextOffset == null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: "600px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore, nextOffset]);

  const firstLoad = loading && !data;
  const topStatus: TopReviewedStatus = data ? "ready" : error ? "unavailable" : "loading";

  return (
    <div>
      <Container size="wide" className="pt-6 sm:pt-8 lg:pt-10">
        <SiteContextualSubNav pathnameOverride="/reviews" className="mb-5" />
        <SitePageHeader
          surface="plain"
          icon={MessageSquareQuote}
          eyebrow={t("커뮤니티", "Community")}
          title={t("독자 리뷰", "Reader reviews")}
          actions={
            <Link
              href="/discover"
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5 rounded-lg px-4 text-sm font-medium" })}
            >
              <PenLine size={15} aria-hidden="true" />
              {t("리뷰할 작품 찾기", "Find a story to review")}
            </Link>
          }
        />
        <div className="mt-5">
          <AtelierPageVisualHero
            testId="reader-reviews-visual-hero"
            imageSrc={REVIEWS_HERO.src}
            imageAlt={t(REVIEWS_HERO.altKo, REVIEWS_HERO.altEn)}
            eyebrow={t(REVIEWS_HERO.eyebrowKo, REVIEWS_HERO.eyebrowEn)}
            title={t(REVIEWS_HERO.titleKo, REVIEWS_HERO.titleEn)}
            subtitle={t(REVIEWS_HERO.subtitleKo, REVIEWS_HERO.subtitleEn)}
            chips={REVIEWS_HERO.chips.map((chip) => ({
              label: t(chip.labelKo, chip.labelEn),
              value: t(chip.valueKo, chip.valueEn),
            }))}
            disclosureLabel={t("리뷰 탐색 · 스포일러 가림 안내", "Review browsing & spoiler guide")}
            disclosureCount={2}
          >
            <p className="m-0">{t("독자가 남긴 별점과 감상을 정렬·별점·스포일러 숨김 조건으로 바로 추려 볼 수 있어요.", "Filter reader ratings and impressions by sort order, stars, and spoiler hiding.")}</p>
            <p className="m-0">{t("현재 필터 조건은 주소에 동기화되어 리뷰 링크 복사로 같은 화면을 공유할 수 있어요.", "Active filter settings sync to the URL so you can share the exact view with one click.")}</p>
          </AtelierPageVisualHero>
        </div>
      </Container>

      <Container size="wide" className="pb-8 pt-4 lg:pb-10">
        <div className="grid gap-8 lg:grid-cols-[1fr_276px] lg:items-start">
          <section className="min-w-0 lg:order-1" aria-label={t("리뷰 피드", "Review feed")}>
            <div className="mb-4">
              <ReviewControls />
            </div>

            {feed.length > 0 ? (
              <div className="mb-4 flex items-center gap-2">
                <label className="relative flex min-w-0 flex-1 items-center">
                  <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 text-fg-3" />
                  <input
                    type="search"
                    data-testid="reviews-keyword-filter-input"
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                    aria-label={t("불러온 리뷰 내 검색", "Search loaded reviews")}
                    placeholder={t("작품명·작성자·감상 키워드로 추리기", "Filter loaded reviews by title, author, or note")}
                    className="min-h-11 w-full rounded-xl border border-line bg-panel pl-8 pr-10 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  />
                  {keyword ? (
                    <button
                      type="button"
                      data-testid="reviews-keyword-clear-btn"
                      onClick={() => setKeyword("")}
                      aria-label={t("입력한 검색어 지우기", "Clear review filter")}
                      className="absolute right-0 grid size-11 place-items-center rounded-xl text-fg-3 hover:text-fg"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </label>
              </div>
            ) : null}

            {data && visibleFeed.length > 0 ? (
              <ReviewsSentimentVisualHud
                reviews={visibleFeed}
                totalCount={data.total}
                spoilerHidden={spoilerHidden}
              />
            ) : null}

            <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              {data ? (
                <h2 className="text-sm font-normal text-fg-3" aria-live="polite">
                  <span className="font-medium tabular-nums text-fg-2">{data.total.toLocaleString(uiLocale)}</span>
                  <span className="ml-1">{t("개의 리뷰", "reviews")}</span>
                  {visibleFeed.length < data.total ? (
                    <span className="ml-1.5 tabular-nums">
                      · {formatI18nTemplate(t("{v0}개 표시", "showing {v0}"), { v0: visibleFeed.length.toLocaleString(uiLocale) })}
                    </span>
                  ) : null}
                </h2>
              ) : firstLoad ? (
                <p role="status" className="flex items-center gap-2 text-sm text-fg-3">
                  <span className="skeleton inline-block h-4 w-24" aria-hidden="true" />
                  <span className="sr-only">{t("리뷰를 불러오는 중", "Loading reviews")}</span>
                </p>
              ) : (
                <span />
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="reviews-copy-filter-link"
                  onClick={() => void copyReviewsLink()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none"
                >
                  {copiedLink ? <Check size={14} aria-hidden="true" className="text-good" /> : <Link2 size={14} aria-hidden="true" />}
                  {copiedLink ? t("리뷰 링크 복사됨", "Reviews link copied") : t("리뷰 링크 복사", "Copy reviews link")}
                </button>
                {copyLinkFailed ? (
                  <span role="status" className="text-xs text-fg-2">
                    {t("복사하지 못했어요. 주소를 직접 복사해 주세요.", "Could not copy. Copy the URL manually.")}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={reload}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none"
                >
                  <RefreshCw size={14} className={loading ? "animate-spin motion-reduce:animate-none" : ""} aria-hidden="true" />
                  {t("갱신", "Refresh")}
                </button>
              </div>
            </div>

            {firstLoad ? (
              <ReviewFeedSkeleton />
            ) : error && !data ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/50 px-4 py-4 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">{t("리뷰 데이터를 불러오지 못했어요.", "Couldn't load reviews.")}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-2">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={reload}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-raised px-3.5 text-xs font-medium text-fg transition-colors duration-150 hover:border-accent/50 motion-reduce:transition-none"
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {t("재시도", "Retry")}
                </button>
              </div>
            ) : feed.length === 0 ? (
              <ActionableEmptyState
                art="generic"
                icon={PenLine}
                title={t("아직 등록된 리뷰가 없어요", "No reviews have been posted yet")}
                description={t(
                  "작품 상세에서 리뷰를 남기면 여기에 보여요.",
                  "Reviews you leave on a story page show up here.",
                )}
                primary={{ href: "/discover", label: t("작품 찾고 첫 리뷰 남기기", "Find a title and write the first review") }}
              />
            ) : visibleFeed.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-panel/45 px-4 py-5 text-xs text-fg-2">
                <span>{t("입력한 검색어와 일치하는 리뷰가 없어요.", "No loaded reviews match your keyword.")}</span>
                <button
                  type="button"
                  onClick={() => setKeyword("")}
                  className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-accent hover:border-accent/50"
                >
                  {t("검색어 지우기", "Clear keyword")}
                </button>
              </div>
            ) : (
              <>
                {summaryView ? (
                  <div key="summary" className="ink-cascade">
                    <ReactionSummaryPanel reviews={visibleFeed} />
                  </div>
                ) : (
                  <div
                    key={`${sort}-${rating}-${String(spoilerHidden)}`}
                    className="ink-cascade grid grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-3"
                  >
                    {visibleFeed.map((review) => (
                      <ReviewCard key={review.id} review={review} title={review.title} showTitle />
                    ))}
                  </div>
                )}
                {nextOffset != null ? <div ref={sentinelRef} aria-hidden="true" className="h-1" /> : null}
                {loadingMore ? (
                  <p role="status" className="mt-2 flex items-center justify-center gap-2 py-6 text-sm text-fg-3">
                    <span className="skeleton h-3 w-16 rounded" aria-hidden="true" />
                    {t("리뷰를 더 불러오는 중…", "Loading more reviews…")}
                  </p>
                ) : null}
                {moreFailed && !loadingMore ? (
                  <div className="mt-2 text-center">
                    <p role="alert" className="text-sm text-fg-3">{t("리뷰를 더 불러오지 못했어요.", "Couldn't load more reviews.")}</p>
                    <button
                      type="button"
                      onClick={() => void loadMore()}
                      className={buttonClass({ size: "sm", variant: "outline", className: "mt-2 min-h-11 gap-1.5 rounded-lg" })}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      {t("다시 시도", "Try again")}
                    </button>
                  </div>
                ) : null}
              </>
            )}

          </section>

          <aside className="lg:sticky lg:top-[var(--site-header-sticky-offset,5rem)] lg:order-2">
            <TopReviewedList items={data?.topReviewed ?? []} status={topStatus} />
            <details className="group mt-5 border-t border-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1 text-sm font-medium text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                <BarChart3 size={17} aria-hidden="true" />
                <span className="flex-1">{t("리뷰 통계", "Review statistics")}</span>
                <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <ReviewStatsSummary stats={data?.stats ?? null} loading={firstLoad} />
            </details>
          </aside>
        </div>
      </Container>
    </div>
  );
}
