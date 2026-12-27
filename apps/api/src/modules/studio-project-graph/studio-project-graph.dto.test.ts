import { describe, expect, it } from "vitest";

import {
  CommitStudioRevisionSchema,
  CreateStudioArtifactSchema,
  CreateStudioConflictCopySchema,
  CreateStudioExternalFileBindingSchema,
  CreateStudioReviewCommentSchema,
  ResolveStudioReviewCommentSchema,
  UpdateStudioExternalFileBindingSchema,
} from "./studio-project-graph.dto";

const cloudBinding = {
  id: "binding-google-1",
  provider: "google-drive" as const,
  providerAccountId: "google-account-1",
  remoteFileId: "drive-file-1",
  displayPath: "/작품/1화.psd",
  syncMode: "bidirectional" as const,
};

describe("Studio external file binding DTOs", () => {
  it("accepts a connected cloud account binding", () => {
    expect(CreateStudioExternalFileBindingSchema.parse(cloudBinding)).toEqual(
      cloudBinding,
    );
  });

  it("requires a provider account for cloud bindings", () => {
    const { providerAccountId: _, ...withoutAccount } = cloudBinding;
    expect(CreateStudioExternalFileBindingSchema.safeParse(withoutAccount).success)
      .toBe(false);
  });

  it("keeps local bindings independent from cloud account identities", () => {
    expect(CreateStudioExternalFileBindingSchema.safeParse({
      ...cloudBinding,
      provider: "filesystem-handle",
      providerAccountId: undefined,
    }).success).toBe(true);
    expect(CreateStudioExternalFileBindingSchema.safeParse({
      ...cloudBinding,
      provider: "filesystem-handle",
    }).success).toBe(false);
  });

  it("updates a complete sync point atomically", () => {
    expect(UpdateStudioExternalFileBindingSchema.safeParse({
      contentHash: "a".repeat(64),
      lastSyncedRevisionId: "revision-2",
      lastSyncedAt: "2026-09-17T00:00:00.000Z",
    }).success).toBe(true);
    expect(UpdateStudioExternalFileBindingSchema.safeParse({
      lastSyncedRevisionId: "revision-2",
    }).success).toBe(false);
  });

  it("rejects empty or half-cleared binding patches", () => {
    expect(UpdateStudioExternalFileBindingSchema.safeParse({}).success).toBe(false);
    expect(UpdateStudioExternalFileBindingSchema.safeParse({
      lastSyncedRevisionId: null,
      lastSyncedAt: "2026-09-17T00:00:00.000Z",
    }).success).toBe(false);
  });
});

describe("Studio comment resolution capture locator", () => {
  const resolutionSourceRef = { schemaVersion: 1, workId: "work", projectId: "project", artifactId: "artifact",
    reviewId: "review", revisionId: "snapshot", rootGraphHash: "a".repeat(64) };
  it("preserves the legacy body and adds only an explicit identity pin", () => {
    expect(ResolveStudioReviewCommentSchema.parse({ resolutionRevisionId: " submission " }))
      .toEqual({ resolutionRevisionId: "submission", status: "resolved" });
    expect(ResolveStudioReviewCommentSchema.parse({ resolutionRevisionId: "submission", resolutionSourceRef }))
      .toEqual({ resolutionRevisionId: "submission", status: "resolved", resolutionSourceRef });
  });
  it.each([null, {}, { ...resolutionSourceRef, schemaVersion: 2 }, { ...resolutionSourceRef, workId: " work " },
    { ...resolutionSourceRef, rootGraphHash: "guess" }, { ...resolutionSourceRef, url: "https://private.invalid/image" },
    { ...resolutionSourceRef, sourceServerRevision: 99 }])("rejects malformed or authority-shaped source input %j", (reference) => {
    expect(ResolveStudioReviewCommentSchema.safeParse({ resolutionRevisionId: "submission", resolutionSourceRef: reference }).success).toBe(false);
  });
});

describe("Studio review comment mutation normalization", () => {
  const input = { id: " note-1 ", body: "  Correct this panel.\n ", severity: "required", assigneeIds: [" user-editor ", "user-owner"],
    dueAt: "2026-10-21T14:30:00+09:00", anchor: { kind: "artifact", artifactId: "artifact-a", revisionId: "snapshot-a", scope: { projectId: "graph-a" } } };
  it("normalizes real HTTP body and user IDs without changing deadline instant or severity", () => {
    expect(CreateStudioReviewCommentSchema.parse(input)).toEqual({ ...input, id: "note-1", body: "Correct this panel.", assigneeIds: ["user-editor", "user-owner"] });
    const { assigneeIds: _ids, dueAt: _due, ...minimal } = input;
    expect(CreateStudioReviewCommentSchema.parse(minimal).assigneeIds).toEqual([]);
  });
  it("rejects duplicate user IDs after trimming, malformed timestamps, and assignment metadata passed as a user", () => {
    for (const assigneeIds of [["user-a", " user-a "], [{ userId: "user-a", roleAssignmentId: "role-1" }]])
      expect(CreateStudioReviewCommentSchema.safeParse({ ...input, assigneeIds }).success).toBe(false);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, dueAt: "tomorrow" }).success).toBe(false);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, severity: "critical" }).success).toBe(false);
  });
  it("펜 획은 원고 출처가 있는 영역에서만 받고 기존 빈 획은 유지한다", () => {
    const strokes = [{ id: "stroke-one", points: [{ x: 10, y: 20 }, { x: 30, y: 40 }], color: "#e5484d", width: 3 }];
    const anchor = { ...input.anchor, kind: "region", x: 0, y: 0, width: 100, height: 100,
      source: { version: 1, sourceServerRevision: 7, sourceContentDigest: "a".repeat(64), pageOrdinal: 0, pageId: "page-one" } };
    expect(CreateStudioReviewCommentSchema.parse({ ...input, anchor, strokes }).strokes).toEqual(strokes);
    expect(CreateStudioReviewCommentSchema.parse({ ...input, strokes: [] }).strokes).toEqual([]);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, strokes }).success).toBe(false);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, anchor: { ...anchor, source: undefined }, strokes }).success).toBe(false);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, anchor: { ...anchor, kind: "coordinate" }, strokes }).success).toBe(false);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, anchor, strokes: [...strokes, ...strokes] }).success).toBe(false);
    expect(CreateStudioReviewCommentSchema.safeParse({ ...input, anchor, strokes: [{ ...strokes[0], points: [{ x: -1, y: 0 }, { x: 1, y: 1 }] }] }).success).toBe(false);
  });
});

