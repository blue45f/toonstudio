/**
 * Studio project graph 저장소의 검수(Review) 조회·생성·검수자 지정·결정 연산.
 */
import { canonicalJson } from "@toonstudio/studio-project-model";

import { dbPool } from "../../../platform/database";
import {
  assertActiveProjectReviewers, assertReviewPolicyApproval, hasPeerDesignatedReviewer,
  upsertStudioReviewReviewers,
} from "../studio-review-policy-store";
import {
  STUDIO_REVIEW_PREVIEW_PAGE_SIZE, type StudioReviewPreviewBlobRow,
  type StudioReviewPreviewSource, type StudioReviewPreviewSubject,
} from "../studio-review-preview";
import { studioReviewMappingsFromOperation } from "../studio-review-source-map";
import { attachStudioReviewCaptureSources } from "../studio-review-capture-source-revision";
import type { StudioReviewAttestedSourceRevision } from "../studio-review-preview-producer.contract";
import {
  mapStudioReviewComment, type StudioReviewCommentRecord, type StudioReviewCommentRow,
} from "../studio-review-comment-store";
import type { CreateStudioReview, DecideStudioReview } from "../studio-project-graph.dto";
import {
  assertAccess, mapPostgresError, StudioIdempotencyConflictError,
  StudioProjectForbiddenError, StudioProjectNotFoundError, StudioRepositoryInvariantError, toIso,
} from "../studio-project-graph.records";
import { loadArtifactAccess } from "../studio-project-graph.access-queries";

export interface StudioReviewSummaryRecord {
  readonly id: string;
  readonly artifactId: string;
  readonly revisionId: string;
  readonly requestedBy: string | null;
  readonly title: string;
  readonly status: "open" | "changes-requested" | "approved" | "rejected" | "cancelled";
  readonly decidedAt: string | null;
  readonly decidedBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly reviewerIds: readonly string[];
  readonly openRequiredCommentCount: number;
  readonly sourceRevision?: StudioReviewAttestedSourceRevision;
}
export interface StudioReviewRecord extends StudioReviewSummaryRecord {
  readonly comments: readonly StudioReviewCommentRecord[];
}

interface StudioReviewSummaryRow {
  id: string;
  artifactId: string;
  revisionId: string;
  requestedBy: string | null;
  title: string;
  status: StudioReviewSummaryRecord["status"];
  decidedAt: Date | null;
  decidedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  reviewerIds: string[];
  openRequiredCommentCount: number | string;
}

function mapStudioReviewSummary(
  row: StudioReviewSummaryRow,
): StudioReviewSummaryRecord {
  return Object.freeze({
    id: row.id,
    artifactId: row.artifactId,
    revisionId: row.revisionId,
    requestedBy: row.requestedBy,
    title: row.title,
    status: row.status,
    decidedAt: row.decidedAt ? toIso(row.decidedAt) : null,
    decidedBy: row.decidedBy,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
    reviewerIds: Object.freeze([...row.reviewerIds]),
    openRequiredCommentCount: Number(row.openRequiredCommentCount),
  });
}

export async function listReviews(
  actorUserId: string,
  artifactId: string,
): Promise<readonly StudioReviewSummaryRecord[]> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadArtifactAccess(
      client,
      actorUserId,
      artifactId,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "view");
    const result = await client.query<StudioReviewSummaryRow>(
      `SELECT
         review.id,
         review."artifactId" AS "artifactId",
         review."revisionId" AS "revisionId",
         review."requestedBy" AS "requestedBy",
         review.title,
         review.status,
         review."decidedAt" AS "decidedAt",
         review."decidedBy" AS "decidedBy",
         review."createdAt" AS "createdAt",
         review."updatedAt" AS "updatedAt",
         COALESCE(
           array_agg(DISTINCT reviewer."reviewerUserId")
             FILTER (WHERE reviewer."reviewerUserId" IS NOT NULL),
           ARRAY[]::text[]
         ) AS "reviewerIds",
         COUNT(DISTINCT comment.id) FILTER (
           WHERE comment.severity = 'required'
             AND comment.status IN ('open', 'reopened')
         )::integer AS "openRequiredCommentCount"
       FROM studio_review review
       LEFT JOIN studio_review_reviewer reviewer
         ON reviewer."reviewId" = review.id
       LEFT JOIN studio_review_comment comment
         ON comment."reviewId" = review.id
       WHERE review."artifactId" = $1
       GROUP BY review.id
       ORDER BY review."createdAt" DESC, review.id`,
      [artifactId],
    );
    return await attachStudioReviewCaptureSources(client, artifactId, result.rows.map(mapStudioReviewSummary));
  } finally {
    client.release();
  }
}


