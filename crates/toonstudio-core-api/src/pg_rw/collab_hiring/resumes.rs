#![forbid(unsafe_code)]
//! 창작자 채용 이력서·버전·지원 제출·스냅샷 PostgreSQL 17 직접 읽기/쓰기 모듈 (7개 엔드포인트).
//! - 런타임 DDL 0건: 모든 트랜잭션은 `creator_hiring_require_ready()` 실패 시 fail-closed(503).
//! - 이력서 버전(`creator_hiring_resume_version`)은 불변(INSERT 전용), 삭제 시 DB 트리거가 스냅샷 본문을 익명화한다.

use std::collections::{BTreeMap, HashSet};

use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{sha256_hex, write_uuid_v4_bytes};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const SUBMISSION_CONSENT_REVISION: &str = "2026-09-20";
const MAX_RESUMES_PER_USER: i32 = 30;
const MAX_VERSIONS_PER_RESUME: i32 = 100;
const MAX_APPLICATIONS_PER_POST: i32 = 200;
const MAX_SNAPSHOTS_PER_USER_POST: i32 = 100;
const STORE_UNAVAILABLE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";

const HIRING_ROLES: &[&str] = &["story", "storyboard", "lineart", "flats", "color", "background", "scene3d", "effects", "lettering", "review", "localization", "producer", "assistant"];
const HIRING_TOOLS: &[&str] = &["Clip Studio Paint", "Photoshop", "Procreate", "Blender", "SketchUp", "ToonStudio", "Illustrator", "Krita", "After Effects", "Excel", "Google Docs", "기타"];
const HIRING_FORMATS: &[&str] = &["PSD", "PSB", "CLIP", "PNG", "JPEG", "TIFF", "WEBP", "SVG", "PDF", "BLEND", "GLB", "FBX", "TXT", "DOCX", "기타"];

const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const REQUIRE_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
const REQUIRE_ACTIVE_USER_SQL: &str = r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
const LOCK_POST_SQL: &str = r#"SELECT id, "userId", version, status, hidden, ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
const CHECK_CURRENT_OPEN_SQL: &str = r#"SELECT status, hidden, ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL"#;
const SELECT_RECEIPT_SQL: &str = "SELECT request_digest, result FROM creator_hiring_receipt WHERE actor_id = $1::text AND action = $2::text AND mutation_id = $3::text";
const INSERT_RECEIPT_SQL: &str = "INSERT INTO creator_hiring_receipt (actor_id, action, mutation_id, request_digest, result) VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb)";

const LIST_RESUMES_SQL: &str = r#"SELECT v.id, v.resume_id, v.revision, v.content, to_char((v.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), r.title, to_char((r.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (r.source_invalidated_at IS NOT NULL) FROM creator_hiring_resume r JOIN creator_hiring_resume_version v ON v.resume_id = r.id AND v.revision = r.revision WHERE r.user_id = $1::text ORDER BY r.updated_at DESC, r.id LIMIT 30"#;
const LOCK_OWN_RESUME_SQL: &str = "SELECT id, revision FROM creator_hiring_resume WHERE id = $1::text AND user_id = $2::text FOR UPDATE";
const LIST_VERSIONS_SQL: &str = r#"SELECT id, resume_id, revision, content, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_resume_version WHERE resume_id = $1::text ORDER BY revision DESC LIMIT 100"#;
const COUNT_RESUMES_SQL: &str = "SELECT count(*)::int4 FROM creator_hiring_resume WHERE user_id = $1::text";
const INSERT_RESUME_SQL: &str = "INSERT INTO creator_hiring_resume (id, user_id, title, revision) VALUES ($1::text, $2::text, $3::text, 1)";
const UPDATE_RESUME_SQL: &str = "UPDATE creator_hiring_resume SET title = $2::text, revision = revision + 1, updated_at = now() WHERE id = $1::text";
const INSERT_VERSION_SQL: &str = "INSERT INTO creator_hiring_resume_version (id, resume_id, revision, content) VALUES ($1::text, $2::text, $3::int4, $4::jsonb)";
// BEFORE DELETE DB 트리거가 제출된 스냅샷의 resume_payload를 먼저 익명화하고 redacted_at을 기록한다.
const DELETE_RESUME_SQL: &str = "DELETE FROM creator_hiring_resume WHERE id = $1::text AND user_id = $2::text";

