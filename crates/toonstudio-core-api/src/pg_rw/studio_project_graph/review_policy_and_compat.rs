#![forbid(unsafe_code)]
//! `0082`+`0083` 리뷰 정책·이력(`studio_review_policy*`) 및 `0064` 호환성 리포트
//! (`studio_compatibility_report`) 저장소. `reviews_and_policy` 모듈이 재수출한다.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_postgres::Row;

use super::access_and_core::check_artifact_access_ro;
use super::reviews_and_policy::{
    lock_actor_and_work_tx, LOCK_REVIEW_FOR_UPDATE_SQL, MAX_REVIEWERS_PER_REVIEW,
    RESOLVE_REVIEW_WORK_RO_SQL,
};
use super::{
    conflict, decode_err, json_byte_len, map_graph_pg_error, require_bounded_text, require_id,
    require_optional_id, require_sha256_hex, require_user_401, resolve_collaboration_access,
    FORBIDDEN_MSG, INVALID_INPUT_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const MAX_POLICY_DEFINITION_BYTES: usize = 262_144;
pub const MAX_POLICY_EVENTS_PER_REVIEW: i64 = 4_096;

const COMPAT_FORMATS: [&str; 22] = [
    "psd", "psb", "png", "jpeg", "webp", "tiff", "clip", "cmc", "ora", "svg",
    "gltf", "glb", "vrm", "obj", "fbx", "usd", "usdz", "dae", "stl", "hdr", "exr", "unknown",
];
const COMPAT_GRADES: [&str; 4] = ["A", "B", "C", "D"];

const SELECT_REVIEW_POLICY_RO_SQL: &str =
    r#"SELECT p."reviewId"::text, r."artifactId"::text, p."revisionId"::text, p."rootGraphHash"::text, p."policyVersion"::integer, p."stateVersion"::integer, p.definition, p."configuredBy"::text, to_char((p."configuredAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review_policy p JOIN studio_review r ON r.id = p."reviewId" WHERE p."reviewId" = $1::text LIMIT 1"#;
const SELECT_POLICY_LATEST_VOTES_RO_SQL: &str =
    r#"SELECT DISTINCT ON (payload->>'groupId', "actorId") "actorId"::text, "stateVersion"::integer, payload, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE("accessEpoch" = studio_review_policy_actor_epoch($1::text, "actorId"), false) FROM studio_review_policy_event WHERE "reviewId" = $1::text AND "policyVersion" = $2::integer AND kind = 'vote' ORDER BY payload->>'groupId', "actorId", "stateVersion" DESC"#;
const LIST_POLICY_HISTORY_RO_SQL: &str =
    r#"SELECT id::text, "policyVersion"::integer, "stateVersion"::integer, kind::text, "actorId"::text, payload, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_review_policy_event WHERE "reviewId" = $1::text AND ($2::integer IS NULL OR "stateVersion" < $2::integer) ORDER BY "stateVersion" DESC LIMIT 26"#;
const SELECT_PROJECT_ACCESS_FOR_COMPAT_RO_SQL: &str =
    r#"SELECT w."userId"::text, m.role::text, m.status::text, u.status::text FROM studio_project_graph p JOIN creator_work w ON w.id = p."workId" JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE p.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const LIST_COMPAT_REPORTS_RO_SQL: &str =
    r#"SELECT r.id::text, r."projectId"::text, r."artifactId"::text, r."sourceFormat"::text, r."sourceFileName"::text, r."sourceHash"::text, r."sourceSize"::bigint, r.grade::text, r.summary, r.items, r."requiresApproval", r."approvedBy"::text, to_char((r."approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), COALESCE(b."mediaType"::text, 'application/octet-stream') FROM studio_compatibility_report r LEFT JOIN studio_blob b ON b.hash = r."sourceHash" WHERE r."projectId" = $1::text ORDER BY r."createdAt" DESC, r.id ASC LIMIT 500"#;
const SELECT_COMPAT_REPORT_RO_SQL: &str =
    r#"SELECT id::text, "projectId"::text, "artifactId"::text, "sourceFormat"::text, "sourceFileName"::text, "sourceHash"::text, "sourceSize"::bigint, grade::text, summary, items, "requiresApproval", "approvedBy"::text, to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM studio_compatibility_report WHERE id = $1::text LIMIT 1"#;
const SELECT_REPORT_ACCESS_RO_SQL: &str =
    r#"SELECT p."workId"::text, w."userId"::text, m.role::text, m.status::text, u.status::text FROM studio_compatibility_report cr JOIN studio_project_graph p ON p.id = cr."projectId" JOIN creator_work w ON w.id = p."workId" JOIN "user" u ON u.id = $2::text LEFT JOIN creator_work_collaborator m ON m."workId" = w.id AND m."userId" = $2::text WHERE cr.id = $1::text AND w."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL LIMIT 1"#;
const SELECT_POLICY_EVENT_RECEIPT_SQL: &str =
    r#"SELECT "reviewId"::text, "actorId"::text, "commandHash"::text FROM studio_review_policy_event WHERE id = $1::text LIMIT 1"#;
const COUNT_POLICY_EVENTS_SQL: &str =
    r#"SELECT count(*)::bigint FROM studio_review_policy_event WHERE "reviewId" = $1::text"#;
const SELECT_WORK_BY_PROJECT_RO_SQL: &str =
    r#"SELECT p."workId"::text FROM studio_project_graph p JOIN creator_work w ON w.id = p."workId" AND w."deletedAt" IS NULL WHERE p.id = $1::text LIMIT 1"#;

const UPSERT_REVIEW_POLICY_SQL: &str =
    r#"INSERT INTO studio_review_policy ("reviewId", "revisionId", "rootGraphHash", "policyVersion", "stateVersion", definition, "configuredBy") VALUES ($1::text, $2::text, $3::text, $4::integer, $5::integer, $6::jsonb, $7::text) ON CONFLICT ("reviewId") DO UPDATE SET "policyVersion" = $4::integer, "stateVersion" = $5::integer, definition = $6::jsonb, "configuredBy" = $7::text, "configuredAt" = GREATEST(statement_timestamp(), studio_review_policy."configuredAt")"#;
const BUMP_POLICY_STATE_VERSION_SQL: &str =
    r#"UPDATE studio_review_policy SET "stateVersion" = $2::integer WHERE "reviewId" = $1::text"#;
const INSERT_POLICY_EVENT_SQL: &str =
    r#"INSERT INTO studio_review_policy_event (id, "reviewId", "policyVersion", "stateVersion", kind, "actorId", "commandHash", payload, "accessEpoch") VALUES ($1::text, $2::text, $3::integer, $4::integer, $5::text, $6::text, $7::text, $8::jsonb, CASE WHEN $5::text = 'vote' THEN studio_review_policy_actor_epoch($2::text, $6::text) ELSE NULL END)"#;
const INSERT_COMPAT_REPORT_SQL: &str =
    r#"INSERT INTO studio_compatibility_report (id, "projectId", "artifactId", "sourceFormat", "sourceFileName", "sourceHash", "sourceSize", grade, summary, items, "requiresApproval") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint, $8::text, $9::jsonb, $10::jsonb, $11::boolean)"#;
const APPROVE_COMPAT_REPORT_SQL: &str =
    r#"UPDATE studio_compatibility_report SET "approvedBy" = $2::text, "approvedAt" = statement_timestamp() WHERE id = $1::text AND "requiresApproval" = true AND "approvedBy" IS NULL AND "approvedAt" IS NULL RETURNING to_char(("approvedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewPolicyRecord {
    pub review_id: String,
    pub artifact_id: String,
    pub revision_id: String,
    pub root_graph_hash: String,
    pub policy_version: i32,
    pub state_version: i32,
    pub definition: Value,
    pub configured_by: String,
    pub configured_at: String,
    pub votes: Vec<StudioReviewPolicyVote>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewPolicyVote {
    pub actor_id: String,
    pub state_version: i32,
    pub payload: Value,
    pub created_at: String,
    pub access_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioReviewPolicyHistoryPage {
    pub entries: Vec<Value>,
    pub next_before_state_version: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioCompatibilityReportRecord {
    pub id: String,
    pub project_id: String,
    pub artifact_id: Option<String>,
    pub source_format: String,
    pub source_file_name: String,
    pub source_hash: String,
    pub source_size: i64,
    pub grade: String,
    pub summary: Value,
    pub items: Value,
    pub requires_approval: bool,
    pub approved_by: Option<String>,
    pub approved_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioCompatibilityReportListItem {
    pub record: StudioCompatibilityReportRecord,
    pub source_media_type: String,
}

pub struct ReviewPolicyCommandInput {
    pub event_id: String,
    pub review_id: String,
    pub kind: String,
    pub expected_policy_version: i32,
    pub expected_state_version: i32,
    pub command_hash: String,
    pub definition: Option<Value>,
    pub payload: Value,
}

pub struct CreateCompatReportInput {
    pub id: String,
    pub project_id: String,
    pub artifact_id: Option<String>,
    pub source_format: String,
    pub source_file_name: String,
    pub source_hash: String,
    pub source_size: i64,
    pub grade: String,
    pub summary: Value,
    pub items: Value,
    pub requires_approval: bool,
}

fn validate_policy_definition(def: &Value) -> Result<(), PgRwError> {
    if !def.is_object() || json_byte_len(def) > MAX_POLICY_DEFINITION_BYTES {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mode = def.get("mode").and_then(Value::as_str).unwrap_or_default();
    if mode != "parallel" && mode != "sequential" {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let Some(groups) = def.get("groups").and_then(Value::as_array) else {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    };
    if !(1..=8).contains(&groups.len()) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let mut group_ids = BTreeSet::new();
    for group in groups {
        let Some(gid) = group.get("id").and_then(Value::as_str) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if gid.trim().is_empty() || !group_ids.insert(gid) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        let Some(reviewers) = group.get("reviewerIds").and_then(Value::as_array) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if !(1..=MAX_REVIEWERS_PER_REVIEW).contains(&reviewers.len()) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
        let mut seen = BTreeSet::new();
        for rid in reviewers {
            let Some(s) = rid.as_str() else {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            };
            if s.trim().is_empty() || !seen.insert(s) {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            }
        }
        let Some(req) = group.get("requiredApprovals").and_then(Value::as_i64) else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        if req < 1 || req > i64::try_from(reviewers.len()).unwrap_or(64) {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        }
    }
    Ok(())
}

fn compat_from_row(row: &Row) -> Result<StudioCompatibilityReportRecord, PgRwError> {
    Ok(StudioCompatibilityReportRecord {
        id: row.try_get(0).map_err(decode_err)?,
        project_id: row.try_get(1).map_err(decode_err)?,
        artifact_id: row.try_get(2).map_err(decode_err)?,
        source_format: row.try_get(3).map_err(decode_err)?,
        source_file_name: row.try_get(4).map_err(decode_err)?,
        source_hash: row.try_get(5).map_err(decode_err)?,
        source_size: row.try_get(6).map_err(decode_err)?,
        grade: row.try_get(7).map_err(decode_err)?,
        summary: row.try_get(8).map_err(decode_err)?,
        items: row.try_get(9).map_err(decode_err)?,
        requires_approval: row.try_get(10).map_err(decode_err)?,
        approved_by: row.try_get(11).map_err(decode_err)?,
        approved_at: row.try_get(12).map_err(decode_err)?,
        created_at: row.try_get(13).map_err(decode_err)?,
    })
}

pub fn get_review_policy(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
) -> Result<Option<StudioReviewPolicyRecord>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let meta = client.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let aid: String = meta.try_get(1).map_err(decode_err)?;
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let Some(row) = client.query_opt(SELECT_REVIEW_POLICY_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)? else {
                return Ok(None);
            };
            let policy_version: i32 = row.try_get(4).map_err(decode_err)?;
            let vote_rows = client.query(SELECT_POLICY_LATEST_VOTES_RO_SQL, &[&rid, &policy_version]).await.map_err(map_graph_pg_error)?;
            let mut votes = Vec::with_capacity(vote_rows.len());
            for v in &vote_rows {
                votes.push(StudioReviewPolicyVote {
                    actor_id: v.try_get(0).map_err(decode_err)?,
                    state_version: v.try_get(1).map_err(decode_err)?,
                    payload: v.try_get(2).map_err(decode_err)?,
                    created_at: v.try_get(3).map_err(decode_err)?,
                    access_current: v.try_get(4).map_err(decode_err)?,
                });
            }
            Ok(Some(StudioReviewPolicyRecord {
                review_id: row.try_get(0).map_err(decode_err)?,
                artifact_id: row.try_get(1).map_err(decode_err)?,
                revision_id: row.try_get(2).map_err(decode_err)?,
                root_graph_hash: row.try_get(3).map_err(decode_err)?,
                policy_version,
                state_version: row.try_get(5).map_err(decode_err)?,
                definition: row.try_get(6).map_err(decode_err)?,
                configured_by: row.try_get(7).map_err(decode_err)?,
                configured_at: row.try_get(8).map_err(decode_err)?,
                votes,
            }))
        })
    })
}

pub fn list_review_policy_history(
    pool: &PgRwPool,
    actor_id: &str,
    review_id: &str,
    before_state_version: Option<i32>,
) -> Result<StudioReviewPolicyHistoryPage, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(review_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let meta = client.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let aid: String = meta.try_get(1).map_err(decode_err)?;
            let _ = check_artifact_access_ro(&client, &actor, &aid).await?;
            let rows = client.query(LIST_POLICY_HISTORY_RO_SQL, &[&rid, &before_state_version]).await.map_err(map_graph_pg_error)?;
            let has_more = rows.len() > 25;
            let mut entries = Vec::with_capacity(rows.len().min(25));
            let mut last_ver = None;
            for row in rows.iter().take(25) {
                let sv: i32 = row.try_get(2).map_err(decode_err)?;
                last_ver = Some(sv);
                entries.push(serde_json::json!({
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                    "policyVersion": row.try_get::<_, i32>(1).map_err(decode_err)?,
                    "stateVersion": sv,
                    "kind": row.try_get::<_, String>(3).map_err(decode_err)?,
                    "actorId": row.try_get::<_, String>(4).map_err(decode_err)?,
                    "command": row.try_get::<_, Value>(5).map_err(decode_err)?,
                    "createdAt": row.try_get::<_, String>(6).map_err(decode_err)?,
                }));
            }
            Ok(StudioReviewPolicyHistoryPage {
                entries,
                next_before_state_version: if has_more { last_ver } else { None },
            })
        })
    })
}

