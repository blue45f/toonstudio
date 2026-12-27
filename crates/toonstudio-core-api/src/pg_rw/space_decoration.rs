#![forbid(unsafe_code)]
//! `studio_virtual_space_decoration_layout`, `studio_virtual_space_custom_furniture`
//! PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS 패리티).
//! - 정본 스키마: `0094`·`0095`·`0096`·`0098` 마이그레이션
//! - 런타임 DDL 금지, `expectedRevision == 0` 생성 경로는 계정 단위 advisory xact lock으로 직렬화한다.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::http_types::percent_decode_str;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const SCOPE_KEY_MAX_UTF16: usize = 240;
pub const MAX_LAYOUTS_PER_USER: i32 = 1_000;
pub const MAX_PLACEMENTS: usize = 36;
pub const WORLD_DEFAULT_WIDTH: i32 = 1_280;
pub const WORLD_DEFAULT_HEIGHT: i32 = 960;
pub const WORLD_MAX: i32 = 8_192;
pub const SCALE_MIN: f64 = 0.5;
pub const SCALE_MAX: f64 = 2.0;
pub const FURNITURE_LIST_LIMIT: i64 = 60;
pub const FURNITURE_ID_MAX_UTF16: usize = 128;
pub const FURNITURE_NAME_MAX_CHARS: usize = 40;
pub const FURNITURE_MAX_EDGE: i32 = 1_024;
pub const FURNITURE_MIME_PNG: &str = "image/png";
pub const OBJECT_PATH_MAX_UTF16: usize = 512;
pub const DIGEST_MAX_LEN: usize = 128;
pub const PAYLOAD_TOO_LARGE_CODE: &str = "PAYLOAD_TOO_LARGE";
pub const PAYLOAD_TOO_LARGE_PREFIX: &str = "PAYLOAD_TOO_LARGE: ";

pub const DISTRICT_IDS: [&str; 7] = [
    "archive-grove", "story-terrace", "production-heights", "atelier-gardens",
    "review-falls", "commons-market", "sky-port",
];
pub const DECOR_TYPES: [&str; 17] = [
    "tree", "flower-bed", "bench", "lamp", "banner", "market-stall", "fountain", "portal", "rug",
    "sign", "parasol", "pet", "drawing-desk", "bookshelf", "review-board", "sofa", "custom",
];
pub const PRESET_KEYS: [&str; 4] = ["minimal", "creator-garden", "festival", "night-market"];
pub const PRESENTATION_MODES: [&str; 3] = ["minimal", "decorated", "festival"];

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const INACTIVE_USER_MSG: &str = "사용할 수 없는 계정이에요.";
const UNKNOWN_DISTRICT_MSG: &str = "알 수 없는 장소예요.";
const UNKNOWN_SCOPE_MSG: &str = "알 수 없는 배치 범위예요.";
const INVALID_BODY_MSG: &str = "배치 정보를 확인해 주세요.";
const INVALID_SCOPE_MSG: &str = "배치 범위를 확인해 주세요.";
const INVALID_PRESET_MSG: &str = "알 수 없는 미리보기예요.";
const INVALID_MODE_MSG: &str = "알 수 없는 연출 방식이에요.";
const INVALID_REVISION_MSG: &str = "저장 버전이 올바르지 않아요.";
const INVALID_WORLD_MSG: &str = "월드 크기가 허용 범위를 벗어났어요.";
const INVALID_LIST_MSG: &str = "가구 목록이 올바르지 않아요.";
const TOO_MANY_PLACEMENTS_MSG: &str = "가구 수는 36개를 넘을 수 없어요.";
const INVALID_PLACEMENT_MSG: &str = "가구 배치 값이 올바르지 않아요.";
const DUPLICATE_PLACEMENT_MSG: &str = "같은 가구가 두 번 포함되어 있어요.";
const INVALID_ASSET_MSG: &str = "사용자가 올리지 않은 가구는 배치할 수 없어요.";
const DISTRICT_MISMATCH_MSG: &str = "요청 경로와 본문의 장소가 달라요.";
const SCOPE_MISMATCH_MSG: &str = "요청 경로와 본문의 범위가 달라요.";
const STALE_REVISION_MSG: &str = "다른 기기가 먼저 저장했어요.";
const MAX_LAYOUTS_MSG: &str = "저장할 수 있는 공간 배치는 계정당 1000개까지예요. 쓰지 않는 배치를 정리한 뒤 다시 시도해 주세요.";
const INVALID_FURNITURE_MSG: &str = "가구 정보가 올바르지 않아요.";
const FURNITURE_CONFLICT_MSG: &str = "가구를 저장하지 못했어요.";
const FURNITURE_NOT_FOUND_MSG: &str = "가구를 찾을 수 없어요.";

