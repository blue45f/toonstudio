#![forbid(unsafe_code)]
//! `studio_virtual_space_booking`, `studio_virtual_space_waitlist_entry`,
//! `studio_virtual_space_gallery_like` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS 패리티).

use std::collections::BTreeMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::unix_timestamp_ms;
use crate::http_types::percent_decode_str;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const SCOPE_KEY_MAX_LENGTH: usize = 512;
pub const ID_MAX_LENGTH: usize = 128;
pub const SPACE_NAME_MAX_LENGTH: usize = 80;
pub const CAPACITY_MAX: i32 = 1_000;
pub const MAX_BOOKERS: usize = 30;
pub const BOOKER_NAME_MAX_LENGTH: usize = 80;
pub const MAX_EQUIPMENT_TAGS: usize = 10;
pub const EQUIPMENT_TAG_MAX_LENGTH: usize = 30;
pub const NOTE_MAX_LENGTH: usize = 200;
pub const MAX_BOOKING_DURATION_MS: i64 = 31 * 24 * 60 * 60 * 1_000;
pub const PAST_START_GRACE_MS: i64 = 10 * 60 * 1_000;
pub const LIKED_BY_RESPONSE_CAP: usize = 500;
pub const PERSONAL_HOME_WORK_ID: &str = "virtual-demo:personal-home";
const MAX_SAFE_INTEGER_F64: f64 = 9_007_199_254_740_991.0;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const INACTIVE_USER_MSG: &str = "사용할 수 없는 계정이에요.";
const UNKNOWN_SCOPE_MSG: &str = "알 수 없는 공간 범위예요.";
const SCOPE_FORBIDDEN_MSG: &str = "이 공간의 예약과 좋아요를 볼 권한이 없어요.";
const INVALID_BOOKING_MSG: &str = "예약 정보가 올바르지 않아요.";
const CAPACITY_EXCEEDED_MSG: &str = "예약자 수가 수용 인원을 초과했어요.";
const INVALID_TIME_RANGE_MSG: &str = "예약 시간 범위가 올바르지 않아요.";
const PAST_START_MSG: &str = "과거 시간에는 예약할 수 없어요.";
const BOOKING_NOT_FOUND_MSG: &str = "예약을 찾을 수 없어요.";
const WAITLIST_NOT_FOUND_MSG: &str = "대기 신청을 찾을 수 없어요.";
const BOOKING_OWNER_MSG: &str = "다른 사용자의 예약은 취소할 수 없어요.";
const WAITLIST_OWNER_MSG: &str = "다른 사용자의 대기 신청은 취소할 수 없어요.";
const DUPLICATE_BOOKING_MSG: &str = "이미 처리된 예약이에요.";
const DUPLICATE_WAITLIST_MSG: &str = "이미 처리된 대기 신청이에요.";
const OVERLAP_BOOKING_MSG: &str = "선택한 시간대에 이미 예약이 있어요.";
const INVALID_FRAME_MSG: &str = "프레임 정보가 올바르지 않아요.";

