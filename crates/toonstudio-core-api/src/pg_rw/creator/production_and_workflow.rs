#![forbid(unsafe_code)]
//! `creator_work_production_workspace`, `creator_studio_personal_kit`,
//! `creator_role_workspace_preference`, `creator_work_scoped_write_policy`,
//! `creator_work_scoped_write_receipt` PostgreSQL 17 직접 R/W 저장소 (`0050`, `0067`, `0117`, `0120`).
//!
//! - 모든 작품 쓰기 경로에서 `"user" FOR SHARE`를 `creator_work FOR UPDATE`보다 먼저 획득한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::pg_rw::creator::collaborators::LOCK_WORK_ACCESS_FOR_UPDATE_SQL;
use crate::pg_rw::creator::production_guards::{
    check_review_ref_work_ids, protected_production_operation, record_handoff_invalidations_tx,
    validate_studio_production_review_changes_tx,
};
use crate::pg_rw::creator::review_task_completion::{
    record_completion_invalidations_tx, MONOTONIC_WS_CLOCK_SQL, NOW_UTC_US_SQL,
};
use crate::pg_rw::creator::{
    conflict_with_code, decode_err, is_sha256_hex, lock_user_then_work_tx, map_creator_pg_error,
    normalize_id, require_active_user_for_share_tx, require_actor_id, require_json_object,
    ERR_CODE_IDEMPOTENCY_CONFLICT, ERR_CODE_REVISION_CONFLICT, FORBIDDEN_MSG, INVALID_INPUT_MSG,
    MAX_ID_UTF16_LEN, MAX_SCOPED_MUTATION_ID_UTF16_LEN, WORK_NOT_FOUND_MSG,
};
use crate::pg_rw::studio_project_graph::{resolve_collaboration_access, CollaborationAccess};
use crate::pg_rw::{PgRwError, PgRwPool};

pub use super::review_links::{
    create_review_link, list_review_feedback, list_work_review_links, revoke_review_link,
    submit_review_feedback, CreateReviewLinkInput, ReviewFeedbackInput, MAX_FEEDBACK_BODY_CHARS,
    MAX_FEEDBACK_NAME_CHARS, MAX_REVIEW_LINK_PAGES,
};

pub const ROLE_PIPELINE_STAGES: [&str; 8] = [
    "story-script", "storyboard-conte", "bg3d-spatial", "line-art-ink",
    "flat-color-mask", "shading-fx-post", "lettering-sfx", "pd-editorial-review",
];
pub const SCOPED_WRITE_KINDS: [&str; 8] = [
    "management", "rest", "crdt", "op", "graph", "capture", "asset", "submission",
];
pub const MAX_SCOPED_ARRAY_LEN: usize = 100_000;

const WORKSPACE_NOT_FOUND_MSG: &str = "제작 작업공간을 찾을 수 없어요.";
const REVISION_CONFLICT_MSG: &str = "다른 곳에서 먼저 저장되었어요. 최신 버전을 확인해 주세요.";
const IDEMPOTENCY_CONFLICT_MSG: &str = "같은 요청 식별자로 다른 내용이 전송되었어요.";

