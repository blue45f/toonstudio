#![forbid(unsafe_code)]
//! 회차 검수 음성 해설(`0113`, 4개 라우트 + 만료 정리) PostgreSQL 17 직접 저장소.
//!
//! - 정본 스키마: `0113_production_episode_voice_commentary.sql`.
//! - 트리거(`production_episode_voice_commentary_guard`) 준수:
//!   - `INSERT` 시 `"deletedAt"`, `"deleteOperationId"`는 항상 `NULL`.
//!   - 하드 `DELETE` 금지; 삭제와 만료 회수는 `"deletedAt"`, `"deleteOperationId"`만 바꾸는 소프트 삭제다.
//!   - 만료 회수는 `FOR UPDATE SKIP LOCKED`로 동시 워커 충돌을 피한다.
//! - 보안 경계: `to_public_json` 및 `Debug` 출력에서 `objectPath`, `objectReference`,
//!   `providerId`, `requestHash`, `operationId`, `deleteOperationId`를 절대 노출하지 않는다.

use std::fmt;

use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::{constant_time_eq, format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const OBJECT_CONTRACT_VERSION: &str = "toonspectrum.private-object-storage.v2";
pub const MAX_VOICE_BYTES: i32 = 5_242_880;
pub const MAX_RETENTION_DAYS: u64 = 30;
pub const ALLOWED_AUDIO_TYPES: [&str; 5] = [
    "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav",
];

const UNAVAILABLE_MSG: &str = "음성 해설 저장소를 사용할 수 없어요.";
const NOT_FOUND_MSG: &str = "음성 해설 트랙을 찾을 수 없어요.";
const FORBIDDEN_MSG: &str = "음성 해설 접근 권한이 없어요.";
const INVALID_SOURCE_MSG: &str = "프로젝트에 등록된 회차가 아니에요.";
const BAD_REQ_MSG: &str = "음성 해설 요청 값이 올바르지 않아요.";

const SELECT_PROJECT_SHARE_SQL: &str = r#"SELECT "workId"::text, aggregate FROM public.production_project WHERE id = $1::text FOR SHARE"#;
const SELECT_PROJECT_RO_SQL: &str = r#"SELECT "workId"::text, aggregate FROM public.production_project WHERE id = $1::text LIMIT 1"#;
const SELECT_ACCESS_DETAILS_RO_SQL: &str = r#"SELECT u.status::text, w."userId"::text, c.role::text, c.status::text
FROM public.creator_work w
LEFT JOIN public."user" u ON u.id = $2::text AND u."deletedAt" IS NULL AND u."mergedIntoUserId" IS NULL
LEFT JOIN public.creator_work_collaborator c ON c."workId" = w.id AND c."userId" = $2::text
WHERE w.id = $1::text AND w."deletedAt" IS NULL
LIMIT 1"#;
const SELECT_ACCESS_USER_SHARE_SQL: &str =
    r#"SELECT status::text FROM public."user" WHERE id = $1::text AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL FOR SHARE"#;
const SELECT_ACCESS_WORK_SHARE_SQL: &str =
    r#"SELECT "userId"::text FROM public.creator_work WHERE id = $1::text AND "deletedAt" IS NULL FOR SHARE"#;
const SELECT_ACCESS_COLLAB_SHARE_SQL: &str = r#"SELECT role::text, status::text
FROM public.creator_work_collaborator
WHERE "workId" = $1::text AND "userId" = $2::text
FOR SHARE"#;
const SELECT_PRIOR_OPERATION_LOCK_SQL: &str = r#"SELECT id::text, "projectId"::text, "episodeId"::text, "authorUserId"::text,
  track, "durationMs", "contentType"::text, "byteLength", sha256::text, "objectReference",
  "requestHash"::text, "operationId"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "deletedAt" IS NULL THEN NULL ELSE to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  "deleteOperationId"::text
FROM public.production_episode_voice_commentary
WHERE "authorUserId" = $1::text AND "operationId" = $2::text
FOR UPDATE"#;
const SELECT_TRACK_CONFLICT_LOCK_SQL: &str =
    "SELECT id::text FROM public.production_episode_voice_commentary WHERE id = $1::text FOR UPDATE";
const INSERT_COMMENTARY_SQL: &str = r#"INSERT INTO public.production_episode_voice_commentary
  (id, "projectId", "episodeId", "authorUserId", track, "durationMs", "contentType",
   "byteLength", sha256, "objectReference", "requestHash", "operationId", "createdAt", "expiresAt")
VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::integer, $7::text,
        $8::integer, $9::text, $10::jsonb, $11::text, $12::text,
        $13::text::timestamptz, $14::text::timestamptz)"#;
