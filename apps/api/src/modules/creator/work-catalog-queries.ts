import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";

import {
  creatorChallenges,
  creatorFollows,
  creatorSeries,
  creatorWorkBookmarks,
  creatorWorkComments,
  creatorWorkLikes,
  creatorWorkPublications,
  creatorWorkReleases,
  creatorWorks,
  db,
  users,
} from "../../platform/database";
import { jsonStringLikePattern } from "../community/sql-like";
import { excludeTestUserId } from "./shared";
import { parseCreatorSort } from "./works-contract";
import { resolveCreatorWorkListLimit, type CreatorWorkListOptions } from "./works-list-query";

/** 작품 목록 행과 뷰어의 반응을 읽는다. 호출자가 기능·스키마 준비 여부를 확인한다. */
export async function queryWorkCatalog(opts: CreatorWorkListOptions, ready: boolean) {
  const sort = parseCreatorSort(opts.sort);
  let where: SQL | undefined;
  const addWhere = (c: SQL | undefined) => {
    if (!c) return;
    where = where ? and(where, c) : c;
  };
  // 소유자가 본인 목록을 조회하면(viewerId === userId) 초안·비공개까지 포함(내 게시물 관리용).
  // 그 외에는 공개(published) + 비노출 제외(관리자 includeHidden 제외).
  const ownerView = !!opts.userId && !!opts.viewerId && opts.viewerId === opts.userId;
  // 휴지통에 들어간 작품은 어떤 목록에도 나타나지 않는다. 복원은 휴지통에서만.
  addWhere(isNull(creatorWorks.deletedAt));
  if (!ownerView) {
    addWhere(eq(creatorWorks.status, "published"));
    if (!opts.includeHidden) {
      addWhere(eq(creatorWorks.hidden, false));
      addWhere(excludeTestUserId(users.id));
    }
  }
  if (opts.titleId) addWhere(eq(creatorWorks.titleId, opts.titleId));
  if (opts.userId) addWhere(eq(creatorWorks.userId, opts.userId));
  if (ready && opts.seriesId) addWhere(eq(creatorWorks.seriesId, opts.seriesId));
  if (ready && opts.challengeId) addWhere(eq(creatorWorks.challengeId, opts.challengeId));
  if (ready && opts.followedBy) {
    addWhere(
      sql`${creatorWorks.userId} IN (
        SELECT ${creatorFollows.creatorId} FROM ${creatorFollows}
        WHERE ${creatorFollows.followerId} = ${opts.followedBy}
      )`
    );
  }

  const activePublicationCommunityExpression = sql`(
    SELECT ${creatorWorkReleases.manifest} -> 'community'
    FROM ${creatorWorkPublications}
    INNER JOIN ${creatorWorkReleases}
      ON ${creatorWorkReleases.id} = ${creatorWorkPublications.releaseId}
    WHERE ${creatorWorkPublications.workId} = ${creatorWorks.id}
      AND ${creatorWorkPublications.state} = 'published'
    LIMIT 1
  )`;
  const legacyReleaseCommunityExpression = sql`(
    SELECT ${creatorWorkReleases.manifest} -> 'community'
    FROM ${creatorWorkReleases}
    WHERE ${creatorWorkReleases.workId} = ${creatorWorks.id}
      AND ${creatorWorkReleases.state} = 'published'
      AND NOT EXISTS (
        SELECT 1 FROM ${creatorWorkPublications}
        WHERE ${creatorWorkPublications.workId} = ${creatorWorks.id}
      )
    ORDER BY ${creatorWorkReleases.releaseNo} DESC
    LIMIT 1
  )`;
  const communityExpression = ownerView
    ? sql`${creatorWorks.doc} -> 'community'`
    : sql`coalesce(
        ${activePublicationCommunityExpression},
        ${legacyReleaseCommunityExpression},
        ${creatorWorks.doc} -> 'community'
      )`;
  const kindExpression = sql<string>`coalesce(
    (${communityExpression}) ->> 'kind',
    CASE WHEN ${creatorWorks.format} = 'upload' THEN 'illustration' ELSE 'webtoon_episode' END
  )`;
  const provenanceExpression = sql<string>`coalesce(
    (${communityExpression}) ->> 'provenance',
    'human'
  )`;
  if (opts.contentType && opts.contentType !== "all") {
    const kinds =
      opts.contentType === "illustration"
        ? ["illustration", "illustration_set", "art_project"]
        : opts.contentType === "webtoon"
          ? ["webtoon_episode", "one_shot", "page_comic", "short_comic"]
          : ["process", "wip"];
    addWhere(inArray(kindExpression, kinds));
  }
  if (opts.portfolio) {
    addWhere(sql`(${communityExpression}) @> '{"portfolio":true}'::jsonb`);
  }
  if (opts.provenance) addWhere(eq(provenanceExpression, opts.provenance));
  if (opts.bookmarkedBy) {
    addWhere(sql`EXISTS (
      SELECT 1 FROM ${creatorWorkBookmarks}
      WHERE ${creatorWorkBookmarks.workId} = ${creatorWorks.id}
        AND ${creatorWorkBookmarks.userId} = ${opts.bookmarkedBy}
    )`);
  }
  const tag = String(opts.tag ?? "").trim().replace(/^#/, "").toLowerCase();
  if (tag) {
    addWhere(sql`lower(${creatorWorks.tags}::text) LIKE ${jsonStringLikePattern(tag)} ESCAPE '\\'`);
  }

  const likeCountExpr = sql<number>`(
    SELECT count(*) FROM ${creatorWorkLikes}
    WHERE ${creatorWorkLikes.workId} = ${creatorWorks.id}
      AND ${excludeTestUserId(creatorWorkLikes.userId)}
  )`;
  const commentCountExpr = sql<number>`(
    SELECT count(*) FROM ${creatorWorkComments}
    WHERE ${creatorWorkComments.workId} = ${creatorWorks.id}
      AND ${creatorWorkComments.hidden} = false
      AND ${excludeTestUserId(creatorWorkComments.userId)}
  )`;

  const bookmarkCountExpr = sql<number>`(
    SELECT count(*) FROM ${creatorWorkBookmarks}
    WHERE ${creatorWorkBookmarks.workId} = ${creatorWorks.id}
  )`;

  let q = db
    .select({
      id: creatorWorks.id,
      title: creatorWorks.title,
      description: creatorWorks.description,
      cover: creatorWorks.cover,
      tags: creatorWorks.tags,
      format: creatorWorks.format,
      pagesCount: sql<number>`coalesce(jsonb_array_length(${creatorWorks.pages}), 0)`,
      // 목록은 출처 종류와 커뮤니티 메타만 쓴다. 전체 문서를 행마다 끌어오지 않는다.
      docMeta: sql<unknown>`jsonb_build_object('publicationSource', ${creatorWorks.doc} -> 'publicationSource', 'community', ${creatorWorks.doc} -> 'community')`,
      titleId: creatorWorks.titleId,
      status: creatorWorks.status,
      views: creatorWorks.views,
      createdAt: creatorWorks.createdAt,
      userId: users.id,
      author: users.name,
      avatar: users.avatar,
      likes: likeCountExpr.as("likes"),
      comments: commentCountExpr.as("comments"),
      bookmarks: bookmarkCountExpr.as("bookmarks"),
      // 스키마 미준비(ready=false) 시 컬럼 참조 대신 NULL 리터럴 — 구버전 DB에서도 쿼리가 죽지 않는다.
      seriesId: ready ? creatorWorks.seriesId : sql<string | null>`NULL`,
      episodeNo: ready ? creatorWorks.episodeNo : sql<number | null>`NULL`,
      challengeId: ready ? creatorWorks.challengeId : sql<string | null>`NULL`,
      seriesTitle: ready ? creatorSeries.title : sql<string | null>`NULL`,
      challengeTitle: ready ? creatorChallenges.title : sql<string | null>`NULL`,
      remixFromId: ready ? creatorWorks.remixFromId : sql<string | null>`NULL`,
    })
    .from(creatorWorks)
    .innerJoin(users, eq(creatorWorks.userId, users.id))
    .$dynamic();
  if (ready) {
    q = q
      .leftJoin(creatorSeries, eq(creatorWorks.seriesId, creatorSeries.id))
      .leftJoin(creatorChallenges, eq(creatorWorks.challengeId, creatorChallenges.id));
  }
  if (where) q = q.where(where);

  const orderBy =
    ready && opts.seriesId
      ? // 시리즈 회차 목록은 회차 번호 순(미지정 회차는 뒤로)
        [sql`${creatorWorks.episodeNo} ASC NULLS LAST`, asc(creatorWorks.createdAt), asc(creatorWorks.id)]
      : sort === "likes"
        ? [desc(likeCountExpr), desc(creatorWorks.createdAt), desc(creatorWorks.id)]
        : sort === "views"
          ? [desc(creatorWorks.views), desc(creatorWorks.createdAt), desc(creatorWorks.id)]
          : [desc(creatorWorks.createdAt), desc(creatorWorks.id)];
  const rows = await q.orderBy(...orderBy).limit(resolveCreatorWorkListLimit(opts));

  // 뷰어가 좋아요한 작품 집합
  const ids = rows.map((r) => r.id);
  const likedSet = new Set<string>();
  const bookmarkedSet = new Set<string>();
  if (opts.viewerId && ids.length) {
    const [likedRows, bookmarkedRows] = await Promise.all([
      db
        .select({ workId: creatorWorkLikes.workId })
        .from(creatorWorkLikes)
        .where(
          and(
            eq(creatorWorkLikes.userId, opts.viewerId),
            inArray(creatorWorkLikes.workId, ids),
          ),
        ),
      db
        .select({ workId: creatorWorkBookmarks.workId })
        .from(creatorWorkBookmarks)
        .where(
          and(
            eq(creatorWorkBookmarks.userId, opts.viewerId),
            inArray(creatorWorkBookmarks.workId, ids),
          ),
        ),
    ]);
    for (const r of likedRows) likedSet.add(r.workId);
    for (const r of bookmarkedRows) bookmarkedSet.add(r.workId);
  }

  return { rows, likedSet, bookmarkedSet };
}
