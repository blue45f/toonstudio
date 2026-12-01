import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  PreconditionFailedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  StudioBlobNotReadyError,
  StudioCompatibilityApprovalRequiredError,
  StudioIdempotencyConflictError,
  StudioProjectForbiddenError,
  StudioProjectGraphRepository,
  StudioProjectNotFoundError,
  StudioRepositoryInvariantError,
  StudioRevisionConflictError,
} from "./studio-project-graph.repository";
import { StudioProjectGraphService } from "./studio-project-graph.service";

const repository = {
  commitRevision: vi.fn(),
  createArtifact: vi.fn(),
  createCompatibilityReport: vi.fn(),
  createConflictCopy: vi.fn(),
  createProject: vi.fn(),
  createReview: vi.fn(),
  createReviewComment: vi.fn(),
  getProject: vi.fn(),
  getProjectByWork: vi.fn(),
  getRevisionConflict: vi.fn(),
  listCompatibilityReports: vi.fn(),
  listRevisions: vi.fn(),
  registerBlob: vi.fn(),
  restoreRevision: vi.fn(),
  approveCompatibilityReport: vi.fn(),
};
function service(): StudioProjectGraphService {
  return new StudioProjectGraphService(
    repository as unknown as StudioProjectGraphRepository,
  );
}

