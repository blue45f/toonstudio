#![forbid(unsafe_code)]
//! `0064` + `0116` 검수(`studio_review*`) 및 펜 획 댓글(`studio_review_comment`) 저장소.
//! `0082`+`0083` 리뷰 정책과 `0064` 호환성 리포트 API는 `review_policy_and_compat`에서 재수출한다.

use std::collections::BTreeSet;

use deadpool_postgres::Transaction;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub use super::review_policy_and_compat::{
    apply_review_policy_command, approve_compatibility_report, create_compatibility_report,
    get_compatibility_report, get_review_policy, list_compatibility_reports,
    list_review_policy_history, CreateCompatReportInput, ReviewPolicyCommandInput,
    StudioCompatibilityReportListItem, StudioCompatibilityReportRecord,
    StudioReviewPolicyHistoryPage, StudioReviewPolicyRecord, StudioReviewPolicyVote,
    MAX_POLICY_DEFINITION_BYTES, MAX_POLICY_EVENTS_PER_REVIEW,
};
use super::access_and_core::check_artifact_access_ro;
use super::{
    assert_generic_artifact_id, decode_err, json_byte_len, json_has_exact_keys, map_graph_pg_error,
    require_bounded_text, require_id, require_optional_id, require_timestamptz_text,
    require_user_401, resolve_collaboration_access, CollaborationAccess, FORBIDDEN_MSG,
    INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_STROKES: usize = 50;
pub const MAX_STROKE_BYTES: usize = 2_097_152;
pub const MAX_POINTS_PER_STROKE: usize = 500;
pub const MAX_TOTAL_STROKE_POINTS: usize = 25_000;
pub const MAX_REVIEWERS_PER_REVIEW: usize = 64;

const REVIEW_STATUSES: [&str; 5] = ["open", "changes-requested", "approved", "rejected", "cancelled"];
const COMMENT_SEVERITIES: [&str; 3] = ["required", "recommended", "note"];
const COMMENT_STATUSES: [&str; 4] = ["open", "resolved", "reopened", "dismissed"];

// 정규 잠금 순서(`"user"` -> `creator_work` -> `collaborator` -> `studio_project_graph` -> `studio_artifact` -> `studio_review`).
pub const LOCK_USERS_ORDERED_FOR_SHARE_SQL: &str =
    r#"SELECT id::text, status::text FROM "user" WHERE id = ANY($1::text[]) AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL ORDER BY id ASC FOR SHARE"#;
pub const LOCK_WORK_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text, "userId"::text FROM creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
pub const LOCK_COLLABORATORS_ORDERED_FOR_SHARE_SQL: &str =
    r#"SELECT "userId"::text, role::text, status::text FROM creator_work_collaborator WHERE "workId" = $1::text ORDER BY "userId" ASC FOR SHARE"#;
pub const LOCK_PROJECT_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text FROM studio_project_graph WHERE "workId" = $1::text FOR UPDATE"#;
pub const LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL: &str =
    r#"SELECT id::text FROM studio_artifact WHERE "projectId" = $1::text ORDER BY id ASC FOR UPDATE"#;
pub const LOCK_REVIEW_FOR_UPDATE_SQL: &str =
    r#"SELECT r.id::text, r."artifactId"::text, r."revisionId"::text, v."rootGraphHash"::text, r.status::text FROM studio_review r JOIN studio_revision v ON v.id = r."revisionId" WHERE r.id = $1::text FOR UPDATE OF r"#;

pub const REVIEW_LOCK_SEQUENCE_SQL: [&str; 6] = [
    LOCK_USERS_ORDERED_FOR_SHARE_SQL,
    LOCK_WORK_FOR_UPDATE_SQL,
    LOCK_COLLABORATORS_ORDERED_FOR_SHARE_SQL,
    LOCK_PROJECT_FOR_UPDATE_SQL,
    LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL,
    LOCK_REVIEW_FOR_UPDATE_SQL,
];

pub(crate) const RESOLVE_REVIEW_WORK_RO_SQL: &str =
    r#"SELECT p."workId"::text, r."artifactId"::text, array_agg(rr."reviewerUserId"::text ORDER BY rr."reviewerUserId") FILTER (WHERE rr."reviewerUserId" IS NOT NULL) FROM studio_review r JOIN studio_artifact a ON a.id = r."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL LEFT JOIN studio_review_reviewer rr ON rr."reviewId" = r.id WHERE r.id = $1::text GROUP BY p."workId", r."artifactId""#;
const LOCK_REVIEWERS_FOR_SHARE_SQL: &str =
    r#"SELECT "reviewerUserId"::text FROM studio_review_reviewer WHERE "reviewId" = $1::text ORDER BY "reviewerUserId" ASC FOR SHARE"#;
const LIST_REVIEWS_RO_SQL: &str =
    r#"SELECT r.id::text, r."artifactId"::text, r."revisionId"::text, r."requestedBy"::text, r.title::text, r.status::text, to_char((r."decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r."decidedBy"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE((SELECT array_agg(rr."reviewerUserId"::text ORDER BY rr."reviewerUserId") FROM studio_review_reviewer rr WHERE rr."reviewId" = r.id), ARRAY[]::text[]), (SELECT count(*)::bigint FROM studio_review_comment c WHERE c."reviewId" = r.id AND c.severity = 'required' AND c.status IN ('open', 'reopened')) FROM studio_review r WHERE r."artifactId" = $1::text ORDER BY r."createdAt" DESC, r.id ASC LIMIT $2::bigint"#;
const LIST_REVIEW_COMMENTS_RO_SQL: &str =
    r#"SELECT c.id::text, c."reviewId"::text, c."authorUserId"::text, c.anchor, c.body::text, c.severity::text, c.status::text, to_char((c."dueAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), c."resolutionRevisionId"::text, c."resolvedBy"::text, c.strokes, to_char((c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE((SELECT array_agg(ca."assigneeUserId"::text ORDER BY ca."assigneeUserId") FROM studio_review_comment_assignee ca WHERE ca."commentId" = c.id), ARRAY[]::text[]) FROM studio_review_comment c WHERE c."reviewId" = $1::text ORDER BY c."createdAt" ASC, c.id ASC LIMIT $2::bigint"#;
const INSERT_REVIEW_SQL: &str =
    r#"INSERT INTO studio_review (id, "artifactId", "revisionId", "requestedBy", title, status) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'open')"#;
const INSERT_REVIEWER_SQL: &str =
    r#"INSERT INTO studio_review_reviewer ("reviewId", "reviewerUserId") VALUES ($1::text, $2::text) ON CONFLICT ("reviewId", "reviewerUserId") DO NOTHING"#;
const UPDATE_REVIEW_DECISION_SQL: &str =
    r#"UPDATE studio_review SET status = $2::text, "decidedAt" = CASE WHEN $2::text IN ('approved', 'rejected', 'cancelled') THEN statement_timestamp() ELSE NULL END, "decidedBy" = CASE WHEN $2::text IN ('approved', 'rejected', 'cancelled') THEN $3::text ELSE NULL END, "updatedAt" = GREATEST("updatedAt", statement_timestamp()) WHERE id = $1::text RETURNING status::text, to_char(("decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "decidedBy"::text"#;
const INSERT_REVIEW_COMMENT_SQL: &str =
    r#"INSERT INTO studio_review_comment (id, "reviewId", "authorUserId", anchor, body, severity, status, "dueAt", strokes) VALUES ($1::text, $2::text, $3::text, $4::jsonb, $5::text, $6::text, 'open', NULLIF($7::text, '')::timestamptz, $8::jsonb)"#;
const INSERT_COMMENT_ASSIGNEE_SQL: &str =
    r#"INSERT INTO studio_review_comment_assignee ("commentId", "assigneeUserId") VALUES ($1::text, $2::text) ON CONFLICT ("commentId", "assigneeUserId") DO NOTHING"#;
const UPDATE_COMMENT_STATUS_SQL: &str =
    r#"UPDATE studio_review_comment SET status = $2::text, "resolutionRevisionId" = CASE WHEN $2::text IN ('resolved', 'dismissed') THEN $3::text ELSE NULL END, "resolvedBy" = CASE WHEN $2::text IN ('resolved', 'dismissed') THEN $4::text ELSE NULL END, "updatedAt" = GREATEST("updatedAt", statement_timestamp()) WHERE id = $1::text AND "reviewId" = $5::text"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewSummary {
    pub id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub requested_by: Option<String>,
    pub title: String,
    pub status: String,
    pub decided_at: Option<String>,
    pub decided_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub reviewer_ids: Vec<String>,
    pub open_required_comment_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewCommentRecord {
    pub id: String,
    pub review_id: String,
    pub author_user_id: Option<String>,
    pub anchor: Value,
    pub body: String,
    pub severity: String,
    pub status: String,
    pub due_at: Option<String>,
    pub resolution_revision_id: Option<String>,
    pub resolved_by: Option<String>,
    pub strokes: Value,
    pub created_at: String,
    pub updated_at: String,
    pub assignee_user_ids: Vec<String>,
}

pub struct CreateReviewInput {
    pub review_id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub title: String,
    pub reviewer_ids: Vec<String>,
}

pub struct CreateReviewCommentInput {
    pub comment_id: String,
    pub review_id: String,
    pub anchor: Value,
    pub body: String,
    pub severity: String,
    pub due_at: Option<String>,
    pub strokes: Value,
    pub assignee_user_ids: Vec<String>,
}

pub(crate) async fn lock_actor_and_work_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    extra_user_ids: &[String],
) -> Result<CollaborationAccess, PgRwError> {
    let mut lock_ids: Vec<String> = extra_user_ids.to_vec();
    lock_ids.push(actor.to_string());
    lock_ids.sort();
    lock_ids.dedup();
    let users = tx
        .query(LOCK_USERS_ORDERED_FOR_SHARE_SQL, &[&lock_ids])
        .await
        .map_err(map_graph_pg_error)?;
    let actor_active = users.iter().any(|u| {
        u.try_get::<_, String>(0).ok().as_deref() == Some(actor)
            && u.try_get::<_, String>(1).ok().as_deref() == Some("active")
    });
    if !actor_active {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let w_row = tx
        .query_opt(LOCK_WORK_FOR_UPDATE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner_id: String = w_row.try_get(1).map_err(decode_err)?;
    let collabs = tx
        .query(LOCK_COLLABORATORS_ORDERED_FOR_SHARE_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?;
    let (mut role, mut status) = (None::<String>, None::<String>);
    for c in &collabs {
        if c.try_get::<_, String>(0).map_err(decode_err)? == actor {
            role = Some(c.try_get(1).map_err(decode_err)?);
            status = Some(c.try_get(2).map_err(decode_err)?);
        }
    }
    Ok(resolve_collaboration_access(actor, &owner_id, role.as_deref(), status.as_deref()))
}

fn is_valid_stroke_id(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    (1..=64).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(*b, b'.' | b'_' | b':' | b'@' | b'/' | b'-'))
}

fn is_valid_hex_color(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

/// `0116_studio_review_comment_pen_strokes.sql` 트리거와 동일한 사전 검증.
pub fn validate_review_comment_strokes(anchor: &Value, strokes: &Value) -> Result<(), PgRwError> {
    if !(anchor.is_object()
        && anchor.get("artifactId").is_some()
        && anchor.get("revisionId").is_some()
        && anchor.get("scope").is_some()
        && anchor.get("kind").is_some())
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let Some(arr) = strokes.as_array() else {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    };
    if arr.len() > MAX_STROKES || json_byte_len(strokes) > MAX_STROKE_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    if arr.is_empty() {
        return Ok(());
    }
    if anchor.get("kind").and_then(Value::as_str) != Some("region")
        || !anchor.get("source").is_some_and(Value::is_object)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut seen_ids = BTreeSet::new();
    let mut total_points = 0_usize;
    for stroke in arr {
        if !json_has_exact_keys(stroke, &["id", "points", "color", "width"]) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        let Some(sid) = stroke.get("id").and_then(Value::as_str) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if !is_valid_stroke_id(sid) || !seen_ids.insert(sid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        let Some(color) = stroke.get("color").and_then(Value::as_str) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if !is_valid_hex_color(color) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        let Some(width) = stroke.get("width").and_then(Value::as_f64) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if !width.is_finite() || width <= 0.0 {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        let Some(points) = stroke.get("points").and_then(Value::as_array) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if !(2..=MAX_POINTS_PER_STROKE).contains(&points.len()) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        total_points += points.len();
        if total_points > MAX_TOTAL_STROKE_POINTS {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        for point in points {
            if !json_has_exact_keys(point, &["x", "y"]) {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
            match (point.get("x").and_then(Value::as_f64), point.get("y").and_then(Value::as_f64)) {
                (Some(xv), Some(yv)) if xv.is_finite() && yv.is_finite() && xv >= 0.0 && yv >= 0.0 => {}
                _ => return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())),
            }
        }
    }
    Ok(())
}

pub fn list_reviews(
    pool: &PgRwPool,
    actor_id: &str,
    artifact_id: &str,
    limit: i64,
) -> Result<Vec<StudioReviewSummary>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let aid = require_id(artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&aid)?;
    let capped = limit.clamp(1, 200);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client.query(LIST_REVIEWS_RO_SQL, &[&aid, &capped]).await.map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(StudioReviewSummary {
                    id: row.try_get(0).map_err(decode_err)?,
                    artifact_id: row.try_get(1).map_err(decode_err)?,
                    revision_id: row.try_get(2).map_err(decode_err)?,
                    requested_by: row.try_get(3).map_err(decode_err)?,
                    title: row.try_get(4).map_err(decode_err)?,
                    status: row.try_get(5).map_err(decode_err)?,
                    decided_at: row.try_get(6).map_err(decode_err)?,
                    decided_by: row.try_get(7).map_err(decode_err)?,
                    created_at: row.try_get(8).map_err(decode_err)?,
                    updated_at: row.try_get(9).map_err(decode_err)?,
                    reviewer_ids: row.try_get(10).map_err(decode_err)?,
                    open_required_comment_count: row.try_get(11).map_err(decode_err)?,
                });
            }
            Ok(out)
        })
    })
}

