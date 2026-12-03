import type { ReviewFeedItem, ReviewsResponse } from "@/shared/lib/types";

type ReviewsStats = ReviewsResponse["stats"];
type TopReviewedItem = ReviewsResponse["topReviewed"][number];

/** 화면이 쓰는 리뷰 한 페이지. 서버가 일부 필드를 빼고 보내도 이 모양으로 맞춘다. */
export interface ReviewsPageData {
  readonly feed: readonly ReviewFeedItem[];
  readonly nextOffset: number | null;
  readonly topReviewed: readonly TopReviewedItem[];
  /** 집계가 응답에 없으면 null — 0으로 꾸미지 않는다. */
  readonly stats: ReviewsStats | null;
  /** 전체 리뷰 수. 집계가 없으면 응답의 total, 그것도 없으면 받은 개수. */
  readonly total: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStats(value: unknown): value is ReviewsStats {
  return (
    isRecord(value) &&
    typeof value.total === "number" &&
    typeof value.avg === "number" &&
    typeof value.spoilerPct === "number" &&
    typeof value.distinctTitles === "number"
  );
}

/**
 * GET /api/reviews 응답을 화면용으로 맞춘다. 공용 목록 모양(`items`·`total`)만 오는 환경도 있어서
 * `feed`·`stats`·`topReviewed`가 빠져도 화면이 오류로 떨어지지 않게 한다.
 */
export function normalizeReviewsResponse(raw: ReviewsResponse | null | undefined): ReviewsPageData {
  const source: Record<string, unknown> = isRecord(raw) ? (raw as unknown as Record<string, unknown>) : {};
  const feed = Array.isArray(source.feed)
    ? (source.feed as ReviewFeedItem[])
    : Array.isArray(source.items)
      ? (source.items as ReviewFeedItem[])
      : [];
  const stats = isStats(source.stats) ? source.stats : null;
  const total = stats ? stats.total : typeof source.total === "number" ? source.total : feed.length;
  const nextOffset = typeof source.nextOffset === "number" ? source.nextOffset : null;
  const topReviewed = Array.isArray(source.topReviewed) ? (source.topReviewed as TopReviewedItem[]) : [];
  return { feed, nextOffset, topReviewed, stats, total };
}
