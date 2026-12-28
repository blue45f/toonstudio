#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 전용 작품 잠금(`lockStudioScopedWork`) 및 제한 편집(`authorizeStudioScopedAssetPurpose`) 검증.

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::parse_iso8601_ms;
use crate::pg_rw::creator::bg3d_bundles_scope::{
    controlled_target_ids, grant_is_current, permitted_grant_target_ids,
};
use crate::pg_rw::creator::{decode_err, map_creator_pg_error};
use crate::pg_rw::PgRwError;

pub const ADVISORY_LOCK_CRDT_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('toonspectrum:creator-work-crdt:v1:' || $1::text, 0))"#;
const LOCK_WORK_FOR_SHARE_SQL: &str = r#"SELECT to_jsonb(w), o."status"::text, to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS w INNER JOIN public."user" AS o ON o."id" = w."userId" WHERE w."id" = $1::text AND w."deletedAt" IS NULL FOR SHARE OF w FOR SHARE OF o"#;
const LOCK_WORK_FOR_UPDATE_SQL: &str = r#"SELECT to_jsonb(w), o."status"::text, to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_work" AS w INNER JOIN public."user" AS o ON o."id" = w."userId" WHERE w."id" = $1::text AND w."deletedAt" IS NULL FOR UPDATE OF w FOR SHARE OF o"#;
const LOCK_COLLAB_FOR_SHARE_SQL: &str = r#"SELECT "userId"::text, "role"::text, "status"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text FOR SHARE"#;
const LOCK_DRAFT_ROOM_FOR_SHARE_SQL: &str = r#"SELECT "status"::text, "ownerUserId"::text, to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."creator_draft_collaboration_room" WHERE "workId" = $1::text FOR SHARE"#;
const CLOCK_NOW_SQL: &str = r#"SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LOCK_ACTOR_STATUS_SQL: &str =
    r#"SELECT "status"::text FROM public."user" WHERE "id" = $1::text FOR SHARE"#;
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
}

struct ScopedPolicyRow {
    version: i32,
    targets: Vec<Value>,
    grants: Vec<Value>,
    role_pipeline: Option<Value>,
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
    let owner_user_id = work_json
        .get("userId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?
        .to_string();
    let revision_ok = work_json
        .get("revision")
        .and_then(Value::as_i64)
        .is_some_and(|r| (1..=i32::MAX as i64).contains(&r));
    if work_json.get("id").and_then(Value::as_str) != Some(work_id) || !revision_ok {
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
    if !view || (actor_id != owner_user_id && owner_status != "active") {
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
    }
    Ok(ScopedWorkAccess {
        view,
        edit,
        authorization_expires_at_ms,
    })
}

fn load_policy_row(row: &tokio_postgres::Row) -> Result<ScopedPolicyRow, PgRwError> {
    let version: i32 = row.try_get(0).map_err(decode_err)?;
    let targets: Value = row.try_get(1).map_err(decode_err)?;
    let grants: Value = row.try_get(2).map_err(decode_err)?;
    let role_pipeline: Option<Value> = row.try_get(4).map_err(decode_err)?;
    let targets_vec = targets
        .as_array()
        .cloned()
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    let grants_vec = grants
        .as_array()
        .cloned()
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    Ok(ScopedPolicyRow {
        version,
        targets: targets_vec,
        grants: grants_vec,
        role_pipeline: role_pipeline.filter(|v| !v.is_null()),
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
    if with_advisory_lock || for_edit {
        acquire_work_advisory_lock_tx(tx, work_id).await?;
    }
    let work = lock_scoped_work_tx(tx, actor_id, work_id, for_edit).await?;
    if !for_edit {
        if !work.view {
            return Err(PgRwError::Forbidden(VIEW_DENIED_MSG.to_string()));
        }
        return Ok(work);
    }
    if !work.edit && write_context.is_none() {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let hint = if work.edit {
        let avail_row = tx
            .query_one(CHECK_SCOPED_POLICY_TABLE_SQL, &[])
            .await
            .map_err(map_creator_pg_error)?;
        let available: bool = avail_row.try_get(0).map_err(decode_err)?;
        if !available {
            return Ok(work);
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
                    return Ok(work);
                }
                Some(parsed)
            }
            None => return Ok(work),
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
        if let Some(ctx) = write_context {
            if let Some(gids) = ctx.get("grantIds").and_then(Value::as_array) {
                for gid in gids.iter().filter_map(Value::as_str) {
                    for g in &p_row.grants {
                        if g.get("id").and_then(Value::as_str) == Some(gid) {
                            if let Some(pid) = g.get("productionProjectId").and_then(Value::as_str) {
                                project_ids.insert(pid.to_string());
                            }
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
        None => ScopedPolicyRow {
            version: 0,
            targets: vec![],
            grants: vec![],
            role_pipeline: None,
        },
    };
    let controlled = controlled_target_ids(policy.role_pipeline.as_ref());
    let mapped_full = work.edit
        && policy
            .role_pipeline
            .as_ref()
            .and_then(|p| p.get("enabled"))
            .and_then(Value::as_bool)
            == Some(true);
    if mapped_full {
        let count = policy
            .targets
            .iter()
            .filter(|t| {
                t.pointer("/definition/id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| controlled.contains(id))
            })
            .count();
        if controlled.is_empty() || count != controlled.len() {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        }
    }
    let Some(ctx) = write_context else {
        if work.edit {
            return Ok(work);
        }
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    };
    if ctx
        .get("creations")
        .and_then(Value::as_array)
        .is_some_and(|a| !a.is_empty())
        || ctx
            .get("restorations")
            .and_then(Value::as_array)
            .is_some_and(|a| !a.is_empty())
    {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let req_ver = ctx.get("policyVersion").and_then(Value::as_i64).unwrap_or(-1);
    if i64::from(policy.version) != req_ver {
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
    let Some(grant_ids) = ctx.get("grantIds").and_then(Value::as_array) else {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    };
    let mut allowed_targets = BTreeSet::new();
    for gid_val in grant_ids {
        let Some(gid) = gid_val.as_str() else {
            return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
        };
        let matches: Vec<&Value> = policy
            .grants
            .iter()
            .filter(|g| g.get("id").and_then(Value::as_str) == Some(gid))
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
            if !mapped_full || controlled.contains(&tid) {
                allowed_targets.insert(tid);
            }
        }
    }
    let has_target = policy.targets.iter().any(|t| {
        t.pointer("/definition/id")
            .and_then(Value::as_str)
            .is_some_and(|id| allowed_targets.contains(id))
    });
    if !has_target {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    Ok(work)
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
