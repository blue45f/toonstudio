import { Injectable } from "@nestjs/common";
import type { CompatibilityReport } from "@toonstudio/studio-format-gateway";

import type { StudioReviewPreviewSource, StudioReviewPreviewSubject } from "./studio-review-preview";
import type { StudioReviewPreviewCapture } from "./studio-review-preview-producer.contract";
import type {
  CommitStudioRevision,
  CreateCompatibilityReport,
  CreateStudioArtifact,
  CreateStudioConflictCopy,
  CreateStudioProjectGraph,
  CreateStudioReview,
  CreateStudioReviewComment,
  DecideStudioReview,
  RegisterStudioBlob,
  ResolveStudioReviewComment,
  RestoreStudioRevision,
} from "./studio-project-graph.dto";
import type {
  StudioProjectRecord,
  StudioRevisionCommitResponse,
  StudioRevisionConflictCopyResponse,
  StudioRevisionConflictDetail,
  StudioRevisionRecord,
} from "./studio-project-graph.records";
import {
  createArtifact,
  createProject,
  getProject,
  getProjectByWork,
  getRevisionConflict,
  listRevisions,
  registerBlob,
  type StudioProjectCreateResponse,
} from "./repository/project-artifact-store";
import { commitRevision, restoreRevision } from "./repository/revision-commit-restore";
import { createConflictCopy } from "./repository/revision-conflict-copy";
import {
  assignReviewers,
  createReview,
  decideReview,
  getReview,
  getReviewPreviewSource,
  listReviews,
  type StudioReviewRecord,
  type StudioReviewSummaryRecord,
} from "./repository/review-lifecycle";
import {
  createReviewComment,
  reopenReviewComment,
  resolveReviewComment,
} from "./repository/review-comments";
import {
  approveCompatibilityReport,
  createCompatibilityReportRecord,
  listCompatibilityReports,
} from "./repository/compatibility-reports";

export {
  assertAccess, projectAccess, resolveStudioDisplayName, STUDIO_UNKNOWN_AUTHOR_NAME, StudioBlobNotReadyError,
  StudioCompatibilityApprovalRequiredError, studioConflictCopyCommandId, studioConflictCopyMessage,
  StudioIdempotencyConflictError, studioIdempotencyKeyHash, StudioProjectForbiddenError,
  StudioProjectIdentityConflictError, StudioProjectNotFoundError, StudioRepositoryInvariantError, studioRequestHash,
  StudioRevisionConflictError, type StudioArtifactRecord, type StudioExternalFileBindingRecord,
  type StudioProjectAccess, type StudioProjectRecord, type StudioRevisionCommitResponse,
  type StudioRevisionConflictChange, type StudioRevisionConflictCopyResponse, type StudioRevisionConflictCurrent,
  type StudioRevisionConflictDetail, type StudioRevisionConflictDetailEntry, type StudioRevisionRecord,
} from "./studio-project-graph.records";
export { loadArtifactAccess, studioUnreadyBlobHashes } from "./studio-project-graph.access-queries";
export type { StudioReviewCommentRecord } from "./studio-review-comment-store";
export {
  StudioBlobMetadataConflictError,
  type StudioProjectCreateResponse,
} from "./repository/project-artifact-store";
export type {
  StudioReviewRecord,
  StudioReviewSummaryRecord,
} from "./repository/review-lifecycle";

@Injectable()
export class StudioProjectGraphRepository {
  async createProject(
    actorUserId: string,
    input: CreateStudioProjectGraph,
    idempotencyKey: string, capture?: StudioReviewPreviewCapture,
  ): Promise<StudioProjectCreateResponse> {
    return createProject(actorUserId, input, idempotencyKey, capture);
  }

  async createArtifact(
    actorUserId: string,
    projectId: string,
    input: CreateStudioArtifact,
    idempotencyKey: string, capture?: StudioReviewPreviewCapture,
  ): Promise<StudioProjectCreateResponse> {
    return createArtifact(actorUserId, projectId, input, idempotencyKey, capture);
  }

  async getProject(
    actorUserId: string,
    projectId: string,
  ): Promise<StudioProjectRecord> {
    return getProject(actorUserId, projectId);
  }

  async getProjectByWork(
    actorUserId: string,
    workId: string,
  ): Promise<StudioProjectRecord> {
    return getProjectByWork(actorUserId, workId);
  }

  async listRevisions(
    actorUserId: string,
    artifactId: string,
  ): Promise<readonly StudioRevisionRecord[]> {
    return listRevisions(actorUserId, artifactId);
  }

  async getRevisionConflict(
    actorUserId: string,
    artifactId: string,
    baseRevisionId: string,
    currentRevisionId: string,
  ): Promise<StudioRevisionConflictDetail> {
    return getRevisionConflict(actorUserId, artifactId, baseRevisionId, currentRevisionId);
  }