pub fn apply_review_policy_command(
    pool: &PgRwPool,
    actor_id: &str,
    input: ReviewPolicyCommandInput,
) -> Result<bool, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let event_id = require_id(&input.event_id, MAX_IDENTIFIER_CHARS)?;
    let review_id = require_id(&input.review_id, MAX_IDENTIFIER_CHARS)?;
    let cmd_hash = require_sha256_hex(&input.command_hash)?;
    if (input.kind != "configure" && input.kind != "vote")
        || !input.payload.is_object()
        || json_byte_len(&input.payload) > MAX_POLICY_DEFINITION_BYTES
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    if input.kind == "configure" {
        let Some(ref def) = input.definition else {
            return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        };
        validate_policy_definition(def)?;
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(RESOLVE_REVIEW_WORK_RO_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let reviewers: Vec<String> = meta.try_get::<_, Option<Vec<String>>>(2).map_err(decode_err)?.unwrap_or_default();
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &reviewers).await?;
            if !access.view {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            if input.kind == "configure" && !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rev_row = tx.query_opt(LOCK_REVIEW_FOR_UPDATE_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let cur = tx.query_opt(SELECT_REVIEW_POLICY_RO_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?;
            if input.kind == "vote" {
                let Some(ref policy_row) = cur else {
                    return Err(conflict("studio_policy_conflict", "설정된 검수 정책이 없어요."));
                };
                let Some(gid) = input.payload.get("groupId").and_then(Value::as_str) else {
                    return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
                };
                let def: Value = policy_row.try_get(6).map_err(decode_err)?;
                let in_group = def
                    .get("groups")
                    .and_then(Value::as_array)
                    .and_then(|groups| {
                        groups
                            .iter()
                            .find(|g| g.get("id").and_then(Value::as_str) == Some(gid))
                    })
                    .and_then(|g| g.get("reviewerIds").and_then(Value::as_array))
                    .is_some_and(|rids| rids.iter().any(|v| v.as_str() == Some(actor.as_str())));
                if !in_group {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
            }
            if let Some(receipt) = tx.query_opt(SELECT_POLICY_EVENT_RECEIPT_SQL, &[&event_id]).await.map_err(map_graph_pg_error)? {
                let r_id: String = receipt.try_get(0).map_err(decode_err)?;
                let r_actor: String = receipt.try_get(1).map_err(decode_err)?;
                let r_hash: String = receipt.try_get(2).map_err(decode_err)?;
                if r_id != review_id || r_actor != actor || r_hash != cmd_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 내용으로 이미 처리됐어요."));
                }
                return Ok(true);
            }
            let status: String = rev_row.try_get(4).map_err(decode_err)?;
            if status != "open" && status != "changes-requested" {
                return Err(conflict("studio_review_closed", "이미 종결된 검수에는 정책이나 투표를 기록할 수 없어요."));
            }
            let cnt: i64 = tx.query_opt(COUNT_POLICY_EVENTS_SQL, &[&review_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_invariant_violation", "이벤트 수를 확인하지 못했어요."))?
                .try_get(0).map_err(decode_err)?;
            if cnt >= MAX_POLICY_EVENTS_PER_REVIEW {
                return Err(conflict("studio_policy_capacity", "정책 이벤트 한도를 초과했어요."));
            }
            let (cur_pv, cur_sv) = match cur {
                Some(ref r) => (r.try_get::<_, i32>(4).map_err(decode_err)?, r.try_get::<_, i32>(5).map_err(decode_err)?),
                None => (0, 0),
            };
            if cur_pv != input.expected_policy_version || cur_sv != input.expected_state_version {
                return Err(conflict("studio_policy_conflict", "검수 정책 버전이 이미 바뀌었어요."));
            }
            let next_sv = cur_sv + 1;
            let next_pv = cur_pv + i32::from(input.kind == "configure");
            if input.kind == "configure" {
                if !access.manage_members {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
                let revision_id: String = rev_row.try_get(2).map_err(decode_err)?;
                let root_hash: String = rev_row.try_get(3).map_err(decode_err)?;
                let def = input.definition.as_ref().ok_or_else(|| PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()))?;
                tx.execute(UPSERT_REVIEW_POLICY_SQL, &[&review_id, &revision_id, &root_hash, &next_pv, &next_sv, def, &actor])
                    .await
                    .map_err(map_graph_pg_error)?;
            } else {
                if cur.is_none() {
                    return Err(conflict("studio_policy_conflict", "설정된 검수 정책이 없어요."));
                }
                tx.execute(BUMP_POLICY_STATE_VERSION_SQL, &[&review_id, &next_sv])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            tx.execute(
                INSERT_POLICY_EVENT_SQL,
                &[&event_id, &review_id, &next_pv, &next_sv, &input.kind, &actor, &cmd_hash, &input.payload],
            )
            .await
            .map_err(map_graph_pg_error)?;
            Ok(false)
        })
    })
}

pub fn list_compatibility_reports(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
) -> Result<Vec<StudioCompatibilityReportListItem>, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pid = require_id(project_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client
                .query_opt(SELECT_PROJECT_ACCESS_FOR_COMPAT_RO_SQL, &[&pid, &actor])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner_id: String = acc.try_get(0).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(1).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let user_status: String = acc.try_get(3).map_err(decode_err)?;
            if user_status != "active"
                || !resolve_collaboration_access(&actor, &owner_id, role.as_deref(), status.as_deref())
                    .view
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let rows = client
                .query(LIST_COMPAT_REPORTS_RO_SQL, &[&pid])
                .await
                .map_err(map_graph_pg_error)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in &rows {
                out.push(StudioCompatibilityReportListItem {
                    record: compat_from_row(row)?,
                    source_media_type: row.try_get(14).map_err(decode_err)?,
                });
            }
            Ok(out)
        })
    })
}

