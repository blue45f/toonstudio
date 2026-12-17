import { describe, expect, it } from "vitest";
import {
  addStudioCommentThread,
  createEmptyStudioCommentsDocument,
  resolveStudioCommentThread,
  reopenStudioCommentThread,
  studioCommentAnchorFromDrag,
} from "./comments";
import {
  groupStudioCommentThreadsByTarget,
  setStudioCommentThreadVisibility,
  studioCommentTargetLabel,
  visibleStudioCommentThreads,
} from "./comment-visibility";

const author = { id: "author-1", displayName: "작가" };
const anchor = { type: "page" as const, pageId: "page-1" };

function documentWithThreads() {
  let document = createEmptyStudioCommentsDocument();
  document = addStudioCommentThread(document, {
    id: "internal-1",
    anchor,
    author,
    body: "내부 메모",
    target: { versionId: "rev-7", cutId: "cut-3" },
  });
  document = addStudioCommentThread(document, {
    id: "external-1",
    anchor,
    author,
    body: "외부 검토 의견",
    visibility: "external",
    target: { versionId: "rev-7", cutId: "cut-3" },
  });
  document = addStudioCommentThread(document, {
    id: "plain-1",
    anchor,
    author,
    body: "대상 없는 댓글",
  });
  return document;
}

describe("comment visibility and target pinning", () => {
  it("defaults to internal and hides internal threads from the guest lane", () => {
    const document = documentWithThreads();
    expect(
      visibleStudioCommentThreads(document.threads, "team").map((t) => t.id),
    ).toEqual(["internal-1", "external-1", "plain-1"]);
    expect(
      visibleStudioCommentThreads(document.threads, "guest").map((t) => t.id),
    ).toEqual(["external-1"]);
  });

  it("keeps the pinned version and cut through resolve and reopen", () => {
    let document = documentWithThreads();
    document = resolveStudioCommentThread(document, "internal-1", author);
    const resolved = document.threads.find((t) => t.id === "internal-1");
    expect(resolved?.resolved).toBe(true);
    expect(resolved?.target).toEqual({ versionId: "rev-7", cutId: "cut-3" });
    document = reopenStudioCommentThread(document, "internal-1");
    const reopened = document.threads.find((t) => t.id === "internal-1");
    expect(reopened?.resolved).toBe(false);
    expect(reopened?.target).toEqual({ versionId: "rev-7", cutId: "cut-3" });
  });

  it("groups threads by pinned target with unspecified last", () => {
    const document = documentWithThreads();
    const groups = groupStudioCommentThreadsByTarget(document.threads);
    expect(groups.map((group) => group.label)).toEqual([
      "버전 rev-7 · 컷 cut-3",
      "대상 미지정",
    ]);
    expect(groups[0]?.threads).toHaveLength(2);
    expect(studioCommentTargetLabel(undefined)).toBeNull();
  });

  it("switches visibility without touching other threads", () => {
    const document = documentWithThreads();
    const next = setStudioCommentThreadVisibility(
      document,
      "internal-1",
      "external",
    );
    expect(
      visibleStudioCommentThreads(next.threads, "guest").map((t) => t.id),
    ).toEqual(["internal-1", "external-1"]);
    expect(setStudioCommentThreadVisibility(next, "internal-1", "external")).toBe(next);
  });
});

describe("studioCommentAnchorFromDrag", () => {
  it("makes a region anchor from a real drag in any direction", () => {
    expect(
      studioCommentAnchorFromDrag({
        pageId: "page-1",
        start: { x: 0.6, y: 0.7 },
        end: { x: 0.2, y: 0.3 },
      }),
    ).toEqual({
      type: "region",
      pageId: "page-1",
      x: 0.2,
      y: 0.3,
      width: 0.4,
      height: 0.4,
    });
  });

  it("keeps a plain click as a point anchor", () => {
    expect(
      studioCommentAnchorFromDrag({
        pageId: "page-1",
        start: { x: 0.5, y: 0.5 },
        end: { x: 0.503, y: 0.502 },
      }),
    ).toEqual({ type: "point", pageId: "page-1", x: 0.5, y: 0.5 });
  });
});
