import { StudioReviewPolicyError } from "./studio-review-policy-store";
import {
  ConflictException,
  ServiceUnavailableException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
  UnprocessableEntityException,
} from "@nestjs/common";

import type {
  AssignStudioReviewers,
  CommitStudioRevision,
  CreateStudioConflictCopy,
  CreateCompatibilityReport,
  CreateStudioArtifact,
  CreateStudioProjectGraph,
  CreateStudioReview,
  CreateStudioReviewComment,
  DecideStudioReview,
  ResolveStudioReviewComment,
  RestoreStudioRevision,
  RegisterStudioBlob,
} from "./studio-project-graph.dto";
import { StudioExternalFileBindingRepository } from "./studio-external-file-binding.repository";
import {
  StudioBlobMetadataConflictError,
  StudioBlobNotReadyError,
  StudioCompatibilityApprovalRequiredError,
  StudioIdempotencyConflictError,
  StudioProjectForbiddenError,
  StudioProjectGraphRepository,
  StudioProjectIdentityConflictError,
  StudioProjectNotFoundError,
  StudioRepositoryInvariantError,
  StudioRevisionConflictError,
} from "./studio-project-graph.repository";

@Injectable()
export class StudioProjectGraphService {
  constructor(
    @Inject(StudioProjectGraphRepository)
    private readonly repository: StudioProjectGraphRepository,
    @Inject(StudioExternalFileBindingRepository)
    private readonly externalBindings: StudioExternalFileBindingRepository,
  ) {}

