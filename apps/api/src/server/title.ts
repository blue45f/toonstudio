import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { fromDb } from "@toonstudio/contracts/api-helpers";
import { similarTitles } from "@toonstudio/contracts/recommend";
import {
  TITLES,
  adaptationsOf,
  getTitle,
  originalOf,
} from "../../../../packages/core/src/catalog/catalog-store";
import { canonicalCatalogSlug } from "../../../../packages/core/src/public-share-path";
import { isDatabaseAvailabilityError } from "../platform/http/database-availability";
import { db, reviewLikes, reviews, users } from "../platform/database";
import { loadTitleEpisodeEntries, withTitleEpisodes } from "../modules/catalog/title-episodes";
import { communityMemberVisibilityCondition } from "../modules/community/community-member-visibility";

import type { SeedReview, Title } from "@toonstudio/contracts/types";

type TitleReviewLoad =
  | { readonly status: "available"; readonly items: SeedReview[] }
  | { readonly status: "unavailable"; readonly items: [] };

async function getTitleDbReviews(titleId: string, viewerId?: string | null): Promise<TitleReviewLoad> {
  try {
    const rows = await db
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
      .where(and(eq(reviews.titleId, titleId), eq(reviews.hidden, false), communityMemberVisibilityCondition(reviews.userId, viewerId)))
      .orderBy(desc(reviews.createdAt));

    const ids = rows.map((row) => row.id);
    const counts = ids.length
      ? await db
          .select({
            reviewId: reviewLikes.reviewId,
            count: sql<number>`count(*)`.as("count"),
          })
          .from(reviewLikes)
          .where(and(inArray(reviewLikes.reviewId, ids), communityMemberVisibilityCondition(reviewLikes.userId, viewerId)))
          .groupBy(reviewLikes.reviewId)
      : [];
    const likeCounts = new Map(
      counts.map((row) => [row.reviewId, Number(row.count)]),
    );

    return {
      status: "available",
      items: rows.map((row) => ({
        id: row.id,
        titleId: row.titleId,
        userId: row.userId,
        author: row.author ?? "익명",
        avatar: row.avatar ?? "#7c5cfc",
        rating: fromDb(row.rating),
        text: row.text,
        tags: row.tags ?? [],
        spoiler: Boolean(row.spoiler),
        likes: likeCounts.get(row.id) ?? 0,
        createdAt: new Date(row.createdAt ?? Date.now()).toISOString(),
        progress: "정주행중",
      })),
    };
  } catch (error) {
    if (!isDatabaseAvailabilityError(error)) throw error;
    // Keep the static title detail available, but never claim that the review list is empty.
    return { status: "unavailable", items: [] };
  }
}

export function findTitle(identifier: string): Title | null {
  return getTitle(identifier) ?? null;
}

export function getTitleStaticParams() {
  return TITLES.map((title) => ({ slug: title.slug }));
}

export function getTitleSitemapEntries(baseUrl: string) {
  return TITLES.filter((title) => canonicalCatalogSlug(title.slug) === title.slug).map((title) => ({
    url: `${baseUrl}/title/${title.slug}`,
    changeFrequency: "weekly" as const,
    priority: 0.5,
  }));
}

export async function getTitleDetail(identifier: string, viewerId?: string | null) {
  const title = findTitle(identifier);
  if (!title) return null;

  const reviewLoad = await getTitleDbReviews(title.id, viewerId);
  const allReviews = [...reviewLoad.items].sort(
    (left, right) => +new Date(right.createdAt) - +new Date(left.createdAt),
  );
  const similar = similarTitles(TITLES, title, 8);
  const original = originalOf(title) ?? title;
  const adaptations = adaptationsOf(original);
  const reviewCount = allReviews.length;
  const reviewAvg = reviewCount > 0
    ? allReviews.reduce((sum, review) => sum + review.rating, 0) / reviewCount
    : 0;

  const detail = {
    title,
    reviews: allReviews,
    reviewsStatus: reviewLoad.status,
    similar,
    original,
    adaptations,
    hasFamily: adaptations.length > 0,
    reviewAvg,
    reviewCount,
    generatedAt: new Date().toISOString(),
    source: "server-catalog",
  };
  // 회차 메타데이터 스냅샷이 있는 작품만 응답 루트에 episodes 를 싣는다(웹 회차 경계가 읽는 위치).
  return withTitleEpisodes(detail, loadTitleEpisodeEntries());
}