describe("StudioProjectGraphService error boundary", () => {
  beforeEach(() => {
    for (const mock of Object.values(repository)) mock.mockReset();
  });

  it("maps hidden project and access failures without leaking storage details", async () => {
    repository.getProject.mockRejectedValueOnce(
      new StudioProjectNotFoundError("project"),
    );
    await expect(service().getProject("user-1", "project-1"))
      .rejects.toBeInstanceOf(NotFoundException);

    repository.getProject.mockRejectedValueOnce(
      new StudioProjectForbiddenError("view"),
    );
    await expect(service().getProject("user-1", "project-1"))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("maps stale heads to a conflict containing the current revision", async () => {
    repository.commitRevision.mockRejectedValueOnce(
      new StudioRevisionConflictError("revision-current"),
    );
    await expect(service().commitRevision(
      "user-1",
      "artifact-1",
      "revision-old",
      "request-1234",
      {} as never,
    )).rejects.toBeInstanceOf(ConflictException);
  });

  it("carries the current head detail in the enriched conflict", async () => {
    const current = {
      revisionId: "revision-current",
      kind: "checkpoint",
      createdBy: "user-2",
      createdByName: "동료 창작자",
      createdAt: "2026-12-01T08:00:00.000Z",
      message: "동료 작업",
    };
    repository.commitRevision.mockRejectedValueOnce(
      new StudioRevisionConflictError("revision-current", current),
    );
    let caught: unknown;
    try {
      await service().commitRevision(
        "user-1",
        "artifact-1",
        "revision-old",
        "request-1234",
        {} as never,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toEqual({
      code: "studio_revision_conflict",
      currentRevisionId: "revision-current",
      current,
    });
  });

  it("omits the current detail when the repository only knows the head id", async () => {
    repository.restoreRevision.mockRejectedValueOnce(
      new StudioRevisionConflictError("revision-current"),
    );
    let caught: unknown;
    try {
      await service().restoreRevision(
        "user-1",
        "artifact-1",
        "revision-target",
        "revision-old",
        "restore-request-1",
        {} as never,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toEqual({
      code: "studio_revision_conflict",
      currentRevisionId: "revision-current",
    });
  });
  it("applies the same stale-head conflict boundary to restore", async () => {
    repository.restoreRevision.mockRejectedValueOnce(
      new StudioRevisionConflictError("revision-current"),
    );
    await expect(service().restoreRevision(
      "user-1",
      "artifact-1",
      "revision-target",
      "revision-old",
      "restore-request-1",
      {} as never,
    )).rejects.toBeInstanceOf(ConflictException);
  });

  it("maps blob and compatibility gates to explicit preconditions", async () => {
    repository.commitRevision.mockRejectedValueOnce(
      new StudioBlobNotReadyError(["a".repeat(64)]),
    );
    await expect(service().commitRevision(
      "user-1",
      "artifact-1",
      "revision-1",
      "request-1234",
      {} as never,
    )).rejects.toBeInstanceOf(PreconditionFailedException);

    repository.commitRevision.mockRejectedValueOnce(
      new StudioCompatibilityApprovalRequiredError("report-1"),
    );
    await expect(service().commitRevision(
      "user-1",
      "artifact-1",
      "revision-1",
      "request-1235",
      {} as never,
    )).rejects.toBeInstanceOf(PreconditionFailedException);
  });

  it("maps invariant failures to a safe validation response", async () => {
    repository.createArtifact.mockRejectedValueOnce(
      new StudioRepositoryInvariantError(
        "scope_outside_artifact",
        "internal detail",
      ),
    );
    await expect(service().createArtifact(
      "user-1",
      "project-1",
      {} as never,
      "request-1234",
    )).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it("forwards conflict detail reads and maps missing revisions to 404", async () => {
    const detail = {
      artifactId: "artifact-1",
      headRevisionId: "revision-current",
      base: {
        revisionId: "revision-base",
        kind: "checkpoint",
        createdBy: "user-1",
        createdByName: "창작자",
        createdAt: "2026-12-01T07:00:00.000Z",
        message: null,
        rootGraphHash: "a".repeat(64),
      },
      current: {
        revisionId: "revision-current",
        kind: "checkpoint",
        createdBy: "user-2",
        createdByName: "동료 창작자",
        createdAt: "2026-12-01T08:00:00.000Z",
        message: "동료 작업",
        rootGraphHash: "b".repeat(64),
      },
      changesSinceBase: [{
        commandType: "document.page.update",
        actorUserId: "user-2",
        actorName: "동료 창작자",
        issuedAt: "2026-12-01T08:00:00.000Z",
        sequence: 2,
      }],
    };
    repository.getRevisionConflict.mockResolvedValueOnce(detail);
    await expect(service().getRevisionConflict(
      "user-1",
      "artifact-1",
      "revision-base",
      "revision-current",
    )).resolves.toEqual(detail);
    expect(repository.getRevisionConflict).toHaveBeenCalledWith(
      "user-1",
      "artifact-1",
      "revision-base",
      "revision-current",
    );

    repository.getRevisionConflict.mockRejectedValueOnce(
      new StudioProjectNotFoundError("revision"),
    );
    await expect(service().getRevisionConflict(
      "user-1",
      "artifact-1",
      "revision-missing",
      "revision-current",
    )).rejects.toBeInstanceOf(NotFoundException);

    repository.getRevisionConflict.mockRejectedValueOnce(
      new StudioProjectForbiddenError("view"),
    );
    await expect(service().getRevisionConflict(
      "user-1",
      "artifact-1",
      "revision-base",
      "revision-current",
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("forwards conflict copies and maps idempotency and access failures", async () => {
    const response = {
      artifactId: "artifact-1",
      revisionId: "revision-copy",
      headRevisionId: "revision-current",
      conflictCopyId: "revision-copy",
      replayed: false,
    };
    repository.createConflictCopy.mockResolvedValueOnce(response);
    const input = { conflictedHeadRevisionId: "revision-current" };
    await expect(service().createConflictCopy(
      "user-1",
      "artifact-1",
      "conflict-copy-1",
      input as never,
    )).resolves.toEqual(response);
    expect(repository.createConflictCopy).toHaveBeenCalledWith(
      "user-1",
      "artifact-1",
      "conflict-copy-1",
      input,
    );

    repository.createConflictCopy.mockRejectedValueOnce(
      new StudioIdempotencyConflictError(),
    );
    await expect(service().createConflictCopy(
      "user-1",
      "artifact-1",
      "conflict-copy-1",
      input as never,
    )).rejects.toBeInstanceOf(ConflictException);

    repository.createConflictCopy.mockRejectedValueOnce(
      new StudioProjectForbiddenError("edit"),
    );
    await expect(service().createConflictCopy(
      "user-1",
      "artifact-1",
      "conflict-copy-2",
      input as never,
    )).rejects.toBeInstanceOf(ForbiddenException);

    repository.createConflictCopy.mockRejectedValueOnce(
      new StudioProjectNotFoundError("revision"),
    );
    await expect(service().createConflictCopy(
      "user-1",
      "artifact-1",
      "conflict-copy-3",
      input as never,
    )).rejects.toBeInstanceOf(NotFoundException);
  });
});
