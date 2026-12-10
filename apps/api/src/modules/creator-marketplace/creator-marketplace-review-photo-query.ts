import { BadRequestException } from "@nestjs/common";
import { and, asc, desc, eq, gt, lt, or, sql } from "drizzle-orm";

import { db, reviews, users } from "../../platform/database";
import { creatorMarketplaceReviewAttachments as attachments } from "../../platform/database/creator-marketplace-review-attachment.schema";
import { encodeMarketplacePhotoCursor, parseMarketplacePhotoCursor } from "./creator-marketplace-review-photo-cursor";
import type { MarketplaceReviewAttachmentScope } from "./creator-marketplace-review-attachment-policy";
import { creatorMarketplaceReviewCurationPrioritySql } from "./creator-marketplace-review-curation-query";

/** 첨부의 FK가 없어져도 보존하는 reviewKey가 짧은 UUID 커서의 정렬 경계를 유지한다. */
export async function loadMarketplacePhotoReviewRows(
  scope: MarketplaceReviewAttachmentScope,
  query: { readonly cursor?: string; readonly limit: number; readonly curated?: boolean },
  database: typeof db = db,
) {
  const cursor = parseMarketplacePhotoCursor(query.cursor, scope.titleId, query.curated === true);
  const priority = query.curated ? creatorMarketplaceReviewCurationPrioritySql(reviews.id) : sql<number>`1`;
  let anchorReviewId: string | undefined;
  if (cursor) {
    const [anchor] = await database.select({ reviewKey: attachments.reviewKey }).from(attachments)
      .where(and(eq(attachments.id, cursor.anchor), eq(attachments.titleId, scope.titleId))).limit(1);
    if (!anchor?.reviewKey) throw new BadRequestException({ code: "review_photo_cursor_invalid" });
    anchorReviewId = anchor.reviewKey;
  }
  // 기존 review timestamp는 nullable/without-time-zone이다. 밀리초 정렬식을 양쪽에 동일하게 사용한다.
  const chronology = sql`date_trunc('milliseconds', coalesce(${reviews.createdAt}, timestamp '1970-01-01 00:00:00'))`;
  const hasPhoto = sql`exists (
    select 1 from ${attachments}
    where ${attachments.reviewId} = ${reviews.id}
      and ${attachments.ownerId} = ${reviews.userId}
      and ${attachments.titleId} = ${scope.titleId}
      and ${attachments.state} = 'ready'
  )`;
  const publicWhere = and(eq(reviews.titleId, scope.titleId), eq(reviews.hidden, false), hasPhoto);
  const chronologyBoundary = cursor && anchorReviewId
    ? or(lt(chronology, sql`${cursor.createdAt}::timestamp without time zone`),
      and(eq(chronology, sql`${cursor.createdAt}::timestamp without time zone`), lt(reviews.id, anchorReviewId)))
    : undefined;
  const boundary = cursor && "priority" in cursor
    ? or(gt(priority, cursor.priority), and(eq(priority, cursor.priority), chronologyBoundary))
    : chronologyBoundary;
  const [rows, counts] = await Promise.all([
    database.select({
      id: reviews.id, rating: reviews.rating, text: reviews.text, tags: reviews.tags,
      createdAt: reviews.createdAt, userId: users.id, authorName: users.name,
      avatarImage: users.image, avatarColor: users.avatar,
      curationPriority: priority,
      createdAtKey: sql<string>`to_char(${chronology}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      anchorId: sql<string>`(
        select ${attachments.id} from ${attachments}
        where ${attachments.reviewId} = ${reviews.id}
          and ${attachments.ownerId} = ${reviews.userId}
          and ${attachments.titleId} = ${scope.titleId}
          and ${attachments.state} = 'ready'
        order by ${attachments.position}, ${attachments.id} limit 1
      )`,
    }).from(reviews).innerJoin(users, eq(reviews.userId, users.id))
      .where(and(publicWhere, boundary))
      .orderBy(...(query.curated ? [asc(priority)] : []), desc(chronology), desc(reviews.id)).limit(query.limit + 1),
    database.select({ count: sql<number>`count(*)` }).from(reviews)
      .innerJoin(users, eq(reviews.userId, users.id)).where(publicWhere),
  ]);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    rows: page,
    totalCount: Number(counts[0]?.count ?? 0),
    nextCursor: rows.length > query.limit && last
      ? encodeMarketplacePhotoCursor(scope.titleId, last.anchorId, last.createdAtKey, query.curated ? Number(last.curationPriority) : undefined) : null,
  };
}