const GET_PRODUCTION_WORKSPACE_CLIENT_SQL: &str = r#"SELECT pw."workId"::text, pw."revision"::int4, pw."document", pw."updatedBy"::text, to_char((pw."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((pw."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_production_workspace" AS pw INNER JOIN public."creator_work" AS w ON w."id" = pw."workId" WHERE pw."workId" = $1::text AND w."deletedAt" IS NULL AND (w."userId" = $2::text OR EXISTS (SELECT 1 FROM public."creator_work_collaborator" AS c WHERE c."workId" = w."id" AND c."userId" = $2::text AND c."status" = 'active')) LIMIT 1"#;
const LOCK_PRODUCTION_WORKSPACE_SQL: &str = r#"SELECT "revision"::int4, "document" FROM public."creator_work_production_workspace" WHERE "workId" = $1::text LIMIT 1 FOR UPDATE"#;
const INSERT_PRODUCTION_WORKSPACE_SQL: &str = r#"INSERT INTO public."creator_work_production_workspace" ("workId", "revision", "document", "updatedBy", "createdAt", "updatedAt") VALUES ($1::text, 1, $2::jsonb, $3::text, $4::text::timestamptz, $4::text::timestamptz) RETURNING "revision"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')"#;
const UPDATE_PRODUCTION_WORKSPACE_SQL: &str = r#"UPDATE public."creator_work_production_workspace" SET "revision" = "revision" + 1, "document" = $3::jsonb, "updatedBy" = $4::text, "updatedAt" = $5::text::timestamptz WHERE "workId" = $1::text AND "revision" = $2::int4 RETURNING "revision"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')"#;
const GET_PERSONAL_KIT_CLIENT_SQL: &str = r#"SELECT "userId"::text, "revision"::int4, "document", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_studio_personal_kit" WHERE "userId" = $1::text LIMIT 1"#;
const UPSERT_PERSONAL_KIT_SQL: &str = r#"INSERT INTO public."creator_studio_personal_kit" ("userId", "revision", "document", "createdAt", "updatedAt") VALUES ($1::text, 1, $2::jsonb, now(), now()) ON CONFLICT ("userId") DO UPDATE SET "revision" = public."creator_studio_personal_kit"."revision" + 1, "document" = EXCLUDED."document", "updatedAt" = now() WHERE public."creator_studio_personal_kit"."revision" = $3::int4 RETURNING "revision"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const GET_ROLE_PREF_CLIENT_SQL: &str = r#"SELECT "userId"::text, "projectKey"::text, "revision"::int4, "document", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_role_workspace_preference" WHERE "userId" = $1::text AND "projectKey" = $2::text LIMIT 1"#;
const UPSERT_ROLE_PREF_SQL: &str = r#"INSERT INTO public."creator_role_workspace_preference" ("userId", "projectKey", "revision", "document", "createdAt", "updatedAt") VALUES ($1::text, $2::text, 1, $3::jsonb, now(), now()) ON CONFLICT ("userId", "projectKey") DO UPDATE SET "revision" = public."creator_role_workspace_preference"."revision" + 1, "document" = EXCLUDED."document", "updatedAt" = now() WHERE public."creator_role_workspace_preference"."revision" = $4::int4 RETURNING "revision"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const GET_SCOPED_POLICY_CLIENT_SQL: &str = r#"SELECT p."workId"::text, p."policyVersion"::int4, p."targets", p."grants", p."ownership", p."rolePipeline", p."updatedBy"::text, to_char((p."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work_scoped_write_policy" AS p INNER JOIN public."creator_work" AS w ON w."id" = p."workId" WHERE p."workId" = $1::text AND w."deletedAt" IS NULL AND (w."userId" = $2::text OR EXISTS (SELECT 1 FROM public."creator_work_collaborator" AS c WHERE c."workId" = w."id" AND c."userId" = $2::text AND c."status" = 'active')) LIMIT 1"#;
const UPSERT_SCOPED_POLICY_SQL: &str = r#"INSERT INTO public."creator_work_scoped_write_policy" ("workId", "policyVersion", "targets", "grants", "ownership", "rolePipeline", "updatedBy", "updatedAt") VALUES ($1::text, 1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::text, now()) ON CONFLICT ("workId") DO UPDATE SET "policyVersion" = public."creator_work_scoped_write_policy"."policyVersion" + 1, "targets" = EXCLUDED."targets", "grants" = EXCLUDED."grants", "ownership" = EXCLUDED."ownership", "rolePipeline" = EXCLUDED."rolePipeline", "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now() WHERE public."creator_work_scoped_write_policy"."policyVersion" = $7::int4 RETURNING "policyVersion"::int4, to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const FIND_SCOPED_RECEIPT_SQL: &str = r#"SELECT "requestHash"::text, "response" FROM public."creator_work_scoped_write_receipt" WHERE "workId" = $1::text AND "kind" = $2::text AND "mutationId" = $3::text LIMIT 1"#;
const INSERT_SCOPED_RECEIPT_SQL: &str = r#"INSERT INTO public."creator_work_scoped_write_receipt" ("workId", "kind", "mutationId", "actorUserId", "requestHash", "policyVersion", "targetIds", "response", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::int4, $7::jsonb, $8::jsonb, now()) RETURNING to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone)]
pub struct ScopedWritePolicyInput {
    pub work_id: String,
    pub expected_policy_version: i32,
    pub targets: Value,
    pub grants: Value,
    pub ownership: Value,
    pub role_pipeline: Option<Value>,
}

