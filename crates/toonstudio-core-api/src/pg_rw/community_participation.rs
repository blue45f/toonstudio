//! `public.community_participation` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `CommunityParticipationStore` 패리티).
//!
//! 최소 권한 ACL 계약 (`0158_community_participation.sql`):
//! - `public.community_participation`: `SELECT`, `INSERT`, `UPDATE` 전용 (`DELETE`·런타임 DDL 금지).
//! - `"user"`: 활성 `admin`/`operator` 권한 확인용 `SELECT` 전용.
//! - 원문 철회 키(`withdrawalToken`)와 IP는 저장·반환·로그하지 않는다.

#![forbid(unsafe_code)]

use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, hex_encode, hmac_sha256, sha256_hex, unix_timestamp_ms};
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::me_validation::is_valid_uuid;

pub const PRIVACY_VERSION: &str = "2026-12-09";
pub const RETENTION_DAYS: i32 = 180;
pub const MIN_COHORT_FOR_BREAKDOWN: i32 = 5;
pub const DEFAULT_ADMIN_LIMIT: i64 = 50;

pub const PARTICIPATION_UNAVAILABLE_CODE: &str = "community_participation_unavailable";
pub const PARTICIPATION_UNAVAILABLE_MESSAGE: &str =
    "참여 응답 저장소를 준비 중이에요. 잠시 후 다시 시도해 주세요.";
pub const PARTICIPATION_CONFLICT_CODE: &str = "participation_conflict";
pub const PARTICIPATION_CONFLICT_MESSAGE: &str =
    "이미 사용했거나 철회된 접수 번호예요. 새 응답으로 다시 시작해 주세요.";
pub const PARTICIPATION_NOT_FOUND_CODE: &str = "participation_receipt_not_found";
pub const PARTICIPATION_NOT_FOUND_MESSAGE: &str = "접수 번호와 철회 키를 확인해 주세요.";
pub const INVALID_PARTICIPATION_MESSAGE: &str = "응답 항목과 동의 내용을 다시 확인해 주세요.";
pub const INVALID_ADMIN_QUERY_MESSAGE: &str = "조회 범위를 확인해 주세요.";
pub const ADMIN_FORBIDDEN_MESSAGE: &str = "관리자만 참여 응답을 조회할 수 있어요.";

const READY_SQL: &str = r#"SELECT id, payload, request_hash, withdrawal_hash, created_at, expires_at, erased_at
FROM public.community_participation
WHERE false"#;

const ACCEPT_SQL: &str = r#"INSERT INTO public.community_participation
  (id, payload, request_hash, withdrawal_hash, expires_at)
VALUES ($1::text::uuid, $2::jsonb, $3, $4, now() + $5::int4 * interval '1 day')
ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
WHERE community_participation.request_hash = EXCLUDED.request_hash
  AND community_participation.withdrawal_hash = EXCLUDED.withdrawal_hash
  AND community_participation.erased_at IS NULL
  AND community_participation.expires_at > now()
RETURNING id::text"#;

const WITHDRAW_SQL: &str = r#"UPDATE public.community_participation
SET payload = NULL, erased_at = COALESCE(erased_at, now())
WHERE id = $1::text::uuid AND withdrawal_hash = $2
RETURNING id::text"#;

const EXPIRE_EXPIRED_SQL: &str = r#"UPDATE public.community_participation
SET payload = NULL, erased_at = now()
WHERE expires_at <= now() AND erased_at IS NULL"#;

const CHECK_ADMIN_SQL: &str =
    r#"SELECT role::text FROM "user" WHERE id = $1 AND status = 'active' LIMIT 1"#;

const LIST_ADMIN_SQL: &str = r#"SELECT
  id::text, payload,
  to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.community_participation
WHERE erased_at IS NULL AND expires_at > now()
  AND ($2::text::uuid IS NULL OR (created_at, id) < (
    SELECT created_at, id FROM public.community_participation WHERE id = $2::text::uuid
  ))
ORDER BY created_at DESC, id DESC
LIMIT $1::int8"#;