const SELECT_USER_STATUS_SQL: &str = r#"SELECT COALESCE(status = 'active', false) FROM "user" WHERE "id" = $1::text LIMIT 1"#;
const SELECT_WORK_OWNER_SQL: &str = r#"SELECT "userId"::text FROM "creator_work" WHERE "id" = $1::text LIMIT 1"#;
const SELECT_ACTIVE_COLLABORATOR_SQL: &str = r#"SELECT "role"::text FROM "creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text AND status = 'active' LIMIT 1"#;
const BOOKING_LOCK_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('virtual-space-booking:' || $1::text || ':' || $2::text, 0))"#;
const LIKE_LOCK_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('virtual-space-gallery-like:' || $1::text || ':' || $2::text, 0))"#;
const LIST_BOOKINGS_SQL: &str = r#"SELECT "id", "spaceId", "spaceName", "capacity", "equipmentTags", "startsAt", "endsAt", "bookerNames", "note", "createdByUserId", status FROM "studio_virtual_space_booking" WHERE "scopeKey" = $1::text ORDER BY "startsAt" ASC"#;
const LIST_WAITLIST_SQL: &str = r#"SELECT "id", "spaceId", "spaceName", "capacity", "equipmentTags", "startsAt", "endsAt", "bookerNames", "note", "createdByUserId", "requestedAt" FROM "studio_virtual_space_waitlist_entry" WHERE "scopeKey" = $1::text ORDER BY "requestedAt" ASC, "id" ASC"#;
const SELECT_BOOKING_META_SQL: &str = r#"SELECT "scopeKey", "createdByUserId" FROM "studio_virtual_space_booking" WHERE "id" = $1::text LIMIT 1"#;
const SELECT_BOOKING_FOR_CANCEL_SQL: &str = r#"SELECT "scopeKey", "spaceId", "createdByUserId", status FROM "studio_virtual_space_booking" WHERE "id" = $1::text LIMIT 1"#;
const LOCK_BOOKING_FOR_CANCEL_SQL: &str = r#"SELECT "scopeKey", "spaceId", "createdByUserId", status FROM "studio_virtual_space_booking" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const FIND_OVERLAP_BOOKING_SQL: &str = r#"SELECT "id" FROM "studio_virtual_space_booking" WHERE "scopeKey" = $1::text AND "spaceId" = $2::text AND status = 'confirmed' AND "startsAt" < $3::bigint AND "endsAt" > $4::bigint LIMIT 1"#;
const INSERT_BOOKING_SQL: &str = r#"INSERT INTO "studio_virtual_space_booking" ("id", "scopeKey", "spaceId", "spaceName", "capacity", "equipmentTags", "startsAt", "endsAt", "bookerNames", "note", status, "createdByUserId") VALUES ($1::text, $2::text, $3::text, $4::text, $5::integer, $6::jsonb, $7::bigint, $8::bigint, $9::jsonb, $10::text, 'confirmed', $11::text) ON CONFLICT ("id") DO NOTHING"#;
const CANCEL_BOOKING_SQL: &str = r#"UPDATE "studio_virtual_space_booking" SET status = 'cancelled', "updatedAt" = now() WHERE "id" = $1::text AND "scopeKey" = $2::text"#;
const SELECT_PROMOTABLE_WAITLIST_SQL: &str = r#"SELECT w."id", w."spaceId", w."spaceName", w."capacity", w."equipmentTags", w."startsAt", w."endsAt", w."bookerNames", w."note", w."createdByUserId" FROM "studio_virtual_space_waitlist_entry" w WHERE w."scopeKey" = $1::text AND w."spaceId" = $2::text AND NOT EXISTS (SELECT 1 FROM "studio_virtual_space_booking" b WHERE b."scopeKey" = $1::text AND b.status = 'confirmed' AND b."startsAt" < w."endsAt" AND b."endsAt" > w."startsAt") ORDER BY w."requestedAt" ASC, w."id" ASC LIMIT 1 FOR UPDATE OF w"#;
const SELECT_WAITLIST_META_SQL: &str = r#"SELECT "scopeKey", "createdByUserId" FROM "studio_virtual_space_waitlist_entry" WHERE "id" = $1::text LIMIT 1"#;
const SELECT_WAITLIST_FOR_LEAVE_SQL: &str = r#"SELECT "scopeKey", "spaceId", "createdByUserId" FROM "studio_virtual_space_waitlist_entry" WHERE "id" = $1::text LIMIT 1"#;
const LOCK_WAITLIST_FOR_LEAVE_SQL: &str = r#"SELECT "scopeKey", "spaceId", "createdByUserId" FROM "studio_virtual_space_waitlist_entry" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const INSERT_WAITLIST_SQL: &str = r#"INSERT INTO "studio_virtual_space_waitlist_entry" ("id", "scopeKey", "spaceId", "spaceName", "capacity", "equipmentTags", "startsAt", "endsAt", "bookerNames", "note", "requestedAt", "createdByUserId") VALUES ($1::text, $2::text, $3::text, $4::text, $5::integer, $6::jsonb, $7::bigint, $8::bigint, $9::jsonb, $10::text, $11::bigint, $12::text) ON CONFLICT ("id") DO NOTHING"#;
const DELETE_WAITLIST_SQL: &str = r#"DELETE FROM "studio_virtual_space_waitlist_entry" WHERE "id" = $1::text AND "scopeKey" = $2::text"#;
const LIST_GALLERY_LIKES_SQL: &str = r#"SELECT "frameId", "userId" FROM "studio_virtual_space_gallery_like" WHERE "scopeKey" = $1::text ORDER BY "frameId" ASC, "createdAt" ASC, "userId" ASC"#;
const DELETE_GALLERY_LIKE_SQL: &str = r#"DELETE FROM "studio_virtual_space_gallery_like" WHERE "scopeKey" = $1::text AND "frameId" = $2::text AND "userId" = $3::text"#;
const INSERT_GALLERY_LIKE_SQL: &str = r#"INSERT INTO "studio_virtual_space_gallery_like" ("scopeKey", "frameId", "userId") VALUES ($1::text, $2::text, $3::text) ON CONFLICT ("scopeKey", "frameId", "userId") DO NOTHING"#;
const COUNT_FRAME_LIKES_SQL: &str = r#"SELECT count(*)::bigint FROM "studio_virtual_space_gallery_like" WHERE "scopeKey" = $1::text AND "frameId" = $2::text"#;
const LIST_FRAME_LIKERS_SQL: &str = r#"SELECT "userId" FROM "studio_virtual_space_gallery_like" WHERE "scopeKey" = $1::text AND "frameId" = $2::text ORDER BY "createdAt" ASC, "userId" ASC LIMIT $3::bigint"#;
const LIST_FRAME_LIKERS_EXCEPT_SQL: &str = r#"SELECT "userId" FROM "studio_virtual_space_gallery_like" WHERE "scopeKey" = $1::text AND "frameId" = $2::text AND "userId" <> $3::text ORDER BY "createdAt" ASC, "userId" ASC LIMIT $4::bigint"#;

#[derive(Debug, Clone, PartialEq, Eq)]
struct BookingInput {
    id: String,
    space_id: String,
    space_name: String,
    capacity: i32,
    equipment_tags: Value,
    starts_at: i64,
    ends_at: i64,
    booker_names: Value,
    note: String,
}