#[derive(Debug, Clone)]
pub struct ScopedWriteReceiptInput {
    pub work_id: String,
    pub kind: String,
    pub mutation_id: String,
    pub request_hash: String,
    pub policy_version: i32,
    pub target_ids: Value,
    pub response: Option<Value>,
}

pub fn is_valid_project_key(raw: &str) -> bool {
    let len = raw.chars().count();
    if !(1..=170).contains(&len) { return false; }
    if matches!(raw, "global" | "draft") { return true; }
    let Some(rest) = raw.strip_prefix("work:").or_else(|| raw.strip_prefix("remix:")).or_else(|| raw.strip_prefix("project:")) else {
        return false;
    };
    !rest.is_empty() && !rest.chars().any(|c| c.is_control() || c == '\\')
}

pub fn validate_production_document(doc: &Value) -> Result<(), PgRwError> {
    let Some(obj) = doc.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    let ok = obj.get("schemaVersion").and_then(Value::as_i64) == Some(3)
        && ["tasks", "reviews", "hierarchy", "roleAssignments", "handoffs"].iter().all(|k| obj.get(*k).is_some_and(Value::is_array));
    if ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
}

pub fn validate_personal_kit_document(doc: &Value) -> Result<(), PgRwError> {
    let Some(obj) = doc.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    let ok = obj.get("schemaVersion").and_then(Value::as_i64) == Some(1)
        && obj.get("quickAccess").is_some_and(Value::is_object)
        && obj.get("gestureMap").is_some_and(Value::is_object)
        && obj.get("favoriteRefs").is_some_and(Value::is_array);
    if ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
}

pub fn validate_role_workspace_document(doc: &Value) -> Result<(), PgRwError> {
    let Some(obj) = doc.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    let ok = obj.get("version").and_then(Value::as_i64) == Some(1)
        && obj.get("notificationOverrides").is_some_and(Value::is_object)
        && obj.get("usageGoals").is_some_and(Value::is_array)
        && obj.get("capacity").is_some_and(Value::is_object)
        && obj.get("visibility").is_some_and(Value::is_object)
        && obj.get("onboardingComplete").is_some_and(Value::is_boolean)
        && obj.get("checklistStates").is_some_and(Value::is_object);
    if ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
}

pub fn validate_role_pipeline(pipeline: Option<&Value>) -> Result<(), PgRwError> {
    let Some(val) = pipeline else { return Ok(()); };
    let Some(obj) = val.as_object() else { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); };
    let ok = obj.get("version").and_then(Value::as_i64) == Some(1)
        && obj.get("enabled").is_some_and(Value::is_boolean)
        && obj.get("productionProjectId").and_then(Value::as_str).is_some_and(|s| (1..=160).contains(&s.len()))
        && obj.get("activeStageId").and_then(Value::as_str).is_some_and(|s| ROLE_PIPELINE_STAGES.contains(&s))
        && obj.get("roleBindings").and_then(Value::as_array).is_some_and(|a| (1..=1_000).contains(&a.len()))
        && obj.get("groupMappings").and_then(Value::as_array).is_some_and(|a| (1..=18).contains(&a.len()))
        && obj.get("stageTasks").and_then(Value::as_array).is_some_and(|a| a.len() == 8)
        && obj.get("frozenStageIds").and_then(Value::as_array).is_some_and(|a| a.len() <= 8)
        && matches!(obj.get("approvedAt"), Some(Value::Null | Value::String(_)))
        && obj.get("history").and_then(Value::as_array).is_some_and(|a| a.len() <= 1_000);
    if ok { Ok(()) } else { Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())) }
}