pub fn list_review_comments(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
    limit: i64,
) -> Result<Vec<StudioReviewCommentRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    let capped = limit.clamp(1, 500);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let meta = client.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let aid: String = meta.try_get(1).map_err(decode_err)?;
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client.query(LIST_REVIEW_COMMENTS_RO_SQL, &[&rid, &capped]).await.map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(StudioReviewCommentRecord {
                    id: row.try_get(0).map_err(decode_err)?,
                    review_id: row.try_get(1).map_err(decode_err)?,
                    author_user_id: row.try_get(2).map_err(decode_err)?,
                    anchor: row.try_get(3).map_err(decode_err)?,
                    body: row.try_get(4).map_err(decode_err)?,
                    severity: row.try_get(5).map_err(decode_err)?,
                    status: row.try_get(6).map_err(decode_err)?,
                    due_at: row.try_get(7).map_err(decode_err)?,
                    resolution_revision_id: row.try_get(8).map_err(decode_err)?,
                    resolved_by: row.try_get(9).map_err(decode_err)?,
                    strokes: row.try_get(10).map_err(decode_err)?,
                    created_at: row.try_get(11).map_err(decode_err)?,
                    updated_at: row.try_get(12).map_err(decode_err)?,
                    assignee_user_ids: row.try_get(13).map_err(decode_err)?,
                });
            }
            Ok(out)
        })
    })
}

