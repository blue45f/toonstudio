#![forbid(unsafe_code)]
//! 창작자 경력·공개 갤러리·이력서 가져오기·활동 기록(`creator_hiring_career`,
//! `creator_hiring_career_version`, `creator_hiring_activity_ledger`,
//! `creator_hiring_resume_career_source`) PostgreSQL 17 직접 읽기/쓰기 쿼리.
//! `0078_creator_hiring_workspace.sql` 기준, 런타임 자동 DDL 없음.
//! 공개 `gallery`는 `with_query_client`(무잠금)만 사용하고, 인증·쓰기 경로는 `with_rw_tx`를 사용한다.

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const MAX_CAREERS_PER_USER: i32 = 100;
pub const MAX_CAREER_VERSIONS: i32 = 100;
pub const MAX_RESUMES_PER_USER: i32 = 30;
pub const MAX_REVISION: i32 = 2_147_483_646;
const MAX_REVISION_U64: u64 = 2_147_483_646;
pub const MAX_EPISODE_NUMBER: u64 = 100_000;
pub const RESUME_IMPORT_ACTION: &str = "career-resume-import";

pub const ERR_CODE_CAREER_CONFLICT: &str = "career_conflict";
pub const ERR_CODE_CAREER_VERSION_ZERO: &str = "career_version_zero";
pub const ERR_CODE_MUTATION_REUSED: &str = "hiring_mutation_reused";
pub const ERR_CODE_RIGHTS_REQUIRED: &str = "career_rights_required";
pub const ERR_CODE_VERSION_INELIGIBLE: &str = "career_version_ineligible";
pub const ERR_CODE_RESOURCE_IN_USE: &str = "RESOURCE_IN_USE";
pub const ERR_CODE_DUPLICATE_CONFLICT: &str = "DUPLICATE_CONFLICT";
pub const ERR_CODE_CONSTRAINT_VIOLATION: &str = "CONSTRAINT_VIOLATION";
pub const ERR_CODE_CONCURRENT_MODIFICATION: &str = "CONCURRENT_MODIFICATION";

const HIRING_ROLES: &[&str] = &[
    "story", "storyboard", "lineart", "flats", "color", "background", "scene3d",
    "effects", "lettering", "review", "localization", "producer", "assistant",
];

const BAD_INPUT_MSG: &str = "입력 항목의 형식과 길이를 확인해 주세요.";
const UNAUTHORIZED_USER_MSG: &str = "사용 가능한 계정으로 로그인해 주세요.";
const UNAVAILABLE_STORE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";
const CAREER_NOT_FOUND_MSG: &str = "내 경력을 찾을 수 없어요.";
const CAREER_CONFLICT_MSG: &str = "경력 정보가 변경되었어요.";
const CAREER_VERSION_ZERO_MSG: &str = "새 경력의 버전을 확인해 주세요.";
const CAREER_LIMIT_MSG: &str = "최대 100개 경력을 보관할 수 있어요.";
const CAREER_VERSION_LIMIT_MSG: &str = "경력당 최대 100개 버전을 저장할 수 있어요.";
const RESUME_LIMIT_MSG: &str = "최대 30개 이력서를 보관할 수 있어요.";
const MUTATION_REUSED_MSG: &str = "같은 요청 번호에 다른 내용이 사용되었어요.";
const RIGHTS_REQUIRED_MSG: &str = "현재 공유 권리가 확인된 내 경력만 가져올 수 있어요.";
const VERSION_INELIGIBLE_MSG: &str = "가져올 수 있는 경력 버전이 아니에요.";
const CONCURRENT_MSG: &str = "요청이 동시에 처리되었어요. 새로 불러온 뒤 다시 시도해 주세요.";

