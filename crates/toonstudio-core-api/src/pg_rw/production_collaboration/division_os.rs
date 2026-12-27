#![forbid(unsafe_code)]
//! 산업형 분업 OS(`0133`, 7개 라우트) 컷 슬라이스·권한 및 하위 모듈 재수출.
//!
//! - 정본 스키마: `0133_production_division_os.sql`.
//! - 인메모리 폴백 없음(fail-closed `PgRwError::Unavailable` -> HTTP 503).
//! - 자동 DDL 금지. 조회 경로(`with_query_client`)는 잠금 없는 순수 `SELECT`만 실행한다.

pub mod locks_and_qa;

use std::collections::HashSet;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub use locks_and_qa::{
    acquire_binary_lock, count_active_locks, get_binary_lock, list_project_royalty_ledger,
    record_qa_inspection_and_accrue_ledger, release_binary_lock, AcquireBinaryLockInput,
    QaLedgerAccrualInput, RecordQaInspectionInput, ReleaseBinaryLockInput, RoyaltyLedgerFilter,
};

pub const STAGE_CODES: [&str; 9] = [
    "script", "storyboard", "bg3d", "line", "flat", "shade", "fx", "lettering", "qa_final",
];
pub const ROLE_CODES: [&str; 9] = [
    "pd", "art_director", "writer", "storyboard", "bg3d", "line", "flat", "shade", "finishing_lettering",
];
pub const QA_VERDICTS: [&str; 4] = ["approved", "conditional", "retake", "rejected"];
pub const SETTLEMENT_MODELS: [&str; 4] = [
    "hybrid-base-plus-royalty", "mg-recoup-rs", "per-cut", "flat",
];

pub(crate) const UNAVAILABLE_MSG: &str = "분업 OS 저장소를 일시적으로 사용할 수 없어요.";
pub(crate) const BAD_REQ_MSG: &str = "분업 OS 요청 값이 올바르지 않아요.";
const PROJECT_NOT_FOUND_MSG: &str = "제작 프로젝트를 찾을 수 없어요.";

const LOCK_SLICE_STAGE_SQL: &str = "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-cut-slice:' || $1::text || ':' || $2::text || ':' || $3::text, 0))";
const SELECT_ACTOR_ACCESS_SQL: &str = r#"SELECT p."workId"::text, p.aggregate, cw."userId"::text,
  c.role::text, c.status::text, u.status::text
FROM public.production_project p
LEFT JOIN public.creator_work cw ON cw.id = p."workId" AND cw."deletedAt" IS NULL
LEFT JOIN public.creator_work_collaborator c ON c."workId" = cw.id AND c."userId" = $1::text
LEFT JOIN public."user" u ON u.id = $1::text AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL
WHERE p.id = $2::text
LIMIT 1"#;
const SELECT_PROJECT_WORK_HINT_SQL: &str =
    r#"SELECT "workId"::text FROM public.production_project WHERE id = $1::text LIMIT 1"#;
const SELECT_ACTIVE_USER_SHARE_SQL: &str = r#"SELECT id::text FROM public."user"
WHERE id = $1::text AND status = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL
LIMIT 1
FOR SHARE"#;
const SELECT_WORK_SHARE_SQL: &str = r#"SELECT "userId"::text FROM public.creator_work
WHERE id = $1::text AND "deletedAt" IS NULL
LIMIT 1
FOR SHARE"#;
const SELECT_COLLAB_SHARE_SQL: &str = r#"SELECT role::text, status::text
FROM public.creator_work_collaborator
WHERE "workId" = $1::text AND "userId" = $2::text
LIMIT 1
FOR SHARE"#;
const SELECT_PROJECT_SHARE_SQL: &str =
    r#"SELECT "workId"::text, aggregate FROM public.production_project WHERE id = $1::text LIMIT 1 FOR SHARE"#;
const LIST_SLICES_BY_STAGE_SQL: &str = r#"SELECT id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_cut_slice
WHERE project_id = $1::text AND episode_id = $2::text AND stage_code = $3::text
ORDER BY cut_start ASC, id ASC"#;
const LOCK_SLICES_BY_STAGE_SQL: &str = r#"SELECT id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_cut_slice
WHERE project_id = $1::text AND episode_id = $2::text AND stage_code = $3::text
FOR UPDATE"#;
const DELETE_UNAPPROVED_SLICES_SQL: &str = r#"DELETE FROM public.production_cut_slice
WHERE project_id = $1::text AND episode_id = $2::text AND stage_code = $3::text
  AND status NOT IN ('approved', 'stitched')"#;