export async function getReview(
  actorUserId: string,
  reviewId: string,
): Promise<StudioReviewRecord> {
  const client = await dbPool.connect();
  try {
    const summaryResult = await client.query<StudioReviewSummaryRow>(
      `SELECT
         review.id,
         review."artifactId" AS "artifactId",
         review."revisionId" AS "revisionId",
         review."requestedBy" AS "requestedBy",
         review.title,
         review.status,
         review."decidedAt" AS "decidedAt",
         review."decidedBy" AS "decidedBy",
         review."createdAt" AS "createdAt",
         review."updatedAt" AS "updatedAt",
         COALESCE(
           array_agg(DISTINCT reviewer."reviewerUserId")
             FILTER (WHERE reviewer."reviewerUserId" IS NOT NULL),
           ARRAY[]::text[]
         ) AS "reviewerIds",
         COUNT(DISTINCT comment.id) FILTER (
           WHERE comment.severity = 'required'
             AND comment.status IN ('open', 'reopened')
         )::integer AS "openRequiredCommentCount"
       FROM studio_review review
       LEFT JOIN studio_review_reviewer reviewer
         ON reviewer."reviewId" = review.id
       LEFT JOIN studio_review_comment comment
         ON comment."reviewId" = review.id
       WHERE review.id = $1
       GROUP BY review.id`,
      [reviewId],
    );
    const summaryRow = summaryResult.rows[0];
    if (!summaryRow) throw new StudioProjectNotFoundError("review");
    const accessResult = await loadArtifactAccess(
      client,
      actorUserId,
      summaryRow.artifactId,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "view");
    const comments = await client.query<StudioReviewCommentRow>(
      `SELECT
         comment.id,
         comment."reviewId" AS "reviewId",
         comment."authorUserId" AS "authorUserId",
         comment.anchor,
         comment.strokes,
         comment.body,
         comment.severity,
         comment.status,
         comment."dueAt" AS "dueAt",
         comment."resolutionRevisionId" AS "resolutionRevisionId",
         comment."resolvedBy" AS "resolvedBy",
         comment."createdAt" AS "createdAt",
         comment."updatedAt" AS "updatedAt",
         COALESCE(
           array_agg(DISTINCT assignee."assigneeUserId")
             FILTER (WHERE assignee."assigneeUserId" IS NOT NULL),
           ARRAY[]::text[]
         ) AS "assigneeIds"
       FROM studio_review_comment comment
       LEFT JOIN studio_review_comment_assignee assignee
         ON assignee."commentId" = comment.id
       WHERE comment."reviewId" = $1
       GROUP BY comment.id
       ORDER BY comment."createdAt", comment.id`,
      [reviewId],
    );
    return Object.freeze({
      ...mapStudioReviewSummary(summaryRow),
      comments: Object.freeze(comments.rows.map(mapStudioReviewComment)),
    });
  } finally {
    client.release();
  }
}


