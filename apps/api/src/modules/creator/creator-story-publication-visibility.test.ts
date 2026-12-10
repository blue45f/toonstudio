import {
  createDefaultCreatorCommunityMetadata,
  type CreatorCommunityReleaseManifest,
} from "@toonstudio/contracts/creator-community-publication-contract";
import {
  createDefaultCreatorPublicationDirective,
  readCreatorPublicationDirective,
  writeCreatorPublicationDirective,
} from "@toonstudio/contracts/creator-publication-contract";
import type { CreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";
import { describe, expect, it, vi } from "vitest";

import { projectCreatorWorkWithRelease } from "./community-publishing-surface";
import type { CreatorWorkDetail } from "./works-contract";

// 실제 공개 투영 함수만 검증하고 외부 DB 연결은 만들지 않는다.
vi.mock("../../platform/database", async () => ({
  ...await import("../../platform/database/schema"),
  db: {},
  dbClient: {},
}));

const story: CreatorStoryDocument = {
  version: 1,
  body: "게시를 승인한 본문",
  agentCategory: "novel",
  font: "Pretendard",
};
const author = { id: "story-author", name: "작가", avatar: "#7c5cfc" };
const community = createDefaultCreatorCommunityMetadata("cuttoon");
const publishedAt = "2026-12-10T00:00:00.000Z";
const manifest: CreatorCommunityReleaseManifest = {
  version: 1,
  workId: "story-work",
  workRevision: 1,
  title: "게시본 제목",
  description: "",
  cover: "/published-cover.png",
  tags: [],
  format: "cuttoon",
  pages: [],
  doc: { story, community },
  seriesId: null,
  episodeNo: null,
  challengeId: null,
  remixFromId: null,
  author,
  community,
  capturedAt: publishedAt,
};

function currentWork(): CreatorWorkDetail {
  return {
    id: manifest.workId,
    title: "아직 게시하지 않은 제목",
    description: "",
    cover: "/private-cover.png",
    tags: [],
    format: "cuttoon",
    pages: [],
    pagesCount: 0,
    sourceKind: null,
    titleId: null,
    status: "published",
    author,
    likes: 0,
    comments: 0,
    views: 0,
    liked: false,
    community,
    seriesId: null,
    episodeNo: null,
    seriesTitle: null,
    challengeId: null,
    challengeTitle: null,
    remixFromId: null,
    remixFromTitle: null,
    createdAt: publishedAt,
    updatedAt: publishedAt,
    isOwner: false,
    series: null,
    prevEpisode: null,
    nextEpisode: null,
    challenge: null,
    doc: writeCreatorPublicationDirective({
      story: { ...story, body: "게시하지 않은 새 초안" },
      conversation: ["개인 질문"],
    }, {
      ...createDefaultCreatorPublicationDirective("UTC"),
      visibility: "unlisted",
      publishedAt,
    }),
  };
}

describe("스토리 릴리스의 실제 게시 범위", () => {
  it("첫 링크 게시의 본문은 승인본으로 고정하고 공개 정책은 검색을 허용하지 않는다", () => {
    const projected = projectCreatorWorkWithRelease(currentWork(), manifest);

    expect(projected.title).toBe(manifest.title);
    expect(projected.cover).toBe(manifest.cover);
    expect(projected.pages).toEqual([]);
    expect(projected.doc).toMatchObject({ story });
    expect(readCreatorPublicationDirective(projected.doc)).toMatchObject({
      visibility: "unlisted",
      searchIndexing: false,
    });
    expect(projected.doc).not.toHaveProperty("conversation");
    expect(projected.doc).not.toHaveProperty("publication.timeZone");
    expect(projected.doc).not.toHaveProperty("publication.scheduledAt");
    expect(JSON.stringify(projected.doc)).not.toContain("게시하지 않은 새 초안");
    expect(manifest.doc).not.toHaveProperty("publication");
  });

  it("게시 범위를 반영해도 릴리스에 담긴 등급·댓글·리메이크 정책은 바꾸지 않는다", () => {
    const restricted = {
      ...manifest,
      doc: writeCreatorPublicationDirective(manifest.doc, {
        ...createDefaultCreatorPublicationDirective("UTC"),
        contentRating: "mature",
        allowRemix: false,
        comments: "closed",
      }),
    };
    const projected = projectCreatorWorkWithRelease(currentWork(), restricted);

    expect(readCreatorPublicationDirective(projected.doc)).toMatchObject({
      visibility: "unlisted",
      searchIndexing: false,
      contentRating: "mature",
      allowRemix: false,
      comments: "closed",
    });
    expect(projected.doc).toMatchObject({ story });
  });

  it("스토리가 아닌 기존 캔버스 릴리스의 투영은 그대로 유지한다", () => {
    const canvasManifest = { ...manifest, doc: { pagesList: [{ id: "page-1" }] } };
    const projected = projectCreatorWorkWithRelease(currentWork(), canvasManifest);

    expect(projected.doc).toBe(canvasManifest.doc);
  });
});
