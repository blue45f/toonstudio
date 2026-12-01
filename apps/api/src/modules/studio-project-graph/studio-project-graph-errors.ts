import type { StudioRevisionConflictCurrent } from "./studio-project-graph-conflict";

export class StudioProjectNotFoundError extends Error {
  constructor(readonly target: "work" | "project" | "artifact" | "revision" | "review" | "comment" | "report" | "binding") {
    super(`studio_${target}_not_found`);
    this.name = "StudioProjectNotFoundError";
  }
}

export class StudioProjectForbiddenError extends Error {
  constructor(readonly operation: "view" | "comment" | "edit" | "manage") {
    super(`studio_${operation}_forbidden`);
    this.name = "StudioProjectForbiddenError";
  }
}

export class StudioProjectIdentityConflictError extends Error {
  constructor(readonly code: "project_exists" | "work_already_linked" | "artifact_exists" | "revision_exists" | "binding_exists") {
    super(code);
    this.name = "StudioProjectIdentityConflictError";
  }
}

export class StudioRevisionConflictError extends Error {
  constructor(
    readonly currentRevisionId: string,
    readonly current?: StudioRevisionConflictCurrent,
  ) {
    super("studio_revision_conflict");
    this.name = "StudioRevisionConflictError";
  }
}

export class StudioIdempotencyConflictError extends Error {
  constructor() {
    super("studio_idempotency_conflict");
    this.name = "StudioIdempotencyConflictError";
  }
}

export class StudioBlobNotReadyError extends Error {
  constructor(readonly hashes: readonly string[]) {
    super("studio_blob_not_ready");
    this.name = "StudioBlobNotReadyError";
  }
}

export class StudioCompatibilityApprovalRequiredError extends Error {
  constructor(readonly reportId: string) {
    super("studio_compatibility_approval_required");
    this.name = "StudioCompatibilityApprovalRequiredError";
  }
}

export class StudioRepositoryInvariantError extends Error {
  constructor(readonly causeCode: string, message: string) {
    super(message);
    this.name = "StudioRepositoryInvariantError";
  }
}

export class StudioBlobMetadataConflictError extends Error {
  constructor(readonly hash: string) {
    super("studio_blob_metadata_conflict");
    this.name = "StudioBlobMetadataConflictError";
  }
}

export function isStudioConflictDomainError(error: unknown): boolean {
  return (
    error instanceof StudioProjectNotFoundError
    || error instanceof StudioProjectForbiddenError
    || error instanceof StudioRevisionConflictError
    || error instanceof StudioIdempotencyConflictError
    || error instanceof StudioBlobNotReadyError
    || error instanceof StudioCompatibilityApprovalRequiredError
    || error instanceof StudioRepositoryInvariantError
  );
}

export function mapPostgresError(error: unknown): never {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  const constraint = typeof error === "object" && error !== null && "constraint" in error
    ? String((error as { constraint?: unknown }).constraint ?? "")
    : "";
  if (code === "23505") {
    if (constraint === "studio_review_comment_pkey") throw new StudioIdempotencyConflictError();
    if (constraint.includes("work_unique")) {
      throw new StudioProjectIdentityConflictError("work_already_linked");
    }
    if (constraint.includes("project_graph_pkey")) {
      throw new StudioProjectIdentityConflictError("project_exists");
    }
    if (constraint.includes("artifact_pkey")) {
      throw new StudioProjectIdentityConflictError("artifact_exists");
    }
    if (constraint.includes("revision_pkey")) {
      throw new StudioProjectIdentityConflictError("revision_exists");
    }
  }
  if (code === "23514" || code === "23503" || code === "55000") {
    throw new StudioRepositoryInvariantError(
      code,
      error instanceof Error ? error.message : "Studio repository invariant failed",
    );
  }
  throw error;
}
