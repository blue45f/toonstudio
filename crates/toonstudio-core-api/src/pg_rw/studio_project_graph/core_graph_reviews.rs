#![forbid(unsafe_code)]
//! `0064` + `0082` + `0083` + `0116` 검수 핵심 라우트 PG17 저장소 (`get_review_detail`,
//! `create_review_checked`, `assign_reviewers`, `decide_review_with_guards`,
//! `create_review_comment_checked`, `resolve_review_comment_by_id`, `reopen_review_comment_by_id`).
//!
//! - 잠금 순서: `"user"` (정렬된 ID) -> `creator_work` -> `creator_work_collaborator` ->
//!   `studio_project_graph` -> `studio_artifact` -> `studio_review` -> `studio_review_comment`.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Value};

use super::access_and_core::{check_artifact_access_ro, RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL};
use super::capture_attestation::{
    canonical_sha256_pg, load_resolution_captures_on_client, CaptureSubjectPin,
};
use super::core_graph_routes::scope_contains;
use super::reviews_and_policy::{
    lock_actor_and_work_tx, validate_review_comment_strokes, LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL,
    LOCK_PROJECT_FOR_UPDATE_SQL, LOCK_REVIEW_FOR_UPDATE_SQL, MAX_REVIEWERS_PER_REVIEW,
    RESOLVE_REVIEW_WORK_RO_SQL,
};
use super::{
    assert_generic_artifact_id, conflict, decode_err, map_graph_pg_error, require_bounded_text,
    require_id, require_timestamptz_text, require_user_401, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

const COMMENT_SEVERITIES: [&str; 3] = ["required", "recommended", "note"];
const DECIDE_STATUSES: [&str; 4] = ["changes-requested", "approved", "rejected", "cancelled"];
const RESOLVABLE_REVISION_KINDS: [&str; 4] = ["autosave", "checkpoint", "submission", "approved"];

const SELECT_REVIEW_DETAIL_RO_SQL: &str = r#"SELECT r.id::text, r."artifactId"::text, r."revisionId"::text, r."requestedBy"::text, r.title::text, r.status::text, to_char((r."decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r."decidedBy"::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE((SELECT array_agg(rr."reviewerUserId"::text ORDER BY rr."reviewerUserId") FROM studio_review_reviewer rr WHERE rr."reviewId" = r.id), ARRAY[]::text[]), (SELECT count(*)::bigint FROM studio_review_comment c WHERE c."reviewId" = r.id AND c.severity = 'required' AND c.status IN ('open', 'reopened')) FROM studio_review r WHERE r.id = $1::text LIMIT 1"#;
const SELECT_REVIEW_COMMENTS_DETAIL_RO_SQL: &str = r#"SELECT c.id::text, c."reviewId"::text, c."authorUserId"::text, c.anchor, c.strokes, c.body::text, c.severity::text, c.status::text, to_char((c."dueAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), c."resolutionRevisionId"::text, c."resolvedBy"::text, to_char((c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE((SELECT array_agg(ca."assigneeUserId"::text ORDER BY ca."assigneeUserId") FROM studio_review_comment_assignee ca WHERE ca."commentId" = c.id), ARRAY[]::text[]) FROM studio_review_comment c WHERE c."reviewId" = $1::text ORDER BY c."createdAt" ASC, c.id ASC LIMIT 500"#;
const SELECT_EXISTING_REVIEW_SQL: &str = r#"SELECT r.id::text, r."artifactId"::text, r."revisionId"::text, r.title::text, r.status::text, to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE((SELECT array_agg(rr."reviewerUserId"::text ORDER BY rr."reviewerUserId") FROM studio_review_reviewer rr WHERE rr."reviewId" = r.id), ARRAY[]::text[]) FROM studio_review r WHERE r.id = $1::text LIMIT 1"#;
const SELECT_REVISION_KIND_SQL: &str = r#"SELECT kind::text FROM studio_revision WHERE id = $1::text AND "artifactId" = $2::text LIMIT 1"#;
const CHECK_ACTIVE_REVIEWERS_SQL: &str = r#"SELECT u.id::text FROM "user" u JOIN creator_work w ON w.id = $1::text AND w."deletedAt" IS NULL LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = u.id WHERE u.id = ANY($2::text[]) AND u.status = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND (w."userId" = u.id OR m.status = 'active')"#;
const CHECK_ACTIVE_EDIT_ASSIGNEES_SQL: &str = r#"SELECT u.id::text FROM "user" u JOIN creator_work w ON w.id = $1::text AND w."deletedAt" IS NULL LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = u.id WHERE u.id = ANY($2::text[]) AND u.status = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL AND (w."userId" = u.id OR (m.status = 'active' AND m.role IN ('admin', 'editor')))"#;
const INSERT_REVIEW_RET_SQL: &str = r#"INSERT INTO studio_review (id, "artifactId", "revisionId", "requestedBy", title, status) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'open') RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPSERT_REVIEWER_SQL: &str = r#"INSERT INTO studio_review_reviewer ("reviewId", "reviewerUserId") VALUES ($1::text, $2::text) ON CONFLICT ("reviewId", "reviewerUserId") DO NOTHING"#;
const LIST_REVIEWERS_SQL: &str = r#"SELECT "reviewerUserId"::text FROM studio_review_reviewer WHERE "reviewId" = $1::text ORDER BY "reviewerUserId" ASC"#;
const CHECK_PEER_REVIEWER_SQL: &str = r#"SELECT EXISTS (SELECT 1 FROM studio_review_reviewer WHERE "reviewId" = $1::text AND "reviewerUserId" <> $2::text)"#;
const CHECK_IS_REVIEWER_SQL: &str = r#"SELECT EXISTS (SELECT 1 FROM studio_review_reviewer WHERE "reviewId" = $1::text AND "reviewerUserId" = $2::text)"#;
const SELECT_REVIEW_DECIDE_META_SQL: &str = r#"SELECT id::text, "artifactId"::text, "requestedBy"::text, status::text, to_char(("decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "decidedBy"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review WHERE id = $1::text FOR UPDATE"#;
const SELECT_POLICY_FOR_APPROVAL_SQL: &str = r#"SELECT p."revisionId"::text, p."rootGraphHash"::text, p."policyVersion"::integer, p."stateVersion"::integer, p.definition, r."artifactId"::text FROM studio_review_policy p JOIN studio_review r ON r.id = p."reviewId" WHERE p."reviewId" = $1::text LIMIT 1"#;
const SELECT_POLICY_VOTES_FOR_APPROVAL_SQL: &str = r#"SELECT DISTINCT ON (payload->>'groupId', "actorId") "actorId"::text, "stateVersion"::integer, payload, COALESCE("accessEpoch" = studio_review_policy_actor_epoch($1::text, "actorId"), false) FROM studio_review_policy_event WHERE "reviewId" = $1::text AND "policyVersion" = $2::integer AND kind = 'vote' ORDER BY payload->>'groupId', "actorId", "stateVersion" DESC"#;
const COUNT_BLOCKING_COMMENTS_SQL: &str = r#"SELECT count(*)::bigint FROM studio_review_comment WHERE "reviewId" = $1::text AND severity = 'required' AND status IN ('open', 'reopened')"#;
const UPDATE_REVIEW_DECISION_TS_SQL: &str = r#"UPDATE studio_review SET status = $2::text, "decidedAt" = CASE WHEN $3::boolean THEN GREATEST(statement_timestamp(), "createdAt", "updatedAt") ELSE NULL END, "decidedBy" = CASE WHEN $3::boolean THEN $4::text ELSE NULL END, "updatedAt" = GREATEST(statement_timestamp(), "createdAt", "updatedAt") WHERE id = $1::text RETURNING status::text, to_char(("decidedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "decidedBy"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_EXISTING_COMMENT_SQL: &str = r#"SELECT c."reviewId"::text, c."authorUserId"::text, c.body::text, c.severity::text, c.anchor, c.strokes, to_char((c."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (c."dueAt" IS NOT DISTINCT FROM NULLIF($2::text, '')::timestamptz), COALESCE((SELECT array_agg(a."assigneeUserId"::text ORDER BY a."assigneeUserId") FROM studio_review_comment_assignee a WHERE a."commentId" = c.id), ARRAY[]::text[]) FROM studio_review_comment c WHERE c.id = $1::text LIMIT 1"#;
const INSERT_COMMENT_RET_SQL: &str = r#"INSERT INTO studio_review_comment (id, "reviewId", "authorUserId", anchor, body, severity, status, "dueAt", strokes) VALUES ($1::text, $2::text, $3::text, $4::jsonb, $5::text, $6::text, 'open', NULLIF($7::text, '')::timestamptz, $8::jsonb) RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_ASSIGNEE_SQL: &str = r#"INSERT INTO studio_review_comment_assignee ("commentId", "assigneeUserId") VALUES ($1::text, $2::text) ON CONFLICT ("commentId", "assigneeUserId") DO NOTHING"#;
const RESOLVE_COMMENT_WORK_RO_SQL: &str = r#"SELECT p."workId"::text, r.id::text, r."artifactId"::text FROM studio_review_comment c JOIN studio_review r ON r.id = c."reviewId" JOIN studio_artifact a ON a.id = r."artifactId" JOIN studio_project_graph p ON p.id = a."projectId" JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE c.id = $1::text LIMIT 1"#;
const LOCK_COMMENT_FOR_UPDATE_SQL: &str = r#"SELECT c.id::text, r."artifactId"::text, r.id::text, c.status::text, c."resolutionRevisionId"::text, c."resolvedBy"::text, to_char((c."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review_comment c JOIN studio_review r ON r.id = c."reviewId" WHERE c.id = $1::text FOR UPDATE OF c"#;
const UPDATE_COMMENT_RESOLVE_SQL: &str = r#"UPDATE studio_review_comment SET status = $2::text, "resolutionRevisionId" = $3::text, "resolvedBy" = $4::text, "updatedAt" = GREATEST(statement_timestamp(), "createdAt", "updatedAt") WHERE id = $1::text RETURNING status::text, "resolutionRevisionId"::text, "resolvedBy"::text, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_COMMENT_REOPEN_SQL: &str = r#"UPDATE studio_review_comment SET status = 'reopened', "resolutionRevisionId" = NULL, "resolvedBy" = NULL, "updatedAt" = GREATEST(statement_timestamp(), "createdAt", "updatedAt") WHERE id = $1::text RETURNING to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_ARTIFACT_SCOPE_SQL: &str = r#"SELECT "projectId"::text, scope FROM studio_artifact WHERE id = $1::text LIMIT 1"#;
const SELECT_PREVIEW_BLOB_HASH_SQL: &str = r#"SELECT "blobHash"::text FROM studio_revision_blob WHERE "revisionId" = $1::text AND role = 'preview' AND ordinal = $2::integer LIMIT 1"#;
const SELECT_ELIGIBLE_POLICY_REVIEWERS_SQL: &str = r#"SELECT rr."reviewerUserId"::text FROM studio_review_reviewer rr JOIN "user" u ON u.id = rr."reviewerUserId" AND u.status = 'active' AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL JOIN creator_work w ON w.id = $2::text AND w."deletedAt" IS NULL LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = u.id WHERE rr."reviewId" = $1::text AND (w."userId" = u.id OR m.status = 'active') ORDER BY rr."reviewerUserId" ASC"#;

pub struct PolicyExpectation {
    pub review_id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub root_graph_hash: String,
    pub policy_version: i32,
    pub state_version: i32,
}

pub struct CreateReviewCheckedInput {
    pub id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub title: String,
    pub reviewer_ids: Vec<String>,
}

pub struct CreateCommentCheckedInput {
    pub id: String,
    pub review_id: String,
    pub anchor: Value,
    pub body: String,
    pub severity: String,
    pub due_at: Option<String>,
    pub strokes: Value,
    pub assignee_ids: Vec<String>,
}

pub struct ResolveCommentInput {
    pub comment_id: String,
    pub resolution_revision_id: String,
    pub status: String,
    pub resolution_source_ref: Option<CaptureSubjectPin>,
}

fn eval_policy_quorum(def: &Value, votes: &[(String, i32, Value, bool)], eligible: &BTreeSet<String>) -> bool {
    let mode = def.get("mode").and_then(Value::as_str).unwrap_or("");
    let Some(groups) = def.get("groups").and_then(Value::as_array) else { return false };
    if (mode != "parallel" && mode != "sequential") || groups.is_empty() {
        return false;
    }
    let mut latest: BTreeMap<(&str, &str), &(String, i32, Value, bool)> = BTreeMap::new();
    for v in votes {
        let Some(gid) = v.2.get("groupId").and_then(Value::as_str) else { continue };
        let key = (gid, v.0.as_str());
        if latest.get(&key).is_none_or(|prev| prev.1 < v.1) {
            latest.insert(key, v);
        }
    }
    let mut dep_ok = true;
    let mut dep_ver = 0_i32;
    let mut all_sat = true;
    for g in groups {
        let Some(gid) = g.get("id").and_then(Value::as_str) else { return false };
        let req = g.get("requiredApprovals").and_then(Value::as_i64).unwrap_or(1).max(1) as usize;
        let rids: Vec<&str> = g
            .get("reviewerIds")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default();
        let cands: Vec<_> = latest
            .values()
            .copied()
            .filter(|v| v.2.get("groupId").and_then(Value::as_str) == Some(gid) && rids.contains(&v.0.as_str()))
            .collect();
        let ready = mode == "parallel" || dep_ok;
        let mut approves = 0_usize;
        let mut change_req = false;
        for v in &cands {
            if v.3 && eligible.contains(&v.0) && (mode == "parallel" || v.1 > dep_ver) {
                if v.2.get("decision").and_then(Value::as_str) == Some("approve") {
                    approves += 1;
                } else {
                    change_req = true;
                }
            }
        }
        let sat = ready && approves >= req && !change_req;
        dep_ok &= sat;
        all_sat &= sat;
        for v in &cands {
            dep_ver = dep_ver.max(v.1);
        }
    }
    all_sat
}

pub fn get_review_detail(pool: &PgRwPool, actor_id: &str, review_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_REVIEW_DETAIL_RO_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let aid: String = row.try_get(1).map_err(decode_err)?;
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let comment_rows = client
                .query(SELECT_REVIEW_COMMENTS_DETAIL_RO_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?;
            let mut comments = Vec::with_capacity(comment_rows.len());
            for c in &comment_rows {
                comments.push(json!({
                    "id": c.try_get::<_, String>(0).map_err(decode_err)?,
                    "reviewId": c.try_get::<_, String>(1).map_err(decode_err)?,
                    "authorUserId": c.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                    "anchor": c.try_get::<_, Value>(3).map_err(decode_err)?,
                    "strokes": c.try_get::<_, Value>(4).map_err(decode_err)?,
                    "body": c.try_get::<_, String>(5).map_err(decode_err)?,
                    "severity": c.try_get::<_, String>(6).map_err(decode_err)?,
                    "status": c.try_get::<_, String>(7).map_err(decode_err)?,
                    "dueAt": c.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                    "resolutionRevisionId": c.try_get::<_, Option<String>>(9).map_err(decode_err)?,
                    "resolvedBy": c.try_get::<_, Option<String>>(10).map_err(decode_err)?,
                    "createdAt": c.try_get::<_, String>(11).map_err(decode_err)?,
                    "updatedAt": c.try_get::<_, String>(12).map_err(decode_err)?,
                    "assigneeIds": c.try_get::<_, Vec<String>>(13).map_err(decode_err)?,
                }));
            }
            Ok(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "artifactId": aid,
                "revisionId": row.try_get::<_, String>(2).map_err(decode_err)?,
                "requestedBy": row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
                "title": row.try_get::<_, String>(4).map_err(decode_err)?,
                "status": row.try_get::<_, String>(5).map_err(decode_err)?,
                "decidedAt": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                "decidedBy": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                "createdAt": row.try_get::<_, String>(8).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, String>(9).map_err(decode_err)?,
                "reviewerIds": row.try_get::<_, Vec<String>>(10).map_err(decode_err)?,
                "openRequiredCommentCount": row.try_get::<_, i64>(11).map_err(decode_err)?,
                "comments": comments,
            }))
        })
    })
}

