#![forbid(unsafe_code)]
//! `studio-project-graph` 검수 캡처(`status`, `prepare`, `pages/:ordinal`, `complete`, `cancel`) 전용
//! 제한 편집(`writeContext`) PG17 권한 평가기 및 부트스트랩 저장소.
//!
//! - NestJS 정본(`studio-scoped-write-store.ts`, `studio-scoped-write-purpose.ts`,
//!   `studio-review-capture-purpose.ts`)과 동일한 잠금 순서 및 현재성 검증을 따른다:
//!   `pg_advisory_xact_lock` -> `creator_work FOR UPDATE` + owner `"user" FOR SHARE`
//!   -> `creator_work_collaborator FOR SHARE` -> `creator_draft_collaboration_room FOR SHARE`
//!   -> actor `"user" FOR SHARE`(비편집자) -> `production_project FOR SHARE`(ID 정렬)
//!   -> `creator_work_scoped_write_policy FOR UPDATE`.
//! - `writeContext` 자체의 `source`/`grant` 선언은 신뢰하지 않고 항상 잠긴 현재 DB 행으로 재판정한다.
//! - 정책 버전 불일치는 `409 studio_scoped_policy_changed`(`policyVersion` 포함), 나머지 거부는 `403`이다.

#[path = "capture_scoped_write_parse.rs"]
mod parse;

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