const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const REQUIRE_HIRING_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
const LOCK_ACTIVE_USER_SQL: &str = r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const LOCK_CAREER_OWNER_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('hiring-career:' || $1::text, 0))"#;
const LOCK_RESUME_OWNER_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('hiring-resume:' || $1::text, 0))"#;
const LOCK_IMPORT_RECEIPT_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('hiring-receipt:' || $1::text || ':career-resume-import:' || $2::text, 0))"#;
const LIST_CAREERS_SQL: &str = r#"SELECT c.id, c.user_id, u.name, c.revision, c.content, to_char((c.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at, v.id AS version_id FROM creator_hiring_career c JOIN "user" u ON u.id = c.user_id JOIN creator_hiring_career_version v ON v.career_id = c.id AND v.revision = c.revision WHERE c.user_id = $1::text ORDER BY c.updated_at DESC, c.id LIMIT 100"#;
const LIST_GALLERY_SQL: &str = r#"SELECT c.id, u.name, c.content FROM creator_hiring_career c JOIN "user" u ON u.id = c.user_id AND u.status = 'active' JOIN creator_hiring_career_version v ON v.career_id = c.id AND v.revision = c.revision WHERE c.visibility = 'public' AND c.rights IN ('owned', 'authorized') ORDER BY c.updated_at DESC, c.id LIMIT 50"#;
const SELECT_OWNED_CAREER_ID_SQL: &str = r#"SELECT id FROM creator_hiring_career WHERE id = $1::text AND user_id = $2::text LIMIT 1"#;
const LIST_CAREER_VERSIONS_SQL: &str = r#"SELECT id, career_id, revision, content, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at FROM creator_hiring_career_version WHERE career_id = $1::text ORDER BY revision DESC LIMIT 100"#;
const LOCK_CAREER_REVISION_SQL: &str = r#"SELECT revision FROM creator_hiring_career WHERE id = $1::text AND user_id = $2::text FOR UPDATE"#;
const LOCK_CAREER_FOR_REVOKE_SQL: &str = r#"SELECT revision, rights, visibility, content FROM creator_hiring_career WHERE id = $1::text AND user_id = $2::text FOR UPDATE"#;
const LOCK_CAREER_RIGHTS_SQL: &str = r#"SELECT rights FROM creator_hiring_career WHERE id = $1::text AND user_id = $2::text FOR UPDATE"#;
const COUNT_USER_CAREERS_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_career WHERE user_id = $1::text"#;
const INSERT_CAREER_SQL: &str = r#"INSERT INTO creator_hiring_career(id, user_id, rights, visibility, content) VALUES ($1::text, $2::text, $3::text, $4::text, $5::text::jsonb)"#;
const UPDATE_CAREER_SQL: &str = r#"UPDATE creator_hiring_career SET revision = revision + 1, rights = $3::text, visibility = $4::text, content = $5::text::jsonb, updated_at = now() WHERE id = $1::text AND user_id = $2::text AND revision = $6::int4 RETURNING revision"#;
const REVOKE_CAREER_SQL: &str = r#"UPDATE creator_hiring_career SET rights = 'pending', visibility = 'private', content = $2::text::jsonb, revision = revision + 1, updated_at = now() WHERE id = $1::text AND user_id = $3::text AND revision = $4::int4 RETURNING revision"#;
const INSERT_CAREER_VERSION_SQL: &str = r#"INSERT INTO creator_hiring_career_version(id, career_id, revision, content) VALUES ($1::text, $2::text, $3::int4, $4::text::jsonb)"#;
const DELETE_CAREER_CAS_SQL: &str = r#"DELETE FROM creator_hiring_career WHERE id = $1::text AND user_id = $2::text AND revision = $3::int4 RETURNING id"#;
const SELECT_IMPORT_RECEIPT_SQL: &str = r#"SELECT request_digest, result FROM creator_hiring_receipt WHERE actor_id = $1::text AND action = 'career-resume-import' AND mutation_id = $2::text"#;
const INSERT_IMPORT_RECEIPT_SQL: &str = r#"INSERT INTO creator_hiring_receipt(actor_id, action, mutation_id, request_digest, result) VALUES ($1::text, 'career-resume-import', $2::text, $3::text, $4::text::jsonb)"#;
const SELECT_CAREER_VERSION_CONTENT_SQL: &str = r#"SELECT content FROM creator_hiring_career_version WHERE id = $1::text AND career_id = $2::text LIMIT 1"#;
const COUNT_USER_RESUMES_SQL: &str = r#"SELECT count(*)::int4 FROM creator_hiring_resume WHERE user_id = $1::text"#;
const INSERT_RESUME_SQL: &str = r#"INSERT INTO creator_hiring_resume(id, user_id, title, revision) VALUES ($1::text, $2::text, $3::text, 1)"#;
const INSERT_RESUME_VERSION_SQL: &str = r#"INSERT INTO creator_hiring_resume_version(id, resume_id, revision, content) VALUES ($1::text, $2::text, 1, $3::text::jsonb)"#;
const INSERT_RESUME_CAREER_SOURCE_SQL: &str = r#"INSERT INTO creator_hiring_resume_career_source(resume_id, career_id, career_version_id) VALUES ($1::text, $2::text, $3::text)"#;
const SUM_ACTIVITY_POINTS_SQL: &str = r#"SELECT COALESCE(sum(points), 0)::int4 AS points FROM creator_hiring_activity_ledger WHERE user_id = $1::text"#;
const LIST_ACTIVITY_EVENTS_SQL: &str = r#"SELECT a.id, a.kind, a.points, to_char((a.occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS occurred_at_iso FROM creator_hiring_activity_ledger a WHERE a.user_id = $1::text ORDER BY a.occurred_at DESC, a.id LIMIT 100"#;

