import { describe, expect, it } from "vitest";

import { brandSha256, brandStudioId } from "../graph/ids";
import {
  ProjectGraphInvariantError,
  addArtifactWithInitialRevision,
  appendRevision,
  createProjectGraphV3,
  validateProjectGraphV3,
} from "../graph/project-graph";
import { ImmutableRevisionError } from "../graph/revision";
import { scopeRefContains, scopeRefKey } from "../graph/scope-ref";
import {
  reviewAnchorSchema as rootReviewAnchorSchema,
  scopeRefSchema as rootScopeRefSchema,
} from "../index";

import type {
  ArtifactId,
  BlobId,
  DeviceId,
  EpisodeId,
  PanelId,
  ProjectId,
  RevisionId,
  UserId,
  WorkspaceId,
} from "../graph/ids";
import type { RevisionKind, RevisionManifest } from "../graph/revision";

const projectId = brandStudioId<ProjectId>("project-manuscript");
const artifactId = brandStudioId<ArtifactId>("artifact-canvas");
const workspaceId = brandStudioId<WorkspaceId>("workspace-main");
const actorId = brandStudioId<UserId>("artist-1");
const deviceId = brandStudioId<DeviceId>("device-mac");
const initialRevisionId = brandStudioId<RevisionId>("revision-initial");
const createdAt = "2026-09-17T00:00:00.000Z";

function revision(
  id: string,
  kind: RevisionKind,
  parentIds: readonly RevisionId[],
  minute: number,
): RevisionManifest {
  return {
    id: brandStudioId<RevisionId>(id),
    artifactId,
    kind,
    parentIds: [...parentIds],
    rootGraphHash: brandSha256(minute.toString(16).padStart(64, "0")),
    blobRefs: [],
    createdBy: actorId,
    deviceId,
    createdAt: `2026-09-17T00:${minute.toString().padStart(2, "0")}:00.000Z`,
  };
}

function projectGraph() {
  return addArtifactWithInitialRevision(
    createProjectGraphV3(projectId),
    {
      id: artifactId,
      projectId,
      scope: { projectId },
      kind: "canvas-2d",
      title: "1화 원고",
      headRevisionId: initialRevisionId,
      ownerWorkspaceId: workspaceId,
      createdAt,
      updatedAt: createdAt,
    },
    revision(initialRevisionId, "checkpoint", [], 0),
  );
}