const SELECT_USER_STATUS_SQL: &str = r#"SELECT COALESCE(status = 'active', false) FROM public."user" WHERE "id" = $1::text LIMIT 1"#;
const LAYOUT_USER_LOCK_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('decoration-layout:' || $1::text, 0))"#;
const SELECT_LAYOUT_SQL: &str = r#"SELECT "scopeKey", "districtKey", "presetKey", "presentationMode", "placements", "revision", "layoutWidth", "layoutHeight" FROM public."studio_virtual_space_decoration_layout" WHERE "userId" = $1::text AND "scopeKey" = $2::text LIMIT 1"#;
const COUNT_USER_LAYOUTS_SQL: &str = r#"SELECT count(*)::int4 FROM public."studio_virtual_space_decoration_layout" WHERE "userId" = $1::text"#;
const INSERT_LAYOUT_SQL: &str = r#"INSERT INTO public."studio_virtual_space_decoration_layout" ("userId", "scopeKey", "districtKey", "presetKey", "presentationMode", "placements", "revision", "layoutWidth", "layoutHeight") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, 1, $7::int4, $8::int4) ON CONFLICT ("userId", "scopeKey") DO NOTHING RETURNING "revision""#;
const UPDATE_LAYOUT_SQL: &str = r#"UPDATE public."studio_virtual_space_decoration_layout" SET "districtKey" = $3::text, "presetKey" = $4::text, "presentationMode" = $5::text, "placements" = $6::jsonb, "revision" = $7::int4, "layoutWidth" = $8::int4, "layoutHeight" = $9::int4, "updatedAt" = now() WHERE "userId" = $1::text AND "scopeKey" = $2::text AND "revision" = $10::int4 RETURNING "revision""#;
const LIST_FURNITURE_SQL: &str = r#"SELECT "id", "name", "width", "height", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."studio_virtual_space_custom_furniture" WHERE "userId" = $1::text ORDER BY "createdAt" DESC, "id" DESC LIMIT 60"#;
const COUNT_OWNED_FURNITURE_IDS_SQL: &str = r#"SELECT count(*)::int4 FROM public."studio_virtual_space_custom_furniture" WHERE "userId" = $1::text AND "id" = ANY($2::text[])"#;
const INSERT_FURNITURE_SQL: &str = r#"INSERT INTO public."studio_virtual_space_custom_furniture" ("id", "userId", "name", "mimeType", "objectPath", "digest", "width", "height", "byteLength") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::int4, $8::int4, $9::int4) ON CONFLICT ("id") DO NOTHING RETURNING "id", "name", "width", "height", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_FURNITURE_FOR_READ_SQL: &str = r#"SELECT "id", "userId", "name", "mimeType", "objectPath", "digest", "width", "height", "byteLength", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public."studio_virtual_space_custom_furniture" WHERE "id" = $1::text AND "userId" = $2::text LIMIT 1"#;

/// `insert_furniture`에 넘기는 저장 레코드(`userId`는 호출자의 `actor_id`로 강제한다).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFurnitureRecord {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub object_path: String,
    pub digest: String,
    pub width: i32,
    pub height: i32,
    pub byte_length: i32,
}

/// 서명 읽기 URL 발급을 위해 소유자 범위로 조회한 내부 가구 레코드(`objectPath`는 클라이언트에 노출하지 않는다).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FurnitureReadRecord {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub mime_type: String,
    pub object_path: String,
    pub digest: String,
    pub width: i32,
    pub height: i32,
    pub byte_length: i32,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq)]
struct SaveLayoutInput {
    scope_key: String,
    district_key: String,
    preset_key: String,
    presentation_mode: String,
    placements: Value,
    custom_asset_ids: Vec<String>,
    expected_revision: i32,
    layout_width: i32,
    layout_height: i32,
}

fn utf16_len(s: &str) -> usize { s.encode_utf16().count() }

fn has_control_char(value: &str) -> bool {
    value.chars().any(|c| { let code = c as u32; code <= 0x1f || (0x7f..=0x9f).contains(&code) })
}

fn is_valid_id(value: &str) -> bool {
    let b = value.as_bytes();
    !b.is_empty()
        && b.len() <= 64
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b[1..].iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'_' || *c == b'-')
}

fn strict_percent_decode(raw: &str) -> Option<String> {
    let b = raw.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            if i + 2 >= b.len() || !b[i + 1].is_ascii_hexdigit() || !b[i + 2].is_ascii_hexdigit() { return None; }
            i += 3;
        } else { i += 1; }
    }
    percent_decode_str(raw)
}

fn require_actor_id(actor_id: &str) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if trimmed.is_empty() || trimmed.contains('\u{0000}') { return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into())); }
    Ok(trimmed.to_string())
}