const LOAD_COMMENTARY_RO_SQL: &str = r#"SELECT id::text, "projectId"::text, "episodeId"::text, "authorUserId"::text,
  track, "durationMs", "contentType"::text, "byteLength", sha256::text, "objectReference",
  "requestHash"::text, "operationId"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "deletedAt" IS NULL THEN NULL ELSE to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  "deleteOperationId"::text,
  ("expiresAt" <= statement_timestamp())
FROM public.production_episode_voice_commentary
WHERE id = $1::text AND "projectId" = $2::text AND "episodeId" = $3::text
LIMIT 1"#;
const LOAD_COMMENTARY_FOR_UPDATE_SQL: &str = r#"SELECT id::text, "projectId"::text, "episodeId"::text, "authorUserId"::text,
  track, "durationMs", "contentType"::text, "byteLength", sha256::text, "objectReference",
  "requestHash"::text, "operationId"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "deletedAt" IS NULL THEN NULL ELSE to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  "deleteOperationId"::text,
  ("expiresAt" <= statement_timestamp())
FROM public.production_episode_voice_commentary
WHERE id = $1::text AND "projectId" = $2::text AND "episodeId" = $3::text
FOR UPDATE"#;
const LIST_ACTIVE_COMMENTARIES_SQL: &str = r#"SELECT id::text, "projectId"::text, "episodeId"::text, "authorUserId"::text,
  track, "durationMs", "contentType"::text, "byteLength", sha256::text, "objectReference",
  "requestHash"::text, "operationId"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "deletedAt" IS NULL THEN NULL ELSE to_char(("deletedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  "deleteOperationId"::text
FROM public.production_episode_voice_commentary
WHERE "projectId" = $1::text AND "episodeId" = $2::text
  AND "deletedAt" IS NULL AND "expiresAt" > statement_timestamp()
ORDER BY "createdAt" DESC
LIMIT 100"#;
const SOFT_DELETE_COMMENTARY_SQL: &str = r#"UPDATE public.production_episode_voice_commentary
SET "deletedAt" = statement_timestamp(), "deleteOperationId" = $4::text
WHERE id = $1::text AND "projectId" = $2::text AND "episodeId" = $3::text"#;
const CLAIM_EXPIRED_SKIP_LOCKED_SQL: &str = r#"SELECT id::text, "objectReference"
FROM public.production_episode_voice_commentary
WHERE "deletedAt" IS NULL AND "expiresAt" <= statement_timestamp()
ORDER BY "expiresAt" ASC
FOR UPDATE SKIP LOCKED
LIMIT $1::bigint"#;
const SOFT_DELETE_EXPIRED_SQL: &str = r#"UPDATE public.production_episode_voice_commentary
SET "deletedAt" = statement_timestamp(), "deleteOperationId" = $2::text
WHERE id = $1::text"#;
const COUNT_ACTIVE_OBJECT_REFS_SQL: &str = r#"SELECT count(*)::bigint
FROM public.production_episode_voice_commentary
WHERE "deletedAt" IS NULL AND "expiresAt" > statement_timestamp()
  AND "objectReference"->>'providerId' = $1::text
  AND "objectReference"->>'purpose' = $2::text
  AND "objectReference"->>'digest' = $3::text
  AND "objectReference"->>'objectPath' = $4::text"#;

#[derive(Clone, PartialEq, Eq)]
pub struct StoredVoiceObjectRef {
    pub provider_id: String,
    pub purpose: String,
    pub digest: String,
    pub object_path: String,
    pub content_type: String,
    pub byte_length: i32,
}

impl fmt::Debug for StoredVoiceObjectRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("StoredVoiceObjectRef")
            .field("provider_id", &"[REDACTED]")
            .field("purpose", &self.purpose)
            .field("digest", &self.digest)
            .field("object_path", &"[REDACTED]")
            .field("content_type", &self.content_type)
            .field("byte_length", &self.byte_length)
            .finish()
    }
}