describe("프로젝트 revision 그래프", () => {
  it("현재 그래프의 초기 원고와 checkpoint를 연결한다", () => {
    const graph = projectGraph();
    expect(graph.authorityVersion).toBe("project-graph-v3");
    expect(graph.artifacts[artifactId]?.headRevisionId).toBe(initialRevisionId);
    expect(graph.revisions[initialRevisionId]?.artifactId).toBe(artifactId);
    expect(validateProjectGraphV3(graph)).toEqual([]);
  });

  it("keeps submission, review, approval and release as immutable revisions", () => {
    let graph = projectGraph();
    const submission = revision("revision-submission", "submission", [initialRevisionId], 1);
    const review = revision("revision-review", "review-snapshot", [submission.id], 2);
    const approved = revision("revision-approved", "approved", [review.id], 3);
    const release = revision("revision-release", "release", [approved.id], 4);

    graph = appendRevision(graph, submission);
    graph = appendRevision(graph, review);
    graph = appendRevision(graph, approved);
    graph = appendRevision(graph, release);

    expect(graph.artifacts[artifactId]?.headRevisionId).toBe(approved.id);
    expect(graph.artifacts[artifactId]?.approvedRevisionId).toBe(approved.id);
    expect(graph.revisions[release.id]?.parentIds).toEqual([approved.id]);
    expect(validateProjectGraphV3(graph)).toEqual([]);

    expect(() => appendRevision(graph, { ...release, message: "mutated" }))
      .toThrow(ImmutableRevisionError);
  });

  it("rejects a release that is not derived from an approved revision", () => {
    let graph = projectGraph();
    const submission = revision("revision-submission-2", "submission", [initialRevisionId], 5);
    graph = appendRevision(graph, submission);
    const invalidRelease = revision("revision-release-invalid", "release", [submission.id], 6);
    expect(() => appendRevision(graph, invalidRelease)).toThrow(ProjectGraphInvariantError);
  });

  it("supports Object.prototype keys like constructor and toString without lookup collisions", () => {
    const constructorArtifactId = brandStudioId<ArtifactId>("constructor");
    const toStringRevisionId = brandStudioId<RevisionId>("toString");
    const valueOfRevisionId = brandStudioId<RevisionId>("valueOf");
    let graph = addArtifactWithInitialRevision(
      createProjectGraphV3(projectId),
      {
        id: constructorArtifactId,
        projectId,
        scope: { projectId },
        kind: "canvas-2d",
        title: "prototype key artifact",
        headRevisionId: toStringRevisionId,
        ownerWorkspaceId: workspaceId,
        createdAt,
        updatedAt: createdAt,
      },
      {
        ...revision(toStringRevisionId, "checkpoint", [], 1),
        artifactId: constructorArtifactId,
      },
    );
    graph = appendRevision(graph, {
      ...revision(valueOfRevisionId, "submission", [toStringRevisionId], 2),
      artifactId: constructorArtifactId,
    });
    expect(Object.getPrototypeOf(graph.artifacts)).toBeNull();
    expect(Object.getPrototypeOf(graph.revisions)).toBeNull();
    expect(Object.hasOwn(graph.artifacts, "constructor")).toBe(true);
    expect(graph.artifacts[constructorArtifactId]?.headRevisionId).toBe(valueOfRevisionId);
    expect(validateProjectGraphV3(graph)).toEqual([]);
  });

  it("verifies head lineage and expectedHeadRevisionId when appending non-release revisions", () => {
    let graph = projectGraph();
    const firstCheckpoint = revision("revision-checkpoint-1", "checkpoint", [initialRevisionId], 1);
    const secondCheckpoint = revision("revision-checkpoint-2", "checkpoint", [firstCheckpoint.id], 2);
    graph = appendRevision(graph, firstCheckpoint, { expectedHeadRevisionId: initialRevisionId });
    graph = appendRevision(graph, secondCheckpoint);

    const forkedCheckpoint = revision("revision-checkpoint-fork", "checkpoint", [firstCheckpoint.id], 3);
    expect(() => appendRevision(graph, forkedCheckpoint)).toThrow(ProjectGraphInvariantError);

    const orphanCheckpoint = revision("revision-checkpoint-orphan", "checkpoint", [], 4);
    expect(() => appendRevision(graph, orphanCheckpoint)).toThrow(ProjectGraphInvariantError);

    const mismatchedExpectedHead = revision("revision-checkpoint-3", "checkpoint", [secondCheckpoint.id], 5);
    expect(() =>
      appendRevision(graph, mismatchedExpectedHead, { expectedHeadRevisionId: firstCheckpoint.id }),
    ).toThrow(ProjectGraphInvariantError);

    const submission = revision("revision-submission-head", "submission", [secondCheckpoint.id], 6);
    const review = revision("revision-review-head", "review-snapshot", [submission.id], 7);
    const approved = revision("revision-approved-head", "approved", [review.id], 8);
    const laterAutosave = revision("revision-autosave-after-approve", "autosave", [approved.id], 9);
    const release = revision("revision-release-from-approved", "release", [approved.id], 10);
    graph = appendRevision(graph, submission);
    graph = appendRevision(graph, review);
    graph = appendRevision(graph, approved);
    graph = appendRevision(graph, laterAutosave);
    graph = appendRevision(graph, release, { expectedHeadRevisionId: laterAutosave.id });
    expect(graph.artifacts[artifactId]?.headRevisionId).toBe(laterAutosave.id);
    expect(graph.artifacts[artifactId]?.approvedRevisionId).toBe(approved.id);
  });

  it("deep-freezes stored artifact scope and revision arrays/nested objects", () => {
    let graph = projectGraph();
    const manifestWithNested: RevisionManifest = {
      ...revision("revision-with-blobs", "submission", [initialRevisionId], 1),
      operationRange: { first: 1, last: 4 },
      blobRefs: [
        {
          id: brandStudioId<BlobId>("blob-1"),
          sha256: brandSha256("a".repeat(64)),
          size: 256,
          mediaType: "application/octet-stream",
          role: "graph",
        },
      ],
    };
    graph = appendRevision(graph, manifestWithNested);
    const storedArtifact = graph.artifacts[artifactId]!;
    const storedRevision = graph.revisions[manifestWithNested.id]!;

    expect(Object.isFrozen(storedArtifact.scope)).toBe(true);
    expect(Object.isFrozen(storedRevision)).toBe(true);
    expect(Object.isFrozen(storedRevision.parentIds)).toBe(true);
    expect(Object.isFrozen(storedRevision.operationRange)).toBe(true);
    expect(Object.isFrozen(storedRevision.blobRefs)).toBe(true);
    expect(Object.isFrozen(storedRevision.blobRefs[0])).toBe(true);
    expect(() => storedRevision.parentIds.push(initialRevisionId)).toThrow(TypeError);
  });
});

describe("Root exports for ScopeRef and ReviewAnchor", () => {
  it("enforces episode-parent and panel-parent refinements through package root", () => {
    expect(rootScopeRefSchema.safeParse({ projectId, panelId: "panel-1" }).success).toBe(false);
    expect(rootScopeRefSchema.safeParse({ projectId, episodeId: "ep-1", elementId: "el-1" }).success).toBe(false);
    expect(
      rootScopeRefSchema.parse({ projectId, episodeId: "ep-1", panelId: "panel-1", elementId: "el-1" }),
    ).toEqual({ projectId, episodeId: "ep-1", panelId: "panel-1", elementId: "el-1" });

    expect(
      rootReviewAnchorSchema.safeParse({
        artifactId,
        revisionId: initialRevisionId,
        scope: { projectId, panelId: "panel-1" },
        kind: "panel",
      }).success,
    ).toBe(false);
  });
});

describe("ScopeRef", () => {
  it("provides stable keys and containment for project, episode and panel scopes", () => {
    const projectScope = { projectId };
    const panelScope = {
      projectId,
      episodeId: brandStudioId<EpisodeId>("episode-12"),
      panelId: brandStudioId<PanelId>("panel-37"),
    };
    expect(scopeRefContains(projectScope, panelScope)).toBe(true);
    expect(scopeRefContains(panelScope, projectScope)).toBe(false);
    expect(scopeRefKey(panelScope)).toBe(
      "projectId:project-manuscript/episodeId:episode-12/panelId:panel-37",
    );
  });

  it("percent-encodes separators in ScopeRef IDs to avoid slash/colon collisions", () => {
    const slashProjectKey = scopeRefKey({
      projectId: brandStudioId<ProjectId>("a/seasonId:b"),
    });
    const separateSeasonKey = scopeRefKey({
      projectId: brandStudioId<ProjectId>("a"),
      seasonId: "b",
    });
    expect(slashProjectKey).toBe("projectId:a%2FseasonId%3Ab");
    expect(separateSeasonKey).toBe("projectId:a/seasonId:b");
    expect(slashProjectKey).not.toBe(separateSeasonKey);
  });
});