fn validate_district_key(raw: &str) -> Result<String, PgRwError> {
    if DISTRICT_IDS.contains(&raw) { Ok(raw.to_string()) } else { Err(PgRwError::NotFound(UNKNOWN_DISTRICT_MSG.into())) }
}

/// NestJS `readScope` 패리티: Express가 1회 디코드한 경로 세그먼트를 기준으로 엄격히 1회 디코드한다.
fn read_scope_key(raw: &str) -> Result<String, PgRwError> {
    let decoded = strict_percent_decode(raw).ok_or_else(|| PgRwError::NotFound(UNKNOWN_SCOPE_MSG.into()))?;
    if has_control_char(&decoded) { return Err(PgRwError::NotFound(UNKNOWN_SCOPE_MSG.into())); }
    let scope = decoded.trim();
    if scope.is_empty() || utf16_len(scope) > SCOPE_KEY_MAX_UTF16 { return Err(PgRwError::NotFound(UNKNOWN_SCOPE_MSG.into())); }
    Ok(scope.to_string())
}

fn read_furniture_id(raw: &str) -> Result<String, PgRwError> {
    if has_control_char(raw) { return Err(PgRwError::NotFound(FURNITURE_NOT_FOUND_MSG.into())); }
    let trimmed = raw.trim();
    if trimmed.is_empty() || utf16_len(trimmed) > FURNITURE_ID_MAX_UTF16 { return Err(PgRwError::NotFound(FURNITURE_NOT_FOUND_MSG.into())); }
    Ok(trimmed.to_string())
}

fn conflict_err(message: &str) -> PgRwError {
    PgRwError::Conflict { code: None, message: message.to_string(), details: None }
}

fn payload_too_large_err() -> PgRwError {
    PgRwError::Conflict { code: Some(PAYLOAD_TOO_LARGE_CODE.into()), message: format!("{PAYLOAD_TOO_LARGE_PREFIX}{MAX_LAYOUTS_MSG}"), details: None }
}

fn empty_layout_state(scope_key: &str, district_key: &str) -> Value {
    json!({
        "scopeKey": scope_key, "districtKey": district_key,
        "presetKey": "minimal", "presentationMode": "minimal",
        "placements": [], "revision": 0,
        "layoutWidth": WORLD_DEFAULT_WIDTH, "layoutHeight": WORLD_DEFAULT_HEIGHT,
    })
}

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()),
        "22P02" | "22P05" | "22021" | "23514" => PgRwError::BadRequest(INVALID_BODY_MSG.into()),
        "23505" => conflict_err(STALE_REVISION_MSG),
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

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

fn parse_layout_dim(value: Option<&Value>, default: i32) -> Result<i32, PgRwError> {
    let Some(n) = value.and_then(Value::as_f64) else { return Ok(default); };
    if !n.is_finite() || n.fract() != 0.0 || !(1.0..=f64::from(WORLD_MAX)).contains(&n) {
        return Err(conflict_err(INVALID_WORLD_MSG));
    }
    Ok(n as i32)
}

fn parse_placement(value: &Value) -> Result<(String, Option<String>, Value), PgRwError> {
    let invalid = || conflict_err(INVALID_PLACEMENT_MSG);
    let obj = value.as_object().ok_or_else(invalid)?;
    let id = obj.get("id").and_then(Value::as_str).filter(|s| is_valid_id(s)).ok_or_else(invalid)?;
    let kind = obj.get("type").and_then(Value::as_str).filter(|s| DECOR_TYPES.contains(s)).ok_or_else(invalid)?;
    let rotation = match obj.get("rotation").and_then(Value::as_f64) {
        Some(0.0) => 0_i32, Some(90.0) => 90_i32, Some(180.0) => 180_i32, Some(270.0) => 270_i32,
        _ => return Err(invalid()),
    };
    let asset_id = if kind == "custom" {
        Some(obj.get("assetId").and_then(Value::as_str).filter(|s| is_valid_id(s)).ok_or_else(invalid)?.to_string())
    } else if obj.get("assetId").is_some() {
        return Err(invalid());
    } else {
        None
    };
    let x = obj.get("x").filter(|v| v.as_f64().is_some_and(f64::is_finite)).ok_or_else(invalid)?.clone();
    let y = obj.get("y").filter(|v| v.as_f64().is_some_and(f64::is_finite)).ok_or_else(invalid)?.clone();
    let scale_val = obj.get("scale").ok_or_else(invalid)?;
    let scale_num = scale_val.as_f64().filter(|n| n.is_finite()).ok_or_else(invalid)?;
    if !(SCALE_MIN..=SCALE_MAX).contains(&scale_num) { return Err(invalid()); }
    let mut normalized = json!({ "id": id, "type": kind, "x": x, "y": y, "rotation": rotation, "scale": scale_val.clone() });
    if let (Some(aid), Some(map)) = (&asset_id, normalized.as_object_mut()) {
        map.insert("assetId".into(), json!(aid));
    }
    Ok((id.to_string(), asset_id, normalized))
}