pub fn create_review(pool: &PgRwPool, actor_id: &str, input: CreateReviewInput) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let review_id = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let artifact_id = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&artifact_id)?;
    let revision_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let title = require_bounded_text(&input.title, 1, 240)?;
    if input.reviewer_ids.is_empty() || input.reviewer_ids.len() > MAX_REVIEWERS_PER_REVIEW {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut reviewers: Vec<String> = input
        .reviewer_ids
        .iter()
        .map(|s| require_id(s, MAX_IDENTIFIER_CHARS))
        .collect::<Result<Vec<_>, _>>()?;
    reviewers.sort();
    reviewers.dedup();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx
                .query_opt(super::access_and_core::RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL, &[&artifact_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &reviewers).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(pr) = tx.query_opt(LOCK_PROJECT_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)? {
                let pid: String = pr.try_get(0).map_err(decode_err)?;
                let _ = tx.query(LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL, &[&pid]).await.map_err(map_graph_pg_error)?;
            }
            tx.execute(INSERT_REVIEW_SQL, &[&review_id, &artifact_id, &revision_id, &actor, &title])
                .await
                .map_err(map_graph_pg_error)?;
            for reviewer in &reviewers {
                tx.execute(INSERT_REVIEWER_SQL, &[&review_id, reviewer])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            Ok(review_id)
        })
    })
}