struct ParsedCareer { rights: String, visibility: String, expected_revision: i32, content_json: Value }

fn conflict(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.to_string()), message: message.to_string(), details: None }
}
fn bad_input() -> PgRwError { PgRwError::BadRequest(BAD_INPUT_MSG.into()) }
fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}
fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => conflict(ERR_CODE_RESOURCE_IN_USE, CONCURRENT_MSG),
        "23505" => conflict(ERR_CODE_DUPLICATE_CONFLICT, CONCURRENT_MSG),
        "23514" => conflict(ERR_CODE_CONSTRAINT_VIOLATION, CONCURRENT_MSG),
        "40P01" | "40001" | "55P03" => conflict(ERR_CODE_CONCURRENT_MODIFICATION, CONCURRENT_MSG),
        "22P02" | "22P05" | "22021" => bad_input(),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    match err.as_db_error() {
        Some(db_err) => map_pg_sqlstate(db_err.code().code(), redacted),
        None => PgRwError::Unavailable(redacted),
    }
}
fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() })
}
fn validate_uuid(raw: &str) -> Result<String, PgRwError> {
    if is_valid_uuid(raw) { Ok(raw.to_string()) } else { Err(bad_input()) }
}
fn require_actor(raw: &str) -> Result<String, PgRwError> {
    if raw.is_empty() || raw.contains('\0') || raw.encode_utf16().count() > 128 {
        Err(PgRwError::Unauthorized(UNAUTHORIZED_USER_MSG.into()))
    } else { Ok(raw.to_string()) }
}
fn validate_trimmed_text(v: Option<&Value>, min: usize, max: usize) -> Result<String, PgRwError> {
    let trimmed = v.and_then(Value::as_str).ok_or_else(bad_input)?.trim();
    let len = trimmed.encode_utf16().count();
    if len < min || len > max || !trimmed.chars().all(|c| (c as u32) >= 32 || matches!(c, '\t' | '\n' | '\r')) {
        return Err(bad_input());
    }
    Ok(trimmed.to_string())
}
fn validate_month(raw: &str) -> Result<String, PgRwError> {
    let b = raw.as_bytes();
    if b.len() != 7 || b[4] != b'-' { return Err(bad_input()); }
    let y: u32 = raw[..4].parse().map_err(|_| bad_input())?;
    let m: u32 = raw[5..7].parse().map_err(|_| bad_input())?;
    if !(1900..=2199).contains(&y) || !(1..=12).contains(&m) { return Err(bad_input()); }
    Ok(raw.to_string())
}
fn validate_opt_episode(v: Option<&Value>) -> Result<Option<u32>, PgRwError> {
    match v {
        Some(Value::Null) => Ok(None),
        Some(val) => {
            let n = val.as_u64().filter(|&x| x <= MAX_EPISODE_NUMBER).ok_or_else(bad_input)?;
            u32::try_from(n).map(Some).map_err(|_| bad_input())
        }
        None => Err(bad_input()),
    }
}
fn is_numeric_ipv4_label(seg: &str) -> bool {
    if seg.is_empty() { return false; }
    if let Some(hex) = seg.strip_prefix("0x").or_else(|| seg.strip_prefix("0X")) {
        return !hex.is_empty() && hex.bytes().all(|b| b.is_ascii_hexdigit());
    }
    seg.bytes().all(|b| b.is_ascii_digit())
}
pub(crate) fn is_public_https_url(raw: &str) -> bool {
    if raw.len() <= 8 || !raw[..8].eq_ignore_ascii_case("https://") || raw.bytes().any(|b| b <= 32 || b == 127) {
        return false;
    }
    let rest = &raw[8..];
    let auth_end = rest.find(['/', '?', '#', '\\']).unwrap_or(rest.len());
    if rest.as_bytes().get(auth_end) == Some(&b'\\') { return false; }
    let authority = &rest[..auth_end];
    if authority.is_empty() || authority.contains('@') || authority.contains(':') || authority.contains('[') || authority.contains(']') || !authority.contains('.') {
        return false;
    }
    let labels: Vec<&str> = authority.split('.').collect();
    if labels.iter().any(|seg| seg.is_empty()) || (labels.len() <= 4 && labels.iter().copied().all(is_numeric_ipv4_label)) {
        return false;
    }
    let lower = authority.to_ascii_lowercase();
    !["localhost", "local", "internal", "test", "invalid"].iter().any(|suf| lower == *suf || lower.ends_with(&format!(".{suf}")))
}
fn truncate_utf16(raw: &str, max_units: usize) -> String {
    let mut used = 0_usize;
    raw.chars().take_while(|c| { used += c.len_utf16(); used <= max_units }).collect()
}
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
fn canonical_digest(v: &Value) -> String {
    sha256_hex(serde_json::to_string(&canonical_json(v)).unwrap_or_default().as_bytes())
}