describe("Studio conflict copy DTOs", () => {
  const HASH = "a".repeat(64);
  const commitInput = {
    revisionId: "revision-copy",
    kind: "checkpoint" as const,
    parentIds: ["revision-base"],
    rootGraphHash: HASH,
    blobRefs: [],
    deviceId: "device-1",
    createdAt: "2026-12-01T08:30:00.000Z",
    message: "충돌한 내 작업",
    command: {
      id: "command-1",
      type: "document.page.update",
      scope: { projectId: "project-1" },
      payloadHash: HASH,
      issuedAt: "2026-12-01T08:30:00.000Z",
      patches: [],
      inversePatches: [],
      invalidations: [],
    },
  };

  it("accepts a commit body with the conflicted head revision", () => {
    const input = { ...commitInput, conflictedHeadRevisionId: "revision-current" };
    expect(CreateStudioConflictCopySchema.parse(input)).toEqual(input);
  });

  it("requires the conflicted head revision and keeps commit rules", () => {
    const { conflictedHeadRevisionId: _, ...withoutHead } = {
      ...commitInput,
      conflictedHeadRevisionId: "revision-current",
    };
    expect(CreateStudioConflictCopySchema.safeParse(withoutHead).success).toBe(false);
    expect(CreateStudioConflictCopySchema.safeParse({
      ...commitInput,
      conflictedHeadRevisionId: "revision-current",
      parentIds: ["revision-base", "revision-base"],
    }).success).toBe(false);
    expect(CreateStudioConflictCopySchema.safeParse({
      ...commitInput,
      conflictedHeadRevisionId: "revision-current",
      parentIds: ["revision-copy"],
    }).success).toBe(false);
    expect(CreateStudioConflictCopySchema.safeParse({
      ...commitInput,
      conflictedHeadRevisionId: "revision-current",
      unexpected: true,
    }).success).toBe(false);
  });

  it("keeps the plain commit schema strict after the shared refactor", () => {
    expect(CommitStudioRevisionSchema.parse(commitInput)).toEqual(commitInput);
    expect(CommitStudioRevisionSchema.safeParse({
      ...commitInput,
      unexpected: true,
    }).success).toBe(false);
    expect(CommitStudioRevisionSchema.safeParse({
      ...commitInput,
      conflictedHeadRevisionId: "revision-current",
    }).success).toBe(false);
  });

  it("enforces ScopeRef hierarchy refinements across artifact and comment DTOs", () => {
    const baseComment = {
      id: "comment-scope-1",
      body: "패널 범위 부모 검증",
      severity: "note" as const,
      anchor: {
        artifactId: "artifact-1",
        revisionId: "revision-1",
        kind: "panel" as const,
      },
    };
    expect(
      CreateStudioArtifactSchema.safeParse({
        workspaceId: "workspace-1",
        artifact: {
          id: "artifact-1",
          kind: "canvas-2d",
          title: "1화",
          scope: { projectId: "project-1", panelId: "panel-1" },
        },
        initialRevision: {
          id: "revision-1",
          rootGraphHash: HASH,
          deviceId: "device-1",
          createdAt: "2026-12-01T08:30:00.000Z",
          blobRefs: [],
        },
      }).success,
    ).toBe(false);
    expect(
      CreateStudioReviewCommentSchema.safeParse({
        ...baseComment,
        anchor: { ...baseComment.anchor, scope: { projectId: "project-1", panelId: "panel-1" } },
      }).success,
    ).toBe(false);
    expect(
      CreateStudioReviewCommentSchema.safeParse({
        ...baseComment,
        anchor: {
          ...baseComment.anchor,
          scope: { projectId: "project-1", episodeId: "ep-1", elementId: "el-1" },
        },
      }).success,
    ).toBe(false);
    expect(
      CreateStudioReviewCommentSchema.parse({
        ...baseComment,
        anchor: {
          ...baseComment.anchor,
          scope: { projectId: "project-1", episodeId: "ep-1", panelId: "panel-1", elementId: "el-1" },
        },
      }).anchor.scope,
    ).toEqual({ projectId: "project-1", episodeId: "ep-1", panelId: "panel-1", elementId: "el-1" });
  });
});