const SUMMARIZE_COLLABORATION_SQL: &str = r#"WITH active_team AS (
  SELECT payload->'answers' AS answers
  FROM public.community_participation
  WHERE erased_at IS NULL AND expires_at > now() AND payload->>'role' = 'creator'
    AND (
      (payload->'answers'->>'teamSize') IS NOT NULL
      OR (jsonb_typeof(payload->'answers'->'collaborationTools') = 'array'
          AND jsonb_array_length(payload->'answers'->'collaborationTools') > 0)
      OR (payload->'answers'->>'collaborationPain') IS NOT NULL
      OR (payload->'answers'->>'handoffWait') IS NOT NULL
      OR (payload->'answers'->>'collaborationIntent') IS NOT NULL
    )
),
scalar_counts AS (
  SELECT
    count(*)::int4 AS total_responses,
    count(*) FILTER (WHERE answers->>'teamSize' = 'solo')::int4 AS team_solo,
    count(*) FILTER (WHERE answers->>'teamSize' = '2-3')::int4 AS team_2_3,
    count(*) FILTER (WHERE answers->>'teamSize' = '4-6')::int4 AS team_4_6,
    count(*) FILTER (WHERE answers->>'teamSize' = '7-10')::int4 AS team_7_10,
    count(*) FILTER (WHERE answers->>'teamSize' = '11-plus')::int4 AS team_11_plus,
    count(*) FILTER (WHERE answers->>'teamSize' = 'forming')::int4 AS team_forming,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'version-confusion')::int4 AS pain_version_confusion,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'unclear-feedback')::int4 AS pain_unclear_feedback,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'approval-delay')::int4 AS pain_approval_delay,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'handoff-context')::int4 AS pain_handoff_context,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'role-ownership')::int4 AS pain_role_ownership,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'none')::int4 AS pain_none,
    count(*) FILTER (WHERE answers->>'collaborationPain' = 'unsure')::int4 AS pain_unsure,
    count(*) FILTER (WHERE answers->>'handoffWait' = 'under-hour')::int4 AS wait_under_hour,
    count(*) FILTER (WHERE answers->>'handoffWait' = 'same-day')::int4 AS wait_same_day,
    count(*) FILTER (WHERE answers->>'handoffWait' = 'one-two-days')::int4 AS wait_one_two_days,
    count(*) FILTER (WHERE answers->>'handoffWait' = 'three-plus-days')::int4 AS wait_three_plus_days,
    count(*) FILTER (WHERE answers->>'handoffWait' = 'unknown')::int4 AS wait_unknown,
    count(*) FILTER (WHERE answers->>'handoffWait' = 'not-applicable')::int4 AS wait_not_applicable,
    count(*) FILTER (WHERE answers->>'collaborationIntent' = 'yes')::int4 AS intent_yes,
    count(*) FILTER (WHERE answers->>'collaborationIntent' = 'maybe')::int4 AS intent_maybe,
    count(*) FILTER (WHERE answers->>'collaborationIntent' = 'no')::int4 AS intent_no
  FROM active_team
),
tool_counts AS (
  SELECT
    count(*) FILTER (WHERE tool = 'chat')::int4 AS tool_chat,
    count(*) FILTER (WHERE tool = 'email')::int4 AS tool_email,
    count(*) FILTER (WHERE tool = 'shared-drive')::int4 AS tool_shared_drive,
    count(*) FILTER (WHERE tool = 'spreadsheet')::int4 AS tool_spreadsheet,
    count(*) FILTER (WHERE tool = 'project-tool')::int4 AS tool_project_tool,
    count(*) FILTER (WHERE tool = 'in-person')::int4 AS tool_in_person,
    count(*) FILTER (WHERE tool = 'none')::int4 AS tool_none
  FROM active_team
  CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE
      WHEN jsonb_typeof(answers->'collaborationTools') = 'array' THEN answers->'collaborationTools'
      ELSE '[]'::jsonb
    END
  ) AS tool
)
SELECT scalar_counts.*, tool_counts.* FROM scalar_counts CROSS JOIN tool_counts"#;

// `packages/contracts/src/community-participation.ts` Zod 스키마의 정확한 필드 직렬화 순서.
const TOP_LEVEL_KEY_ORDER: &[&str] = &["ageGroup", "consent", "role", "answers", "contact"];
const CONSENT_KEY_ORDER: &[&str] = &["storage", "contact", "version"];
const READER_ANSWERS_KEY_ORDER: &[&str] = &[
    "need", "useIntent", "purchases", "monthlyBudget",
    "seasonBudget", "supportIntent", "desiredWorks", "feedback",
];
const CREATOR_ANSWERS_KEY_ORDER: &[&str] = &[
    "need", "activity", "activityOther", "painPoints", "painPointsOther",
    "seasonIntent", "seasonNote", "audienceSize", "episodeTarget", "teamSize",
    "collaborationTools", "collaborationPain", "handoffWait", "collaborationIntent", "feedback",
];
const EMAIL_CONTACT_KEY_ORDER: &[&str] = &["email"];
const CREATOR_CONTACT_KEY_ORDER: &[&str] = &["email", "penName", "portfolio", "workDescription"];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct CollaborationSummaryCounts {
    total_responses: i32,
    team_solo: i32, team_2_3: i32, team_4_6: i32, team_7_10: i32, team_11_plus: i32, team_forming: i32,
    pain_version_confusion: i32, pain_unclear_feedback: i32, pain_approval_delay: i32,
    pain_handoff_context: i32, pain_role_ownership: i32, pain_none: i32, pain_unsure: i32,
    wait_under_hour: i32, wait_same_day: i32, wait_one_two_days: i32,
    wait_three_plus_days: i32, wait_unknown: i32, wait_not_applicable: i32,
    intent_yes: i32, intent_maybe: i32, intent_no: i32,
    tool_chat: i32, tool_email: i32, tool_shared_drive: i32, tool_spreadsheet: i32,
    tool_project_tool: i32, tool_in_person: i32, tool_none: i32,
}

