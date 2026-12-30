#![forbid(unsafe_code)]
//! 조직 세계관(`0140`) 읽기 경로·공통 권한·검증 및 하위 모듈 재수출.
//!
//! - 정본 스키마: `0140_org_worldview.sql`, `0109_production_organization.sql`, `0085_production_team_workspace.sql`.
//! - 자동 DDL 금지. 조회 경로(`with_query_client`)는 잠금 없는 순수 `SELECT`만 실행한다.
//! - 쓰기 경로(`commands`, `shared_library`)는 `SELECT pg_advisory_xact_lock(173205, 1103)`로 직렬화한다.

pub mod commands;
pub mod shared_library;

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::{parse_iso8601_ms, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub use commands::{create_worldview, run_worldview_command};
pub use shared_library::{
    create_shared_library_placement, list_shared_library, run_shared_library_command,
    shared_library_placement_errors, PlacementSpec, SharedLibraryCommandInput,
};

pub const WORLDVIEW_ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(173205, 1103)";
pub const LIMIT_WORLDVIEWS_PER_ORG: usize = 10;
pub const LIMIT_CHARS_PER_WORLDVIEW: usize = 100;
pub const LIMIT_LINKS_PER_WORLDVIEW: usize = 50;
pub const LIMIT_TEAM_LIB_ITEMS: usize = 1_000;
pub const LIMIT_ORG_LIB_ITEMS: usize = 5_000;
const LIMIT_CHANGES_LIST: i64 = 100;

pub(crate) const UNAVAILABLE_MSG: &str = "조직 세계관 저장소를 일시적으로 사용할 수 없어요.";
pub(crate) const LOGIN_REQUIRED_MSG: &str = "유효한 로그인이 필요합니다.";
pub(crate) const ORG_NOT_FOUND_MSG: &str = "접근 가능한 조직이 없습니다.";
pub(crate) const WORLDVIEW_NOT_FOUND_MSG: &str = "세계관을 찾을 수 없습니다.";
pub(crate) const BAD_REQ_MSG: &str = "요청 형식이 올바르지 않습니다.";
const QUOTA_MSG: &str = "이용 한도에 도달했습니다. 사용 중인 항목을 정리한 뒤 다시 시도해주세요.";

const SELECT_ACTIVE_USER_RO_SQL: &str =
    r#"SELECT id::text FROM public."user" WHERE id = $1::text AND status = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;
pub(crate) const SELECT_ORG_ROLE_SQL: &str =
    "SELECT role::text FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text LIMIT 1";
pub(crate) const SELECT_OWNED_WORK_PERM_SQL: &str = r#"SELECT l.permission::text
FROM public.org_worldview_work_link l
JOIN public.creator_work w ON w.id = l.work_id AND w."deletedAt" IS NULL
WHERE l.worldview_id = $1::text AND w."userId" = $2::text
ORDER BY CASE l.permission WHEN 'approve' THEN 2 WHEN 'edit' THEN 1 ELSE 0 END DESC
LIMIT 1"#;
const SELECT_OWNED_WORK_PERMS_SQL: &str = r#"SELECT l.worldview_id::text, l.permission::text
FROM public.org_worldview_work_link l
JOIN public.creator_work w ON w.id = l.work_id AND w."deletedAt" IS NULL
WHERE w."userId" = $1::text AND l.worldview_id = ANY($2::text[])"#;
const LIST_WORLDVIEWS_ALL_SQL: &str = r#"SELECT w.id::text, w.organization_id::text, w.title::text, w.summary::text,
  w.revision, w.created_by::text,
  to_char((w.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((w.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.org_worldview w
WHERE w.organization_id = $1::text
ORDER BY w.created_at DESC, w.id ASC"#;
const LIST_WORLDVIEWS_LINKED_SQL: &str = r#"SELECT DISTINCT w.id::text, w.organization_id::text, w.title::text, w.summary::text,
  w.revision, w.created_by::text,
  to_char((w.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((w.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  w.created_at
FROM public.org_worldview w
JOIN public.org_worldview_work_link l ON l.worldview_id = w.id
JOIN public.creator_work cw ON cw.id = l.work_id AND cw."userId" = $2::text AND cw."deletedAt" IS NULL
WHERE w.organization_id = $1::text
ORDER BY w.created_at DESC, w.id ASC"#;
const LIST_WORLDVIEWS_BY_WORK_SQL: &str = r#"SELECT w.id::text, w.organization_id::text, w.title::text, w.summary::text,
  w.revision, w.created_by::text,
  to_char((w.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((w.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  l.permission::text, m.role::text, cw."userId"::text
FROM public.org_worldview_work_link l
JOIN public.org_worldview w ON w.id = l.worldview_id
JOIN public.creator_work cw ON cw.id = l.work_id AND cw."deletedAt" IS NULL
LEFT JOIN public.production_organization_member m ON m.organization_id = w.organization_id AND m.user_id = $2::text
WHERE l.work_id = $1::text
ORDER BY l.linked_at ASC, w.id ASC"#;
const SELECT_WORLDVIEW_RO_SQL: &str = r#"SELECT w.id::text, w.organization_id::text, w.title::text, w.summary::text,
  w.revision, w.created_by::text,
  to_char((w.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((w.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.org_worldview w
WHERE w.id = $1::text AND w.organization_id = $2::text"#;
const LIST_CHARACTERS_SQL: &str = r#"SELECT c.id::text, c.worldview_id::text, c.name::text, c.role_title::text,
  c.faction::text, c.description::text, c.revision, c.created_by::text,
  to_char((c.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((c.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.org_worldview_character c
WHERE c.worldview_id = $1::text
ORDER BY c.created_at ASC, c.id ASC"#;
const LIST_LINKS_SQL: &str = r#"SELECT l.worldview_id::text, l.work_id::text, COALESCE(w.title, '작품')::text,
  l.permission::text, l.linked_by::text,
  to_char((l.linked_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.org_worldview_work_link l
JOIN public.creator_work w ON w.id = l.work_id AND w."deletedAt" IS NULL
WHERE l.worldview_id = $1::text
ORDER BY l.linked_at ASC, l.work_id ASC"#;
const LIST_CHANGES_SQL: &str = r#"SELECT c.id::text, c.worldview_id::text, c.actor_user_id::text,
  COALESCE(u.name, '구성원')::text, c.action::text, c.summary::text, c.approved_by::text,
  CASE WHEN c.approved_at IS NULL THEN NULL ELSE to_char((c.approved_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((c.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.org_worldview_change c
JOIN public."user" u ON u.id = c.actor_user_id
WHERE c.worldview_id = $1::text
  AND ($2::text IS NULL OR c.created_at > $2::text::timestamptz)
ORDER BY c.created_at DESC, c.id DESC
LIMIT $3::bigint"#;
pub(crate) const SELECT_WORK_OWNER_SQL: &str =
    r#"SELECT "userId"::text, COALESCE(title, '작품')::text FROM public.creator_work WHERE id = $1::text AND "deletedAt" IS NULL LIMIT 1"#;

#[derive(Debug, Clone)]
pub enum WorldviewCommandInput {
    UpdateWorldview { mutation_id: String, expected_revision: i32, title: String, summary: String },
    AddCharacter {
        mutation_id: String, expected_revision: i32, name: String,
        role_title: String, faction: String, description: String,
    },
    UpdateCharacter {
        mutation_id: String, expected_revision: i32, character_id: String, name: String,
        role_title: String, faction: String, description: String,
    },
    RemoveCharacter { mutation_id: String, expected_revision: i32, character_id: String },
    LinkWork { mutation_id: String, expected_revision: i32, work_id: String, permission: String },
    UnlinkWork { mutation_id: String, expected_revision: i32, work_id: String },
    SetWorkPermission { mutation_id: String, expected_revision: i32, work_id: String, permission: String },
    ApproveChange { mutation_id: String, expected_revision: i32, change_id: String },
}

pub(crate) fn map_pg_err(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db) = err.as_db_error() {
        return match db.code().code() {
            "22P02" | "23514" => PgRwError::BadRequest(BAD_REQ_MSG.into()),
            "23505" => PgRwError::Conflict {
                code: Some("org_worldview_conflict".into()),
                message: "같은 요청 또는 항목이 이미 존재합니다.".into(),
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

pub(crate) fn quota_err(resource: &str, current: i64, limit: usize) -> PgRwError {
    PgRwError::RateLimited(format!("{QUOTA_MSG} ({resource}: {current}/{limit})"))
}

fn canonical_value(input: &Value) -> Value {
    match input {
        Value::Array(items) => Value::Array(items.iter().map(canonical_value).collect()),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = Map::with_capacity(map.len());
            for k in keys {
                out.insert(k.clone(), canonical_value(&map[k]));
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn canonical_digest_hex(value: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_value(value)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

pub fn org_role_permission(role: &str) -> Option<&'static str> {
    match role {
        "owner" | "admin" => Some("approve"),
        "manager" => Some("edit"),
        "member" => Some("read"),
        _ => None,
    }
}

pub(crate) fn perm_rank(perm: &str) -> u8 {
    match perm {
        "approve" => 2,
        "edit" => 1,
        _ => 0,
    }
}

pub(crate) fn normalize_perm(perm: &str) -> Option<&'static str> {
    match perm {
        "read" => Some("read"),
        "edit" => Some("edit"),
        "approve" => Some("approve"),
        _ => None,
    }
}

pub fn resolve_worldview_permission(
    org_role: Option<&str>,
    work_perm: Option<&str>,
) -> Option<&'static str> {
    match (org_role.and_then(org_role_permission), work_perm.and_then(normalize_perm)) {
        (None, None) => None,
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (Some(a), Some(b)) => Some(if perm_rank(a) >= perm_rank(b) { a } else { b }),
    }
}

pub(crate) fn perm_at_least(have: Option<&str>, need: &str) -> bool {
    have.is_some_and(|h| perm_rank(h) >= perm_rank(need))
}

pub(crate) fn is_valid_uuid_lower(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, &c)| match i {
            8 | 13 | 18 | 23 => c == b'-',
            14 => (b'1'..=b'8').contains(&c),
            19 => matches!(c, b'8' | b'9' | b'a' | b'b'),
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(&c),
        })
}

pub(crate) fn trim_bounded(raw: &str, min_chars: usize, max_chars: usize) -> Result<String, PgRwError> {
    let t = raw.trim();
    let len = t.chars().count();
    if len < min_chars || len > max_chars || t.contains('\0') {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    Ok(t.to_string())
}

fn worldview_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "organizationId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "title": row.try_get::<_, String>(2).map_err(decode_err)?,
        "summary": row.try_get::<_, String>(3).map_err(decode_err)?,
        "revision": row.try_get::<_, i32>(4).map_err(decode_err)?,
        "createdBy": row.try_get::<_, String>(5).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(6).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(7).map_err(decode_err)?,
    }))
}

async fn load_org_role(client: &PgRwClient<'_>, org_id: &str, actor: &str) -> Result<Option<String>, PgRwError> {
    client
        .query_opt(SELECT_ORG_ROLE_SQL, &[&org_id, &actor])
        .await
        .map_err(map_pg_err)?
        .map(|r| r.try_get(0).map_err(decode_err))
        .transpose()
}

async fn load_effective_ro(
    client: &PgRwClient<'_>,
    actor: &str,
    org_id: &str,
    worldview_id: &str,
) -> Result<(Option<String>, &'static str), PgRwError> {
    let role = load_org_role(client, org_id, actor).await?;
    let work_perm: Option<String> = client
        .query_opt(SELECT_OWNED_WORK_PERM_SQL, &[&worldview_id, &actor])
        .await
        .map_err(map_pg_err)?
        .map(|r| r.try_get(0).map_err(decode_err))
        .transpose()?;
    let perm = resolve_worldview_permission(role.as_deref(), work_perm.as_deref())
        .ok_or_else(|| PgRwError::NotFound(WORLDVIEW_NOT_FOUND_MSG.into()))?;
    Ok((role, perm))
}

async fn load_changes_ro(
    client: &PgRwClient<'_>,
    worldview_id: &str,
    since_iso: Option<&str>,
) -> Result<Vec<Value>, PgRwError> {
    let params: [&(dyn ToSql + Sync); 3] = [&worldview_id, &since_iso, &LIMIT_CHANGES_LIST];
    let rows = client.query(LIST_CHANGES_SQL, &params).await.map_err(map_pg_err)?;
    rows.into_iter()
        .map(|r| {
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "worldviewId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "actorUserId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "actorName": r.try_get::<_, String>(3).map_err(decode_err)?,
                "action": r.try_get::<_, String>(4).map_err(decode_err)?,
                "summary": r.try_get::<_, String>(5).map_err(decode_err)?,
                "approvedBy": r.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                "approvedAt": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(8).map_err(decode_err)?,
            }))
        })
        .collect()
}

pub fn list_worldviews(pool: &PgRwPool, actor_id: &str, org_id: &str) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let org = trim_bounded(org_id, 1, 160)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            if client.query_opt(SELECT_ACTIVE_USER_RO_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let role = load_org_role(&client, &org, &actor).await?;
            let all = role.as_deref().is_some_and(|r| r != "guest");
            let rows = if all {
                client.query(LIST_WORLDVIEWS_ALL_SQL, &[&org]).await.map_err(map_pg_err)?
            } else {
                client.query(LIST_WORLDVIEWS_LINKED_SQL, &[&org, &actor]).await.map_err(map_pg_err)?
            };
            let mut wv_ids = Vec::with_capacity(rows.len());
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let val = worldview_from_row(row)?;
                if let Some(id) = val["id"].as_str() { wv_ids.push(id.to_string()); }
                items.push(val);
            }
            let mut owned: BTreeMap<String, String> = BTreeMap::new();
            if !wv_ids.is_empty() {
                for r in client.query(SELECT_OWNED_WORK_PERMS_SQL, &[&actor, &wv_ids]).await.map_err(map_pg_err)? {
                    let wid: String = r.try_get(0).map_err(decode_err)?;
                    let perm: String = r.try_get(1).map_err(decode_err)?;
                    if owned.get(&wid).is_none_or(|cur| perm_rank(&perm) > perm_rank(cur)) {
                        owned.insert(wid, perm);
                    }
                }
            }
            let mut out = Vec::with_capacity(items.len());
            for mut item in items {
                let id = item["id"].as_str().unwrap_or("");
                let Some(perm) = resolve_worldview_permission(role.as_deref(), owned.get(id).map(String::as_str)) else {
                    continue;
                };
                if let Value::Object(ref mut m) = item { m.insert("myPermission".into(), json!(perm)); }
                out.push(item);
            }
            Ok(json!({ "worldviews": out }))
        })
    })
}

async fn worldview_detail_payload(
    client: &PgRwClient<'_>, worldview: Value, wv_id: &str, perm: &str,
) -> Result<Value, PgRwError> {
    let char_rows = client.query(LIST_CHARACTERS_SQL, &[&wv_id]).await.map_err(map_pg_err)?;
    let characters: Vec<Value> = char_rows
        .into_iter()
        .map(|r| {
            Ok(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "worldviewId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "name": r.try_get::<_, String>(2).map_err(decode_err)?,
                "roleTitle": r.try_get::<_, String>(3).map_err(decode_err)?,
                "faction": r.try_get::<_, String>(4).map_err(decode_err)?,
                "description": r.try_get::<_, String>(5).map_err(decode_err)?,
                "revision": r.try_get::<_, i32>(6).map_err(decode_err)?,
                "createdBy": r.try_get::<_, String>(7).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(8).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(9).map_err(decode_err)?,
            }))
        })
        .collect::<Result<Vec<_>, PgRwError>>()?;
    let link_rows = client.query(LIST_LINKS_SQL, &[&wv_id]).await.map_err(map_pg_err)?;
    let links: Vec<Value> = link_rows
        .into_iter()
        .map(|r| {
            Ok(json!({
                "worldviewId": r.try_get::<_, String>(0).map_err(decode_err)?,
                "workId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "workTitle": r.try_get::<_, String>(2).map_err(decode_err)?,
                "permission": r.try_get::<_, String>(3).map_err(decode_err)?,
                "linkedBy": r.try_get::<_, String>(4).map_err(decode_err)?,
                "linkedAt": r.try_get::<_, String>(5).map_err(decode_err)?,
            }))
        })
        .collect::<Result<Vec<_>, PgRwError>>()?;
    let changes = load_changes_ro(client, wv_id, None).await?;
    Ok(json!({
        "worldview": worldview,
        "myPermission": perm,
        "characters": characters,
        "links": links,
        "changes": changes,
    }))
}

fn work_scoped_permission(role: Option<&str>, is_owner: bool, link_perm: &str) -> Option<&'static str> {
    resolve_worldview_permission(role, is_owner.then_some(link_perm))
}

pub fn list_worldviews_by_work(pool: &PgRwPool, actor_id: &str, work_id: &str) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let work = trim_bounded(work_id, 1, 160)?;
    pool.with_query_client(|client| Box::pin(async move {
        if client.query_opt(SELECT_ACTIVE_USER_RO_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
            return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
        }
        let owner_row = client.query_opt(SELECT_WORK_OWNER_SQL, &[&work]).await.map_err(map_pg_err)?
            .ok_or_else(|| PgRwError::NotFound("작품을 찾을 수 없습니다.".into()))?;
        let owner: String = owner_row.try_get(0).map_err(decode_err)?;
        let rows = client.query(LIST_WORLDVIEWS_BY_WORK_SQL, &[&work, &actor]).await.map_err(map_pg_err)?;
        let mut worldviews = Vec::new();
        for row in rows {
            let role: Option<String> = row.try_get(9).map_err(decode_err)?;
            let link_perm: String = row.try_get(8).map_err(decode_err)?;
            let current_owner: String = row.try_get(10).map_err(decode_err)?;
            let Some(perm) = work_scoped_permission(role.as_deref(), current_owner == actor, &link_perm) else { continue; };
            let id: String = row.try_get(0).map_err(decode_err)?;
            worldviews.push(worldview_detail_payload(&client, worldview_from_row(&row)?, &id, perm).await?);
        }
        if owner != actor && worldviews.is_empty() {
            return Err(PgRwError::NotFound("작품을 찾을 수 없습니다.".into()));
        }
        Ok(json!({ "worldviews": worldviews }))
    }))
}

pub fn get_worldview_detail(
    pool: &PgRwPool,
    actor_id: &str,
    org_id: &str,
    worldview_id: &str,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let org = trim_bounded(org_id, 1, 160)?;
    let wv_id = trim_bounded(worldview_id, 1, 160)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            if client.query_opt(SELECT_ACTIVE_USER_RO_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let (_, perm) = load_effective_ro(&client, &actor, &org, &wv_id).await?;
            let row = client
                .query_opt(SELECT_WORLDVIEW_RO_SQL, &[&wv_id, &org])
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::NotFound(WORLDVIEW_NOT_FOUND_MSG.into()))?;
            let worldview = worldview_from_row(&row)?;
            worldview_detail_payload(&client, worldview, &wv_id, perm).await
        })
    })
}

pub fn list_worldview_changes(
    pool: &PgRwPool,
    actor_id: &str,
    org_id: &str,
    worldview_id: &str,
    since_iso: Option<&str>,
) -> Result<Value, PgRwError> {
    let actor = trim_bounded(actor_id, 1, 160)?;
    let org = trim_bounded(org_id, 1, 160)?;
    let wv_id = trim_bounded(worldview_id, 1, 160)?;
    let since = match since_iso {
        Some(raw) => {
            if parse_iso8601_ms(raw).is_none() {
                return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
            }
            Some(raw.to_string())
        }
        None => None,
    };
    pool.with_query_client(|client| {
        Box::pin(async move {
            if client.query_opt(SELECT_ACTIVE_USER_RO_SQL, &[&actor]).await.map_err(map_pg_err)?.is_none() {
                return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
            }
            let _ = load_effective_ro(&client, &actor, &org, &wv_id).await?;
            let changes = load_changes_ro(&client, &wv_id, since.as_deref()).await?;
            Ok(json!({ "changes": changes }))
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
        SELECT_ACTIVE_USER_RO_SQL, SELECT_ORG_ROLE_SQL, SELECT_OWNED_WORK_PERM_SQL,
        SELECT_OWNED_WORK_PERMS_SQL, LIST_WORLDVIEWS_ALL_SQL, LIST_WORLDVIEWS_LINKED_SQL,
        SELECT_WORLDVIEW_RO_SQL, LIST_CHARACTERS_SQL, LIST_LINKS_SQL, LIST_CHANGES_SQL,
        SELECT_WORK_OWNER_SQL, LIST_WORLDVIEWS_BY_WORK_SQL,
    ];

    #[test]
    fn read_only_sql_hygiene_zero_ddl_lock_free_and_placeholders() {
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
            assert_sequential_placeholders(sql);
            let lower = sql.to_ascii_lowercase();
            assert!(!lower.contains("password") && !lower.contains("email") && !lower.contains("token"));
        }
    }

    #[test]
    fn work_scoped_permissions_never_grant_another_work_link() {
        assert_eq!(work_scoped_permission(Some("guest"), false, "approve"), None);
        assert_eq!(work_scoped_permission(None, false, "approve"), None);
        assert_eq!(work_scoped_permission(Some("member"), false, "approve"), Some("read"));
        assert_eq!(work_scoped_permission(Some("guest"), true, "edit"), Some("edit"));
        assert_eq!(work_scoped_permission(Some("manager"), true, "read"), Some("edit"));
        assert_eq!(work_scoped_permission(None, true, "invalid"), None);
    }

    #[test]
    fn permission_resolution_and_canonical_digest() {
        assert_eq!(resolve_worldview_permission(Some("member"), Some("approve")), Some("approve"));
        assert_eq!(resolve_worldview_permission(Some("guest"), None), None);
        assert_eq!(resolve_worldview_permission(Some("manager"), Some("read")), Some("edit"));
        assert_eq!(canonical_digest_hex(&json!({"b": 1, "a": 2})), canonical_digest_hex(&json!({"a": 2, "b": 1})));
    }
}