fn parse_career_input(body: &Value) -> Result<ParsedCareer, PgRwError> {
    let obj = body.as_object().ok_or_else(bad_input)?;
    const REQUIRED: &[&str] = &[
        "title", "role", "startMonth", "endMonth", "episodeFrom", "episodeTo",
        "scope", "contribution", "portfolioUrl", "rights", "visibility", "expectedRevision",
    ];
    if obj.keys().any(|k| !REQUIRED.contains(&k.as_str()) && k != "coverImageUrl") || !REQUIRED.iter().all(|k| obj.contains_key(*k)) {
        return Err(bad_input());
    }
    let title = validate_trimmed_text(obj.get("title"), 1, 100)?;
    let role = obj.get("role").and_then(Value::as_str).filter(|r| HIRING_ROLES.contains(r)).ok_or_else(bad_input)?.to_string();
    let start_month = validate_month(obj.get("startMonth").and_then(Value::as_str).ok_or_else(bad_input)?)?;
    let end_month = match obj.get("endMonth") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(validate_month(s)?),
        _ => return Err(bad_input()),
    };
    let episode_from = validate_opt_episode(obj.get("episodeFrom"))?;
    let episode_to = validate_opt_episode(obj.get("episodeTo"))?;
    let scope = validate_trimmed_text(obj.get("scope"), 1, 800)?;
    let contribution = validate_trimmed_text(obj.get("contribution"), 1, 800)?;
    let portfolio_url = validate_trimmed_text(obj.get("portfolioUrl"), 1, 500)?;
    if !is_public_https_url(&portfolio_url) { return Err(bad_input()); }
    let cover_image_url = match obj.get("coverImageUrl") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let u = validate_trimmed_text(Some(v), 1, 500)?;
            if !is_public_https_url(&u) { return Err(bad_input()); }
            Some(u)
        }
    };
    let rights = match obj.get("rights").and_then(Value::as_str) {
        Some(r @ ("pending" | "owned" | "authorized")) => r.to_string(),
        _ => return Err(bad_input()),
    };
    let visibility = match obj.get("visibility").and_then(Value::as_str) {
        Some(v @ ("private" | "public")) => v.to_string(),
        _ => return Err(bad_input()),
    };
    let expected_revision = obj.get("expectedRevision").and_then(Value::as_u64)
        .filter(|&x| x <= MAX_REVISION_U64).and_then(|x| i32::try_from(x).ok()).ok_or_else(bad_input)?;
    let ep_ok = matches!((episode_from, episode_to), (None, None)) || matches!((episode_from, episode_to), (Some(a), Some(b)) if a <= b);
    if (visibility == "public" && rights == "pending") || end_month.as_deref().is_some_and(|em| em < start_month.as_str()) || !ep_ok {
        return Err(bad_input());
    }
    let content_json = json!({
        "title": title, "role": role, "startMonth": start_month, "endMonth": end_month,
        "episodeFrom": episode_from, "episodeTo": episode_to, "scope": scope, "contribution": contribution,
        "portfolioUrl": portfolio_url, "coverImageUrl": cover_image_url, "rights": rights, "visibility": visibility,
    });
    Ok(ParsedCareer { rights, visibility, expected_revision, content_json })
}

fn display_name(name: Option<&str>) -> &str { name.filter(|s| !s.is_empty()).unwrap_or("창작자") }
fn normalize_content_cover(content: &Value) -> Value {
    let mut normalized = content.clone();
    if let Some(obj) = normalized.as_object_mut() { obj.entry("coverImageUrl").or_insert(Value::Null); }
    normalized
}
fn decode_career_item(row: &Row) -> Result<Value, PgRwError> {
    let name: Option<String> = row.try_get(2).map_err(decode_err)?;
    let revision: i32 = row.try_get(3).map_err(decode_err)?;
    let content: Value = row.try_get(4).map_err(decode_err)?;
    let mut out = match normalize_content_cover(&content) { Value::Object(map) => map, _ => Map::new() };
    out.insert("id".into(), json!(row.try_get::<_, String>(0).map_err(decode_err)?));
    out.insert("userId".into(), json!(row.try_get::<_, String>(1).map_err(decode_err)?));
    out.insert("displayName".into(), json!(display_name(name.as_deref())));
    out.insert("revision".into(), json!(revision));
    out.insert("expectedRevision".into(), json!(revision));
    out.insert("proof".into(), json!("self-declared"));
    out.insert("updatedAt".into(), json!(row.try_get::<_, String>(5).map_err(decode_err)?));
    out.insert("currentVersionId".into(), json!(row.try_get::<_, String>(6).map_err(decode_err)?));
    Ok(Value::Object(out))
}
fn decode_gallery_item(row: &Row) -> Result<Value, PgRwError> {
    let name: Option<String> = row.try_get(1).map_err(decode_err)?;
    let content: Value = row.try_get(2).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "displayName": display_name(name.as_deref()),
        "title": content.get("title").cloned().unwrap_or(Value::Null),
        "role": content.get("role").cloned().unwrap_or(Value::Null),
        "startMonth": content.get("startMonth").cloned().unwrap_or(Value::Null),
        "endMonth": content.get("endMonth").cloned().unwrap_or(Value::Null),
        "episodeFrom": content.get("episodeFrom").cloned().unwrap_or(Value::Null),
        "episodeTo": content.get("episodeTo").cloned().unwrap_or(Value::Null),
        "scope": content.get("scope").cloned().unwrap_or(Value::Null),
        "contribution": content.get("contribution").cloned().unwrap_or(Value::Null),
        "portfolioUrl": content.get("portfolioUrl").cloned().unwrap_or(Value::Null),
        "coverImageUrl": content.get("coverImageUrl").cloned().unwrap_or(Value::Null),
        "proof": "self-declared",
    }))
}