impl StoredVoiceObjectRef {
    fn validate(&self, expected_ct: &str, expected_len: i32, expected_sha: &str) -> Result<Value, PgRwError> {
        let expected_digest = format!("sha256:{expected_sha}");
        if self.purpose != "derived"
            || self.provider_id.trim().is_empty()
            || self.object_path.trim().is_empty()
            || self.content_type != expected_ct
            || self.byte_length != expected_len
            || self.digest != expected_digest
        {
            return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
        }
        Ok(json!({
            "contractVersion": OBJECT_CONTRACT_VERSION,
            "providerId": self.provider_id,
            "purpose": self.purpose,
            "digest": self.digest,
            "objectPath": self.object_path,
            "contentType": self.content_type,
            "byteLength": self.byte_length,
        }))
    }

    fn from_json(v: &Value) -> Result<Self, PgRwError> {
        let provider_id = v["providerId"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?.to_string();
        let purpose = v["purpose"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?.to_string();
        let digest = v["digest"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?.to_string();
        let object_path = v["objectPath"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?.to_string();
        let content_type = v["contentType"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?.to_string();
        let byte_length = v["byteLength"].as_i64().ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))? as i32;
        Ok(Self { provider_id, purpose, digest, object_path, content_type, byte_length })
    }
}

#[derive(Clone)]
pub struct VoiceCommentaryRecord {
    pub id: String,
    pub project_id: String,
    pub episode_id: String,
    pub author_user_id: String,
    pub track: Value,
    pub can_delete: bool,
    pub content_type: String,
    pub byte_length: i32,
    pub sha256: String,
    pub object: StoredVoiceObjectRef,
    pub deleted_at: Option<String>,
}

impl fmt::Debug for VoiceCommentaryRecord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("VoiceCommentaryRecord")
            .field("id", &self.id)
            .field("project_id", &self.project_id)
            .field("episode_id", &self.episode_id)
            .field("can_delete", &self.can_delete)
            .field("content_type", &self.content_type)
            .field("byte_length", &self.byte_length)
            .field("object", &"[REDACTED]")
            .field("deleted_at", &self.deleted_at)
            .finish()
    }
}

impl VoiceCommentaryRecord {
    /// 클라이언트에 내려보내는 안전한 공개 JSON. `objectPath`·`providerId`·`objectReference`·`requestHash`·`operationId`를 제거한다.
    pub fn to_public_json(&self, signed_url: Option<&str>) -> Value {
        let mut track = self.track.as_object().cloned().unwrap_or_default();
        for secret_key in ["objectPath", "objectReference", "providerId", "requestHash", "operationId", "deleteOperationId"] {
            track.remove(secret_key);
        }
        let audio = if self.deleted_at.is_none() {
            signed_url.map(|u| json!({
                "kind": "server",
                "url": u,
                "mimeType": self.content_type,
                "byteSize": self.byte_length,
            }))
        } else {
            None
        };
        track.insert("audio".into(), audio.unwrap_or(Value::Null));
        json!({ "track": Value::Object(track), "canDelete": self.can_delete })
    }
}

#[derive(Clone)]
pub struct CreateVoiceCommentaryInput {
    pub project_id: String,
    pub episode_id: String,
    pub operation_id: String,
    pub track: Value,
    pub duration_ms: i32,
    pub retention_days: u64,
    pub content_type: String,
    pub byte_length: i32,
    pub sha256: String,
    pub object: StoredVoiceObjectRef,
}

#[derive(Debug, Clone)]
pub struct VoiceCreateResult {
    pub record: VoiceCommentaryRecord,
    pub replayed: bool,
}

#[derive(Debug, Clone)]
pub struct VoiceDeleteResult {
    pub record: VoiceCommentaryRecord,
    pub delete_object: bool,
    pub replayed: bool,
}

#[derive(Debug, Clone)]
pub struct ExpiredClaimItem {
    pub object: StoredVoiceObjectRef,
    pub delete_object: bool,
}

#[derive(Debug, Clone, Copy)]
struct CollabAuthority {
    view: bool,
    comment: bool,
    manage_members: bool,
}

fn resolve_authority(actor: &str, owner: &str, role: Option<&str>, status: Option<&str>) -> CollabAuthority {
    if actor == owner {
        return CollabAuthority { view: true, comment: true, manage_members: true };
    }
    if status != Some("active") {
        return CollabAuthority { view: false, comment: false, manage_members: false };
    }
    match role {
        Some("admin") => CollabAuthority { view: true, comment: true, manage_members: true },
        Some("editor" | "commenter") => CollabAuthority { view: true, comment: true, manage_members: false },
        Some("viewer") => CollabAuthority { view: true, comment: false, manage_members: false },
        _ => CollabAuthority { view: false, comment: false, manage_members: false },
    }
}

fn map_pg_err(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db) = err.as_db_error() {
        return match db.code().code() {
            "22P02" | "23514" => PgRwError::BadRequest(BAD_REQ_MSG.into()),
            "23505" => PgRwError::Conflict {
                code: Some("production_voice_commentary_conflict".into()),
                message: "같은 음성 해설 트랙 또는 작업 ID가 이미 존재해요.".into(),
                details: None,
            },
            _ => PgRwError::Unavailable(redact_pg_error_text(UNAVAILABLE_MSG, "")),
        };
    }
    PgRwError::Unavailable(redact_pg_error_text(&err.to_string(), ""))
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

fn is_lower_hex_64(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn canonical_request_hash(value: &Value) -> String {
    fn sort_deep(v: &Value) -> Value {
        match v {
            Value::Array(arr) => Value::Array(arr.iter().map(sort_deep).collect()),
            Value::Object(map) => {
                let mut keys: Vec<&String> = map.keys().collect();
                keys.sort();
                let mut out = serde_json::Map::with_capacity(map.len());
                for k in keys { out.insert(k.clone(), sort_deep(&map[k])); }
                Value::Object(out)
            }
            other => other.clone(),
        }
    }
    let text = serde_json::to_string(&sort_deep(value)).unwrap_or_default();
    sha256_hex(text.as_bytes())
}

fn assert_episode_exists(aggregate: &Value, episode_id: &str) -> Result<(), PgRwError> {
    let found = aggregate["episodes"]
        .as_array()
        .is_some_and(|eps| eps.iter().any(|e| e["episodeId"].as_str() == Some(episode_id)));
    if !found {
        return Err(PgRwError::BadRequest(INVALID_SOURCE_MSG.into()));
    }
    Ok(())
}

fn record_from_row(row: &Row, actor: &str, manage_members: bool) -> Result<(VoiceCommentaryRecord, String), PgRwError> {
    let author_id: String = row.try_get(3).map_err(decode_err)?;
    let obj_val: Value = row.try_get(9).map_err(decode_err)?;
    let req_hash: String = row.try_get(10).map_err(decode_err)?;
    let record = VoiceCommentaryRecord {
        id: row.try_get(0).map_err(decode_err)?,
        project_id: row.try_get(1).map_err(decode_err)?,
        episode_id: row.try_get(2).map_err(decode_err)?,
        can_delete: author_id == actor || manage_members,
        author_user_id: author_id,
        track: row.try_get(4).map_err(decode_err)?,
        content_type: row.try_get(6).map_err(decode_err)?,
        byte_length: row.try_get(7).map_err(decode_err)?,
        sha256: row.try_get(8).map_err(decode_err)?,
        object: StoredVoiceObjectRef::from_json(&obj_val)?,
        deleted_at: row.try_get(14).map_err(decode_err)?,
    };
    Ok((record, req_hash))
}

async fn count_active_refs_tx(
    client: &PgRwClient<'_>,
    obj: &StoredVoiceObjectRef,
) -> Result<i64, PgRwError> {
    client
        .query_opt(
            COUNT_ACTIVE_OBJECT_REFS_SQL,
            &[&obj.provider_id, &obj.purpose, &obj.digest, &obj.object_path],
        )
        .await
        .map_err(map_pg_err)?
        .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?
        .try_get(0)
        .map_err(decode_err)
}

pub fn authorize_create(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
    episode_id: &str,
    track_episode_id: &str,
) -> Result<(), PgRwError> {
    if track_episode_id != episode_id {
        return Err(PgRwError::BadRequest(INVALID_SOURCE_MSG.into()));
    }
    let (actor, pid, eid) = (actor_id.to_string(), project_id.to_string(), episode_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let proj = client.query_opt(SELECT_PROJECT_RO_SQL, &[&pid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let work_id: String = proj.try_get(0).map_err(decode_err)?;
            let aggregate: Value = proj.try_get(1).map_err(decode_err)?;
            let acc = client.query_opt(SELECT_ACCESS_DETAILS_RO_SQL, &[&work_id, &actor]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?;
            let user_status: Option<String> = acc.try_get(0).map_err(decode_err)?;
            let owner_id: String = acc.try_get(1).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(3).map_err(decode_err)?;
            if user_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into()));
            }
            let auth = resolve_authority(&actor, &owner_id, role.as_deref(), status.as_deref());
            if !auth.comment {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into()));
            }
            assert_episode_exists(&aggregate, &eid)
        })
    })
}