pub fn decide_review(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
    next_status: &str,
) -> Result<(String, Option<String>, Option<String>), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    let status = next_status.to_string();
    if !REVIEW_STATUSES.contains(&status.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let reviewers: Vec<String> = meta.try_get::<_, Option<Vec<String>>>(2).map_err(decode_err)?.unwrap_or_default();
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &reviewers).await?;
            let is_reviewer = reviewers.iter().any(|uid| uid == &actor);
            if !access.comment || (!access.manage_members && !is_reviewer) {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(pr) = tx.query_opt(LOCK_PROJECT_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)? {
                let pid: String = pr.try_get(0).map_err(decode_err)?;
                let _ = tx.query(LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL, &[&pid]).await.map_err(map_graph_pg_error)?;
            }
            let _ = tx.query_opt(LOCK_REVIEW_FOR_UPDATE_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let locked_reviewers = tx
                .query(LOCK_REVIEWERS_FOR_SHARE_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?;
            let is_assigned_reviewer = locked_reviewers
                .iter()
                .map(|r| r.try_get::<_, String>(0).map_err(decode_err))
                .collect::<Result<Vec<_>, _>>()?
                .iter()
                .any(|uid| uid == &actor);
            if !access.manage_members && !is_assigned_reviewer {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let updated = tx.query_opt(UPDATE_REVIEW_DECISION_SQL, &[&rid, &status, &actor]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            Ok((
                updated.try_get(0).map_err(decode_err)?,
                updated.try_get(1).map_err(decode_err)?,
                updated.try_get(2).map_err(decode_err)?,
            ))
        })
    })
}