/// `body.assetIds`가 없거나 배열이 아니면 빈 집합으로 취급해 custom 배치를 거절한다.
/// 추가로 `save_layout`이 참조된 custom `assetId`의 DB 소유권을 재검증한다.
fn parse_save_body(body: &Value, scope: &str, district: &str) -> Result<SaveLayoutInput, PgRwError> {
    let obj = body.as_object().ok_or_else(|| conflict_err(INVALID_BODY_MSG))?;
    let body_scope = obj.get("scopeKey").and_then(Value::as_str).unwrap_or("");
    if body_scope.is_empty() || utf16_len(body_scope) > SCOPE_KEY_MAX_UTF16 || has_control_char(body_scope) {
        return Err(conflict_err(INVALID_SCOPE_MSG));
    }
    let body_district = obj.get("districtKey").and_then(Value::as_str).filter(|s| DISTRICT_IDS.contains(s)).ok_or_else(|| conflict_err(UNKNOWN_DISTRICT_MSG))?;
    let preset_key = obj.get("presetKey").and_then(Value::as_str).filter(|s| PRESET_KEYS.contains(s)).ok_or_else(|| conflict_err(INVALID_PRESET_MSG))?;
    let presentation_mode = obj.get("presentationMode").and_then(Value::as_str).filter(|s| PRESENTATION_MODES.contains(s)).ok_or_else(|| conflict_err(INVALID_MODE_MSG))?;
    let expected_revision = obj.get("expectedRevision").and_then(Value::as_f64)
        .filter(|n| n.is_finite() && n.fract() == 0.0 && *n >= 0.0 && *n < f64::from(i32::MAX))
        .ok_or_else(|| conflict_err(INVALID_REVISION_MSG))? as i32;
    let layout_width = parse_layout_dim(obj.get("layoutWidth"), WORLD_DEFAULT_WIDTH)?;
    let layout_height = parse_layout_dim(obj.get("layoutHeight"), WORLD_DEFAULT_HEIGHT)?;
    let list = obj.get("placements").and_then(Value::as_array).ok_or_else(|| conflict_err(INVALID_LIST_MSG))?;
    if list.len() > MAX_PLACEMENTS { return Err(conflict_err(TOO_MANY_PLACEMENTS_MSG)); }
    let allowed_assets: HashSet<&str> = obj
        .get("assetIds")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let mut seen_ids = HashSet::with_capacity(list.len());
    let mut seen_custom_assets = HashSet::new();
    let mut custom_asset_ids = Vec::new();
    let mut placements = Vec::with_capacity(list.len());
    for item in list {
        let (pid, asset_id, normalized) = parse_placement(item)?;
        if !seen_ids.insert(pid) { return Err(conflict_err(DUPLICATE_PLACEMENT_MSG)); }
        if let Some(aid) = asset_id {
            if !allowed_assets.contains(aid.as_str()) { return Err(conflict_err(INVALID_ASSET_MSG)); }
            if seen_custom_assets.insert(aid.clone()) { custom_asset_ids.push(aid); }
        }
        placements.push(normalized);
    }
    if body_district != district { return Err(conflict_err(DISTRICT_MISMATCH_MSG)); }
    if body_scope != scope { return Err(conflict_err(SCOPE_MISMATCH_MSG)); }
    Ok(SaveLayoutInput {
        scope_key: scope.to_string(), district_key: district.to_string(),
        preset_key: preset_key.to_string(), presentation_mode: presentation_mode.to_string(),
        placements: Value::Array(placements), custom_asset_ids, expected_revision, layout_width, layout_height,
    })
}

fn validate_new_furniture_record(record: &NewFurnitureRecord) -> Result<NewFurnitureRecord, PgRwError> {
    let invalid = || PgRwError::BadRequest(INVALID_FURNITURE_MSG.into());
    if !is_valid_id(&record.id) || has_control_char(&record.name) { return Err(invalid()); }
    let name = record.name.trim();
    if name.is_empty() || name.chars().count() > FURNITURE_NAME_MAX_CHARS || record.mime_type != FURNITURE_MIME_PNG {
        return Err(invalid());
    }
    let path = record.object_path.as_str();
    if path.is_empty() || utf16_len(path) > OBJECT_PATH_MAX_UTF16 || has_control_char(path)
        || path.starts_with('/') || path.contains('\\')
        || path.split('/').any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(invalid());
    }
    if record.digest.is_empty() || record.digest.len() > DIGEST_MAX_LEN || has_control_char(&record.digest) {
        return Err(invalid());
    }
    if !(1..=FURNITURE_MAX_EDGE).contains(&record.width) || !(1..=FURNITURE_MAX_EDGE).contains(&record.height) || record.byte_length < 1 {
        return Err(invalid());
    }
    Ok(NewFurnitureRecord { name: name.to_string(), ..record.clone() })
}