pub fn unavailable_error_payload() -> Value {
    json!({
        "statusCode": 503,
        "error": "Service Unavailable",
        "code": PARTICIPATION_UNAVAILABLE_CODE,
        "message": PARTICIPATION_UNAVAILABLE_MESSAGE,
        "retryable": true,
        "retryAfterSeconds": 30,
    })
}

fn conflict_error() -> PgRwError {
    PgRwError::Conflict {
        code: Some(PARTICIPATION_CONFLICT_CODE.into()),
        message: PARTICIPATION_CONFLICT_MESSAGE.into(),
        details: None,
    }
}

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "22P02" | "22P05" | "22021" => PgRwError::BadRequest(INVALID_PARTICIPATION_MESSAGE.into()),
        "23505" => conflict_error(),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), redacted);
    }
    PgRwError::Unavailable(redacted)
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}

fn is_lower_hex64(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn is_authorized_admin_role(role: Option<&str>) -> bool {
    matches!(normalize_user_role(role).as_str(), "admin" | "operator")
}

/// NestJS `adminQuerySchema.limit` (`^(?:[1-9]|[1-9][0-9]|100)$`)와 동일하게 선행 0을 거부한다.
pub fn parse_strict_limit(raw: Option<&str>) -> Result<i64, PgRwError> {
    let Some(value) = raw else { return Ok(DEFAULT_ADMIN_LIMIT); };
    let bytes = value.as_bytes();
    let valid = match bytes.len() {
        1 => matches!(bytes[0], b'1'..=b'9'),
        2 => matches!(bytes[0], b'1'..=b'9') && bytes[1].is_ascii_digit(),
        3 => value == "100",
        _ => false,
    };
    if !valid {
        return Err(PgRwError::BadRequest(INVALID_ADMIN_QUERY_MESSAGE.into()));
    }
    value.parse::<i64>().map_err(|_| PgRwError::BadRequest(INVALID_ADMIN_QUERY_MESSAGE.into()))
}

fn push_json_string(out: &mut String, text: &str) {
    match serde_json::to_string(text) {
        Ok(encoded) => out.push_str(&encoded),
        Err(_) => out.push_str("\"\""),
    }
}

fn push_json_value(out: &mut String, value: &Value) {
    match serde_json::to_string(value) {
        Ok(encoded) => out.push_str(&encoded),
        Err(_) => out.push_str("null"),
    }
}

fn write_ordered_object(
    out: &mut String,
    map: &Map<String, Value>,
    key_order: &[&str],
    mut write_value: impl FnMut(&mut String, &str, &Value),
) {
    out.push('{');
    let mut first = true;
    for &key in key_order {
        if let Some(val) = map.get(key) {
            if !first { out.push(','); }
            first = false;
            push_json_string(out, key);
            out.push(':');
            write_value(out, key, val);
        }
    }
    for (key, val) in map {
        if key_order.contains(&key.as_str()) { continue; }
        if !first { out.push(','); }
        first = false;
        push_json_string(out, key);
        out.push(':');
        write_value(out, key, val);
    }
    out.push('}');
}

/// `serde_json::Map`(알파벳 정렬)과 달리 NestJS Zod 파싱 결과의 `JSON.stringify(payload)` 키 순서를 재현한다.
pub fn serialize_nestjs_payload_json(payload: &Value) -> String {
    let Some(top) = payload.as_object() else {
        let mut out = String::new();
        push_json_value(&mut out, payload);
        return out;
    };
    let role = top.get("role").and_then(Value::as_str);
    let answers_order = match role {
        Some("reader") => READER_ANSWERS_KEY_ORDER,
        Some("creator") => CREATOR_ANSWERS_KEY_ORDER,
        _ => &[],
    };
    let contact_order = match role {
        Some("creator") => CREATOR_CONTACT_KEY_ORDER,
        Some("reader") | Some("updates") => EMAIL_CONTACT_KEY_ORDER,
        _ => &[],
    };
    let mut out = String::with_capacity(256);
    write_ordered_object(&mut out, top, TOP_LEVEL_KEY_ORDER, |buf, key, val| match (key, val.as_object()) {
        ("consent", Some(obj)) => write_ordered_object(buf, obj, CONSENT_KEY_ORDER, |b, _, v| push_json_value(b, v)),
        ("answers", Some(obj)) => write_ordered_object(buf, obj, answers_order, |b, _, v| push_json_value(b, v)),
        ("contact", Some(obj)) => write_ordered_object(buf, obj, contact_order, |b, _, v| push_json_value(b, v)),
        _ => push_json_value(buf, val),
    });
    out
}

/// NestJS Zod 키 순서로 직렬화한 `payload`의 SHA-256 hex를 계산한다.
/// 주의: 실제 NestJS `community-participation.service.ts:108`은 `withdrawalToken`을 키로 쓰는
/// HMAC-SHA256을 저장하므로, 컷오버·재시도 호환에는 [`compute_nestjs_request_hmac`]를 사용해야 한다.
pub fn compute_nestjs_request_hash(payload: &Value) -> String {
    sha256_hex(serialize_nestjs_payload_json(payload).as_bytes())
}

/// NestJS `createHmac("sha256", withdrawalToken).update(JSON.stringify(payload)).digest("hex")` 패리티.
pub fn compute_nestjs_request_hmac(withdrawal_token: &str, payload: &Value) -> String {
    let serialized = serialize_nestjs_payload_json(payload);
    hex_encode(&hmac_sha256(withdrawal_token.as_bytes(), serialized.as_bytes()))
}

fn read_col(row: &Row, col: &str) -> Result<i32, PgRwError> {
    row.try_get::<_, i32>(col).map(|v| v.max(0)).map_err(decode_err)
}

fn decode_collaboration_counts(row: &Row) -> Result<CollaborationSummaryCounts, PgRwError> {
    Ok(CollaborationSummaryCounts {
        total_responses: read_col(row, "total_responses")?,
        team_solo: read_col(row, "team_solo")?,
        team_2_3: read_col(row, "team_2_3")?,
        team_4_6: read_col(row, "team_4_6")?,
        team_7_10: read_col(row, "team_7_10")?,
        team_11_plus: read_col(row, "team_11_plus")?,
        team_forming: read_col(row, "team_forming")?,
        pain_version_confusion: read_col(row, "pain_version_confusion")?,
        pain_unclear_feedback: read_col(row, "pain_unclear_feedback")?,
        pain_approval_delay: read_col(row, "pain_approval_delay")?,
        pain_handoff_context: read_col(row, "pain_handoff_context")?,
        pain_role_ownership: read_col(row, "pain_role_ownership")?,
        pain_none: read_col(row, "pain_none")?,
        pain_unsure: read_col(row, "pain_unsure")?,
        wait_under_hour: read_col(row, "wait_under_hour")?,
        wait_same_day: read_col(row, "wait_same_day")?,
        wait_one_two_days: read_col(row, "wait_one_two_days")?,
        wait_three_plus_days: read_col(row, "wait_three_plus_days")?,
        wait_unknown: read_col(row, "wait_unknown")?,
        wait_not_applicable: read_col(row, "wait_not_applicable")?,
        intent_yes: read_col(row, "intent_yes")?,
        intent_maybe: read_col(row, "intent_maybe")?,
        intent_no: read_col(row, "intent_no")?,
        tool_chat: read_col(row, "tool_chat")?,
        tool_email: read_col(row, "tool_email")?,
        tool_shared_drive: read_col(row, "tool_shared_drive")?,
        tool_spreadsheet: read_col(row, "tool_spreadsheet")?,
        tool_project_tool: read_col(row, "tool_project_tool")?,
        tool_in_person: read_col(row, "tool_in_person")?,
        tool_none: read_col(row, "tool_none")?,
    })
}

fn build_collaboration_summary_json(c: &CollaborationSummaryCounts, now_ms: u64) -> Value {
    let available = c.total_responses >= MIN_COHORT_FOR_BREAKDOWN;
    let (team, tools, pains, waits, intents) = if available {
        (
            json!({ "solo": c.team_solo, "2-3": c.team_2_3, "4-6": c.team_4_6, "7-10": c.team_7_10, "11-plus": c.team_11_plus, "forming": c.team_forming }),
            json!({ "chat": c.tool_chat, "email": c.tool_email, "shared-drive": c.tool_shared_drive, "spreadsheet": c.tool_spreadsheet, "project-tool": c.tool_project_tool, "in-person": c.tool_in_person, "none": c.tool_none }),
            json!({ "version-confusion": c.pain_version_confusion, "unclear-feedback": c.pain_unclear_feedback, "approval-delay": c.pain_approval_delay, "handoff-context": c.pain_handoff_context, "role-ownership": c.pain_role_ownership, "none": c.pain_none, "unsure": c.pain_unsure }),
            json!({ "under-hour": c.wait_under_hour, "same-day": c.wait_same_day, "one-two-days": c.wait_one_two_days, "three-plus-days": c.wait_three_plus_days, "unknown": c.wait_unknown, "not-applicable": c.wait_not_applicable }),
            json!({ "yes": c.intent_yes, "maybe": c.intent_maybe, "no": c.intent_no }),
        )
    } else {
        (Value::Null, Value::Null, Value::Null, Value::Null, Value::Null)
    };
    json!({
        "source": "self-reported-survey",
        "totalResponses": c.total_responses,
        "minCohortForBreakdown": MIN_COHORT_FOR_BREAKDOWN,
        "breakdownAvailable": available,
        "teamSizeCounts": team,
        "collaborationToolCounts": tools,
        "collaborationPainCounts": pains,
        "handoffWaitCounts": waits,
        "collaborationIntentCounts": intents,
        "updatedAt": format_iso8601_utc(now_ms),
    })
}

pub fn check_ready(pool: &PgRwPool) -> Result<(), PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move { client.query_opt(READY_SQL, &[]).await.map(|_| ()).map_err(map_pg_error) })
    })
}