pub fn create_review_comment(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateReviewCommentInput,
) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let comment_id = require_id(&input.comment_id, MAX_IDENTIFIER_CHARS)?;
    let review_id = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let body = require_bounded_text(&input.body, 1, 20_000)?;
    if !COMMENT_SEVERITIES.contains(&input.severity.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_review_comment_strokes(&input.anchor, &input.strokes)?;
    let due_at = match input.due_at.as_deref() {
        Some(v) => require_timestamptz_text(v)?,
        None => String::new(),
    };
    let mut assignees = input
        .assignee_user_ids
        .iter()
        .map(|s| require_id(s, MAX_IDENTIFIER_CHARS))
        .collect::<Result<Vec<_>, _>>()?;
    assignees.sort();
    assignees.dedup();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &[]).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            tx.execute(
                INSERT_REVIEW_COMMENT_SQL,
                &[&comment_id, &review_id, &actor, &input.anchor, &body, &input.severity, &due_at, &input.strokes],
            )
            .await
            .map_err(map_graph_pg_error)?;
            for assignee in &assignees {
                tx.execute(INSERT_COMMENT_ASSIGNEE_SQL, &[&comment_id, assignee])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            Ok(comment_id)
        })
    })
}

pub fn update_review_comment_status(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
    comment_id: &str,
    next_status: &str,
    resolution_revision_id: Option<&str>,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    let cid = require_id(comment_id, MAX_IDENTIFIER_CHARS)?;
    let status = next_status.to_string();
    if !COMMENT_STATUSES.contains(&status.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let res_rev = require_optional_id(resolution_revision_id, MAX_IDENTIFIER_CHARS)?;
    if (status == "resolved" || status == "dismissed") != res_rev.is_some() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &[]).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let affected = tx
                .execute(UPDATE_COMMENT_STATUS_SQL, &[&cid, &status, &res_rev, &actor, &rid])
                .await
                .map_err(map_graph_pg_error)?;
            if affected == 0 {
                return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
            }
            Ok(())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_project_graph::{
        assert_lock_free_read_sql, assert_naive_utc_join_safe, assert_no_runtime_ddl,
        assert_sequential_placeholders,
    };

    #[test]
    fn validates_pen_strokes_lock_order_and_review_sql() {
        let region_anchor = serde_json::json!({
            "artifactId": "a1", "revisionId": "r1", "scope": {}, "kind": "region", "source": { "page": 1 }
        });
        let valid_strokes = serde_json::json!([
            { "id": "stroke-1", "color": "#1F4435", "width": 2.5, "points": [{"x": 0.0, "y": 1.0}, {"x": 10.0, "y": 20.0}] }
        ]);
        assert!(validate_review_comment_strokes(&region_anchor, &valid_strokes).is_ok());
        assert!(validate_review_comment_strokes(&region_anchor, &serde_json::json!([])).is_ok());
        let non_region = serde_json::json!({ "artifactId": "a1", "revisionId": "r1", "scope": {}, "kind": "artifact" });
        assert!(validate_review_comment_strokes(&non_region, &valid_strokes).is_err());
        let bad_width = serde_json::json!([
            { "id": "s1", "color": "#ffffff", "width": 0.0, "points": [{"x": 0, "y": 0}, {"x": 1, "y": 1}] }
        ]);
        assert!(validate_review_comment_strokes(&region_anchor, &bad_width).is_err());
        let dup_id = serde_json::json!([
            { "id": "s1", "color": "#ffffff", "width": 1.0, "points": [{"x": 0, "y": 0}, {"x": 1, "y": 1}] },
            { "id": "s1", "color": "#000000", "width": 1.0, "points": [{"x": 0, "y": 0}, {"x": 1, "y": 1}] }
        ]);
        assert!(validate_review_comment_strokes(&region_anchor, &dup_id).is_err());
        let extra_key = serde_json::json!([
            { "id": "s1", "color": "#ffffff", "width": 1.0, "points": [{"x": 0, "y": 0}, {"x": 1, "y": 1}], "extra": true }
        ]);
        assert!(validate_review_comment_strokes(&region_anchor, &extra_key).is_err());

        for (sql, n) in [
            (RESOLVE_REVIEW_WORK_RO_SQL, 1),
            (LIST_REVIEWS_RO_SQL, 2),
            (LIST_REVIEW_COMMENTS_RO_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        assert!(REVIEW_LOCK_SEQUENCE_SQL[0].contains(r#"ORDER BY id ASC FOR SHARE"#));
        assert!(REVIEW_LOCK_SEQUENCE_SQL[5].contains("FOR UPDATE OF r"));
        for (sql, n) in [
            (LOCK_REVIEWERS_FOR_SHARE_SQL, 1),
            (INSERT_REVIEW_SQL, 5),
            (INSERT_REVIEWER_SQL, 2),
            (UPDATE_REVIEW_DECISION_SQL, 3),
            (INSERT_REVIEW_COMMENT_SQL, 8),
            (INSERT_COMMENT_ASSIGNEE_SQL, 2),
            (UPDATE_COMMENT_STATUS_SQL, 5),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
    }
}