pub fn create_voice_commentary(
    pool: &PgRwPool,
    actor_id: &str,
    input: CreateVoiceCommentaryInput,
) -> Result<VoiceCreateResult, PgRwError> {
    if !ALLOWED_AUDIO_TYPES.contains(&input.content_type.as_str())
        || !(1..=MAX_VOICE_BYTES).contains(&input.byte_length)
        || !(1..=MAX_RETENTION_DAYS).contains(&input.retention_days)
        || !(0..=86_400_000).contains(&input.duration_ms)
        || !is_lower_hex_64(&input.sha256)
        || input.operation_id.trim().is_empty()
    {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let track_id = input.track["id"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::BadRequest(BAD_REQ_MSG.into()))?.to_string();
    if input.track["episodeId"].as_str() != Some(input.episode_id.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_SOURCE_MSG.into()));
    }
    let obj_json = input.object.validate(&input.content_type, input.byte_length, &input.sha256)?;
    let req_hash = canonical_request_hash(&json!({
        "projectId": input.project_id,
        "episodeId": input.episode_id,
        "track": input.track,
        "retentionDays": input.retention_days,
        "contentType": input.content_type,
        "byteLength": input.byte_length,
        "sha256": input.sha256,
        "object": obj_json,
    }));
    let actor = actor_id.to_string();
    let now_ms = unix_timestamp_ms();
    let created_iso = format_iso8601_utc(now_ms);
    let expires_iso = format_iso8601_utc(now_ms.saturating_add(input.retention_days * 86_400_000));

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let work_id: String = tx.query_opt(SELECT_PROJECT_RO_SQL, &[&input.project_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?.try_get(0).map_err(decode_err)?;
            let user_status: String = tx.query_opt(SELECT_ACCESS_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?.try_get(0).map_err(decode_err)?;
            if user_status != "active" { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into())); }
            let owner_id: String = tx.query_opt(SELECT_ACCESS_WORK_SHARE_SQL, &[&work_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?.try_get(0).map_err(decode_err)?;
            let collab = tx.query_opt(SELECT_ACCESS_COLLAB_SHARE_SQL, &[&work_id, &actor]).await.map_err(map_pg_err)?;
            let (role, status) = match collab {
                Some(r) => (Some(r.try_get::<_, String>(0).map_err(decode_err)?), Some(r.try_get::<_, String>(1).map_err(decode_err)?)),
                None => (None, None),
            };
            let auth = resolve_authority(&actor, &owner_id, role.as_deref(), status.as_deref());
            if !auth.comment { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into())); }
            let proj = tx.query_opt(SELECT_PROJECT_SHARE_SQL, &[&input.project_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let aggregate: Value = proj.try_get(1).map_err(decode_err)?;
            assert_episode_exists(&aggregate, &input.episode_id)?;

            if let Some(prior) = tx.query_opt(SELECT_PRIOR_OPERATION_LOCK_SQL, &[&actor, &input.operation_id]).await.map_err(map_pg_err)? {
                let (record, stored_hash) = record_from_row(&prior, &actor, auth.manage_members)?;
                if !constant_time_eq(stored_hash.as_bytes(), req_hash.as_bytes()) {
                    return Err(PgRwError::Conflict {
                        code: Some("production_voice_commentary_idempotency".into()),
                        message: "동일한 operationId로 다른 요청을 보낼 수 없어요.".into(),
                        details: None,
                    });
                }
                return Ok(VoiceCreateResult { record, replayed: true });
            }
            if tx.query_opt(SELECT_TRACK_CONFLICT_LOCK_SQL, &[&track_id]).await.map_err(map_pg_err)?.is_some() {
                return Err(PgRwError::Conflict {
                    code: Some("production_voice_commentary_conflict".into()),
                    message: "같은 트랙 ID가 이미 존재해요.".into(),
                    details: None,
                });
            }
            let params: [&(dyn ToSql + Sync); 14] = [
                &track_id, &input.project_id, &input.episode_id, &actor, &input.track,
                &input.duration_ms, &input.content_type, &input.byte_length, &input.sha256,
                &obj_json, &req_hash, &input.operation_id, &created_iso, &expires_iso,
            ];
            tx.execute(INSERT_COMMENTARY_SQL, &params).await.map_err(map_pg_err)?;
            let inserted = tx.query_one(LOAD_COMMENTARY_RO_SQL, &[&track_id, &input.project_id, &input.episode_id]).await.map_err(map_pg_err)?;
            let (record, _) = record_from_row(&inserted, &actor, auth.manage_members)?;
            Ok(VoiceCreateResult { record, replayed: false })
        })
    })
}