/// NestJS `privateScopeStorageKey`와 동일한 계정 전용 범위 저장 키.
pub fn private_storage_key(actor_id: &str, requested_scope_key: &str) -> String {
    format!("private:{actor_id}|{requested_scope_key}")
}

/// 끝과 시작이 맞닿은 예약은 겹침으로 보지 않는다.
pub fn time_ranges_overlap(a_start: i64, a_end: i64, b_start: i64, b_end: i64) -> bool {
    a_start < b_end && b_start < a_end
}

fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

fn reject_nul(value: &str, message: &str) -> Result<(), PgRwError> {
    if value.contains('\u{0000}') { Err(PgRwError::BadRequest(message.into())) } else { Ok(()) }
}

fn require_actor_id(actor_id: &str) -> Result<String, PgRwError> {
    let trimmed = actor_id.trim();
    if trimmed.is_empty() || trimmed.contains('\u{0000}') {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn read_scope_key(raw: &str) -> Result<String, PgRwError> {
    reject_nul(raw, INVALID_BOOKING_MSG)?;
    let decoded = percent_decode_str(raw).unwrap_or_else(|| raw.to_string());
    reject_nul(&decoded, INVALID_BOOKING_MSG)?;
    let scope = decoded.trim();
    if scope.is_empty() || utf16_len(scope) > SCOPE_KEY_MAX_LENGTH {
        return Err(PgRwError::NotFound(UNKNOWN_SCOPE_MSG.into()));
    }
    Ok(scope.to_string())
}

fn read_scope_work_id(scope_key: &str) -> Option<String> {
    let parsed: Value = serde_json::from_str(scope_key).ok()?;
    let first = parsed.as_array()?.first()?.as_str()?;
    (!first.is_empty() && utf16_len(first) <= ID_MAX_LENGTH).then(|| first.to_string())
}

fn read_trimmed_text(raw: &str, max_utf16: usize) -> Option<String> {
    let trimmed = raw.trim();
    (!trimmed.is_empty() && utf16_len(trimmed) <= max_utf16).then(|| trimmed.to_string())
}

fn read_id_param(raw: &str, not_found_msg: &str) -> Result<String, PgRwError> {
    reject_nul(raw, INVALID_BOOKING_MSG)?;
    read_trimmed_text(raw, ID_MAX_LENGTH).ok_or_else(|| PgRwError::NotFound(not_found_msg.into()))
}

fn read_frame_id(raw: &str) -> Result<String, PgRwError> {
    reject_nul(raw, INVALID_FRAME_MSG)?;
    read_trimmed_text(raw, ID_MAX_LENGTH).ok_or_else(|| PgRwError::BadRequest(INVALID_FRAME_MSG.into()))
}

fn read_string_list(value: &Value, max_count: usize, max_item_utf16: usize) -> Option<Vec<String>> {
    let arr = value.as_array().filter(|a| a.len() <= max_count)?;
    let mut out = Vec::new();
    for item in arr {
        let raw = item.as_str()?;
        if raw.contains('\u{0000}') { return None; }
        let mut units = 0_usize;
        let clipped: String = raw.trim().chars()
            .take_while(|c| { units += c.len_utf16(); units <= max_item_utf16 })
            .collect();
        if !clipped.is_empty() && !out.contains(&clipped) { out.push(clipped); }
    }
    Some(out)
}

fn read_epoch_ms(value: Option<&Value>) -> Option<i64> {
    let n = value?.as_f64().filter(|x| x.is_finite())?.floor();
    (n.abs() <= MAX_SAFE_INTEGER_F64).then_some(n as i64)
}

fn string_array_jsonb(value: &Value) -> Vec<String> {
    value.as_array()
        .map(|arr| arr.iter().filter_map(Value::as_str).map(str::to_string).collect())
        .unwrap_or_default()
}

fn parse_booking_input(body: &Value, now_ms: i64) -> Result<BookingInput, PgRwError> {
    let invalid = || PgRwError::BadRequest(INVALID_BOOKING_MSG.into());
    let obj = body.as_object().ok_or_else(invalid)?;
    let field = |name: &str, max_utf16: usize| -> Result<String, PgRwError> {
        let raw = obj.get(name).and_then(Value::as_str).ok_or_else(invalid)?;
        reject_nul(raw, INVALID_BOOKING_MSG)?;
        read_trimmed_text(raw, max_utf16).ok_or_else(invalid)
    };
    let capacity = obj.get("capacity").and_then(Value::as_f64)
        .filter(|n| n.is_finite() && n.fract() == 0.0 && (1.0..=f64::from(CAPACITY_MAX)).contains(n))
        .ok_or_else(invalid)? as i32;
    let tags = match obj.get("equipmentTags") {
        None | Some(Value::Null) => Vec::new(),
        Some(v) => read_string_list(v, MAX_EQUIPMENT_TAGS, EQUIPMENT_TAG_MAX_LENGTH).ok_or_else(invalid)?,
    };
    let bookers = obj.get("bookerNames")
        .and_then(|v| read_string_list(v, MAX_BOOKERS, BOOKER_NAME_MAX_LENGTH))
        .filter(|list| !list.is_empty())
        .ok_or_else(invalid)?;
    let note_raw = match obj.get("note") {
        None | Some(Value::Null) => "",
        Some(v) => v.as_str().ok_or_else(invalid)?,
    };
    reject_nul(note_raw, INVALID_BOOKING_MSG)?;
    if utf16_len(note_raw) > NOTE_MAX_LENGTH { return Err(invalid()); }
    let starts_at = read_epoch_ms(obj.get("startsAt")).ok_or_else(invalid)?;
    let ends_at = read_epoch_ms(obj.get("endsAt")).ok_or_else(invalid)?;
    if bookers.len() > capacity as usize { return Err(PgRwError::BadRequest(CAPACITY_EXCEEDED_MSG.into())); }
    if ends_at.checked_sub(starts_at).is_none_or(|d| d <= 0 || d > MAX_BOOKING_DURATION_MS) {
        return Err(PgRwError::BadRequest(INVALID_TIME_RANGE_MSG.into()));
    }
    if starts_at < now_ms.saturating_sub(PAST_START_GRACE_MS) {
        return Err(PgRwError::BadRequest(PAST_START_MSG.into()));
    }
    Ok(BookingInput {
        id: field("id", ID_MAX_LENGTH)?,
        space_id: field("spaceId", ID_MAX_LENGTH)?,
        space_name: field("spaceName", SPACE_NAME_MAX_LENGTH)?,
        capacity,
        equipment_tags: Value::Array(tags.into_iter().map(Value::String).collect()),
        starts_at,
        ends_at,
        booker_names: Value::Array(bookers.into_iter().map(Value::String).collect()),
        note: note_raw.trim().to_string(),
    })
}

fn conflict_err(message: &str) -> PgRwError {
    PgRwError::Conflict { code: None, message: message.to_string(), details: None }
}

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()),
        "22P02" | "22P05" | "22021" | "23514" => PgRwError::BadRequest(INVALID_BOOKING_MSG.into()),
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

fn decode_slot_json(row: &Row, extra_key: &str, extra_val: Value) -> Result<Value, PgRwError> {
    let tags: Value = row.try_get(4).map_err(decode_err)?;
    let bookers: Value = row.try_get(7).map_err(decode_err)?;
    let mut obj = json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "spaceId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "spaceName": row.try_get::<_, String>(2).map_err(decode_err)?,
        "capacity": row.try_get::<_, i32>(3).map_err(decode_err)?,
        "equipmentTags": string_array_jsonb(&tags),
        "startsAt": row.try_get::<_, i64>(5).map_err(decode_err)?,
        "endsAt": row.try_get::<_, i64>(6).map_err(decode_err)?,
        "bookerNames": string_array_jsonb(&bookers),
        "note": row.try_get::<_, String>(8).map_err(decode_err)?,
        "createdByUserId": row.try_get::<_, String>(9).map_err(decode_err)?,
    });
    if let Some(map) = obj.as_object_mut() {
        map.insert(extra_key.to_string(), extra_val);
    }
    Ok(obj)
}