const LOCK_SUBMIT_VERSION_SQL: &str = "SELECT v.id, v.resume_id, v.revision, v.content FROM creator_hiring_resume_version v JOIN creator_hiring_resume r ON r.id = v.resume_id WHERE v.id = $1::text AND r.user_id = $2::text AND r.source_invalidated_at IS NULL FOR UPDATE OF r";
const SELECT_EXISTING_APP_STATUS_SQL: &str = r#"SELECT status FROM creator_collab_application WHERE "postId" = $1::text AND "userId" = $2::text"#;
const COUNT_ACTIVE_APPS_SQL: &str = r#"SELECT count(*)::int4 FROM creator_collab_application WHERE "postId" = $1::text AND status <> 'withdrawn'"#;
const COUNT_SNAPSHOT_HISTORY_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_application_snapshot s JOIN creator_collab_application a ON a.id = s.application_id WHERE a."postId" = $1::text AND a."userId" = $2::text"#;
const UPSERT_APPLICATION_SQL: &str = r#"INSERT INTO creator_collab_application (id, "postId", "userId", message, contact, "portfolioUrl") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, '') ON CONFLICT ("postId", "userId") DO UPDATE SET message = EXCLUDED.message, contact = EXCLUDED.contact, "portfolioUrl" = '', status = 'submitted', "createdAt" = now(), "updatedAt" = now() WHERE creator_collab_application.status = 'withdrawn' RETURNING id"#;
const INSERT_SNAPSHOT_SQL: &str = "INSERT INTO creator_hiring_application_snapshot (id, application_id, resume_version_id, owner_id, resume_revision, resume_payload, consent_revision) VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::jsonb, $7::text)";
const SELECT_APP_FOR_SNAPSHOTS_SQL: &str = r#"SELECT a."userId" FROM creator_collab_application a JOIN "user" u ON u.id = a."userId" AND u.status = 'active' WHERE a.id = $1::text AND a."postId" = $2::text"#;
const LIST_SNAPSHOTS_SQL: &str = r#"SELECT id, application_id, resume_version_id, resume_revision, resume_payload, to_char((submitted_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN redacted_at IS NULL THEN NULL ELSE to_char((redacted_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, redaction_reason FROM creator_hiring_application_snapshot WHERE application_id = $1::text ORDER BY submitted_at DESC, id DESC LIMIT 100"#;

#[derive(Debug, Clone)]
pub struct SaveResumeInput { pub title: String, pub content: Value, pub expected_revision: i32, pub mutation_id: Option<String> }

#[derive(Debug, Clone)]
pub struct SubmitResumeInput {
    pub resume_version_id: String, pub portfolio_indexes: Vec<usize>, pub message: String,
    pub contact: String, pub consent_revision: String, pub expected_post_version: i32, pub mutation_id: String,
}

struct PostLockRow { owner_id: String, version: i32, status: String, hidden: bool, past_deadline: bool }

fn new_uuid_v4() -> String {
    let mut out = [0_u8; 36];
    write_uuid_v4_bytes(&mut out);
    String::from_utf8(out.to_vec()).unwrap_or_default()
}
fn bad_input() -> PgRwError { PgRwError::BadRequest("입력 항목의 형식과 길이를 확인해 주세요.".into()) }
fn conflict_code(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.into()), message: message.into(), details: None }
}
fn unavailable_redacted(err: &tokio_postgres::Error) -> PgRwError {
    let _redacted = redact_pg_error_text(&err.to_string(), "");
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into())
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db) = err.as_db_error() {
        return match db.code().code() {
            "23505" => conflict_code("hiring_conflict", "요청이 현재 상태와 충돌했어요. 다시 확인해 주세요."),
            "23503" => PgRwError::NotFound("연결된 대상을 찾을 수 없어요.".into()),
            "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => bad_input(),
            _ => unavailable_redacted(&err),
        };
    }
    unavailable_redacted(&err)
}
fn decode_err(err: tokio_postgres::Error) -> PgRwError { unavailable_redacted(&err) }

fn canonical_json(v: &Value) -> Value {
    match v {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json).collect()),
        Value::Object(obj) => {
            let sorted: BTreeMap<String, Value> = obj.iter().map(|(k, val)| (k.clone(), canonical_json(val))).collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, val) in sorted { out.insert(k, val); }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn canonical_request_digest(v: &Value) -> String {
    sha256_hex(serde_json::to_string(&canonical_json(v)).unwrap_or_default().as_bytes())
}