pub fn list_voice_commentaries(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
    episode_id: &str,
) -> Result<Vec<VoiceCommentaryRecord>, PgRwError> {
    let (actor, pid, eid) = (actor_id.to_string(), project_id.to_string(), episode_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let proj = client.query_opt(SELECT_PROJECT_RO_SQL, &[&pid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let work_id: String = proj.try_get(0).map_err(decode_err)?;
            let aggregate: Value = proj.try_get(1).map_err(decode_err)?;
            let acc = client.query_opt(SELECT_ACCESS_DETAILS_RO_SQL, &[&work_id, &actor]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?;
            if acc.try_get::<_, Option<String>>(0).map_err(decode_err)?.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into()));
            }
            let owner_id: String = acc.try_get(1).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(3).map_err(decode_err)?;
            let auth = resolve_authority(&actor, &owner_id, role.as_deref(), status.as_deref());
            if !auth.view { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into())); }
            assert_episode_exists(&aggregate, &eid)?;
            let rows = client.query(LIST_ACTIVE_COMMENTARIES_SQL, &[&pid, &eid]).await.map_err(map_pg_err)?;
            rows.iter()
                .map(|r| record_from_row(r, &actor, auth.manage_members).map(|(rec, _)| rec))
                .collect()
        })
    })
}