fn build_gallery_likes_frames(rows: &[(String, String)]) -> Value {
    let mut grouped: BTreeMap<&str, (usize, Vec<&str>)> = BTreeMap::new();
    for (frame_id, user_id) in rows {
        let entry = grouped.entry(frame_id.as_str()).or_insert((0, Vec::new()));
        entry.0 += 1;
        if entry.1.len() < LIKED_BY_RESPONSE_CAP { entry.1.push(user_id.as_str()); }
    }
    let mut frames = Map::with_capacity(grouped.len());
    for (frame_id, (likes, liked_by)) in grouped {
        frames.insert(frame_id.to_string(), json!({ "likes": likes, "likedBy": liked_by }));
    }
    Value::Object(frames)
}

async fn resolve_access_with_client(client: &PgRwClient<'_>, actor_id: &str, requested_key: &str) -> Result<String, PgRwError> {
    let Some(user_row) = client.query_opt(SELECT_USER_STATUS_SQL, &[&actor_id]).await.map_err(map_pg_error)? else {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into()));
    };
    if !user_row.try_get::<_, bool>(0).map_err(decode_err)? {
        return Err(PgRwError::Forbidden(INACTIVE_USER_MSG.into()));
    }
    let Some(work_id) = read_scope_work_id(requested_key).filter(|id| id != PERSONAL_HOME_WORK_ID) else {
        return Ok(private_storage_key(actor_id, requested_key));
    };
    let Some(work_row) = client.query_opt(SELECT_WORK_OWNER_SQL, &[&work_id]).await.map_err(map_pg_error)? else {
        return Ok(private_storage_key(actor_id, requested_key));
    };
    if work_row.try_get::<_, String>(0).map_err(decode_err)? == actor_id {
        return Ok(requested_key.to_string());
    }
    match client.query_opt(SELECT_ACTIVE_COLLABORATOR_SQL, &[&work_id, &actor_id]).await.map_err(map_pg_error)? {
        Some(_) => Ok(requested_key.to_string()),
        None => Err(PgRwError::Forbidden(SCOPE_FORBIDDEN_MSG.into())),
    }
}