fn check_uuid(raw: &str) -> Result<&str, PgRwError> {
    let b = raw.as_bytes();
    if b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }) { Ok(raw) } else { Err(bad_input()) }
}
fn check_trimmed_text(raw: &str, min: usize, max: usize) -> Result<String, PgRwError> {
    let t = raw.trim();
    let len = t.encode_utf16().count();
    if len < min || len > max || !t.chars().all(|c| (c as u32) >= 32 || matches!(c, '\t' | '\n' | '\r')) { return Err(bad_input()); }
    Ok(t.to_string())
}
fn req_text(obj: &Map<String, Value>, key: &str, min: usize, max: usize) -> Result<String, PgRwError> {
    check_trimmed_text(obj.get(key).and_then(Value::as_str).ok_or_else(bad_input)?, min, max)
}
fn check_month(raw: &str) -> Result<String, PgRwError> {
    let b = raw.as_bytes();
    if b.len() != 7 || b[4] != b'-' { return Err(bad_input()); }
    let (y, m): (u32, u32) = (raw[..4].parse().map_err(|_| bad_input())?, raw[5..7].parse().map_err(|_| bad_input())?);
    if !(1900..=2199).contains(&y) || !(1..=12).contains(&m) { return Err(bad_input()); }
    Ok(raw.to_string())
}
fn is_public_https_url(raw: &str) -> bool {
    if raw.chars().any(|c| c.is_whitespace() || (c as u32) < 32) { return false; }
    let Some(rest) = raw.strip_prefix("https://") else { return false };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains(['@', ':', '[', ']']) { return false; }
    let host = authority.to_ascii_lowercase();
    if !host.contains('.') || host.starts_with('.') || host.ends_with('.') || host.contains("..") { return false; }
    if host.split('.').all(|seg| !seg.is_empty() && seg.bytes().all(|b| b.is_ascii_digit())) { return false; }
    !["localhost", "local", "internal", "test", "invalid"].iter().any(|suf| host == *suf || host.ends_with(&format!(".{suf}")))
}
fn check_strict_keys(obj: &Map<String, Value>, allowed: &[&str]) -> Result<(), PgRwError> {
    if obj.len() != allowed.len() || !allowed.iter().all(|k| obj.contains_key(*k)) { Err(bad_input()) } else { Ok(()) }
}
fn check_unique_enum(v: Option<&Value>, allowed: &[&str], min: usize, max: usize) -> Result<Vec<String>, PgRwError> {
    let arr = v.and_then(Value::as_array).filter(|a| a.len() >= min && a.len() <= max).ok_or_else(bad_input)?;
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str().filter(|s| allowed.contains(s)).ok_or_else(bad_input)?;
        if !seen.insert(s) { return Err(bad_input()); }
        out.push(s.to_string());
    }
    Ok(out)
}
fn check_opt_ep(v: Option<&Value>) -> Result<Option<u32>, PgRwError> {
    match v {
        Some(Value::Null) => Ok(None),
        Some(val) => Ok(Some(val.as_u64().filter(|&x| x <= 100_000).ok_or_else(bad_input)? as u32)),
        None => Err(bad_input()),
    }
}