  private async execute<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      this.rethrow(error);
    }
  }

  private rethrow(error: unknown): never {
    if (error instanceof StudioReviewPolicyError) {
      if (error.code === "unavailable") throw new ServiceUnavailableException({ code: error.message });
      if (error.code === "forbidden") throw new ForbiddenException({ code: error.message });
      throw new ConflictException({ code: error.message });
    }
    if (error instanceof StudioProjectNotFoundError) {
      throw new NotFoundException({
        code: error.message,
        target: error.target,
      });
    }
    if (error instanceof StudioProjectForbiddenError) {
      throw new ForbiddenException({
        code: error.message,
        operation: error.operation,
      });
    }
    if (error instanceof StudioRevisionConflictError) {
      throw new ConflictException({
        code: error.message,
        currentRevisionId: error.currentRevisionId,
        ...(error.current ? { current: error.current } : {}),
      });
    }
    if (error instanceof StudioIdempotencyConflictError) {
      throw new ConflictException({ code: error.message });
    }
    if (error instanceof StudioProjectIdentityConflictError) {
      throw new ConflictException({
        code: error.message,
        conflict: error.code,
      });
    }
    if (error instanceof StudioBlobMetadataConflictError) {
      throw new ConflictException({
        code: error.message,
        hash: error.hash,
      });
    }
    if (error instanceof StudioBlobNotReadyError) {
      throw new PreconditionFailedException({
        code: error.message,
        hashes: error.hashes,
      });
    }
    if (error instanceof StudioCompatibilityApprovalRequiredError) {
      throw new PreconditionFailedException({
        code: error.message,
        reportId: error.reportId,
      });
    }
    if (error instanceof StudioRepositoryInvariantError) {
      throw new UnprocessableEntityException({
        code: "studio_invariant_violation",
        causeCode: error.causeCode,
      });
    }
    throw error;
  }

  createProject(
    actorUserId: string,
    input: CreateStudioProjectGraph,
    idempotencyKey: string,
  ) {
    return this.execute(() =>
      this.repository.createProject(actorUserId, input, idempotencyKey));
  }

  createArtifact(
    actorUserId: string,
    projectId: string,
    input: CreateStudioArtifact,
    idempotencyKey: string,
  ) {
    return this.execute(() =>
      this.repository.createArtifact(
        actorUserId,
        projectId,
        input,
        idempotencyKey,
      ));
  }

  getProject(actorUserId: string, projectId: string) {
    return this.execute(() => this.repository.getProject(actorUserId, projectId));
  }

  getProjectByWork(actorUserId: string, workId: string) {
    return this.execute(() => this.repository.getProjectByWork(actorUserId, workId));
  }

  listRevisions(actorUserId: string, artifactId: string) {
    return this.execute(() => this.repository.listRevisions(actorUserId, artifactId));
  }

  getRevisionConflict(
    actorUserId: string,
    artifactId: string,
    baseRevisionId: string,
    currentRevisionId: string,
  ) {
    return this.execute(() =>
      this.repository.getRevisionConflict(
        actorUserId,
        artifactId,
        baseRevisionId,
        currentRevisionId,
      ));
  }

  createConflictCopy(
    actorUserId: string,
    artifactId: string,
    idempotencyKey: string,
    input: CreateStudioConflictCopy,
  ) {
    return this.execute(() =>
      this.repository.createConflictCopy(
        actorUserId,
        artifactId,
        idempotencyKey,
        input,
      ));
  }

  registerBlob(
    actorUserId: string,
    projectId: string,
    input: RegisterStudioBlob,
  ) {
    return this.execute(() => this.repository.registerBlob(actorUserId, projectId, input));
  }

  commitRevision(
    actorUserId: string,
    artifactId: string,
    expectedHeadRevisionId: string,
    idempotencyKey: string,
    input: CommitStudioRevision,
  ) {
    return this.execute(() =>
      this.repository.commitRevision(
        actorUserId,
        artifactId,
        expectedHeadRevisionId,
        idempotencyKey,
        input,
      ));
  }

  restoreRevision(
    actorUserId: string,
    artifactId: string,
    targetRevisionId: string,
    expectedHeadRevisionId: string,
    idempotencyKey: string,
    input: RestoreStudioRevision,
  ) {
    return this.execute(() =>
      this.repository.restoreRevision(
        actorUserId,
        artifactId,
        targetRevisionId,
        expectedHeadRevisionId,
        idempotencyKey,
        input,
      ));
  }

  createReview(
    actorUserId: string,
    artifactId: string,
    input: CreateStudioReview,
  ) {
    return this.execute(() => this.repository.createReview(actorUserId, artifactId, input));
  }

  createReviewComment(
    actorUserId: string,
    reviewId: string,
    input: CreateStudioReviewComment,
  ) {
    return this.execute(() => this.repository.createReviewComment(actorUserId, reviewId, input));
  }

  listReviews(actorUserId: string, artifactId: string) {
    return this.execute(() =>
      this.repository.listReviews(actorUserId, artifactId));
  }

  getReview(actorUserId: string, reviewId: string) {
    return this.execute(() =>
      this.repository.getReview(actorUserId, reviewId));
  }

  decideReview(
    actorUserId: string,
    reviewId: string,
    input: DecideStudioReview,
  ) {
    return this.execute(() =>
      this.repository.decideReview(actorUserId, reviewId, input));
  }

  assignReviewers(
    actorUserId: string,
    reviewId: string,
    input: AssignStudioReviewers,
  ) {
    return this.execute(() =>
      this.repository.assignReviewers(actorUserId, reviewId, input));
  }

  resolveReviewComment(
    actorUserId: string,
    commentId: string,
    input: ResolveStudioReviewComment,
  ) {
    return this.execute(() =>
      this.repository.resolveReviewComment(actorUserId, commentId, input));
  }

  reopenReviewComment(actorUserId: string, commentId: string) {
    return this.execute(() =>
      this.repository.reopenReviewComment(actorUserId, commentId));
  }

  listCompatibilityReports(actorUserId: string, projectId: string) {
    return this.execute(() =>
      this.repository.listCompatibilityReports(actorUserId, projectId));
  }

  createCompatibilityReport(
    actorUserId: string,
    projectId: string,
    input: CreateCompatibilityReport,
  ) {
    return this.execute(() =>
      this.repository.createCompatibilityReport(actorUserId, projectId, input));
  }

  approveCompatibilityReport(actorUserId: string, reportId: string) {
    return this.execute(() =>
      this.repository.approveCompatibilityReport(actorUserId, reportId));
  }
}
