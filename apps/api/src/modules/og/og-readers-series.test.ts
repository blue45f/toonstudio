import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderOgPage } from "./og-page";
import { PUBLIC_SHARE_OG_READERS } from "./og-readers";

const boundary = vi.hoisted(() => ({
  readRawSeries: vi.fn(),
  readPolicyRows: vi.fn(),
}));

// 시리즈의 공개 회차 필터와 표지 재계산은 실제 publication.getSeries를 통과한다.
vi.mock("../creator/series", () => ({
  getSeries: boundary.readRawSeries,
  listSeries: vi.fn(),
  touchSeries: vi.fn(),
}));
vi.mock("../../platform/database", () => ({
  creatorWorks: {
    id: "id", userId: "userId", status: "status", hidden: "hidden",
    doc: "doc", revision: "revision", seriesId: "seriesId",
  },
  creatorWorkPublications: { id: "publicationId", workId: "workId", state: "state", visibility: "visibility" },
  db: {
    select: () => ({
      from: () => {
        const where = () => ({
          // 예약 게시 순회는 빈 후보이며 원본 정책 조회만 fixture를 반환한다.
          orderBy: () => ({ limit: async () => [] }),
          then: (resolve: (rows: unknown[]) => unknown) => boundary.readPolicyRows().then(resolve),
        });
        // 공개 정책 조회는 회차별 공개 기록을 왼쪽 조인으로 함께 읽는다.
        return { where, leftJoin: () => ({ where }) };
      },
    }),
  },
}));
vi.mock("../creator/community-schema", () => ({ requireCreatorCommunitySchema: async () => undefined }));
vi.mock("../creator/community-publishing", () => ({
  promoteDueCreatorCommunityPublications: async () => [],
  listHiatusSeriesIds: async () => new Set(),
}));
vi.mock("../creator/challenges", () => ({ getChallenge: vi.fn(), listChallenges: vi.fn() }));
vi.mock("../../server/creator/works", () => ({
  getWork: vi.fn(), listWorks: vi.fn(), createWork: vi.fn(), updateWork: vi.fn(),
  bumpViews: vi.fn(), deleteWork: vi.fn(),
}));
vi.mock("../creator/work-social", () => ({ addComment: vi.fn(), listComments: vi.fn(), toggleLike: vi.fn() }));
vi.mock("../../server/creator/publication-api", () => ({ getWork: vi.fn() }));
vi.mock("../../server/creator/follows", () => ({ getCreatorPublicProfile: vi.fn() }));
vi.mock("../../server/community", () => ({ getFanPost: vi.fn() }));
vi.mock("../community/community-governance", () => ({ getGovernedCafeBySlug: vi.fn() }));
vi.mock("../collaboration/collaboration.service", () => ({ CollaborationService: class {} }));
vi.mock("../promotion/promotion.service", () => ({ PromotionService: class {} }));

const SERIES_ID = "123e4567-e89b-42d3-a456-426614174001";
const QUERIES = [
  { creatorSeriesId: SERIES_ID },
  { publicPath: `/create/series/${SERIES_ID}` },
];

function series(includePublicEpisode: boolean) {
  const episodeList = [{
    id: "unlisted-episode", status: "published", cover: "/covers/unlisted-episode.png",
    views: 0, likes: 0, createdAt: "2026-12-01T00:00:00.000Z",
  }];
  if (includePublicEpisode) episodeList.push({
    id: "public-episode", status: "published", cover: "/covers/public-episode.png",
    views: 0, likes: 0, createdAt: "2026-12-02T00:00:00.000Z",
  });
  return {
    id: SERIES_ID,
    title: "연재 제목",
    description: "연재 소개",
    cover: "/covers/unlisted-episode.png",
    author: { id: "author-1", name: "작가" },
    episodeList,
    isOwner: false,
  };
}

beforeEach(() => vi.resetAllMocks());