const INSERT_SLICE_SQL: &str = r#"INSERT INTO public.production_cut_slice
  (id, project_id, episode_id, stage_code, cut_start, cut_end, allowed_folders,
   assignee_user_id, status, lease_expires_at, latest_rev_hash, due_at, updated_at)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::integer, $6::integer, $7::jsonb,
        $8::text, 'assigned', $9::text::timestamptz, NULL, $10::text::timestamptz, $11::text::timestamptz)
RETURNING id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const GET_SLICE_BY_ID_SQL: &str = r#"SELECT id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_cut_slice
WHERE id = $1::text
LIMIT 1"#;
const LIST_SLICES_BY_IDS_SQL: &str = r#"SELECT id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_cut_slice
WHERE id = ANY($1::text[])
ORDER BY cut_start ASC, id ASC"#;
const MARK_SLICES_STITCHED_SQL: &str = r#"UPDATE public.production_cut_slice
SET status = 'stitched', updated_at = $5::text::timestamptz
WHERE id = ANY($1::text[])
  AND project_id = $2::text
  AND episode_id = $3::text
  AND stage_code = $4::text
  AND status IN ('approved', 'stitched')
RETURNING id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_PROJECT_SLICES_SQL: &str = r#"SELECT id::text, project_id::text, episode_id::text, stage_code::text,
  cut_start, cut_end, allowed_folders, assignee_user_id::text, status::text,
  CASE WHEN lease_expires_at IS NULL THEN NULL ELSE to_char((lease_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  latest_rev_hash::text,
  CASE WHEN due_at IS NULL THEN NULL ELSE to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.production_cut_slice
WHERE project_id = $1::text
ORDER BY episode_id ASC, stage_code ASC, cut_start ASC, id ASC"#;

#[derive(Debug, Clone)]
pub struct DivisionActorAccess {
    pub actor_user_id: String,
    pub project_id: String,
    pub view: bool,
    pub edit: bool,
    pub manage_members: bool,
    pub is_pd: bool,
    pub is_ad: bool,
    pub role_codes: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct SliceDraft {
    pub id: String,
    pub cut_start: i32,
    pub cut_end: i32,
    pub allowed_folders: Vec<String>,
    pub assignee_user_id: Option<String>,
    pub lease_expires_at_iso: Option<String>,
    pub due_at_iso: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SavePartitionedSlicesInput {
    pub actor_user_id: String,
    pub project_id: String,
    pub episode_id: String,
    pub stage_code: String,
    pub replace_existing: bool,
    pub slices: Vec<SliceDraft>,
    pub now_iso: String,
}

pub(crate) fn map_pg_err(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db) = err.as_db_error() {
        return match db.code().code() {
            "22P02" | "23514" => PgRwError::BadRequest(BAD_REQ_MSG.into()),
            "23505" => PgRwError::Conflict {
                code: Some("division_os_conflict".into()),
                message: "요청한 분업 원장 항목이 충돌해요.".into(),
                details: None,
            },
            _ => PgRwError::Unavailable(UNAVAILABLE_MSG.into()),
        };
    }
    PgRwError::Unavailable(redact_pg_error_text(&err.to_string(), ""))
}

pub(crate) fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

pub(crate) fn slice_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "projectId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "episodeId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "stageCode": row.try_get::<_, String>(3).map_err(decode_err)?,
        "cutStart": row.try_get::<_, i32>(4).map_err(decode_err)?,
        "cutEnd": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "allowedFolders": row.try_get::<_, Value>(6).map_err(decode_err)?,
        "assigneeUserId": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
        "status": row.try_get::<_, String>(8).map_err(decode_err)?,
        "leaseExpiresAt": row.try_get::<_, Option<String>>(9).map_err(decode_err)?,
        "latestRevHash": row.try_get::<_, Option<String>>(10).map_err(decode_err)?,
        "dueAt": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(12).map_err(decode_err)?,
    }))
}

pub(crate) fn is_done_status(status: &str) -> bool {
    matches!(status, "approved" | "stitched")
}

