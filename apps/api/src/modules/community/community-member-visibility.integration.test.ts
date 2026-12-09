import "reflect-metadata";

import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import type { FanCafePost, FanCafePostList, FanCafeReply, ReviewReply, Title } from "@toonstudio/contracts/types";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { validateRuntimeDatabaseRole } from "../../../../../scripts/validate-production-database-url.mjs";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI && !databaseUrl) throw new Error("Community visibility requires the disposable PostgreSQL suite.");

describe.skipIf(!databaseUrl)("community member visibility: actual PostgreSQL and verified HTTP actors", () => {
  let owner: Pool;
  let runtimePool: Pool;
  let app: INestApplication;
  let baseUrl: string;
  let runtimeRole: string;
  let session: typeof import("../../server/session");
  let cookieName: string;
  let messaging: import("../messaging/messaging.repository").PostgresMessagingRepository;
  let community: typeof import("../../server/community");
  let reviews: typeof import("../../server/reviews");
  let core: typeof import("../../../../../packages/core/src/catalog/catalog-store");
  const userIds: string[] = [];
  const reverseActivity = vi.fn().mockResolvedValue({});

  async function request<T = Record<string, unknown>>(
    path: string,
    actor: string | null,
    options: { method?: string; body?: unknown; headers?: Record<string, string>; cookie?: boolean } = {},
  ) {
    const token = actor ? session.signSession(actor, 1) : null;
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json", Origin: "http://localhost:5173",
        [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE,
        ...(token ? options.cookie
          ? { Cookie: `${cookieName}=${session.encryptSessionCookieToken(token)}` }
          : { "x-user-id": token } : {}),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    return { status: response.status, headers: response.headers, body: await response.json() as T };
  }

  async function fixture() {
    const [viewer, blocked, blocking, other] = Array.from({ length: 4 }, () => randomUUID());
    for (const id of [viewer, blocked, blocking, other]) {
      await owner.query('INSERT INTO public."user" (id,name,status,"sessionVersion") VALUES ($1,$2,\'active\',1)', [id, `회원 ${id}`]);
      userIds.push(id);
    }
    const marker = `visibility_fixture_${randomUUID()}`;
    const ids = Array.from({ length: 6 }, () => randomUUID());
    const [outboundPost, inboundPost, first, second, third, hidden] = ids;
    for (let index = 0; index < ids.length; index += 1) {
      await owner.query(`INSERT INTO public.fan_post (id,scope,"targetId","targetLabel","userId",kind,title,text,hidden,"createdAt")
        VALUES ($1,'title',$2,$2,$3,'talk',$2,$2,$4,$5)`,
      [ids[index], marker, [blocked, blocking, other, viewer, other, other][index], index === 5, new Date(Date.UTC(2030, 0, 1, 0, 0, 6 - index))]);
    }
    await messaging.blockUser(viewer, blocked);
    await messaging.blockUser(blocking, viewer);
    const replies = { blocked: randomUUID(), blocking: randomUUID(), child: randomUUID(), own: randomUUID(), other: randomUUID() };
    for (const [id, author, parent] of [
      [replies.blocked, blocked, null], [replies.blocking, blocking, null],
      [replies.child, other, replies.blocked], [replies.own, viewer, null], [replies.other, other, null],
    ]) await owner.query('INSERT INTO public.fan_post_reply (id,"postId","parentId","userId",text,"createdAt") VALUES ($1,$2,$3,$4,$5,now())', [id, first, parent, author, `댓글 ${id}`]);
    for (const author of [blocked, blocking]) await owner.query('INSERT INTO public.fan_post_reply (id,"postId","userId",text,"createdAt") VALUES ($1,$2,$3,\'차단 댓글\',now())', [randomUUID(), second, author]);
    await owner.query('INSERT INTO public.fan_post_reply (id,"postId","userId",text,"createdAt") VALUES ($1,$2,$3,\'보이는 댓글\',now())', [randomUUID(), third, other]);
    for (const author of [viewer, blocked, blocking, other]) await owner.query('INSERT INTO public.fan_post_like ("postId","userId") VALUES ($1,$2)', [first, author]);

    const title: Title = {
      id: marker, slug: marker, type: "webtoon", title: marker, author: "작가", genres: [], tags: [], synopsis: "테스트 작품",
      cover: ["#000000", "#ffffff"], status: "ongoing", ageRating: "all", releaseYear: 2030, availability: [],
      stats: { views: 0, likes: 0, bookmarks: 0, ratingAvg: 0, ratingCount: 0, ratingDist: [0, 0, 0, 0, 0], rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0 },
    };
    core.replaceCatalogData([title]);
    const reviewIds = { viewer: randomUUID(), blocked: randomUUID(), blocking: randomUUID(), other: randomUUID() };
    for (const [id, author] of [[reviewIds.viewer, viewer], [reviewIds.blocked, blocked], [reviewIds.blocking, blocking], [reviewIds.other, other]]) {
      await owner.query('INSERT INTO public.review (id,"userId","titleId",rating,text,"createdAt") VALUES ($1,$2,$3,40,$4,now())', [id, author, marker, `리뷰 ${id}`]);
    }
    const reviewReplies = { blocked: randomUUID(), blocking: randomUUID(), child: randomUUID(), own: randomUUID() };
    for (const [id, author, parent] of [[reviewReplies.blocked, blocked, null], [reviewReplies.blocking, blocking, null], [reviewReplies.child, other, reviewReplies.blocked], [reviewReplies.own, viewer, null]]) {
      await owner.query('INSERT INTO public.review_reply (id,"reviewId","parentId","userId",text,"createdAt") VALUES ($1,$2,$3,$4,$5,now())', [id, reviewIds.other, parent, author, `리뷰 댓글 ${id}`]);
    }
    for (const author of [viewer, blocked, blocking, other]) await owner.query('INSERT INTO public.review_like ("reviewId","userId") VALUES ($1,$2)', [reviewIds.other, author]);
    return { viewer, blocked, blocking, other, marker, outboundPost, inboundPost, first, second, third, hidden, replies, reviewIds, reviewReplies };
  }

  beforeAll(async () => {
    validatePostgresIntegrationUrl(databaseUrl);
    runtimeRole = validateRuntimeDatabaseRole(process.env.TEST_RUNTIME_DATABASE_ROLE ?? process.env.STUDIO_LIVE_POSTGRES_RUNTIME_ROLE);
    owner = new Pool({ connectionString: databaseUrl, max: 2 });
    const runtimeUrl = new URL(databaseUrl!);
    runtimeUrl.searchParams.set("options", `-c role=${runtimeRole}`);
    vi.stubEnv("DATABASE_URL", runtimeUrl.toString());
    vi.stubEnv("AUTH_SESSION_SECRET", randomBytes(48).toString("base64url"));
    vi.stubEnv("KMAS_MERGE_ON_ACCESS", "0");
    const [database, communityModule, reviewModule, coreModule, sessionModule, cookieModule, auth, csrf, communityController, communityService, messagingController, messagingService, messagingRepository, catalogController, catalogService, meController, meService, collectionRepository] = await Promise.all([
      import("../../platform/database"), import("../../server/community"), import("../../server/reviews"),
      import("../../../../../packages/core/src/catalog/catalog-store"), import("../../server/session"), import("../../session-cookie"),
      import("../../session-middleware"), import("../../csrf-middleware"), import("./community.controller"), import("./community.service"),
      import("../messaging/messaging.controller"), import("../messaging/messaging.service"), import("../messaging/messaging.repository"),
      import("../catalog/catalog.controller"), import("../catalog/catalog.service"), import("../me/me.controller"), import("../me/me.service"), import("../me/me-collection.repository"),
    ]);
    runtimePool = database.dbPool;
    expect((await runtimePool.query<{ current_user: string }>("SELECT current_user")).rows[0]?.current_user).toBe(runtimeRole);
    community = communityModule; reviews = reviewModule; core = coreModule; session = sessionModule;
    cookieName = cookieModule.resolveSessionCookieName();
    messaging = new messagingRepository.PostgresMessagingRepository(runtimePool);
    const catalog = new catalogService.CatalogService();
    @Module({
      controllers: [communityController.CommunityController, messagingController.MessagingController, catalogController.CatalogController, meController.MeController],
      providers: [
        { provide: communityService.CommunityService, useValue: new communityService.CommunityService(undefined, { reverseActivityBySource: reverseActivity } as never) },
        { provide: messagingService.MessagingService, useValue: new messagingService.MessagingService(messaging) },
        { provide: catalogService.CatalogService, useValue: { getTitleDetail: catalog.getTitleDetail.bind(catalog), getTitleReviews: catalog.getTitleReviews.bind(catalog) } },
        { provide: meService.MeService, useValue: new meService.MeService(new collectionRepository.DrizzleMeCollectionRepository()) },
      ],
    })
    class CommunityVisibilityModule {}
    app = await NestFactory.create(CommunityVisibilityModule, { logger: false });
    app.setGlobalPrefix("api"); app.use(auth.sessionAuth); app.use(csrf.createCsrfProtectionMiddleware({ NODE_ENV: "test" }));
    await app.listen(0, "127.0.0.1");
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api`;
  }, 30_000);

  afterAll(async () => {
    await app?.close(); await runtimePool?.end();
    if (owner) {
      if (userIds.length) await owner.query('DELETE FROM public."user" WHERE id = ANY($1::text[])', [userIds]);
      await owner.end();
    }
    core?.resetCatalogToEmpty(); vi.unstubAllEnvs();
  });

  it("filters both directions before recent/popular cursor pagination and search, while keeping mine separate", async () => {
    const f = await fixture();
    for (const sort of ["recent", "popular"]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 3; page += 1) {
        const query = new URLSearchParams({ q: f.marker, sort, limit: "1", viewerId: f.other, ...(cursor ? { cursor } : {}) });
        const response = await request<FanCafePostList>(`/community/posts?${query}`, f.viewer);
        expect(response.status).toBe(200); expect(response.body.items).toHaveLength(1);
        seen.push(response.body.items[0]!.id); cursor = response.body.nextCursor ?? null;
        expect(response.body.hasMore).toBe(page < 2);
      }
      expect(seen).toEqual(sort === "recent" ? [f.first, f.second, f.third] : [f.first, f.third, f.second]);
      expect(cursor).toBeNull();
    }
    const mine = await request<FanCafePostList>(`/community/posts?q=${f.marker}&mine=true&viewerId=${f.other}`, f.viewer);
    expect(mine.body.items.map((post) => post.id)).toEqual([f.second]);
    expect((await request(`/community/posts?mine=true&viewerId=${f.viewer}`, null)).status).toBe(401);
  });

  it("uses the same visible replies for counters, boards, detail and reply trees without losing visible children", async () => {
    const f = await fixture();
    const feed = await request<FanCafePostList>(`/community/posts?q=${f.marker}`, f.viewer);
    expect(feed.body.items.map((post) => post.replyCount)).toEqual([3, 0, 1]);
    const detail = await request<FanCafePost>(`/community/posts/${f.first}`, f.viewer);
    expect(detail.body.replyCount).toBe(3); expect(detail.body.likeCount).toBe(2); expect(detail.body.viewerLiked).toBe(true);
    const replies = await request<FanCafeReply[]>(`/community/posts/${f.first}/replies`, f.viewer);
    expect(replies.body.map((reply) => reply.id).sort()).toEqual([f.replies.child, f.replies.own, f.replies.other].sort());
    expect(JSON.stringify(replies.body)).not.toContain(`댓글 ${f.replies.blocked}`);
    const boards = await request<{ items: { targetId: string; postCount: number; replyCount: number }[] }>(`/community/boards?q=${f.marker}`, f.viewer);
    expect(boards.body.items).toEqual([expect.objectContaining({ targetId: f.marker, postCount: 3, replyCount: 4 })]);
    for (const id of [f.outboundPost, f.inboundPost, f.hidden]) {
      expect((await request(`/community/posts/${id}`, f.viewer)).status).toBe(404);
      expect((await request(`/community/posts/${id}/replies`, f.viewer)).status).toBe(404);
    }
  });

  it("filters review/profile queries, title detail and title reviews using the verified viewer", async () => {
    const f = await fixture();
    const response = await request<{ feed: { id: string; likes: number }[]; stats: { total: number }; hasMore: boolean; nextOffset: number | null }>(`/reviews?limit=1&viewerId=${f.other}`, f.viewer);
    expect(response.status).toBe(200); expect(response.body.feed).toHaveLength(1); expect(response.body.stats.total).toBe(2); expect(response.body.hasMore).toBe(true);
    const next = await request<{ feed: { id: string }[]; hasMore: boolean }>(`/reviews?limit=1&offset=${response.body.nextOffset}`, f.viewer);
    expect(next.body.feed).toHaveLength(1); expect(next.body.hasMore).toBe(false);
    expect(new Set([...response.body.feed, ...next.body.feed].map((review) => review.id))).toEqual(new Set([f.reviewIds.viewer, f.reviewIds.other]));
    const profile = await request<{ feed: unknown[] }>(`/reviews?userId=${f.blocked}&viewerId=${f.other}`, f.viewer);
    expect(profile.body.feed).toEqual([]);
    const title = await request<{ reviews: { id: string; likes: number }[]; reviewCount: number }>(`/titles/${f.marker}?viewerId=${f.other}`, f.viewer);
    expect(title.status).toBe(200); expect(title.body.reviewCount).toBe(2);
    expect(title.body.reviews.find((review) => review.id === f.reviewIds.other)?.likes).toBe(2);
    const titleReviews = await request<{ id: string }[]>(`/titles/${f.marker}/reviews`, f.viewer);
    expect(new Set(titleReviews.body.map((review) => review.id))).toEqual(new Set([f.reviewIds.viewer, f.reviewIds.other]));
    const comments = await request<ReviewReply[]>(`/reviews/${f.reviewIds.other}/replies`, f.viewer);
    expect(new Set(comments.body.map((reply) => reply.id))).toEqual(new Set([f.reviewReplies.child, f.reviewReplies.own]));
    expect((await request(`/reviews/${f.reviewIds.blocked}/replies`, f.viewer)).status).toBe(404);
    const globalBefore = await reviews.getReviewGlobalStats();
    await messaging.unblockUser(f.viewer, f.blocked);
    expect(await reviews.getReviewGlobalStats()).toEqual(globalBefore);
  });

  it("refuses direct reactions to blocked posts and parents while preserving reports and own deletion/recovery", async () => {
    const f = await fixture();
    for (const id of [f.outboundPost, f.inboundPost]) {
      expect((await request(`/community/posts/${id}/like`, f.viewer, { method: "POST" })).status).toBe(404);
      expect((await request(`/community/posts/${id}/replies`, f.viewer, { method: "POST", body: { text: "직접 댓글 시도" } })).status).toBe(404);
    }
    expect((await request(`/community/posts/${f.first}/replies`, f.viewer, { method: "POST", body: { text: "차단 부모 답글", parentId: f.replies.blocked } })).status).toBe(404);
    expect((await request(`/reviews/${f.reviewIds.blocked}/replies`, f.viewer, { method: "POST", body: { text: "차단 리뷰 답글" } })).status).toBe(404);
    expect((await request(`/reviews/${f.reviewIds.other}/replies`, f.viewer, { method: "POST", body: { text: "차단 리뷰 부모 답글", parentId: f.reviewReplies.blocked } })).status).toBe(404);
    expect((await request("/me/review-like", f.viewer, { method: "POST", body: { reviewId: f.reviewIds.blocked } })).status).toBe(404);
    expect((await request(`/community/posts/${f.outboundPost}/reports`, f.viewer, { method: "POST", body: { reason: "차단한 회원의 부적절한 게시글을 신고합니다." } })).status).toBe(201);
    const beforeDelete = await owner.query<{ id: string }>('SELECT id FROM public.fan_post_reply WHERE "postId"=$1', [f.second]);
    reverseActivity.mockClear();
    expect((await request(`/community/posts/${f.second}`, f.viewer, { method: "DELETE" })).status).toBe(200);
    for (const reply of beforeDelete.rows) expect(reverseActivity).toHaveBeenCalledWith(expect.objectContaining({ sourceRef: reply.id, actorUserId: f.viewer }));
    expect((await owner.query('SELECT id FROM public.fan_post WHERE id=$1', [f.second])).rows).toHaveLength(0);
  });

  it("keeps anonymous reads public, rejects raw actor spoofing and marks personalized responses private/no-store", async () => {
    const f = await fixture();
    const path = `/community/posts?q=${f.marker}&viewerId=${f.viewer}`;
    const anonymous = await request<FanCafePostList>(path, null);
    const forged = await request<FanCafePostList>(path, null, { headers: { "x-user-id": f.viewer } });
    expect(anonymous.body.items).toHaveLength(5); expect(forged.body.items).toHaveLength(5);
    for (const cookie of [false, true]) {
      const personal = await request<FanCafePostList>(path, f.viewer, { cookie });
      expect(personal.body.items).toHaveLength(3);
      expect(personal.headers.get("cache-control")).toContain("private, no-store");
      expect(personal.headers.get("vary")?.toLowerCase()).toContain("cookie");
      expect(personal.headers.get("vary")?.toLowerCase()).toContain("x-user-id");
    }
    const publicDetail = await community.getFanPost(f.outboundPost, null);
    expect(publicDetail?.id).toBe(f.outboundPost);
  });

  it("reuses idempotent account block/unblock mutations and reads fresh visibility after retries", async () => {
    const f = await fixture();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect((await request(`/messages/blocks/${f.blocked}`, f.viewer, { method: "POST" })).body).toEqual({ blocked: true, userId: f.blocked });
    }
    expect((await owner.query('SELECT "blockedUserId" FROM public.member_message_block WHERE "blockerId"=$1 AND "blockedUserId"=$2', [f.viewer, f.blocked])).rows).toHaveLength(1);
    for (let attempt = 0; attempt < 2; attempt += 1) expect((await request(`/messages/blocks/${f.blocked}`, f.viewer, { method: "DELETE" })).status).toBe(200);
    expect((await request(`/community/posts/${f.outboundPost}`, f.viewer)).status).toBe(200);
    // Removing our own outgoing block does not cancel the other account's incoming block.
    await request(`/messages/blocks/${f.blocking}`, f.viewer, { method: "DELETE" });
    expect((await request(`/community/posts/${f.inboundPost}`, f.viewer)).status).toBe(404);
  });

  it("fails closed on a real block-store permission failure and recovers without caching an unfiltered result", async () => {
    const f = await fixture();
    await owner.query(`REVOKE SELECT ON public.member_message_block FROM "${runtimeRole}"`);
    try {
      const unavailable = await request(`/community/posts?q=${f.marker}`, f.viewer);
      expect(unavailable.status).toBe(503); expect(unavailable.body.code).toBe("DATABASE_UNAVAILABLE");
      expect(unavailable.body).not.toHaveProperty("items");
    } finally {
      await owner.query(`GRANT SELECT ON public.member_message_block TO "${runtimeRole}"`);
    }
    const retried = await request<FanCafePostList>(`/community/posts?q=${f.marker}`, f.viewer);
    expect(retried.status).toBe(200); expect(retried.body.items).toHaveLength(3);
  });
});
