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

import type {
  ArtifactId,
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