/** Reads only preview refs of the exact immutable review revision under current work access. */
export async function getReviewPreviewSource(
  actorUserId: string,
  subject: StudioReviewPreviewSubject,
  cursor: string | null,
): Promise<StudioReviewPreviewSource> {
  const client = await dbPool.connect();
  try {
    const accessResult = await loadArtifactAccess(client, actorUserId, subject.artifactId);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "view");
    const binding = await client.query<{
      projectId: string; workId: string; artifactId: string; revisionId: string;
      rootGraphHash: string; kind: string; status: string; captureOperation?: unknown; captureReceipt?: unknown;
    }>(
      `SELECT artifact."projectId" AS "projectId", project."workId" AS "workId",
              review."artifactId" AS "artifactId", review."revisionId" AS "revisionId",
              revision."rootGraphHash" AS "rootGraphHash", revision.kind, review.status,
              capture.operation AS "captureOperation", captured.receipt AS "captureReceipt"
       FROM studio_review review
       JOIN studio_revision revision ON revision.id = review."revisionId"
         AND revision."artifactId" = review."artifactId"
       JOIN studio_artifact artifact ON artifact.id = review."artifactId"
       JOIN studio_project_graph project ON project.id = artifact."projectId"
       LEFT JOIN studio_operation capture ON capture."artifactId" = revision."artifactId"
         AND capture."resultRevisionId" = revision.id AND capture.sequence = revision."operationLast"
         AND revision."operationFirst" = revision."operationLast" AND capture."commandType" = 'review.snapshot-create'
       LEFT JOIN LATERAL (SELECT jsonb_build_object('actorUserId', receipt."actorUserId", 'idempotencyKeyHash', receipt."idempotencyKeyHash", 'response', receipt.response) AS receipt
         FROM studio_mutation_receipt receipt WHERE receipt."artifactId"=revision."artifactId" AND receipt."resultRevisionId"=revision.id
           AND receipt.response->>'status'='completed' AND receipt.response->'subject'->>'reviewId'=review.id LIMIT 1) captured ON true
       WHERE review.id = $1 AND review."artifactId" = $2`,
      [subject.reviewId, subject.artifactId],
    );
    const row = binding.rows[0];
    if (!row) throw new StudioProjectNotFoundError("review");
    if (row.projectId !== subject.projectId || row.workId !== subject.workId
      || row.artifactId !== subject.artifactId || row.revisionId !== subject.revisionId
      || row.rootGraphHash !== subject.rootGraphHash || row.kind !== "review-snapshot") {
      throw new StudioRepositoryInvariantError("review_preview_version_mismatch", "Pinned review identity changed");
    }
    // Decisions close invitation/approval actions, not access to this immutable historical
    // snapshot. Current work ACL above remains the visibility authority for every status.
    const [afterOrdinal, afterHash] = cursor?.split(".") ?? ["-1", ""];
    const blobs = await client.query<StudioReviewPreviewBlobRow>(
      `SELECT blob.hash, ref.ordinal, blob.size, blob."mediaType" AS "mediaType",
              blob."objectKey" AS "objectKey", blob."encryptionMetadata" AS "encryptionMetadata",
              blob."malwareStatus" AS "malwareStatus", blob."formatStatus" AS "formatStatus",
              owned.identity AS "workStorageObject"
       FROM studio_revision_blob ref
       JOIN studio_blob blob ON blob.hash = ref."blobHash"
       LEFT JOIN LATERAL (
         SELECT jsonb_build_object(
           'contractVersion', object."contractVersion", 'providerId', object."providerId",
           'purpose', object.purpose, 'digest', object.digest, 'objectPath', object."objectPath",
           'byteLength', object."byteLength", 'contentType', object."contentType"
         ) AS identity
         FROM creator_work_asset_storage_reference ownership
         JOIN creator_asset_storage_object object ON object.purpose = ownership.purpose
           AND object.digest = ownership."objectDigest"
         WHERE ownership."workId" = $5 AND ownership.purpose = 'derived'
           AND ownership."objectDigest" = 'sha256:' || blob.hash
           AND ownership.state = 'active' AND object.state = 'active'
         LIMIT 1
       ) owned ON true
       WHERE ref."revisionId" = $1 AND ref.role = 'preview'
         AND (ref.ordinal, blob.hash) > ($2::integer, $3::text)
       ORDER BY ref.ordinal, blob.hash LIMIT $4`,
      [subject.revisionId, Number(afterOrdinal), afterHash, STUDIO_REVIEW_PREVIEW_PAGE_SIZE + 1, subject.workId],
    );
    const page = blobs.rows.slice(0, STUDIO_REVIEW_PREVIEW_PAGE_SIZE);
    const last = page[page.length - 1];
    return { subject: { ...subject }, blobs: page,
      pageMappings: studioReviewMappingsFromOperation(row.captureOperation, subject, page, row.captureReceipt),
      nextCursor: blobs.rows.length > STUDIO_REVIEW_PREVIEW_PAGE_SIZE && last ? `${last.ordinal}.${last.hash}` : null };
  } finally { client.release(); }
}