async fn prepare_hiring_tx(client: &PgRwClient<'_>) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(|_| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?;
    client.query_opt(REQUIRE_HIRING_READY_SQL, &[]).await.map_err(|_| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?;
    Ok(())
}
async fn lock_active_user(client: &PgRwClient<'_>, user_id: &str) -> Result<(), PgRwError> {
    if client.query_opt(LOCK_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Unauthorized(UNAUTHORIZED_USER_MSG.into()));
    }
    Ok(())
}

pub fn list_careers(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let rows = client.query(LIST_CAREERS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows { items.push(decode_career_item(row)?); }
        Ok(Value::Array(items))
    }))
}

/// 공개 경력 갤러리: 무잠금(`with_query_client`) 읽기 전용 조회.
pub fn list_gallery(pool: &PgRwPool) -> Result<Value, PgRwError> {
    pool.with_query_client(move |client| Box::pin(async move {
        client.query_opt(REQUIRE_HIRING_READY_SQL, &[]).await.map_err(|_| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?;
        let rows = client.query(LIST_GALLERY_SQL, &[]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows { items.push(decode_gallery_item(row)?); }
        Ok(Value::Array(items))
    }))
}

pub fn list_career_versions(pool: &PgRwPool, actor_id: &str, career_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let cid = validate_uuid(career_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        if client.query_opt(SELECT_OWNED_CAREER_ID_SQL, &[&cid, &actor]).await.map_err(map_pg_error)?.is_none() {
            return Err(PgRwError::NotFound(CAREER_NOT_FOUND_MSG.into()));
        }
        let rows = client.query(LIST_CAREER_VERSIONS_SQL, &[&cid]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            let content: Value = row.try_get(3).map_err(decode_err)?;
            items.push(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "careerId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "revision": row.try_get::<_, i32>(2).map_err(decode_err)?,
                "content": normalize_content_cover(&content),
                "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

pub fn create_career(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    save_career_inner(pool, actor_id, None, body)
}
pub fn update_career(pool: &PgRwPool, actor_id: &str, career_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let cid = validate_uuid(career_id)?;
    save_career_inner(pool, actor_id, Some(cid), body)
}

fn save_career_inner(pool: &PgRwPool, actor_id: &str, id: Option<String>, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let parsed = parse_career_input(body)?;
    let content_text = serde_json::to_string(&parsed.content_json).map_err(|_| bad_input())?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        client.query_opt(LOCK_CAREER_OWNER_ADVISORY_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let career_id = id.clone().unwrap_or_else(random_uuid_v4);
        let next_rev = if let Some(existing_id) = id {
            let Some(row) = client.query_opt(LOCK_CAREER_REVISION_SQL, &[&existing_id, &actor]).await.map_err(map_pg_error)? else {
                return Err(PgRwError::NotFound(CAREER_NOT_FOUND_MSG.into()));
            };
            let cur_rev: i32 = row.try_get(0).map_err(decode_err)?;
            if cur_rev != parsed.expected_revision { return Err(conflict(ERR_CODE_CAREER_CONFLICT, CAREER_CONFLICT_MSG)); }
            if cur_rev >= MAX_CAREER_VERSIONS { return Err(PgRwError::RateLimited(CAREER_VERSION_LIMIT_MSG.into())); }
            let Some(updated) = client.query_opt(UPDATE_CAREER_SQL, &[&existing_id, &actor, &parsed.rights, &parsed.visibility, &content_text, &cur_rev]).await.map_err(map_pg_error)? else {
                return Err(conflict(ERR_CODE_CAREER_CONFLICT, CAREER_CONFLICT_MSG));
            };
            updated.try_get::<_, i32>(0).map_err(decode_err)?
        } else {
            if parsed.expected_revision != 0 { return Err(conflict(ERR_CODE_CAREER_VERSION_ZERO, CAREER_VERSION_ZERO_MSG)); }
            let count: i32 = client.query_opt(COUNT_USER_CAREERS_SQL, &[&actor]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?.try_get(0).map_err(decode_err)?;
            if count >= MAX_CAREERS_PER_USER { return Err(PgRwError::RateLimited(CAREER_LIMIT_MSG.into())); }
            client.execute(INSERT_CAREER_SQL, &[&career_id, &actor, &parsed.rights, &parsed.visibility, &content_text]).await.map_err(map_pg_error)?;
            1
        };
        let version_id = random_uuid_v4();
        client.execute(INSERT_CAREER_VERSION_SQL, &[&version_id, &career_id, &next_rev, &content_text]).await.map_err(map_pg_error)?;
        Ok(json!({ "id": career_id, "versionId": version_id, "revision": next_rev, "publication": parsed.visibility, "cacheCleanup": "not-applicable-link-only" }))
    }))
}

pub fn delete_career(pool: &PgRwPool, actor_id: &str, career_id: &str, expected_revision: i32) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let cid = validate_uuid(career_id)?;
    if !(1..=MAX_REVISION).contains(&expected_revision) { return Err(bad_input()); }
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let Some(row) = client.query_opt(LOCK_CAREER_REVISION_SQL, &[&cid, &actor]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound(CAREER_NOT_FOUND_MSG.into()));
        };
        if row.try_get::<_, i32>(0).map_err(decode_err)? != expected_revision {
            return Err(conflict(ERR_CODE_CAREER_CONFLICT, CAREER_CONFLICT_MSG));
        }
        if client.query_opt(DELETE_CAREER_CAS_SQL, &[&cid, &actor, &expected_revision]).await.map_err(map_pg_error)?.is_none() {
            return Err(conflict(ERR_CODE_CAREER_CONFLICT, CAREER_CONFLICT_MSG));
        }
        Ok(json!({ "ok": true, "cacheCleanup": "not-applicable-link-only" }))
    }))
}