fn validate_resume_content(v: &Value) -> Result<Value, PgRwError> {
    let obj = v.as_object().ok_or_else(bad_input)?;
    check_strict_keys(obj, &["penName", "summary", "roles", "tools", "formats", "languages", "experiences", "portfolio"])?;
    let (pen_name, summary) = (req_text(obj, "penName", 1, 60)?, req_text(obj, "summary", 0, 1500)?);
    let roles = check_unique_enum(obj.get("roles"), HIRING_ROLES, 1, 6)?;
    let tools = check_unique_enum(obj.get("tools"), HIRING_TOOLS, 0, 12)?;
    let formats = check_unique_enum(obj.get("formats"), HIRING_FORMATS, 0, 12)?;
    let lang_arr = obj.get("languages").and_then(Value::as_array).filter(|a| a.len() <= 8).ok_or_else(bad_input)?;
    let (mut seen_lang, mut languages) = (HashSet::new(), Vec::with_capacity(lang_arr.len()));
    for item in lang_arr {
        let s = check_trimmed_text(item.as_str().ok_or_else(bad_input)?, 1, 30)?;
        if !seen_lang.insert(s.clone()) { return Err(bad_input()); }
        languages.push(s);
    }
    let exp_arr = obj.get("experiences").and_then(Value::as_array).filter(|a| a.len() <= 20).ok_or_else(bad_input)?;
    let mut experiences = Vec::with_capacity(exp_arr.len());
    for item in exp_arr {
        let e = item.as_object().ok_or_else(bad_input)?;
        check_strict_keys(e, &["title", "role", "startMonth", "endMonth", "episodeFrom", "episodeTo", "contribution"])?;
        let title = req_text(e, "title", 1, 100)?;
        let role = e.get("role").and_then(Value::as_str).filter(|r| HIRING_ROLES.contains(r)).ok_or_else(bad_input)?;
        let start_month = check_month(e.get("startMonth").and_then(Value::as_str).ok_or_else(bad_input)?)?;
        let end_month = match e.get("endMonth") {
            Some(Value::Null) => None,
            Some(Value::String(s)) => Some(check_month(s)?),
            _ => return Err(bad_input()),
        };
        if end_month.as_deref().is_some_and(|em| em < start_month.as_str()) { return Err(bad_input()); }
        let (ep_from, ep_to) = (check_opt_ep(e.get("episodeFrom"))?, check_opt_ep(e.get("episodeTo"))?);
        if !matches!((ep_from, ep_to), (None, None) | (Some(_), Some(_))) || matches!((ep_from, ep_to), (Some(a), Some(b)) if a > b) {
            return Err(bad_input());
        }
        let contribution = req_text(e, "contribution", 1, 800)?;
        experiences.push(json!({ "title": title, "role": role, "startMonth": start_month, "endMonth": end_month, "episodeFrom": ep_from, "episodeTo": ep_to, "contribution": contribution }));
    }
    let port_arr = obj.get("portfolio").and_then(Value::as_array).filter(|a| a.len() <= 12).ok_or_else(bad_input)?;
    let mut portfolio = Vec::with_capacity(port_arr.len());
    for item in port_arr {
        let p = item.as_object().ok_or_else(bad_input)?;
        check_strict_keys(p, &["title", "url", "contribution", "permission"])?;
        let (title, url, contribution) = (req_text(p, "title", 1, 100)?, req_text(p, "url", 1, 500)?, req_text(p, "contribution", 1, 500)?);
        if !is_public_https_url(&url) { return Err(bad_input()); }
        let permission = match p.get("permission").and_then(Value::as_str) { Some(perm @ ("owned" | "authorized")) => perm, _ => return Err(bad_input()) };
        portfolio.push(json!({ "title": title, "url": url, "contribution": contribution, "permission": permission }));
    }
    Ok(json!({ "penName": pen_name, "summary": summary, "roles": roles, "tools": tools, "formats": formats, "languages": languages, "experiences": experiences, "portfolio": portfolio }))
}