pub(crate) fn valid_asset_key(raw: &str) -> Result<String, PgRwError> {
    let s = raw.trim();
    let b = s.as_bytes();
    if b.is_empty()
        || b.len() > 320
        || !b[0].is_ascii_alphanumeric()
        || !b[1..].iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b':' | b'/' | b'-'))
        || s.contains("..")
        || s.contains("//")
    {
        return Err(PgRwError::BadRequest("유효한 소재 키 형식이 아니에요.".into()));
    }
    Ok(s.to_string())
}

fn map_role_type(role_type: &str) -> Option<&'static str> {
    match role_type {
        "producer" => Some("pd"),
        "art-lead" | "editor" | "rights-reviewer" => Some("art_director"),
        "story-lead" | "writer" | "adaptation-writer" | "associate-writer" => Some("writer"),
        "storyboard-artist" => Some("storyboard"),
        "background-artist" | "background-assistant" => Some("bg3d"),
        "line-artist" | "line-assistant" | "associate-artist" | "assistant" | "vendor" => Some("line"),
        "flat-color-assistant" => Some("flat"),
        "colorist" | "shading-assistant" => Some("shade"),
        "letterer" | "lettering-assistant" | "effect-assistant" | "localizer" => Some("finishing_lettering"),
        _ => None,
    }
}

pub fn detect_cut_overlaps(drafts: &[SliceDraft], existing: &[Value]) -> Vec<Value> {
    let mut overlaps = Vec::new();
    let mut sorted: Vec<&SliceDraft> = drafts.iter().collect();
    sorted.sort_by_key(|s| (s.cut_start, s.cut_end));
    for w in sorted.windows(2) {
        if w[1].cut_start <= w[0].cut_end {
            overlaps.push(json!({
                "requestedStart": w[1].cut_start, "requestedEnd": w[1].cut_end,
                "conflictingSliceId": w[0].id,
                "conflictingStart": w[0].cut_start, "conflictingEnd": w[0].cut_end,
            }));
        }
    }
    for d in drafts {
        for cur in existing {
            let cs = cur["cutStart"].as_i64().unwrap_or(0) as i32;
            let ce = cur["cutEnd"].as_i64().unwrap_or(0) as i32;
            if d.cut_start <= ce && cs <= d.cut_end {
                overlaps.push(json!({
                    "requestedStart": d.cut_start, "requestedEnd": d.cut_end,
                    "conflictingSliceId": cur["id"].as_str().unwrap_or(""),
                    "conflictingStart": cs, "conflictingEnd": ce,
                }));
            }
        }
    }
    overlaps
}

fn build_actor_access(
    actor: String,
    pid: String,
    owner: &str,
    collab_role: Option<&str>,
    collab_status: Option<&str>,
    aggregate: &Value,
) -> Result<DivisionActorAccess, PgRwError> {
    let (edit, manage_members) = if owner == actor {
        (true, true)
    } else if collab_status == Some("active") {
        match collab_role {
            Some("admin") => (true, true),
            Some("editor") => (true, false),
            Some("commenter" | "viewer") => (false, false),
            _ => return Err(PgRwError::Forbidden("프로젝트 접근 권한이 없어요.".into())),
        }
    } else {
        return Err(PgRwError::Forbidden("프로젝트 접근 권한이 없어요.".into()));
    };
    let parties: HashSet<&str> = aggregate["parties"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["accountUserId"].as_str() == Some(actor.as_str()) && p["status"].as_str() == Some("active"))
        .filter_map(|p| p["id"].as_str())
        .collect();
    let mut roles: HashSet<String> = aggregate["assignments"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|a| a["status"].as_str() == Some("active") && a["partyId"].as_str().is_some_and(|p| parties.contains(p)))
        .filter_map(|a| a["roleType"].as_str().and_then(map_role_type).map(str::to_string))
        .collect();
    if manage_members { roles.insert("pd".into()); }
    if roles.is_empty() { roles.insert(if edit { "line" } else { "viewer" }.into()); }
    let is_pd = manage_members || roles.contains("pd");
    let is_ad = roles.contains("art_director");
    let mut role_codes: Vec<String> = roles.into_iter().collect();
    role_codes.sort();
    Ok(DivisionActorAccess {
        actor_user_id: actor, project_id: pid, view: true,
        edit, manage_members, is_pd, is_ad, role_codes,
    })
}