pub fn revoke_career(pool: &PgRwPool, actor_id: &str, career_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let cid = validate_uuid(career_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let Some(row) = client.query_opt(LOCK_CAREER_FOR_REVOKE_SQL, &[&cid, &actor]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound(CAREER_NOT_FOUND_MSG.into()));
        };
        let cur_rev: i32 = row.try_get(0).map_err(decode_err)?;
        let rights: String = row.try_get(1).map_err(decode_err)?;
        let visibility: String = row.try_get(2).map_err(decode_err)?;
        let mut content: Value = row.try_get(3).map_err(decode_err)?;
        if rights == "pending" && visibility == "private" { return Ok(json!({ "revision": cur_rev })); }
        if let Some(map) = content.as_object_mut() {
            map.insert("rights".into(), Value::String("pending".into()));
            map.insert("visibility".into(), Value::String("private".into()));
        }
        let content_text = serde_json::to_string(&content).map_err(|_| bad_input())?;
        let Some(updated) = client.query_opt(REVOKE_CAREER_SQL, &[&cid, &content_text, &actor, &cur_rev]).await.map_err(map_pg_error)? else {
            return Err(conflict(ERR_CODE_CAREER_CONFLICT, CAREER_CONFLICT_MSG));
        };
        let next_rev: i32 = updated.try_get(0).map_err(decode_err)?;
        let ver_id = random_uuid_v4();
        client.execute(INSERT_CAREER_VERSION_SQL, &[&ver_id, &cid, &next_rev, &content_text]).await.map_err(map_pg_error)?;
        Ok(json!({ "revision": next_rev }))
    }))
}