async fn begin_ready(client: &PgRwClient<'_>) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(map_pg_error)?;
    client.query_opt(REQUIRE_READY_SQL, &[]).await.map_err(map_pg_error)?;
    Ok(())
}
async fn require_active(client: &PgRwClient<'_>, user_id: &str) -> Result<(), PgRwError> {
    if user_id.is_empty() || client.query_opt(REQUIRE_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Unauthorized("사용 가능한 계정으로 로그인해 주세요.".into()));
    }
    Ok(())
}
async fn advisory_lock(client: &PgRwClient<'_>, key: &str) -> Result<(), PgRwError> {
    client.query_opt(ADVISORY_LOCK_SQL, &[&key]).await.map_err(map_pg_error)?;
    Ok(())
}
async fn lock_post(client: &PgRwClient<'_>, post_id: &str) -> Result<PostLockRow, PgRwError> {
    let row = client.query_opt(LOCK_POST_SQL, &[&post_id]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
    Ok(PostLockRow {
        owner_id: row.try_get(1).map_err(decode_err)?, version: row.try_get(2).map_err(decode_err)?,
        status: row.try_get(3).map_err(decode_err)?, hidden: row.try_get(4).map_err(decode_err)?,
        past_deadline: row.try_get(5).map_err(decode_err)?,
    })
}
fn ensure_post_open(status: &str, hidden: bool, past_deadline: bool) -> Result<(), PgRwError> {
    if hidden { return Err(PgRwError::NotFound("공고를 찾을 수 없어요.".into())); }
    if status != "open" || past_deadline { return Err(conflict_code("hiring_post_closed", "모집이 마감되었어요.")); }
    Ok(())
}
async fn check_prior_receipt(client: &PgRwClient<'_>, actor: &str, action: &str, mid: &str, digest: &str) -> Result<Option<Value>, PgRwError> {
    let Some(row) = client.query_opt(SELECT_RECEIPT_SQL, &[&actor, &action, &mid]).await.map_err(map_pg_error)? else { return Ok(None) };
    if row.try_get::<_, String>(0).map_err(decode_err)? != digest {
        return Err(conflict_code("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요."));
    }
    Ok(Some(row.try_get(1).map_err(decode_err)?))
}
fn version_json_from_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "resumeId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "revision": row.try_get::<_, i32>(2).map_err(decode_err)?,
        "content": row.try_get::<_, Value>(3).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
    }))
}
async fn lock_own_resume(client: &PgRwClient<'_>, actor: &str, resume_id: &str) -> Result<i32, PgRwError> {
    let row = client.query_opt(LOCK_OWN_RESUME_SQL, &[&resume_id, &actor]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("내 이력서를 찾을 수 없어요.".into()))?;
    row.try_get(1).map_err(decode_err)
}

/// 1. `GET /api/collaborations/hiring/resumes`
pub fn list_resumes(pool: &PgRwPool, actor: &str) -> Result<Value, PgRwError> {
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let rows = client.query(LIST_RESUMES_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            let ver = version_json_from_row(&row)?;
            items.push(json!({
                "id": row.try_get::<_, String>(1).map_err(decode_err)?,
                "title": row.try_get::<_, String>(5).map_err(decode_err)?,
                "revision": row.try_get::<_, i32>(2).map_err(decode_err)?,
                "currentVersion": ver, "updatedAt": row.try_get::<_, String>(6).map_err(decode_err)?,
                "submissionBlocked": row.try_get::<_, bool>(7).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

/// 2. `GET /api/collaborations/hiring/resumes/:id/versions`
pub fn list_resume_versions(pool: &PgRwPool, actor: &str, resume_id: &str) -> Result<Value, PgRwError> {
    let (resume_id, actor) = (check_uuid(resume_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let _rev = lock_own_resume(&client, &actor, &resume_id).await?;
        let rows = client.query(LIST_VERSIONS_SQL, &[&resume_id]).await.map_err(map_pg_error)?;
        Ok(Value::Array(rows.iter().map(version_json_from_row).collect::<Result<_, _>>()?))
    }))
}

/// 3. `POST /api/collaborations/hiring/resumes`
pub fn create_resume(pool: &PgRwPool, actor: &str, input: SaveResumeInput) -> Result<Value, PgRwError> {
    save_resume(pool, actor, None, input)
}

/// 4. `PATCH /api/collaborations/hiring/resumes/:id`
pub fn update_resume(pool: &PgRwPool, actor: &str, resume_id: &str, input: SaveResumeInput) -> Result<Value, PgRwError> {
    save_resume(pool, actor, Some(resume_id), input)
}

fn save_resume(pool: &PgRwPool, actor: &str, resume_id: Option<&str>, input: SaveResumeInput) -> Result<Value, PgRwError> {
    let existing_id = resume_id.map(check_uuid).transpose()?.map(str::to_string);
    let title = check_trimmed_text(&input.title, 1, 100)?;
    let content = validate_resume_content(&input.content)?;
    if !(0..=2_147_483_646).contains(&input.expected_revision) { return Err(bad_input()); }
    let mutation_id = input.mutation_id.as_deref().map(check_uuid).transpose()?.map(str::to_string);
    let action = existing_id.as_deref().map_or_else(|| "resume-create".into(), |id| format!("resume-update:{id}"));
    let digest = mutation_id.as_ref().map(|mid| canonical_request_digest(&json!({ "title": title, "content": content, "expectedRevision": input.expected_revision, "mutationId": mid })));
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        if let (Some(mid), Some(dig)) = (mutation_id.as_deref(), digest.as_deref()) {
            advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mid}")).await?;
            if let Some(prev) = check_prior_receipt(&client, &actor, &action, mid, dig).await? { return Ok(prev); }
        }
        advisory_lock(&client, &format!("hiring-resume:{actor}")).await?;
        let next_rev = input.expected_revision.checked_add(1).ok_or_else(bad_input)?;
        let target_id = match existing_id {
            Some(id) => {
                let cur_rev = lock_own_resume(&client, &actor, &id).await?;
                if cur_rev != input.expected_revision { return Err(conflict_code("resume_revision_conflict", "이력서가 변경되었어요. 최신 버전을 불러와 주세요.")); }
                if cur_rev >= MAX_VERSIONS_PER_RESUME { return Err(PgRwError::RateLimited("이력서별 최대 100개 버전을 보관할 수 있어요.".into())); }
                client.execute(UPDATE_RESUME_SQL, &[&id, &title]).await.map_err(map_pg_error)?;
                id
            }
            None => {
                if input.expected_revision != 0 { return Err(conflict_code("resume_initial_revision", "새 이력서의 버전은 0이어야 해요.")); }
                let count: i32 = client.query_opt(COUNT_RESUMES_SQL, &[&actor]).await.map_err(map_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
                if count >= MAX_RESUMES_PER_USER { return Err(PgRwError::RateLimited("최대 30개 이력서를 보관할 수 있어요.".into())); }
                let id = new_uuid_v4();
                client.execute(INSERT_RESUME_SQL, &[&id, &actor, &title]).await.map_err(map_pg_error)?;
                id
            }
        };
        let version_id = new_uuid_v4();
        client.execute(INSERT_VERSION_SQL, &[&version_id, &target_id, &next_rev, &content]).await.map_err(map_pg_error)?;
        let result = json!({ "id": target_id, "versionId": version_id, "revision": next_rev });
        if let (Some(mid), Some(dig)) = (mutation_id.as_deref(), digest.as_deref()) {
            client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mid, &dig, &result]).await.map_err(map_pg_error)?;
        }
        Ok(result)
    }))
}

