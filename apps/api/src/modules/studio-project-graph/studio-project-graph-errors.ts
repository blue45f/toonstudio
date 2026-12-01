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

/** 충돌한 쪽이 마주한 현재 헤드 리비전의 식별 정보. 작성자 표시 이름은 "user" 조인으로 채운다. */
export interface StudioRevisionConflictCurrent {
  readonly revisionId: string;
  readonly kind: string;
  readonly createdBy: string | null;
  readonly createdByName: string;
  readonly createdAt: string;
  readonly message: string | null;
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