pub fn create_review_checked(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateReviewCheckedInput,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let review_id = require_id(&input.id, MAX_IDENTIFIER_CHARS)?;
    let artifact_id = require_id(&input.artifact_id, MAX_IDENTIFIER_CHARS)?;
    assert_generic_artifact_id(&artifact_id)?;
    let revision_id = require_id(&input.revision_id, MAX_IDENTIFIER_CHARS)?;
    let title = require_bounded_text(&input.title, 1, 240)?;
    if input.reviewer_ids.is_empty() || input.reviewer_ids.len() > MAX_REVIEWERS_PER_REVIEW {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut reviewers = Vec::with_capacity(input.reviewer_ids.len());
    for r in &input.reviewer_ids {
        let rid = require_id(r, MAX_IDENTIFIER_CHARS)?;
        if reviewers.contains(&rid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        reviewers.push(rid);
    }
    let mut sorted_reviewers = reviewers.clone();
    sorted_reviewers.sort();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx
                .query_opt(RESOLVE_WORK_ID_BY_ARTIFACT_RO_SQL, &[&artifact_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &sorted_reviewers).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(pr) = tx.query_opt(LOCK_PROJECT_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)? {
                let pid: String = pr.try_get(0).map_err(decode_err)?;
                let _ = tx.query(LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL, &[&pid]).await.map_err(map_graph_pg_error)?;
            }
            if let Some(ex) = tx.query_opt(SELECT_EXISTING_REVIEW_SQL, &[&review_id]).await.map_err(map_graph_pg_error)? {
                let e_aid: String = ex.try_get(1).map_err(decode_err)?;
                let e_rev: String = ex.try_get(2).map_err(decode_err)?;
                let e_title: String = ex.try_get(3).map_err(decode_err)?;
                let e_status: String = ex.try_get(4).map_err(decode_err)?;
                let e_created: String = ex.try_get(5).map_err(decode_err)?;
                let e_rids: Vec<String> = ex.try_get(6).map_err(decode_err)?;
                if e_aid != artifact_id || e_rev != revision_id || e_title != title || e_rids != sorted_reviewers {
                    return Err(conflict("studio_idempotency_conflict", "같은 검수 ID가 다른 내용으로 이미 있어요."));
                }
                return Ok(json!({
                    "id": review_id, "artifactId": e_aid, "revisionId": e_rev,
                    "title": e_title, "status": e_status, "reviewerIds": e_rids, "createdAt": e_created,
                }));
            }
            let rev_row = tx
                .query_opt(SELECT_REVISION_KIND_SQL, &[&revision_id, &artifact_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            if rev_row.try_get::<_, String>(0).map_err(decode_err)? != "review-snapshot" {
                return Err(conflict("review_revision_kind", "검수는 review-snapshot 리비전으로 생성해야 해요."));
            }
            let ok_reviewers = tx
                .query(CHECK_ACTIVE_REVIEWERS_SQL, &[&work_id, &sorted_reviewers])
                .await
                .map_err(map_graph_pg_error)?;
            if ok_reviewers.len() != sorted_reviewers.len() {
                return Err(conflict("reviewer_access_missing", "모든 검토자는 활성 프로젝트 접근 권한이 있어야 해요."));
            }
            let created_at: String = tx
                .query_opt(INSERT_REVIEW_RET_SQL, &[&review_id, &artifact_id, &revision_id, &actor, &title])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "검수를 생성하지 못했어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            for r in &sorted_reviewers {
                tx.execute(UPSERT_REVIEWER_SQL, &[&review_id, r]).await.map_err(map_graph_pg_error)?;
            }
            Ok(json!({
                "id": review_id, "artifactId": artifact_id, "revisionId": revision_id,
                "title": title, "status": "open", "reviewerIds": reviewers, "createdAt": created_at,
            }))
        })
    })
}