pub(crate) async fn resolve_actor_access_tx(
    tx: &Transaction<'_>,
    actor_user_id: &str,
    project_id: &str,
) -> Result<DivisionActorAccess, PgRwError> {
    let actor = actor_user_id.trim().to_string();
    let pid = project_id.trim().to_string();
    if actor.is_empty() || pid.is_empty() || actor.contains('\0') || pid.contains('\0') {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let hint_work_id: String = tx
        .query_opt(SELECT_PROJECT_WORK_HINT_SQL, &[&pid])
        .await
        .map_err(map_pg_err)?
        .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()))?
        .try_get(0)
        .map_err(decode_err)?;
    // 잠금 순서 DAG: user -> creator_work -> creator_work_collaborator -> production_project
    if tx.query_opt(SELECT_ACTIVE_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
        return Err(PgRwError::Forbidden("활성 사용자 계정만 접근할 수 있어요.".into()));
    }
    let owner: String = tx
        .query_opt(SELECT_WORK_SHARE_SQL, &[&hint_work_id])
        .await
        .map_err(map_pg_err)?
        .ok_or_else(|| PgRwError::Forbidden("연결된 작품 접근 권한이 없어요.".into()))?
        .try_get(0)
        .map_err(decode_err)?;
    let collab_row = tx.query_opt(SELECT_COLLAB_SHARE_SQL, &[&hint_work_id, &actor]).await.map_err(map_pg_err)?;
    let (collab_role, collab_status): (Option<String>, Option<String>) = match collab_row {
        Some(r) => (r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?),
        None => (None, None),
    };
    let proj = tx
        .query_opt(SELECT_PROJECT_SHARE_SQL, &[&pid])
        .await
        .map_err(map_pg_err)?
        .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()))?;
    let proj_work_id: String = proj.try_get(0).map_err(decode_err)?;
    if proj_work_id != hint_work_id {
        return Err(PgRwError::Conflict {
            code: Some("division_os_conflict".into()),
            message: "프로젝트 연결 정보가 변경됐어요. 다시 시도해 주세요.".into(),
            details: None,
        });
    }
    let aggregate: Value = proj.try_get(1).map_err(decode_err)?;
    build_actor_access(actor, pid, &owner, collab_role.as_deref(), collab_status.as_deref(), &aggregate)
}

pub fn resolve_actor_access(
    pool: &PgRwPool,
    actor_user_id: &str,
    project_id: &str,
) -> Result<DivisionActorAccess, PgRwError> {
    let actor = actor_user_id.trim().to_string();
    let pid = project_id.trim().to_string();
    if actor.is_empty() || pid.is_empty() || actor.contains('\0') || pid.contains('\0') {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_ACTOR_ACCESS_SQL, &[&actor, &pid])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()))?;
            let _work_id: String = row.try_get(0).map_err(decode_err)?;
            let aggregate: Value = row.try_get(1).map_err(decode_err)?;
            let owner_id: Option<String> = row.try_get(2).map_err(decode_err)?;
            let collab_role: Option<String> = row.try_get(3).map_err(decode_err)?;
            let collab_status: Option<String> = row.try_get(4).map_err(decode_err)?;
            let user_status: Option<String> = row.try_get(5).map_err(decode_err)?;
            if user_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden("활성 사용자 계정만 접근할 수 있어요.".into()));
            }
            let Some(owner) = owner_id else {
                return Err(PgRwError::Forbidden("연결된 작품 접근 권한이 없어요.".into()));
            };
            build_actor_access(actor, pid, &owner, collab_role.as_deref(), collab_status.as_deref(), &aggregate)
        })
    })
}

pub fn list_slices_by_stage(pool: &PgRwPool, project_id: &str, episode_id: &str, stage_code: &str) -> Result<Vec<Value>, PgRwError> {
    let (pid, eid, stage) = (project_id.to_string(), episode_id.to_string(), stage_code.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            client.query(LIST_SLICES_BY_STAGE_SQL, &[&pid, &eid, &stage]).await.map_err(map_pg_err)?.iter().map(slice_from_row).collect()
        })
    })
}