pub fn read_voice_commentary(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
    episode_id: &str,
    track_id: &str,
) -> Result<VoiceCommentaryRecord, PgRwError> {
    let (actor, pid, eid, tid) = (actor_id.to_string(), project_id.to_string(), episode_id.to_string(), track_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let proj = client.query_opt(SELECT_PROJECT_RO_SQL, &[&pid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let work_id: String = proj.try_get(0).map_err(decode_err)?;
            let acc = client.query_opt(SELECT_ACCESS_DETAILS_RO_SQL, &[&work_id, &actor]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?;
            if acc.try_get::<_, Option<String>>(0).map_err(decode_err)?.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into()));
            }
            let owner_id: String = acc.try_get(1).map_err(decode_err)?;
            let role: Option<String> = acc.try_get(2).map_err(decode_err)?;
            let status: Option<String> = acc.try_get(3).map_err(decode_err)?;
            let auth = resolve_authority(&actor, &owner_id, role.as_deref(), status.as_deref());
            if !auth.view { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into())); }
            let row = client.query_opt(LOAD_COMMENTARY_RO_SQL, &[&tid, &pid, &eid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let expired: bool = row.try_get(16).map_err(decode_err)?;
            let (record, _) = record_from_row(&row, &actor, auth.manage_members)?;
            if record.deleted_at.is_some() || expired {
                return Err(PgRwError::NotFound(NOT_FOUND_MSG.into()));
            }
            Ok(record)
        })
    })
}