async fn require_active_user_with_client(client: &PgRwClient<'_>, actor_id: &str) -> Result<(), PgRwError> {
    let Some(row) = client.query_opt(SELECT_USER_STATUS_SQL, &[&actor_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    };
    if !row.try_get::<_, bool>(0).map_err(decode_err)? {
        return Err(PgRwError::Forbidden(INACTIVE_USER_MSG.into()));
    }
    Ok(())
}

fn decode_layout_row(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "scopeKey": row.try_get::<_, String>(0).map_err(decode_err)?,
        "districtKey": row.try_get::<_, String>(1).map_err(decode_err)?,
        "presetKey": row.try_get::<_, String>(2).map_err(decode_err)?,
        "presentationMode": row.try_get::<_, String>(3).map_err(decode_err)?,
        "placements": row.try_get::<_, Value>(4).map_err(decode_err)?,
        "revision": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "layoutWidth": row.try_get::<_, i32>(6).map_err(decode_err)?,
        "layoutHeight": row.try_get::<_, i32>(7).map_err(decode_err)?,
    }))
}

async fn load_layout_with_client(client: &PgRwClient<'_>, actor_id: &str, scope_key: &str, district_key: &str) -> Result<Value, PgRwError> {
    match client.query_opt(SELECT_LAYOUT_SQL, &[&actor_id, &scope_key]).await.map_err(map_pg_error)? {
        Some(row) => decode_layout_row(&row),
        None => Ok(empty_layout_state(scope_key, district_key)),
    }
}

fn saved_layout_json(input: &SaveLayoutInput, revision: i32) -> Value {
    json!({
        "scopeKey": input.scope_key, "districtKey": input.district_key,
        "presetKey": input.preset_key, "presentationMode": input.presentation_mode,
        "placements": input.placements, "revision": revision,
        "layoutWidth": input.layout_width, "layoutHeight": input.layout_height,
    })
}

fn decode_furniture_summary(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?, "name": row.try_get::<_, String>(1).map_err(decode_err)?,
        "width": row.try_get::<_, i32>(2).map_err(decode_err)?, "height": row.try_get::<_, i32>(3).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(4).map_err(decode_err)?,
    }))
}

fn decode_furniture_read_record(row: &Row) -> Result<FurnitureReadRecord, PgRwError> {
    Ok(FurnitureReadRecord {
        id: row.try_get(0).map_err(decode_err)?, user_id: row.try_get(1).map_err(decode_err)?,
        name: row.try_get(2).map_err(decode_err)?, mime_type: row.try_get(3).map_err(decode_err)?,
        object_path: row.try_get(4).map_err(decode_err)?, digest: row.try_get(5).map_err(decode_err)?,
        width: row.try_get(6).map_err(decode_err)?, height: row.try_get(7).map_err(decode_err)?,
        byte_length: row.try_get(8).map_err(decode_err)?, created_at: row.try_get(9).map_err(decode_err)?,
    })
}

/// 가구 업로드(재인코딩·저장소 쓰기) 전에 호출자의 활성 계정 여부를 풀러 안전 조회로 확인한다.
pub fn verify_active_user(pool: &PgRwPool, user_id: &str) -> Result<(), PgRwError> {
    let actor = require_actor_id(user_id)?;
    pool.with_query_client(move |client| Box::pin(async move {
        require_active_user_with_client(&client, &actor).await
    }))
}

/// 저장된 배치를 읽는다. 아직 행이 없으면 `revision: 0` 기본 상태를 돌려준다.
pub fn get_layout(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, district_key: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let district = validate_district_key(district_key)?;
    let scope = read_scope_key(requested_scope_key)?;
    pool.with_query_client(move |client| Box::pin(async move {
        require_active_user_with_client(&client, &actor).await?;
        load_layout_with_client(&client, &actor, &scope, &district).await
    }))
}