pub fn save_partitioned_slices(pool: &PgRwPool, input: SavePartitionedSlicesInput) -> Result<Vec<Value>, PgRwError> {
    if !STAGE_CODES.contains(&input.stage_code.as_str()) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let access = resolve_actor_access_tx(tx, &input.actor_user_id, &input.project_id).await?;
            if !access.is_pd && !access.is_ad {
                return Err(PgRwError::Forbidden("컷 슬라이스 분할은 PD 또는 AD 권한이 필요해요.".into()));
            }
            tx.execute(LOCK_SLICE_STAGE_SQL, &[&input.project_id, &input.episode_id, &input.stage_code]).await.map_err(map_pg_err)?;
            let existing: Vec<Value> = tx
                .query(LOCK_SLICES_BY_STAGE_SQL, &[&input.project_id, &input.episode_id, &input.stage_code])
                .await
                .map_err(map_pg_err)?
                .iter()
                .map(slice_from_row)
                .collect::<Result<Vec<_>, PgRwError>>()?;
            let preserved: Vec<Value> = if input.replace_existing {
                existing.into_iter().filter(|s| is_done_status(s["status"].as_str().unwrap_or(""))).collect()
            } else {
                existing
            };
            let overlaps = detect_cut_overlaps(&input.slices, &preserved);
            if !overlaps.is_empty() {
                return Err(PgRwError::Conflict {
                    code: Some("cut_slice_overlap".into()),
                    message: "요청한 컷 범위가 기존 또는 다른 슬라이스와 겹쳐요.".into(),
                    details: Some(json!({ "overlaps": overlaps })),
                });
            }
            if input.replace_existing {
                tx.execute(DELETE_UNAPPROVED_SLICES_SQL, &[&input.project_id, &input.episode_id, &input.stage_code]).await.map_err(map_pg_err)?;
            }
            let mut saved = Vec::with_capacity(input.slices.len());
            for draft in &input.slices {
                let folders = json!(draft.allowed_folders);
                let params: [&(dyn ToSql + Sync); 11] = [
                    &draft.id, &input.project_id, &input.episode_id, &input.stage_code,
                    &draft.cut_start, &draft.cut_end, &folders, &draft.assignee_user_id,
                    &draft.lease_expires_at_iso, &draft.due_at_iso, &input.now_iso,
                ];
                let row = tx.query_one(INSERT_SLICE_SQL, &params).await.map_err(map_pg_err)?;
                saved.push(slice_from_row(&row)?);
            }
            saved.sort_by_key(|v| v["cutStart"].as_i64().unwrap_or(0));
            Ok(saved)
        })
    })
}

pub fn get_slice_by_id(pool: &PgRwPool, slice_id: &str) -> Result<Option<Value>, PgRwError> {
    let sid = slice_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            client.query_opt(GET_SLICE_BY_ID_SQL, &[&sid]).await.map_err(map_pg_err)?.as_ref().map(slice_from_row).transpose()
        })
    })
}

pub fn list_slices_by_ids(pool: &PgRwPool, slice_ids: &[String]) -> Result<Vec<Value>, PgRwError> {
    if slice_ids.is_empty() { return Ok(Vec::new()); }
    let ids = slice_ids.to_vec();
    pool.with_query_client(|client| {
        Box::pin(async move {
            client.query(LIST_SLICES_BY_IDS_SQL, &[&ids]).await.map_err(map_pg_err)?.iter().map(slice_from_row).collect()
        })
    })
}

pub fn mark_slices_stitched(
    pool: &PgRwPool,
    actor_user_id: &str,
    project_id: &str,
    episode_id: &str,
    stage_code: &str,
    slice_ids: &[String],
    now_iso: &str,
) -> Result<Vec<Value>, PgRwError> {
    if slice_ids.is_empty() { return Ok(Vec::new()); }
    if !STAGE_CODES.contains(&stage_code) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let actor = actor_user_id.to_string();
    let pid = project_id.to_string();
    let eid = episode_id.to_string();
    let stage = stage_code.to_string();
    let mut ids: Vec<String> = Vec::with_capacity(slice_ids.len());
    for id in slice_ids {
        if !ids.contains(id) { ids.push(id.clone()); }
    }
    let ts = now_iso.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let access = resolve_actor_access_tx(tx, &actor, &pid).await?;
            if !access.is_pd && !access.is_ad {
                return Err(PgRwError::Forbidden("마스터 원고 합본은 PD 또는 AD 권한이 필요해요.".into()));
            }
            tx.execute(LOCK_SLICE_STAGE_SQL, &[&pid, &eid, &stage]).await.map_err(map_pg_err)?;
            let mut rows: Vec<Value> = tx
                .query(MARK_SLICES_STITCHED_SQL, &[&ids, &pid, &eid, &stage, &ts])
                .await
                .map_err(map_pg_err)?
                .iter()
                .map(slice_from_row)
                .collect::<Result<Vec<_>, PgRwError>>()?;
            if rows.len() != ids.len() {
                return Err(PgRwError::Conflict {
                    code: Some("slice_stitch_precondition_failed".into()),
                    message: "미승인·타 공정·누락 슬라이스가 포함되어 마스터 원고를 합본할 수 없어요.".into(),
                    details: None,
                });
            }
            rows.sort_by_key(|v| v["cutStart"].as_i64().unwrap_or(0));
            Ok(rows)
        })
    })
}