fn decode_workspace_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
        "revision": r.try_get::<_, i32>(1).map_err(decode_err)?,
        "document": r.try_get::<_, Value>(2).map_err(decode_err)?,
        "updatedBy": r.try_get::<_, Option<String>>(3).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(4).map_err(decode_err)?,
        "updatedAt": r.try_get::<_, String>(5).map_err(decode_err)?,
    }))
}

pub fn get_production_workspace(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(GET_PRODUCTION_WORKSPACE_CLIENT_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)?;
            row.as_ref().map(decode_workspace_row).transpose()
        })
    })
}

/// `"user" FOR SHARE` -> `creator_work FOR UPDATE` 순서를 유지하고 소유자/관리자/편집자 권한을 검증한다.
async fn lock_work_edit_access_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
) -> Result<(String, CollaborationAccess), PgRwError> {
    let locked_actor = require_active_user_for_share_tx(tx, actor).await?;
    let Some(access_row) = tx
        .query_opt(LOCK_WORK_ACCESS_FOR_UPDATE_SQL, &[&work_id, &locked_actor.user_id])
        .await
        .map_err(map_creator_pg_error)?
    else {
        return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
    };
    let owner_user_id: String = access_row.try_get(0).map_err(decode_err)?;
    let is_deleted: bool = access_row.try_get(1).map_err(decode_err)?;
    let membership_role: Option<String> = access_row.try_get(2).map_err(decode_err)?;
    let membership_status: Option<String> = access_row.try_get(3).map_err(decode_err)?;
    if is_deleted {
        return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string()));
    }
    let access = resolve_collaboration_access(
        &locked_actor.user_id,
        &owner_user_id,
        membership_role.as_deref(),
        membership_status.as_deref(),
    );
    if !access.edit {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok((owner_user_id, access))
}

pub(crate) fn empty_default_workspace_doc(work_id: &str) -> Value {
    json!({
        "schemaVersion": 3,
        "revision": 0,
        "scopeKey": format!("work:{work_id}"),
        "title": "",
        "tasks": [],
        "reviews": [],
        "hierarchy": [],
        "roleAssignments": [],
        "handoffs": [],
        "versions": [],
        "slides": [],
        "members": [],
        "inviteToken": Value::Null,
    })
}