/// 낙관적 동시성으로 배치를 저장한다.
/// - `expectedRevision == 0` 생성 경로는 계정 단위 advisory lock 안에서 상한(`>= 1000`)과 삽입을 원자적으로 처리한다.
/// - 상한 초과는 `PgRwError::Conflict { code: Some("PAYLOAD_TOO_LARGE"), message: "PAYLOAD_TOO_LARGE: ...", details: None }`로 반환한다.
/// - `expectedRevision > 0` 불일치는 `details: Some({ "current": <현재 상태> })`가 담긴 `PgRwError::Conflict`로 반환한다.
pub fn save_layout(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, district_key: &str, validated_body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let district = validate_district_key(district_key)?;
    let scope = read_scope_key(requested_scope_key)?;
    let body = validated_body.clone();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        require_active_user_with_client(&client, &actor).await?;
        let input = parse_save_body(&body, &scope, &district)?;
        if !input.custom_asset_ids.is_empty() {
            let owned: i32 = tx
                .query_one(COUNT_OWNED_FURNITURE_IDS_SQL, &[&actor, &input.custom_asset_ids])
                .await
                .map_err(map_pg_error)?
                .try_get(0)
                .map_err(decode_err)?;
            if usize::try_from(owned).ok() != Some(input.custom_asset_ids.len()) {
                return Err(PgRwError::Forbidden(INVALID_ASSET_MSG.into()));
            }
        }
        if input.expected_revision == 0 {
            tx.execute(LAYOUT_USER_LOCK_SQL, &[&actor]).await.map_err(map_pg_error)?;
            let total: i32 = tx.query_one(COUNT_USER_LAYOUTS_SQL, &[&actor]).await.map_err(map_pg_error)?.try_get(0).map_err(decode_err)?;
            if total >= MAX_LAYOUTS_PER_USER {
                return Err(payload_too_large_err());
            }
            let inserted = tx.query_opt(
                INSERT_LAYOUT_SQL,
                &[&actor, &input.scope_key, &input.district_key, &input.preset_key, &input.presentation_mode, &input.placements, &input.layout_width, &input.layout_height],
            ).await.map_err(map_pg_error)?;
            return if inserted.is_none() { Err(conflict_err(STALE_REVISION_MSG)) } else { Ok(saved_layout_json(&input, 1)) };
        }
        let next_revision = input.expected_revision.checked_add(1).ok_or_else(|| conflict_err(INVALID_REVISION_MSG))?;
        let updated = tx.query_opt(
            UPDATE_LAYOUT_SQL,
            &[&actor, &input.scope_key, &input.district_key, &input.preset_key, &input.presentation_mode, &input.placements, &next_revision, &input.layout_width, &input.layout_height, &input.expected_revision],
        ).await.map_err(map_pg_error)?;
        if updated.is_none() {
            let current = load_layout_with_client(&client, &actor, &scope, &district).await?;
            return Err(PgRwError::Conflict { code: None, message: STALE_REVISION_MSG.into(), details: Some(json!({ "current": current })) });
        }
        Ok(saved_layout_json(&input, next_revision))
    }))
}

/// 계정이 올린 가구 요약을 최신순 60건까지 반환한다(`objectPath`·`digest` 제외).
pub fn list_furniture(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    pool.with_query_client(move |client| Box::pin(async move {
        require_active_user_with_client(&client, &actor).await?;
        let rows = client.query(LIST_FURNITURE_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows { items.push(decode_furniture_summary(row)?); }
        Ok(Value::Array(items))
    }))
}

/// 업로드가 끝난 가구 메타데이터를 레지스트리에 저장한다(`ON CONFLICT ("id") DO NOTHING RETURNING`).
pub fn insert_furniture(pool: &PgRwPool, actor_id: &str, record: &NewFurnitureRecord) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let rec = validate_new_furniture_record(record)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        require_active_user_with_client(&client, &actor).await?;
        let row = tx.query_opt(
            INSERT_FURNITURE_SQL,
            &[&rec.id, &actor, &rec.name, &rec.mime_type, &rec.object_path, &rec.digest, &rec.width, &rec.height, &rec.byte_length],
        ).await.map_err(map_pg_error)?.ok_or_else(|| conflict_err(FURNITURE_CONFLICT_MSG))?;
        decode_furniture_summary(&row)
    }))
}

