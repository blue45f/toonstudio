/**
 * Studio project graph 저장소의 검수 댓글 작성·해결·재오픈 트랜잭션 연산.
 */
import {
  canonicalJson, reviewAnchorSchema, reviewPenStrokesSchema, scopeContains, scopeRefSchema,
} from "@toonstudio/studio-project-model";

import { dbPool } from "../../../platform/database";
import { loadStudioReviewResolutionCaptures } from "../studio-review-capture-attestation";
import {
  sameStudioReviewCommentMutation, validateStudioReviewCommentSource,
  type StudioReviewCommentRecord, type StudioReviewExistingCommentRow,
} from "../studio-review-comment-store";
import type {
  CreateStudioReviewComment,
  ResolveStudioReviewComment,
} from "../studio-project-graph.dto";
import {
  assertAccess, mapPostgresError, StudioIdempotencyConflictError,
  StudioProjectForbiddenError, StudioProjectNotFoundError, StudioRepositoryInvariantError, toIso,
} from "../studio-project-graph.records";
import { loadArtifactAccess } from "../studio-project-graph.access-queries";
import type { StudioReviewSummaryRecord } from "./review-lifecycle";

export async function createReviewComment(
  actorUserId: string,
  reviewId: string,
  input: CreateStudioReviewComment,
) {
  const anchor = reviewAnchorSchema.parse(input.anchor);
  const strokes = reviewPenStrokesSchema.parse(input.strokes ?? []);
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const reviewResult = await client.query<{
      artifactId: string;
      revisionId: string;
      status: StudioReviewSummaryRecord["status"];
    }>(
      `SELECT "artifactId", "revisionId", status
       FROM studio_review WHERE id = $1 FOR UPDATE`,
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
    assertAccess(accessResult.access, "comment");
    if (
      anchor.artifactId !== review.artifactId
      || anchor.revisionId !== review.revisionId
    ) {
      throw new StudioRepositoryInvariantError(
        "review_anchor_mismatch",
        "comment anchor must target the frozen review artifact and revision",
      );
    }
    const artifactScope = scopeRefSchema.safeParse(accessResult.row.projectScope);
    if (!artifactScope.success || !scopeContains(artifactScope.data, anchor.scope)
      || (anchor.source && canonicalJson(artifactScope.data) !== canonicalJson(anchor.scope))) {
      throw new StudioRepositoryInvariantError(
        "review_anchor_scope_mismatch",
        "comment scope must stay inside the reviewed artifact scope; authoring coordinates do not create graph scope identities",
      );
    }
    const existing = await client.query<StudioReviewExistingCommentRow>(
      `SELECT comment."reviewId", comment."authorUserId", comment.body, comment.severity, comment.anchor, comment.strokes, comment."createdAt",
         (comment."dueAt" IS NOT DISTINCT FROM $2::timestamptz) AS "dueAtMatches",
         ARRAY(SELECT assignee."assigneeUserId" FROM studio_review_comment_assignee assignee
           WHERE assignee."commentId" = comment.id ORDER BY assignee."assigneeUserId") AS "assigneeIds"
       FROM studio_review_comment comment WHERE comment.id = $1`,
      [input.id, input.dueAt ?? null],
    );
    const current = existing.rows[0];
    if (current) {
      if (!sameStudioReviewCommentMutation(current, actorUserId, reviewId, input, anchor, strokes)) {
        throw new StudioIdempotencyConflictError();
      }
      await client.query("COMMIT");
      return {
        id: input.id,
        reviewId,
        status: "open" as const,
        anchor: current.anchor,
        strokes: reviewPenStrokesSchema.parse(current.strokes),
        createdAt: toIso(current.createdAt),
      };
    }
    if (!["open", "changes-requested"].includes(review.status)) {
      throw new StudioRepositoryInvariantError(
        "review_already_decided",
        "new comments cannot change a terminal review",
      );
    }
    const sourceValidity = await validateStudioReviewCommentSource(client, {
      workId: accessResult.row.workId, projectId: accessResult.row.projectId,
      artifactId: review.artifactId, reviewId, revisionId: review.revisionId,
    }, anchor, strokes);
    if (sourceValidity !== "valid") throw new StudioRepositoryInvariantError(
      sourceValidity === "anchor-mismatch" ? "review_source_anchor_mismatch" : "review_pen_strokes_mismatch",
      "댓글 좌표와 펜 획은 불변 저장 원고의 페이지와 선택 영역 안에 있어야 해요.");
    if (input.assigneeIds.length > 0) {
      const assigneeAccess = await client.query<{ id: string }>(
        `SELECT candidate.id
         FROM unnest($1::text[]) AS candidate(id)
         WHERE candidate.id = $2
            OR EXISTS (
              SELECT 1
              FROM creator_work_collaborator membership
              WHERE membership."workId" = $3
                AND membership."userId" = candidate.id
                AND membership.status = 'active'
                AND membership.role IN ('admin', 'editor')
            )`,
        [
          input.assigneeIds,
          accessResult.row.ownerUserId,
          accessResult.row.workId,
        ],
      );
      if (assigneeAccess.rows.length !== input.assigneeIds.length) {
        throw new StudioRepositoryInvariantError(
          "assignee_edit_access_missing",
          "every assignee must have edit access to the project",
        );
      }
    }

    const inserted = await client.query<{ createdAt: Date }>(
      `INSERT INTO studio_review_comment (
         id, "reviewId", "authorUserId", anchor, body, severity, status, "dueAt", strokes
       ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'open', $7, $8::jsonb)
       RETURNING "createdAt"`,
      [
        input.id,
        reviewId,
        actorUserId,
        JSON.stringify(anchor),
        input.body,
        input.severity,
        input.dueAt ?? null,
        JSON.stringify(strokes),
      ],
    );
    for (const assigneeId of input.assigneeIds) {
      await client.query(
        `INSERT INTO studio_review_comment_assignee (
           "commentId", "assigneeUserId"
         ) VALUES ($1, $2)`,
        [input.id, assigneeId],
      );
    }
    await client.query("COMMIT");
    return {
      id: input.id,
      reviewId,
      status: "open" as const,
      anchor,
      strokes,
      createdAt: toIso(inserted.rows[0]!.createdAt),
    };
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


export async function resolveReviewComment(
  actorUserId: string,
  commentId: string,
  input: ResolveStudioReviewComment,
) {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    // Every comment mutation takes the review lock first, matching decisions and creation.
    // Otherwise reopening a required note can race approval and alter decided history.
    const reviewResult = await client.query<{ status: StudioReviewSummaryRecord["status"]; revisionId: string }>(
      `SELECT review.status, review."revisionId" AS "revisionId" FROM studio_review review
       JOIN studio_review_comment comment ON comment."reviewId" = review.id
       WHERE comment.id = $1 FOR UPDATE OF review`,
      [commentId],
    );
    const review = reviewResult.rows[0];
    if (!review) throw new StudioProjectNotFoundError("comment");
    const commentResult = await client.query<{
      id: string;
      artifactId: string;
      reviewId: string;
      status: StudioReviewCommentRecord["status"];
      resolutionRevisionId: string | null;
      resolvedBy: string | null;
      updatedAt: Date;
    }>(
      `SELECT comment.id,
              review."artifactId" AS "artifactId",
              review.id AS "reviewId",
              comment.status,
              comment."resolutionRevisionId" AS "resolutionRevisionId",
              comment."resolvedBy" AS "resolvedBy",
              comment."updatedAt" AS "updatedAt"
       FROM studio_review_comment comment
       JOIN studio_review review ON review.id = comment."reviewId"
       WHERE comment.id = $1
       FOR UPDATE OF comment`,
      [commentId],
    );
    const comment = commentResult.rows[0];
    if (!comment) throw new StudioProjectNotFoundError("comment");
    const accessResult = await loadArtifactAccess(client, actorUserId, comment.artifactId);
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "edit");
    if (input.resolutionSourceRef) {
      const reference = input.resolutionSourceRef;
      const captures = await loadStudioReviewResolutionCaptures(client, comment.artifactId, [comment.reviewId, reference.reviewId]);
      const original = captures.find((capture) => capture?.subject.reviewId === comment.reviewId);
      const replacement = captures.find((capture) => capture?.subject.reviewId === reference.reviewId);
      // This proof is checked even for a no-op retry: a matching old resolution
      // cannot turn an invented capture pin into a successful verified response.
      if (captures.length !== 2 || !original || !replacement
        || canonicalJson(replacement.subject) !== canonicalJson(reference)
        || original.subject.workId !== accessResult.row.workId || original.subject.projectId !== accessResult.row.projectId
        || replacement.subject.workId !== original.subject.workId || replacement.subject.projectId !== original.subject.projectId
        || replacement.subject.revisionId === original.subject.revisionId
        || replacement.submissionId !== input.resolutionRevisionId
        || replacement.sourceServerRevision <= original.sourceServerRevision || replacement.sequence <= original.sequence) {
        throw new StudioRepositoryInvariantError("review_resolution_source_mismatch",
          "resolution source must be a server-attested subsequent saved capture and its exact submission parent");
      }
    }
    if (
      ["resolved", "dismissed"].includes(comment.status)
      && comment.status === input.status
      && comment.resolutionRevisionId === input.resolutionRevisionId
    ) {
      await client.query("COMMIT");
      return {
        id: comment.id,
        status: comment.status,
        resolutionRevisionId: comment.resolutionRevisionId,
        resolvedBy: comment.resolvedBy,
        updatedAt: toIso(comment.updatedAt),
      };
    }
    if (!["open", "changes-requested"].includes(review.status)) {
      throw new StudioRepositoryInvariantError("review_already_decided", "comment resolutions cannot change a terminal review");
    }
    if (["resolved", "dismissed"].includes(comment.status)) {
      throw new StudioRepositoryInvariantError("review_comment_already_resolved", "reopen a resolved comment before changing its resolution");
    }
    const resolution = await client.query<{ kind: string; isReviewAncestor: boolean }>(
      `WITH RECURSIVE ancestors(id) AS (
         SELECT $3::text
         UNION
         SELECT parent."parentRevisionId" FROM studio_revision_parent parent
         JOIN ancestors ON parent."revisionId" = ancestors.id
       )
       SELECT revision.kind, EXISTS(SELECT 1 FROM ancestors WHERE id = $1) AS "isReviewAncestor"
       FROM studio_revision revision WHERE revision.id = $1 AND revision."artifactId" = $2`,
      [input.resolutionRevisionId, comment.artifactId, review.revisionId],
    );
    const resolutionRow = resolution.rows[0];
    if (!resolutionRow) throw new StudioProjectNotFoundError("revision");
    if (resolutionRow.isReviewAncestor) {
      throw new StudioRepositoryInvariantError("review_resolution_source_mismatch", "resolution revision cannot equal or precede the reviewed revision");
    }
    if (!["autosave", "checkpoint", "submission", "approved"].includes(resolutionRow.kind)) {
      throw new StudioRepositoryInvariantError("review_resolution_revision_kind", "a comment resolution must point to an editable or approved revision");
    }
    const updated = await client.query<{
      status: StudioReviewCommentRecord["status"];
      resolutionRevisionId: string;
      resolvedBy: string;
      updatedAt: Date;
    }>(
      `UPDATE studio_review_comment
       SET status = $2,
           "resolutionRevisionId" = $3,
           "resolvedBy" = $4,
           "updatedAt" = GREATEST(statement_timestamp(), "createdAt", "updatedAt")
       WHERE id = $1
       RETURNING status,
                 "resolutionRevisionId" AS "resolutionRevisionId",
                 "resolvedBy" AS "resolvedBy",
                 "updatedAt" AS "updatedAt"`,
      [commentId, input.status, input.resolutionRevisionId, actorUserId],
    );
    const value = updated.rows[0]!;
    await client.query("COMMIT");
    return {
      id: commentId,
      status: value.status,
      resolutionRevisionId: value.resolutionRevisionId,
      resolvedBy: value.resolvedBy,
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


export async function reopenReviewComment(
  actorUserId: string,
  commentId: string,
) {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const reviewResult = await client.query<{ status: StudioReviewSummaryRecord["status"] }>(
      `SELECT review.status FROM studio_review review
       JOIN studio_review_comment comment ON comment."reviewId" = review.id
       WHERE comment.id = $1 FOR UPDATE OF review`,
      [commentId],
    );
    const review = reviewResult.rows[0];
    if (!review) throw new StudioProjectNotFoundError("comment");
    const commentResult = await client.query<{
      id: string;
      artifactId: string;
      status: StudioReviewCommentRecord["status"];
      updatedAt: Date;
    }>(
      `SELECT comment.id,
              review."artifactId" AS "artifactId",
              comment.status,
              comment."updatedAt" AS "updatedAt"
       FROM studio_review_comment comment
       JOIN studio_review review ON review.id = comment."reviewId"
       WHERE comment.id = $1
       FOR UPDATE OF comment`,
      [commentId],
    );
    const comment = commentResult.rows[0];
    if (!comment) throw new StudioProjectNotFoundError("comment");
    const accessResult = await loadArtifactAccess(
      client,
      actorUserId,
      comment.artifactId,
    );
    if (!accessResult) throw new StudioProjectNotFoundError("artifact");
    assertAccess(accessResult.access, "edit");
    if (["open", "reopened"].includes(comment.status)) {
      await client.query("COMMIT");
      return {
        id: comment.id,
        status: comment.status,
        resolutionRevisionId: null,
        resolvedBy: null,
        updatedAt: toIso(comment.updatedAt),
      };
    }
    if (!["open", "changes-requested"].includes(review.status)) {
      throw new StudioRepositoryInvariantError(
        "review_already_decided",
        "reopening comments cannot change a terminal review",
      );
    }
    const updated = await client.query<{ updatedAt: Date }>(
      `UPDATE studio_review_comment
       SET status = 'reopened',
           "resolutionRevisionId" = NULL,
           "resolvedBy" = NULL,
           "updatedAt" = GREATEST(statement_timestamp(), "createdAt", "updatedAt")
       WHERE id = $1
       RETURNING "updatedAt"`,
      [commentId],
    );
    await client.query("COMMIT");
    return {
      id: commentId,
      status: "reopened" as const,
      resolutionRevisionId: null,
      resolvedBy: null,
      updatedAt: toIso(updated.rows[0]!.updatedAt),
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

