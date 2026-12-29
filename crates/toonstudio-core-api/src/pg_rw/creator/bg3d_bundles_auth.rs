#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 전용 작품 잠금(`lockStudioScopedWork`) 및 제한 편집(`authorizeStudioScopedAssetPurpose`) 검증.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::creator::bg3d_bundles_scope::{
    controlled_target_ids, grant_is_current, permitted_grant_target_ids,
};
use crate::pg_rw::creator::scoped_write_effects::{
    parse_scoped_write_context_data, scoped_entity_identity, ParsedScopedTarget,
    ScopedWriteDeniedCode,
};
use crate::pg_rw::creator::{decode_err, map_creator_pg_error};
use crate::pg_rw::PgRwError;

pub const ADVISORY_LOCK_CRDT_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-crdt:v1:' || $1::text, 0))"#;
const LOCK_WORK_FOR_SHARE_SQL: &str = r#"SELECT to_jsonb(w), o."status"::text, (o."deletedAt" IS NULL AND o."mergedIntoUserId" IS NULL), to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS w INNER JOIN public."user" AS o ON o."id" = w."userId" WHERE w."id" = $1::text AND w."deletedAt" IS NULL FOR SHARE OF w FOR SHARE OF o"#;
const LOCK_WORK_FOR_UPDATE_SQL: &str = r#"SELECT to_jsonb(w), o."status"::text, (o."deletedAt" IS NULL AND o."mergedIntoUserId" IS NULL), to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS w INNER JOIN public."user" AS o ON o."id" = w."userId" WHERE w."id" = $1::text AND w."deletedAt" IS NULL FOR UPDATE OF w FOR SHARE OF o"#;
const LOCK_COLLAB_FOR_SHARE_SQL: &str = r#"SELECT "userId"::text, "role"::text, "status"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text FOR SHARE"#;
const LOCK_DRAFT_ROOM_FOR_SHARE_SQL: &str = r#"SELECT "status"::text, "ownerUserId"::text, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_draft_collaboration_room" WHERE "workId" = $1::text FOR SHARE"#;
const CLOCK_NOW_SQL: &str = r#"SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
pub(crate) const LOCK_ACTOR_STATUS_SQL: &str = r#"SELECT "status"::text FROM public."user" WHERE "id" = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR SHARE"#;
const CHECK_SCOPED_POLICY_TABLE_SQL: &str =
    r#"SELECT to_regclass('public.creator_work_scoped_write_policy') IS NOT NULL AS available"#;
const SELECT_SCOPED_POLICY_SQL: &str = r#"SELECT "policyVersion"::int4, "targets", "grants", "ownership", to_jsonb(p)->'rolePipeline' FROM public."creator_work_scoped_write_policy" AS p WHERE "workId" = $1::text"#;
const LOCK_SCOPED_POLICY_SQL: &str = r#"SELECT "policyVersion"::int4, "targets", "grants", "ownership", to_jsonb(p)->'rolePipeline' FROM public."creator_work_scoped_write_policy" AS p WHERE "workId" = $1::text FOR UPDATE"#;
const LOCK_PRODUCTION_PROJECT_SQL: &str = r#"SELECT "id"::text, "workId"::text, "revision"::int4, "aggregate" FROM public."production_project" WHERE "id" = $1::text AND "workId" = $2::text FOR SHARE"#;

const WORK_ACCESS_DENIED_MSG: &str = "이 원고에 접근할 수 없어요.";
const VIEW_DENIED_MSG: &str = "이 원고의 6패스 출력을 볼 권한이 없어요.";
const POLICY_CHANGED_CODE: &str = "studio_scoped_policy_changed";
const POLICY_CHANGED_MSG: &str =
    "편집 배정이나 정책이 변경됐어요. 초안을 보존하고 현재 권한을 다시 확인하세요.";

#[derive(Debug, Clone)]
pub struct ScopedWorkAccess {
    pub view: bool,
    pub edit: bool,
    pub authorization_expires_at_ms: Option<i64>,
    pub owner_user_id: String,
    #[allow(dead_code)]
    pub revision: i32,
    pub work_doc: Value,
    pub work_now_ms: i64,
}

#[derive(Debug, Clone)]
pub struct ScopedPolicy {
    pub version: i32,
    pub targets: Vec<Value>,
    pub grants: Vec<Value>,
    pub ownership: BTreeMap<String, String>,
    pub role_pipeline: Option<Value>,
}