pub fn get_compatibility_report(
    pool: &PgRwPool,
    actor_id: &str,
    report_id: &str,
) -> Result<StudioCompatibilityReportRecord, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(report_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let acc = client.query_opt(SELECT_REPORT_ACCESS_RO_SQL, &[&rid, &actor]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let owner_id: String = acc.try_get(1).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(3).map_err(decode_err)?;
            let user_status: String = acc.try_get(4).map_err(decode_err)?;
            if user_status != "active"
                || !resolve_collaboration_access(&actor, &owner_id, role.as_deref(), status.as_deref()).view
            {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let row = client.query_opt(SELECT_COMPAT_REPORT_RO_SQL, &[&rid]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            compat_from_row(&row)
        })
    })
}

pub fn create_compatibility_report(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateCompatReportInput,
) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let id = require_id(&input.id, MAX_IDENTIFIER_CHARS)?;
    let project_id = require_id(&input.project_id, MAX_IDENTIFIER_CHARS)?;
    let artifact_id = require_optional_id(input.artifact_id.as_deref(), MAX_IDENTIFIER_CHARS)?;
    let src_hash = require_sha256_hex(&input.source_hash)?;
    let src_name = require_bounded_text(&input.source_file_name, 1, 1024)?;
    if !COMPAT_FORMATS.contains(&input.source_format.as_str())
        || !COMPAT_GRADES.contains(&input.grade.as_str())
        || input.source_size < 0
        || !input.summary.is_object()
        || !input.items.is_array()
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let work_row = tx.query_opt(SELECT_WORK_BY_PROJECT_RO_SQL, &[&project_id]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = work_row.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &[]).await?;
            if !access.edit {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            tx.execute(
                INSERT_COMPAT_REPORT_SQL,
                &[
                    &id, &project_id, &artifact_id, &input.source_format, &src_name, &src_hash,
                    &input.source_size, &input.grade, &input.summary, &input.items, &input.requires_approval,
                ],
            )
            .await
            .map_err(map_graph_pg_error)?;
            Ok(id)
        })
    })
}