async fn load_snapshot_with_client(client: &PgRwClient<'_>, requested_key: &str, storage_key: &str) -> Result<Value, PgRwError> {
    let booking_rows = client.query(LIST_BOOKINGS_SQL, &[&storage_key]).await.map_err(map_pg_error)?;
    let waitlist_rows = client.query(LIST_WAITLIST_SQL, &[&storage_key]).await.map_err(map_pg_error)?;
    let mut bookings = Vec::with_capacity(booking_rows.len());
    for row in &booking_rows {
        let raw_status: String = row.try_get(10).map_err(decode_err)?;
        let status = if raw_status == "cancelled" { "cancelled" } else { "confirmed" };
        bookings.push(decode_slot_json(row, "status", json!(status))?);
    }
    let mut waitlist = Vec::with_capacity(waitlist_rows.len());
    for row in &waitlist_rows {
        let requested_at: i64 = row.try_get(10).map_err(decode_err)?;
        waitlist.push(decode_slot_json(row, "requestedAt", json!(requested_at))?);
    }
    Ok(json!({ "scopeKey": requested_key, "bookings": bookings, "waitlist": waitlist }))
}

async fn check_existing_owner(tx: &Transaction<'_>, sql: &str, id: &str, storage_key: &str, actor: &str, conflict_msg: &str) -> Result<bool, PgRwError> {
    let Some(existing) = tx.query_opt(sql, &[&id]).await.map_err(map_pg_error)? else {
        return Ok(false);
    };
    let scope: String = existing.try_get(0).map_err(decode_err)?;
    let owner: String = existing.try_get(1).map_err(decode_err)?;
    if scope == storage_key && owner == actor { Ok(true) } else { Err(conflict_err(conflict_msg)) }
}

async fn insert_booking_row(tx: &Transaction<'_>, storage_key: &str, slot: &BookingInput, owner: &str) -> Result<u64, PgRwError> {
    tx.execute(
        INSERT_BOOKING_SQL,
        &[&slot.id, &storage_key, &slot.space_id, &slot.space_name, &slot.capacity, &slot.equipment_tags, &slot.starts_at, &slot.ends_at, &slot.booker_names, &slot.note, &owner],
    ).await.map_err(map_pg_error)
}

pub fn verify_user_and_scope_access(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str) -> Result<String, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    pool.with_query_client(move |client| Box::pin(async move {
        resolve_access_with_client(&client, &actor, &requested_key).await
    }))
}

pub fn get_snapshot(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    pool.with_query_client(move |client| Box::pin(async move {
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        load_snapshot_with_client(&client, &requested_key, &storage_key).await
    }))
}

fn parse_json_body(raw_body: &[u8], invalid_msg: &str) -> Result<Value, PgRwError> {
    serde_json::from_slice(raw_body).map_err(|_| PgRwError::BadRequest(invalid_msg.into()))
}

fn decode_raw_id_param(raw: &str, not_found_msg: &str) -> Result<String, PgRwError> {
    let decoded = percent_decode_str(raw).ok_or_else(|| PgRwError::NotFound(not_found_msg.into()))?;
    read_id_param(&decoded, not_found_msg)
}

pub fn create_booking(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, raw_body: &[u8]) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    let body_bytes = raw_body.to_vec();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        let input = parse_json_body(&body_bytes, "요청 본문 JSON 형식이 올바르지 않아요.")?;
        let slot = parse_booking_input(&input, unix_timestamp_ms() as i64)?;
        tx.execute(BOOKING_LOCK_SQL, &[&storage_key, &slot.space_id]).await.map_err(map_pg_error)?;
        if check_existing_owner(tx, SELECT_BOOKING_META_SQL, &slot.id, &storage_key, &actor, DUPLICATE_BOOKING_MSG).await? {
            return load_snapshot_with_client(&client, &requested_key, &storage_key).await;
        }
        if tx.query_opt(FIND_OVERLAP_BOOKING_SQL, &[&storage_key, &slot.space_id, &slot.ends_at, &slot.starts_at]).await.map_err(map_pg_error)?.is_some() {
            return Err(conflict_err(OVERLAP_BOOKING_MSG));
        }
        if insert_booking_row(tx, &storage_key, &slot, &actor).await? == 0
            && !check_existing_owner(tx, SELECT_BOOKING_META_SQL, &slot.id, &storage_key, &actor, DUPLICATE_BOOKING_MSG).await?
        {
            return Err(conflict_err(DUPLICATE_BOOKING_MSG));
        }
        load_snapshot_with_client(&client, &requested_key, &storage_key).await
    }))
}

struct LockOwnedRowSpec<'a> {
    initial_sql: &'a str,
    lock_sql: &'a str,
    not_found_msg: &'a str,
    owner_msg: &'a str,
}