#[derive(Debug, Clone)]
pub struct ScopedAuthorization {
    pub work: ScopedWorkAccess,
    pub policy: ScopedPolicy,
    pub targets: Vec<Value>,
    pub target_ids: BTreeSet<String>,
    #[allow(dead_code)]
    pub grants: Vec<Value>,
    pub context: Option<Value>,
    pub mapped_full: Option<Vec<Value>>,
    pub now_ms: i64,
}

impl ScopedAuthorization {
    pub fn requires_effect_admission(&self) -> bool {
        self.context.is_some() || self.mapped_full.is_some()
    }

    pub fn parsed_targets(&self) -> Vec<ParsedScopedTarget> {
        self.targets
            .iter()
            .filter_map(ParsedScopedTarget::from_value)
            .collect()
    }

    pub fn parsed_controlled_targets(&self) -> Option<Vec<ParsedScopedTarget>> {
        self.mapped_full.as_ref().map(|items| {
            items
                .iter()
                .filter_map(ParsedScopedTarget::from_value)
                .collect()
        })
    }
}

pub async fn acquire_work_advisory_lock_tx(
    tx: &Transaction<'_>,
    work_id: &str,
) -> Result<(), PgRwError> {
    tx.execute(ADVISORY_LOCK_CRDT_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?;
    Ok(())
}

pub async fn lock_active_actor_for_share_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    let actors = tx
        .query(LOCK_ACTOR_STATUS_SQL, &[&actor_id])
        .await
        .map_err(map_creator_pg_error)?;
    let active = actors
        .first()
        .and_then(|r| r.try_get::<_, String>(0).ok())
        .as_deref()
        == Some("active");
    if actors.len() != 1 || !active {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    Ok(())
}

pub async fn lock_scoped_work_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
    for_update: bool,
) -> Result<ScopedWorkAccess, PgRwError> {
    let sql = if for_update {
        LOCK_WORK_FOR_UPDATE_SQL
    } else {
        LOCK_WORK_FOR_SHARE_SQL
    };
    let rows = tx.query(sql, &[&work_id]).await.map_err(map_creator_pg_error)?;
    if rows.len() != 1 {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let work_json: Value = rows[0].try_get(0).map_err(decode_err)?;
    let owner_status: String = rows[0].try_get(1).map_err(decode_err)?;
    let owner_live: bool = rows[0].try_get(2).map_err(decode_err)?;
    let owner_user_id = work_json
        .get("userId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?
        .to_string();
    let revision = work_json
        .get("revision")
        .and_then(Value::as_i64)
        .and_then(|r| i32::try_from(r).ok())
        .filter(|r| *r >= 1)
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    if work_json.get("id").and_then(Value::as_str) != Some(work_id) {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let (view, edit) = if actor_id == owner_user_id {
        (true, true)
    } else {
        let members = tx
            .query(LOCK_COLLAB_FOR_SHARE_SQL, &[&work_id, &actor_id])
            .await
            .map_err(map_creator_pg_error)?;
        if members.len() > 1 {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        match members.first() {
            Some(row) => {
                let role: String = row.try_get(1).map_err(decode_err)?;
                let status: String = row.try_get(2).map_err(decode_err)?;
                if status == "active" {
                    match role.as_str() {
                        "admin" | "editor" => (true, true),
                        "commenter" | "viewer" => (true, false),
                        _ => (false, false),
                    }
                } else {
                    (false, false)
                }
            }
            None => (false, false),
        }
    };
    if !view || (actor_id != owner_user_id && (owner_status != "active" || !owner_live)) {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let rooms = tx
        .query(LOCK_DRAFT_ROOM_FOR_SHARE_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?;
    let now_str: String = tx
        .query_one(CLOCK_NOW_SQL, &[])
        .await
        .map_err(map_creator_pg_error)?
        .try_get(0)
        .map_err(decode_err)?;
    let now_ms = parse_iso8601_ms(&now_str)
        .ok_or_else(|| PgRwError::Unavailable("원고 권한 확인 시각을 읽지 못했어요.".into()))?;
    let mut authorization_expires_at_ms = None;
    if rooms.len() > 1 {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    if let Some(room) = rooms.first() {
        let status: String = room.try_get(0).map_err(decode_err)?;
        let room_owner: String = room.try_get(1).map_err(decode_err)?;
        let expires_str: Option<String> = room.try_get(2).map_err(decode_err)?;
        let expires_ms = expires_str.as_deref().and_then(parse_iso8601_ms);
        let work_status = work_json.get("status").and_then(Value::as_str).unwrap_or("");
        let work_hidden = work_json.get("hidden").and_then(Value::as_bool) == Some(true);
        let valid_active = status == "active"
            && work_status == "draft"
            && work_hidden
            && expires_ms.is_some_and(|e| e > now_ms);
        if room_owner != owner_user_id || (status != "promoted" && !valid_active) {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        if status == "active" {
            authorization_expires_at_ms = expires_ms;
        }
    }
    if !edit {
        lock_active_actor_for_share_tx(tx, actor_id).await?;
    }
    Ok(ScopedWorkAccess {
        view,
        edit,
        authorization_expires_at_ms,
        owner_user_id,
        revision,
        work_doc: work_json.get("doc").cloned().unwrap_or(Value::Null),
        work_now_ms: now_ms,
    })
}

fn empty_policy() -> ScopedPolicy {
    ScopedPolicy {
        version: 0,
        targets: Vec::new(),
        grants: Vec::new(),
        ownership: BTreeMap::new(),
        role_pipeline: None,
    }
}

fn load_policy_row(row: &tokio_postgres::Row) -> Result<ScopedPolicy, PgRwError> {
    let version: i32 = row.try_get(0).map_err(decode_err)?;
    let targets: Value = row.try_get(1).map_err(decode_err)?;
    let grants: Value = row.try_get(2).map_err(decode_err)?;
    let ownership_val: Value = row.try_get(3).map_err(decode_err)?;
    let role_pipeline: Option<Value> = row.try_get(4).map_err(decode_err)?;
    if version < 1 {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let targets_vec = targets
        .as_array()
        .filter(|a| a.len() <= 100_000)
        .cloned()
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    let grants_vec = grants
        .as_array()
        .filter(|a| a.len() <= 100_000)
        .cloned()
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    let ownership_obj = ownership_val
        .as_object()
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    let mut target_pages: BTreeMap<&str, &str> = BTreeMap::new();
    for t in &targets_vec {
        let Some(tid) = t.pointer("/definition/id").and_then(Value::as_str) else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        let Some(pid) = t.pointer("/definition/pageId").and_then(Value::as_str) else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        if target_pages.insert(tid, pid).is_some() {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
    }
    let mut grant_ids = BTreeSet::new();
    for g in &grants_vec {
        let Some(gid) = g.get("id").and_then(Value::as_str) else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        if !grant_ids.insert(gid) {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
    }
    let mut ownership = BTreeMap::new();
    for (key, val) in ownership_obj {
        let Some(tid) = val.as_str().filter(|s| !s.is_empty() && s.len() <= 160) else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        let Some(identity) = scoped_entity_identity(key) else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        let Some(target_page_id) = target_pages.get(tid).copied() else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        if identity.kind == "group" && identity.page_id.as_deref() != Some(target_page_id) {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        ownership.insert(key.clone(), tid.to_string());
    }
    Ok(ScopedPolicy {
        version,
        targets: targets_vec,
        grants: grants_vec,
        ownership,
        role_pipeline: role_pipeline.filter(|v| !v.is_null()),
    })
}

pub async fn authorize_scoped_write_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
    for_update: bool,
    with_advisory_lock: bool,
    write_context: Option<&Value>,
    allow_creations_and_restorations: bool,
) -> Result<ScopedAuthorization, PgRwError> {
    if with_advisory_lock {
        acquire_work_advisory_lock_tx(tx, work_id).await?;
    }
    let work = lock_scoped_work_tx(tx, actor_id, work_id, for_update).await?;
    authorize_locked_scoped_write_tx(
        tx,
        actor_id,
        work_id,
        work,
        write_context,
        allow_creations_and_restorations,
    )
    .await
}

pub async fn authorize_locked_scoped_write_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
    work: ScopedWorkAccess,
    write_context: Option<&Value>,
    allow_creations_and_restorations: bool,
) -> Result<ScopedAuthorization, PgRwError> {
    let parsed_ctx = match write_context {
        None => None,
        Some(raw) => Some(
            parse_scoped_write_context_data(raw)
                .map_err(ScopedWriteDeniedCode::into_pg_error)?,
        ),
    };
    if !work.edit && parsed_ctx.is_none() {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let legacy_full = |w: ScopedWorkAccess| ScopedAuthorization {
        now_ms: w.work_now_ms,
        work: w,
        policy: empty_policy(),
        targets: Vec::new(),
        target_ids: BTreeSet::new(),
        grants: Vec::new(),
        context: None,
        mapped_full: None,
    };
    let hint = if work.edit {
        let avail_row = tx
            .query_one(CHECK_SCOPED_POLICY_TABLE_SQL, &[])
            .await
            .map_err(map_creator_pg_error)?;
        let available: bool = avail_row.try_get(0).map_err(decode_err)?;
        if !available {
            return Ok(legacy_full(work));
        }
        let rows = tx
            .query(SELECT_SCOPED_POLICY_SQL, &[&work_id])
            .await
            .map_err(map_creator_pg_error)?;
        if rows.len() > 1 {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        match rows.first() {
            Some(r) => {
                let parsed = load_policy_row(r)?;
                if parsed
                    .role_pipeline
                    .as_ref()
                    .and_then(|p| p.get("enabled"))
                    .and_then(Value::as_bool)
                    != Some(true)
                {
                    return Ok(legacy_full(work));
                }
                Some(parsed)
            }
            None => return Ok(legacy_full(work)),
        }
    } else {
        let rows = tx
            .query(SELECT_SCOPED_POLICY_SQL, &[&work_id])
            .await
            .map_err(map_creator_pg_error)?;
        if rows.len() > 1 {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        match rows.first() {
            Some(r) => Some(load_policy_row(r)?),
            None => None,
        }
    };
    let mut project_ids = BTreeSet::new();
    if let Some(ref p_row) = hint {
        if let Some(ref ctx_data) = parsed_ctx {
            for gid in &ctx_data.grant_ids {
                for g in &p_row.grants {
                    if g.get("id").and_then(Value::as_str) == Some(gid.as_str()) {
                        if let Some(pid) = g.get("productionProjectId").and_then(Value::as_str) {
                            project_ids.insert(pid.to_string());
                        }
                    }
                }
            }
        }
        if let Some(p) = p_row
            .role_pipeline
            .as_ref()
            .filter(|v| v.get("enabled").and_then(Value::as_bool) == Some(true))
        {
            if let Some(pid) = p.get("productionProjectId").and_then(Value::as_str) {
                project_ids.insert(pid.to_string());
            }
        }
    }
    let mut projects: BTreeMap<String, Value> = BTreeMap::new();
    for pid in project_ids {
        let prows = tx
            .query(LOCK_PRODUCTION_PROJECT_SQL, &[&pid, &work_id])
            .await
            .map_err(map_creator_pg_error)?;
        if prows.len() != 1 {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        let rev: i32 = prows[0].try_get(2).map_err(decode_err)?;
        let agg: Value = prows[0].try_get(3).map_err(decode_err)?;
        let ok = agg.get("projectId").and_then(Value::as_str) == Some(pid.as_str())
            && agg.get("workId").and_then(Value::as_str) == Some(work_id)
            && agg.get("revision").and_then(Value::as_i64) == Some(i64::from(rev))
            && agg.get("modelVersion").and_then(Value::as_i64) == Some(2);
        if !ok {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        projects.insert(pid, agg);
    }
    let locked_rows = tx
        .query(LOCK_SCOPED_POLICY_SQL, &[&work_id])
        .await
        .map_err(map_creator_pg_error)?;
    if locked_rows.len() > 1 {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let policy = match locked_rows.first() {
        Some(r) => load_policy_row(r)?,
        None => empty_policy(),
    };
    let controlled = controlled_target_ids(policy.role_pipeline.as_ref());
    let is_mapped_full = work.edit
        && policy
            .role_pipeline
            .as_ref()
            .and_then(|p| p.get("enabled"))
            .and_then(Value::as_bool)
            == Some(true);
    let mapped_full = if is_mapped_full {
        let items: Vec<Value> = policy
            .targets
            .iter()
            .filter(|t| {
                t.pointer("/definition/id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| controlled.contains(id))
            })
            .cloned()
            .collect();
        if controlled.is_empty() || items.len() != controlled.len() {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        Some(items)
    } else {
        None
    };
    let (Some(ctx_val), Some(ctx_data)) = (write_context, parsed_ctx) else {
        if work.edit {
            return Ok(ScopedAuthorization {
                now_ms: work.work_now_ms,
                work,
                policy,
                targets: Vec::new(),
                target_ids: BTreeSet::new(),
                grants: Vec::new(),
                context: None,
                mapped_full,
            });
        }
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    };
    if !allow_creations_and_restorations
        && (!ctx_data.creations.is_empty() || !ctx_data.restorations.is_empty())
    {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    if policy.version != ctx_data.policy_version {
        return Err(PgRwError::Conflict {
            code: Some(POLICY_CHANGED_CODE.to_string()),
            message: POLICY_CHANGED_MSG.to_string(),
            details: Some(json!({ "policyVersion": policy.version })),
        });
    }
    let now_str: String = tx
        .query_one(CLOCK_NOW_SQL, &[])
        .await
        .map_err(map_creator_pg_error)?
        .try_get(0)
        .map_err(decode_err)?;
    let now_ms = parse_iso8601_ms(&now_str)
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    if work.authorization_expires_at_ms.is_some_and(|e| e <= now_ms) {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let mut selected_grants = Vec::with_capacity(ctx_data.grant_ids.len());
    let mut allowed_targets = BTreeSet::new();
    for gid in &ctx_data.grant_ids {
        let matches: Vec<&Value> = policy
            .grants
            .iter()
            .filter(|g| g.get("id").and_then(Value::as_str) == Some(gid.as_str()))
            .collect();
        if matches.len() != 1 {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        let grant = matches[0];
        let pid = grant
            .get("productionProjectId")
            .and_then(Value::as_str)
            .unwrap_or("");
        let Some(agg) = projects.get(pid) else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        if !grant_is_current(grant, &policy.targets, agg, actor_id, now_ms) {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
        for tid in permitted_grant_target_ids(policy.role_pipeline.as_ref(), grant, agg) {
            if mapped_full.is_none() || controlled.contains(&tid) {
                allowed_targets.insert(tid);
            }
        }
        selected_grants.push(grant.clone());
    }
    let targets: Vec<Value> = policy
        .targets
        .iter()
        .filter(|t| {
            t.pointer("/definition/id")
                .and_then(Value::as_str)
                .is_some_and(|id| allowed_targets.contains(id))
        })
        .cloned()
        .collect();
    let target_ids: BTreeSet<String> = targets
        .iter()
        .filter_map(|t| t.pointer("/definition/id").and_then(Value::as_str))
        .map(str::to_string)
        .collect();
    let mut work = work;
    work.work_now_ms = now_ms;
    Ok(ScopedAuthorization {
        work,
        policy,
        targets,
        target_ids,
        grants: selected_grants,
        context: Some(ctx_val.clone()),
        mapped_full,
        now_ms,
    })
}

pub async fn authorize_bg3d_tx(
    tx: &Transaction<'_>,
    actor_id: &str,
    work_id: &str,
    for_edit: bool,
    with_advisory_lock: bool,
    write_context: Option<&Value>,
) -> Result<ScopedWorkAccess, PgRwError> {
    if !for_edit {
        if with_advisory_lock {
            acquire_work_advisory_lock_tx(tx, work_id).await?;
        }
        let work = lock_scoped_work_tx(tx, actor_id, work_id, false).await?;
        if !work.view {
            return Err(PgRwError::Forbidden(VIEW_DENIED_MSG.to_string()));
        }
        return Ok(work);
    }
    let auth = authorize_scoped_write_tx(
        tx,
        actor_id,
        work_id,
        true,
        true,
        write_context,
        false,
    )
    .await?;
    if auth.context.is_some() && auth.targets.is_empty() {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    Ok(auth.work)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator::bg3d_bundles_scope::scope_contains;
    use crate::pg_rw::creator::{
        assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    };

    #[test]
    fn auth_sql_and_scope_helpers_are_safe() {
        let sqls = [
            (ADVISORY_LOCK_CRDT_SQL, 1),
            (LOCK_WORK_FOR_SHARE_SQL, 1),
            (LOCK_WORK_FOR_UPDATE_SQL, 1),
            (LOCK_COLLAB_FOR_SHARE_SQL, 2),
            (LOCK_DRAFT_ROOM_FOR_SHARE_SQL, 1),
            (CLOCK_NOW_SQL, 0),
            (LOCK_ACTOR_STATUS_SQL, 1),
            (CHECK_SCOPED_POLICY_TABLE_SQL, 0),
            (SELECT_SCOPED_POLICY_SQL, 1),
            (LOCK_SCOPED_POLICY_SQL, 1),
            (LOCK_PRODUCTION_PROJECT_SQL, 2),
        ];
        for (sql, n) in sqls {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, n);
            assert_no_bare_for_update_on_join(sql);
        }
        assert!(ADVISORY_LOCK_CRDT_SQL.contains("toonspectrum:creator-work-crdt:v1:"));
        assert!(LOCK_WORK_FOR_UPDATE_SQL.contains("FOR UPDATE OF w"));
        assert!(LOCK_WORK_FOR_SHARE_SQL.contains("FOR SHARE OF w"));
        assert!(scope_contains(
            &json!({ "kind": "project", "id": "p1", "ancestors": [] }),
            &json!({ "kind": "cut", "id": "c1", "ancestors": [{ "kind": "project", "id": "p1" }] })
        ));
        assert!(!scope_contains(
            &json!({ "kind": "project", "id": "p2", "ancestors": [] }),
            &json!({ "kind": "cut", "id": "c1", "ancestors": [{ "kind": "project", "id": "p1" }] })
        ));
    }
}