export async function createReview(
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
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const accessResult = await loadArtifactAccess(client, actorUserId, artifactId, true);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "edit");

    const existing = await client.query<{
      id: string;
      artifactId: string;
      revisionId: string;
      title: string;
      status: string;
      reviewerIds: string[];
      createdAt: Date;
    }>(
      `SELECT review.id, review."artifactId", review."revisionId", review.title,
              review.status, review."createdAt",
              COALESCE(jsonb_agg(reviewer."reviewerUserId" ORDER BY reviewer."reviewerUserId")
                FILTER (WHERE reviewer."reviewerUserId" IS NOT NULL), '[]'::jsonb) AS "reviewerIds"
       FROM studio_review review
       LEFT JOIN studio_review_reviewer reviewer ON reviewer."reviewId" = review.id
       WHERE review.id = $1
       GROUP BY review.id`,
      [input.id],
    );
    const current = existing.rows[0];
    if (current) {
      const same = current.artifactId === artifactId
        && current.revisionId === input.revisionId
        && current.title === input.title
        && canonicalJson([...current.reviewerIds].sort())
          === canonicalJson([...input.reviewerIds].sort());
      if (!same) throw new StudioIdempotencyConflictError();
      await client.query("COMMIT");
      return { ...current, createdAt: toIso(current.createdAt) };
    }
    const revision = await client.query<{ kind: string }>(
      `SELECT kind FROM studio_revision
       WHERE id = $1 AND "artifactId" = $2`,
      [input.revisionId, artifactId],
    );
    if (!revision.rows[0]) throw new StudioProjectNotFoundError("revision");
    if (revision.rows[0].kind !== "review-snapshot") {
      throw new StudioRepositoryInvariantError(
        "review_revision_kind",
        "review must reference a review-snapshot revision",
      );
    }

    const hasReviewerAccess = await assertActiveProjectReviewers(
      client, input.reviewerIds, accessResult.row.ownerUserId, accessResult.row.workId,
    );
    if (!hasReviewerAccess) {
      throw new StudioRepositoryInvariantError("reviewer_access_missing", "every reviewer must have active access to the project");
    }
    const inserted = await client.query<{ createdAt: Date }>(
      `INSERT INTO studio_review (id, "artifactId", "revisionId", "requestedBy", title, status)
       VALUES ($1, $2, $3, $4, $5, 'open') RETURNING "createdAt"`,
      [input.id, artifactId, input.revisionId, actorUserId, input.title],
    );
    await upsertStudioReviewReviewers(client, input.id, input.reviewerIds);
    await client.query("COMMIT");
    return { id: input.id, artifactId, revisionId: input.revisionId, title: input.title,
      status: "open", reviewerIds: input.reviewerIds, createdAt: toIso(inserted.rows[0]!.createdAt) };
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
      || error instanceof StudioIdempotencyConflictError
      || error instanceof StudioRepositoryInvariantError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}

export async function assignReviewers(
  actorUserId: string, reviewId: string, input: { readonly reviewerIds: readonly string[] },
): Promise<{ readonly id: string; readonly reviewerIds: readonly string[] }> {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const reviewResult = await client.query<{ id: string; artifactId: string; status: StudioReviewSummaryRecord["status"] }>(
      `SELECT id, "artifactId", status FROM studio_review WHERE id = $1 FOR UPDATE`, [reviewId],
    );
    const review = reviewResult.rows[0];
    if (!review) throw new StudioProjectNotFoundError("review");
    const accessResult = await loadArtifactAccess(client, actorUserId, review.artifactId, true);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "manage");
    if (!["open", "changes-requested"].includes(review.status)) {
      throw new StudioRepositoryInvariantError("review_already_decided", "cannot assign reviewers after a terminal review decision");
    }
    if (!(await assertActiveProjectReviewers(client, input.reviewerIds, accessResult.row.ownerUserId, accessResult.row.workId))) {
      throw new StudioRepositoryInvariantError("reviewer_access_missing", "every reviewer must have active access to the project");
    }
    const reviewerIds = await upsertStudioReviewReviewers(client, reviewId, input.reviewerIds);
    await client.query("COMMIT");
    return { id: reviewId, reviewerIds };
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}