pub fn accept(
    pool: &PgRwPool,
    receipt_id: &str,
    payload: Value,
    request_hash: &str,
    withdrawal_hash: &str,
) -> Result<String, PgRwError> {
    if !is_valid_uuid(receipt_id) || !payload.is_object() || !is_lower_hex64(request_hash) || !is_lower_hex64(withdrawal_hash) {
        return Err(PgRwError::BadRequest(INVALID_PARTICIPATION_MESSAGE.into()));
    }
    let (id, req_hash, wd_hash) = (receipt_id.to_string(), request_hash.to_string(), withdrawal_hash.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(ACCEPT_SQL, &[&id, &payload, &req_hash, &wd_hash, &RETENTION_DAYS])
                .await
                .map_err(map_pg_error)?;
            let Some(row) = row else { return Err(conflict_error()); };
            row.try_get::<_, String>(0).map_err(decode_err)
        })
    })
}

pub fn withdraw(pool: &PgRwPool, receipt_id: &str, withdrawal_hash: &str) -> Result<String, PgRwError> {
    if !is_valid_uuid(receipt_id) || !is_lower_hex64(withdrawal_hash) {
        return Err(PgRwError::BadRequest(INVALID_PARTICIPATION_MESSAGE.into()));
    }
    let (id, wd_hash) = (receipt_id.to_string(), withdrawal_hash.to_string());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx.query_opt(WITHDRAW_SQL, &[&id, &wd_hash]).await.map_err(map_pg_error)?;
            let Some(row) = row else { return Err(PgRwError::NotFound(PARTICIPATION_NOT_FOUND_MESSAGE.into())); };
            row.try_get::<_, String>(0).map_err(decode_err)
        })
    })
}