pub fn save_production_workspace(pool: &PgRwPool, actor_id: &str, work_id: &str, expected_revision: i32, mut document: Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if expected_revision < 0 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    validate_production_document(&document)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (owner_user_id, access) = lock_work_edit_access_tx(tx, &actor, &wid).await?;
            let stored = tx.query_opt(LOCK_PRODUCTION_WORKSPACE_SQL, &[&wid]).await.map_err(map_creator_pg_error)?;
            let (current_rev, current_doc) = match stored {
                Some(ref r) => (r.try_get::<_, i32>(0).map_err(decode_err)?, r.try_get::<_, Value>(1).map_err(decode_err)?),
                None => (0, empty_default_workspace_doc(&wid)),
            };
            if current_rev != expected_revision {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            }
            check_review_ref_work_ids(&wid, &document)?;
            let next_revision = current_rev.checked_add(1).ok_or_else(|| conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG))?;
            let now: String = if stored.is_some() {
                tx.query_opt(MONOTONIC_WS_CLOCK_SQL, &[&wid, &current_rev]).await.map_err(map_creator_pg_error)?
                    .ok_or_else(|| conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG))?
                    .try_get(0).map_err(decode_err)?
            } else {
                tx.query_one(NOW_UTC_US_SQL, &[]).await.map_err(map_creator_pg_error)?.try_get(0).map_err(decode_err)?
            };
            if let Some(doc_obj) = document.as_object_mut() {
                doc_obj.insert("revision".to_string(), json!(next_revision));
                doc_obj.insert("scopeKey".to_string(), json!(format!("work:{wid}")));
                doc_obj.insert("updatedAt".to_string(), json!(now));
                doc_obj.insert("inviteToken".to_string(), Value::Null);
            }
            if !access.manage_members {
                if let Some(msg) = protected_production_operation(&current_doc, &document) {
                    return Err(PgRwError::Forbidden(msg.to_string()));
                }
            }
            validate_studio_production_review_changes_tx(tx, &wid, &owner_user_id, &current_doc, &document).await?;
            record_completion_invalidations_tx(tx, &actor, &wid, &current_doc, &document, next_revision, &now).await?;
            record_handoff_invalidations_tx(tx, &actor, &wid, &current_doc, &document, next_revision, &now).await?;
            let row = if stored.is_none() {
                tx.query_one(INSERT_PRODUCTION_WORKSPACE_SQL, &[&wid, &document, &actor, &now]).await.map_err(map_creator_pg_error)?
            } else {
                tx.query_opt(UPDATE_PRODUCTION_WORKSPACE_SQL, &[&wid, &expected_revision, &document, &actor, &now]).await.map_err(map_creator_pg_error)?
                    .ok_or_else(|| conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG))?
            };
            Ok(json!({
                "workId": wid,
                "revision": row.try_get::<_, i32>(0).map_err(decode_err)?,
                "updatedAt": row.try_get::<_, String>(1).map_err(decode_err)?,
                "capabilities": {
                    "view": access.view,
                    "edit": access.edit,
                    "manageLinks": access.manage_members,
                    "manageRoles": access.manage_members,
                    "approve": access.manage_members,
                    "publish": access.manage_members,
                },
            }))
        })
    })
}

pub fn append_handoff_envelope(pool: &PgRwPool, actor_id: &str, work_id: &str, expected_revision: i32, handoff_envelope: Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    require_json_object(&handoff_envelope, INVALID_INPUT_MSG)?;
    if expected_revision < 1 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (_owner_user_id, _access) = lock_work_edit_access_tx(tx, &actor, &wid).await?;
            let Some(ws) = tx.query_opt(LOCK_PRODUCTION_WORKSPACE_SQL, &[&wid]).await.map_err(map_creator_pg_error)? else {
                return Err(PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.to_string()));
            };
            if ws.try_get::<_, i32>(0).map_err(decode_err)? != expected_revision {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            }
            let mut doc: Value = ws.try_get(1).map_err(decode_err)?;
            let Some(handoffs) = doc.get_mut("handoffs").and_then(Value::as_array_mut) else {
                return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
            };
            handoffs.push(handoff_envelope);
            let now: String = tx.query_opt(MONOTONIC_WS_CLOCK_SQL, &[&wid, &expected_revision]).await.map_err(map_creator_pg_error)?
                .ok_or_else(|| conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG))?
                .try_get(0).map_err(decode_err)?;
            let row = tx.query_one(UPDATE_PRODUCTION_WORKSPACE_SQL, &[&wid, &expected_revision, &doc, &actor, &now]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "workId": wid, "revision": row.try_get::<_, i32>(0).map_err(decode_err)?, "updatedAt": row.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

pub fn get_personal_kit(pool: &PgRwPool, actor_id: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_PERSONAL_KIT_CLIENT_SQL, &[&actor]).await.map_err(map_creator_pg_error)? else { return Ok(None); };
            Ok(Some(json!({
                "userId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "revision": r.try_get::<_, i32>(1).map_err(decode_err)?,
                "document": r.try_get::<_, Value>(2).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(3).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(4).map_err(decode_err)?,
            })))
        })
    })
}