async fn lock_owned_row(tx: &Transaction<'_>, spec: LockOwnedRowSpec<'_>, id: &str, storage_key: &str, actor: &str) -> Result<Row, PgRwError> {
    let not_found = || PgRwError::NotFound(spec.not_found_msg.into());
    let initial = tx.query_opt(spec.initial_sql, &[&id]).await.map_err(map_pg_error)?.ok_or_else(not_found)?;
    if initial.try_get::<_, String>(0).map_err(decode_err)? != storage_key { return Err(not_found()); }
    let space_id: String = initial.try_get(1).map_err(decode_err)?;
    tx.execute(BOOKING_LOCK_SQL, &[&storage_key, &space_id]).await.map_err(map_pg_error)?;
    let locked = tx.query_opt(spec.lock_sql, &[&id]).await.map_err(map_pg_error)?.ok_or_else(not_found)?;
    if locked.try_get::<_, String>(0).map_err(decode_err)? != storage_key { return Err(not_found()); }
    if locked.try_get::<_, String>(2).map_err(decode_err)? != actor { return Err(PgRwError::Forbidden(spec.owner_msg.into())); }
    Ok(locked)
}

pub fn cancel_booking(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, raw_booking_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    let raw_bid = raw_booking_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        let bid = decode_raw_id_param(&raw_bid, BOOKING_NOT_FOUND_MSG)?;
        let locked = lock_owned_row(tx, LockOwnedRowSpec { initial_sql: SELECT_BOOKING_FOR_CANCEL_SQL, lock_sql: LOCK_BOOKING_FOR_CANCEL_SQL, not_found_msg: BOOKING_NOT_FOUND_MSG, owner_msg: BOOKING_OWNER_MSG }, &bid, &storage_key, &actor).await?;
        let locked_space_id: String = locked.try_get(1).map_err(decode_err)?;
        if locked.try_get::<_, String>(3).map_err(decode_err)? == "cancelled" {
            return load_snapshot_with_client(&client, &requested_key, &storage_key).await;
        }
        tx.execute(CANCEL_BOOKING_SQL, &[&bid, &storage_key]).await.map_err(map_pg_error)?;
        if let Some(cand) = tx.query_opt(SELECT_PROMOTABLE_WAITLIST_SQL, &[&storage_key, &locked_space_id]).await.map_err(map_pg_error)? {
            let promoted = BookingInput {
                id: cand.try_get(0).map_err(decode_err)?, space_id: cand.try_get(1).map_err(decode_err)?,
                space_name: cand.try_get(2).map_err(decode_err)?, capacity: cand.try_get(3).map_err(decode_err)?,
                equipment_tags: cand.try_get(4).map_err(decode_err)?, starts_at: cand.try_get(5).map_err(decode_err)?,
                ends_at: cand.try_get(6).map_err(decode_err)?, booker_names: cand.try_get(7).map_err(decode_err)?,
                note: cand.try_get(8).map_err(decode_err)?,
            };
            let w_owner: String = cand.try_get(9).map_err(decode_err)?;
            if insert_booking_row(tx, &storage_key, &promoted, &w_owner).await? > 0 {
                tx.execute(DELETE_WAITLIST_SQL, &[&promoted.id, &storage_key]).await.map_err(map_pg_error)?;
            }
        }
        load_snapshot_with_client(&client, &requested_key, &storage_key).await
    }))
}

pub fn join_waitlist(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, raw_body: &[u8]) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    let body_bytes = raw_body.to_vec();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        let input = parse_json_body(&body_bytes, "요청 본문 JSON 형식이 올바르지 않아요.")?;
        let now_ms = unix_timestamp_ms() as i64;
        let slot = parse_booking_input(&input, now_ms)?;
        let requested_at = read_epoch_ms(input.get("requestedAt")).unwrap_or(now_ms);
        tx.execute(BOOKING_LOCK_SQL, &[&storage_key, &slot.space_id]).await.map_err(map_pg_error)?;
        if check_existing_owner(tx, SELECT_WAITLIST_META_SQL, &slot.id, &storage_key, &actor, DUPLICATE_WAITLIST_MSG).await? {
            return load_snapshot_with_client(&client, &requested_key, &storage_key).await;
        }
        if let Some(promoted) = tx.query_opt(SELECT_BOOKING_META_SQL, &[&slot.id]).await.map_err(map_pg_error)? {
            if promoted.try_get::<_, String>(0).map_err(decode_err)? == storage_key {
                return load_snapshot_with_client(&client, &requested_key, &storage_key).await;
            }
        }
        let affected = tx.execute(
            INSERT_WAITLIST_SQL,
            &[&slot.id, &storage_key, &slot.space_id, &slot.space_name, &slot.capacity, &slot.equipment_tags, &slot.starts_at, &slot.ends_at, &slot.booker_names, &slot.note, &requested_at, &actor],
        ).await.map_err(map_pg_error)?;
        if affected == 0
            && !check_existing_owner(tx, SELECT_WAITLIST_META_SQL, &slot.id, &storage_key, &actor, DUPLICATE_WAITLIST_MSG).await?
        {
            return Err(conflict_err(DUPLICATE_WAITLIST_MSG));
        }
        load_snapshot_with_client(&client, &requested_key, &storage_key).await
    }))
}