pub fn expire_expired(pool: &PgRwPool) -> Result<u64, PgRwError> {
    pool.with_rw_tx(|tx| Box::pin(async move { tx.execute(EXPIRE_EXPIRED_SQL, &[]).await.map_err(map_pg_error) }))
}

fn validate_admin_actor(actor_id: &str) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() {
        return Err(PgRwError::Forbidden(ADMIN_FORBIDDEN_MESSAGE.into()));
    }
    Ok(())
}

async fn ensure_admin_on_client(client: &PgRwClient<'_>, actor_id: &str) -> Result<(), PgRwError> {
    let admin_row = client.query_opt(CHECK_ADMIN_SQL, &[&actor_id]).await.map_err(map_pg_error)?;
    let role = match admin_row {
        Some(row) => row.try_get::<_, Option<String>>(0).map_err(decode_err)?,
        None => return Err(PgRwError::Forbidden(ADMIN_FORBIDDEN_MESSAGE.into())),
    };
    if !is_authorized_admin_role(role.as_deref()) {
        return Err(PgRwError::Forbidden(ADMIN_FORBIDDEN_MESSAGE.into()));
    }
    Ok(())
}

/// 활성 `admin`/`operator` 권한을 fail-closed로 검증한다 (쿼리 파싱 전 400 vs 403 오라클 차단).
pub fn ensure_admin(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    validate_admin_actor(actor_id)?;
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move { ensure_admin_on_client(&client, &actor).await })
    })
}