pub fn save_personal_kit(pool: &PgRwPool, actor_id: &str, expected_revision: i32, document: Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if expected_revision < 0 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    validate_personal_kit_document(&document)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(r) = tx.query_opt(UPSERT_PERSONAL_KIT_SQL, &[&actor, &document, &expected_revision]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            };
            Ok(json!({ "userId": actor, "revision": r.try_get::<_, i32>(0).map_err(decode_err)?, "updatedAt": r.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

pub fn get_role_workspace_preference(pool: &PgRwPool, actor_id: &str, project_key: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if !is_valid_project_key(project_key) { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    let pk = project_key.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_ROLE_PREF_CLIENT_SQL, &[&actor, &pk]).await.map_err(map_creator_pg_error)? else { return Ok(None); };
            Ok(Some(json!({
                "userId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "projectKey": r.try_get::<_, String>(1).map_err(decode_err)?,
                "revision": r.try_get::<_, i32>(2).map_err(decode_err)?,
                "document": r.try_get::<_, Value>(3).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(4).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(5).map_err(decode_err)?,
            })))
        })
    })
}

pub fn save_role_workspace_preference(pool: &PgRwPool, actor_id: &str, project_key: &str, expected_revision: i32, document: Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    if !is_valid_project_key(project_key) || expected_revision < 0 { return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())); }
    validate_role_workspace_document(&document)?;
    let pk = project_key.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let _ = require_active_user_for_share_tx(tx, &actor).await?;
            let Some(r) = tx.query_opt(UPSERT_ROLE_PREF_SQL, &[&actor, &pk, &document, &expected_revision]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            };
            Ok(json!({ "projectKey": pk, "revision": r.try_get::<_, i32>(0).map_err(decode_err)?, "updatedAt": r.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

pub fn get_scoped_write_policy(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Option<Value>, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(r) = client.query_opt(GET_SCOPED_POLICY_CLIENT_SQL, &[&wid, &actor]).await.map_err(map_creator_pg_error)? else { return Ok(None); };
            Ok(Some(json!({
                "workId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "policyVersion": r.try_get::<_, i32>(1).map_err(decode_err)?,
                "targets": r.try_get::<_, Value>(2).map_err(decode_err)?,
                "grants": r.try_get::<_, Value>(3).map_err(decode_err)?,
                "ownership": r.try_get::<_, Value>(4).map_err(decode_err)?,
                "rolePipeline": r.try_get::<_, Option<Value>>(5).map_err(decode_err)?,
                "updatedBy": r.try_get::<_, String>(6).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(7).map_err(decode_err)?,
            })))
        })
    })
}

pub fn save_scoped_write_policy(pool: &PgRwPool, actor_id: &str, input: ScopedWritePolicyInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    if input.expected_policy_version < 0
        || input.targets.as_array().is_none_or(|a| a.len() > MAX_SCOPED_ARRAY_LEN)
        || input.grants.as_array().is_none_or(|a| a.len() > MAX_SCOPED_ARRAY_LEN)
        || !input.ownership.is_object()
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    validate_role_pipeline(input.role_pipeline.as_ref())?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            let Some(r) = tx.query_opt(UPSERT_SCOPED_POLICY_SQL, &[
                &wid, &input.targets, &input.grants, &input.ownership, &input.role_pipeline, &actor, &input.expected_policy_version,
            ]).await.map_err(map_creator_pg_error)? else {
                return Err(conflict_with_code(ERR_CODE_REVISION_CONFLICT, REVISION_CONFLICT_MSG));
            };
            Ok(json!({ "workId": wid, "policyVersion": r.try_get::<_, i32>(0).map_err(decode_err)?, "updatedAt": r.try_get::<_, String>(1).map_err(decode_err)? }))
        })
    })
}

