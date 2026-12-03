import { communityStatusText } from "./community-status-i18n";
import { MessageSquareQuote, PenLine, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ReviewCard } from "./components/review-card";
import { ReactionSummaryPanel } from "./reviews-components/reaction-summary-panel";
import { ReviewControls } from "./reviews-components/review-controls";
import { parseReviewRating, parseReviewSort } from "./reviews-components/review-query";
import { ReviewStatsSummary } from "./reviews-components/review-stats-summary";
import { normalizeReviewsResponse, type ReviewsPageData } from "./reviews-components/reviews-response";
import { TopReviewedList, type TopReviewedStatus } from "./reviews-components/top-reviewed-list";

import type { ReviewFeedItem, ReviewsResponse } from "@/shared/lib/types";

import { SitePageHeader } from "@/domains/legal/public/site-page-header";
import { fetchApiResource, useApiResource } from "@/platform/use-api-resource";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

/** 한 번에 가져오는 리뷰 수 — 무제한 렌더 방지용 페이지 크기. */
const REVIEWS_PAGE_SIZE = 30;
const SKELETON_CARD_COUNT = 9;

const REVIEWS_FETCH_ERROR = communityStatusText("community.status.reviews.loadFailed", "리뷰 데이터를 불러오지 못했어요.");

interface FollowingPages {
  readonly base: ReviewsPageData;
  readonly items: readonly ReviewFeedItem[];
  readonly nextOffset: number | null;
}

function ReviewFeedSkeleton() {
  return (
    <div className="columns-1 gap-4 sm:columns-2 xl:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid" aria-hidden="true">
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
  const [searchParams] = useSearchParams();
  const t = useBilingual("domains.community.ReviewsPage");
  const sort = parseReviewSort(searchParams.get("sort"));
  const rating = parseReviewRating(searchParams.get("rating"));
  const spoilerHidden = searchParams.get("spoiler") === "hide";
  const summaryView = searchParams.get("view") === "summary";
  const baseParams = new URLSearchParams({ sort });
  if (spoilerHidden) baseParams.set("spoiler", "hide");
  if (rating !== "all") baseParams.set("rating", rating);
  const baseQuery = baseParams.toString();

  const { data: response, loading, error, reload } = useApiResource<ReviewsResponse>(
    `/api/reviews?${baseQuery}&limit=${REVIEWS_PAGE_SIZE}&offset=0`,
    REVIEWS_FETCH_ERROR,
  );
  const data = useMemo(() => (response ? normalizeReviewsResponse(response) : null), [response]);

  const [following, setFollowing] = useState<FollowingPages | null>(null);
  const [moreFailedFor, setMoreFailedFor] = useState<ReviewsPageData | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);

  const current = data && following?.base === data ? following : null;
  const feed = useMemo<readonly ReviewFeedItem[]>(
    () => (data ? (current ? [...data.feed, ...current.items] : data.feed) : []),
    [current, data],
  );
  const nextOffset = current ? current.nextOffset : data?.nextOffset ?? null;
  const moreFailed = data !== null && moreFailedFor === data;

  const loadMore = useCallback(async () => {
    if (!data || nextOffset == null || loadingMoreRef.current) return;
    const base = data;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreFailedFor(null);
    try {
      const page = normalizeReviewsResponse(
        await fetchApiResource<ReviewsResponse>(
          `/api/reviews?${baseQuery}&limit=${REVIEWS_PAGE_SIZE}&offset=${nextOffset}`,
          REVIEWS_FETCH_ERROR,
        ),
      );
      setFollowing((previous) => ({
        base,
        items: [...(previous?.base === base ? previous.items : []), ...page.feed],
        nextOffset: page.nextOffset,
      }));
    } catch {
      setMoreFailedFor(base);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [baseQuery, data, nextOffset]);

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
          description={t(
            "작품 상세에서 남긴 별점과 감상이 여기 모여요. 별점과 스포일러 여부로 걸러 볼 수 있어요.",
            "Ratings and notes left on story pages gather here. Filter them by rating or spoilers.",
          )}
          actions={
            <Link
              href="/discover"
              className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-1.5 rounded-lg px-4 text-sm font-medium" })}
            >
              <PenLine size={15} aria-hidden="true" />
              {t("리뷰할 작품 찾기", "Find a story to review")}
            </Link>
          }
        >
          <ReviewStatsSummary stats={data?.stats ?? null} loading={firstLoad} />
        </SitePageHeader>
      </Container>

      <Container size="wide" className="py-8 lg:py-10">
        <div className="grid gap-8 lg:grid-cols-[1fr_276px] lg:items-start">
          <section className="min-w-0 lg:order-1" aria-label={t("리뷰 피드", "Review feed")}>
            <div className="rail -mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <ReviewControls />
            </div>

            <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              {data ? (
                <h2 className="text-sm font-normal text-fg-3" aria-live="polite">
                  <span className="font-medium tabular-nums text-fg-2">{data.total.toLocaleString("ko-KR")}</span>
                  <span className="ml-1">{t("개의 리뷰", "reviews")}</span>
                  {feed.length < data.total ? (
                    <span className="ml-1.5 tabular-nums">
                      · {formatI18nTemplate(t("{v0}개 표시", "showing {v0}"), { v0: feed.length.toLocaleString("ko-KR") })}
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
              <button
                type="button"
                onClick={reload}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none"
              >
                <RefreshCw size={14} className={loading ? "animate-spin motion-reduce:animate-none" : ""} aria-hidden="true" />
                {t("갱신", "Refresh")}
              </button>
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
            ) : (
              <>
                {summaryView ? (
                  <div key="summary" className="ink-cascade">
                    <ReactionSummaryPanel reviews={feed} />
                  </div>
                ) : (
                  <div
                    key={`${sort}-${rating}-${String(spoilerHidden)}`}
                    className="ink-cascade columns-1 gap-4 sm:columns-2 lg:columns-2 xl:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid"
                  >
                    {feed.map((review) => (
                      <ReviewCard key={review.id} review={review} title={review.title} showTitle />
                    ))}
                  </div>
                )}
                {nextOffset != null ? <div ref={sentinelRef} aria-hidden="true" className="h-1" /> : null}
                {loadingMore ? (
                  <p role="status" className="mt-2 flex items-center justify-center gap-2 py-6 text-sm text-fg-3">
                    <RefreshCw size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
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
          </aside>
        </div>
      </Container>
    </div>
  );
}