pub fn import_career_to_resume(
    pool: &PgRwPool, actor_id: &str, career_id: &str, version_id: &str, pen_name: &str, mutation_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let cid = validate_uuid(career_id)?;
    let vid = validate_uuid(version_id)?;
    let mid = validate_uuid(mutation_id)?;
    let clean_pen = validate_trimmed_text(Some(&Value::String(pen_name.to_string())), 1, 60)?;
    let req_digest = canonical_digest(&json!({ "careerId": cid, "versionId": vid, "penName": clean_pen }));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        client.query_opt(LOCK_IMPORT_RECEIPT_ADVISORY_SQL, &[&actor, &mid]).await.map_err(map_pg_error)?;
        if let Some(prev) = client.query_opt(SELECT_IMPORT_RECEIPT_SQL, &[&actor, &mid]).await.map_err(map_pg_error)? {
            if prev.try_get::<_, String>(0).map_err(decode_err)? != req_digest {
                return Err(conflict(ERR_CODE_MUTATION_REUSED, MUTATION_REUSED_MSG));
            }
            return prev.try_get(1).map_err(decode_err);
        }
        let Some(career_row) = client.query_opt(LOCK_CAREER_RIGHTS_SQL, &[&cid, &actor]).await.map_err(map_pg_error)? else {
            return Err(conflict(ERR_CODE_RIGHTS_REQUIRED, RIGHTS_REQUIRED_MSG));
        };
        let rights: String = career_row.try_get(0).map_err(decode_err)?;
        if rights == "pending" { return Err(conflict(ERR_CODE_RIGHTS_REQUIRED, RIGHTS_REQUIRED_MSG)); }
        let Some(ver_row) = client.query_opt(SELECT_CAREER_VERSION_CONTENT_SQL, &[&vid, &cid]).await.map_err(map_pg_error)? else {
            return Err(conflict(ERR_CODE_VERSION_INELIGIBLE, VERSION_INELIGIBLE_MSG));
        };
        let content: Value = ver_row.try_get(0).map_err(decode_err)?;
        if content.get("rights").and_then(Value::as_str) == Some("pending") {
            return Err(conflict(ERR_CODE_VERSION_INELIGIBLE, VERSION_INELIGIBLE_MSG));
        }
        client.query_opt(LOCK_RESUME_OWNER_ADVISORY_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let count: i32 = client.query_opt(COUNT_USER_RESUMES_SQL, &[&actor]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?.try_get(0).map_err(decode_err)?;
        if count >= MAX_RESUMES_PER_USER { return Err(PgRwError::RateLimited(RESUME_LIMIT_MSG.into())); }
        let title_str = content.get("title").and_then(Value::as_str).unwrap_or("경력");
        let role_val = content.get("role").cloned().unwrap_or(Value::Null);
        let contrib_str = content.get("contribution").and_then(Value::as_str).unwrap_or("");
        let resume_title = truncate_utf16(&format!("{title_str} 경력 이력서"), 100);
        let resume_body = json!({
            "penName": clean_pen, "summary": content.get("scope").cloned().unwrap_or(Value::Null),
            "roles": [role_val.clone()], "tools": [], "formats": [], "languages": [],
            "experiences": [{
                "title": title_str, "role": role_val,
                "startMonth": content.get("startMonth").cloned().unwrap_or(Value::Null),
                "endMonth": content.get("endMonth").cloned().unwrap_or(Value::Null),
                "episodeFrom": content.get("episodeFrom").cloned().unwrap_or(Value::Null),
                "episodeTo": content.get("episodeTo").cloned().unwrap_or(Value::Null),
                "contribution": contrib_str,
            }],
            "portfolio": [{
                "title": title_str, "url": content.get("portfolioUrl").cloned().unwrap_or(Value::Null),
                "contribution": truncate_utf16(contrib_str, 500), "permission": rights,
            }],
        });
        let resume_body_text = serde_json::to_string(&resume_body).map_err(|_| bad_input())?;
        let resume_id = random_uuid_v4();
        let resume_ver_id = random_uuid_v4();
        client.execute(INSERT_RESUME_SQL, &[&resume_id, &actor, &resume_title]).await.map_err(map_pg_error)?;
        client.execute(INSERT_RESUME_VERSION_SQL, &[&resume_ver_id, &resume_id, &resume_body_text]).await.map_err(map_pg_error)?;
        client.execute(INSERT_RESUME_CAREER_SOURCE_SQL, &[&resume_id, &cid, &vid]).await.map_err(map_pg_error)?;
        let result = json!({ "id": resume_id });
        let result_text = serde_json::to_string(&result).map_err(|_| bad_input())?;
        client.execute(INSERT_IMPORT_RECEIPT_SQL, &[&actor, &mid, &req_digest, &result_text]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

pub fn activity_summary(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_hiring_tx(&client).await?;
        lock_active_user(&client, &actor).await?;
        let total: i32 = client.query_opt(SUM_ACTIVITY_POINTS_SQL, &[&actor]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(UNAVAILABLE_STORE_MSG.into()))?.try_get(0).map_err(decode_err)?;
        let rows = client.query(LIST_ACTIVITY_EVENTS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut events = Vec::with_capacity(rows.len());
        for row in rows {
            events.push(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "kind": row.try_get::<_, String>(1).map_err(decode_err)?,
                "points": row.try_get::<_, i32>(2).map_err(decode_err)?,
                "occurredAt": row.try_get::<_, String>(3).map_err(decode_err)?,
            }));
        }
        let level = if total >= 150 { 4 } else if total >= 50 { 3 } else if total >= 10 { 2 } else { 1 };
        Ok(json!({ "points": total, "level": level, "label": "협업 참여 기록", "events": events, "hiringEffect": false, "verificationEffect": false }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        SET_LOCK_TIMEOUT_SQL, REQUIRE_HIRING_READY_SQL, LOCK_ACTIVE_USER_SQL, LOCK_CAREER_OWNER_ADVISORY_SQL,
        LOCK_RESUME_OWNER_ADVISORY_SQL, LOCK_IMPORT_RECEIPT_ADVISORY_SQL, LIST_CAREERS_SQL, LIST_GALLERY_SQL,
        SELECT_OWNED_CAREER_ID_SQL, LIST_CAREER_VERSIONS_SQL, LOCK_CAREER_REVISION_SQL, LOCK_CAREER_FOR_REVOKE_SQL,
        LOCK_CAREER_RIGHTS_SQL, COUNT_USER_CAREERS_SQL, INSERT_CAREER_SQL, UPDATE_CAREER_SQL, REVOKE_CAREER_SQL,
        INSERT_CAREER_VERSION_SQL, DELETE_CAREER_CAS_SQL, SELECT_IMPORT_RECEIPT_SQL, INSERT_IMPORT_RECEIPT_SQL,
        SELECT_CAREER_VERSION_CONTENT_SQL, COUNT_USER_RESUMES_SQL, INSERT_RESUME_SQL, INSERT_RESUME_VERSION_SQL,
        INSERT_RESUME_CAREER_SOURCE_SQL, SUM_ACTIVITY_POINTS_SQL, LIST_ACTIVITY_EVENTS_SQL,
    ];

    #[test]
    fn contains_zero_ddl_and_gallery_is_lock_free_public_only() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] {
                assert!(!upper.contains(forbidden), "unexpected DDL in {sql}");
            }
            assert!(!sql.contains(';'), "unexpected multi-statement SQL: {sql}");
        }
        assert!(!LIST_GALLERY_SQL.contains("FOR SHARE") && !LIST_GALLERY_SQL.contains("FOR UPDATE"));
        assert!(LIST_GALLERY_SQL.contains("c.visibility = 'public'") && LIST_GALLERY_SQL.contains("c.rights IN ('owned', 'authorized')") && LIST_GALLERY_SQL.contains("u.status = 'active'"));
        assert!(!REQUIRE_HIRING_READY_SQL.contains("FOR SHARE") && !REQUIRE_HIRING_READY_SQL.contains("FOR UPDATE"));
    }

    #[test]
    fn enforces_revision_cas_timestamptz_format_and_validation() {
        assert!(UPDATE_CAREER_SQL.contains("revision = $6::int4") && REVOKE_CAREER_SQL.contains("revision = $4::int4") && DELETE_CAREER_CAS_SQL.contains("revision = $3::int4"));
        assert!(LIST_CAREERS_SQL.contains(r#"to_char((c.updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#));
        assert!(LIST_CAREER_VERSIONS_SQL.contains(r#"to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#));
        assert!(LIST_ACTIVITY_EVENTS_SQL.contains(r#"to_char((a.occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#));
        assert!(LIST_ACTIVITY_EVENTS_SQL.contains("ORDER BY a.occurred_at DESC, a.id LIMIT 100"));
        assert!(SELECT_IMPORT_RECEIPT_SQL.contains(RESUME_IMPORT_ACTION) && INSERT_IMPORT_RECEIPT_SQL.contains(RESUME_IMPORT_ACTION));
        assert!(is_public_https_url("https://images.example.com/cover.png"));
        for bad in ["http://images.example.com/cover.png", "https://user@images.example.com/cover.png", "https://127.0.0.1/cover.png", "https://0x7f.0.0.1/cover.png", "https://images.example.com:8443/cover.png", "https://localhost/cover.png", "https://[::1]/cover.png"] {
            assert!(!is_public_https_url(bad), "should reject {bad}");
        }
        assert!(parse_career_input(&json!({ "title": "선화", "role": "lineart", "startMonth": "2026-01", "endMonth": null, "episodeFrom": 1, "episodeTo": 5, "scope": "범위", "contribution": "기여", "portfolioUrl": "https://example.com/work", "rights": "pending", "visibility": "public", "expectedRevision": 0 })).is_err());
        let parsed = parse_career_input(&json!({ "title": "선화", "role": "lineart", "startMonth": "2026-01", "endMonth": "2026-06", "episodeFrom": null, "episodeTo": null, "scope": "범위", "contribution": "기여", "portfolioUrl": "https://example.com/work", "rights": "owned", "visibility": "private", "expectedRevision": 0 })).unwrap();
        assert_eq!(parsed.content_json["coverImageUrl"], Value::Null);
    }
}