pub use self::parse::{
    parse_production_aggregate, parse_scope_ref, parse_stored_policy, parse_write_context,
    scope_contains, AuthorizedCaptureSource, DraftRoomState, ProductionAggregate,
    ProductionAssignment, ProductionParty, ProductionTask, RolePipelineState, ScopeRef,
    ScopedGrant, ScopedTarget, ScopedWriteContext, StoredScopedPolicy,
};
use self::parse::{groups_for_role, project_scope, stage_for_group, TERMINAL_TASK_STATUSES};
#[cfg(test)]
use self::parse::valid_scoped_entity_key;
use super::capture_attestation::canonical_sha256_pg;
use super::{
    conflict, decode_err, map_graph_pg_error, require_id, require_sha256_hex, require_user_401,
    resolve_collaboration_access, FORBIDDEN_MSG, MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::studio_live::ADVISORY_LOCK_CRDT_SQL;
use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;
use crate::pg_rw::{PgRwError, PgRwPool};

const DENIED_CONTEXT_MSG: &str = "새 요소의 담당 위치와 현재 편집 정책을 다시 확인하세요.";
const DENIED_POLICY_MSG: &str = "편집 배정이나 정책이 변경됐어요. 초안을 보존하고 현재 권한을 다시 확인하세요.";
const BOOTSTRAP_SHAPE_MSG: &str = "검수 캡처 목적의 원고만 만들 수 있어요.";
const BOOTSTRAP_STALE_MSG: &str = "저장 원고가 변경됐어요. 최신 원고를 다시 캡처하세요.";

pub(super) const LOCK_SCOPED_WORK_SQL: &str = r#"SELECT w."userId"::text, w.revision::integer, w.doc, w.status::text, w.hidden, o.status::text, (floor(EXTRACT(EPOCH FROM clock_timestamp()) * 1000.0))::bigint FROM creator_work w JOIN "user" o ON o.id = w."userId" WHERE w.id = $1::text AND w."deletedAt" IS NULL LIMIT 1 FOR UPDATE OF w FOR SHARE OF o"#;
pub(super) const LOCK_COLLAB_MEMBERSHIP_SHARE_SQL: &str = r#"SELECT "userId"::text, role::text, status::text FROM creator_work_collaborator WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 2 FOR SHARE"#;
pub(super) const LOCK_DRAFT_ROOM_SHARE_SQL: &str = r#"SELECT status::text, "ownerUserId"::text, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_draft_collaboration_room WHERE "workId" = $1::text LIMIT 2 FOR SHARE"#;
pub(super) const LOCK_ACTOR_STATUS_SHARE_SQL: &str = r#"SELECT status::text FROM "user" WHERE id = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 2 FOR SHARE"#;
pub(super) const SELECT_POLICY_TABLE_AVAILABLE_SQL: &str = r#"SELECT (to_regclass('creator_work_scoped_write_policy') IS NOT NULL)::boolean"#;
pub(super) const SELECT_SCOPED_POLICY_RO_SQL: &str = r#"SELECT "policyVersion"::integer, targets, grants, ownership, "rolePipeline" FROM creator_work_scoped_write_policy WHERE "workId" = $1::text LIMIT 2"#;
pub(super) const LOCK_SCOPED_POLICY_UPDATE_SQL: &str = r#"SELECT "policyVersion"::integer, targets, grants, ownership, "rolePipeline" FROM creator_work_scoped_write_policy WHERE "workId" = $1::text LIMIT 2 FOR UPDATE"#;
pub(super) const LOCK_PRODUCTION_PROJECT_SHARE_SQL: &str = r#"SELECT id::text, "workId"::text, revision::integer, aggregate FROM public.production_project WHERE id = $1::text AND "workId" = $2::text LIMIT 2 FOR SHARE"#;
pub(super) const SELECT_CLOCK_MS_SQL: &str = r#"SELECT (floor(EXTRACT(EPOCH FROM clock_timestamp()) * 1000.0))::bigint"#;
pub(super) const SELECT_BOOTSTRAP_RECEIPT_SQL: &str = r#"SELECT "requestHash"::text, response FROM studio_mutation_receipt WHERE "artifactId" = $1::text AND "actorUserId" = $2::text AND "idempotencyKeyHash" = $3::text LIMIT 1"#;
pub(super) const SELECT_PROJECT_WORK_LOCK_SQL: &str = r#"SELECT "workId"::text FROM studio_project_graph WHERE id = $1::text LIMIT 1 FOR SHARE"#;
pub(super) const INSERT_BOOTSTRAP_PROJECT_SQL: &str = r#"INSERT INTO studio_project_graph (id, "workId", "schemaVersion", "authorityVersion", "ownerUserId") VALUES ($1::text, $2::text, 3, 'project-graph-v3', $3::text)"#;
pub(super) const INSERT_BOOTSTRAP_ARTIFACT_SQL: &str = r#"INSERT INTO studio_artifact (id, "projectId", kind, title, scope, "headRevisionId", "ownerWorkspaceId", "createdAt", "updatedAt") VALUES ($1::text, $2::text, 'review-snapshot', 'Review manuscript', $3::jsonb, $4::text, $5::text, $6::text::timestamptz, $6::text::timestamptz)"#;
pub(super) const INSERT_BOOTSTRAP_REVISION_SQL: &str = r#"INSERT INTO studio_revision (id, "artifactId", kind, "rootGraphHash", "createdBy", "deviceId", "createdAt", message) VALUES ($1::text, $2::text, 'checkpoint', $3::text, $4::text, $5::text, $6::text::timestamptz, NULL)"#;
pub(super) const INSERT_BOOTSTRAP_RECEIPT_SQL: &str = r#"INSERT INTO studio_mutation_receipt ("artifactId", "actorUserId", "idempotencyKeyHash", "requestHash", "resultRevisionId", response) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb)"#;
pub(super) const TOUCH_BOOTSTRAP_PROJECT_SQL: &str = r#"UPDATE studio_project_graph SET "updatedAt" = GREATEST("updatedAt", now()) WHERE id = $1::text"#;


pub fn grant_is_current(
    grant: &ScopedGrant,
    targets: &[ScopedTarget],
    aggregate: &ProductionAggregate,
    actor_user_id: &str,
    now_ms: i64,
) -> bool {
    if grant.revoked_at.is_some()
        || grant.actor_user_id != actor_user_id
        || grant.production_project_id != aggregate.project_id
        || grant.starts_at_ms > now_ms
        || grant.ends_at_ms.is_some_and(|e| e <= now_ms)
    {
        return false;
    }
    let roles: Vec<&ProductionAssignment> = aggregate.assignments.iter().filter(|a| a.id == grant.assignment_id).collect();
    let [role] = roles.as_slice() else { return false };
    let Some(party) = aggregate.parties.iter().find(|p| p.id == role.party_id) else { return false };
    let tasks: Vec<&ProductionTask> = aggregate.tasks.iter().filter(|t| t.id == grant.task_id).collect();
    let [task] = tasks.as_slice() else { return false };
    if role.project_id != aggregate.project_id
        || role.status != "active"
        || party.status != "active"
        || party.account_user_id.as_deref() != Some(actor_user_id)
        || role.starts_at_ms > now_ms
        || role.ends_at_ms.is_some_and(|e| e <= now_ms)
        || task.project_id != aggregate.project_id
        || TERMINAL_TASK_STATUSES.contains(&task.status.as_str())
    {
        return false;
    }
    let Some(proj_scope) = project_scope(&aggregate.project_id) else { return false };
    grant.target_ids.iter().all(|tid| {
        let matches: Vec<&ScopedTarget> = targets.iter().filter(|t| &t.id == tid).collect();
        let [target] = matches.as_slice() else { return false };
        target.revoked_at.is_none()
            && target.production_project_id == aggregate.project_id
            && scope_contains(&proj_scope, &target.scope)
            && scope_contains(&task.scope, &target.scope)
            && scope_contains(&role.scope, &target.scope)
    })
}

fn pipeline_controlled_ids(pipeline: Option<&RolePipelineState>) -> BTreeSet<String> {
    let Some(p) = pipeline.filter(|p| p.enabled) else { return BTreeSet::new() };
    p.group_mappings.iter().flat_map(|(_, tids)| tids.iter().cloned()).collect()
}

fn pipeline_frozen_ids(pipeline: &RolePipelineState, aggregate: &ProductionAggregate) -> BTreeSet<String> {
    let mut frozen = BTreeSet::new();
    let final_tid = pipeline.stage_tasks.get("pd-editorial-review");
    let final_done = final_tid.is_some_and(|tid| {
        aggregate.tasks.iter().any(|t| &t.id == tid && matches!(t.status.as_str(), "approved" | "done"))
    });
    for (gid, tids) in &pipeline.group_mappings {
        let stage = stage_for_group(gid);
        let stage_task = stage.and_then(|s| pipeline.stage_tasks.get(s));
        let task_terminal = stage_task
            .and_then(|tid| aggregate.tasks.iter().find(|t| &t.id == tid))
            .is_none_or(|t| TERMINAL_TASK_STATUSES.contains(&t.status.as_str()));
        if pipeline.approved_at.is_some()
            || stage.is_some_and(|s| pipeline.frozen_stage_ids.contains(s))
            || task_terminal
            || final_done
        {
            frozen.extend(tids.iter().cloned());
        }
    }
    frozen
}

pub fn permitted_grant_target_ids(
    policy: &StoredScopedPolicy,
    grant: &ScopedGrant,
    aggregate: &ProductionAggregate,
) -> Vec<String> {
    let Some(pipeline) = policy.role_pipeline.as_ref().filter(|p| p.enabled) else {
        return grant.target_ids.clone();
    };
    let controlled = pipeline_controlled_ids(Some(pipeline));
    let frozen = pipeline_frozen_ids(pipeline, aggregate);
    let active_task_id = pipeline.stage_tasks.get(&pipeline.active_stage_id);
    let mut role_groups = BTreeSet::new();
    if pipeline.approved_at.is_none()
        && !pipeline.frozen_stage_ids.contains(&pipeline.active_stage_id)
        && active_task_id.is_some_and(|tid| tid == &grant.task_id)
    {
        for (rid, aid) in &pipeline.role_bindings {
            if aid == &grant.assignment_id {
                if let Some(gs) = groups_for_role(rid) {
                    role_groups.extend(gs.iter().copied());
                }
            }
        }
    }
    let mut permitted = BTreeSet::new();
    for (gid, tids) in &pipeline.group_mappings {
        if role_groups.contains(gid.as_str()) && stage_for_group(gid) == Some(pipeline.active_stage_id.as_str()) {
            for tid in tids {
                if grant.target_ids.contains(tid) {
                    permitted.insert(tid.as_str());
                }
            }
        }
    }
    let current_assigned = active_task_id
        .and_then(|tid| aggregate.tasks.iter().find(|t| &t.id == tid))
        .is_some_and(|t| t.assignment_ids.contains(&grant.assignment_id));
    grant
        .target_ids
        .iter()
        .filter(|tid| !controlled.contains(*tid) || (current_assigned && permitted.contains(tid.as_str()) && !frozen.contains(*tid)))
        .cloned()
        .collect()
}

/// 순수 제한 편집(`purpose: "capture"`) 정책 판정기. DB 없이 단위 테스트 가능.
pub fn evaluate_capture_purpose(
    actor_user_id: &str,
    full_edit: bool,
    write_context_raw: Option<&Value>,
    policy: &StoredScopedPolicy,
    projects: &BTreeMap<String, ProductionAggregate>,
    now_ms: i64,
    authorization_expires_at_ms: Option<i64>,
) -> Result<(), PgRwError> {
    let parsed = write_context_raw.and_then(parse_write_context);
    if !full_edit && parsed.is_none() {
        return Err(PgRwError::Forbidden(DENIED_CONTEXT_MSG.to_string()));
    }
    let pipeline_enabled = policy.role_pipeline.as_ref().is_some_and(|p| p.enabled);
    if full_edit && !pipeline_enabled {
        return Ok(());
    }
    let controlled = pipeline_controlled_ids(policy.role_pipeline.as_ref());
    if full_edit && pipeline_enabled {
        let count = policy.targets.iter().filter(|t| controlled.contains(&t.id)).count();
        if controlled.is_empty() || count != controlled.len() {
            return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
        }
    }
    let Some(ctx) = parsed else {
        if !full_edit || write_context_raw.is_some() {
            return Err(PgRwError::Forbidden(DENIED_CONTEXT_MSG.to_string()));
        }
        return Ok(());
    };
    if policy.policy_version != ctx.policy_version {
        return Err(PgRwError::Conflict {
            code: Some("studio_scoped_policy_changed".to_string()),
            message: DENIED_POLICY_MSG.to_string(),
            details: Some(json!({ "policyVersion": policy.policy_version })),
        });
    }
    if authorization_expires_at_ms.is_some_and(|exp| exp <= now_ms) {
        return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
    }
    let mut selected = Vec::with_capacity(ctx.grant_ids.len());
    for gid in &ctx.grant_ids {
        let matches: Vec<&ScopedGrant> = policy.grants.iter().filter(|g| &g.id == gid).collect();
        let [grant] = matches.as_slice() else {
            return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
        };
        let Some(agg) = projects.get(&grant.production_project_id) else {
            return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
        };
        if !grant_is_current(grant, &policy.targets, agg, actor_user_id, now_ms) {
            return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
        }
        selected.push((*grant, agg));
    }
    let mut allowed = BTreeSet::new();
    for (grant, agg) in selected {
        allowed.extend(permitted_grant_target_ids(policy, grant, agg));
    }
    let has_target = policy
        .targets
        .iter()
        .any(|t| allowed.contains(&t.id) && (!(full_edit && pipeline_enabled) || controlled.contains(&t.id)));
    if ctx.has_creations || ctx.has_restorations || !has_target {
        return Err(PgRwError::Forbidden(DENIED_CONTEXT_MSG.to_string()));
    }
    Ok(())
}

pub fn validate_draft_room(
    owner_user_id: &str,
    work_status: &str,
    work_hidden: bool,
    rooms: &[DraftRoomState],
    now_ms: i64,
) -> Result<Option<i64>, PgRwError> {
    if rooms.len() > 1 {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let Some(room) = rooms.first() else { return Ok(None) };
    if room.owner_user_id != owner_user_id {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    if room.status == "promoted" {
        return Ok(None);
    }
    let Some(exp) = room.expires_at_ms else {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    };
    if room.status != "active" || work_status != "draft" || !work_hidden || exp <= now_ms {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    Ok(Some(exp))
}

pub struct BootstrapShape<'a> {
    pub work_id: &'a str,
    pub source_digest: &'a str,
    pub project_id: &'a str,
    pub check_project_id: bool,
    pub workspace_id: &'a str,
    pub artifact_id: &'a str,
    pub initial_rev_id: &'a str,
    pub root_graph_hash: &'a str,
}

pub fn assert_capture_bootstrap_shape(s: BootstrapShape<'_>) -> Result<(), PgRwError> {
    let d = canonical_sha256_pg(&json!(s.work_id));
    if (s.check_project_id && s.project_id != format!("review-project-{d}"))
        || s.workspace_id != format!("review-workspace-{d}")
        || s.artifact_id != format!("review-manuscript-{d}")
        || s.initial_rev_id != format!("review-initial-{d}")
        || s.root_graph_hash != s.source_digest
    {
        return Err(PgRwError::Forbidden(BOOTSTRAP_SHAPE_MSG.to_string()));
    }
    Ok(())
}

pub(super) async fn load_and_authorize_capture_source_tx(
    tx: &Transaction<'_>,
    actor: &str,
    work_id: &str,
    write_context_raw: Option<&Value>,
) -> Result<AuthorizedCaptureSource, PgRwError> {
    tx.execute(ADVISORY_LOCK_CRDT_SQL, &[&work_id]).await.map_err(map_graph_pg_error)?;
    let w_row = tx
        .query_opt(LOCK_SCOPED_WORK_SQL, &[&work_id])
        .await
        .map_err(map_graph_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
    let owner: String = w_row.try_get(0).map_err(decode_err)?;
    let rev: i32 = w_row.try_get(1).map_err(decode_err)?;
    let doc: Value = w_row.try_get(2).map_err(decode_err)?;
    let work_status: String = w_row.try_get(3).map_err(decode_err)?;
    let work_hidden: bool = w_row.try_get(4).map_err(decode_err)?;
    let owner_status: String = w_row.try_get(5).map_err(decode_err)?;
    let now_ms: i64 = w_row.try_get(6).map_err(decode_err)?;
    if rev < 1 {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let (mem_role, mem_status) = if actor == owner {
        (None, None)
    } else {
        let rows = tx
            .query(LOCK_COLLAB_MEMBERSHIP_SHARE_SQL, &[&work_id, &actor])
            .await
            .map_err(map_graph_pg_error)?;
        if rows.len() > 1 {
            return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
        }
        match rows.first() {
            Some(r) => (
                Some(r.try_get::<_, String>(1).map_err(decode_err)?),
                Some(r.try_get::<_, String>(2).map_err(decode_err)?),
            ),
            None => (None, None),
        }
    };
    let access = resolve_collaboration_access(actor, &owner, mem_role.as_deref(), mem_status.as_deref());
    if !access.view || (actor != owner && owner_status != "active") {
        return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
    }
    let room_rows = tx.query(LOCK_DRAFT_ROOM_SHARE_SQL, &[&work_id]).await.map_err(map_graph_pg_error)?;
    let mut rooms = Vec::with_capacity(room_rows.len());
    for r in room_rows {
        let exp_s: String = r.try_get(2).map_err(decode_err)?;
        rooms.push(DraftRoomState {
            status: r.try_get(0).map_err(decode_err)?,
            owner_user_id: r.try_get(1).map_err(decode_err)?,
            expires_at_ms: parse_iso8601_offset_ms(&exp_s),
        });
    }
    let auth_exp_ms = validate_draft_room(&owner, &work_status, work_hidden, &rooms, now_ms)?;
    if !access.edit {
        let a_rows = tx.query(LOCK_ACTOR_STATUS_SHARE_SQL, &[&actor]).await.map_err(map_graph_pg_error)?;
        if a_rows.len() != 1 || a_rows[0].try_get::<_, String>(0).map_err(decode_err)? != "active" {
            return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
        }
    }
    let parsed_ctx = write_context_raw.and_then(parse_write_context);
    if !access.edit && parsed_ctx.is_none() {
        return Err(PgRwError::Forbidden(DENIED_CONTEXT_MSG.to_string()));
    }
    let hint_opt = if access.edit {
        let avail: bool = tx
            .query_one(SELECT_POLICY_TABLE_AVAILABLE_SQL, &[])
            .await
            .map_err(map_graph_pg_error)?
            .try_get(0)
            .map_err(decode_err)?;
        if !avail {
            return Ok(AuthorizedCaptureSource { owner_user_id: owner, revision: rev, doc, access });
        }
        let h = load_policy_tx(tx, work_id, false).await?;
        if !h.role_pipeline.as_ref().is_some_and(|p| p.enabled) {
            return Ok(AuthorizedCaptureSource { owner_user_id: owner, revision: rev, doc, access });
        }
        Some(h)
    } else {
        None
    };
    let hint = match hint_opt {
        Some(h) => h,
        None => load_policy_tx(tx, work_id, false).await?,
    };
    if parsed_ctx.is_none() && (!access.edit || write_context_raw.is_some()) {
        return Err(PgRwError::Forbidden(DENIED_CONTEXT_MSG.to_string()));
    }
    let mut project_ids = BTreeSet::new();
    if let Some(ref ctx) = parsed_ctx {
        for gid in &ctx.grant_ids {
            for g in hint.grants.iter().filter(|g| &g.id == gid) {
                project_ids.insert(g.production_project_id.clone());
            }
        }
    }
    if let Some(rp) = hint.role_pipeline.as_ref().filter(|p| p.enabled) {
        project_ids.insert(rp.production_project_id.clone());
    }
    let mut projects = BTreeMap::new();
    for pid in project_ids {
        let rows = tx
            .query(LOCK_PRODUCTION_PROJECT_SHARE_SQL, &[&pid, &work_id])
            .await
            .map_err(map_graph_pg_error)?;
        if rows.len() != 1 {
            return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
        }
        let r_pid: String = rows[0].try_get(0).map_err(decode_err)?;
        let r_wid: String = rows[0].try_get(1).map_err(decode_err)?;
        let r_rev: i32 = rows[0].try_get(2).map_err(decode_err)?;
        let r_agg: Value = rows[0].try_get(3).map_err(decode_err)?;
        let agg = parse_production_aggregate(&r_pid, &r_wid, r_rev, &r_agg)
            .ok_or_else(|| PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()))?;
        projects.insert(pid, agg);
    }
    let policy = load_policy_tx(tx, work_id, true).await?;
    let clock_ms: i64 = tx
        .query_one(SELECT_CLOCK_MS_SQL, &[])
        .await
        .map_err(map_graph_pg_error)?
        .try_get(0)
        .map_err(decode_err)?;
    evaluate_capture_purpose(actor, access.edit, write_context_raw, &policy, &projects, clock_ms, auth_exp_ms)?;
    Ok(AuthorizedCaptureSource { owner_user_id: owner, revision: rev, doc, access })
}

async fn load_policy_tx(tx: &Transaction<'_>, work_id: &str, lock: bool) -> Result<StoredScopedPolicy, PgRwError> {
    let sql = if lock { LOCK_SCOPED_POLICY_UPDATE_SQL } else { SELECT_SCOPED_POLICY_RO_SQL };
    let rows = tx.query(sql, &[&work_id]).await.map_err(map_graph_pg_error)?;
    if rows.is_empty() {
        return Ok(StoredScopedPolicy { policy_version: 0, targets: Vec::new(), grants: Vec::new(), role_pipeline: None });
    }
    if rows.len() != 1 {
        return Err(PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()));
    }
    let pv: i32 = rows[0].try_get(0).map_err(decode_err)?;
    let targets: Value = rows[0].try_get(1).map_err(decode_err)?;
    let grants: Value = rows[0].try_get(2).map_err(decode_err)?;
    let ownership: Value = rows[0].try_get(3).map_err(decode_err)?;
    let rp: Option<Value> = rows[0].try_get(4).map_err(decode_err)?;
    parse_stored_policy(pv, &targets, &grants, &ownership, rp.as_ref())
        .ok_or_else(|| PgRwError::Forbidden(DENIED_POLICY_MSG.to_string()))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn bootstrap_capture_graph_pg17(
    pool: &PgRwPool,
    actor_id: &str,
    capture: Value,
    create_project: bool,
    project_id: String,
    workspace_id: String,
    artifact_id: String,
    initial_rev_id: String,
    key_hash: String,
    req_hash: String,
) -> Result<(), PgRwError> {
    let actor = require_user_401(actor_id)?;
    let work_id = require_id(capture.get("workId").and_then(Value::as_str).unwrap_or(""), MAX_IDENTIFIER_CHARS)?;
    let digest = require_sha256_hex(capture.get("sourceContentDigest").and_then(Value::as_str).unwrap_or(""))?;
    let expected_rev = capture.get("sourceServerRevision").and_then(Value::as_u64).unwrap_or(0) as i64;
    let device_id = capture.get("deviceId").and_then(Value::as_str).unwrap_or("").to_string();
    let created_at = capture.get("createdAt").and_then(Value::as_str).unwrap_or("").to_string();
    let scope = json!({ "projectId": project_id });

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let source = load_and_authorize_capture_source_tx(tx, &actor, &work_id, capture.get("writeContext")).await?;
            if i64::from(source.revision) != expected_rev || canonical_sha256_pg(&source.doc) != digest {
                return Err(PgRwError::Conflict {
                    code: Some("preview-source-version-mismatch".to_string()),
                    message: BOOTSTRAP_STALE_MSG.to_string(),
                    details: None,
                });
            }
            assert_capture_bootstrap_shape(BootstrapShape {
                work_id: &work_id,
                source_digest: &digest,
                project_id: &project_id,
                check_project_id: create_project,
                workspace_id: &workspace_id,
                artifact_id: &artifact_id,
                initial_rev_id: &initial_rev_id,
                root_graph_hash: &digest,
            })?;
            if !create_project {
                let p_row = tx
                    .query_opt(SELECT_PROJECT_WORK_LOCK_SQL, &[&project_id])
                    .await
                    .map_err(map_graph_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.to_string()))?;
                let p_wid: String = p_row.try_get(0).map_err(decode_err)?;
                if p_wid != work_id {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
            }
            if let Some(rcpt) = tx
                .query_opt(SELECT_BOOTSTRAP_RECEIPT_SQL, &[&artifact_id, &actor, &key_hash])
                .await
                .map_err(map_graph_pg_error)?
            {
                let stored_hash: String = rcpt.try_get(0).map_err(decode_err)?;
                if stored_hash != req_hash {
                    return Err(conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 내용으로 이미 처리됐어요."));
                }
                return Ok(());
            }
            if create_project {
                tx.execute(INSERT_BOOTSTRAP_PROJECT_SQL, &[&project_id, &work_id, &source.owner_user_id])
                    .await
                    .map_err(map_graph_pg_error)?;
            }
            tx.execute(INSERT_BOOTSTRAP_ARTIFACT_SQL, &[&artifact_id, &project_id, &scope, &initial_rev_id, &workspace_id, &created_at])
                .await
                .map_err(map_graph_pg_error)?;
            tx.execute(INSERT_BOOTSTRAP_REVISION_SQL, &[&initial_rev_id, &artifact_id, &digest, &actor, &device_id, &created_at])
                .await
                .map_err(map_graph_pg_error)?;
            let resp = json!({
                "projectId": project_id,
                "artifactId": artifact_id,
                "revisionId": initial_rev_id,
                "replayed": false,
            });
            tx.execute(INSERT_BOOTSTRAP_RECEIPT_SQL, &[&artifact_id, &actor, &key_hash, &req_hash, &initial_rev_id, &resp])
                .await
                .map_err(map_graph_pg_error)?;
            if !create_project {
                tx.execute(TOUCH_BOOTSTRAP_PROJECT_SQL, &[&project_id]).await.map_err(map_graph_pg_error)?;
            }
            Ok(())
        })
    })
}

#[cfg(test)]
#[path = "capture_scoped_write_tests.rs"]
mod tests;
