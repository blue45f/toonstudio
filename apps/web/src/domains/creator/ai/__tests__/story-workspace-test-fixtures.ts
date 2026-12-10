import type { WorkDetail } from "@/platform/creator-client";
import type { CreatorCommunityPublicationSummary, CreatorCommunityReleaseSummary } from "@/shared/lib/creator-community-publication-contract";
import { createDefaultCreatorPublicationDirective } from "@/shared/lib/creator-publication-contract";

export function storyWorkFixture(overrides: Partial<WorkDetail> = {}): WorkDetail {
  return {
    id: "work-a", title: "서버 스토리", description: "", cover: "", tags: [], format: "cuttoon", pages: [],
    titleId: null, status: "draft", author: { id: "user-a", name: "작가", avatar: "" },
    likes: 0, comments: 0, views: 0, liked: false, createdAt: "2026-12-10T00:00:00.000Z", revision: 1, isOwner: true,
    doc: { story: { version: 1, body: "서버 본문", agentCategory: "webtoon", font: "Pretendard" }, publication: createDefaultCreatorPublicationDirective() },
    ...overrides,
  };
}

export function storyReleaseFixture(overrides: Partial<CreatorCommunityReleaseSummary> = {}): CreatorCommunityReleaseSummary {
  return { id: "release-a", workId: "work-a", releaseNo: 1, workRevision: 1, fingerprint: "test-fingerprint",
    state: "approved", title: "서버 스토리", kind: "webtoon_episode", provenance: "human", approvals: [],
    createdAt: "2026-12-10T00:00:00.000Z", publishedAt: null, ...overrides };
}

export function storyPublicationFixture(overrides: Partial<CreatorCommunityPublicationSummary> = {}): CreatorCommunityPublicationSummary {
  return { id: "publication-a", workId: "work-a", releaseId: "release-a", state: "published", visibility: "public",
    scheduledAt: null, publishedAt: "2026-12-10T00:00:00.000Z", unpublishedAt: null, canonicalSlug: "", ...overrides };
}

export function deferredStoryResult<T>() {
  let finish: ((value: T) => void) | undefined;
  let fail: ((reason: Error) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => { finish = resolve; fail = reject; });
  return {
    promise,
    resolve(value: T) { if (!finish) throw new Error("비동기 요청이 준비되지 않았습니다."); finish(value); },
    reject(reason: Error) { if (!fail) throw new Error("비동기 요청이 준비되지 않았습니다."); fail(reason); },
  };
}

export const STORY_TEST_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/q4AAAAASUVORK5CYII=";