export async function decideReview(
  actorUserId: string,
  reviewId: string,
  input: DecideStudioReview,
) {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const reviewResult = await client.query<{
      id: string;
      artifactId: string;
      requestedBy: string | null;
      status: StudioReviewSummaryRecord["status"];
      decidedAt: Date | null;
      decidedBy: string | null;
      updatedAt: Date;
    }>(
      `SELECT id, "artifactId", "requestedBy", status,
              "decidedAt", "decidedBy", "updatedAt"
       FROM studio_review
       WHERE id = $1
       FOR UPDATE`,
      [reviewId],
    );
    const review = reviewResult.rows[0];
    if (!review) throw new StudioProjectNotFoundError("review");
    const accessResult = await loadArtifactAccess(
      client,
      actorUserId,
      review.artifactId,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "view");
    const reviewer = await client.query<{ allowed: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM studio_review_reviewer
         WHERE "reviewId" = $1 AND "reviewerUserId" = $2
       ) AS allowed`,
      [reviewId, actorUserId],
    );
    const canManage = accessResult.access.manageMembers;
    const canCancel = canManage || review.requestedBy === actorUserId;
    const canDecide = canManage || reviewer.rows[0]?.allowed === true;
    if (input.status === "cancelled" ? !canCancel : !canDecide) {
      throw new StudioProjectForbiddenError("manage");
    }

    if (["approved", "rejected", "cancelled"].includes(review.status)) {
      if (review.status !== input.status) {
        throw new StudioRepositoryInvariantError(
          "review_already_decided",
          "a terminal review decision cannot be replaced",
        );
      }
      await client.query("COMMIT");
      return {
        id: review.id,
        status: review.status,
        decidedAt: review.decidedAt ? toIso(review.decidedAt) : null,
        decidedBy: review.decidedBy,
        updatedAt: toIso(review.updatedAt),
      };
    }
    if (input.status === "approved") {
      if (review.requestedBy === actorUserId && await hasPeerDesignatedReviewer(client, reviewId, actorUserId)) {
        throw new StudioProjectForbiddenError("manage");
      }
      await assertReviewPolicyApproval(client, reviewId, actorUserId, input.policyExpectation);
      const blocking = await client.query<{ count: number | string }>(
        `SELECT COUNT(*)::integer AS count
         FROM studio_review_comment
         WHERE "reviewId" = $1
           AND severity = 'required'
           AND status IN ('open', 'reopened')`,
        [reviewId],
      );
      if (Number(blocking.rows[0]?.count ?? 0) > 0) {
        throw new StudioRepositoryInvariantError(
          "required_review_comments_open",
          "required review comments must be resolved before approval",
        );
      }
    }

    // Preserve exact database time even after a row-lock wait or clock correction.
    const terminal = input.status !== "changes-requested";
    const updated = await client.query<{
      status: StudioReviewSummaryRecord["status"];
      decidedAt: Date | null;
      decidedBy: string | null;
      updatedAt: Date;
    }>(
      `UPDATE studio_review
       SET status = $2,
           "decidedAt" = CASE WHEN $3 THEN GREATEST(statement_timestamp(), "createdAt", "updatedAt") ELSE NULL END,
           "decidedBy" = CASE WHEN $3 THEN $4 ELSE NULL END,
           "updatedAt" = GREATEST(statement_timestamp(), "createdAt", "updatedAt")
       WHERE id = $1
       RETURNING status, "decidedAt", "decidedBy", "updatedAt"`,
      [reviewId, input.status, terminal, actorUserId],
    );
    const value = updated.rows[0]!;
    await client.query("COMMIT");
    return {
      id: reviewId,
      status: value.status,
      decidedAt: value.decidedAt ? toIso(value.decidedAt) : null,
      decidedBy: value.decidedBy,
      updatedAt: toIso(value.updatedAt),
    };
  } catch (error) {
    await client.query("ROLLBACK");
    if (
      error instanceof StudioProjectNotFoundError
      || error instanceof StudioProjectForbiddenError
      || error instanceof StudioRepositoryInvariantError
    ) {
      throw error;
    }
    mapPostgresError(error);
  } finally {
    client.release();
  }
}