  async registerBlob(
    actorUserId: string,
    projectId: string,
    input: RegisterStudioBlob,
  ): Promise<{
    readonly hash: string;
    readonly malwareStatus: string;
    readonly formatStatus: string;
    readonly existing: boolean;
  }> {
    return registerBlob(actorUserId, projectId, input);
  }

  async commitRevision(
    actorUserId: string,
    artifactId: string,
    expectedHeadRevisionId: string,
    idempotencyKey: string,
    input: CommitStudioRevision,
  ): Promise<StudioRevisionCommitResponse> {
    return commitRevision(actorUserId, artifactId, expectedHeadRevisionId, idempotencyKey, input);
  }

  async restoreRevision(
    actorUserId: string,
    artifactId: string,
    targetRevisionId: string,
    expectedHeadRevisionId: string,
    idempotencyKey: string,
    input: RestoreStudioRevision,
  ): Promise<StudioRevisionCommitResponse> {
    return restoreRevision(actorUserId, artifactId, targetRevisionId, expectedHeadRevisionId, idempotencyKey, input);
  }

  /**
   * 충돌한 커밋 시도를 헤드를 움직이지 않는 사본으로 저장한다. 사본은 옛 기준에서
   * 갈라진 브랜치로 남고 listRevisions로 조회할 수 있다. commitRevision과 같은
   * 멱등 영수증·블롭 준비·범위 검사를 거치지만, 헤드 부모 규칙과 헤드 갱신은 적용하지 않는다.
   */
  async createConflictCopy(
    actorUserId: string,
    artifactId: string,
    idempotencyKey: string,
    input: CreateStudioConflictCopy,
  ): Promise<StudioRevisionConflictCopyResponse> {
    return createConflictCopy(actorUserId, artifactId, idempotencyKey, input);
  }

  async listReviews(
    actorUserId: string,
    artifactId: string,
  ): Promise<readonly StudioReviewSummaryRecord[]> {
    return listReviews(actorUserId, artifactId);
  }

  async getReview(
    actorUserId: string,
    reviewId: string,
  ): Promise<StudioReviewRecord> {
    return getReview(actorUserId, reviewId);
  }

  /** Reads only preview refs of the exact immutable review revision under current work access. */
  async getReviewPreviewSource(
    actorUserId: string,
    subject: StudioReviewPreviewSubject,
    cursor: string | null,
  ): Promise<StudioReviewPreviewSource> {
    return getReviewPreviewSource(actorUserId, subject, cursor);
  }

  async createReview(
    actorUserId: string,
    artifactId: string,
    input: CreateStudioReview,
  ): Promise<{
    readonly id: string;
    readonly artifactId: string;
    readonly revisionId: string;
    readonly title: string;
    readonly status: string;
    readonly reviewerIds: readonly string[];
    readonly createdAt: string;
  }> {
    return createReview(actorUserId, artifactId, input);
  }

  async createReviewComment(
    actorUserId: string,
    reviewId: string,
    input: CreateStudioReviewComment,
  ) {
    return createReviewComment(actorUserId, reviewId, input);
  }

  async assignReviewers(
    actorUserId: string, reviewId: string, input: { readonly reviewerIds: readonly string[] },
  ): Promise<{ readonly id: string; readonly reviewerIds: readonly string[] }> {
    return assignReviewers(actorUserId, reviewId, input);
  }

  async decideReview(
    actorUserId: string,
    reviewId: string,
    input: DecideStudioReview,
  ) {
    return decideReview(actorUserId, reviewId, input);
  }

  async resolveReviewComment(
    actorUserId: string,
    commentId: string,
    input: ResolveStudioReviewComment,
  ) {
    return resolveReviewComment(actorUserId, commentId, input);
  }

  async reopenReviewComment(
    actorUserId: string,
    commentId: string,
  ) {
    return reopenReviewComment(actorUserId, commentId);
  }

  async listCompatibilityReports(
    actorUserId: string,
    projectId: string,
  ): Promise<readonly CompatibilityReport[]> {
    return listCompatibilityReports(actorUserId, projectId);
  }

  async createCompatibilityReport(
    actorUserId: string,
    projectId: string,
    input: CreateCompatibilityReport,
  ): Promise<CompatibilityReport> {
    return createCompatibilityReportRecord(actorUserId, projectId, input);
  }

  async approveCompatibilityReport(
    actorUserId: string,
    reportId: string,
  ): Promise<{
    readonly id: string;
    readonly approvedBy: string | null;
    readonly approvedAt: string | null;
  }> {
    return approveCompatibilityReport(actorUserId, reportId);
  }
}