pub fn record_scoped_write_receipt(pool: &PgRwPool, actor_id: &str, input: ScopedWriteReceiptInput) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let wid = normalize_id(&input.work_id, MAX_ID_UTF16_LEN, WORK_NOT_FOUND_MSG)?;
    let mut_id = normalize_id(&input.mutation_id, MAX_SCOPED_MUTATION_ID_UTF16_LEN, INVALID_INPUT_MSG)?;
    if !SCOPED_WRITE_KINDS.contains(&input.kind.as_str())
        || !is_sha256_hex(&input.request_hash)
        || input.policy_version < 1
        || input.target_ids.as_array().is_none_or(|a| a.len() > MAX_SCOPED_ARRAY_LEN)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (locked_actor, work) = lock_user_then_work_tx(tx, &actor, &wid).await?;
            if work.is_deleted { return Err(PgRwError::NotFound(WORK_NOT_FOUND_MSG.to_string())); }
            if work.owner_user_id != locked_actor.user_id { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string())); }
            if let Some(existing) = tx.query_opt(FIND_SCOPED_RECEIPT_SQL, &[&wid, &input.kind, &mut_id]).await.map_err(map_creator_pg_error)? {
                let prev_hash: String = existing.try_get(0).map_err(decode_err)?;
                if prev_hash != input.request_hash {
                    return Err(conflict_with_code(ERR_CODE_IDEMPOTENCY_CONFLICT, IDEMPOTENCY_CONFLICT_MSG));
                }
                return Ok(json!({ "replayed": true, "response": existing.try_get::<_, Option<Value>>(1).map_err(decode_err)? }));
            }
            let r = tx.query_one(INSERT_SCOPED_RECEIPT_SQL, &[
                &wid, &input.kind, &mut_id, &actor, &input.request_hash, &input.policy_version, &input.target_ids, &input.response,
            ]).await.map_err(map_creator_pg_error)?;
            Ok(json!({ "replayed": false, "createdAt": r.try_get::<_, String>(0).map_err(decode_err)? }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::{
        assert_lock_free_read_sql, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
        assert_tz_utc_to_char,
    };

    const ALL_SQL: [(&str, usize); 12] = [
        (GET_PRODUCTION_WORKSPACE_CLIENT_SQL, 2), (LOCK_PRODUCTION_WORKSPACE_SQL, 1),
        (INSERT_PRODUCTION_WORKSPACE_SQL, 4), (UPDATE_PRODUCTION_WORKSPACE_SQL, 5),
        (GET_PERSONAL_KIT_CLIENT_SQL, 1), (UPSERT_PERSONAL_KIT_SQL, 3),
        (GET_ROLE_PREF_CLIENT_SQL, 2), (UPSERT_ROLE_PREF_SQL, 4),
        (GET_SCOPED_POLICY_CLIENT_SQL, 2), (UPSERT_SCOPED_POLICY_SQL, 7),
        (FIND_SCOPED_RECEIPT_SQL, 3), (INSERT_SCOPED_RECEIPT_SQL, 8),
    ];

    #[test]
    fn enforces_zero_ddl_and_validates_pipeline_and_project_keys() {
        for (sql, count) in ALL_SQL {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, count);
        }
        for sql in [GET_PRODUCTION_WORKSPACE_CLIENT_SQL, GET_PERSONAL_KIT_CLIENT_SQL, GET_ROLE_PREF_CLIENT_SQL, GET_SCOPED_POLICY_CLIENT_SQL] {
            assert_lock_free_read_sql(sql);
        }
        assert_tz_utc_to_char(GET_SCOPED_POLICY_CLIENT_SQL, r#"p."updatedAt""#);
        assert!(is_valid_project_key("global"));
        assert!(is_valid_project_key("work:abc-123"));
        assert!(!is_valid_project_key("bad:abc"));
        assert!(!is_valid_project_key("work:a\\b"));
        let pipeline = json!({
            "version": 1, "enabled": true, "productionProjectId": "proj-1",
            "activeStageId": "line-art-ink", "roleBindings": [{"r": 1}],
            "groupMappings": [{"g": 1}], "stageTasks": [1,2,3,4,5,6,7,8],
            "frozenStageIds": ["story-script"], "approvedAt": Value::Null, "history": []
        });
        assert!(validate_role_pipeline(Some(&pipeline)).is_ok());
        assert!(validate_role_pipeline(None).is_ok());
        let mut bad = pipeline;
        bad["activeStageId"] = json!("invalid-stage");
        assert!(validate_role_pipeline(Some(&bad)).is_err());
    }
}