pub fn assign_reviewers(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
    reviewer_ids: Vec<String>,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    if reviewer_ids.is_empty() || reviewer_ids.len() > MAX_REVIEWERS_PER_REVIEW {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut clean = Vec::with_capacity(reviewer_ids.len());
    for r in &reviewer_ids {
        let uid = require_id(r, MAX_IDENTIFIER_CHARS)?;
        if clean.contains(&uid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        clean.push(uid);
    }
    clean.sort();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx
                .query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &clean).await?;
            if !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if let Some(pr) = tx.query_opt(LOCK_PROJECT_FOR_UPDATE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)? {
                let pid: String = pr.try_get(0).map_err(decode_err)?;
                let _ = tx.query(LOCK_ARTIFACTS_ORDERED_FOR_UPDATE_SQL, &[&pid]).await.map_err(map_graph_pg_error)?;
            }
            let rv = tx
                .query_opt(LOCK_REVIEW_FOR_UPDATE_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let status: String = rv.try_get(4).map_err(decode_err)?;
            if status != "open" && status != "changes-requested" {
                return Err(conflict("review_already_decided", "이미 종결된 검수의 검토자는 바꿀 수 없어요."));
            }
            let ok = tx.query(CHECK_ACTIVE_REVIEWERS_SQL, &[&work_id, &clean]).await.map_err(map_graph_pg_error)?;
            if ok.len() != clean.len() {
                return Err(conflict("reviewer_access_missing", "모든 검토자는 활성 프로젝트 접근 권한이 있어야 해요."));
            }
            for uid in &clean {
                tx.execute(UPSERT_REVIEWER_SQL, &[&rid, uid]).await.map_err(map_graph_pg_error)?;
            }
            let rows = tx.query(LIST_REVIEWERS_SQL, &[&rid]).await.map_err(map_graph_pg_error)?;
            let current: Vec<String> = rows
                .iter()
                .map(|r| r.try_get(0).map_err(decode_err))
                .collect::<Result<Vec<_>, _>>()?;
            Ok(json!({ "id": rid, "reviewerIds": current }))
        })
    })
}

