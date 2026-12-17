import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lte,
  notLike,
  sql,
  type SQL,
} from "drizzle-orm";

import { fromDb } from "@toonstudio/contracts/api-helpers";
import { getTitle } from "@toonstudio/contracts/catalog/catalog-store";
import { withDatabaseCapability } from "../platform/http/service-availability";
import { db, reviewLikes, reviews, users } from "../platform/database";
import { communityMemberVisibilityCondition } from "../modules/community/community-member-visibility";

export type ReviewSort = "recent" | "likes" | "high" | "low";

const MARKET_REVIEW_TITLE_PREFIX = "toonspectrum:market-package:";
const NON_MARKET_REVIEW_CONDITION = notLike(
  reviews.titleId,
  `${MARKET_REVIEW_TITLE_PREFIX}%`,
);

export async function getReviewGlobalStats() {
  const rows = await db
    .select({
      total: sql<number>`count(*)`.as("total"),
      distinctUsers: sql<number>`count(distinct ${reviews.userId})`.as("distinctUsers"),
      distinctTitles: sql<number>`count(distinct ${reviews.titleId})`.as("distinctTitles"),
    })
    .from(reviews)
    .where(NON_MARKET_REVIEW_CONDITION);

  const first = rows[0];
  return {
    total: Number(first?.total ?? 0),
    distinctUsers: Number(first?.distinctUsers ?? 0),
    distinctTitles: Number(first?.distinctTitles ?? 0),
  };
}

const SORTS: ReviewSort[] = ["recent", "likes", "high", "low"];

type ReviewWithTitle = {
  id: string;
  titleId: string;
  userId: string;
  author: string;
  avatar: string;
  rating: number;
  text: string;
  tags: string[];
  spoiler: boolean;
  likes: number;
  createdAt: string;
  progress: "완독" | "정주행중" | "하차" | "정주행 예정";
  title: NonNullable<ReturnType<typeof getTitle>>;
};

export function normalizeReviewSort(sort?: string): ReviewSort {
  return SORTS.includes(sort as ReviewSort) ? (sort as ReviewSort) : "recent";
}

function sortReviews<T extends { id: string; createdAt: string; likes: number; rating: number }>(
  list: T[],
  sort: ReviewSort,
): T[] {
  const copy = [...list];
  // 동률이면 유일한 id로 고정한다. offset 페이지 경계에서 순서가 흔들리면
  // 같은 리뷰가 두 페이지에 나오거나 빠질 수 있다.
  const byIdDesc = (a: T, b: T) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const byRecent = (a: T, b: T) =>
    +new Date(b.createdAt) - +new Date(a.createdAt) || byIdDesc(a, b);
  switch (sort) {
    case "likes":
      return copy.sort((a, b) => b.likes - a.likes || byRecent(a, b));
    case "high":
      return copy.sort((a, b) => b.rating - a.rating || byRecent(a, b));
    case "low":
      return copy.sort((a, b) => a.rating - b.rating || byRecent(a, b));
    case "recent":
    default:
      return copy.sort(byRecent);
  }
}

function buildReviewFeedFromRows(feedRows: ReviewWithTitle[]) {
  const total = feedRows.length;
  const avg = total
    ? feedRows.reduce((sum, review) => sum + review.rating, 0) / total
    : 0;
  const spoilerCount = feedRows.filter((review) => review.spoiler).length;
  const spoilerPct = total ? Math.round((spoilerCount / total) * 100) : 0;
  const distinctTitles = new Set(feedRows.map((review) => review.title.id)).size;

  const byTitle = new Map<string, number>();
  for (const review of feedRows) {
    byTitle.set(review.titleId, (byTitle.get(review.titleId) ?? 0) + 1);
  }
  const topReviewed = Array.from(byTitle.entries())
    .map(([titleId, count]) => ({ title: getTitle(titleId), count }))
    .filter((entry): entry is {
      title: NonNullable<ReturnType<typeof getTitle>>;
      count: number;
    } => Boolean(entry.title))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return { total, avg, spoilerPct, distinctTitles, topReviewed };
}