/// 서명 읽기 URL 발급용 가구 메타데이터를 소유자 범위로 조회한다. 타인 소유·미존재는 모두 `404`다.
pub fn get_furniture_for_read(pool: &PgRwPool, actor_id: &str, furniture_id: &str) -> Result<FurnitureReadRecord, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let fid = read_furniture_id(furniture_id)?;
    pool.with_query_client(move |client| Box::pin(async move {
        require_active_user_with_client(&client, &actor).await?;
        let row = client.query_opt(SELECT_FURNITURE_FOR_READ_SQL, &[&fid, &actor]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::NotFound(FURNITURE_NOT_FOUND_MSG.into()))?;
        decode_furniture_read_record(&row)
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 10] = [
        SELECT_USER_STATUS_SQL, LAYOUT_USER_LOCK_SQL, SELECT_LAYOUT_SQL, COUNT_USER_LAYOUTS_SQL,
        INSERT_LAYOUT_SQL, UPDATE_LAYOUT_SQL, LIST_FURNITURE_SQL, COUNT_OWNED_FURNITURE_IDS_SQL,
        INSERT_FURNITURE_SQL, SELECT_FURNITURE_FOR_READ_SQL,
    ];

    #[test]
    fn sql_constants_have_zero_ddl_and_match_rls_acl_columns() {
        let forbidden_ddl = [
            "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "CREATE INDEX",
            "DROP INDEX", "TRUNCATE", "GRANT ", "REVOKE ", "ROW LEVEL SECURITY",
        ];
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            for kw in forbidden_ddl { assert!(!u.contains(kw), "unexpected DDL keyword {kw} in {sql}"); }
        }
        assert!(SELECT_USER_STATUS_SQL.contains(r#"public."user""#) && SELECT_USER_STATUS_SQL.contains("status = 'active'"));
        assert!(LAYOUT_USER_LOCK_SQL.contains("pg_advisory_xact_lock(hashtextextended('decoration-layout:' || $1::text, 0))"));
        for col in [r#""userId""#, r#""scopeKey""#, r#""districtKey""#, r#""presetKey""#, r#""presentationMode""#, r#""placements""#, r#""revision""#, r#""layoutWidth""#, r#""layoutHeight""#] {
            assert!(SELECT_LAYOUT_SQL.contains(col) && INSERT_LAYOUT_SQL.contains(col), "missing {col}");
        }
        assert!(SELECT_LAYOUT_SQL.contains(r#"public."studio_virtual_space_decoration_layout""#) && SELECT_LAYOUT_SQL.contains(r#"WHERE "userId" = $1::text AND "scopeKey" = $2::text"#));
        assert!(COUNT_USER_LAYOUTS_SQL.contains(r#"WHERE "userId" = $1::text"#));
        assert!(INSERT_LAYOUT_SQL.contains(r#"ON CONFLICT ("userId", "scopeKey") DO NOTHING RETURNING "revision""#));
        assert!(UPDATE_LAYOUT_SQL.contains(r#""updatedAt" = now()"#) && UPDATE_LAYOUT_SQL.contains(r#"WHERE "userId" = $1::text AND "scopeKey" = $2::text AND "revision" = $10::int4"#));
        for col in [r#""id""#, r#""userId""#, r#""name""#, r#""mimeType""#, r#""objectPath""#, r#""digest""#, r#""width""#, r#""height""#, r#""byteLength""#, r#""createdAt""#] {
            assert!(SELECT_FURNITURE_FOR_READ_SQL.contains(col), "missing {col}");
        }
        assert!(LIST_FURNITURE_SQL.contains(r#"public."studio_virtual_space_custom_furniture""#) && LIST_FURNITURE_SQL.contains(r#"ORDER BY "createdAt" DESC, "id" DESC LIMIT 60"#));
        assert!(COUNT_OWNED_FURNITURE_IDS_SQL.contains(r#"public."studio_virtual_space_custom_furniture""#) && COUNT_OWNED_FURNITURE_IDS_SQL.contains(r#"WHERE "userId" = $1::text AND "id" = ANY($2::text[])"#));
        assert!(!LIST_FURNITURE_SQL.contains(r#""objectPath""#) && !LIST_FURNITURE_SQL.contains(r#""digest""#));
        let returning = INSERT_FURNITURE_SQL.split("RETURNING").nth(1).unwrap();
        assert!(INSERT_FURNITURE_SQL.contains(r#"ON CONFLICT ("id") DO NOTHING RETURNING"#) && !returning.contains(r#""objectPath""#) && !returning.contains(r#""digest""#));
        assert!(SELECT_FURNITURE_FOR_READ_SQL.contains(r#"WHERE "id" = $1::text AND "userId" = $2::text"#));
    }

    #[test]
    fn validates_district_and_scope_key_boundaries() {
        for district in DISTRICT_IDS { assert_eq!(validate_district_key(district).unwrap(), district); }
        for bad in ["", "moon-base", "SKY-PORT", "sky-port "] { assert!(matches!(validate_district_key(bad), Err(PgRwError::NotFound(_)))); }
        assert_eq!(read_scope_key(r#"["proj-1","office","personal"]"#).unwrap(), r#"["proj-1","office","personal"]"#);
        assert_eq!(read_scope_key("%5B%22proj-1%22%2C%22office%22%5D").unwrap(), r#"["proj-1","office"]"#);
        assert_eq!(read_scope_key("100%25").unwrap(), "100%");
        assert_eq!(read_scope_key(&"x".repeat(SCOPE_KEY_MAX_UTF16)).unwrap().len(), SCOPE_KEY_MAX_UTF16);
        assert_eq!(read_scope_key(&"😀".repeat(120)).unwrap().encode_utf16().count(), 240);
        for bad in ["", "   ", "%E0%A4%A", "%", "a%2", "%GG", "ok\0bad", "a\nb", "a\u{007f}b", "a\u{0085}b"] {
            assert!(matches!(read_scope_key(bad), Err(PgRwError::NotFound(_))), "expected NotFound for {bad:?}");
        }
        assert!(matches!(read_scope_key(&"x".repeat(SCOPE_KEY_MAX_UTF16 + 1)), Err(PgRwError::NotFound(_))));
        assert!(matches!(read_scope_key(&"😀".repeat(121)), Err(PgRwError::NotFound(_))));
    }

    #[test]
    fn validates_save_body_and_furniture_records() {
        let scope = r#"["proj-1","office","personal"]"#;
        let base = json!({
            "scopeKey": scope, "districtKey": "story-terrace",
            "presetKey": "minimal", "presentationMode": "minimal",
            "placements": [{ "id": "bench-1", "type": "bench", "x": 10, "y": 20, "rotation": 90, "scale": 1.25 }],
            "expectedRevision": 0, "layoutWidth": 1280, "layoutHeight": 960
        });
        let ok = parse_save_body(&base, scope, "story-terrace").unwrap();
        assert_eq!((ok.expected_revision, ok.layout_width, ok.layout_height), (0, 1280, 960));
        assert!(matches!(parse_save_body(&base, scope, "sky-port"), Err(PgRwError::Conflict { .. })));
        assert!(matches!(parse_save_body(&base, "other", "story-terrace"), Err(PgRwError::Conflict { .. })));
        let mut custom = base.clone();
        custom["placements"] = json!([
            { "id": "c-1", "type": "custom", "assetId": "furn-1", "x": 0, "y": 0, "rotation": 0, "scale": 1 },
            { "id": "c-2", "type": "custom", "assetId": "furn-1", "x": 12, "y": 8, "rotation": 90, "scale": 1 }
        ]);
        assert!(matches!(parse_save_body(&custom, scope, "story-terrace"), Err(PgRwError::Conflict { .. })));
        custom["assetIds"] = json!("furn-1");
        assert!(matches!(parse_save_body(&custom, scope, "story-terrace"), Err(PgRwError::Conflict { .. })));
        custom["assetIds"] = json!([]);
        assert!(matches!(parse_save_body(&custom, scope, "story-terrace"), Err(PgRwError::Conflict { .. })));
        custom["assetIds"] = json!(["furn-1"]);
        assert_eq!(parse_save_body(&custom, scope, "story-terrace").unwrap().custom_asset_ids, vec!["furn-1"]);
        let mut overflow_rev = base;
        overflow_rev["expectedRevision"] = json!(i32::MAX);
        assert!(matches!(parse_save_body(&overflow_rev, scope, "story-terrace"), Err(PgRwError::Conflict { .. })));
        let rec = NewFurnitureRecord {
            id: "f1a2b3".into(), name: "  나무 의자  ".into(), mime_type: FURNITURE_MIME_PNG.into(),
            object_path: format!("sha256/aa/{}", "a".repeat(64)), digest: format!("sha256:{}", "a".repeat(64)),
            width: 256, height: 171, byte_length: 512,
        };
        assert_eq!(validate_new_furniture_record(&rec).unwrap().name, "나무 의자");
        let mut bad_rec = rec;
        bad_rec.object_path = "sha256/../secret".into();
        assert!(matches!(validate_new_furniture_record(&bad_rec), Err(PgRwError::BadRequest(_))));
        assert!(matches!(payload_too_large_err(), PgRwError::Conflict { code: Some(ref c), ref message, details: None } if c == PAYLOAD_TOO_LARGE_CODE && message.starts_with(PAYLOAD_TOO_LARGE_PREFIX)));
    }

    #[test]
    fn maps_sqlstate_and_redacts_errors() {
        assert!(matches!(require_actor_id("   "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(require_actor_id("u\0id"), Err(PgRwError::Forbidden(_))));
        assert!(matches!(read_furniture_id("bad\0id"), Err(PgRwError::NotFound(_))));
        assert!(matches!(map_pg_sqlstate("23503", "fk".into()), PgRwError::Forbidden(_)));
        assert!(matches!(map_pg_sqlstate("22P02", "bad".into()), PgRwError::BadRequest(_)));
        assert!(matches!(map_pg_sqlstate("23514", "chk".into()), PgRwError::BadRequest(_)));
        assert!(matches!(map_pg_sqlstate("23505", "dup".into()), PgRwError::Conflict { .. }));
        let redacted = redact_pg_error_text(concat!("postgres", "://", "u:s3cr3t@127.0.0.1:5432/toonstudio failed"), "");
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3t")));
    }
}