pub fn delete_voice_commentary(
    pool: &PgRwPool,
    actor_id: &str,
    project_id: &str,
    episode_id: &str,
    track_id: &str,
    operation_id: &str,
    expected_sha256: &str,
) -> Result<VoiceDeleteResult, PgRwError> {
    if operation_id.trim().is_empty() || !is_lower_hex_64(expected_sha256) {
        return Err(PgRwError::BadRequest(BAD_REQ_MSG.into()));
    }
    let (actor, pid, eid, tid, op_id, exp_sha) = (
        actor_id.to_string(), project_id.to_string(), episode_id.to_string(),
        track_id.to_string(), operation_id.to_string(), expected_sha256.to_string(),
    );
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let work_id: String = tx.query_opt(SELECT_PROJECT_RO_SQL, &[&pid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?.try_get(0).map_err(decode_err)?;
            let user_status: String = tx.query_opt(SELECT_ACCESS_USER_SHARE_SQL, &[&actor]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?.try_get(0).map_err(decode_err)?;
            if user_status != "active" { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into())); }
            let owner_id: String = tx.query_opt(SELECT_ACCESS_WORK_SHARE_SQL, &[&work_id]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.into()))?.try_get(0).map_err(decode_err)?;
            let collab = tx.query_opt(SELECT_ACCESS_COLLAB_SHARE_SQL, &[&work_id, &actor]).await.map_err(map_pg_err)?;
            let (role, status) = match collab {
                Some(r) => (Some(r.try_get::<_, String>(0).map_err(decode_err)?), Some(r.try_get::<_, String>(1).map_err(decode_err)?)),
                None => (None, None),
            };
            let auth = resolve_authority(&actor, &owner_id, role.as_deref(), status.as_deref());
            if !auth.view { return Err(PgRwError::Forbidden(FORBIDDEN_MSG.into())); }
            let _ = tx.query_opt(SELECT_PROJECT_SHARE_SQL, &[&pid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;

            let row = tx.query_opt(LOAD_COMMENTARY_FOR_UPDATE_SQL, &[&tid, &pid, &eid]).await.map_err(map_pg_err)?.ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let delete_op_existing: Option<String> = row.try_get(15).map_err(decode_err)?;
            let (record, _) = record_from_row(&row, &actor, auth.manage_members)?;
            if record.author_user_id != actor && !auth.manage_members {
                return Err(PgRwError::Forbidden("작성자 또는 관리자만 음성 해설을 삭제할 수 있어요.".into()));
            }
            if !constant_time_eq(record.sha256.as_bytes(), exp_sha.as_bytes()) {
                return Err(PgRwError::Conflict {
                    code: Some("production_voice_commentary_conflict".into()),
                    message: "음성 해설 해시가 일치하지 않아요.".into(),
                    details: None,
                });
            }
            if record.deleted_at.is_some() {
                if delete_op_existing.as_deref() != Some(op_id.as_str()) {
                    return Err(PgRwError::Conflict {
                        code: Some("production_voice_commentary_conflict".into()),
                        message: "이미 다른 삭제 요청으로 삭제된 트랙이에요.".into(),
                        details: None,
                    });
                }
                let refs = count_active_refs_tx(&PgRwClient::Tx(tx), &record.object).await?;
                return Ok(VoiceDeleteResult { record, delete_object: refs == 0, replayed: true });
            }
            tx.execute(SOFT_DELETE_COMMENTARY_SQL, &[&tid, &pid, &eid, &op_id]).await.map_err(map_pg_err)?;
            let updated = tx.query_one(LOAD_COMMENTARY_RO_SQL, &[&tid, &pid, &eid]).await.map_err(map_pg_err)?;
            let (next_rec, _) = record_from_row(&updated, &actor, auth.manage_members)?;
            let refs = count_active_refs_tx(&PgRwClient::Tx(tx), &next_rec.object).await?;
            Ok(VoiceDeleteResult { record: next_rec, delete_object: refs == 0, replayed: false })
        })
    })
}

pub fn claim_expired_voice_commentaries(pool: &PgRwPool, limit: i64) -> Result<Vec<ExpiredClaimItem>, PgRwError> {
    let bounded = limit.clamp(1, 100);
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let rows = tx.query(CLAIM_EXPIRED_SKIP_LOCKED_SQL, &[&bounded]).await.map_err(map_pg_err)?;
            let mut out = Vec::with_capacity(rows.len());
            for row in rows {
                let id: String = row.try_get(0).map_err(decode_err)?;
                let obj_val: Value = row.try_get(1).map_err(decode_err)?;
                let delete_op = format!("retention:{id}");
                tx.execute(SOFT_DELETE_EXPIRED_SQL, &[&id, &delete_op]).await.map_err(map_pg_err)?;
                let object = StoredVoiceObjectRef::from_json(&obj_val)?;
                let refs = count_active_refs_tx(&PgRwClient::Tx(tx), &object).await?;
                out.push(ExpiredClaimItem { object, delete_object: refs == 0 });
            }
            Ok(out)
        })
    })
}