pub fn list_project_slices(pool: &PgRwPool, project_id: &str) -> Result<Vec<Value>, PgRwError> {
    let pid = project_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            client.query(LIST_PROJECT_SLICES_SQL, &[&pid]).await.map_err(map_pg_err)?.iter().map(slice_from_row).collect()
        })
    })
}

#[cfg(test)]
pub(crate) fn assert_sequential_placeholders(sql: &str) {
    let bytes = sql.as_bytes();
    let (mut i, mut in_str, mut max_idx, mut seen) = (0, false, 0_usize, Vec::new());
    while i < bytes.len() {
        if bytes[i] == b'\'' { in_str = !in_str; i += 1; continue; }
        if !in_str && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
            if end > start {
                let n: usize = sql[start..end].parse().unwrap();
                assert!(n >= 1, "zero placeholder in {sql}");
                max_idx = max_idx.max(n);
                seen.push(n);
            }
            i = end;
        } else { i += 1; }
    }
    for k in 1..=max_idx {
        assert!(seen.contains(&k), "missing placeholder ${k} in {sql}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const READ_ONLY_SQL: &[&str] = &[
        SELECT_ACTOR_ACCESS_SQL, SELECT_PROJECT_WORK_HINT_SQL, LIST_SLICES_BY_STAGE_SQL,
        GET_SLICE_BY_ID_SQL, LIST_SLICES_BY_IDS_SQL, LIST_PROJECT_SLICES_SQL,
    ];
    const WRITE_SQL: &[&str] = &[
        SELECT_ACTIVE_USER_SHARE_SQL, SELECT_WORK_SHARE_SQL, SELECT_COLLAB_SHARE_SQL,
        SELECT_PROJECT_SHARE_SQL, LOCK_SLICE_STAGE_SQL, LOCK_SLICES_BY_STAGE_SQL,
        DELETE_UNAPPROVED_SLICES_SQL, INSERT_SLICE_SQL, MARK_SLICES_STITCHED_SQL,
    ];

    #[test]
    fn slice_sql_hygiene_fail_closed_and_overlap_checks() {
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL.iter().chain(WRITE_SQL.iter()) {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert_sequential_placeholders(sql);
        }
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
            let lower = sql.to_ascii_lowercase();
            assert!(!lower.contains("password") && !lower.contains("secret") && !lower.contains("token"));
        }
        assert!(LOCK_SLICE_STAGE_SQL.contains("pg_advisory_xact_lock"));
        let prod_src = include_str!("division_os.rs").split("#[cfg(test)]").next().unwrap_or("");
        let ext_src = include_str!("division_os/locks_and_qa.rs").split("#[cfg(test)]").next().unwrap_or("");
        assert!(!prod_src.contains("memoryFallback") && !prod_src.contains("InMemoryProductionDivisionOs"));
        assert!(!ext_src.contains("memoryFallback") && !ext_src.contains("InMemoryProductionDivisionOs"));
        let drafts = vec![
            SliceDraft {
                id: "s1".into(), cut_start: 1, cut_end: 5, allowed_folders: vec!["20_LINE".into()],
                assignee_user_id: None, lease_expires_at_iso: None, due_at_iso: None,
            },
            SliceDraft {
                id: "s2".into(), cut_start: 5, cut_end: 8, allowed_folders: vec!["20_LINE".into()],
                assignee_user_id: None, lease_expires_at_iso: None, due_at_iso: None,
            },
        ];
        assert_eq!(detect_cut_overlaps(&drafts, &[]).len(), 1);
        assert!(valid_asset_key("bg/ep01/school.clip").is_ok());
        assert!(valid_asset_key("bg/../secret.clip").is_err());
    }
}