pub fn list_admin(
    pool: &PgRwPool,
    actor_id: &str,
    limit: i64,
    before_uuid: Option<&str>,
) -> Result<Value, PgRwError> {
    validate_admin_actor(actor_id)?;
    let (actor, before) = (actor_id.to_string(), before_uuid.map(str::to_string));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            ensure_admin_on_client(&client, &actor).await?;
            if !(1..=100).contains(&limit) || before.as_deref().is_some_and(|b| !is_valid_uuid(b)) {
                return Err(PgRwError::BadRequest(INVALID_ADMIN_QUERY_MESSAGE.into()));
            }
            let before_param = before.as_deref();
            let rows = client.query(LIST_ADMIN_SQL, &[&limit, &before_param]).await.map_err(map_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in rows {
                let receipt_id: String = row.try_get(0).map_err(decode_err)?;
                let payload: Value = row.try_get(1).map_err(decode_err)?;
                let created_at: String = row.try_get(2).map_err(decode_err)?;
                let expires_at: String = row.try_get(3).map_err(decode_err)?;
                items.push(json!({ "receiptId": receipt_id, "payload": payload, "createdAt": created_at, "expiresAt": expires_at }));
            }
            Ok(json!({ "items": items }))
        })
    })
}

pub fn summarize_collaboration(pool: &PgRwPool) -> Result<Value, PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(SUMMARIZE_COLLABORATION_SQL, &[]).await.map_err(map_pg_error)?;
            let counts = match row {
                Some(r) => decode_collaboration_counts(&r)?,
                None => CollaborationSummaryCounts::default(),
            };
            Ok(build_collaboration_summary_json(&counts, unix_timestamp_ms()))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::operation_policy_logic::canonical_json_value;

    const ALL_SQL: [&str; 7] = [
        READY_SQL, ACCEPT_SQL, WITHDRAW_SQL, EXPIRE_EXPIRED_SQL,
        CHECK_ADMIN_SQL, LIST_ADMIN_SQL, SUMMARIZE_COLLABORATION_SQL,
    ];

    #[test]
    fn enforces_zero_runtime_ddl_acl_safety_casts_and_utc_formatting() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "DELETE ", "GRANT ", "REVOKE "] {
                assert!(!u.contains(forbidden), "forbidden SQL token `{forbidden}` in: {sql}");
            }
        }
        assert!(READY_SQL.contains("WHERE false"));
        for col in ["id", "payload", "request_hash", "withdrawal_hash", "created_at", "expires_at", "erased_at"] {
            assert!(READY_SQL.contains(col));
        }
        assert!(ACCEPT_SQL.contains("$1::text::uuid") && ACCEPT_SQL.contains("$2::jsonb"));
        assert!(ACCEPT_SQL.contains("$5::int4 * interval '1 day'") && ACCEPT_SQL.contains("RETURNING id::text"));
        assert!(ACCEPT_SQL.contains("ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id"));
        assert!(ACCEPT_SQL.contains("community_participation.erased_at IS NULL"));
        assert!(ACCEPT_SQL.contains("community_participation.expires_at > now()"));
        assert!(WITHDRAW_SQL.contains("payload = NULL, erased_at = COALESCE(erased_at, now())"));
        assert!(WITHDRAW_SQL.contains("$1::text::uuid AND withdrawal_hash = $2") && WITHDRAW_SQL.contains("RETURNING id::text"));
        assert!(EXPIRE_EXPIRED_SQL.contains("expires_at <= now() AND erased_at IS NULL"));
        assert!(CHECK_ADMIN_SQL.contains(r#"SELECT role::text FROM "user""#) && CHECK_ADMIN_SQL.contains("status = 'active' LIMIT 1"));
        assert!(LIST_ADMIN_SQL.contains("id::text") && LIST_ADMIN_SQL.contains("$2::text::uuid"));
        assert!(LIST_ADMIN_SQL.contains("ORDER BY created_at DESC, id DESC") && LIST_ADMIN_SQL.contains("LIMIT $1::int8"));
        assert!(LIST_ADMIN_SQL.contains("AT TIME ZONE 'UTC'"));
        assert!(!LIST_ADMIN_SQL.contains("request_hash") && !LIST_ADMIN_SQL.contains("withdrawal_hash"));
        assert!(SUMMARIZE_COLLABORATION_SQL.contains("payload->>'role' = 'creator'"));
        assert!(SUMMARIZE_COLLABORATION_SQL.contains("jsonb_array_elements_text"));
        for alias in [
            "total_responses", "team_solo", "team_2_3", "team_4_6", "team_7_10", "team_11_plus", "team_forming",
            "pain_version_confusion", "pain_unclear_feedback", "pain_approval_delay", "pain_handoff_context",
            "pain_role_ownership", "pain_none", "pain_unsure", "wait_under_hour", "wait_same_day",
            "wait_one_two_days", "wait_three_plus_days", "wait_unknown", "wait_not_applicable",
            "intent_yes", "intent_maybe", "intent_no", "tool_chat", "tool_email", "tool_shared_drive",
            "tool_spreadsheet", "tool_project_tool", "tool_in_person", "tool_none",
        ] {
            assert!(SUMMARIZE_COLLABORATION_SQL.contains(&format!("AS {alias}")));
        }
    }

    #[test]
    fn parses_strict_limit_matching_nestjs_regex() {
        assert_eq!(parse_strict_limit(None).unwrap(), 50);
        for (raw, expected) in [("1", 1), ("9", 9), ("10", 10), ("50", 50), ("99", 99), ("100", 100)] {
            assert_eq!(parse_strict_limit(Some(raw)).unwrap(), expected, "{raw}");
        }
        for bad in ["", "0", "00", "01", "09", "050", "0100", "101", "-1", "+1", " 5", "5 ", "abc", "1.0"] {
            assert!(matches!(parse_strict_limit(Some(bad)), Err(PgRwError::BadRequest(_))), "{bad}");
        }
    }

    #[test]
    fn serializes_and_hashes_payload_in_exact_nestjs_zod_key_order() {
        let creator = json!({
            "role": "creator", "ageGroup": "18-29",
            "consent": { "version": PRIVACY_VERSION, "contact": true, "storage": true },
            "answers": {
                "feedback": "한글 의견", "collaborationIntent": "yes", "handoffWait": "one-two-days",
                "collaborationPain": "approval-delay", "collaborationTools": ["chat", "shared-drive"],
                "teamSize": "4-6", "need": "essential"
            },
            "contact": { "workDescription": "액션 웹툰", "penName": "작가", "email": "test@example.test" }
        });
        let expected_creator = concat!(
            r#"{"ageGroup":"18-29","#,
            r#""consent":{"storage":true,"contact":true,"version":"2026-12-09"},"#,
            r#""role":"creator","#,
            r#""answers":{"need":"essential","teamSize":"4-6","collaborationTools":["chat","shared-drive"],"collaborationPain":"approval-delay","handoffWait":"one-two-days","collaborationIntent":"yes","feedback":"한글 의견"},"#,
            r#""contact":{"email":"test@example.test","penName":"작가","workDescription":"액션 웹툰"}}"#,
        );
        let serialized = serialize_nestjs_payload_json(&creator);
        assert_eq!(serialized, expected_creator);
        let canonical = serde_json::to_string(&canonical_json_value(&creator)).unwrap();
        assert_ne!(serialized, canonical);
        assert_eq!(compute_nestjs_request_hash(&creator), sha256_hex(expected_creator.as_bytes()));
        let token = "c".repeat(64);
        assert_eq!(compute_nestjs_request_hmac(&token, &creator), hex_encode(&hmac_sha256(token.as_bytes(), expected_creator.as_bytes())));
        assert_ne!(compute_nestjs_request_hmac(&token, &creator), hex_encode(&hmac_sha256(token.as_bytes(), canonical.as_bytes())));

        let reader = json!({
            "contact": { "email": "only-test@example.test" }, "answers": { "seasonBudget": 10000, "need": "essential" },
            "role": "reader", "consent": { "version": PRIVACY_VERSION, "storage": true, "contact": true }, "ageGroup": "18-29"
        });
        assert_eq!(serialize_nestjs_payload_json(&reader), r#"{"ageGroup":"18-29","consent":{"storage":true,"contact":true,"version":"2026-12-09"},"role":"reader","answers":{"need":"essential","seasonBudget":10000},"contact":{"email":"only-test@example.test"}}"#);
        let updates = json!({
            "contact": { "email": "u@example.test" }, "answers": {}, "role": "updates",
            "consent": { "storage": true, "contact": true, "version": PRIVACY_VERSION }, "ageGroup": "30-44"
        });
        assert_eq!(serialize_nestjs_payload_json(&updates), r#"{"ageGroup":"30-44","consent":{"storage":true,"contact":true,"version":"2026-12-09"},"role":"updates","answers":{},"contact":{"email":"u@example.test"}}"#);
    }

    #[test]
    fn maps_sqlstates_roles_redaction_and_collaboration_summary_cohorts() {
        assert_eq!(map_pg_sqlstate("22P02", "raw".into()), PgRwError::BadRequest(INVALID_PARTICIPATION_MESSAGE.into()));
        assert_eq!(map_pg_sqlstate("22P05", "raw".into()), PgRwError::BadRequest(INVALID_PARTICIPATION_MESSAGE.into()));
        assert_eq!(map_pg_sqlstate("22021", "raw".into()), PgRwError::BadRequest(INVALID_PARTICIPATION_MESSAGE.into()));
        assert_eq!(map_pg_sqlstate("23505", "raw".into()), conflict_error());
        assert!(matches!(map_pg_sqlstate("42P01", "secret".into()), PgRwError::Unavailable(_)));
        assert_eq!(validate_admin_actor(""), Err(PgRwError::Forbidden(ADMIN_FORBIDDEN_MESSAGE.into())));
        assert_eq!(validate_admin_actor("   "), Err(PgRwError::Forbidden(ADMIN_FORBIDDEN_MESSAGE.into())));
        assert_eq!(validate_admin_actor("admin-1"), Ok(()));
        let redacted = redact_pg_error_text(concat!("connect postgres", "://", "u:s3cr3t@db.internal:5432/app failed"), concat!("postgres", "://", "u:s3cr3t@db.internal:5432/app"));
        assert!(!redacted.contains("s3cr3t"));
        assert_eq!((unavailable_error_payload()["code"].as_str(), unavailable_error_payload()["statusCode"].as_u64()), (Some(PARTICIPATION_UNAVAILABLE_CODE), Some(503)));
        assert!(is_authorized_admin_role(Some("admin")) && is_authorized_admin_role(Some("OPERATOR")));
        assert!(!is_authorized_admin_role(Some("user")) && !is_authorized_admin_role(Some("creator")) && !is_authorized_admin_role(None));

        let suppressed = build_collaboration_summary_json(&CollaborationSummaryCounts { total_responses: 4, team_solo: 4, ..Default::default() }, 1_700_000_000_000);
        assert_eq!((suppressed["breakdownAvailable"].as_bool(), suppressed["totalResponses"].as_i64(), suppressed["minCohortForBreakdown"].as_i64()), (Some(false), Some(4), Some(5)));
        for key in ["teamSizeCounts", "collaborationToolCounts", "collaborationPainCounts", "handoffWaitCounts", "collaborationIntentCounts"] {
            assert_eq!(suppressed[key], Value::Null);
        }
        let full = CollaborationSummaryCounts {
            total_responses: 5, team_solo: 1, team_2_3: 1, team_4_6: 2, team_7_10: 1,
            pain_version_confusion: 1, pain_approval_delay: 2, pain_handoff_context: 1, pain_none: 1,
            wait_same_day: 1, wait_one_two_days: 2, wait_three_plus_days: 1, wait_not_applicable: 1,
            intent_yes: 3, intent_maybe: 1, intent_no: 1,
            tool_chat: 3, tool_email: 1, tool_shared_drive: 2, tool_project_tool: 1, tool_none: 1,
            ..Default::default()
        };
        let shown = build_collaboration_summary_json(&full, 1_700_000_000_000);
        assert_eq!(shown["breakdownAvailable"], true);
        assert_eq!((shown["teamSizeCounts"]["4-6"].as_i64(), shown["collaborationToolCounts"]["chat"].as_i64(), shown["collaborationPainCounts"]["approval-delay"].as_i64(), shown["handoffWaitCounts"]["one-two-days"].as_i64(), shown["collaborationIntentCounts"]["yes"].as_i64()), (Some(2), Some(3), Some(2), Some(2), Some(3)));
        assert_eq!((shown["teamSizeCounts"].as_object().unwrap().len(), shown["collaborationToolCounts"].as_object().unwrap().len(), shown["collaborationPainCounts"].as_object().unwrap().len(), shown["handoffWaitCounts"].as_object().unwrap().len(), shown["collaborationIntentCounts"].as_object().unwrap().len()), (6, 7, 7, 6, 3));
    }
}