pub fn approve_compatibility_report(
    pool: &PgRwPool,
    actor_id: &str,
    report_id: &str,
) -> Result<String, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let rid = require_id(report_id, MAX_IDENTIFIER_CHARS)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let meta = tx.query_opt(SELECT_REPORT_ACCESS_RO_SQL, &[&rid, &actor]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
            let work_id: String = meta.try_get(0).map_err(decode_err)?;
            let access = lock_actor_and_work_tx(tx, &actor, &work_id, &[]).await?;
            if !access.manage_members {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
            }
            let updated = tx.query_opt(APPROVE_COMPAT_REPORT_SQL, &[&rid, &actor]).await.map_err(map_graph_pg_error)?
                .ok_or_else(|| conflict("studio_immutable_violation", "이미 승인됐거나 승인이 필요 없는 리포트예요."))?;
            updated.try_get(0).map_err(decode_err)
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
    fn enforces_policy_and_compat_sql_hygiene() {
        for (sql, n) in [
            (SELECT_REVIEW_POLICY_RO_SQL, 1),
            (SELECT_POLICY_LATEST_VOTES_RO_SQL, 2),
            (LIST_POLICY_HISTORY_RO_SQL, 2),
            (SELECT_COMPAT_REPORT_RO_SQL, 1),
            (SELECT_PROJECT_ACCESS_FOR_COMPAT_RO_SQL, 2),
            (LIST_COMPAT_REPORTS_RO_SQL, 1),
            (SELECT_REPORT_ACCESS_RO_SQL, 2),
            (SELECT_WORK_BY_PROJECT_RO_SQL, 1),
            (SELECT_POLICY_EVENT_RECEIPT_SQL, 1),
            (COUNT_POLICY_EVENTS_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        for (sql, n) in [
            (UPSERT_REVIEW_POLICY_SQL, 7),
            (BUMP_POLICY_STATE_VERSION_SQL, 2),
            (INSERT_POLICY_EVENT_SQL, 8),
            (INSERT_COMPAT_REPORT_SQL, 11),
            (APPROVE_COMPAT_REPORT_SQL, 2),
        ] {
            assert_no_runtime_ddl(sql);
            assert_naive_utc_join_safe(sql);
            assert_sequential_placeholders(sql, n);
        }
        let valid_def = serde_json::json!({
            "mode": "sequential",
            "groups": [{ "id": "lead", "reviewerIds": ["u1", "u2"], "requiredApprovals": 1 }]
        });
        assert!(validate_policy_definition(&valid_def).is_ok());
        let bad_quorum = serde_json::json!({
            "mode": "parallel",
            "groups": [{ "id": "lead", "reviewerIds": ["u1"], "requiredApprovals": 2 }]
        });
        assert!(validate_policy_definition(&bad_quorum).is_err());
    }
}