pub fn is_object_referenced(pool: &PgRwPool, object: &StoredVoiceObjectRef) -> Result<bool, PgRwError> {
    let obj = object.clone();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let count: i64 = client
                .query_opt(
                    COUNT_ACTIVE_OBJECT_REFS_SQL,
                    &[&obj.provider_id, &obj.purpose, &obj.digest, &obj.object_path],
                )
                .await
                .map_err(map_pg_err)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_MSG.into()))?
                .try_get(0)
                .map_err(decode_err)?;
            Ok(count > 0)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const READ_ONLY_SQL: &[&str] = &[
        SELECT_PROJECT_RO_SQL, SELECT_ACCESS_DETAILS_RO_SQL, LOAD_COMMENTARY_RO_SQL,
        LIST_ACTIVE_COMMENTARIES_SQL, COUNT_ACTIVE_OBJECT_REFS_SQL,
    ];
    const WRITE_SQL: &[&str] = &[
        SELECT_PROJECT_SHARE_SQL, SELECT_ACCESS_USER_SHARE_SQL, SELECT_ACCESS_WORK_SHARE_SQL,
        SELECT_ACCESS_COLLAB_SHARE_SQL, SELECT_PRIOR_OPERATION_LOCK_SQL, SELECT_TRACK_CONFLICT_LOCK_SQL,
        INSERT_COMMENTARY_SQL, LOAD_COMMENTARY_FOR_UPDATE_SQL, SOFT_DELETE_COMMENTARY_SQL,
        CLAIM_EXPIRED_SKIP_LOCKED_SQL, SOFT_DELETE_EXPIRED_SQL,
    ];

    fn assert_sequential_placeholders(sql: &str) {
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

    #[test]
    fn sql_hygiene_trigger_safe_soft_delete_skip_locked_and_placeholders() {
        let forbidden_ddl = ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP TRIGGER", "TRUNCATE", "REVOKE ", "GRANT "];
        for sql in READ_ONLY_SQL.iter().chain(WRITE_SQL.iter()) {
            let up = sql.to_ascii_uppercase();
            for pat in forbidden_ddl { assert!(!up.contains(pat), "DDL {pat} found in {sql}"); }
            assert!(!up.contains("DELETE FROM"), "hard DELETE violates 0113 trigger: {sql}");
            assert_sequential_placeholders(sql);
        }
        let ro_forbidden = ["FOR UPDATE", "FOR SHARE", "PG_ADVISORY_XACT_LOCK", "INSERT ", "UPDATE ", "DELETE "];
        for sql in READ_ONLY_SQL {
            let up = sql.to_ascii_uppercase();
            for pat in ro_forbidden { assert!(!up.contains(pat), "RO query contains {pat}: {sql}"); }
        }
        assert!(CLAIM_EXPIRED_SKIP_LOCKED_SQL.contains("FOR UPDATE SKIP LOCKED"));
        assert!(SOFT_DELETE_COMMENTARY_SQL.contains(r#""deletedAt" = statement_timestamp()"#));
        assert!(SOFT_DELETE_COMMENTARY_SQL.contains(r#""deleteOperationId" = $4::text"#));
    }

    #[test]
    fn secret_and_object_path_omitted_from_debug_and_public_json() {
        let sha = "a".repeat(64);
        let obj = StoredVoiceObjectRef {
            provider_id: "private-r2-prod".into(),
            purpose: "derived".into(),
            digest: format!("sha256:{sha}"),
            object_path: "voice/secret-bucket/internal-key.webm".into(),
            content_type: "audio/webm".into(),
            byte_length: 128,
        };
        assert!(obj.validate("audio/webm", 128, &sha).is_ok());
        assert_eq!(obj.validate("audio/webm", 128, &sha).unwrap()["contractVersion"], OBJECT_CONTRACT_VERSION);
        let rec = VoiceCommentaryRecord {
            id: "trk-1".into(), project_id: "p1".into(), episode_id: "e1".into(), author_user_id: "u1".into(),
            track: json!({ "version": 1, "id": "trk-1", "episodeId": "e1", "objectPath": "leak", "providerId": "leak" }),
            can_delete: true, content_type: "audio/webm".into(), byte_length: 128, sha256: sha,
            object: obj, deleted_at: None,
        };
        let dbg = format!("{rec:?}");
        assert!(!dbg.contains("internal-key.webm") && !dbg.contains("private-r2-prod"));
        let pub_json = rec.to_public_json(Some("https://signed.example/play")).to_string();
        assert!(!pub_json.contains("objectPath") && !pub_json.contains("providerId") && !pub_json.contains("internal-key.webm"));
    }
}