pub fn leave_waitlist(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, raw_entry_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    let raw_eid = raw_entry_id.to_owned();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        let eid = decode_raw_id_param(&raw_eid, WAITLIST_NOT_FOUND_MSG)?;
        let _ = lock_owned_row(tx, LockOwnedRowSpec { initial_sql: SELECT_WAITLIST_FOR_LEAVE_SQL, lock_sql: LOCK_WAITLIST_FOR_LEAVE_SQL, not_found_msg: WAITLIST_NOT_FOUND_MSG, owner_msg: WAITLIST_OWNER_MSG }, &eid, &storage_key, &actor).await?;
        tx.execute(DELETE_WAITLIST_SQL, &[&eid, &storage_key]).await.map_err(map_pg_error)?;
        load_snapshot_with_client(&client, &requested_key, &storage_key).await
    }))
}

pub fn get_gallery_likes(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    pool.with_query_client(move |client| Box::pin(async move {
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        let rows = client.query(LIST_GALLERY_LIKES_SQL, &[&storage_key]).await.map_err(map_pg_error)?;
        let mut pairs = Vec::with_capacity(rows.len());
        for row in rows {
            pairs.push((row.try_get::<_, String>(0).map_err(decode_err)?, row.try_get::<_, String>(1).map_err(decode_err)?));
        }
        Ok(json!({ "scopeKey": requested_key, "frames": build_gallery_likes_frames(&pairs) }))
    }))
}