pub fn decide_review_with_guards(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
    next_status: &str,
    policy_expectation: Option<PolicyExpectation>,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    let status = next_status.to_string();
    if !DECIDE_STATUSES.contains(&status.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx
                .query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let existing_reviewers: Vec<String> = meta.try_get::<_, Option<Vec<String>>>(2).map_err(decode_err)?.unwrap_or_default();
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &existing_reviewers).await?;
            if !access.view {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rv = tx
                .query_opt(SELECT_REVIEW_DECIDE_META_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let requested_by: Option<String> = rv.try_get(2).map_err(decode_err)?;
            let cur_status: String = rv.try_get(3).map_err(decode_err)?;
            let cur_decided_at: Option<String> = rv.try_get(4).map_err(decode_err)?;
            let cur_decided_by: Option<String> = rv.try_get(5).map_err(decode_err)?;
            let cur_updated_at: String = rv.try_get(6).map_err(decode_err)?;
            let is_reviewer: bool = tx
                .query_opt(CHECK_IS_REVIEWER_SQL, &[&rid, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .is_some_and(|r| r.try_get::<_, bool>(0).unwrap_or(false));
            let can_cancel = access.manage_members || requested_by.as_deref() == Some(actor.as_str());
            let can_decide = access.manage_members || is_reviewer;
            if if status == "cancelled" { !can_cancel } else { !can_decide } {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if matches!(cur_status.as_str(), "approved" | "rejected" | "cancelled") {
                if cur_status != status {
                    return Err(conflict("review_already_decided", "이미 종결된 검수 결정은 바꿀 수 없어요."));
                }
                return Ok(json!({
                    "id": rid, "status": cur_status, "decidedAt": cur_decided_at,
                    "decidedBy": cur_decided_by, "updatedAt": cur_updated_at,
                }));
            }
            if status == "approved" {
                let has_peer = tx
                    .query_opt(CHECK_PEER_REVIEWER_SQL, &[&rid, &actor])
                    .await
                    .map_err(map_graph_pg_error)?
                    .is_some_and(|r| r.try_get::<_, bool>(0).unwrap_or(false));
                if requested_by.as_deref() == Some(actor.as_str()) && has_peer {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
                let policy_row = tx
                    .query_opt(SELECT_POLICY_FOR_APPROVAL_SQL, &[&rid])
                    .await
                    .map_err(map_graph_pg_error)?;
                if let Some(p) = policy_row {
                    let Some(exp) = policy_expectation else {
                        return Err(conflict("studio_review_policy_conflict", "검수 정책 확인 값이 필요해요."));
                    };
                    let p_rev: String = p.try_get(0).map_err(decode_err)?;
                    let p_hash: String = p.try_get(1).map_err(decode_err)?;
                    let p_ver: i32 = p.try_get(2).map_err(decode_err)?;
                    let p_sv: i32 = p.try_get(3).map_err(decode_err)?;
                    let p_def: Value = p.try_get(4).map_err(decode_err)?;
                    let p_art: String = p.try_get(5).map_err(decode_err)?;
                    if exp.review_id != rid || exp.artifact_id != p_art || exp.revision_id != p_rev
                        || exp.root_graph_hash != p_hash || exp.policy_version != p_ver || exp.state_version != p_sv
                    {
                        return Err(conflict("studio_review_policy_conflict", "검수 정책 버전이 바뀌었어요."));
                    }
                    let elig_rows = tx
                        .query(SELECT_ELIGIBLE_POLICY_REVIEWERS_SQL, &[&rid, &work_id])
                        .await
                        .map_err(map_graph_pg_error)?;
                    let eligible: BTreeSet<String> = elig_rows
                        .iter()
                        .filter_map(|r| r.try_get::<_, String>(0).ok())
                        .collect();
                    if !access.manage_members && !eligible.contains(&actor) {
                        return Err(conflict("studio_review_policy_forbidden", "이 정책에서 승인할 권한이 없어요."));
                    }
                    let vote_rows = tx
                        .query(SELECT_POLICY_VOTES_FOR_APPROVAL_SQL, &[&rid, &p_ver])
                        .await
                        .map_err(map_graph_pg_error)?;
                    let mut votes = Vec::with_capacity(vote_rows.len());
                    for v in &vote_rows {
                        votes.push((
                            v.try_get::<_, String>(0).map_err(decode_err)?,
                            v.try_get::<_, i32>(1).map_err(decode_err)?,
                            v.try_get::<_, Value>(2).map_err(decode_err)?,
                            v.try_get::<_, bool>(3).map_err(decode_err)?,
                        ));
                    }
                    if !eval_policy_quorum(&p_def, &votes, &eligible) {
                        return Err(conflict("studio_review_policy_unsatisfied", "필수 검수 정책 정족수를 아직 채우지 못했어요."));
                    }
                } else if policy_expectation.is_some() {
                    return Err(conflict("studio_review_policy_conflict", "설정된 검수 정책이 없어요."));
                }
                let blocking: i64 = tx
                    .query_opt(COUNT_BLOCKING_COMMENTS_SQL, &[&rid])
                    .await
                    .map_err(map_graph_pg_error)?
                    .ok_or_else(|| conflict("studio_invariant_violation", "필수 댓글 수를 확인할 수 없어요."))?
                    .try_get(0)
                    .map_err(decode_err)?;
                if blocking > 0 {
                    return Err(conflict("required_review_comments_open", "승인 전에 필수 검수 댓글을 모두 해결해야 해요."));
                }
            }
            let terminal = status != "changes-requested";
            let updated = tx
                .query_opt(UPDATE_REVIEW_DECISION_TS_SQL, &[&rid, &status, &terminal, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            Ok(json!({
                "id": rid,
                "status": updated.try_get::<_, String>(0).map_err(decode_err)?,
                "decidedAt": updated.try_get::<_, Option<String>>(1).map_err(decode_err)?,
                "decidedBy": updated.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                "updatedAt": updated.try_get::<_, String>(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn create_review_comment_checked(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateCommentCheckedInput,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let cid = require_id(&input.id, MAX_IDENTIFIER_CHARS)?;
    let rid = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let body = require_bounded_text(&input.body, 1, 20_000)?;
    if !COMMENT_SEVERITIES.contains(&input.severity.as_str()) || input.assignee_ids.len() > MAX_REVIEWERS_PER_REVIEW {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_review_comment_strokes(&input.anchor, &input.strokes)?;
    let due_at = match input.due_at.as_deref() {
        Some(v) => require_timestamptz_text(v)?,
        None => String::new(),
    };
    let mut assignees = Vec::with_capacity(input.assignee_ids.len());
    for a in &input.assignee_ids {
        let uid = require_id(a, MAX_IDENTIFIER_CHARS)?;
        if assignees.contains(&uid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        assignees.push(uid);
    }
    assignees.sort();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx
                .query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &assignees).await?;
            if !access.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rv = tx
                .query_opt(LOCK_REVIEW_FOR_UPDATE_SQL, &[&rid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let rv_aid: String = rv.try_get(1).map_err(decode_err)?;
            let rv_rev: String = rv.try_get(2).map_err(decode_err)?;
            let rv_status: String = rv.try_get(4).map_err(decode_err)?;
            if input.anchor.get("artifactId").and_then(Value::as_str) != Some(rv_aid.as_str())
                || input.anchor.get("revisionId").and_then(Value::as_str) != Some(rv_rev.as_str())
            {
                return Err(conflict("review_anchor_mismatch", "댓글 앵커는 검수 대상 아티팩트·리비전과 같아야 해요."));
            }
            let art_row = tx
                .query_opt(SELECT_ARTIFACT_SCOPE_SQL, &[&rv_aid])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let art_scope: Value = art_row.try_get(1).map_err(decode_err)?;
            let anchor_scope = input.anchor.get("scope").cloned().unwrap_or(Value::Null);
            if !scope_contains(&art_scope, &anchor_scope) {
                return Err(conflict("review_anchor_scope_mismatch", "댓글 범위가 아티팩트 범위를 벗어났어요."));
            }
            if let Some(ex) = tx.query_opt(SELECT_EXISTING_COMMENT_SQL, &[&cid, &due_at]).await.map_err(map_graph_pg_error)? {
                let e_rid: String = ex.try_get(0).map_err(decode_err)?;
                let e_author: Option<String> = ex.try_get(1).map_err(decode_err)?;
                let e_body: String = ex.try_get(2).map_err(decode_err)?;
                let e_sev: String = ex.try_get(3).map_err(decode_err)?;
                let e_anchor: Value = ex.try_get(4).map_err(decode_err)?;
                let e_strokes: Value = ex.try_get(5).map_err(decode_err)?;
                let e_created: String = ex.try_get(6).map_err(decode_err)?;
                let e_due_match: bool = ex.try_get(7).map_err(decode_err)?;
                let e_assignees: Vec<String> = ex.try_get(8).map_err(decode_err)?;
                let same = e_rid == rid && e_author.as_deref() == Some(actor.as_str()) && e_body == body
                    && e_sev == input.severity && e_due_match && e_assignees == assignees
                    && canonical_sha256_pg(&e_anchor) == canonical_sha256_pg(&input.anchor)
                    && canonical_sha256_pg(&e_strokes) == canonical_sha256_pg(&input.strokes);
                if !same {
                    return Err(conflict("studio_idempotency_conflict", "같은 댓글 ID가 다른 내용으로 이미 있어요."));
                }
                return Ok(json!({ "id": cid, "reviewId": rid, "status": "open", "anchor": e_anchor, "strokes": e_strokes, "createdAt": e_created }));
            }
            if rv_status != "open" && rv_status != "changes-requested" {
                return Err(conflict("review_already_decided", "종결된 검수에는 댓글을 추가할 수 없어요."));
            }
            if let Some(src) = input.anchor.get("source") {
                if canonical_sha256_pg(&art_scope) != canonical_sha256_pg(&anchor_scope) {
                    return Err(conflict("review_anchor_scope_mismatch", "출처가 연결된 댓글은 아티팩트 범위와 정확히 같아야 해요."));
                }
                let ord = src.get("pageOrdinal").and_then(Value::as_u64).unwrap_or(u64::MAX);
                let ord_i32 = i32::try_from(ord).map_err(|_| conflict("review_source_anchor_mismatch", "페이지 순번을 확인할 수 없어요."))?;
                let tx_client = PgRwClient::Tx(tx);
                let caps = load_resolution_captures_on_client(&tx_client, &rv_aid, std::slice::from_ref(&rid)).await?;
                let preview_hash = tx
                    .query_opt(SELECT_PREVIEW_BLOB_HASH_SQL, &[&rv_rev, &ord_i32])
                    .await
                    .map_err(map_graph_pg_error)?
                    .and_then(|r| r.try_get::<_, String>(0).ok());
                let valid = caps.first().is_some_and(|cap| {
                    cap.page_rasters.get(ord as usize).is_some_and(|r| preview_hash.as_deref() == Some(r.sha256.as_str()))
                        && src.get("sourceContentDigest").and_then(Value::as_str) == Some(cap.subject.root_graph_hash.as_str())
                        && src.get("sourceServerRevision").and_then(Value::as_u64) == Some(cap.source_server_revision)
                        && cap.source_snapshot.get("pagesList").and_then(Value::as_array)
                            .and_then(|p| p.get(ord as usize))
                            .and_then(|pg| pg.get("id"))
                            .and_then(Value::as_str) == src.get("pageId").and_then(Value::as_str)
                });
                if !valid {
                    return Err(conflict("review_source_anchor_mismatch", "저장된 검수 캡처 출처와 댓글 좌표가 맞지 않아요."));
                }
            }
            if !assignees.is_empty() {
                let ok = tx.query(CHECK_ACTIVE_EDIT_ASSIGNEES_SQL, &[&work_id, &assignees]).await.map_err(map_graph_pg_error)?;
                if ok.len() != assignees.len() {
                    return Err(conflict("assignee_edit_access_missing", "모든 담당자는 편집 권한이 있어야 해요."));
                }
            }
            let created_at: String = tx
                .query_opt(INSERT_COMMENT_RET_SQL, &[&cid, &rid, &actor, &input.anchor, &body, &input.severity, &due_at, &input.strokes])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "댓글을 저장하지 못했어요."))?
                .try_get(0)
                .map_err(decode_err)?;
            for a in &assignees {
                tx.execute(INSERT_ASSIGNEE_SQL, &[&cid, a]).await.map_err(map_graph_pg_error)?;
            }
            Ok(json!({ "id": cid, "reviewId": rid, "status": "open", "anchor": input.anchor, "strokes": input.strokes, "createdAt": created_at }))
        })
    })
}

pub fn resolve_review_comment_by_id(
    pool: &PgRwPool,
    actor_id: &str,
    input: ResolveCommentInput,
) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let cid = require_id(&input.comment_id, MAX_IDENTIFIER_CHARS)?;
    let res_rev = require_id(&input.resolution_revision_id, MAX_IDENTIFIER_CHARS)?;
    if input.status != "resolved" && input.status != "dismissed" {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(RESOLVE_COMMENT_WORK_RO_SQL, &[&cid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let review_id: String = meta.try_get(1).map_err(decode_err)?;
            let artifact_id: String = meta.try_get(2).map_err(decode_err)?;
            // 정규 잠금 순서: "user" -> creator_work -> collaborator -> studio_review -> studio_review_comment.
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &[]).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rv = tx.query_opt(LOCK_REVIEW_FOR_UPDATE_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let rv_status: String = rv.try_get(4).map_err(decode_err)?;
            let cm = tx.query_opt(LOCK_COMMENT_FOR_UPDATE_SQL, &[&cid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let c_status: String = cm.try_get(3).map_err(decode_err)?;
            let c_res_rev: Option<String> = cm.try_get(4).map_err(decode_err)?;
            let c_res_by: Option<String> = cm.try_get(5).map_err(decode_err)?;
            let c_updated: String = cm.try_get(6).map_err(decode_err)?;
            if let Some(ref src_ref) = input.resolution_source_ref {
                let tx_client = PgRwClient::Tx(tx);
                let ids = vec![review_id.clone(), src_ref.review_id.clone()];
                let caps = load_resolution_captures_on_client(&tx_client, &artifact_id, &ids).await?;
                let original = caps.iter().find(|c| c.subject.review_id == review_id);
                let replacement = caps.iter().find(|c| c.subject.review_id == src_ref.review_id);
                let ok = matches!((original, replacement), (Some(o), Some(n))
                    if &n.subject == src_ref
                        && o.subject.work_id == work_id
                        && n.subject.work_id == o.subject.work_id
                        && n.subject.project_id == o.subject.project_id
                        && n.subject.revision_id != o.subject.revision_id
                        && n.submission_id == res_rev
                        && n.source_server_revision > o.source_server_revision
                        && n.sequence > o.sequence);
                if !ok {
                    return Err(conflict("review_resolution_source_mismatch", "해결 근거 캡처가 후속 서버 증명 제출본과 일치하지 않아요."));
                }
            }
            if (c_status == "resolved" || c_status == "dismissed")
                && c_status == input.status
                && c_res_rev.as_deref() == Some(res_rev.as_str())
            {
                return Ok(json!({ "id": cid, "status": c_status, "resolutionRevisionId": c_res_rev, "resolvedBy": c_res_by, "updatedAt": c_updated }));
            }
            if rv_status != "open" && rv_status != "changes-requested" {
                return Err(conflict("review_already_decided", "종결된 검수의 댓글 해결 상태는 바꿀 수 없어요."));
            }
            if c_status == "resolved" || c_status == "dismissed" {
                return Err(conflict("review_comment_already_resolved", "이미 해결된 댓글은 다시 연 뒤 변경해 주세요."));
            }
            let rev_kind: String = tx.query_opt(SELECT_REVISION_KIND_SQL, &[&res_rev, &artifact_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?
                .try_get(0).map_err(decode_err)?;
            if !RESOLVABLE_REVISION_KINDS.contains(&rev_kind.as_str()) {
                return Err(conflict("review_resolution_revision_kind", "해결 리비전은 편집 가능하거나 승인된 리비전이어야 해요."));
            }
            let upd = tx.query_opt(UPDATE_COMMENT_RESOLVE_SQL, &[&cid, &input.status, &res_rev, &actor]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            Ok(json!({
                "id": cid,
                "status": upd.try_get::<_, String>(0).map_err(decode_err)?,
                "resolutionRevisionId": upd.try_get::<_, String>(1).map_err(decode_err)?,
                "resolvedBy": upd.try_get::<_, String>(2).map_err(decode_err)?,
                "updatedAt": upd.try_get::<_, String>(3).map_err(decode_err)?,
            }))
        })
    })
}

pub fn reopen_review_comment_by_id(pool: &PgRwPool, actor_id: &str, comment_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let cid = require_id(comment_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(RESOLVE_COMMENT_WORK_RO_SQL, &[&cid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let review_id: String = meta.try_get(1).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &[]).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rv = tx.query_opt(LOCK_REVIEW_FOR_UPDATE_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let rv_status: String = rv.try_get(4).map_err(decode_err)?;
            let cm = tx.query_opt(LOCK_COMMENT_FOR_UPDATE_SQL, &[&cid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let c_status: String = cm.try_get(3).map_err(decode_err)?;
            let c_updated: String = cm.try_get(6).map_err(decode_err)?;
            if c_status == "open" || c_status == "reopened" {
                return Ok(json!({ "id": cid, "status": c_status, "resolutionRevisionId": Value::Null, "resolvedBy": Value::Null, "updatedAt": c_updated }));
            }
            if rv_status != "open" && rv_status != "changes-requested" {
                return Err(conflict("review_already_decided", "종결된 검수의 댓글은 다시 열 수 없어요."));
            }
            let updated_at: String = tx.query_opt(UPDATE_COMMENT_REOPEN_SQL, &[&cid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?
                .try_get(0).map_err(decode_err)?;
            Ok(json!({ "id": cid, "status": "reopened", "resolutionRevisionId": Value::Null, "resolvedBy": Value::Null, "updatedAt": updated_at }))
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
    fn enforces_core_reviews_sql_hygiene_and_quorum() {
        for (sql, n) in [
            (SELECT_REVIEW_DETAIL_RO_SQL, 1),
            (SELECT_REVIEW_COMMENTS_DETAIL_RO_SQL, 1),
            (SELECT_EXISTING_REVIEW_SQL, 1),
            (SELECT_REVISION_KIND_SQL, 2),
            (CHECK_ACTIVE_REVIEWERS_SQL, 2),
            (CHECK_ACTIVE_EDIT_ASSIGNEES_SQL, 2),
            (LIST_REVIEWERS_SQL, 1),
            (CHECK_PEER_REVIEWER_SQL, 2),
            (CHECK_IS_REVIEWER_SQL, 2),
            (SELECT_POLICY_FOR_APPROVAL_SQL, 1),
            (SELECT_POLICY_VOTES_FOR_APPROVAL_SQL, 2),
            (COUNT_BLOCKING_COMMENTS_SQL, 1),
            (SELECT_EXISTING_COMMENT_SQL, 2),
            (RESOLVE_COMMENT_WORK_RO_SQL, 1),
            (SELECT_ARTIFACT_SCOPE_SQL, 1),
            (SELECT_PREVIEW_BLOB_HASH_SQL, 2),
            (SELECT_ELIGIBLE_POLICY_REVIEWERS_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (INSERT_REVIEW_RET_SQL, 5),
            (UPSERT_REVIEWER_SQL, 2),
            (SELECT_REVIEW_DECIDE_META_SQL, 1),
            (UPDATE_REVIEW_DECISION_TS_SQL, 4),
            (INSERT_COMMENT_RET_SQL, 8),
            (INSERT_ASSIGNEE_SQL, 2),
            (LOCK_COMMENT_FOR_UPDATE_SQL, 1),
            (UPDATE_COMMENT_RESOLVE_SQL, 4),
            (UPDATE_COMMENT_REOPEN_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let def = json!({ "mode": "parallel", "groups": [{ "id": "g1", "reviewerIds": ["u1"], "requiredApprovals": 1 }] });
        let elig: BTreeSet<String> = ["u1".to_string()].into_iter().collect();
        assert!(eval_policy_quorum(&def, &[("u1".into(), 1, json!({ "groupId": "g1", "decision": "approve" }), true)], &elig));
        assert!(!eval_policy_quorum(&def, &[("u1".into(), 1, json!({ "groupId": "g1", "decision": "approve" }), false)], &elig));
    }
}