/// 5. `DELETE /api/collaborations/hiring/resumes/:id?revision=N`
pub fn delete_resume(pool: &PgRwPool, actor: &str, resume_id: &str, expected_revision: i32) -> Result<Value, PgRwError> {
    let resume_id = check_uuid(resume_id)?.to_string();
    if !(1..=2_147_483_646).contains(&expected_revision) { return Err(bad_input()); }
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        if lock_own_resume(&client, &actor, &resume_id).await? != expected_revision {
            return Err(conflict_code("resume_revision_conflict", "이력서가 변경되었어요. 최신 버전을 불러와 주세요."));
        }
        client.execute(DELETE_RESUME_SQL, &[&resume_id, &actor]).await.map_err(map_pg_error)?;
        Ok(crate::http_types::json_ok())
    }))
}

/// 6. `POST /api/collaborations/hiring/posts/:postId/submit`
pub fn submit_resume(pool: &PgRwPool, actor: &str, post_id: &str, input: SubmitResumeInput) -> Result<Value, PgRwError> {
    let (post_id, version_id, mutation_id) = (check_uuid(post_id)?.to_string(), check_uuid(&input.resume_version_id)?.to_string(), check_uuid(&input.mutation_id)?.to_string());
    if input.portfolio_indexes.len() > 12 { return Err(bad_input()); }
    let mut seen_idx = HashSet::new();
    for &idx in &input.portfolio_indexes { if idx > 11 || !seen_idx.insert(idx) { return Err(bad_input()); } }
    let (message, contact) = (check_trimmed_text(&input.message, 20, 2500)?, check_trimmed_text(&input.contact, 1, 250)?);
    if input.consent_revision != SUBMISSION_CONSENT_REVISION || !(1..=2_147_483_646).contains(&input.expected_post_version) { return Err(bad_input()); }
    let action = format!("submit:{post_id}");
    let digest = canonical_request_digest(&json!({
        "resumeVersionId": version_id, "portfolioIndexes": input.portfolio_indexes, "message": message,
        "contact": contact, "consentRevision": input.consent_revision, "expectedPostVersion": input.expected_post_version, "mutationId": mutation_id,
    }));
    let (actor, portfolio_indexes, consent, expected_post_version) = (actor.to_string(), input.portfolio_indexes, input.consent_revision, input.expected_post_version);
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        if let Some(prev) = check_prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        // 전역 잠금 순서: post FOR UPDATE -> receipt advisory -> resume FOR UPDATE.
        let post = lock_post(&client, &post_id).await?;
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = check_prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        ensure_post_open(&post.status, post.hidden, post.past_deadline)?;
        if post.owner_id == actor { return Err(PgRwError::Forbidden("내 공고에는 지원할 수 없어요.".into())); }
        require_active(&client, &post.owner_id).await?;
        if post.version != expected_post_version { return Err(conflict_code("hiring_post_version_conflict", "공고 조건이 변경되었어요. 확인 후 다시 지원해 주세요.")); }
        let ver_row = client.query_opt(LOCK_SUBMIT_VERSION_SQL, &[&version_id, &actor]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::NotFound("내 이력서 버전을 찾을 수 없어요.".into()))?;
        let (ver_rev, ver_content): (i32, Value) = (ver_row.try_get(2).map_err(decode_err)?, ver_row.try_get(3).map_err(decode_err)?);
        let portfolio_vec = ver_content.get("portfolio").and_then(Value::as_array).cloned().unwrap_or_default();
        if portfolio_indexes.iter().any(|&i| i >= portfolio_vec.len()) { return Err(conflict_code("hiring_portfolio_index_invalid", "선택한 포트폴리오를 확인해 주세요.")); }
        if let Some(cur_row) = client.query_opt(SELECT_EXISTING_APP_STATUS_SQL, &[&post_id, &actor]).await.map_err(map_pg_error)? {
            if cur_row.try_get::<_, String>(0).map_err(decode_err)? != "withdrawn" {
                return Err(conflict_code("hiring_already_applied", "이미 지원했어요. 지원 현황을 확인해 주세요."));
            }
        }
        let app_count: i32 = client.query_opt(COUNT_ACTIVE_APPS_SQL, &[&post_id]).await.map_err(map_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
        if app_count >= MAX_APPLICATIONS_PER_POST { return Err(PgRwError::RateLimited("지원 정원 200명에 도달했어요.".into())); }
        let history_count: i32 = client.query_opt(COUNT_SNAPSHOT_HISTORY_SQL, &[&post_id, &actor]).await.map_err(map_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
        if history_count >= MAX_SNAPSHOTS_PER_USER_POST { return Err(PgRwError::RateLimited("공고별 이력서 제출 기록 한도에 도달했어요.".into())); }
        let cur = client.query_opt(CHECK_CURRENT_OPEN_SQL, &[&post_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
        ensure_post_open(&cur.try_get::<_, String>(0).map_err(decode_err)?, cur.try_get::<_, bool>(1).map_err(decode_err)?, cur.try_get::<_, bool>(2).map_err(decode_err)?)?;
        let application_id: String = client.query_opt(UPSERT_APPLICATION_SQL, &[&new_uuid_v4(), &post_id, &actor, &message, &contact]).await.map_err(map_pg_error)?
            .ok_or_else(|| conflict_code("hiring_already_applied", "이미 지원했어요."))?.try_get(0).map_err(decode_err)?;
        let selected: Vec<Value> = portfolio_indexes.iter().map(|&i| portfolio_vec[i].clone()).collect();
        let mut payload = ver_content;
        if let Some(map) = payload.as_object_mut() { map.insert("portfolio".into(), Value::Array(selected)); }
        let snapshot_id = new_uuid_v4();
        client.execute(INSERT_SNAPSHOT_SQL, &[&snapshot_id, &application_id, &version_id, &actor, &ver_rev, &payload, &consent]).await.map_err(map_pg_error)?;
        // 영수증에는 민감한 이력서 본문을 절대 저장하지 않는다.
        let result = json!({ "applicationId": application_id, "snapshotId": snapshot_id });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 7. `GET /api/collaborations/hiring/posts/:postId/applications/:appId/snapshots`
pub fn list_application_snapshots(pool: &PgRwPool, actor: &str, post_id: &str, application_id: &str) -> Result<Value, PgRwError> {
    let (post_id, application_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(application_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        let Some(app_row) = client.query_opt(SELECT_APP_FOR_SNAPSHOTS_SQL, &[&application_id, &post_id]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound("지원서를 찾을 수 없어요.".into()));
        };
        if app_row.try_get::<_, String>(0).map_err(decode_err)? != actor && post.owner_id != actor {
            return Err(PgRwError::NotFound("지원서를 찾을 수 없어요.".into()));
        }
        let rows = client.query(LIST_SNAPSHOTS_SQL, &[&application_id]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            items.push(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "applicationId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "resumeVersionId": row.try_get::<_, Option<String>>(2).map_err(decode_err)?,
                "resumeRevision": row.try_get::<_, i32>(3).map_err(decode_err)?,
                "content": row.try_get::<_, Option<Value>>(4).map_err(decode_err)?,
                "submittedAt": row.try_get::<_, String>(5).map_err(decode_err)?,
                "redactedAt": row.try_get::<_, Option<String>>(6).map_err(decode_err)?,
                "redactionReason": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all_sql() -> [&'static str; 24] {
        [
            SET_LOCK_TIMEOUT_SQL, REQUIRE_READY_SQL, REQUIRE_ACTIVE_USER_SQL, ADVISORY_LOCK_SQL,
            LOCK_POST_SQL, CHECK_CURRENT_OPEN_SQL, SELECT_RECEIPT_SQL, INSERT_RECEIPT_SQL,
            LIST_RESUMES_SQL, LOCK_OWN_RESUME_SQL, LIST_VERSIONS_SQL, COUNT_RESUMES_SQL,
            INSERT_RESUME_SQL, UPDATE_RESUME_SQL, INSERT_VERSION_SQL, DELETE_RESUME_SQL,
            LOCK_SUBMIT_VERSION_SQL, SELECT_EXISTING_APP_STATUS_SQL, COUNT_ACTIVE_APPS_SQL,
            COUNT_SNAPSHOT_HISTORY_SQL, UPSERT_APPLICATION_SQL, INSERT_SNAPSHOT_SQL,
            SELECT_APP_FOR_SNAPSHOTS_SQL, LIST_SNAPSHOTS_SQL,
        ]
    }

    #[test]
    fn sql_has_zero_ddl_and_preserves_immutability_and_redaction() {
        for sql in all_sql() {
            let up = sql.to_ascii_uppercase();
            for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] { assert!(!up.contains(kw), "DDL {kw} in {sql}"); }
            assert!(!up.contains("UPDATE CREATOR_HIRING_RESUME_VERSION"));
            assert!(!up.contains("DELETE FROM CREATOR_HIRING_APPLICATION_SNAPSHOT"));
        }
        assert!(LOCK_SUBMIT_VERSION_SQL.contains("source_invalidated_at IS NULL"));
        assert!(UPSERT_APPLICATION_SQL.contains("WHERE creator_collab_application.status = 'withdrawn'"));
        assert!(LIST_SNAPSHOTS_SQL.contains("resume_payload") && LIST_SNAPSHOTS_SQL.contains("redacted_at") && LIST_SNAPSHOTS_SQL.contains("redaction_reason"));
    }

    #[test]
    fn canonical_digest_and_resume_validation() {
        let a = json!({ "b": 2, "a": { "y": true, "x": [1, 2] } });
        let b = json!({ "a": { "x": [1, 2], "y": true }, "b": 2 });
        assert_eq!(canonical_request_digest(&a), canonical_request_digest(&b));
        assert_ne!(canonical_request_digest(&a), canonical_request_digest(&json!({ "a": { "x": [1, 3], "y": true }, "b": 2 })));
        let ok = json!({
            "penName": "작가", "summary": "소개", "roles": ["lineart"], "tools": ["Clip Studio Paint"],
            "formats": ["CLIP"], "languages": ["ko"],
            "experiences": [{ "title": "작품", "role": "lineart", "startMonth": "2024-01", "endMonth": "2024-06", "episodeFrom": 1, "episodeTo": 10, "contribution": "선화" }],
            "portfolio": [{ "title": "샘플", "url": "https://example.com/p", "contribution": "직접 제작", "permission": "owned" }],
        });
        assert!(validate_resume_content(&ok).is_ok());
        assert!(!is_public_https_url("http://example.com/p") && !is_public_https_url("https://localhost/p") && !is_public_https_url("https://127.0.0.1/p"));
        assert!(is_public_https_url("https://portfolio.example.kr/work/1"));
    }
}