pub fn toggle_gallery_like(pool: &PgRwPool, actor_id: &str, requested_scope_key: &str, raw_body: &[u8]) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let requested_key = read_scope_key(requested_scope_key)?;
    let body_bytes = raw_body.to_vec();
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        let storage_key = resolve_access_with_client(&client, &actor, &requested_key).await?;
        let body = parse_json_body(&body_bytes, "요청 본문 JSON 형식이 올바르지 않아요.")?;
        let raw_frame = body.as_object().and_then(|o| o.get("frameId")).and_then(Value::as_str)
            .ok_or_else(|| PgRwError::BadRequest(INVALID_FRAME_MSG.into()))?;
        let fid = read_frame_id(raw_frame)?;
        tx.execute(LIKE_LOCK_SQL, &[&storage_key, &fid]).await.map_err(map_pg_error)?;
        let added = tx.execute(DELETE_GALLERY_LIKE_SQL, &[&storage_key, &fid, &actor]).await.map_err(map_pg_error)? == 0;
        if added {
            tx.execute(INSERT_GALLERY_LIKE_SQL, &[&storage_key, &fid, &actor]).await.map_err(map_pg_error)?;
        }
        let total: i64 = tx.query_one(COUNT_FRAME_LIKES_SQL, &[&storage_key, &fid]).await.map_err(map_pg_error)?.try_get(0).map_err(decode_err)?;
        let mut liked_by = Vec::new();
        if added {
            let cap_except_self = (LIKED_BY_RESPONSE_CAP - 1) as i64;
            let rows = tx.query(LIST_FRAME_LIKERS_EXCEPT_SQL, &[&storage_key, &fid, &actor, &cap_except_self]).await.map_err(map_pg_error)?;
            for row in rows { liked_by.push(row.try_get::<_, String>(0).map_err(decode_err)?); }
            liked_by.push(actor);
        } else {
            let cap = LIKED_BY_RESPONSE_CAP as i64;
            let rows = tx.query(LIST_FRAME_LIKERS_SQL, &[&storage_key, &fid, &cap]).await.map_err(map_pg_error)?;
            for row in rows { liked_by.push(row.try_get::<_, String>(0).map_err(decode_err)?); }
        }
        Ok(json!({ "frameId": fid, "likes": usize::try_from(total.max(0)).unwrap_or(0), "likedBy": liked_by }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 25] = [
        SELECT_USER_STATUS_SQL, SELECT_WORK_OWNER_SQL, SELECT_ACTIVE_COLLABORATOR_SQL,
        BOOKING_LOCK_SQL, LIKE_LOCK_SQL, LIST_BOOKINGS_SQL, LIST_WAITLIST_SQL,
        SELECT_BOOKING_META_SQL, SELECT_BOOKING_FOR_CANCEL_SQL, LOCK_BOOKING_FOR_CANCEL_SQL,
        FIND_OVERLAP_BOOKING_SQL, INSERT_BOOKING_SQL, CANCEL_BOOKING_SQL,
        SELECT_PROMOTABLE_WAITLIST_SQL, SELECT_WAITLIST_META_SQL, SELECT_WAITLIST_FOR_LEAVE_SQL,
        LOCK_WAITLIST_FOR_LEAVE_SQL, INSERT_WAITLIST_SQL, DELETE_WAITLIST_SQL,
        LIST_GALLERY_LIKES_SQL, DELETE_GALLERY_LIKE_SQL, INSERT_GALLERY_LIKE_SQL,
        COUNT_FRAME_LIKES_SQL, LIST_FRAME_LIKERS_SQL, LIST_FRAME_LIKERS_EXCEPT_SQL,
    ];

    #[test]
    fn sql_constants_have_zero_ddl_and_match_pg17_parity_contracts() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            assert!(!u.contains("CREATE TABLE") && !u.contains("ALTER TABLE") && !u.contains("DROP TABLE"));
        }
        assert!(SELECT_USER_STATUS_SQL.contains("status = 'active'"));
        assert!(SELECT_ACTIVE_COLLABORATOR_SQL.contains("creator_work_collaborator") && SELECT_ACTIVE_COLLABORATOR_SQL.contains("status = 'active'"));
        assert!(!SELECT_ACTIVE_COLLABORATOR_SQL.contains("accepted"));
        assert!(BOOKING_LOCK_SQL.contains("pg_advisory_xact_lock(hashtextextended('virtual-space-booking:'"));
        assert!(FIND_OVERLAP_BOOKING_SQL.contains(r#"status = 'confirmed' AND "startsAt" < $3::bigint AND "endsAt" > $4::bigint"#));
        assert!(INSERT_BOOKING_SQL.contains(r#"ON CONFLICT ("id") DO NOTHING"#) && INSERT_WAITLIST_SQL.contains(r#"ON CONFLICT ("id") DO NOTHING"#));
        assert!(CANCEL_BOOKING_SQL.contains("status = 'cancelled'") && SELECT_PROMOTABLE_WAITLIST_SQL.contains("FOR UPDATE OF w"));
        assert!(LIKE_LOCK_SQL.contains("pg_advisory_xact_lock(hashtextextended('virtual-space-gallery-like:'"));
    }

    #[test]
    fn formats_private_storage_key_and_checks_actor_and_scope_rules() {
        assert_eq!(private_storage_key("user-1", r#"["w1","main"]"#), r#"private:user-1|["w1","main"]"#);
        assert_ne!(private_storage_key("user-1", r#"["w1","main"]"#), r#"private:6:user-1["w1","main"]"#);
        assert_eq!(read_scope_work_id(r#"["work-9","hall"]"#).as_deref(), Some("work-9"));
        assert_eq!(read_scope_work_id(r#"{"workId":"work-9"}"#), None);
        assert_eq!(read_scope_work_id("not-json"), None);
        assert_eq!(read_scope_key("%5B%22w1%22%2C%22hall%22%5D").unwrap(), r#"["w1","hall"]"#);
        assert!(matches!(require_actor_id("   "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(require_actor_id("u\u{0000}1"), Err(PgRwError::Forbidden(_))));
        assert!(matches!(read_scope_key("bad\u{0000}key"), Err(PgRwError::BadRequest(_))));
        assert!(matches!(read_scope_key(""), Err(PgRwError::NotFound(_))));
        assert!(matches!(map_pg_sqlstate("23503", "fk".into()), PgRwError::Forbidden(_)));
        let redacted = redact_pg_error_text(concat!("postgres", "://", "u:s3cr3t@127.0.0.1:5432/db failed"), "");
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3t")));
    }

    #[test]
    fn validates_booking_input_and_overlap_boundaries() {
        let now = 1_800_000_000_000_i64;
        let ok = json!({
            "id": "bk-1", "spaceId": "room-a", "spaceName": "작업실 A", "capacity": 2,
            "equipmentTags": [" #펜타블렛 ", "조명", "조명"],
            "startsAt": now + 10_000, "endsAt": now + 70_000,
            "bookerNames": ["민수", " 민수 ", "지영"], "note": "  리허설  "
        });
        let parsed = parse_booking_input(&ok, now).unwrap();
        assert_eq!(parsed.booker_names, json!(["민수", "지영"]));
        assert_eq!(parsed.note, "리허설");
        assert!(time_ranges_overlap(100, 200, 150, 250));
        assert!(!time_ranges_overlap(100, 200, 200, 300));
        assert!(!time_ranges_overlap(200, 300, 100, 200));

        let mut bad_cap = ok.clone();
        bad_cap["capacity"] = json!(1);
        assert!(matches!(parse_booking_input(&bad_cap, now), Err(PgRwError::BadRequest(_))));
        let mut past = ok.clone();
        past["startsAt"] = json!(now - PAST_START_GRACE_MS - 1);
        past["endsAt"] = json!(now + 60_000);
        assert!(matches!(parse_booking_input(&past, now), Err(PgRwError::BadRequest(_))));
        let mut nul = ok;
        nul["note"] = json!("ok\u{0000}bad");
        assert!(matches!(parse_booking_input(&nul, now), Err(PgRwError::BadRequest(_))));
    }

    #[test]
    fn caps_gallery_liked_by_at_500_while_counting_all_likes() {
        let rows: Vec<(String, String)> = (0..520)
            .map(|i| ("frame-1".to_string(), format!("u-{i:04}")))
            .collect();
        let frames = build_gallery_likes_frames(&rows);
        assert_eq!(frames["frame-1"]["likes"].as_u64(), Some(520));
        let liked_by = frames["frame-1"]["likedBy"].as_array().unwrap();
        assert_eq!(liked_by.len(), LIKED_BY_RESPONSE_CAP);
        assert_eq!((liked_by[0].as_str(), liked_by[499].as_str()), (Some("u-0000"), Some("u-0499")));
    }
}