export async function getReviewsData(opts: {
  sort?: string;
  spoiler?: string;
  rating?: string;
  userId?: string;
  viewerId?: string | null;
  includeHidden?: boolean;
  /** 페이지 크기 (1~100). 없거나 비정상 값이면 기본값 30. */
  limit?: number;
  /** 페이지 시작 offset (0 이상). */
  offset?: number;
}) {
  return withDatabaseCapability("community.reviews.read", async () => {
    const sort = normalizeReviewSort(opts.sort);
    const conditions: SQL[] = [NON_MARKET_REVIEW_CONDITION];
    const visibility = communityMemberVisibilityCondition(reviews.userId, opts.viewerId);
    if (visibility) conditions.push(visibility);
    if (opts.userId) conditions.push(eq(reviews.userId, opts.userId));
    if (opts.spoiler === "hide") conditions.push(eq(reviews.spoiler, false));
    if (opts.rating === "high") conditions.push(gte(reviews.rating, 40));
    else if (opts.rating === "low") conditions.push(lte(reviews.rating, 30));
    if (!opts.includeHidden) conditions.push(eq(reviews.hidden, false));

    const dbRows = await db
      .select({
        id: reviews.id,
        userId: reviews.userId,
        titleId: reviews.titleId,
        rating: reviews.rating,
        text: reviews.text,
        tags: reviews.tags,
        spoiler: reviews.spoiler,
        createdAt: reviews.createdAt,
        author: users.name,
        avatar: users.avatar,
      })
      .from(reviews)
      .innerJoin(users, eq(reviews.userId, users.id))
      .where(and(...conditions))
      .orderBy(desc(reviews.createdAt), desc(reviews.id));

    const reviewIds = dbRows.map((review) => review.id);
    const likeRows = reviewIds.length > 0
      ? await db
          .select({
            reviewId: reviewLikes.reviewId,
            count: sql<number>`count(*)`.as("count"),
          })
          .from(reviewLikes)
          .where(and(inArray(reviewLikes.reviewId, reviewIds), communityMemberVisibilityCondition(reviewLikes.userId, opts.viewerId)))
          .groupBy(reviewLikes.reviewId)
      : [];
    const likeCount = new Map(
      likeRows.map((row) => [row.reviewId, Number(row.count)]),
    );

    const feedRaw = dbRows
      .map((row) => {
        const title = getTitle(row.titleId);
        if (!title) return null;
        const item: ReviewWithTitle = {
          id: row.id,
          titleId: row.titleId,
          userId: row.userId,
          author: row.author ?? "익명",
          avatar: row.avatar ?? "#7c5cfc",
          rating: fromDb(row.rating),
          text: row.text,
          tags: row.tags ?? [],
          spoiler: Boolean(row.spoiler),
          likes: likeCount.get(row.id) ?? 0,
          createdAt: new Date(row.createdAt ?? Date.now()).toISOString(),
          progress: "정주행중",
          title,
        };
        return item;
      })
      .filter((review): review is ReviewWithTitle => review !== null);

    const feed = sortReviews(feedRaw, sort);
    const { total, avg, spoilerPct, distinctTitles, topReviewed } =
      buildReviewFeedFromRows(feedRaw);

    // 페이지네이션 — 정렬된 전체 피드에서 페이지 구간만 잘라 반환한다.
    // limit 미지정·비정상 값이면 기본값 30, 상한 100 — 전체 반환 금지.
    const safeOffset = Number.isFinite(opts.offset)
      ? Math.max(0, Math.floor(opts.offset as number))
      : 0;
    const pageSize = Number.isFinite(opts.limit) && (opts.limit as number) >= 1
      ? Math.min(100, Math.floor(opts.limit as number))
      : 30;
    const page = feed.slice(safeOffset, safeOffset + pageSize);
    const hasMore = safeOffset + page.length < feed.length;

    return {
      sort,
      feed: page,
      nextOffset: hasMore ? safeOffset + page.length : null,
      hasMore,
      topReviewed,
      stats: { total, avg, spoilerPct, distinctTitles },
      generatedAt: new Date().toISOString(),
      source: "database",
    };
  });
}