describe("공유 OG 시리즈의 공개 reader 경계", () => {
  it.each(QUERIES)("%j 링크 공개 첫 회차 표지 대신 전체 공개 회차 표지를 사용한다", async (query) => {
    boundary.readRawSeries.mockResolvedValue(series(true));
    boundary.readPolicyRows.mockResolvedValue([
      { id: "unlisted-episode", doc: { publication: { visibility: "unlisted" } }, publicationState: null, publicationVisibility: null },
      { id: "public-episode", doc: { publication: { visibility: "public" } }, publicationState: null, publicationVisibility: null },
    ]);

    const result = await renderOgPage({
      query,
      canonicalHost: "test-canonical.com",
      userAgent: "Googlebot/2.1",
      readers: PUBLIC_SHARE_OG_READERS,
    });

    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.html).toContain('<img src="https://test-canonical.com/covers/public-episode.png"');
    expect(result.html).not.toContain("/covers/unlisted-episode.png");
    expect(boundary.readRawSeries).toHaveBeenCalledExactlyOnceWith(SERIES_ID, undefined);
    expect(boundary.readPolicyRows).toHaveBeenCalledOnce();
  });

  it.each(QUERIES)("%j 명시적 공개 기록이 기존 원고 공개 설정을 우선한다", async (query) => {
    boundary.readRawSeries.mockResolvedValue(series(true));
    boundary.readPolicyRows.mockResolvedValue([
      { id: "unlisted-episode", doc: { publication: { visibility: "public" } }, publicationState: "scheduled", publicationVisibility: "public" },
      { id: "public-episode", doc: { publication: { visibility: "private" } }, publicationState: "published", publicationVisibility: "public" },
    ]);

    const result = await renderOgPage({
      query,
      canonicalHost: "test-canonical.com",
      userAgent: "Googlebot/2.1",
      readers: PUBLIC_SHARE_OG_READERS,
    });

    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.html).toContain('<img src="https://test-canonical.com/covers/public-episode.png"');
    expect(result.html).not.toContain("/covers/unlisted-episode.png");
  });

  it.each(QUERIES.flatMap(query => [
    { query, state: "published", visibility: "private" },
    { query, state: "published", visibility: "unlisted" },
    { query, state: "scheduled", visibility: "public" },
  ]))("$query 명시적 $state/$visibility 기록이 전체 공개 원고를 숨긴다", async ({ query, state, visibility }) => {
    boundary.readRawSeries.mockResolvedValue(series(false));
    boundary.readPolicyRows.mockResolvedValue([
      { id: "unlisted-episode", doc: { publication: { visibility: "public" } }, publicationState: state, publicationVisibility: visibility },
    ]);

    const result = await renderOgPage({ query, userAgent: "Googlebot/2.1", readers: PUBLIC_SHARE_OG_READERS });
    expect(result).toMatchObject({ status: 404, cacheControl: "no-store", robots: "noindex,nofollow,noarchive" });
    expect(result.html).not.toContain("연재 제목");
    expect(result.html).not.toContain("/covers/unlisted-episode.png");
  });

  it.each(QUERIES)("%j 전체 공개 회차가 없으면 시리즈를 공개하지 않는다", async (query) => {
    boundary.readRawSeries.mockResolvedValue(series(false));
    boundary.readPolicyRows.mockResolvedValue([
      { id: "unlisted-episode", doc: { publication: { visibility: "unlisted" } }, publicationState: null, publicationVisibility: null },
    ]);

    const result = await renderOgPage({
      query,
      userAgent: "Googlebot/2.1",
      readers: PUBLIC_SHARE_OG_READERS,
    });

    expect(result).toMatchObject({
      status: 404,
      source: "fallback",
      cacheControl: "no-store",
      robots: "noindex,nofollow,noarchive",
    });
    expect(result.html).not.toContain("연재 제목");
    expect(result.html).not.toContain("연재 소개");
    expect(result.html).not.toContain("/covers/unlisted-episode.png");
    expect(result.html).not.toContain('rel="canonical"');
    expect(boundary.readRawSeries).toHaveBeenCalledExactlyOnceWith(SERIES_ID, undefined);
    expect(boundary.readPolicyRows).toHaveBeenCalledOnce();
  });
});
