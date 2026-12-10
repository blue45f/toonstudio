import { beforeEach, describe, expect, it, vi } from "vitest";

import { toPublicCreatorDoc } from "../../server/creator-doc-visibility";
import { renderOgPage } from "./og-page";
import { PUBLIC_SHARE_OG_READERS } from "./og-readers";

const boundary = vi.hoisted(() => ({
  readRawWork: vi.fn(),
  readPublishedWork: vi.fn(),
  readPolicyRows: vi.fn(),
}));

vi.mock("../../server/creator/works", () => ({ getWork: boundary.readRawWork }));
// 공개 API의 원본 정책 검사는 실제 구현을 통과시키고, DB와 게시 릴리스 조회만 격리한다.
vi.mock("../../server/creator/publication", () => ({
  getWork: boundary.readPublishedWork,
  getSeries: vi.fn(),
  createWork: vi.fn(),
  updateWork: vi.fn(),
  CreatorPublicationValidationError: class extends Error {},
}));
vi.mock("../../platform/database", () => ({
  creatorWorks: { id: "id", userId: "userId", status: "status", hidden: "hidden", doc: "doc" },
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: boundary.readPolicyRows }) }),
    }),
  },
}));
vi.mock("../creator/work-social", () => ({
  addComment: vi.fn(),
  deleteComment: vi.fn(),
  listComments: vi.fn(),
  toggleCommentLike: vi.fn(),
  toggleLike: vi.fn(),
  updateComment: vi.fn(),
}));
vi.mock("../../server/creator/follows", () => ({ getCreatorPublicProfile: vi.fn() }));
vi.mock("../creator/series", () => ({ getSeries: vi.fn() }));
vi.mock("../../server/community", () => ({ getFanPost: vi.fn() }));
vi.mock("../community/community-governance", () => ({ getGovernedCafeBySlug: vi.fn() }));
vi.mock("../collaboration/collaboration.service", () => ({ CollaborationService: class {} }));
vi.mock("../promotion/promotion.service", () => ({ PromotionService: class {} }));

const WORK_ID = "123e4567-e89b-42d3-a456-426614174000";
const QUERIES = [
  { creatorWorkId: WORK_ID },
  { publicPath: `/create/${WORK_ID}` },
];

function work(doc: Record<string, unknown>) {
  return {
    id: WORK_ID,
    title: "미게시 편집 제목",
    description: "미게시 편집 소개",
    cover: "/covers/draft.png",
    status: "published",
    author: { id: "author-1", name: "작가" },
    doc,
    isOwner: false,
  };
}

beforeEach(() => vi.resetAllMocks());

describe("공유 OG 원고의 공개 reader 경계", () => {
  it.each(QUERIES)("%j 게시 릴리스가 있는 원고의 미게시 편집 정보를 출력하지 않는다", async (query) => {
    const rawDoc = {
      publication: {
        visibility: "public",
        socialTitle: "미게시 공유 제목",
        socialDescription: "미게시 공유 소개",
      },
    };
    const currentWork = work(toPublicCreatorDoc(rawDoc));
    boundary.readRawWork.mockResolvedValue(currentWork);
    boundary.readPolicyRows.mockResolvedValue([
      { id: WORK_ID, ownerId: "author-1", status: "published", hidden: false, doc: rawDoc },
    ]);
    boundary.readPublishedWork.mockResolvedValue({
      ...currentWork,
      title: "게시된 작품 제목",
      description: "게시된 작품 소개",
      cover: "/covers/published.png",
      doc: {
        publication: {
          visibility: "public",
          socialTitle: "게시된 공유 제목",
          socialDescription: "게시된 공유 소개",
        },
      },
    });

    const result = await renderOgPage({
      query,
      userAgent: "Googlebot/2.1",
      readers: PUBLIC_SHARE_OG_READERS,
    });

    expect(result.status).toBe(200);
    expect(result.cacheControl).toBe("no-store");
    expect(result.html).toContain("게시된 공유 제목");
    expect(result.html).toContain("게시된 공유 소개");
    expect(result.html).toContain("/covers/published.png");
    expect(result.html).not.toContain("미게시");
    expect(result.html).not.toContain("/covers/draft.png");
    expect(boundary.readPublishedWork).toHaveBeenCalledExactlyOnceWith(WORK_ID, undefined);
    expect(boundary.readPolicyRows).toHaveBeenCalledOnce();
    expect(boundary.readRawWork).not.toHaveBeenCalled();
  });

  it.each(QUERIES)("%j 공개 투영에서 private 지시어가 제거돼도 원본 정책으로 거부한다", async (query) => {
    const rawDoc = { publication: { visibility: "private" } };
    const projectedDoc = toPublicCreatorDoc(rawDoc);
    expect(projectedDoc).not.toHaveProperty("publication");
    const projectedWork = work(projectedDoc);
    boundary.readRawWork.mockResolvedValue(projectedWork);
    boundary.readPublishedWork.mockResolvedValue(projectedWork);
    boundary.readPolicyRows.mockResolvedValue([
      { id: WORK_ID, ownerId: "author-1", status: "published", hidden: false, doc: rawDoc },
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
    expect(result.html).not.toContain("미게시");
    expect(result.html).not.toContain("/covers/draft.png");
    expect(result.html).not.toContain('rel="canonical"');
    expect(boundary.readPublishedWork).toHaveBeenCalledExactlyOnceWith(WORK_ID, undefined);
    expect(boundary.readPolicyRows).toHaveBeenCalledOnce();
    expect(boundary.readRawWork).not.toHaveBeenCalled();
  });
});
